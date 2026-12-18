import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { isIP } from "node:net";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class Notice extends Error {
  status: number;
  retryAfter?:number;
  constructor(message:string, status = 400, retryAfter?:number) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const day = 86400;
const lifetime = 7 * day;
const now = () => Math.floor(Date.now()/1000);
const digest = (value:string) => createHash("sha256").update(value).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const runtime = globalThis as typeof globalThis & { paperLedger?:{dir:string; db:DatabaseSync; salt:string} };

// 单机部署。事务只包含本地 SQL，不跨 await。多个 Next 进程可以共享一个文件。
function ledger() {
  const dir = process.env.PAPER_DATA_DIR || ".paper-data";
  if (runtime.paperLedger?.dir === dir) return runtime.paperLedger;
  const memory = dir === ":memory:";
  if (!memory) mkdirSync(dir,{recursive:true,mode:0o700});
  const db = new DatabaseSync(memory ? dir : resolve(dir,"usage.sqlite"),{timeout:2500});
  try {
    db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS counters (bucket TEXT PRIMARY KEY, used INTEGER NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS counter_expiry ON counters(expires);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, member TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);`);
    db.prepare("INSERT OR IGNORE INTO settings VALUES('salt',?)").run(token());
    const salt = String(db.prepare("SELECT value FROM settings WHERE name='salt'").get()!.value);
    runtime.paperLedger?.db.close();
    runtime.paperLedger = {dir,db,salt};
    return runtime.paperLedger;
  } catch (e) { db.close(); throw e; }
}

function number(name:string, fallback:number) {
  const raw = process.env[name]?.trim();
  const value = Number(raw);
  if (!raw) return fallback;
  if (!Number.isSafeInteger(value) || value<0) throw new Notice("联网服务配置异常，请联系站点维护者。",503);
  return value;
}

function codes() {
  const raw=process.env.PAPER_ACCESS_CODES?.trim();
  if (!raw) return [];
  const list = raw.split(",").map(x=>x.trim());
  if (list.some(x=>x.length<20 || x.length>128)) throw new Notice("访问码配置异常，请联系站点维护者。",503);
  return list;
}

function checkProvider(name:string,localOnly=false) {
  const value=process.env[name]?.trim();
  if (!value && !localOnly) return;
  try {
    const url=new URL(value || "");
    const loopback=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
    if (url.username || url.password || url.search || url.hash ||
        (url.protocol!=="https:" && !(url.protocol==="http:" && loopback)) || (localOnly && !loopback)) throw new Error();
  } catch {
    throw new Notice("联网服务地址配置异常，请联系站点维护者。",503);
  }
}

// Render 免费实例的本地磁盘会重置，付费调用必须走外部持久账本。
export function renderBudgetRequired() {
  return process.env.RENDER==="true" || !!process.env.RENDER_SERVICE_ID ||
    !!process.env.RENDER_EXTERNAL_URL || process.env.PAPER_PAID_AI!==undefined;
}

export function serviceMode() {
  const key = process.env.DEEPSEEK_API_KEY?.trim();
  const mock=key==="mock";
  for(const name of ["DEEPSEEK_BASE_URL","OPENALEX_BASE_URL","CROSSREF_BASE_URL"]) checkProvider(name,mock);
  if (!key) return "local";
  if (renderBudgetRequired()) {
    if (mock || process.env.PAPER_PAID_AI!=="1" || !process.env.PAPER_BUDGET_URL?.trim() ||
        !process.env.PAPER_BUDGET_TOKEN?.trim() || (!codes().length && process.env.PUBLIC_AI!=="1")) return "local";
  }
  if (mock) return "mock";
  if (process.env.NODE_ENV==="production" && !codes().length && process.env.PUBLIC_AI!=="1") return "local";
  return "online";
}

function client(req:Request) {
  // 只有显式信任的反向代理可设置这个单值头，不解析用户可追加的转发链。
  const ip = process.env.TRUST_PROXY==="1" ? req.headers.get("x-real-ip")?.trim() : "";
  const addr = ip && isIP(ip) && !ip.includes("%") ? (isIP(ip)===6 ? new URL("http://["+ip+"]").hostname : ip) : "shared";
  return digest(ledger().salt + "/ip/" + Math.floor(now()/day) + "/" + addr);
}

type Bucket = [name:string,limit:number,seconds:number];
function spend(...buckets:Bucket[]) {
  const {db} = ledger();
  const time=now();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM counters WHERE expires <= ?").run(time);
    db.prepare("DELETE FROM sessions WHERE expires <= ?").run(time);
    const add = db.prepare(`INSERT INTO counters VALUES(?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET used=used+1 RETURNING used`);
    for (const [key,limit,seconds] of buckets) {
      const end = (Math.floor(time/seconds)+1)*seconds;
      if (Number(add.get(key,end)!.used)>limit) {
        const message = seconds===day ? "今天的联网额度已用完，可继续使用本地检查。" : "操作频繁，请稍后再试。";
        throw new Notice(message,429,end-time);
      }
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
}

export function verifyRequest(req:Request) {
  const origin=req.headers.get("origin");
  const site=req.headers.get("sec-fetch-site");
  const url=new URL(req.url);
  const expected=process.env.SITE_ORIGIN?.replace(/\/$/,"") || url.protocol+"//"+(req.headers.get("host") || url.host);
  if ((site && !["same-origin","none"].includes(site)) || (origin && origin!==expected))
    throw new Notice("请求来源不匹配，请从本站重新打开。",403);
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")
    throw new Notice("请求格式有误，请刷新后重试。",415);
}

function readCookie(req:Request) {
  return /(?:^|;\s*)paper_session=([\w-]{43})(?:;|$)/.exec(req.headers.get("cookie") || "")?.[1];
}
function cookie(req:Request, value:string) {
  const secure = new URL(process.env.SITE_ORIGIN || req.url).protocol==="https:" ||
    (process.env.NODE_ENV==="production" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(req.url).hostname));
  return "paper_session="+value+"; Path=/api; HttpOnly; SameSite=Strict; Max-Age="+(value?lifetime:0)+(secure?"; Secure":"");
}
function member(code:string) {
  return digest(ledger().salt+"/code/"+code);
}
function identity(req:Request) {
  const session=readCookie(req);
  if (!session) return;
  const row=ledger().db.prepare("SELECT member FROM sessions WHERE id=? AND expires>?").get(digest(session),now());
  if (row && codes().some(code=>member(code)===row.member)) return String(row.member);
}
export function access(req:Request) {
  if (!codes().length) return undefined;
  return identity(req) ? "granted" : "locked";
}

export function login(req:Request, input:string) {
  const allowed=codes();
  if (!allowed.length) throw new Notice("本站无需访问码。",400);
  spend(["login/"+client(req),8,300],["logins",200,300]);
  const hash = Buffer.from(digest(input));
  const found = allowed.some(code=>timingSafeEqual(hash,Buffer.from(digest(code))));
  if (!found) throw new Notice("访问码无效，请核对后重试。",401);
  const session=token();
  logout(req);
  ledger().db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(digest(session),member(input),now()+lifetime);
  return cookie(req,session);
}
export function logout(req:Request) {
  const current=readCookie(req);
  if (current) ledger().db.prepare("DELETE FROM sessions WHERE id=?").run(digest(current));
  return cookie(req,"");
}

export function authorize(req:Request, needsModel:boolean) {
  verifyRequest(req);
  const id = codes().length ? identity(req) : client(req);
  if (!id) throw new Notice("请先验证访问码，或继续使用本地检查。",401);
  const mode=serviceMode();
  if (needsModel && mode==="local") throw new Notice("AI 检查暂不可用，请切换到本地检查。",503);
  return id;
}

export function quota(id:string) {
  spend(["minute/"+id,number("MINUTE_LIMIT",20),60],["day/"+id,number("DAILY_LIMIT",40),day],
    ["all",number("SITE_DAILY_LIMIT",1000),day]);
}

// 一次编译可能触发多次模型或文献搜索请求。实际调用（含重试）另计全站上限。
export function modelCall() {
  spend(["provider",number("PROVIDER_DAILY_LIMIT",500),day]);
}

export function health() {
  serviceMode();
  codes();
  for (const key of ["DAILY_LIMIT","MINUTE_LIMIT","SITE_DAILY_LIMIT","PROVIDER_DAILY_LIMIT"]) number(key,1);
  if (process.env.SITE_ORIGIN && new URL(process.env.SITE_ORIGIN).origin !== process.env.SITE_ORIGIN.replace(/\/$/,""))
    throw new Error("SITE_ORIGIN");
  ledger().db.prepare("SELECT value FROM settings WHERE name='salt'").get();
}
