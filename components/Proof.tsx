import { Button } from "./Actions.tsx";
import { useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { KIND_LABEL, type Diagnostic, type Doc, type Sentence } from "../lib/types.ts";
import { placeNotes } from "./noteLayout.ts";
import { Icon } from "./Icon.tsx";

const states:Record<string,string> = {neutral:"可修改",open:"待修改",edited:"待重新编译",resolved:"已解决",ignored:"已忽略"};
export type ProofHandle = { locate:(sentenceIds:string[],kind?:string)=>void };
type Props = {
  ref?:Ref<ProofHandle>;
  doc:Doc; sentences:Sentence[]; issues:Diagnostic[]; dirty:string[]; marked:Set<string>; busy:boolean;
  change:(s:Sentence)=>void; find:(s:Sentence)=>void; toggle:(d:Diagnostic)=>void;
};
type Line = {id:string;top:number;path:string;state:string; x:number;y:number};
function stateOf(items:Diagnostic[]) {
  if (!items.length) return "neutral";
  return items.some(d => d.state === "edited") ? "edited" : items.some(d => d.state === "open") ? "open"
    : items.some(d => d.state === "ignored") ? "ignored" : "resolved";
}

export function Proof({ref,doc,sentences,issues,dirty,marked,busy,change,find,toggle}:Props) {
  const [active,setActive] = useState("");
  const [selected,setSelected]=useState("");
  const [compact,setCompact] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const lastJump = useRef({group:"",id:""});
  const [lines,setLines] = useState<Line[]>([]);
  const [dense,setDense] = useState(false);
  const groups = sentences.map(s => {
    const items = issues.filter(d => d.sentenceId === s.id);
    return {s,items,kind:((s.id===active && items.find(d=>d.id===selected)) || items.find(d => d.state === "open") || items[0])?.kind,
      state:dirty.includes(s.id) ? "edited" : stateOf(items)};
  }).filter(g => g.items.length || dirty.includes(g.s.id) || g.s.id === active);
  const ids = new Set(sentences.map(s => s.id));
  const remaining = groups.filter(g=>g.state==="open");
  const byId = new Map(groups.map(g=>[g.s.id,g]));
  const signature = groups.map(g => g.s.id+g.state).join(",");
  useLayoutEffect(()=>{
    const screen=matchMedia("(max-width: 800px)");
    const change=()=>setCompact(screen.matches);
    change();
    screen.addEventListener("change",change);
    return ()=>screen.removeEventListener("change",change);
  },[]);
  useLayoutEffect(() => {
    const node = root.current!;
    const margin = node.querySelector<HTMLElement>("aside")!;
    const article = node.querySelector("article")!;
    function align() {
      if (!margin.offsetWidth) { setLines(old=>old.length?[]:old); return; }
      const base = node.getBoundingClientRect();
      const right = margin.getBoundingClientRect().left - base.left;
      const edge = article.getBoundingClientRect().right - base.left;
      const next:Line[] = [];
      const measurements = [];
      for (const note of margin.querySelectorAll<HTMLElement>("[data-note]")) {
        const id = note.dataset.note!;
        const anchor = node.querySelector<HTMLElement>(`[data-sentence="${id}"]`)!;
        const rects = anchor.getClientRects();
        const rect = rects[rects.length-1];
        if (!rect) continue;
        const y = rect.bottom - base.top;
        const x = Math.min(rect.right-base.left,edge);
        measurements.push({y,height:note.offsetHeight,expanded:id===active});
        next.push({id,top:0,x,y,state:note.dataset.state!,path:""});
      }
      const positions = placeNotes(measurements,article.offsetHeight,parseFloat(getComputedStyle(article).lineHeight));
      setDense(!positions);
      if (!positions) {
        margin.style.height = "";
        setLines([]);
        return;
      }
      const mid = (edge+right)/2;
      next.forEach((line,i) => {
        const {top,end} = positions[i];
        line.top = top;
        line.path = `M${line.x},${line.y} H${edge} C${mid},${line.y} ${mid},${end} ${right},${end}`;
      });
      margin.style.height = (positions.at(-1)?.bottom ?? 0)+"px";
      setLines(next);
    }
    const observer = new ResizeObserver(align);
    observer.observe(article);
    margin.querySelectorAll("[data-note]").forEach(n => observer.observe(n));
    window.addEventListener("resize",align);
    align();
    return () => {observer.disconnect(); window.removeEventListener("resize",align);};
  },[signature,active,selected,doc,dense,compact]);

  useImperativeHandle(ref,()=>({
    locate(sentenceIds,kind) {
      const targets = sentences.filter(s=>sentenceIds.includes(s.id));
      if (!targets.length) return;
      const group = kind+"-"+sentenceIds.join(",");
      const current = group===lastJump.current.group ? targets.findIndex(s=>s.id===lastJump.current.id) : -1;
      const {id} = targets[(current+1)%targets.length];
      lastJump.current = {group,id};
      root.current?.querySelector<HTMLElement>(`[data-sentence="${id}"]`)?.scrollIntoView({block:"center"});
      open(id,kind);
    }
  }));

  function open(id:string,kind?:string) {
    setSelected(issues.find(d=>d.sentenceId===id && d.kind===kind && d.state==="open")?.id || "");
    const anchor = root.current?.querySelector<HTMLElement>(`[data-sentence="${id}"]`);
    anchor?.focus({preventScroll:true});
    const mobile = matchMedia("(max-width: 800px)").matches;
    if (dense && !mobile) anchor?.scrollIntoView({block:"nearest"});
    setActive(id);
    if (mobile) requestAnimationFrame(()=>{
      const card=document.getElementById("inline-"+id);
      if (!card) return;
      card.focus({preventScroll:true});
      card.scrollIntoView({block:"nearest"});
    });
    else requestAnimationFrame(() => {
      const el = document.getElementById("note-"+id);
      el?.querySelector<HTMLElement>('[aria-pressed="true"],.fold-note')?.focus({preventScroll:true});
      el?.scrollIntoView({block:"nearest"});
    });
  }
  function step(delta:number) {
    const list=delta>0 ? remaining : remaining.slice().reverse();
    const from=sentences.findIndex(s=>s.id===active);
    const to=list.find(g=>(sentences.indexOf(g.s)-from)*delta>0) || list[0];
    if(!to || to.s.id===active) return;
    open(to.s.id);
  }
  function details({s,items,state}:typeof groups[number],expanded:boolean):ReactNode {
    const labels=[...new Set(items.map(d=>KIND_LABEL[d.kind]))].join("、");
    const current=items.find(d=>d.id===selected) || items.find(d=>d.state==="open") || items[0];
    if(!expanded) return <>
      <button className="note-title" aria-expanded={false} onClick={()=>open(s.id)}>
        <span>{state==="edited"?"已修改":labels || "原句"}</span>
        <small>{state!=="open" && state!=="neutral" && states[state]}<Icon name="down" size={15}/></small>
      </button>
      <p className="preview">{dense || state==="edited"?s.text:current?.reason}</p>
    </>;
    return <>
      <div className="note-header">
        {items.length>1 && state!=="edited" ? <div className="note-kinds" role="group" aria-label="切换本句问题">
          {items.map((d,i)=><button key={d.id} data-kind={d.kind} data-state={d.state} aria-pressed={d.id===current?.id}
            onClick={()=>setSelected(d.id)}>{KIND_LABEL[d.kind]}{items.filter(x=>x.kind===d.kind).length>1?" "+(i+1):""}</button>)}
        </div> : <strong>{state==="edited"?"待重新编译":labels || "原句"}</strong>}
        <div className="note-nav">
          {remaining.some(g=>g.s.id!==active) && <>
            <Button variant="quiet" aria-label="上一处问题" title="上一处问题" onClick={()=>step(-1)}><Icon name="prev" size={15}/></Button>
            <Button variant="quiet" aria-label="下一处问题" title="下一处问题" onClick={()=>step(1)}><Icon name="next" size={15}/></Button>
          </>}
          <Button variant="quiet" className="fold-note" aria-expanded={true} aria-label="收起批注" onClick={collapse}><Icon name="close" size={17}/></Button>
        </div>
      </div>
      {current && state!=="edited" && <div className="issue">
        {current.state!=="open" && <small>{states[current.state]}</small>}
        {current.state!=="resolved" && <p>{current.reason}</p>}
        {current.state==="open" && <p>{current.direction}</p>}
        {current.state==="open" && current.suggestion && <blockquote>
          <small>建议句</small>{current.suggestion}
          <button className="text-button" disabled={busy} onClick={()=>change({...s,text:current.suggestion})}><Icon name="check" size={15}/>采用建议句</button>
        </blockquote>}
      </div>}
      <div className="actions">
        <Button variant="primary" disabled={busy} onClick={()=>find(s)}><Icon name="search" size={15}/>找证据</Button>
        <Edit sentence={s} busy={busy} change={change}/>
        {current && (current.state==="open" || current.state==="ignored") &&
          <Button variant="quiet" className="ignore" disabled={busy} onClick={()=>{setSelected(current.id); toggle(current);}}>
            {current.state==="ignored"?"恢复提醒":"忽略"}
          </Button>}
      </div>
    </>;
  }
  function collapse() {
    root.current?.querySelector<HTMLElement>(`[data-sentence="${active}"]`)?.focus({preventScroll:true});
    setActive("");
  }
  const mobile = compact && groups.find(g => g.s.id === active);
  return <div className={"proof"+(!groups.length?" unmarked":"")} ref={root}
    onKeyDown={e=>{if(e.key==="Escape" && active && !e.defaultPrevented)collapse();}}>
    <article>
      {doc.title && <h1>{doc.title}</h1>}
      {doc.sections.map(sec => sec.paragraphs.some(p => p.sentences.some(s => ids.has(s.id))) &&
        <section key={sec.id}>
          {sec.title && <h2>{sec.title}</h2>}
          {sec.paragraphs.map(p => {
            const visible = p.sentences.filter(s => ids.has(s.id));
            if(!visible.length)return null;
            const split=mobile?visible.findIndex(s=>s.id===mobile.s.id)+1:0;
            const render=(s:Sentence) => {
              const g = byId.get(s.id);
              return <span key={s.id}>{s.gap}<span data-sentence={s.id} data-short={s.text.length < 3 || undefined} data-state={g?.state} data-kind={g?.kind} role="button"
                aria-label={s.text+(g ? " "+states[g.state] : "")} tabIndex={0} className={active === s.id ? "current" : ""}
                aria-expanded={active===s.id}
                onClick={() => {
                  if (!window.getSelection()?.isCollapsed) return;
                  if (active===s.id) collapse(); else open(s.id);
                }} onKeyDown={e => {
                  if (e.key === "Enter" || e.key === " ") {e.preventDefault();if (active===s.id) collapse(); else open(s.id);}
                }}>{s.text}</span>{marked.has(s.id) && <sup aria-label="已选证据" title="已选证据"><Icon name="link" size={14}/></sup>}</span>;
            };
            return <div key={p.id} className="paragraph">
              <p>{(split?visible.slice(0,split):visible).map(render)}</p>
              {mobile && split>0 && <div role="region" aria-label="原句批注"
                id={"inline-"+mobile.s.id} key={mobile.s.id} tabIndex={-1} className="sheet" data-state={mobile.state} data-kind={mobile.kind}>
                {details(mobile,true)}
              </div>}
              {split>0 && split<visible.length && <p className="continued">{visible.slice(split).map(render)}</p>}
            </div>;
          })}
        </section>)}
      {!!doc.references.length && <details><summary><Icon name="book" size={16}/>原文参考文献（{doc.references.length}）<Icon name="down" size={15}/></summary>
        {doc.references.map((r,i) => <p key={i}>[{doc.referenceNumbers?.[i] ?? i+1}] {r}</p>)}</details>}
    </article>
    <svg aria-hidden="true">{lines.map(l => <g key={l.id} data-state={l.state} data-kind={byId.get(l.id)?.kind} opacity={active && active !== l.id ? 0.2 : 1}>
      <path d={l.path}/><circle cx={l.x} cy={l.y} r="2.5"/></g>)}</svg>
    <aside aria-label="本节报错" className={dense ? "dense" : undefined}>
      {dense && <div className="index-heading">逐句校阅 <small>{groups.length} 句</small></div>}
      {!compact && groups.map(g =>
      <div id={"note-"+g.s.id} data-note={g.s.id} key={g.s.id} className="note" tabIndex={-1}
        style={{top:lines.find(l => l.id === g.s.id)?.top}} data-state={g.state} data-kind={g.kind}>
        {details(g,active === g.s.id)}
      </div>)}
    </aside>
  </div>;
}

function Edit({sentence,busy,change}:{sentence:Sentence;busy:boolean;change:Props["change"]}) {
  const [editing,setEditing] = useState(false);
  const [text,setText] = useState(sentence.text);
  if (!editing) return <Button disabled={busy} onClick={() => {setText(sentence.text);setEditing(true);}}><Icon name="edit" size={15}/>修改这句</Button>;
  function save() {
    if(!busy && text.trim() && text.length<=6000) {
      if(text.trim()!==sentence.text)change({...sentence,text:text.trim()});
      setEditing(false);
    }
  }
  return <div className="editor"><textarea aria-label="修改这句" autoFocus value={text} onChange={e => setText(e.target.value)}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing) return;
      if(e.key==="Escape"){e.preventDefault();setEditing(false);}
      if(e.key==="Enter" && (e.ctrlKey || e.metaKey)){e.preventDefault();save();}
    }}/>
    <Button disabled={busy || !text.trim() || text.length > 6000} onClick={save}>保存修改</Button>
    <Button onClick={() => setEditing(false)}>取消</Button>{text.length > 6000 && <p>这句超过 6000 字，请缩短。</p>}</div>;
}
