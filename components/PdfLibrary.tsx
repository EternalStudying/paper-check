"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Choices, SearchField } from "./Actions.tsx";
import { Picker } from "./Popover.tsx";
import { Icon } from "./Icon.tsx";
import { PdfReader, Highlight } from "./PdfReader.tsx";
import { contextTerms, keywordPlan } from "../lib/keywords.ts";
import { queryGroups, searchPages, type PdfHit, type PdfEntry } from "../lib/pdf-index.ts";
import { createPdfStore, pdfError } from "../lib/pdf-store.ts";
import { connection, type Connection } from "../lib/shelf.ts";
import type { Paper } from "../lib/types.ts";

type Props={service?:Connection;sentence?:string;choose?:(paper:Paper,confirmed:boolean)=>void;chosen?:string[]};
type Reader={entry:PdfEntry;pages:string[];first:number;position?:number;highlight?:{start:number;end:number}};
type Results={hits:PdfHit[];groups:string[][];limit:number};
const batch=8;

// 从摘录链接直接进入 /pdfs 时，等服务模式确定后再挂载文献库。
export function PdfLibrary({service,...props}:Props){
  const [status,setStatus]=useState<Connection>();
  useEffect(()=>{
    if(service)return;
    let active=true;
    void connection().then(s=>{if(active)setStatus(s);});
    return ()=>{active=false;};
  },[service]);
  const ready=service??status;
  if(!ready)return <p role="status">正在打开文献库…</p>;
  if(ready.offline)return <p role="alert">暂时无法确认文献库环境。
    <Button variant="quiet" onClick={()=>location.reload()}>重新连接</Button></p>;
  const mock=ready.mode==="mock";
  return <PdfCollection {...props} key={mock?"mock":"normal"} mock={mock} standalone={!service}/>;
}

