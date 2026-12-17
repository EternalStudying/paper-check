import { Dialog } from "./Dialog.tsx";
import { formatReference } from "../lib/gbt.ts";
import type { Evidence, Sentence } from "../lib/types.ts";

export function EvidenceList({items,sentences,close,review}:{
  items:Evidence[]; sentences:Sentence[]; close:()=>void; review:(e:Evidence,keep:boolean)=>void
}) {
  return <Dialog title="证据清单" close={close}>
    <p>改写论断后，请重新核对依据。待复核的文献暂不参与撤证和导出。移除只解除本句与新增证据的关联，保留原稿自带的引用。</p>
    {!items.length && <p>还没有新增证据。点原句，再点「找证据」。</p>}
    {items.map(e=><section key={e.sentenceId+"|"+e.paper.key} className="paper">
      <small>{e.needsReview ? "待复核" : "已选用"} · {e.paper.manual ? "作者摘录 · 未联网核实" : (e.paper.verified ? "已查到题录" : "未核实") + " · " + e.paper.level} · {e.confirmedByUser ? "作者确认" : "模型判断"}</small>
      <p className="claim">{sentences.find(s=>s.id===e.sentenceId)?.text}</p>
      <p className="secondary">{formatReference(e.paper)}</p>
      {e.paper.quote && <blockquote>{e.paper.quote} {e.paper.quotePage && " · PDF 第 "+e.paper.quotePage+" 页"}</blockquote>}
      <div className="actions">
        {/^https?:\/\//i.test(e.paper.url) && <a href={e.paper.url} target="_blank" rel="noopener noreferrer">打开原文 ↗</a>}
        {e.needsReview && <button className="primary" onClick={()=>review(e,true)}>仍支持这句</button>}
        <button onClick={()=>review(e,false)}>移除关联</button>
      </div>
    </section>)}
  </Dialog>;
}
