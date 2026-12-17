import { useEffect, useRef, useState } from "react";
import { events, explain, post } from "../lib/client.ts";
import { norm } from "../lib/text.ts";
import { formatReference } from "../lib/gbt.ts";
import { pdfPages } from "../lib/pdf.ts";
import { LIMITS } from "../lib/limits.ts";
import { siteOf } from "../lib/sites.ts";
import { pasteCitation } from "../lib/cites.ts";
import type { Paper, Sentence } from "../lib/types.ts";
import { Dialog } from "./Dialog";

type Props = {
  sentence: Sentence; papers:Paper[]; chosen:string[]; close:()=>void;
  update:(papers:Paper[])=>void; choose:(paper:Paper,confirmed:boolean)=>void;
};
const relation = {supports:"支持",opposes:"反对",qualifies:"部分支持",unclear:"不明确"};
export function Finder({sentence,papers,chosen,close,update,choose}:Props) {
  const [busy,setBusy] = useState(false);
  const [stage,setStage] = useState("");
  const [notices,setNotices] = useState<string[]>([]);
  const mounted = useRef(false);
  const running = useRef(false);
  const warn = (s:string) => setNotices(v => [...new Set([...v,s])]);
  async function run(fn:()=>Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotices([]);
    try { await fn(); }
    catch (e) { setStage(""); warn(explain(e)); }
    finally { running.current = false; setBusy(false); }
  }
  function search() {
    void run(async () => {
      setStage("正在准备检索词…");
      const exclude = papers.flatMap(p => [p.key,norm(p.title)]);
      const res = await post("evidence",{claim:sentence.text,exclude});
      await events(res,e => {
        if (!mounted.current) return;
        if (e.type === "step") {
          if (/结果可能不全|限流|没能|不可用|失败|没有找到/.test(e.text)) warn(e.text);
          else setStage(e.text);
        }
        if (e.type === "papers") update(e.papers);
        if (e.type === "paper") update([e.paper]);
        if (e.type === "done") setStage(e.note);
      });
    });
  }
  useEffect(() => {
    mounted.current = true;
    if (!papers.length) search();
    return () => { mounted.current = false; };
  },[]);
  function upload(paper:Paper,file:File) {
    void run(async () => {
      setStage("正在读取 PDF…");
      if (file.size > LIMITS.file) throw new Error("PDF 过大，请压缩到 15 MB 以内。");
      const pages = await pdfPages(new Uint8Array(await file.arrayBuffer())).catch(e => {
        throw new Error(/[一-鿿]/.test(explain(e)) ? explain(e) : "打不开 PDF，请选择未加密、可复制文字的文件。");
      });
      setStage("正在核对题名和原句…");
      const result = await (await post("read",{claim:sentence.text,title:paper.title,pages})).json();
      if (result.mismatch) throw new Error(result.warning);
      if (mounted.current) update([{...paper,...result.judgment}]);
      setStage("已读完 PDF，请核对原句。");
    });
  }
  return <Dialog title="找证据" close={close}>
    <p className="claim">{sentence.text}</p>
    <p role="status">{stage}</p>
    {notices.map(n => <p className="warning" key={n}>{n}</p>)}
    {papers.map(p => <section className="paper" key={p.key}>
      <div className="paper-meta">
        <small>{p.verified ? "已核实" : `未核实${siteOf(p.url) && "（" + siteOf(p.url) + "）"}`}{p.level !== "仅题录" && "，"+p.level}</small>
        {p.level !== "仅题录" ? <strong data-relation={p.relation}>{relation[p.relation]}</strong>
          : p.verified && <small>需自读原文</small>}
      </div>
      <h3>{p.title}</h3>
      {(p.verified || p.venue) && <>
        <p className="secondary">{p.verified ? formatReference(p) : `《${p.venue}》${p.year}年${p.issue && `第${p.issue}期`}`}</p>
        {p.level !== "仅题录" && <p>{p.reason}</p>}
        {p.quote && <blockquote>“{p.quote}” {p.quotePage ? "（PDF 第 "+p.quotePage+" 页）" : "（摘要）"}</blockquote>}
      </>}
      <div className="actions">
        {/^https?:\/\//i.test(p.url) && <a target="_blank" rel="noopener noreferrer" href={p.url}>打开原文 ↗</a>}
        {p.verified && (chosen.includes(p.key) ? <b>已选用</b> : <>
          {p.relation === "supports" && p.level !== "仅题录" &&
            <button disabled={busy} className="primary" onClick={() => choose(p,false)}>选用</button>}
          {p.relation !== "opposes" && (p.relation === "unclear" || p.relation === "qualifies" || p.level === "仅题录") &&
            <button disabled={busy} onClick={() => choose(p,true)}>我读过了，它支持这句</button>}
          {p.level !== "全文" && <label className="file">上传 PDF<input disabled={busy} type="file" accept=".pdf"
            onChange={e => {const file = e.target.files?.[0];e.target.value="";if(file) upload(p,file);}}/></label>}
        </>)}
        {!p.verified && siteOf(p.url) && (chosen.includes(p.key) ? <b>已选用</b>
          : p.relation !== "opposes" && <Paste paper={p} busy={busy} choose={choose}/>)}
      </div>
    </section>)}
    <p className="secondary">“未核实”只表示数据库里没查到，不等于造假。知网、维普、万方的论文，读过原文并粘贴引用格式就能选用。上传 PDF 只发送文字。</p>
    <button disabled={busy} onClick={search}>{papers.length ? "继续找" : "重新找"}</button>
  </Dialog>;
}

function Paste({paper,busy,choose}:{paper:Paper;busy:boolean;choose:Props["choose"]}) {
  const [open,setOpen] = useState(false);
  const [text,setText] = useState("");
  const [error,setError] = useState("");
  const site = siteOf(paper.url);
  if (!open) return <button disabled={busy} onClick={() => setOpen(true)}>我读过了，它支持这句</button>;
  return <div className="editor">
    <p>在{site}点“引用”，把 GB/T 7714 格式粘贴到这里。</p>
    <textarea aria-label="粘贴引用格式" autoFocus value={text} placeholder="作者. 题名[J]. 刊名, 年份, 卷(期): 页码."
      onChange={e => {setText(e.target.value);setError("");}}/>
    {error && <p role="alert">{error}</p>}
    <div className="actions">
      <button className="primary" disabled={busy || !text.trim()} onClick={() => {
        try { choose(pasteCitation(text,paper),true); } catch (e) { setError(explain(e)); }
      }}>选用</button>
      <button onClick={() => setOpen(false)}>取消</button>
    </div>
  </div>;
}