function PdfCollection({mock,standalone,sentence,choose,chosen}:Omit<Props,"service">&{mock:boolean;standalone:boolean}){
  const [store]=useState(()=>createPdfStore(mock));
  const [entries,setEntries]=useState<PdfEntry[]>([]);
  const [progress,setProgress]=useState("正在读取文献库…");
  const [errors,setErrors]=useState<string[]>([]);
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");
  const [scope,setScope]=useState("");
  const [expand,setExpand]=useState(true);
  const [result,setResult]=useState<Results>();
  const [reader,setReader]=useState<Reader>();
  const [removing,setRemoving]=useState("");
  const [drag,setDrag]=useState(false);
  const top=useRef<HTMLDivElement>(null);
  const current=useRef(0);
  const busy=!!progress;
  const suggestions=sentence?contextTerms(sentence,keywordPlan(query)).slice(0,5):[];
  function scroll(){requestAnimationFrame(()=>top.current?.scrollIntoView({block:"start"}));}
  function clear(){setResult(undefined);setNotice("");setErrors([]);setRemoving("");}
  function back(){
    setReader(undefined);setRemoving("");setErrors([]);
    if(standalone && location.hash)history.replaceState(null,"",location.pathname);
    scroll();
  }
  useEffect(()=>{
    const token=++current.current;
    (async()=>{
      try{
        const list=await store.pdfList();
        if(token!==current.current)return;
        setEntries(list);
        const target=standalone && /^#([0-9a-f]{64})\/(\d+)(?:\/(\d{1,6})\/(\d{1,4}))?$/.exec(location.hash);
        if(target){
          const entry=list.find(item=>item.id===target[1]);
          const first=Number(target[2]);
          if(!entry)throw new Error("未找到本机文献。请在原浏览器打开，或重新导入同一份 PDF 后刷新。已保存的摘录仍在稿件中。");
          if(first<1 || first>entry.count)throw new Error("页码超出了文献范围。");
          const pages=await store.getPages(entry.id);
          if(!pages)throw new Error("文献副本已移除，请重新导入。");
          const start=Number(target[3]),end=start+Number(target[4]);
          const highlight=end>start && end<=pages[first-1].length?{start,end}:undefined;
          if(token===current.current)setReader({entry,pages,first,highlight});
        }
      }catch(e){if(token===current.current)setErrors([pdfError(e)]);}
      finally{if(token===current.current)setProgress("");}
    })();
    return ()=>{current.current++;};
  },[standalone,store]);

  async function add(files:File[]){
    if(busy || !files.length)return;
    clear();setScope("");
    const token=++current.current;
    let count=0;
    const failed:string[]=[];
    try{
      for(const [i,file] of files.entries()){
        if(token!==current.current)return;
        setProgress("正在提取 "+(i+1)+" / "+files.length+" · "+file.name);
        try{await store.importPdf(file);count++;}
        catch(e){failed.push(file.name+" · "+pdfError(e));}
      }
      const list=await store.pdfList();
      if(token!==current.current)return;
      setEntries(list);setNotice("已新增 "+count+" 篇文献。");setErrors(failed);
    }catch(e){setErrors([pdfError(e)]);}
    finally{if(token===current.current)setProgress("");}
  }
  async function search(){
    if(busy||!query.trim())return;
    clear();
    const token=++current.current;
    const groups=queryGroups(query,expand);
    const hits:PdfHit[]=[];
    try{
      const list=await store.pdfList();
      if(token!==current.current)return;
      setEntries(list);
      const selected=list.filter(e=>!scope || e.id===scope);
      for(const [i,entry] of selected.entries()){
        setProgress("正在检索 "+(i+1)+" / "+selected.length);
        const pages=await store.getPages(entry.id);
        if(token!==current.current)return;
        if(pages)hits.push(...searchPages(entry.id,pages,groups));
      }
      hits.sort((a,b)=>b.score-a.score);
      setResult({hits,groups,limit:batch});
    }catch(e){setErrors([pdfError(e)]);}
    finally{if(token===current.current)setProgress("");}
  }
  async function read(entry:PdfEntry,hit?:PdfHit){
    setErrors([]);setProgress("正在定位原文…");
    try{
      const pages=await store.getPages(entry.id);
      if(!pages)throw new Error("找不到这篇文献，请刷新或重新导入。");
      setReader({entry,pages,first:hit?.page||1,position:hit?.position});
      scroll();
    }catch(e){setErrors([pdfError(e)]);}
    finally{setProgress("");}
  }
  async function remove(entry:PdfEntry){
    setProgress("正在移除…");
    try{
      await store.removePdf(entry);
      setEntries(list=>list.filter(e=>e.id!==entry.id));clear();
      if(scope===entry.id)setScope("");
      setNotice("已从文献库移除。稿件中的题录、页码和摘录已保留。");
    }catch(e){setErrors([pdfError(e)]);}
    finally{setProgress("");}
  }
  const input=<label className={"file pdf-upload"+(entries.length?"":" primary")}><Icon name={busy?"loading":"upload"} size={16}/>导入 PDF
    <input type="file" accept="application/pdf,.pdf" multiple disabled={busy} aria-label="导入 PDF" onChange={e=>{
      const files=Array.from(e.target.files||[]);e.target.value="";void add(files);
    }}/></label>;
  return <div className="pdf-library" ref={top} data-standalone={standalone}>
    {reader?<PdfReader store={store} {...reader} groups={result?.groups||[]} back={back} sentence={sentence} choose={choose}
      chosen={!!chosen?.includes("pdf:"+reader.entry.id)}
      saved={entry=>{setReader({...reader,entry});setEntries(list=>list.map(e=>e.id===entry.id?entry:e));}}/>:
    <div className="pdf-collection" data-drag={drag} onDragOver={e=>{e.preventDefault();if(!busy)setDrag(true);}}
      onDragLeave={e=>{if(!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))setDrag(false);}}
      onDrop={e=>{e.preventDefault();setDrag(false);void add(Array.from(e.dataTransfer.files));}}>
      <div className={"pdf-import"+(entries.length?"":" empty window")}>
        <div><strong>{drag?"松开以导入":entries.length?"共 "+entries.length+" 篇文献":"把论文放进文献库"}</strong>
          {!entries.length && <p>批量拖入 PDF，检索全文，按页摘录。</p>}
        </div>{input}
        {!entries.length && <small>支持可复制文字的 PDF，每篇不超过 15 MB、120 页、20 万字。</small>}
      </div>
      <div role="status" className="pdf-status">{progress||notice}</div>
      {errors.length>0 && <div role="alert" className="pdf-error">{errors.map((s,i)=><p key={i}>{s}</p>)}</div>}
      {entries.length>0 && <>
        <form className="pdf-search window" onSubmit={e=>{e.preventDefault();void search();}}>
          <div className="pdf-options">
            <Choices className="mode-switch search-modes" label="全文匹配方式" value={expand?"words":"exact"} disabled={busy}
              options={[{value:"words",label:"关键词",icon:"terms"},{value:"exact",label:"精确短语",icon:"quote"}]}
              choose={next=>{if(expand!==(next==="words")){clear();setExpand(next==="words");}}}/>
            <Picker variant="scope" label="检索文献范围" disabled={busy} value={scope||"all"}
              items={[{value:"all",label:"全部文献（"+entries.length+"）"},...entries.map(e=>({value:e.id,label:e.title}))]}
              choose={next=>{clear();setScope(next==="all"?"":next);}}/>
          </div>
          <div className="search-row">
            <SearchField label="检索 PDF 全文" placeholder={expand?"输入关键词或数值，空格分隔":"输入连续的原文短语"}
              disabled={busy} value={query} change={next=>{setQuery(next);clear();}}/>
            <Button type="submit" variant="primary" disabled={busy||!query.trim()}><Icon name="search" size={16}/>搜索全文</Button>
          </div>
          {expand && suggestions.length>0 && <div className="query-suggestions">
            {suggestions.map(t=><Button type="button" disabled={busy||query.length+t.length+1>120}
              key={t} onClick={()=>{clear();setQuery([query.trim(),t].filter(Boolean).join(" "));}}><Icon name="plus" size={14}/>{t}</Button>)}</div>}
        </form>
        {result?<>
          <div className="pdf-results-heading">
            <strong>{new Set(result.hits.map(h=>h.id)).size} 篇文献 · {result.hits.length} 个匹配页</strong>
            <Button variant="quiet" onClick={()=>{setQuery("");setScope("");clear();}}><Icon name="back" size={15}/>全部文献</Button>
          </div>
          {!result.hits.length && <p className="pdf-hint">没有匹配页。请减少关键词，或尝试原文中的英文术语。</p>}
          {result.hits.slice(0,result.limit).map(hit=>{
            const entry=entries.find(e=>e.id===hit.id)!;
            return <section className="paper pdf-hit" key={hit.id+"-"+hit.page}>
              <small>PDF 第 {hit.page} 页　/　共 {entry.count} 页</small>
              <h3>{entry.title}</h3>
              <p><Highlight text={hit.snippet} spans={hit.spans}/></p>
              <Button disabled={busy} onClick={()=>read(entry,hit)}>定位第 {hit.page} 页{choose?"并摘录":""}<Icon name="right" size={15}/></Button>
            </section>;
          })}
          {result.limit<result.hits.length && <Button onClick={()=>setResult({...result,limit:result.limit+batch})}>显示更多匹配页</Button>}
        </>:entries.filter(e=>!scope||scope===e.id).map(e=><section className="paper pdf-entry" key={e.id}>
          <div className="pdf-title"><Icon name="doc" size={21}/><h3>{e.title}</h3>
            <small>{e.count} 页 · {(e.size/1048576).toFixed(2)} MB · {e.citation?"已填写题录":"待补题录"}</small>
            {e.citation && <p className="secondary">{e.citation}</p>}</div>
          {removing===e.id?<div className="pdf-delete">
            <p>移除本浏览器中的 PDF 副本及索引？已引用的摘录会保留，页码链接需重新导入源文件后才能使用。</p>
            <Button disabled={busy} onClick={()=>setRemoving("")}>取消</Button>
            <Button disabled={busy} onClick={()=>remove(e)}>确认移除</Button>
          </div>:<div className="pdf-entry-actions">
            <Button disabled={busy} onClick={()=>read(e)}><Icon name="book" size={16}/>{choose?"阅读并摘录":"阅读与编辑题录"}</Button>
            <Button variant="quiet" className="icon" disabled={busy} aria-label={"移除 "+e.title} title="移除文献" onClick={()=>setRemoving(e.id)}><Icon name="clear" size={16}/></Button>
          </div>}
        </section>)}
      </>}
      <p className="pdf-hint">文献保存在当前浏览器，稿件备份不含 PDF 原件。</p>
    </div>}
  </div>;
}
