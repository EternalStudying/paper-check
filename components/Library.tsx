import { Button } from "./Actions.tsx";
import { useState } from "react";
import { allSentences } from "../lib/desk.ts";
import { workTitle, type Work } from "../lib/work.ts";
import { Icon } from "./Icon.tsx";
import { Popover } from "./Popover.tsx";
import { download } from "./Export.tsx";
import { NoticeBar } from "./Controls.tsx";

type Props={
  papers:Work[];open:(w:Work)=>void;save:(w:Work)=>void;remove:(w:Work)=>void;duplicate:(w:Work)=>void;
  create:()=>void;unsaved:string[];restore:(w:Work)=>void;
};
function stamp(time:number) {
  return new Date(time).toLocaleString("zh-CN",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
}

export function Library({papers,open,save,remove,duplicate,create,unsaved,restore}:Props) {
  const [filter,setFilter]=useState("");
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  const [action,setAction]=useState<{id:string;type:"rename"|"delete"}>();
  const [name,setName]=useState("");
  const query=filter.trim().toLowerCase();
  const matches=papers.filter(w=>workTitle(w).toLowerCase().includes(query));
  async function recover(file:File) {
    setError("");
    setPending(true);
    try {
      const {unpack}=await import("../lib/archive.ts");
      const w=await unpack(file);
      restore({...w,name:workTitle(w)+" · 恢复"});
    } catch(e) {
      setError(e instanceof Error && /[一-鿿]/.test(e.message)?e.message:"导入失败，请重新选择备份。");
    } finally {setPending(false);}
  }
  async function archive(w:Work) {
    setError("");
    try {
      const {backup}=await import("../lib/archive.ts");
      download(backup(w),workTitle(w),".paper.json");
    } catch (e) {
      setError(e instanceof Error && e.message.startsWith("备份超过") ? e.message : "未能备份，原稿仍在。请导出正文与复核清单。");
    }
  }
  const importer=<label className="file restore" aria-busy={pending}><Icon name={pending?"loading":"upload"} size={16}/>{pending?"正在导入":"导入备份"}
    <input type="file" disabled={pending} aria-label="导入备份" accept=".json" onChange={e=>{
      const file=e.target.files?.[0];e.target.value="";if(file)void recover(file);
    }}/>
  </label>;
  return <section className="shelf">
    <header className="page-heading">
      <h1>我的稿件</h1>
      <Button variant="primary" onClick={create}><Icon name="plus"/>新建稿件</Button>
    </header>
    {error && <NoticeBar warning close={()=>setError("")}>{error}</NoticeBar>}
    {papers.length ? <>
      <div className="shelf-tools">
        <label><Icon name="search"/><input type="search" aria-label="搜索稿件" placeholder="搜索标题" value={filter} onChange={e=>setFilter(e.target.value)}/></label>
        <div className="actions"><small><Icon name="local" size={16}/>仅存于本浏览器</small>{importer}</div>
      </div>
      <ul className="works">{matches.map(w=>{
        const title=workTitle(w);
        const actionOpen=action?.id===w.id;
        const length=w.doc?allSentences(w.doc).length:0;
        const done=w.checked.filter(id=>!w.dirty.includes(id)).length;
        return <li key={w.id} onKeyDown={e=>{if(e.key==="Escape")setAction(undefined);}}>
          <span className="page-seal"><Icon name="doc" size={24}/></span>
          {actionOpen && action.type==="rename" ? <form className="inline-form" onSubmit={e=>{
            e.preventDefault(); if(name.trim()) {save({...w,name:name.trim()}); setAction(undefined);}
          }}><input autoFocus aria-label="稿件名称" maxLength={100} value={name} onChange={e=>setName(e.target.value)}/>
          <Button type="submit" disabled={!name.trim()} variant="primary">保存</Button><Button type="button" onClick={()=>setAction(undefined)}>取消</Button></form> :
          <>
            <button className="work-link" onClick={()=>open(w)}>
              <strong>{title}</strong><small>
                {w.demo && <span className="stamp">示例</span>}
                {unsaved.includes(w.id) ? "未保存" : w.editing!==undefined?"编辑中":length && done?"已检查 "+done+" / "+length+" 句":"草稿"}
                <time dateTime={new Date(w.updated).toISOString()}>{stamp(w.updated)}</time>
              </small>
            </button>
            {actionOpen ? <div className="delete-check">
              <span>永久删除这份稿件及证据？</span>
              <Button autoFocus onClick={()=>setAction(undefined)}>取消</Button>
              <Button variant="primary" onClick={()=>{remove(w);setAction(undefined);}}>确认删除</Button>
            </div> :
            <Popover label={"管理稿件 "+title} trigger={<Icon name="more" size={21}/>}>{MenuItem=><>
              <MenuItem onClick={()=>{setName(title);setAction({id:w.id,type:"rename"});}}><Icon name="edit"/>重命名</MenuItem>
              <MenuItem onClick={()=>duplicate(w)}><Icon name="copy"/>另存副本</MenuItem>
              <MenuItem onClick={()=>void archive(w)}><Icon name="download"/>下载备份</MenuItem>
              <MenuItem className="danger" onClick={()=>setAction({id:w.id,type:"delete"})}><Icon name="clear"/>删除</MenuItem>
            </>}</Popover>}
          </>}
        </li>;
      })}</ul>
      {!matches.length && <p className="no-data">没有匹配的稿件。</p>}
    </> : <div className="empty-view"><h2>还没有稿件</h2><p>新稿件会自动保存在这个浏览器里。</p>{importer}</div>}
  </section>;
}
