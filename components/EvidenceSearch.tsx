import { Button, Choices } from "./Actions.tsx";
import { useState } from "react";
import { Finder } from "./Finder.tsx";
import { PdfLibrary } from "./PdfLibrary.tsx";
import { LocalFinder } from "./LocalFinder.tsx";
import { Icon } from "./Icon.tsx";
import { counts } from "../lib/desk.ts";
import type { Work } from "../lib/work.ts";
import type { Paper, Sentence } from "../lib/types.ts";
import type { Connection } from "../lib/shelf.ts";
import { AccessForm } from "./Controls.tsx";

type Props = {
  sentence:Sentence;work:Work;service:Connection;update:(items:Paper[])=>void;
  rememberField:(field:string)=>void;
  choose:(p:Paper,confirmed:boolean)=>void;back:()=>void;grant:(s:Connection)=>void;start:boolean;
};
export function EvidenceSearch({sentence,work,service,back,grant,choose,update,start,rememberField}:Props) {
  const intelligent=work.online && service.mode!=="local";
  const [tab,setTab]=useState(intelligent?"智能检索":service.access==="locked"?"手动录入":"关键词检索");
  const [auto,setAuto]=useState(start);
  const chosen=work.evidence.filter(e=>e.sentenceId===sentence.id && counts(e)).map(e=>e.paper.key);
  const options=[
    ...(intelligent?[{value:"智能检索",icon:"ai" as const}]:[]),
    {value:"关键词检索",icon:"search"},{value:"PDF 文献库",icon:"pdf"},{value:"手动录入",icon:"edit"}
  ] as const;
  return <section className="records discovery">
    <div className="query-intro">
      <Button variant="quiet" onClick={back}><Icon name="back" size={16}/>返回原句</Button>
      <h2>找证据</h2>
      <blockquote>{sentence.text}</blockquote>
    </div>
    <div className="results-pane">
      <Choices className="inline-tabs" label="证据来源" value={tab} options={options.map(t=>({...t,label:t.value}))}
        choose={next=>{setAuto(false);setTab(next);}}/>
      {tab==="PDF 文献库" ? <PdfLibrary service={service} sentence={sentence.text} choose={choose} chosen={chosen}/> :
        service.access==="locked" && tab!=="手动录入" ?
        <AccessForm onGrant={grant}/> :
        tab==="智能检索" && intelligent ?
        <Finder sentence={sentence} papers={work.results[sentence.id]||[]} chosen={chosen} auto={auto} update={update} choose={choose}/> :
        <LocalFinder lastField={work.searchField} rememberField={rememberField} sentence={sentence.text} manual={tab==="手动录入"} chosen={chosen} choose={choose}/>}
    </div>
  </section>;
}
