import { isIP } from "node:net";
import { LIMITS, splitAdvice } from "../limits.ts";
import type { Sentence } from "../types.ts";

export class Notice extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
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

// 各路由可能分开加载，共用当前进程的每日额度。
const runtime = globalThis as typeof globalThis & { compilerQuota?: {day:string; visits:Map<string,number>} };
const quotaState = runtime.compilerQuota ??= {day:"",visits:new Map<string,number>()};
function quota(req: Request) {
  const today = new Date().toISOString().slice(0,10);
  const {visits} = quotaState;
  if (today !== quotaState.day) { quotaState.day = today; visits.clear(); }
  const raw = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "";
  const ip = isIP(raw) ? raw : "unknown";
  const limit = Number(process.env.DAILY_LIMIT || 40);
  const count = visits.get(ip) || 0;
  if (count >= (Number.isSafeInteger(limit) && limit >= 0 ? limit : 40)) {
    throw new Notice("今天的使用次数已用完，请明天再试。", 429);
  }
  visits.set(ip, count + 1);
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

export function endpoint(fn: (data: Data) => Promise<object>, maxBytes = 512 * 1024, needsModel = true) {
  return async (request: Request) => {
    try {
      if (needsModel && !process.env.DEEPSEEK_API_KEY?.trim()) throw new Notice("服务端还没配置 DEEPSEEK_API_KEY。请联系维护者配置后重启，或按 README 启动本地模拟服务。", 503);
      quota(request);
      const bytes = await bounded(request, maxBytes);
      let data;
      try { data = JSON.parse(bytes.toString()); } catch { throw new Notice("请求格式有误，请刷新后重试。"); }
      if (!object(data)) throw new Notice("请发送有效的论文内容。");
      const result = await fn(data);
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      const problem = error instanceof Notice ? error : new Notice("服务暂时不可用，请稍后重试。", 502);
      return Response.json({ error: problem.message }, { status: problem.status });
    }
  };
}
