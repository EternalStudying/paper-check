import { ClaimAssessment } from "./ClaimAssessment.tsx";
import { Button } from "./Actions.tsx";
import { useEffect, useRef, useState } from "react";
import { events, explain, post } from "../lib/client.ts";
import { norm } from "../lib/text.ts";
import { formatReference } from "../lib/gbt.ts";
import { pdfPages } from "../lib/pdf.ts";
import { LIMITS } from "../lib/limits.ts";
import { siteOf } from "../lib/sites.ts";
import { pasteCitation } from "../lib/cites.ts";
import type { Paper, Sentence } from "../lib/types.ts";
import { Icon } from "./Icon.tsx";

type Props = {
  sentence: Sentence; papers:Paper[]; chosen:string[]; auto?:boolean;
  update:(papers:Paper[])=>void; choose:(paper:Paper,confirmed:boolean)=>void;
};
const relation = {supports:"支持",opposes:"反对",qualifies:"部分支持",unclear:"不明确"};
export function Finder({sentence,papers,chosen,auto,update,choose}:Props) {
  const [busy,setBusy] = useState(false);
  const [stage,setStage] = useState("");
  const [notices,setNotices] = useState<string[]>([]);
  const active=useRef<AbortController|null>(null);
  const warn=(s:string)=>setNotices(v=>[...new Set([...v,s])]);
  function stop() {
    active.current?.abort();
    active.current=null;
    setBusy(false);
    setStage("");
  }
  async function run(fn:(signal:AbortSignal)=>Promise<void>) {
    if(active.current) return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);
    setNotices([]);
    try {await fn(controller.signal);}
    catch(e){
      if(!controller.signal.aborted){
        setStage("");
        warn(explain(e));
      }
    } finally {
      if(active.current===controller){active.current=null;setBusy(false);}
    }
  }
  function search() {
    void run(async signal => {
      setStage("正在准备检索词…");
      const exclude = papers.flatMap(p => [p.key,norm(p.title)]);
      const res = await post("evidence",{claim:sentence.text,exclude},signal);
      await events(res,e => {
        if (signal.aborted) return;
        if (e.type === "step") {
          if (/结果可能不全|限流|没能|不可用|失败|没有找到/.test(e.text)) warn(e.text);
          else setStage(e.text);
        }
        if (e.type === "papers") update(e.papers);
        if (e.type === "paper") update([e.paper]);
        if (e.type === "done") setStage(e.note.startsWith("本批")?"":e.note);
      });
    });
  }
  useEffect(() => {
    // 只响应作者点下的查找操作。刷新页面、切回旧记录不能重复发送原句。
    const start=auto && !papers.length ? setTimeout(search,0) : undefined;
    return ()=>{clearTimeout(start);active.current?.abort();active.current=null;};
  },[]);
  function upload(paper:Paper,file:File) {
    void run(async signal => {
      setStage("正在读取 PDF…");
      if (file.size > LIMITS.file) throw new Error("PDF 过大，请压缩到 15 MB 以内。");
      const pages = await pdfPages(new Uint8Array(await file.arrayBuffer())).catch(e => {
        throw new Error(/[一-鿿]/.test(explain(e)) ? explain(e) : "打不开 PDF，请选择未加密、可复制文字的文件。");
      });
      signal.throwIfAborted();
      setStage("正在核对题名和原句…");
      const result = await (await post("read",{claim:sentence.text,title:paper.title,pages},signal)).json();
      if (result.mismatch) throw new Error(result.warning);
      signal.throwIfAborted();
      update([{...paper,...result.judgment}]);
      setStage("");
    });
  }
  return <div className="finder-results">
    <div className="finder-status">
      <span role="status">{busy && <Icon name="loading" size={16}/>}{stage || (papers.length ? papers.length+" 篇候选文献" : "")}</span>
      {busy ? <Button onClick={stop}>停止查找</Button> :
        <Button variant="primary" onClick={search}><Icon name="search" size={16}/>{papers.length?"继续找":"开始检索"}</Button>}
    </div>
    {notices.map(n => <p className="warning" key={n}>{n}</p>)}
    {papers.map(p => <section className="paper" key={p.key}>
      <div className="paper-meta">
        <small>{p.verified ? "已查到题录" : `未核实${siteOf(p.url) && "（" + siteOf(p.url) + "）"}`}{p.level !== "仅题录" && "，"+p.level}</small>
        {p.level !== "仅题录" ? <strong data-relation={p.relation}>{relation[p.relation]}</strong>
          : p.verified && <small>需自读原文</small>}
      </div>
      <h3>{p.title}</h3>
      {(p.verified || p.venue) && <>
        <p className="secondary">{p.verified ? formatReference(p) : `《${p.venue}》${p.year}年${p.issue && `第${p.issue}期`}`}</p>
        {p.level !== "仅题录" && <p>{p.reason}</p>}
        {p.quote && <blockquote>“{p.quote}” {p.quotePage ? "（PDF 第 "+p.quotePage+" 页）" : "（摘要）"}</blockquote>}
      </>}
      {p.quote && <ClaimAssessment sentence={sentence.text} source={p.quote} scope="引文范围"/>}
      <div className="actions">
        {/^https?:\/\//i.test(p.url) && <a target="_blank" rel="noopener noreferrer" href={p.url}>打开原文<Icon name="outside" size={14}/></a>}
        {p.verified && (chosen.includes(p.key) ? <b>已选用</b> : <>
          {p.relation === "supports" && p.level !== "仅题录" &&
            <Button disabled={busy} variant="primary" onClick={() => choose(p,false)}>选用</Button>}
          {p.relation !== "opposes" && (p.relation === "unclear" || p.relation === "qualifies" || p.level === "仅题录") &&
            <Button disabled={busy} onClick={() => choose(p,true)}>我读过了，它支持这句</Button>}
          {p.level !== "全文" && <label className="file">上传 PDF<input disabled={busy} type="file" accept=".pdf"
            onChange={e => {const file = e.target.files?.[0];e.target.value="";if(file) upload(p,file);}}/></label>}
        </>)}
        {!p.verified && siteOf(p.url) && (chosen.includes(p.key) ? <b>已选用</b>
          : p.relation !== "opposes" && <Paste paper={p} busy={busy} choose={choose}/>)}
      </div>
    </section>)}
    {papers.length>0 && <small>上传 PDF 后，逐页文字将发送给 DeepSeek。</small>}
  </div>;
}

function Paste({paper,busy,choose}:{paper:Paper;busy:boolean;choose:Props["choose"]}) {
  const [open,setOpen] = useState(false);
  const [text,setText] = useState("");
  const [error,setError] = useState("");
  const site = siteOf(paper.url);
  if (!open) return <Button disabled={busy} onClick={() => setOpen(true)}>我读过了，它支持这句</Button>;
  return <div className="editor">
    <p>在{site}点“引用”，把 GB/T 7714 格式粘贴到这里。</p>
    <textarea aria-label="粘贴引用格式" autoFocus value={text} placeholder="作者. 题名[J]. 刊名, 年份, 卷(期): 页码."
      onChange={e => {setText(e.target.value);setError("");}}/>
    {error && <p role="alert">{error}</p>}
    <div className="actions">
      <Button variant="primary" disabled={busy || !text.trim()} onClick={() => {
        try { choose(pasteCitation(text,paper),true); } catch (e) { setError(explain(e)); }
      }}>选用</Button>
      <Button onClick={() => setOpen(false)}>取消</Button>
    </div>
  </div>;
}
