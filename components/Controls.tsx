import { useState, type ReactNode } from "react";
import { connection, type Connection } from "../lib/shelf.ts";
import { post, explain } from "../lib/client.ts";
import { Icon } from "./Icon.tsx";
import { Button, Choices } from "./Actions.tsx";
import { Picker, Popover } from "./Popover.tsx";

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
    <Button type="submit" variant="primary" disabled={pending || !code.trim()} aria-busy={pending}>{pending?"正在验证…":"验证"}</Button>
    {cancel && <Button variant="quiet" onClick={cancel}>取消</Button>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

export function ModeSwitch({service,online,disabled,change,unlock,archived}:{
  service:Connection;online:boolean;disabled:boolean;change:(v:boolean)=>void;unlock:()=>void;archived?:boolean;
}) {
  if (service.mode==="mock") return <span className="stamp">模拟服务</span>;
  if (service.mode==="local" && !archived) return <a href="/privacy" className="single-mode"><Icon name="local" size={17}/>本地检查</a>;
  const locked=!archived && service.access==="locked";
  return <Choices label="检查方式" className="mode-switch" disabled={disabled} value={online?"ai":"local"}
    options={[
      {value:"local",icon:"local",label:"本地检查"},
      {value:"ai",icon:archived?"history":locked?"lock":"ai",label:archived?"AI 记录":"AI 检查"},
    ]} choose={next=>next==="ai" && locked ? unlock() : change(next==="ai")}/>;
}

export function NoticeBar({children,close,warning=false}:{children:ReactNode;close?:()=>void;warning?:boolean}) {
  return <div className={"notice-bar"+(warning?" alert":"")} role={warning?"alert":"status"}>
    <Icon name="warning" size={17}/><div>{children}</div>
    {close && <Button aria-label="关闭提示" variant="quiet" onClick={close}><Icon name="close" size={16}/></Button>}
  </div>;
}

export function Chapter({sections,index,disabled,select}:{sections:{label:string}[];index:number;disabled:boolean;select:(v:number)=>void}) {
  if (sections.length<=1) return null;
  return <div className="chapters">
    <Button disabled={!index || disabled} variant="quiet" aria-label="上一节" title="上一节" onClick={()=>select(index-1)}><Icon name="prev"/></Button>
    <Picker label="编译范围" variant="chapter" value={String(index)} disabled={disabled}
      items={sections.map((s,i)=>({value:String(i),label:s.label}))} choose={next=>select(Number(next))}/>
    <Button disabled={index===sections.length-1 || disabled} variant="quiet" aria-label="下一节" title="下一节" onClick={()=>select(index+1)}><Icon name="next"/></Button>
  </div>;
}

export type CompileProgress={current:number;total:number};

export function CompileButton({disabled,multiple,label,progress,run,stop}:{
  disabled:boolean;multiple:boolean;label:string;progress?:CompileProgress;run:(all:boolean)=>void;stop:()=>void;
}) {
  if (progress) return <div className="working">
    <span role="status" aria-live="polite">
      <Icon name="loading" size={16}/>
      <span className={progress.total>1?"progress-label":undefined}>正在编译</span>
      {progress.total>1 && <span>{progress.current} / {progress.total}</span>}
    </span>
    <Button variant="quiet" onClick={stop} title="取消编译" aria-label="取消编译"><Icon name="close"/></Button>
  </div>;
  return <div className={"run-check"+(multiple?" split":"")}>
    <Button variant="primary" className="compile" disabled={disabled} onClick={()=>run(false)}>
      {label}{!multiple && <span className="go-arrow" aria-hidden="true"><Icon name="right"/><Icon name="right"/></span>}
    </Button>
    {multiple && <Popover variant="compile-menu" disabled={disabled} label="更多编译选项" trigger={<Icon name="down" size={16}/>}>
      {MenuItem=><MenuItem onClick={()=>run(true)}><Icon name="list"/>编译全文</MenuItem>}
    </Popover>}
  </div>;
}
