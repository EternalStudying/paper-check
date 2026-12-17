import dns from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import http from "node:http";
import https from "node:https";
import { LIMITS } from "../limits.ts";
import { agent } from "./remote.ts";
import { link } from "./catalog.ts";
import { ensureActive, requestSignal } from "./api.ts";

const blocked = new BlockList();
const fakeIP = new BlockList();
fakeIP.addSubnet("198.18.0.0",15,"ipv4");
for (const [network, bits] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],
  ["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.88.99.0",24],["192.168.0.0",16],
  ["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",3],
  ["2001::",23],["2001:db8::",32],["2002::",16],["3fff::",20]
] as const) blocked.addSubnet(network, bits, isIP(network) === 6 ? "ipv6" : "ipv4");

export function publicIP(address: string) {
  if (isIP(address) === 4) return !blocked.check(address, "ipv4");
  return isIP(address) === 6 && /^[23][0-9a-f]{3}:/i.test(address) && !blocked.check(address,"ipv6");
}

// 仅供数据库返回的开放 PDF。每跳检查全部解析结果，并直接连接检查过的 IP，避免二次解析。
export async function download(raw: string): Promise<Uint8Array> {
  ensureActive();
  const signal = requestSignal(15000);
  let url = new URL(link(raw));
  for (let hop = 0; hop <= 3; hop++) {
    const host = url.hostname.replace(/^\[|\]$/g,"");
    if (url.port || /(^|\.)(localhost|local|internal)\.?$/i.test(host)) throw new Error("禁止访问非公网地址");
    const literal = isIP(host);
    const allowFake = !literal && process.env.NODE_ENV!=="production" && process.env.ALLOW_FAKE_IP === "1";
    const addresses = literal ? [{address:host}] : await Promise.race([
      dns.lookup(host,{all:true}),
      new Promise<never>((_,reject) => signal.addEventListener("abort", () => reject(new Error("解析超时")),{once:true}))
    ]);
    const allowed = (ip:string) => publicIP(ip) || (allowFake && isIP(ip) === 4 && fakeIP.check(ip,"ipv4"));
    if (!addresses.length || addresses.some(a => !allowed(a.address))) throw new Error("禁止访问非公网地址");
    const client = url.protocol === "https:" ? https : http;
    const res = await new Promise<http.IncomingMessage>((resolve,reject) => {
      client.get({
        hostname: addresses[0].address, path: url.pathname + url.search, agent: false,
        headers: {Host:url.host,"User-Agent":agent, Accept:"application/pdf"},
        servername: isIP(host) ? undefined : host, signal
      },resolve).on("error",reject);
    });
    if (res.headers.location && [301,302,303,307,308].includes(res.statusCode ?? 0)) {
      res.destroy();
      url = new URL(link(new URL(res.headers.location,url).href));
      continue;
    }
    if (res.statusCode !== 200 || Number(res.headers["content-length"]) > LIMITS.file) {
      res.destroy();
      throw new Error("PDF 不可用或太大");
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const part of res) {
      size += part.length;
      if (size > LIMITS.file) throw new Error("PDF 太大");
      chunks.push(part);
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.subarray(0,5).toString() !== "%PDF-") throw new Error("无效 PDF");
    return new Uint8Array(bytes);
  }
  throw new Error("重定向过多");
}
