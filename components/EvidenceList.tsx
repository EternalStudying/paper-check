import { Button, Choices } from "./Actions.tsx";
import { Picker } from "./Popover.tsx";
import { useState } from "react";
import { formatReference } from "../lib/gbt.ts";
import type { CiteCheck, Doc, Evidence, Sentence } from "../lib/types.ts";
import { findMarkers, placeholderReference } from "../lib/cites.ts";
import { type Support } from "../lib/desk.ts";
import { Icon } from "./Icon.tsx";

type EvidenceProps={
  items:Evidence[];sentences:Sentence[];review:(e:Evidence,keep:boolean,relocate?:string)=>void;
  locate:(id:string)=>void;back:()=>void;
};

function EvidenceRow({item:e,sentences,items,review,locate}:Omit<EvidenceProps,"back">&{item:Evidence}) {
  const [id,setId]=useState("");
  const sentence=sentences.find(s=>s.id===e.sentenceId);
  const p=e.paper;
  const canChoose=(s:Sentence)=>!items.some(other=>other!==e && other.paper.key===p.key && other.sentenceId===s.id);
  return <section className="paper">
    <div className="paper-meta">
      <small>{p.localPdf?"PDF 文献库":p.manual?"手动录入":(p.verified?"已查到题录":"未核实")+" · "+p.level} · {e.confirmedByUser?"本人确认":"AI 判断"}</small>
      <strong className={e.needsReview?"danger":"approved"}>{e.needsReview?(sentence?"待确认":"待关联"):"已选用"}</strong>
    </div>
    {sentence ? <button className="source-sentence" onClick={()=>locate(sentence.id)} title="定位原句">
      {sentence.text}<Icon name="right" size={16}/></button> : <>
      <p className="claim">{e.original}</p>
      <div className="relink">原句已移除，重新关联到
        <Picker label="重新关联到" variant="sentence" placeholder="选择原句" value={id} choose={setId}
          items={sentences.filter(canChoose).map(s=>({value:s.id,label:s.text.slice(0,100)}))}/>
      </div>
    </>}
    <p className="secondary">{formatReference(p)}</p>
    {p.quote && <blockquote>{p.userExcerpt && "本人摘录 · "}{p.quote} {p.quotePage && "（PDF 第 "+p.quotePage+" 页）"}</blockquote>}
    <div className="actions">
      {p.localPdf && p.quotePage && <a href={"/pdfs#"+p.localPdf+"/"+p.quotePage+(p.pdfOffset===undefined?"":"/"+p.pdfOffset+"/"+p.quote.length)} target="_blank" rel="noopener noreferrer">
        定位第 {p.quotePage} 页<Icon name="outside" size={14}/></a>}
      {/^https?:\/\//i.test(p.url) && <a href={p.url} target="_blank" rel="noopener noreferrer">原文<Icon name="outside" size={14}/></a>}
      {e.needsReview && <Button variant="primary" disabled={!sentence && !id} onClick={()=>review(e,true,id)}><Icon name="check" size={16}/>确认支持</Button>}
      <Button variant="quiet" onClick={()=>review(e,false)}>移除关联</Button>
    </div>
  </section>;
}

type ReferencesProps={doc:Doc;checks:CiteCheck[];sentences:Sentence[];locate:(id:string)=>void};

function OriginalReferences({doc,checks,sentences,locate}:ReferencesProps) {
  const uses=doc.references.map(()=>new Map<string,Sentence>());
  const issues=new Map<string,Sentence>();
  for(const s of sentences) {
    for(const marker of findMarkers(s.text,doc.references,doc.referenceNumbers)) {
      for(const index of marker.refs) uses[index].set(s.id,s);
      if(marker.dangling) issues.set(s.id,s);
    }
  }
  const statuses=new Map(checks.map(c=>[c.reference,c]));
  const rows=(list:Map<string,Sentence>)=>[...list.values()].map(s=>
    <button className="source-sentence" key={s.id} onClick={()=>locate(s.id)}>{s.text}<Icon name="right" size={16}/></button>);
  return <div className="references">
    {!!issues.size && <details open>
      <summary><strong className="danger">未找到对应条目</strong><small>{issues.size} 句</small><Icon name="down" size={16}/></summary>
      {rows(issues)}
    </details>}
    {doc.references.map((ref,i)=>{
      const check=statuses.get(ref);
      const count=uses[i].size;
      const state=placeholderReference(ref)?"待补全":!count?"正文未引":!check?"":check.status==="found"?"已查到题录":
        check.status==="skipped"?"待核对":"引用存疑";
      const warning=state==="待补全" || state==="引用存疑";
      return <details key={i}>
        <summary>
          <span className="reference-number">[{doc.referenceNumbers?.[i]??i+1}]</span>
          <span>{ref}
            <small>{count ? count+" 处引用" : ""}{state && <b className={warning?"danger":state==="已查到题录"?"approved":""}>{state}</b>}</small>
          </span>
          <Icon name="down" size={16}/>
        </summary>
        {check && check.status!=="found" && check.status!=="placeholder" && <p className="secondary">{check.detail}</p>}
        {count?rows(uses[i]):<p className="secondary">未在正文识别到这条文献的编号或作者年份标记。</p>}
      </details>;
    })}
  </div>;
}

export function EvidenceList({back,doc,checks,...props}:EvidenceProps & ReferencesProps) {
  const items=props.items.toSorted((a,b)=>Number(!!b.needsReview)-Number(!!a.needsReview));
  const pending=items.filter(e=>e.needsReview).length;
  const [original,setOriginal]=useState(!items.length);
  const hasOriginal=doc.references.length>0 || props.sentences.some(s=>findMarkers(s.text,[]).length);
  const showOriginal=hasOriginal && (original || !items.length);
  return <section className="records">
    <header><h2>证据清单</h2>
      {hasOriginal && items.length>0 ? <Choices className="evidence-toggle" label="切换证据来源"
        options={[{value:"new",label:"新增证据 "+items.length},{value:"original",label:"原文引用 "+doc.references.length}]}
        value={showOriginal?"original":"new"} choose={value=>setOriginal(value==="original")}/> : <small>{hasOriginal?"原文引用":items.length?items.length+" 条":""}</small>}
    </header>
    {pending>0 && !showOriginal && <p className="warning">{pending} 条证据需要复核，确认前不会写入导出稿。</p>}
    {!items.length && !hasOriginal && <div className="empty-view"><h2>尚未选用证据</h2><p>在原句旁选择「找证据」，可以检索文献或录入摘录。</p>
      <Button onClick={back}>返回校阅<Icon name="right" size={16}/></Button></div>}
    {showOriginal ? <OriginalReferences doc={doc} checks={checks} sentences={props.sentences} locate={props.locate}/> :
      items.map(item=><EvidenceRow key={item.sentenceId+"|"+item.paper.key} {...props} item={item}/>)}
  </section>;
}

export function Withdraw({supports,withdrawn,sentences,toggle,locate,reset,lost}:{
  supports:Support[];withdrawn:Set<string>;sentences:Sentence[];toggle:(key:string)=>void;locate:(id:string)=>void;
  reset:()=>void;lost:number;
}) {
  const papers=new Map(supports.map(s=>[s.key,s.label]));
  const remaining=new Map<string,number>();
  const texts=new Map(sentences.map(s=>[s.id,s.text]));
  for(const s of supports) if (!withdrawn.has(s.key)) remaining.set(s.sentenceId,(remaining.get(s.sentenceId)??0)+1);
  return <section className="records">
    <header><h2>撤证</h2>
      {withdrawn.size>0 && <><strong className={lost?"danger":"approved"}>{lost} 句失去支撑</strong>
      <Button onClick={reset}><Icon name="undo" size={15}/>全部放回</Button></>}
    </header>
    {!papers.size ? <div className="empty-view"><h2>还没有可撤回的文献</h2><p>文中已有的引用和新选用的证据会出现在这里。</p></div>
    : <p className="secondary">暂时撤掉一篇文献，看看哪些论断失去支撑。导出稿保留所有引用。</p>}
    {[...papers].map(([key,label])=>{
      const out=withdrawn.has(key);
      return <section key={key} className="paper" data-withdrawn={out}>
        <div className="paper-meta"><small>{key.startsWith("ref:")?"原文引用":"新增证据"} · {out?"已撤掉":"使用中"}</small>
          <Button aria-pressed={out} onClick={()=>toggle(key)}>{out?"放回":"撤掉"}</Button></div>
        <h3>{label}</h3>
        {supports.filter(s=>s.key===key).map(s=>{
          const n=remaining.get(s.sentenceId) ?? 0;
          return <button key={s.sentenceId} onClick={()=>locate(s.sentenceId)} className="impact">
            <span className={n?"":"danger"}>{n?n+" 条支撑":"失去支撑"}</span>{texts.get(s.sentenceId)}<Icon name="right" size={16}/>
          </button>;
        })}
      </section>;
    })}
  </section>;
}
