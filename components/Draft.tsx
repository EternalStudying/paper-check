import { Button } from "./Actions.tsx";
import { useRef, useState, type ReactNode } from "react";
import type { Work } from "../lib/work.ts";
import { Icon } from "./Icon.tsx";
import { Chapter } from "./Controls.tsx";

type Props = {
  work:Work;disabled:boolean;uploading:boolean;total:number;sections:{label:string}[];
  change:(text:string)=>void;select:(n:number)=>void;example:()=>void;upload:(files:File[])=>void;
  mode:ReactNode;compile:ReactNode;notices:ReactNode;privacy:ReactNode;run:()=>void;
};
export function Draft({work,disabled,uploading,total,sections,change,select,example,upload,mode,compile,notices,privacy,run}:Props) {
  const [dragging,setDragging]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const area=useRef<HTMLTextAreaElement>(null);
  function expand() {
    setExpanded(!expanded);
    area.current?.focus({preventScroll:true});
    window.scrollTo({top:0});
  }
  return <>
    {!expanded && <section className="intro-block">
      <link rel="preload" href="/art/mountains.webp" as="image" fetchPriority="high"/>
      <link rel="preload" href="/fonts/brush.woff" as="font" type="font/woff" crossOrigin="anonymous"/>
      <h1>好的论证，<span>经得起追问。</span></h1>
      <p className="intro">逐句审读论文，标出推理疏漏，查找文献依据。</p>
    </section>}
    <section className={"window draft-paper"+(expanded?" full-paper":"")} aria-label="原稿编辑器" data-dragging={dragging}
      onDragOver={e=>{
        if(!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();if(!disabled)setDragging(true);
      }} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))setDragging(false);}}
      onDrop={e=>{
        setDragging(false);
        if(!e.dataTransfer.files.length)return;
        e.preventDefault(); if(!disabled)upload([...e.dataTransfer.files]);
      }}>
      <div className="paper-head">
        <h2>论文初稿</h2>
        {!work.draft.trim() && <Button variant="quiet" className="sample" disabled={disabled} onClick={example}><Icon name="sample" size={17}/>查看示例</Button>}
        <label className="file" aria-busy={uploading}><Icon name={uploading?"loading":"upload"} size={17}/>{uploading?"正在导入":"导入文件"}
          <input type="file" accept=".docx,.txt" aria-label="导入文件" disabled={disabled} onChange={e=>{
            const files=[...(e.target.files??[])];e.target.value="";if(files.length)upload(files);
          }}/></label>
        {!!work.draft && <Button variant="quiet" className="icon" aria-label={expanded?"退出专注编辑":"专注编辑"} title={expanded?"退出专注编辑":"专注编辑"} onClick={expand}>
          <Icon name={expanded?"reduce":"expand"}/></Button>}
      </div>
      <textarea ref={area} className="draft" aria-label="论文原文" placeholder="粘贴正文，或拖入 Word、TXT 文件" readOnly={disabled} spellCheck={false}
        value={work.draft} onChange={e=>change(e.target.value)} onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return;
          if(e.key==="Escape" && expanded)expand();
          if(e.key==="Enter" && (e.ctrlKey || e.metaKey) && work.draft.trim() && !disabled) {e.preventDefault();run();}
        }}/>
      {!!work.draft && <div className="draft-meta">
        <small className="count"><span>{work.draft.length.toLocaleString("zh-CN")} 字</span>{total>0 && <span>{total} 句</span>}</small>
        <Chapter sections={sections} index={work.index} disabled={disabled} select={select}/>
      </div>}
      {notices}
      <div className="toolbar">{mode}{compile}</div>
    </section>
    {privacy}
  </>;
}
