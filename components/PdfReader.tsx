"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "./Actions.tsx";
import { Picker } from "./Popover.tsx";
import { Icon } from "./Icon.tsx";
import { ClaimAssessment } from "./ClaimAssessment.tsx";
import { findSpans, passage, pdfEvidence, type PdfEntry, type Span } from "../lib/pdf-index.ts";
import { pdfError, type PdfStore } from "../lib/pdf-store.ts";
import { manualReference } from "../lib/local.ts";
import type { Paper } from "../lib/types.ts";

export function Highlight({text,spans,focus}:{text:string;spans:Span[];focus?:number}){
  const parts=[];
  let next=0;
  for(const {start,end} of spans){
    parts.push(text.slice(next,start),<mark key={start} data-focus={start===focus?"yes":undefined}>{text.slice(start,end)}</mark>);
    next=end;
  }
  return <>{parts}{text.slice(next)}</>;
}

function PdfOriginal({store,entry,page}:{store:PdfStore;entry:PdfEntry;page:number}){
  const [url,setUrl]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true,link="";
    store.getPdf(entry.id).then(file=>{
      if(!active)return;
      if(!file){setError("本机副本已移除。");return;}
      link=URL.createObjectURL(file);
      setUrl(link);
    }).catch(e=>{if(active)setError(pdfError(e));});
    return ()=>{active=false;if(link)URL.revokeObjectURL(link);};
  },[entry.id,store]);
  if(!url)return <small>{error || "读取中…"}</small>;
  return <>
    <a href={url+"#page="+page} target="_blank" rel="noopener noreferrer" aria-label={"打开原件 · 第 "+page+" 页"}>
      打开原件<span>· 第 {page} 页</span><Icon name="outside" size={15}/></a>
    <a href={url} download={entry.name} aria-label="下载副本" title="下载副本">
      <Icon name="download" size={15}/><span>下载副本</span></a>
  </>;
}

function PageImage({store,id,page}:{store:PdfStore;id:string;page:number}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [message,setMessage]=useState("正在加载原页…");
  useEffect(()=>{
    let active=true;
    let cancel:(()=>void)|undefined;
    async function run(){
      const file=await store.getPdf(id);
      if(!file || !active)throw new Error();
      const {getDocumentProxy}=await import("unpdf");
      const doc=await getDocumentProxy(new Uint8Array(await file.arrayBuffer()),{verbosity:0});
      try{
        if(!active || !canvas.current)return;
        const pdfPage=await doc.getPage(page);
        const el=canvas.current;
        if(!active || !el)return;
        const base=pdfPage.getViewport({scale:1});
        const viewport=pdfPage.getViewport({scale:Math.min(2,1500/base.width,2200/base.height)});
        el.width=Math.ceil(viewport.width);el.height=Math.ceil(viewport.height);
        const task=pdfPage.render({canvas:el,viewport});
        cancel=()=>task.cancel();
        await task.promise;
        if(active)setMessage("");
      }finally{await doc.loadingTask.destroy();}
    }
    run().catch(()=>{if(active)setMessage("无法预览这一页，请打开 PDF 原件。");});
    return ()=>{active=false;cancel?.();};
  },[id,page,store]);
  return <div className="pdf-image">{message && <small role="status">{message}</small>}
    <canvas ref={canvas} hidden={!!message} aria-label={"PDF 原页 "+page}/></div>;
}

