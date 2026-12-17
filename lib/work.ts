import { allSentences, counts, invalidateEvidence, mergeCompile, replaceSentence, supportsOf } from "./desk.ts";
import { blocksFromText, buildDoc, type Block } from "./text.ts";
import { ranges } from "./limits.ts";
import { citeDiagnostics } from "./client.ts";
import { inspectLocally } from "./local.ts";
import { sample } from "./sample.ts";
import type { CiteCheck, Diagnostic, Doc, Evidence, Paper, Sentence } from "./types.ts";

export type Review = {
  checked:string[];
  dirty:string[];
  diagnostics:Diagnostic[];
  checks:CiteCheck[];
  hidden:string[];
};
export type Work = Review & {
  id:string;
  rev:string;
  updated:number;
  name:string;
  draft:string;
  blocks?:Block[];
  excluded:string[];
  demo:boolean;
  doc?:Doc;
  index:number;
  evidence:Evidence[];
  withdrawn:string[];
  results:Record<string,Paper[]>;
  searchField?:string;
  online:boolean;
  other?:Review;
  editing?:string;
};

export function emptyReview():Review {
  return {checked:[],dirty:[],diagnostics:[],checks:[],hidden:[]};
}
export function emptyWork(online=false):Work {
  return {...emptyReview(),id:"",rev:"",updated:0,name:"",draft:"",excluded:[],demo:false,index:0,
    evidence:[],withdrawn:[],results:{},online};
}
export function identity() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,"0")).join("");
}
export function workTitle(work:Work) {
  const line = work.draft.trim().split("\n",1)[0].trim();
  return work.name || work.doc?.title || (line.length>36 ? line.slice(0,36)+"…" : line) || "未命名稿件";
}
export function initialDoc(w:Work) {
  return w.doc ?? buildDoc(w.blocks ?? blocksFromText(w.draft));
}
// Word 中无编号的小标题可能只靠段落样式辨认。编辑正文时保留仍然唯一的原小标题。
function editedBlocks(raw:string,headings:string[]) {
  const blocks=blocksFromText(raw);
  const keys=new Set(headings.filter(Boolean));
  if(!keys.size) return blocks;
  const counts=new Map<string,number>();
  for (const b of blocks) if (keys.has(b.text)) counts.set(b.text,(counts.get(b.text)??0)+1);
  for (const b of blocks) if (counts.get(b.text)===1) b.heading=true;
  return blocks;
}
export function editDraft(w:Work,draft:string):Work {
  const headings=w.blocks?.filter(b=>b.heading).map(b=>b.text)??[];
  return {...w,draft,blocks:headings.length?editedBlocks(draft,headings):undefined,index:0};
}
export function editorText(doc:Doc) {
  const sections = doc.sections.flatMap((section,i)=>[
    ...(section.title && !(i===0 && section.title==="正文" && doc.title) ? [section.title] : []),
    ...section.paragraphs.map(p=>p.sentences.map(s=>(s.gap||"")+s.text).join(""))
  ]);
  return [doc.title,...sections,...(doc.references.length?["参考文献",...doc.references.map((r,i)=>
    "["+(doc.referenceNumbers?.[i]??i+1)+"] "+r)]:[])].filter(Boolean).join("\n");
}
export function contextFor(doc:Doc) {
  const prose=doc.sections.flatMap(section=>[section.title,...section.paragraphs.map(p=>
    p.sentences.map(s=>(s.gap||"")+s.text).join(""))]);
  return [doc.title,...prose,...doc.references].filter(Boolean).join("\n");
}
export function switchMode(w:Work,online:boolean):Work {
  if (w.online===online) return w;
  const {checked,dirty,diagnostics,checks,hidden}=w;
  return {...w,...(w.other??emptyReview()),online,other:{checked,dirty,diagnostics,checks,hidden}};
}

export type CheckResult = { diagnostics:Diagnostic[]; checks:CiteCheck[]; warnings:string[] };

export function applyCheck(w:Work,doc:Doc,targets:Sentence[],result:CheckResult):Work {
  const ids=targets.map(s=>s.id);
  const hit=new Set(ids);
  const fresh=mergeCompile(w.diagnostics,result.diagnostics,ids,["causal","general","missing","concept"]);
  const merged=mergeCompile(fresh,citeDiagnostics(result.checks),ids,["citation"]);
  // 引用服务没有给出结论时仍保留旧标记，不能误报为已解决。
  const diagnostics=merged.map(d=>{
    if (d.kind!=="citation" || d.state!=="resolved" || !result.checks.some(c=>c.sentenceId===d.sentenceId && c.status==="skipped")) return d;
    return w.diagnostics.find(old=>old.id===d.id && old.state==="open") ?? d;
  }).filter(d=>!(d.kind==="citation" && d.state==="resolved" && result.checks.some(c=>c.sentenceId===d.sentenceId && c.status==="skipped")));
  return {...w,doc,diagnostics,checks:[...w.checks.filter(c=>!hit.has(c.sentenceId)),...result.checks],
    checked:[...new Set([...w.checked,...ids])],dirty:w.dirty.filter(id=>!hit.has(id))};
}

