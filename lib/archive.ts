import { z } from "zod";
import { allSentences } from "./desk.ts";
import { ranges } from "./limits.ts";
import { initialDoc, type Work } from "./work.ts";

// 备份只在导入、导出时校验，禁用动态代码探测以遵守站点的脚本策略。
z.config({jitless:true});

const sid=z.string().regex(/^s[1-9]\d{0,6}$/);
const text=z.string();
const number=z.number().int().nonnegative();
const sentence=z.object({id:sid,text:text.min(1),gap:text.regex(/^\s*$/).optional()});
const paragraph=z.object({id:text.regex(/^p\d+$/),sentences:z.array(sentence)});
const doc=z.object({
  title:text,
  sections:z.array(z.object({id:text.regex(/^sec\d+$/),title:text,paragraphs:z.array(paragraph)})),
  references:z.array(text),
  referenceNumbers:z.array(number).optional()
});
const paper=z.object({
  key:text.min(1),title:text.min(1),
  authors:z.array(z.object({family:text,given:text})),year:number.nullable(),
  venue:text,volume:text,issue:text,pages:text,doi:text,
  url:text.refine(s=>{
    if(!s) return true;
    try {
      const url=new URL(s);
      return ["http:","https:"].includes(url.protocol) && !url.username && !url.password;
    } catch {return false;}
  }),
  type:text,abstract:text,verified:z.boolean(),level:z.enum(["全文","仅摘要","仅题录"]),
  relation:z.enum(["supports","opposes","qualifies","unclear"]),reason:text,quote:text,quotePage:number.nullable(),
  hasPdf:z.boolean(),citation:text.optional(),manual:z.boolean().optional(),
  userExcerpt:z.boolean().optional(),localPdf:text.regex(/^[a-f0-9]{64}$/).optional(),pdfOffset:number.max(200000).optional()
});
const review=z.object({
  checked:z.array(sid),dirty:z.array(sid),hidden:z.array(text),
  diagnostics:z.array(z.object({
    id:text,sentenceId:sid,kind:z.enum(["missing","causal","general","concept","citation"]),
    state:z.enum(["open","ignored","edited","resolved"]),reason:text,direction:text,suggestion:text
  })),
  checks:z.array(z.object({
    sentenceId:sid,marker:text,reference:text.nullable(),detail:text,
    status:z.enum(["found","year-mismatch","not-found","dangling","placeholder","skipped"])
  }))
});
const contents=review.extend({
  name:text,draft:text,blocks:z.array(z.object({heading:z.boolean(),text})).optional(),excluded:z.array(text),
  demo:z.boolean(),doc:doc.optional(),index:number,online:z.boolean(),editing:text.optional(),
  searchField:text.trim().min(1).max(48).optional(),
  evidence:z.array(z.object({
    sentenceId:z.union([sid,text.regex(/^removed-\d+$/)]),paper,confirmedByUser:z.boolean(),
    needsReview:z.boolean().optional(),original:text.optional()
  })),
  withdrawn:z.array(text),results:z.record(sid,z.array(paper)),other:review.optional()
});
const header={format:"paper-check",version:1};
const maxSize=32*1024*1024;
const invalid="无法读取这份备份。请选择从「我的稿件」下载的完整 JSON 文件。";

function unique<T>(items:T[]) { return new Set(items).size===items.length; }
// 文件和旧版缓存均按外部输入处理。导入不接受旧主键、会话、指令或需要执行的页面状态。
export function validatedCopy(value:unknown):Work {
  const data=contents.safeParse(value);
  if(!data.success) throw new Error(invalid);
  const w:Work={...data.data,id:"",rev:"",updated:0};
  const d=initialDoc(w);
  const ids=allSentences(d).map(s=>s.id);
  const known=new Set(ids);
  const sec=d.sections;
  const invalidIds=ids.length!==known.size || !unique(sec.map(s=>s.id)) ||
    !unique(sec.flatMap(s=>s.paragraphs.map(p=>p.id))) || w.index>=Math.max(1,ranges(d).length);
  if(invalidIds || (d.referenceNumbers && d.referenceNumbers.length!==d.references.length))throw new Error(invalid);
  for (const r of [w,w.other]) {
    if(!r)continue;
    if(!unique(r.checked) || !unique(r.diagnostics.map(d=>d.id)) ||
      [...r.checked,...r.dirty,...r.checks.map(c=>c.sentenceId),...r.diagnostics.map(d=>d.sentenceId)].some(id=>!known.has(id)))
      throw new Error(invalid);
  }
  if (w.evidence.some(e=>!known.has(e.sentenceId) && !e.needsReview) ||
      !unique(w.evidence.map(e=>e.sentenceId+"|"+e.paper.key)) ||
      Object.entries(w.results).some(([id,papers])=>!known.has(id) || !unique(papers.map(p=>p.key)))) throw new Error(invalid);
  return w;
}

export function backup(w:Work) {
  const {id,rev,updated,...work}=validatedCopy(w);
  const blob=new Blob([JSON.stringify({...header,work})],{type:"application/json"});
  if(blob.size>maxSize) throw new Error("备份超过 32 MB，请先导出正文与复核清单。");
  return blob;
}
export async function unpack(file:File) {
  if(file.size>maxSize) throw new Error("备份文件超过 32 MB。");
  try {
    const data=JSON.parse(await file.text());
    if(data?.format!==header.format || data.version!==header.version)throw new Error(invalid);
    return validatedCopy(data.work);
  } catch {throw new Error(invalid);}
}
