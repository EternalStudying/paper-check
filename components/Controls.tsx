import { useState, type ReactNode } from "react";
import { connection, type Connection } from "../lib/shelf.ts";
import { post, explain } from "../lib/client.ts";
import { Icon } from "./Icon.tsx";
import { Popover } from "./Popover.tsx";

export function AccessForm({onGrant,cancel}:{onGrant:(s:Connection)=>void;cancel?:()=>void}) {
  const [code,setCode]=useState("");
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  return <form className="access-form" onSubmit={async e=>{
    e.preventDefault();
    setPending(true);
    setError("");
    try {
      await post("session",{code:code.trim()});
      const s=await connection();
      if (s.access!=="granted") throw new Error("验证未完成，请确认浏览器允许本站使用 Cookie。");
      setCode("");
      onGrant(s);
    } catch(e) {setError(explain(e));}
    finally {setPending(false);}
  }}>
    <label>联网服务访问码<input type="password" autoComplete="off" autoFocus={!!cancel} placeholder="输入访问码" value={code}
      maxLength={128} required onChange={e=>setCode(e.target.value)}/></label>
    <button className="primary" disabled={pending || !code.trim()}>{pending?"正在验证…":"验证"}</button>
    {cancel && <button type="button" className="quiet" onClick={cancel}>取消</button>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

export function ModeSwitch({service,online,disabled,change,unlock,archived}:{
  service:Connection;online:boolean;disabled:boolean;change:(v:boolean)=>void;unlock:()=>void;archived?:boolean;
}) {
  if (service.mode==="mock") return <span className="stamp">模拟服务</span>;
  if (service.mode==="local" && !archived) return <a href="/privacy" className="single-mode"><Icon name="lock" size={15}/>本地检查</a>;
  const locked=!archived && service.access==="locked";
  return <div className="mode-switch" role="group" aria-label="检查方式">
    <button aria-pressed={!online} disabled={disabled} onClick={()=>change(false)}><Icon name="local" size={16}/>本地检查</button>
    <button aria-pressed={online} disabled={disabled} onClick={()=>locked ? unlock() : change(true)}>
      <Icon name={archived?"history":locked?"lock":"ai"} size={16}/>{archived?"AI 记录":"AI 检查"}</button>
  </div>;
}

export function NoticeBar({children,close,warning=false}:{children:ReactNode;close?:()=>void;warning?:boolean}) {
  return <div className={"notice-bar"+(warning?" alert":"")} role={warning?"alert":"status"}>
    <Icon name="warning" size={17}/><div>{children}</div>
    {close && <button aria-label="关闭提示" className="quiet" onClick={close}><Icon name="close" size={16}/></button>}
  </div>;
}

export function Chapter({sections,index,disabled,select}:{sections:{label:string}[];index:number;disabled:boolean;select:(v:number)=>void}) {
  if (sections.length<=1) return null;
  return <div className="chapters">
    <button disabled={!index || disabled} className="quiet" aria-label="上一节" title="上一节" onClick={()=>select(index-1)}><Icon name="prev"/></button>
    <label className="range">
      <select aria-label="编译范围" value={index} disabled={disabled} onChange={e=>select(Number(e.target.value))}>
        {sections.map((s,i)=><option key={i} value={i}>{s.label}</option>)}
      </select>
      <Icon name="down" size={15}/>
    </label>
    <button disabled={index===sections.length-1 || disabled} className="quiet" aria-label="下一节" title="下一节" onClick={()=>select(index+1)}><Icon name="next"/></button>
  </div>;
}

export function CompileButton({disabled,multiple,label,busy,run,stop}:{
  disabled:boolean;multiple:boolean;label:string;busy:string;run:(all:boolean)=>void;stop:()=>void;
}) {
  if (busy) return <div className="working"><span role="status"><i/>{busy}</span>
    <button onClick={stop} title="取消编译" aria-label="取消编译"><Icon name="close"/></button></div>;
  return <div className={"run-check"+(multiple?" split":"")}>
    <button className="primary compile" disabled={disabled} onClick={()=>run(false)}>
      {label}{!multiple && <Icon name="right" size={18}/>}
    </button>
    {multiple && <Popover disabled={disabled} label="更多编译选项" trigger={<Icon name="down" size={16}/>}>{close=>
      <button onClick={()=>{close();run(true);}}><Icon name="list"/>编译全文</button>}</Popover>}
  </div>;
}
