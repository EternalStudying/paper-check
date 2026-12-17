import { keywordPlan } from "./keywords.ts";
import { manualPaper } from "./local.ts";
import type { Paper } from "./types.ts";

export type PdfEntry={id:string;name:string;title:string;size:number;count:number;created:number;citation:string};
export type PdfHit={id:string;page:number;snippet:string;score:number;spans:Span[];position:number};
export type Span={start:number;end:number};

export function pageText(raw:string) {
  return raw.replace(/\r\n?/g,"\n").replace(/\u00ad/g,"")
    .replace(/[ \t]+/g," ").replace(/ *\n */g,"\n").trim();
}

export function queryGroups(query:string,expand:boolean) {
  const raw=query.normalize("NFKC").trim().toLowerCase();
  if(!raw)return [];
  if(!expand)return [[raw]];
  const terms=raw.split(/\s+/);
  return [...new Set(terms)].map(t=>{
    const aliases=keywordPlan(t).topics.find(row=>row.some(a=>a.toLowerCase()===t));
    return aliases?[...new Set([t,...aliases.map(a=>a.toLowerCase())])]:[t];
  });
}

// 用映射定位折叠空白后的文字，摘录仍从本页原文截取。匹配时保留小数点、百分号、正负号。
function indexed(text:string){
  let value="";
  const offsets:number[]=[];
  let i=0;
  for(const c of text){
    const normalized=c.normalize("NFKC").toLowerCase();
    if(!/^\s+$/.test(normalized)){
      value+=normalized;
      for(let k=0;k<normalized.length;k++)offsets.push(i);
    }
    i+=c.length;
  }
  offsets.push(text.length);
  return {value,offsets};
}
export function findSpans(text:string,groups:string[][]):Span[] {
  if(!groups.length)return [];
  const {value,offsets}=indexed(text);
  const spans:Span[]=[];
  for(const group of groups){
    const before=spans.length;
    for(const term of group){
      const key=term.normalize("NFKC").toLowerCase().replace(/\s+/g,"");
      if(!key)continue;
      for(let i=value.indexOf(key);i!==-1;i=value.indexOf(key,i+key.length)){
        const start=offsets[i],end=offsets[i+key.length];
        const left=text[start-1]||"",right=text.slice(start,end).trimEnd().length+start;
        if((/^[a-z]/.test(key) && /[a-z]/i.test(left)) ||
           (/[a-z]$/.test(key) && /[a-z]/i.test(text[right]||"")))continue;
        if((/^\d/.test(key) && /[\d.]/.test(left)) ||
           (/\d$/.test(key) && /[\d]/.test(text[right]||"")))continue;
        spans.push({start,end:right});
      }
    }
    if(spans.length===before)return [];
  }
  const merged:Span[]=[];
  for(const s of spans.sort((a,b)=>a.start-b.start || b.end-a.end)){
    const last=merged.at(-1);
    if(last && s.start<last.end)last.end=Math.max(last.end,s.end);
    else merged.push(s);
  }
  return merged;
}

export function searchPages(id:string,pages:string[],groups:string[][]):PdfHit[]{
  const hits:PdfHit[]=[];
  pages.forEach((text,i)=>{
    const spans=findSpans(text,groups);
    if(!spans.length)return;
    // 优先显示多个关键词相邻的位置。每个物理页只返回一个入口。
    let first=0,best=0,stop=0;
    for(let k=0;k<spans.length;k++){
      while(stop<spans.length && spans[stop].start-spans[k].start<150)stop++;
      if(stop-k>best){best=stop-k;first=k;}
    }
    const position=spans[first].start,offset=Math.max(0,position-65);
    const end=Math.max(spans[first].end,position+180);
    const snippet=text.slice(offset,end);
    const visible=spans.filter(s=>s.start>=offset && s.end<=end);
    const shift=(offset?1:0)-offset;
    hits.push({id,page:i+1,score:best*10+Math.min(spans.length,9),position,
      spans:visible.map(s=>({start:s.start+shift,end:s.end+shift})),
      snippet:(offset?"…":"")+snippet+(end<text.length?"…":"")});
  });
  return hits;
}

export function passage(text:string,position:number){
  const before=text.slice(Math.max(0,position-200),position);
  const start=position-(before.split(/[。！？\n]|[.!?]\s/).at(-1)?.length||0);
  const tail=text.slice(position,position+370);
  const end=tail.search(/[。！？\n]|[.!?](?=\s|$)/);
  return text.slice(start,position+(end<0?tail.length:end+1)).trim();
}

export function pdfEvidence(entry:PdfEntry,pages:string[],page:number,quote:string,citation:string,offset?:number):Paper{
  const source=pages[page-1];
  if(!Number.isInteger(page) || !source || !quote.trim() || !source.includes(quote.trim()))
    throw new Error("摘录与当前页不一致，请在本页重新选取连续原文。");
  const paper=manualPaper(citation,quote);
  const pdfOffset=offset!==undefined && offset>=0 && source.startsWith(paper.quote,offset)?offset:source.indexOf(paper.quote);
  return {...paper,pdfOffset,key:"pdf:"+entry.id,localPdf:entry.id,hasPdf:true,userExcerpt:true,quotePage:page,
    reason:"本人选用，摘录已在本机 PDF 对应页核对，未联网核实题录。"};
}
