import { useState } from "react";
import { Finder } from "./Finder.tsx";
import { LocalFinder } from "./LocalFinder.tsx";
import { Icon } from "./Icon.tsx";
import { counts } from "../lib/desk.ts";
import type { Work } from "../lib/work.ts";
import type { Paper, Sentence } from "../lib/types.ts";
import type { Connection } from "../lib/shelf.ts";
import { AccessForm } from "./Controls.tsx";

type Props = {
  sentence:Sentence;work:Work;service:Connection;update:(items:Paper[])=>void;
  choose:(p:Paper,confirmed:boolean)=>void;back:()=>void;grant:(s:Connection)=>void;start:boolean;
};
export function EvidenceSearch({sentence,work,service,back,grant,choose,update,start}:Props) {
  const intelligent=work.online && service.mode!=="local";
  const [tab,setTab]=useState(intelligent?"智能检索":service.access==="locked"?"手动录入":"关键词检索");
  const [auto,setAuto]=useState(start);
  const chosen=work.evidence.filter(e=>e.sentenceId===sentence.id && counts(e)).map(e=>e.paper.key);
  const options=intelligent?["智能检索","关键词检索","手动录入"]:["关键词检索","手动录入"];
  return <section className="records discovery">
    <div className="query-intro">
      <button className="quiet" onClick={back}><Icon name="back" size={16}/>返回原句</button>
      <h2>找证据</h2>
      <blockquote>{sentence.text}</blockquote>
    </div>
    <div className="results-pane">
      <div className="inline-tabs" role="group" aria-label="证据来源">
        {options.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{setAuto(false);setTab(t);}}>{t}</button>)}
      </div>
      {service.access==="locked" && tab!=="手动录入" ?
        <AccessForm onGrant={grant}/> :
        tab==="智能检索" && intelligent ?
        <Finder sentence={sentence} papers={work.results[sentence.id]||[]} chosen={chosen} auto={auto} update={update} choose={choose}/> :
        <LocalFinder manual={tab==="手动录入"} chosen={chosen} choose={choose}/>}
    </div>
  </section>;
}