function invalidate(review:Review,id:string):Review {
  return {checked:review.checked,dirty:[...new Set([...review.dirty,id])],hidden:review.hidden,
    checks:review.checks.filter(c=>c.sentenceId!==id),
    diagnostics:review.diagnostics.map(d=>d.sentenceId===id?{...d,state:"edited"}:d)};
}
export function reviseSentence(w:Work,s:Sentence):Work {
  if (!w.doc || !s.text.trim()) return w;
  const doc=replaceSentence(w.doc,s.id,s.text);
  const index=ranges(doc).findIndex(r=>r.sentences.some(item=>item.id===s.id));
  if (index<0) return w;
  const evidence=invalidateEvidence(w.evidence,s.id);
  const valid=new Set(supportsOf(doc,evidence).map(s=>s.key));
  return {...w,...invalidate(w,s.id),other:w.other && invalidate(w.other,s.id),doc,index,draft:editorText(doc),blocks:undefined,
    evidence,withdrawn:w.withdrawn.filter(k=>valid.has(k)),results:{...w.results,[s.id]:[]}};
}

export function reviewEvidence(w:Work,item:Evidence,keep:boolean,relocate?:string):Work {
  const id=relocate || item.sentenceId;
  const evidence=keep ? w.evidence.map(e=>e===item?{...e,sentenceId:id,confirmedByUser:true,needsReview:false,original:undefined}:e)
    : w.evidence.filter(e=>e!==item);
  const remaining = supportsOf(w.doc!,evidence);
  const next = {...w,evidence,withdrawn:w.withdrawn.filter(k=>remaining.some(s=>s.key===k))};
  if (!keep && counts(item) && !remaining.some(s=>s.sentenceId===id)) {
    return {...next,...invalidate(w,id),other:w.other && invalidate(w.other,id)};
  }
  return next;
}

// 先按原句和出现顺序匹配，再在相同的上下文之间识别逐句改写。无法确定去向的证据交给作者重新关联。
export function replaceText(w:Work,raw:string):Work {
  if (!w.doc || raw===editorText(w.doc)) return {...w,editing:undefined};
  const doc=buildDoc(editedBlocks(raw,w.doc.sections.map(s=>s.title)));
  const old=allSentences(w.doc);
  const next=allSentences(doc);
  if (!next.length) throw new Error("没有可检查的正文。请保留正文，再保存修改。");
  const places=new Map<string,number[]>();
  old.forEach((s,i)=>{
    if (!places.has(s.text)) places.set(s.text,[]);
    places.get(s.text)!.push(i);
  });
  const ids=new Map<string,string>();
  const totals=new Map<string,number>();
  for(const s of next) totals.set(s.text,(totals.get(s.text)??0)+1);
  // 重复句子的出现次数有变化时，不能按顺序把证据交给另一个同名句。
  for(const [text,list] of places) if(list.length!==totals.get(text))places.delete(text);
  const anchors=[{i:-1,j:-1}];
  next.forEach((s,j)=>{
    const list=places.get(s.text);
    if (!list?.length) return;
    const i=list.shift()!;
    ids.set(old[i].id,s.id);
    anchors.push({i,j});
  });
  anchors.push({i:old.length,j:next.length});
  const changedIds=new Map<string,string>();
  for (let a=1;a<anchors.length;a++) {
    const {i,j}=anchors[a];
    const start=anchors[a-1];
    if (i-start.i===2 && j-start.j===2 && !ids.has(old[i-1].id)) changedIds.set(old[i-1].id,next[j-1].id);
  }
  const byId=new Map(old.map(s=>[s.id,s]));
  const sameRefs=JSON.stringify([w.doc.references,w.doc.referenceNumbers])===JSON.stringify([doc.references,doc.referenceNumbers]);
  const exact=new Set(ids.values());
  function align(review:Review):Review {
    const transfer=(id:string)=>ids.get(id) || changedIds.get(id);
    const checked=review.checked.flatMap(id=>transfer(id)??[]);
    const dirty=new Set(review.dirty.flatMap(id=>transfer(id)??[]));
    for (const id of checked) if (!sameRefs || !exact.has(id)) dirty.add(id);
    const diagnostics=review.diagnostics.flatMap(d=>{
      const sentenceId=transfer(d.sentenceId);
      if (!sentenceId) return [];
      const id=d.id.replace(d.kind+":"+d.sentenceId,d.kind+":"+sentenceId);
      return [{...d,id,sentenceId,state:dirty.has(sentenceId)?"edited" as const:d.state}];
    });
    const checks=review.checks.flatMap(c=>{
      const sentenceId=ids.get(c.sentenceId);
      return sentenceId && sameRefs ? [{...c,sentenceId}] : [];
    });
    return {checked,dirty:[...dirty],diagnostics,checks,hidden:[]};
  }
  const evidence=w.evidence.map((e,i)=>{
    const id=ids.get(e.sentenceId);
    if (id) return {...e,sentenceId:id};
    return {...e,sentenceId:changedIds.get(e.sentenceId) || "removed-"+i,needsReview:true,
      original:e.original ?? byId.get(e.sentenceId)?.text};
  });
  const results:Work["results"]={};
  for(const [id,papers] of Object.entries(w.results)) {
    const sid=ids.get(id);
    if(sid) results[sid]=papers;
  }
  return {...w,...align(w),other:w.other && align(w.other),doc,draft:raw,blocks:undefined,editing:undefined,
    index:Math.min(w.index,ranges(doc).length-1),evidence,results,withdrawn:[]};
}

export function exampleWork() {
  const doc=buildDoc(blocksFromText(sample));
  const targets=allSentences(doc);
  return applyCheck({...emptyWork(),draft:sample,demo:true},doc,targets,inspectLocally(doc,targets,contextFor(doc)));
}
