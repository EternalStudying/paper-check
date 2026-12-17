import { Button } from "./Actions.tsx";
import { useEffect, useRef, type ReactNode } from "react";
import { KIND_LABEL, type Diagnostic, type Sentence } from "../lib/types.ts";
import { Proof, type ProofHandle } from "./Proof.tsx";
import { Chapter } from "./Controls.tsx";
import { counts, viewDiagnostics, type Support } from "../lib/desk.ts";
import { existingReference } from "../lib/cites.ts";
import type { Work } from "../lib/work.ts";
import { Icon } from "./Icon.tsx";

type Props={
  w:Work;sections:{label:string;sentences:Sentence[]}[];supports:Support[];busy:boolean;
  change:(s:Sentence)=>void;toggle:(d:Diagnostic)=>void;find:(s:Sentence)=>void;select:(n:number)=>void;
  mode:ReactNode;compile:ReactNode;privacy:ReactNode;jump?:string;
};

export function Review({w,sections,supports,busy,change,toggle,find,select,mode,compile,privacy,jump}:Props) {
  const proof=useRef<ProofHandle>(null);
  const doc=w.doc!;
  const section=sections[w.index];
  const sentences=section?.sentences??[];
  const ids=new Set(sentences.map(s=>s.id));
  const withdrawn=new Set(w.withdrawn);
  const shown=viewDiagnostics(w.diagnostics,supports,withdrawn)
    .filter(d=>ids.has(d.sentenceId)).map(d=>w.hidden.includes(d.id)?{...d,state:"ignored" as const}:d);
  const open=shown.filter(d=>d.state==="open");
  const ignored=shown.filter(d=>d.state==="ignored").length;
  const solved=shown.filter(d=>d.state==="resolved").length;
  const skipped=w.checks.filter(c=>ids.has(c.sentenceId) && c.status==="skipped");
  const unchecked=sentences.filter(s=>!w.checked.includes(s.id) || w.dirty.includes(s.id)).length;
  const marked=new Set(w.evidence.filter(e=>{
    const i=existingReference(doc.references,e.paper);
    return counts(e) && !withdrawn.has(i>=0?"ref:"+i:e.paper.key);
  }).map(e=>e.sentenceId));

  useEffect(()=>{
    if (!jump) return;
    const frame=requestAnimationFrame(()=>proof.current?.locate([jump]));
    return ()=>cancelAnimationFrame(frame);
  },[jump,w.index]);

  return <section className="reading" aria-label="校阅结果">
    <div className="verdict">
      <h1>{!sentences.length || unchecked===sentences.length ? "本节待编译" :
        open.length ? <><em>{open.length}</em> 处待校阅</> :
        unchecked ? "修改待检查" : skipped.length ? "引用待核对" :
        <><Icon name="check" size={23}/>{ignored?"本节已处理":"未发现新问题"}</>}</h1>
      <div className="legend">
        {Object.entries(KIND_LABEL).map(([k,label])=>{
          const matches=open.filter(d=>d.kind===k);
          return matches.length>0 && <button key={k} className="chip" data-kind={k}
            title={"定位"+label+"的原句"} onClick={()=>proof.current?.locate(matches.map(d=>d.sentenceId),k)}>
            {label} {matches.length}</button>;
        })}
        {!!solved && <small className="approved">已解决 {solved}</small>}
        {!!ignored && <small>已忽略 {ignored}</small>}
        {unchecked>0 && unchecked<sentences.length && <small>{unchecked} 句待检查</small>}
      </div>
      <small className="reading-count">{sentences.reduce((n,s)=>n+s.text.length,0)} 字 · {sentences.length} 句</small>
    </div>
    <div className="window">
      <div className="toolbar">
        <Chapter sections={sections} index={w.index} disabled={busy} select={select}/>
        {mode}{compile}
        {privacy}
      </div>
      {!!skipped.length && <details className="skipped"><summary><Icon name="warning" size={16}/>{skipped.length} 处引用未完成核对<Icon name="down" size={15}/></summary>
        {[...new Set(skipped.map(c=>[c.marker,c.reference,c.detail].filter(Boolean).join(" ")))].map(text=><p key={text}>{text}</p>)}
      </details>}
      <Proof ref={proof} key={w.id+w.index+String(w.online)} doc={doc} sentences={sentences} issues={shown} dirty={w.dirty}
        marked={marked} busy={busy} change={change} find={find} toggle={toggle}/>
      {sections.length>1 && <div className="page-turn">
        <Button variant="quiet" disabled={!w.index || busy} onClick={()=>select(w.index-1)}><Icon name="prev"/>上一节</Button>
        <small>{w.index+1} / {sections.length}</small>
        <Button variant="quiet" disabled={w.index===sections.length-1 || busy} onClick={()=>select(w.index+1)}>下一节<Icon name="next"/></Button>
      </div>}
    </div>
  </section>;
}