type Props={
  store:PdfStore;entry:PdfEntry;pages:string[];first:number;position?:number;highlight?:Span;groups:string[][];
  sentence?:string;choose?:(paper:Paper,confirmed:boolean)=>void;chosen:boolean;
  back:()=>void;saved:(entry:PdfEntry)=>void;
};
export function PdfReader({store,entry,pages,first,position,highlight,groups,sentence,choose,chosen,back,saved}:Props){
  const [page,setPage]=useState(first);
  const [image,setImage]=useState(false);
  const [citation,setCitation]=useState(entry.citation);
  const [quote,setQuote]=useState(()=>position===undefined?"":passage(pages[first-1],position));
  const [selectedOffset,setSelectedOffset]=useState<number>();
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const content=useRef<HTMLDivElement>(null);
  const text=pages[page-1];
  const spans=useMemo(()=>highlight && page===first?[highlight]:findSpans(text,groups),[text,groups,highlight,page,first]);
  const [index,setIndex]=useState(()=>Math.max(0,spans.findIndex(s=>s.start===position)));
  const focus=spans[index]?.start;
  useEffect(()=>{
    const box=content.current;
    if(!box)return;
    const active=box.querySelector<HTMLElement>('mark[data-focus="yes"]');
    box.scrollTop=active?Math.max(0,active.offsetTop-box.clientHeight/3):0;
  },[page,focus]);
  function go(n:number){
    if(n===page)return;
    const found=findSpans(pages[n-1],groups)[0];
    setSelectedOffset(undefined);setIndex(0);setPage(n);setQuote(found?passage(pages[n-1],found.start):"");setError("");setNotice("");
  }
  function extract(){
    const selection=window.getSelection();
    if(!selection || selection.isCollapsed || !content.current?.contains(selection.anchorNode) ||
       !content.current.contains(selection.focusNode)){
      setError("请先在当前页的文字中选中一段连续原文。");return;
    }
    const range=selection.getRangeAt(0);
    const selected=range.toString().trim();
    if(!selected || selected.length>1000){setError("每次请选取 4 至 1000 字的原文。");return;}
    const prefix=range.cloneRange();
    prefix.selectNodeContents(content.current);
    prefix.setEnd(range.startContainer,range.startOffset);
    setSelectedOffset(text.indexOf(selected,prefix.toString().length));
    selection.removeAllRanges();
    setQuote(selected);setError("");
  }
  async function submit(use:boolean){
    setBusy(true);setNotice("");setError("");
    try{
      const offset=selectedOffset??text.lastIndexOf(quote.trim(),focus??0);
      const paper=use?pdfEvidence(entry,pages,page,quote,citation,offset):manualReference(citation);
      const line=paper.citation!;
      await store.saveCitation(entry,line,paper.title);
      saved({...entry,citation:line,title:paper.title});
      setCitation(line);
      if(use)choose?.(paper,true);
      else setNotice("题录已保存，下次引用时自动填入。");
    }catch(e){setError(pdfError(e));}
    finally{setBusy(false);}
  }
  return <section className="paper pdf-reader">
    <Button variant="quiet" className="pdf-back" onClick={back}><Icon name="back" size={15}/>返回列表</Button>
    <h3>{entry.title}</h3>
    <div className="pdf-pagebar">
      <div className="chapters">
        <Button variant="quiet" disabled={page===1} onClick={()=>go(page-1)} aria-label="上一页"><Icon name="prev"/></Button>
        <Picker label="定位 PDF 页码" variant="page" value={String(page)} choose={next=>go(Number(next))}
          items={pages.map((_,i)=>({value:String(i+1),label:"第 "+(i+1)+" / "+pages.length+" 页"}))}/>
        <Button variant="quiet" disabled={page===pages.length} onClick={()=>go(page+1)} aria-label="下一页"><Icon name="next"/></Button>
      </div>
      <Button variant="quiet" className="pdf-preview" onClick={()=>setImage(!image)} aria-expanded={image}>
        <Icon name="preview" size={17}/>{image?"收起原页":"预览原页"}</Button>
    </div>
    {image && <PageImage store={store} key={page} id={entry.id} page={page}/>}
    <div className="pdf-plaintext" ref={content} tabIndex={0} role="region" aria-label="本页文字">
      {text?<Highlight text={text} spans={spans} focus={focus}/>:<small>此页没有可提取文字，请预览原页。</small>}
    </div>
    <div className="actions pdf-links">
      {highlight && page===first && <small>已高亮引用的原文</small>}
      {!highlight && !!spans.length && <Button variant="quiet" className="pdf-next"
        disabled={spans.length===1} onClick={()=>setIndex((index+1)%spans.length)}>
        {index+1} / {spans.length} 处{spans.length>1 && <> · 下一处<Icon name="next" size={14}/></>}</Button>}
      <PdfOriginal store={store} entry={entry} page={page}/>
    </div>
    {choose && !chosen && <>
      <div className="pdf-pick">
        <strong>摘录第 {page} 页</strong>
        <Button variant="quiet" onMouseDown={e=>e.preventDefault()} onClick={extract}><Icon name="quote" size={15}/>摘录选中文字</Button>
        {focus!==undefined && <Button variant="quiet" onClick={()=>{setSelectedOffset(undefined);setQuote(passage(text,focus));setError("");}}>
          <Icon name="review" size={15}/>摘录当前命中句</Button>}
      </div>
      <textarea rows={3} maxLength={1000} value={quote} aria-label="PDF 原文摘录" placeholder="可直接粘贴本页的连续原文。换页会重新选取摘录。"
        onChange={e=>{setSelectedOffset(undefined);setQuote(e.target.value);setError("");}}/>
      {quote.trim() && !text.includes(quote.trim()) ? <p className="pdf-error">摘录与本页不一致，请从本页复制连续原文。</p> :
        sentence && quote.trim() && <ClaimAssessment sentence={sentence} source={quote.trim()} scope={"PDF 第 "+page+" 页摘录"}/>}
    </>}
    {chosen && <p>这篇文献已用于当前原句，可在证据清单中复核。</p>}
    <label>文末题录 · GB/T 7714
      <textarea rows={2} maxLength={1500} value={citation} placeholder="作者. 题名[J]. 刊名, 2024, 卷(期): 页码."
        onChange={e=>{setCitation(e.target.value);setError("");setNotice("");}}/>
    </label>
    <small>请按 PDF 原件核实作者、题名及年份。题录修改只影响以后选用的证据。</small>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="pdf-error">{error}</p>}
    <div className="actions">
      <Button variant={choose&&!chosen?"outline":"primary"} disabled={busy||!citation.trim()} onClick={()=>submit(false)}>
        <Icon name="check" size={16}/>保存题录</Button>
      {choose && !chosen && <Button variant="primary" disabled={busy||!quote.trim()||!text.includes(quote.trim())||!citation.trim()}
        onClick={()=>submit(true)}>确认支持并引用</Button>}
    </div>
  </section>;
}
