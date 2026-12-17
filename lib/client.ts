import type { CiteCheck, Diagnostic, EvidenceEvent } from "./types.ts";

export async function post(route:string, body:unknown,signal?:AbortSignal) {
  let res;
  try {
    const timeout=AbortSignal.timeout(190000);
    res = await fetch("/api/"+route,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
      signal:signal?AbortSignal.any([signal,timeout]):timeout});
  } catch(e) {
    if(signal?.aborted) throw e;
    throw new Error("未能连接到服务，请重试或使用本地检查。");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (res.status===401 && route!=="session" && typeof window!=="undefined") window.dispatchEvent(new Event("paper-auth-expired"));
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
      direction:c.status==="placeholder" ? "对照文献原文，补上作者、题名、出处和年份。" :
        c.status==="dangling" ? "请核对引文标记，或在文末补上条目。" : "请对照原文，核对题名、作者和出版年份。"});
  }
  return [...result.values()];
}
export const explain = (error:unknown) => error instanceof Error ? error.message : "操作未完成，请稍后再试。";
