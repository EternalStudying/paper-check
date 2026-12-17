import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { requestSignal, Notice, object } from "./api.ts";
import { splitSentences } from "../text.ts";
import { englishContext, type KeywordHit } from "../keywords.ts";

let active=false;
type Score={topic:number;claim:number;sentence:number};
const finite=(n:unknown)=>typeof n==="number" && Number.isFinite(n) && Math.abs(n)<=1.001;
const passages=(hit:KeywordHit)=>splitSentences(hit.preview)
  .filter(s=>s.length>=12 && s.length<=600 && (hit.preview.length<2400 || !hit.preview.endsWith(s) || /[.!?。！？]$/.test(s)))
  .slice(0,14);

export function applySemantic(hits:KeywordHit[],scores:Score[]) {
  if(scores.length!==hits.length)throw new Error("Missing scores");
  const ordered=hits.map((hit,i)=>{
    const s=scores[i];
    if(!object(s) || !finite(s.topic) || !finite(s.claim) || !Number.isInteger(s.sentence))throw new Error("Invalid score");
    const passage=passages(hit)[s.sentence];
    return {hit,s,passage,similarity:0.45*s.topic+0.55*s.claim};
  }).sort((a,b)=>b.similarity-a.similarity);
  // 相似度只用于本批相对排序，不代表支持概率。补充结果需同时接近查询和原句。
  const best=ordered[0]?.similarity??1;
  let additions=0;
  const result:KeywordHit[]=[];
  for(const [rank,{hit,s,passage,similarity}] of ordered.entries()){
    const related=!hit.complete && rank<8 && additions<3 &&
      similarity>=Math.max(0.835,best-0.05) && Math.min(s.topic,s.claim)>=0.78;
    if(related)additions++;
    if(hit.semanticOnly && !related)continue;
    result.push({...hit,semantic:{related,passage},
      score:hit.score+22/(1+rank/4)+Math.max(-15,(similarity-best)*150)});
  }
  return result;
}

export async function semanticSearch(topic:string,claim:string,hits:KeywordHit[]){
  if(!hits.length)return [];
  const home=resolve(/* turbopackIgnore: true */ process.env.PAPER_SEMANTIC_DIR || ".paper-data/semantic");
  const python=join(home,"env",process.platform==="win32"?"Scripts/python.exe":"bin/python");
  const script=join(process.cwd(),"scripts","semantic.py");
  if(![python,script,join(home,"model_quantized.onnx"),join(home,"tokenizer.json")].every(f=>existsSync(f)))
    throw new Notice("本站未安装语义模型，已使用关键词检索。");
  if(active)throw new Notice("语义模型正在处理另一批文献，已使用关键词检索。");
  const bridge=englishContext(claim);
  const papers=hits.map(h=>({text:h.paper.title.slice(0,400)+" "+h.preview.slice(0,900),sentences:passages(h)}));
  active=true;
  try {
    const output=await new Promise<string>((done,fail)=>{
      const child=execFile(python,["-I",script,home],{
        windowsHide:true,encoding:"utf8",maxBuffer:64000,signal:requestSignal(60000),
        env:{NODE_ENV:process.env.NODE_ENV,SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,TMP:process.env.TMP}
      },(error,out)=>error?fail(error):done(out));
      child.stdin?.on("error",fail);
      child.stdin?.end(JSON.stringify({topic,claim,bridge,papers}),"utf8");
    });
    return applySemantic(hits,JSON.parse(output));
  } finally { active=false; }
}
