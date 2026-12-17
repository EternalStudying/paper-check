import { Button } from "./Actions.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon.tsx";
import { manualPaper } from "../lib/local.ts";
import { formatReference } from "../lib/gbt.ts";
import { post, explain } from "../lib/client.ts";
import { norm } from "../lib/text.ts";
import { contextTerms, keywordPlan, orderHits, type KeywordHit } from "../lib/keywords.ts";
import type { Paper } from "../lib/types.ts";

type Props = {
  manual:boolean;chosen:string[];sentence:string;
  choose:(paper:Paper,confirmed:boolean)=>void;
};

export function LocalFinder({manual,choose,chosen,sentence}:Props) {
  const [term,setTerm] = useState("");
  const [exact,setExact] = useState(false);
  const [field,setField] = useState("");
  const [citation,setCitation] = useState("");
  const [quote,setQuote] = useState("");
  const [hits,setHits] = useState<KeywordHit[]>([]);
  const [limit,setLimit] = useState(8);
  const [partial,setPartial] = useState(false);
  const [warnings,setWarnings] = useState<string[]>([]);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const current=useRef<AbortController|null>(null);
  const plan=useMemo(()=>keywordPlan(term,field,exact),[term,field,exact]);
  const context=useMemo(()=>contextTerms(sentence,plan),[sentence,plan]);
  const valid=norm(term).length>=2 && (!field.trim() || norm(field).length>=2);
  const complete=hits.filter(hit=>hit.complete);
  const visible=partial?hits:complete;
  useEffect(()=>()=>current.current?.abort(),[]);
  function reset() {
    current.current?.abort();
    setHits([]);setLimit(8);setPartial(false);setMessage("");setWarnings([]);setBusy(false);
  }
  async function search() {
    if(!valid || busy)return;
    reset();
    const controller=new AbortController();
    current.current=controller;
    setBusy(true);
    setMessage("正在查询文献库并核对题名与摘要…");
    try {
      const result=await (await post("search",{term:term.trim(),field:field.trim(),exact},controller.signal)).json();
      if(controller.signal.aborted)return;
      const rows:KeywordHit[]=result.papers.map((paper:Paper,i:number)=>({...result.matches[i],paper}));
      const ranked=orderHits(rows,context);
      setHits(ranked);
      setWarnings(result.warnings);
      const count=ranked.filter(h=>h.complete).length;
      setMessage(count ? count+" 篇匹配 · 仅供筛选，请阅读原文核对结论" :
        result.warnings.length>=2 ? "文献库暂时不可用，请稍后重试。" :
        "没有同时匹配的文献。试试去掉分组名称、减少关键词或调整领域。");
    } catch(e) { if(!controller.signal.aborted)setMessage(explain(e)); }
    finally { if(current.current===controller)setBusy(false); }
  }
  return <div className="finder-results">
    <div hidden={manual}>
    <form className="keyword-search" onSubmit={e=>{e.preventDefault();void search();}}>
      <label>按关键词查文献
        <input type="search" placeholder="材料、对象或现象" maxLength={120} value={term} onChange={e=>{reset();setTerm(e.target.value);}}/>
      </label>
      <label>限定领域（选填）
        <input type="search" placeholder="如 混凝土、心理学" maxLength={48} value={field} onChange={e=>{reset();setField(e.target.value);}}/>
      </label>
      {busy ? <Button key="stop" type="button" onClick={reset}>停止查询</Button> :
        <Button key="submit" type="submit" variant="primary" disabled={!valid}><Icon name="search" size={16}/>联网查询</Button>}
      <div className="query-suggestions">
        <label className="exact-query"><input type="checkbox" checked={exact}
          onChange={e=>{reset();setExact(e.target.checked);}}/>精确短语</label>
        {context.length>0 && <>
        <span>原句相关词</span>
        {context.slice(0,5).map(t=><button key={t} type="button" disabled={term.length+t.length+1>120}
          title={"加入检索词 "+t} onClick={()=>{reset();setTerm([term.trim(),t].filter(Boolean).join(" "));}}>＋{t}</button>)}
        </>}
      </div>
      <small>{valid ? <>{exact?"不扩展词，按短语匹配 ":"将查询 "} <b>{plan.queries.join(" / ")}</b>{plan.materialCondition && plan.queries.some(q=>q.includes("prewetting")) && "（预湿为对照检索词）"}</> :
        field.trim() && norm(field).length<2 ? "领域至少填写两个字。" : "可用空格分隔多个关键词。填写领域后，只保留题名或摘要符合的文献。"}
        <br/>仅向 Crossref 和 OpenAlex 提交检索词。原句只在本机参与排序，点击相关词可将它加入查询。</small>
    </form>
    <p role="status">{message}</p>
    {warnings.map(w=><p key={w} className="warning">{w}</p>)}
    {visible.slice(0,limit).map(hit=>{
      const p=hit.paper;
      const title=[...new Set([...hit.titleHits,...context.filter(t=>hit.titleTags.includes(t))])];
      const abstract=[...hit.abstractHits,...context.filter(t=>hit.abstractTags.includes(t)&&!hit.titleTags.includes(t))];
      return <section className="paper" key={p.key}>
        <div className="paper-meta"><small>{hit.source} · 仅题录{!hit.complete && " · 部分匹配"}</small></div>
        <h3>{p.title}</h3>
        <div className="relevance">{!!title.length && <span>题名匹配　{title.join("、")}</span>}
          {!!abstract.length && <span>摘要匹配　{abstract.join("、")}</span>}
          {plan.materialCondition && <small>{hit.dryMention?"含干态表述，请核对分组":"干态对照待核实"}</small>}</div>
        <p className="secondary">{formatReference(p)}</p>
        <div className="actions">
          <a target="_blank" rel="noopener noreferrer" href={p.url}>打开原文<Icon name="outside" size={14}/></a>
          {chosen.includes(p.key) ? <b>已选用</b> : <Button onClick={()=>choose(p,true)}>我读过了，它支持这句</Button>}
        </div>
      </section>;
    })}
    <div className="actions">
      {visible.length>limit && <Button onClick={()=>setLimit(n=>n+8)}>再显示 {Math.min(8,visible.length-limit)} 篇</Button>}
      {hits.length>complete.length && <Button variant="quiet" onClick={()=>{setPartial(!partial);setLimit(partial?8:complete.length+8);}}>
        {partial?"收起部分匹配":"另看 "+(hits.length-complete.length)+" 篇部分匹配"}</Button>}
    </div>
    </div>
    <form hidden={!manual} className="manual-entry" onSubmit={e=>{
      e.preventDefault();
      try { choose(manualPaper(citation,quote),true); } catch(err) {setError(explain(err));}
    }}>
      <label>文末条目<textarea maxLength={1500} placeholder="作者. 题名[J]. 刊名, 年份, 卷(期): 页码." value={citation} onChange={e=>setCitation(e.target.value)}/></label>
      <label>原文依据<textarea placeholder="粘贴支持这句的原文，可附页码" maxLength={1000} value={quote} onChange={e=>setQuote(e.target.value)}/></label>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" variant="primary" disabled={!citation.trim() || !quote.trim()}>确认选用</Button>
    </form>
  </div>;
}
