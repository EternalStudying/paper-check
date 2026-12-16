import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { KIND_LABEL, type Diagnostic, type Doc, type Sentence } from "../lib/types.ts";
import { Dialog } from "./Dialog";

const states:Record<string,string> = {neutral:"可修改",open:"待修改",edited:"待重新编译",resolved:"已解决",ignored:"已忽略"};
type Props = {
  doc:Doc; sentences:Sentence[]; issues:Diagnostic[]; dirty:string[]; marked:Set<string>; busy:boolean;
  change:(s:Sentence)=>void; find:(s:Sentence)=>void; toggle:(d:Diagnostic)=>void;
};
type Line = {id:string;top:number;path:string;state:string; x:number;y:number};
function stateOf(items:Diagnostic[]) {
  if (!items.length) return "neutral";
  return items.some(d => d.state === "edited") ? "edited" : items.some(d => d.state === "open") ? "open"
    : items.some(d => d.state === "ignored") ? "ignored" : "resolved";
}

export function Proof({doc,sentences,issues,dirty,marked,busy,change,find,toggle}:Props) {
  const [active,setActive] = useState("");
  const [sheet,setSheet] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const [lines,setLines] = useState<Line[]>([]);
  const groups = sentences.map(s => {
    const items = issues.filter(d => d.sentenceId === s.id);
    return {s,items,state:dirty.includes(s.id) ? "edited" : stateOf(items)};
  }).filter(g => g.items.length || dirty.includes(g.s.id) || g.s.id === active);
  const ids = new Set(sentences.map(s => s.id));
  const signature = groups.map(g => g.s.id+g.state).join(",");
  useLayoutEffect(() => {
    const node = root.current!;
    const margin = node.querySelector<HTMLElement>("aside")!;
    const article = node.querySelector("article")!;
    function align() {
      if (!margin.offsetWidth) { setLines([]); return; }
      const base = node.getBoundingClientRect();
      const right = margin.getBoundingClientRect().left - base.left;
      const edge = article.getBoundingClientRect().right - base.left;
      let bottom = 0;
      const next:Line[] = [];
      for (const note of margin.querySelectorAll<HTMLElement>("[data-note]")) {
        const id = note.dataset.note!;
        const anchor = node.querySelector<HTMLElement>(`[data-sentence="${id}"]`)!;
        const rects = anchor.getClientRects();
        const rect = rects[rects.length-1];
        if (!rect) continue;
        const y = rect.bottom - base.top + 3;
        const x = Math.min(rect.right-base.left,edge);
        const top = Math.max(bottom, y-25);
        bottom = top + note.offsetHeight + 20;
        next.push({id,top,x,y,state:note.dataset.state!,path:`M${x},${y} H${edge+8} L${right-14},${top+22} H${right}`});
      }
      margin.style.height = bottom+"px";
      setLines(next);
    }
    const observer = new ResizeObserver(align);
    observer.observe(article);
    margin.querySelectorAll("[data-note]").forEach(n => observer.observe(n));
    window.addEventListener("resize",align);
    align();
    return () => {observer.disconnect(); window.removeEventListener("resize",align);};
  },[signature,active,doc]);

  function open(id:string) {
    root.current?.querySelector<HTMLElement>(`[data-sentence="${id}"]`)?.focus({preventScroll:true});
    setActive(id);
    if (matchMedia("(max-width: 800px)").matches) setSheet(id);
    else requestAnimationFrame(() => {
      const el = document.getElementById("note-"+id);
      el?.focus({preventScroll:true});
      el?.scrollIntoView({block:"nearest"});
    });
  }
  function details({s,items,state}:typeof groups[number],expanded:boolean):ReactNode {
    return <>
      {sheet ? <h3>{items.map(d => KIND_LABEL[d.kind]).join(" · ") || "修改这句"}{items.length || state === "edited" ? " · " + states[state] : ""}</h3> :
      <button className="note-title" aria-expanded={expanded} onClick={() => setActive(expanded ? "" : s.id)}>
        <span>{[...new Set(items.map(d => KIND_LABEL[d.kind]))].join(" · ") || "修改这句"}</span>
        <small>{items.length || state === "edited" ? states[state] : ""} {expanded ? "−" : "+"}</small>
      </button>}
      {!expanded && <p>{items[0]?.reason}</p>}
      {expanded && <>
        {items.map(d => <div key={d.id} className="issue">
          {items.length > 1 && <b>{KIND_LABEL[d.kind]} · {states[d.state]}</b>}
          <p>{d.reason}</p>
          <p>{d.direction}</p>
          {d.suggestion && <blockquote><small>建议句</small>{d.suggestion}</blockquote>}
          <div className="actions">
            {d.state === "open" && d.suggestion && <button disabled={busy} onClick={() => change({...s,text:d.suggestion})}>接受建议句</button>}
            {(d.state === "open" || d.state === "ignored") &&
              <button disabled={busy} onClick={() => toggle(d)}>{d.state === "ignored" ? "恢复报错" : "忽略报错"}</button>}
          </div>
        </div>)}
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => find(s)}>找证据</button>
          <Edit sentence={s} busy={busy} change={change}/>
        </div>
      </>}
    </>;
  }
  const mobile = groups.find(g => g.s.id === sheet);
  return <div className="proof" ref={root}>
    <article>
      {doc.title && <h1>{doc.title}</h1>}
      {doc.sections.map(sec => sec.paragraphs.some(p => p.sentences.some(s => ids.has(s.id))) &&
        <section key={sec.id}>
          {sec.title && <h2>{sec.title}</h2>}
          {sec.paragraphs.map(p => {
            const visible = p.sentences.filter(s => ids.has(s.id));
            return visible.length ? <p key={p.id}>{visible.map(s => {
              const g = groups.find(g => g.s.id === s.id);
              return <span key={s.id}>{s.gap}<span data-sentence={s.id} data-short={s.text.length < 3 || undefined} data-state={g?.state} role="button"
                aria-label={s.text+(g ? " "+states[g.state] : "")} tabIndex={0} className={active === s.id ? "current" : ""}
                onClick={() => open(s.id)} onKeyDown={e => {
                  if (e.key === "Enter" || e.key === " ") {e.preventDefault();open(s.id);}
                }}>{s.text}</span>{marked.has(s.id) && <sup>有证据</sup>}</span>;
            })}</p> : null;
          })}
        </section>)}
      {!!doc.references.length && <details><summary>原文参考文献 · {doc.references.length}</summary>
        {doc.references.map((r,i) => <p key={i}>[{doc.referenceNumbers?.[i] ?? i+1}] {r}</p>)}</details>}
    </article>
    <svg aria-hidden="true">{lines.map(l => <g key={l.id} data-state={l.state} opacity={active && active !== l.id ? 0.2 : 1}>
      <path d={l.path}/><circle cx={l.x} cy={l.y} r="2.5"/></g>)}</svg>
    <aside aria-label="本节报错">{groups.map(g =>
      <div id={"note-"+g.s.id} data-note={g.s.id} key={g.s.id} className="note" tabIndex={-1}
        style={{top:lines.find(l => l.id === g.s.id)?.top ?? 0}} data-state={g.state}>
        {details(g,active === g.s.id)}
      </div>)}
    </aside>
    {mobile && <Dialog title="这一句" close={() => {setSheet("");setActive("");}}>
      <p className="claim">{mobile.s.text}</p>
      <div data-state={mobile.state} className="sheet">{details(mobile,true)}</div>
    </Dialog>}
  </div>;
}

function Edit({sentence,busy,change}:{sentence:Sentence;busy:boolean;change:Props["change"]}) {
  const [editing,setEditing] = useState(false);
  const [text,setText] = useState(sentence.text);
  if (!editing) return <button disabled={busy} onClick={() => {setText(sentence.text);setEditing(true);}}>自己改这句</button>;
  return <div className="editor"><textarea aria-label="修改这句" autoFocus value={text} onChange={e => setText(e.target.value)}/>
    <button disabled={busy || !text.trim() || text.length > 6000} onClick={() => { change({...sentence,text:text.trim()}); setEditing(false); }}>保存修改</button>
    <button onClick={() => setEditing(false)}>取消</button>{text.length > 6000 && <p>这句超过 6000 字，请缩短。</p>}</div>;
}
