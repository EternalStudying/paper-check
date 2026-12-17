import { Button } from "./Actions.tsx";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon.tsx";
import { manualPaper } from "../lib/local.ts";
import { formatReference } from "../lib/gbt.ts";
import { post, explain } from "../lib/client.ts";
import { norm } from "../lib/text.ts";
import type { Paper } from "../lib/types.ts";

type Props = {
  manual:boolean;chosen:string[];
  choose:(paper:Paper,confirmed:boolean)=>void;
};

export function LocalFinder({manual,choose,chosen}:Props) {
  const [term,setTerm] = useState("");
  const [citation,setCitation] = useState("");
  const [quote,setQuote] = useState("");
  const [papers,setPapers] = useState<Paper[]>([]);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const current=useRef<AbortController|null>(null);
  useEffect(()=>()=>current.current?.abort(),[]);
  async function search() {
    const controller=new AbortController();
    current.current=controller;
    setBusy(true);
    setPapers([]);
    setMessage("正在查询文献库…");
    try {
      const result = await (await post("search",{term},controller.signal)).json();
      setPapers(result.papers);
      setMessage([result.papers.length?"":result.warnings?.length?"暂时无法核对。":"没查到文献，试试其他关键词。",...result.warnings].join(" "));
    } catch(e) { setMessage(explain(e)); }
    finally { setBusy(false); }
  }
  return <div className="finder-results">
    <div hidden={manual}>
    <form className="keyword-search" onSubmit={e=>{e.preventDefault();void search();}}>
      <label>按关键词查文献
        <input type="search" placeholder="例如　平台劳动 时间控制" maxLength={120} value={term} onChange={e=>setTerm(e.target.value)}/>
      </label>
      <Button type="submit" variant="primary" disabled={busy || norm(term).length<2} aria-busy={busy}><Icon name={busy?"loading":"search"} size={16}/>联网查询</Button>
      <small>仅将关键词发送给 Crossref 和 OpenAlex</small>
    </form>
    <p role="status">{message}</p>
    {papers.map(p=><section className="paper" key={p.key}>
      <small>来自文献库，需自读原文</small>
      <h3>{p.title}</h3>
      <p className="secondary">{formatReference(p)}</p>
      <div className="actions">
        <a target="_blank" rel="noopener noreferrer" href={p.url}>打开原文<Icon name="outside" size={14}/></a>
        {chosen.includes(p.key) ? <b>已选用</b> : <Button onClick={()=>choose(p,true)}>我读过了，它支持这句</Button>}
      </div>
    </section>)}
    </div>
    <form hidden={!manual} className="manual-entry" onSubmit={e=>{
      e.preventDefault();
      try { choose(manualPaper(citation,quote),true); } catch(err) {setError(explain(err));}
    }}>
      <label>文末条目<textarea maxLength={1500} placeholder="作者. 题名[J]. 刊名, 年份, 卷(期): 页码." value={citation} onChange={e=>setCitation(e.target.value)}/></label>
      <label>原文依据<textarea placeholder="粘贴支持这句的原文，可附页码" maxLength={1000} value={quote} onChange={e=>setQuote(e.target.value)}/></label>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" variant="primary" disabled={!citation.trim() || !quote.trim()}>确认选用</Button>
    </form>
  </div>;
}
