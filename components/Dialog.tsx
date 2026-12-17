import { Icon } from "./Icon.tsx";
import { useEffect, useRef, type ReactNode } from "react";

export function Dialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    const trigger = document.activeElement;
    node.showModal();
    node.querySelector("button")?.focus();
    return () => {
      node.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => {if (e.target === ref.current) close();}}>
    <div className="dialog-body">
      <header><h2>{title}</h2><button aria-label="关闭" onClick={close}><Icon name="close" size={20}/></button></header>
      <div className="dialog-content">{children}</div>
    </div>
  </dialog>;
}
