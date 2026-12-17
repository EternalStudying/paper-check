import { useState } from "react";
import { manuscript, overleaf, tex, word } from "../lib/files.ts";
import { reviewReport } from "../lib/report.ts";
import { allSentences } from "../lib/desk.ts";
import { workTitle, type Work } from "../lib/work.ts";
import { Popover } from "./Popover.tsx";
import { Icon } from "./Icon.tsx";

export function download(file:Blob,name:string,extension:string) {
  const link=document.createElement("a");
  link.href=URL.createObjectURL(file);
  link.download=(name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,"_").slice(0,80) || "论文")+extension;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

export function Export({work,disabled,mock,error,review}:{
  work:Work;disabled:boolean;mock:boolean;error:(msg:string)=>void;review:()=>void;
}) {
  const [pending,setPending]=useState(false);
  const doc=work.doc!;
  const count=work.evidence.filter(e=>e.needsReview).length;
  const unchecked=allSentences(doc).length-work.checked.filter(id=>!work.dirty.includes(id)).length;
  async function save(type:string) {
    const name=workTitle(work);
    setPending(true);
    try {
      const m=manuscript(doc,work.evidence);
      if(type==="word") download(await word(m),name,".docx");
      if(type==="tex") download(new Blob([tex(m)],{type:"application/x-tex;charset=utf-8"}),name,".tex");
      if(type==="report") download(new Blob(["\uFEFF",reviewReport(doc,work,mock?"模拟演示":work.online?"AI 检查":"本地规则")],
        {type:"text/plain;charset=utf-8"}),name,"·复核清单.txt");
      if(type==="overleaf") overleaf(m);
    } catch {error("导出未完成，稿件仍在。请重试或换一种格式。");}
    finally {setPending(false);}
  }
  return <Popover variant="export" disabled={disabled || pending} label="导出全文" trigger={<>
    <Icon name="download" size={17}/>{pending?"正在导出":"导出"}<Icon name="down" size={15}/></>}>{close=><>
      {(unchecked>0 || count>0 || !!work.excluded.length) && <div className="export-notes">
        {unchecked>0 && <small>全文还有 {unchecked} 句待检查</small>}
        {!!work.excluded.length && <small>不含原稿中的{work.excluded.join("、")}</small>}
        {count>0 && <button onClick={()=>{close();review();}}>{count} 条待确认的证据不会写入 <Icon name="right" size={15}/></button>}
      </div>}
      <button onClick={()=>{close();void save("word");}} aria-label="下载 Word"><Icon name="doc"/>Word 文档<small>.docx</small></button>
      <button onClick={()=>{close();void save("tex");}} aria-label="下载 LaTeX"><Icon name="code"/>LaTeX<small>.tex</small></button>
      <button onClick={()=>{close();void save("report");}} aria-label="下载 复核清单"><Icon name="list"/>复核清单<small>.txt</small></button>
      <button className="external-export" onClick={()=>{close();void save("overleaf");}}>
        <Icon name="outside"/><span>在 Overleaf 打开<small>全文将发送给 Overleaf</small></span>
      </button>
  </>}</Popover>;
}
