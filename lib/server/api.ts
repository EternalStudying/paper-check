import { AsyncLocalStorage } from "node:async_hooks";
import { Notice, authorize, quota } from "./access.ts";
export { Notice } from "./access.ts";
import { LIMITS, splitAdvice } from "../limits.ts";
import type { Sentence } from "../types.ts";

export type Data = Record<string, unknown>;
export const object = (v: unknown): v is Data => !!v && typeof v === "object" && !Array.isArray(v);
export const str = (v: unknown) => typeof v === "string" ? v.trim() : "";
export function required(v: unknown, max: number, message: string) {
  const t = str(v);
  if (!t || t.length > max) throw new Notice(message);
  return t;
}
export function scope(data: Data): Sentence[] {
  const items = data.sentences;
  if (!Array.isArray(items) || !items.length || items.length > LIMITS.sentences) throw new Notice(splitAdvice);
  const ids = new Set<string>();
  let size = 0;
  return items.map(item => {
    if (!object(item)) throw new Notice("句子格式有误，请重新放入论文。");
    const id = required(item.id, 60, "缺少句子编号。");
    const text = required(item.text, LIMITS.section, splitAdvice);
    if (ids.has(id) || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Notice("句子编号重复或格式有误。");
    ids.add(id);
    size += text.length;
    if (size > LIMITS.section) throw new Notice(splitAdvice);
    return { id, text };
  });
}

export async function bounded(source: Request | Response, max: number) {
  const tooLarge = new Notice("内容太大，请缩短文字后重试。", 413);
  if (Number(source.headers.get("content-length")) > max) {
    await source.body?.cancel();
    throw tooLarge;
  }
  const reader = source.body?.getReader();
  if (!reader) throw new Notice("内容为空，请重试。");
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) { await reader.cancel(); throw tooLarge; }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export function failure(error: unknown) {
  const problem = error instanceof Notice ? error : new Notice("联网服务暂时不可用，请稍后重试。",503);
  const headers = new Headers({"Cache-Control":"private, no-store"});
  if (problem.retryAfter) headers.set("Retry-After",String(problem.retryAfter));
  return Response.json({error:problem.message},{status:problem.status,headers});
}

export async function requestBody(request:Request, bytes:number) {
  const raw=await bounded(request,bytes);
  try {
    const data:unknown = JSON.parse(raw.toString());
    if (object(data)) return data;
  } catch { /* 统一处理无效 JSON */ }
  throw new Notice("请求格式有误，请刷新后重试。");
}

const signals = new AsyncLocalStorage<AbortSignal>();
export function requestSignal(timeout:number) {
  const parent = signals.getStore();
  const local = AbortSignal.timeout(timeout);
  return parent ? AbortSignal.any([parent,local]) : local;
}
export function ensureActive() {
  if (signals.getStore()?.aborted) throw new Notice("请求已取消或超时，请重试。",504);
}
export function withCancellation<T>(signal:AbortSignal,run:()=>T) {
  const parent=signals.getStore();
  return signals.run(parent?AbortSignal.any([parent,signal]):signal,run);
}

export function endpoint(fn: (data: Data) => Promise<object>, maxBytes = 512 * 1024, needsModel = true) {
  return async (request: Request) => {
    try {
      const id=authorize(request,needsModel);
      const data=await requestBody(request,maxBytes);
      request.signal.throwIfAborted();
      quota(id);
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(180_000)]);
      const result=await signals.run(signal,()=>fn(data));
      if (result instanceof Response) return result;
      return Response.json(result,{headers:{"Cache-Control":"private, no-store"}});
    } catch (error) {
      return failure(error);
    }
  };
}
