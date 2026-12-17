import { Dialog } from "./Dialog.tsx";
import { formatReference } from "../lib/gbt.ts";
import type { Evidence, Sentence } from "../lib/types.ts";

export function EvidenceList({items,sentences,close,review}:{
  items:Evidence[]; sentences:Sentence[]; close:()=>void; review:(e:Evidence,keep:boolean)=>void
}) {
  return <Dialog title="证据清单" close={close}>
    <p>改过句子后，已选证据要重新确认，确认前不参与撤证和导出。</p>
    {!items.length && <p>暂无新增证据。</p>}
    {items.map(e=><section key={e.sentenceId+"|"+e.paper.key} className="paper">
      <small>{e.needsReview ? "待确认" : "已选用"}，{e.paper.manual ? "手动录入，未联网核实" : (e.paper.verified ? "已核实" : "未核实") + "，" + e.paper.level}，{e.confirmedByUser ? "本人确认" : "AI 判断"}</small>
      <p className="claim">{sentences.find(s=>s.id===e.sentenceId)?.text}</p>
      <p className="secondary">{formatReference(e.paper)}</p>
      {e.paper.quote && <blockquote>{e.paper.quote} {e.paper.quotePage && "（PDF 第 "+e.paper.quotePage+" 页）"}</blockquote>}
      <div className="actions">
        {/^https?:\/\//i.test(e.paper.url) && <a href={e.paper.url} target="_blank" rel="noopener noreferrer">打开原文 ↗</a>}
        {e.needsReview && <button className="primary" onClick={()=>review(e,true)}>确认支持</button>}
        <button onClick={()=>review(e,false)}>移除关联</button>
      </div>
    </section>)}
  </Dialog>;
}
