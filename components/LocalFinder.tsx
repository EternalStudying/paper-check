import { Button, Choices, SearchField } from "./Actions.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { PublicationFilters } from "./PublicationFilters.tsx";
import { emptyFilter, filtersFromForm, matchesPublication, publicationLabel, type PublicationForm } from "../lib/publications.ts";
import { KeywordReview } from "./KeywordReview.tsx";
import { Icon } from "./Icon.tsx";
import { manualPaper } from "../lib/local.ts";
import { formatReference } from "../lib/gbt.ts";
import { post, explain } from "../lib/client.ts";
import { norm } from "../lib/text.ts";
import { contextTerms, keywordPlan, orderHits, primaryHit, suggestField, type KeywordHit } from "../lib/keywords.ts";
import type { Paper } from "../lib/types.ts";

type Props = {
  lastField?:string;rememberField:(field:string)=>void;
  manual:boolean;chosen:string[];sentence:string;
  choose:(paper:Paper,confirmed:boolean)=>void;
};

export function LocalFinder({manual,choose,chosen,sentence,lastField,rememberField}:Props) {
  const [term,setTerm] = useState("");
  const [mode,setMode]=useState<"keywords"|"exact"|"semantic">("keywords");
  const exact=mode==="exact";
  const semantic=mode==="semantic";
  const [applied,setApplied]=useState(false);
  const [field,setField] = useState("");
  const [citation,setCitation] = useState("");
  const [quote,setQuote] = useState("");
  const [hits,setHits] = useState<KeywordHit[]>([]);
  const [filter,setFilter]=useState(emptyFilter);
  const [searched,setSearched]=useState<PublicationForm|null>(null);
  const [newest,setNewest]=useState(false);
  const [limit,setLimit] = useState(8);
  const [partial,setPartial] = useState(false);
  const [warnings,setWarnings] = useState<string[]>([]);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const current=useRef<AbortController|null>(null);
  const plan=useMemo(()=>keywordPlan(term,field,exact),[term,field,exact]);
  const context=useMemo(()=>contextTerms(sentence,plan),[sentence,plan]);
  const recommended=useMemo(()=>exact||field.trim()?"":suggestField(term,sentence),[term,sentence,field,exact]);
  const filters=filtersFromForm(filter);
  const changed=searched && (searched.from!==filter.from || searched.to!==filter.to || searched.kind!==filter.kind);
  const valid=norm(term).length>=2 && (!field.trim() || norm(field).length>=2);
  const filtered=filters?hits.filter(hit=>matchesPublication(hit.paper,filters)):[];
  if(newest)filtered.sort((a,b)=>Number(primaryHit(b))-Number(primaryHit(a))||(b.paper.year??0)-(a.paper.year??0));
  const complete=filtered.filter(primaryHit);
  const visible=partial?filtered:complete;
  function adjust(next:PublicationForm){
    setFilter(next);setPartial(false);setLimit(8);
  }
  useEffect(()=>()=>current.current?.abort(),[]);
  function reset() {
    current.current?.abort();
    setApplied(false);setSearched(null);setHits([]);setLimit(8);setPartial(false);setMessage("");setWarnings([]);setBusy(false);
  }
  async function search() {
    if(!valid || !filters || busy)return;
    reset();
    if(field.trim())rememberField(field.trim());
    const controller=new AbortController();
    current.current=controller;
    setBusy(true);
    setMessage(semantic?"正在查库并比较原句与中英文题录的语义…":"正在查询文献库并核对题名与摘要…");
    try {
      const result=await (await post("search",{term:term.trim(),field:field.trim(),exact,...(semantic && !exact && {semantic:true,claim:sentence}),...(Object.keys(filters).length && {filters:filter})},controller.signal)).json();
      if(controller.signal.aborted)return;
      const rows:KeywordHit[]=result.papers.map((paper:Paper,i:number)=>({...result.matches[i],paper}));
      const ranked=orderHits(rows,context,recommended);
      setHits(ranked);
      setApplied(!!result.semantic);
      setWarnings(result.warnings);
      setSearched(filter);
      setMessage(result.unavailable ? "文献库暂时不可用，请稍后重试。" : "");
    } catch(e) { if(!controller.signal.aborted)setMessage(explain(e)); }
    finally { if(current.current===controller)setBusy(false); }
  }
  return <div className="finder-results">
    <div hidden={manual}>
    <form className="keyword-search window" onSubmit={e=>{e.preventDefault();void search();}}>
      <Choices className="mode-switch search-modes" label="匹配方式" value={mode}
        options={[{value:"keywords",label:"常规匹配",icon:"terms"},{value:"exact",label:"精确短语",icon:"quote"},
          {value:"semantic",label:"AI 语义检索",icon:"ai"}]}
        choose={next=>{if(next!==mode){reset();setMode(next);}}}/>
      <div className="search-row">
        <SearchField label="按关键词查文献" placeholder={exact?"输入完整短语":"输入关键词或研究问题"}
          value={term} change={next=>{reset();setTerm(next);}}/>
        {busy ? <Button key="stop" type="button" onClick={reset}><Icon name="close" size={16}/>停止查询</Button> :
          <Button key="submit" type="submit" variant="primary" disabled={!valid || !filters}><Icon name="search" size={16}/>联网查询</Button>}
      </div>
      {(recommended || (!field && lastField) || context.length>0) && <div className="query-suggestions">
        {recommended && <Button type="button" onClick={()=>{reset();setField(recommended);}}>
          <Icon name="plus" size={14}/>限定为{recommended}</Button>}
        {!field.trim() && lastField && lastField!==recommended &&
          <Button type="button" onClick={()=>{reset();setField(lastField);}}><Icon name="history" size={14}/>{lastField}</Button>}
        {context.slice(0,5).map(t=><Button key={t} type="button" disabled={term.length+t.length+1>120}
          title={"加入检索词 "+t} onClick={()=>{reset();setTerm([term.trim(),t].filter(Boolean).join(" "));}}>
          <Icon name="plus" size={14}/>{t}</Button>)}
      </div>}
      <PublicationFilters value={filter} disabled={busy} change={adjust} invalid={!filters} newest={newest}
        sort={n=>{setNewest(n);setLimit(8);setPartial(false);}} hasField={!!field} clearField={()=>{if(field){reset();setField("");}}}>
        <div><span>限定领域</span>
          <SearchField label="限定领域" clearLabel="清空领域" placeholder="不限领域" limit={48} value={field} disabled={busy}
            invalid={!!field.trim() && norm(field).length<2} change={next=>{reset();setField(next);}}/>
        </div>
      </PublicationFilters>
      {field.trim() && norm(field).length<2 && <small role="alert">领域至少填写两个字。</small>}
      {valid && <div className="query-preview"><span>{exact?"精确查询":"检索词"}</span>
        <b>{plan.queries.join(" / ")}{plan.materialCondition && plan.queries.some(q=>q.includes("prewetting")) && "（预湿为对照检索词）"}</b>
      </div>}
      {semantic && <small className="semantic-notice">本站离线模型会接收原句。Crossref 和 OpenAlex 只接收检索词与筛选条件。</small>}
    </form>
    <p role="status">{message || (searched && filters && (complete.length ?
      (applied?"已按语义与关键词排序 · ":"")+complete.length+" 篇候选 · 请阅读原文核对结论" :
      "没有同时匹配的文献。可放宽年份、文献类型或关键词。"))}</p>
    {changed && filters && <small className="filter-note">已在本批结果中筛选。再次点击「联网查询」可按新条件从文献库检索。</small>}
    {warnings.map(w=><p key={w} className="warning">{w}</p>)}
    {visible.slice(0,limit).map(hit=>{
      const p=hit.paper;
      const title=[...new Set([...hit.titleHits,...context.filter(t=>hit.titleTags.includes(t))])];
      const abstract=[...hit.abstractHits,...context.filter(t=>hit.abstractTags.includes(t)&&!hit.titleTags.includes(t))];
      return <section className="paper" key={p.key}>
        <div className="paper-meta"><small>{p.year || "年份不详"} · {publicationLabel(p)} · {hit.source} · 仅题录{hit.semantic?.related?" · 语义补充":!hit.complete && " · 部分匹配"}</small></div>
        <h3>{p.title}</h3>
        <div className="relevance">{!!title.length && <span>题名匹配　{title.join("、")}</span>}
          {!!abstract.length && <span>摘要匹配　{abstract.join("、")}</span>}
          {plan.materialCondition && <small>{hit.dryMention?"含干态表述，请核对分组":"干态对照待核实"}</small>}</div>
        {hit.semantic?.passage && <div className="semantic-excerpt">
          <small>语义相关的摘要原句 · 仅供定位</small><p>{hit.semantic.passage}</p>
        </div>}
        <p className="secondary">{formatReference(p)}</p>
        <KeywordReview sentence={sentence} hit={hit} choose={choose} chosen={chosen.includes(p.key)}/>
      </section>;
    })}
    <div className="actions">
      {visible.length>limit && <Button onClick={()=>setLimit(n=>n+8)}>再显示 {Math.min(8,visible.length-limit)} 篇</Button>}
      {filtered.length>complete.length && <Button variant="quiet" onClick={()=>{setPartial(!partial);setLimit(partial?8:complete.length+8);}}>
        {partial?"收起部分匹配":"另看 "+(filtered.length-complete.length)+" 篇部分匹配"}</Button>}
    </div>
    </div>
    <form hidden={!manual} className="manual-entry window" onSubmit={e=>{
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
