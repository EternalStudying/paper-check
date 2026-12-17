import { useEffect, useId, useRef, useState, type ReactNode } from "react";

// 有多个选项的操作贴着触发按钮展开。点击外部或按 Esc 关闭，不锁定正文滚动。
export function Popover({label,trigger,children,disabled,variant=""}:{
  label:string;trigger:ReactNode;children:(close:()=>void)=>ReactNode;disabled?:boolean;variant?:string;
}) {
  const [open,setOpen]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  const control=useRef<HTMLButtonElement>(null);
  const id=useId();
  function close() {
    setOpen(false);
    control.current?.focus({preventScroll:true});
  }
  useEffect(()=>{
    if(!open) return;
    function outside(e:Event){ if(!ref.current?.contains(e.target as Node)) setOpen(false); }
    function escape(e:KeyboardEvent){ if(e.key==="Escape") close(); }
    document.addEventListener("pointerdown",outside);
    document.addEventListener("focusin",outside);
    document.addEventListener("keydown",escape);
    return ()=>{
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("focusin",outside);
      document.removeEventListener("keydown",escape);
    };
  },[open]);
  return <div className={'popover '+variant} ref={ref}>
    <button aria-label={label} title={label} ref={control} disabled={disabled} aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>setOpen(!open)} onKeyDown={e=>{
        if(e.key==="ArrowDown"){e.preventDefault();setOpen(true);requestAnimationFrame(()=>ref.current?.querySelector<HTMLElement>(".options button")?.focus());}
      }}>{trigger}</button>
    {open && <div className="options" role="group" aria-label={label} id={id}>{children(close)}</div>}
  </div>;
}
