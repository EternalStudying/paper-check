import { useState } from "react";
import { Dialog } from "./Dialog.tsx";
import { manualPaper } from "../lib/local.ts";
import { formatReference } from "../lib/gbt.ts";
import { post, explain } from "../lib/client.ts";
import { norm } from "../lib/text.ts";
import type { Paper, Sentence } from "../lib/types.ts";

type Props = {
  sentence:Sentence; close:()=>void; chosen:string[];
  choose:(paper:Paper,confirmed:boolean)=>void;
};

export function LocalFinder({sentence,close,choose,chosen}:Props) {
  const [term,setTerm] = useState("");
  const [citation,setCitation] = useState("");
  const [quote,setQuote] = useState("");
  const [papers,setPapers] = useState<Paper[]>([]);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  async function search() {
    setBusy(true);
    setPapers([]);
    setMessage("正在查询文献库…");
    try {
      const result = await (await post("search",{term})).json();
      setPapers(result.papers);
      setMessage([result.papers.length ? "仅题录 · 请打开原文自行判断是否支持。" : "没有查到题录。可换关键词或手动录入。",...result.warnings].join(" "));
    } catch(e) { setMessage(explain(e)); }
    finally { setBusy(false); }
  }
  return <Dialog title="找证据" close={close}>
    <p className="claim">{sentence.text}</p>
    <form onSubmit={e=>{e.preventDefault(); void search();}}>
      <label>按关键词查文献
        <input type="search" placeholder="例如　平台劳动 时间控制" maxLength={120} value={term} onChange={e=>setTerm(e.target.value)}/>
      </label>
      <small>点击查询才会把上方关键词发送给 Crossref 和 OpenAlex。不会自动发送原句。</small>
      <button disabled={busy || norm(term).length<2}>联网查询</button>
    </form>
    <p role="status">{message}</p>
    {papers.map(p=><section className="paper" key={p.key}>
      <small>数据库题录 · 支持关系待确认</small>
      <h3>{p.title}</h3>
      <p className="secondary">{formatReference(p)}</p>
      <div className="actions">
        <a target="_blank" rel="noopener noreferrer" href={p.url}>打开原文 ↗</a>
        {chosen.includes(p.key) ? <b>已选用</b> : <button onClick={()=>choose(p,true)}>我读过了，它支持这句</button>}
      </div>
    </section>)}
    <form className="paper" onSubmit={e=>{
      e.preventDefault();
      try { choose(manualPaper(citation,quote),true); } catch(err) {setError(explain(err));}
    }}>
      <h3>录入读过的文献</h3>
      <small>离线可用。摘录保存在证据清单中，可下载复核清单留存。论文中只插入引用和文末条目。</small>
      <label>文末条目<textarea placeholder="作者. 题名[J]. 刊名, 年份, 卷(期): 页码." maxLength={1500} value={citation} onChange={e=>setCitation(e.target.value)}/></label>
      <label>原文依据<textarea placeholder="粘贴能支持此句的原文，可附页码" maxLength={1000} value={quote} onChange={e=>setQuote(e.target.value)}/></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={!citation.trim() || !quote.trim()}>确认支持并选用</button>
    </form>
  </Dialog>;
}
