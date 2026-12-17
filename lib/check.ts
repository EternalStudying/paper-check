import { post } from "./client.ts";
import { inspectLocally } from "./local.ts";
import { contextAdvice, LIMITS, splitAdvice } from "./limits.ts";
import { supportsOf } from "./desk.ts";
import { contextFor, type CheckResult, type Work } from "./work.ts";
import type { CiteCheck, Doc, Sentence } from "./types.ts";
import { findMarkers } from "./cites.ts";

export async function check(w:Work,doc:Doc,targets:Sentence[],signal:AbortSignal):Promise<CheckResult>{
  if(!targets.length) throw new Error("没有找到正文，请将标题与正文分行。");
  const context=contextFor(doc);
  if(context.length>LIMITS.context) throw new Error(contextAdvice);
  if(targets.length>LIMITS.sentences || targets.reduce((n,s)=>n+s.text.length,0)>LIMITS.section) throw new Error(splitAdvice);
  if(!w.online) return inspectLocally(doc,targets,context);
  const sentences=targets;
  const marked=targets.filter(s=>findMarkers(s.text,doc.references,doc.referenceNumbers).length);
  const request={sentences:marked,references:doc.references,referenceNumbers:doc.referenceNumbers};
  const controller=new AbortController();
  const combined=AbortSignal.any([signal,controller.signal]);
  async function citations() {
    if(!marked.length)return {checks:[],warnings:[]};
    try {
      const data=await (await post("cites",request,combined)).json();
      if (!Array.isArray(data.checks)) throw new Error("未完成引用核对。");
      return data;
    } catch(e) {
      const detail=e instanceof Error ? e.message : "文献服务暂时不可用。";
      return {checks:marked.map((s):CiteCheck=>({sentenceId:s.id,marker:"",reference:null,status:"skipped",detail})),warnings:[]};
    }
  }
  try{
    const cited=[...new Set(supportsOf(doc,w.evidence).map(s=>s.sentenceId))];
    const [response,result]=await Promise.all([
      post("compile",{context,sentences,cited},combined).then(r=>r.json()),citations()
    ]);
    if (!Array.isArray(response.diagnostics)) throw new Error("未收到完整结果，请重新编译。");
    return {diagnostics:response.diagnostics,checks:result.checks,warnings:result.warnings||[]};
  } finally {controller.abort();}
}
