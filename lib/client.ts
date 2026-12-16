import type { CiteCheck, Diagnostic, EvidenceEvent } from "./types.ts";

export async function post(route:string, body:unknown) {
  let res;
  try {
    res = await fetch("/api/"+route,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  } catch { throw new Error("无法连接本站，请检查网络后重试。"); }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error || "请求未完成，请稍后再试。");
  }
  return res;
}
export async function events(response:Response, receive:(e:EvidenceEvent) => void) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  let done = false;
  while (true) {
    const part = await reader.read();
    const lines = (rest + (part.value || "")).split("\n");
    rest = part.done ? "" : lines.pop()!;
    for (const line of lines.filter(Boolean)) {
      const e:EvidenceEvent = JSON.parse(line);
      if (e.type === "error") throw new Error(e.message);
      if (e.type === "done") done = true;
      receive(e);
    }
    if (part.done) break;
  }
  if (!done) throw new Error("查找中断，已保留收到的文献。请稍后重试。");
}
export function citeDiagnostics(checks:CiteCheck[]): Diagnostic[] {
  const result = new Map<string,Diagnostic>();
  for (const c of checks) {
    if (c.status === "found" || c.status === "skipped") continue;
    const id = "citation:" + c.sentenceId + ":" + c.marker + ":" + (c.reference || "");
    result.set(id, {id,kind:"citation",sentenceId:c.sentenceId,state:"open",suggestion:"",
      reason:c.marker+" "+c.detail+(c.reference ? " "+c.reference : ""),
      direction:"请对照原文和文末条目。查不到记录不等于造假。"});
  }
  return [...result.values()];
}
export const explain = (error:unknown) => error instanceof Error ? error.message : "操作未完成，请稍后再试。";
