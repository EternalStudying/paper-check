"use client";

import { useEffect, useMemo, useState } from "react";
import { LocalFinder } from "../components/LocalFinder.tsx";
import { EvidenceList } from "../components/EvidenceList.tsx";
import { reviewReport } from "../lib/report.ts";
import { inspectLocally } from "../lib/local.ts";
import { Proof } from "../components/Proof.tsx";
import { Finder } from "../components/Finder.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { KIND_LABEL, type Diagnostic, type Doc, type Evidence, type Paper, type Sentence, type CiteCheck } from "../lib/types.ts";
import { blocksFromText, buildDoc, docText, type Block } from "../lib/text.ts";
import { ranges, contextAdvice, LIMITS, splitAdvice } from "../lib/limits.ts";
import { allSentences, counts, invalidateEvidence, collapsed, mergeCompile, replaceSentence, supportsOf, viewDiagnostics } from "../lib/desk.ts";
import { importWord, manuscript, overleaf, word, tex } from "../lib/files.ts";
import { existingReference } from "../lib/cites.ts";
import { sample } from "../lib/sample.ts";
import { post, explain, citeDiagnostics } from "../lib/client.ts";

type Work = {
  draft:string; blocks?:Block[]; excluded:string[]; demo:boolean; doc?:Doc; index:number;
  diagnostics:Diagnostic[]; checks:CiteCheck[]; evidence:Evidence[]; withdrawn:string[];
  checked:string[]; dirty:string[]; results:Record<string,Paper[]>; hidden:string[];
};
const blank:Work = { draft:"",excluded:[],demo:false,index:0,diagnostics:[],checks:[],evidence:[],withdrawn:[],checked:[],dirty:[],results:{},hidden:[] };
const storage = "argument-compiler-v1";
const localPrivacy = "本地编译只在浏览器运行。仅检查措辞和引用对应关系，未联网核实题录。";
const privacy = "原文件留在浏览器。编译时全文文字会发给 DeepSeek，核对时会向文献库发送题名。本站不保存论文，进度仅存于本浏览器。";
const demoInfo = "示例为演示而写，故意留了五种报错，第 [3] 条文献是虚构的。";
const omitted = "图片、表格、脚注和尾注不参与检查，也不会出现在导出文件里。";

export default function Page() {
  const [w,set] = useState(blank);
  const [service,setService] = useState<"local"|"online"|"mock">("local");
  const [online,setOnline] = useState(false);
  const activeStorage = service === "mock" ? storage+"-mock" : storage;
  const [ready,setReady] = useState(false);
  const [saved,setSaved] = useState(true);
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  const [info,setInfo] = useState("");
  const [panel,setPanel] = useState("");
  const [finding,setFinding] = useState<Sentence>();
  useEffect(() => {
    let alive = true;
    async function restore() {
      const status = await fetch("/api/status",{cache:"no-store",signal:AbortSignal.timeout(4000)})
        .then(r=>r.json()).catch(()=>({mode:"local"}));
      if (!alive) return;
      const mode = status.mode;
      setService(mode);
      setOnline(mode==="mock");
      try {
        const prior = localStorage.getItem(mode==="mock" ? storage+"-mock" : storage);
        if (prior) {
          const work = JSON.parse(prior);
          if (typeof work.draft !== "string" || !Array.isArray(work.diagnostics)) throw new Error();
          if (work.lastOnline && mode!=="mock") {
            set({...blank,...work,checks:[],results:{},checked:[],dirty:[],diagnostics:[],hidden:[],withdrawn:[]});
            setInfo("已恢复原稿与证据。当前为本地检查，切换检查方式后请重新编译。");
          } else set({...blank,...work});
        }
      } catch { setSaved(false); }
      setReady(true);
    }
    void restore();
    return ()=>{alive=false;};
  },[]);
  useEffect(() => {
    if (!ready) return;
    try {
      if (w.draft || w.doc) localStorage.setItem(activeStorage,JSON.stringify({...w,lastOnline:online}));
      else localStorage.removeItem(activeStorage);
      setSaved(true);
    } catch { setSaved(false); }
  },[w,ready,activeStorage,online]);

  const initial = useMemo(() => buildDoc(w.blocks ?? blocksFromText(w.draft)),[w.blocks,w.draft]);
  const doc = w.doc ?? initial;
  const sections = useMemo(() => ranges(doc),[doc]);
  const all = useMemo(() => allSentences(doc),[doc]);
  const ids = new Set(sections[w.index]?.sentences.map(s => s.id));
  const sentences = all.filter(s => ids.has(s.id));
  const compiled = sentences.length > 0 && sentences.every(s => w.checked.includes(s.id));
  const changed = sentences.filter(s => w.dirty.includes(s.id));
  const supports = useMemo(() => supportsOf(doc,w.evidence),[doc,w.evidence]);
  const withdrawn = new Set(w.withdrawn);
  const lost = collapsed(supports,withdrawn);
  const alive = supports.filter(s => !withdrawn.has(s.key));
  const shown = viewDiagnostics(w.diagnostics,supports,withdrawn)
    .filter(d => ids.has(d.sentenceId)).map(d => w.hidden.includes(d.id) ? {...d,state:"ignored" as const} : d);
  const open = shown.filter(d => d.state === "open");
  const pending = w.evidence.filter(e=>e.needsReview).length;
  const unchecked = all.filter(s=>!w.checked.includes(s.id) || w.dirty.includes(s.id)).length;
  const skipped = w.checks.filter(c => ids.has(c.sentenceId) && c.status === "skipped");

  function resetMessages() { setInfo(""); setError(""); }
  function load(draft:string, extra:Partial<Work> = {}) {
    resetMessages();
    set({...blank,draft,...extra});
  }
  async function upload(file:File) {
    resetMessages();
    setBusy("正在浏览器里读取 Word…");
    try {
      const result = await importWord(file);
      load(result.blocks.map(b => b.text).join("\n"),result);
    } catch (e) { setError(explain(e)); }
    finally { setBusy(""); }
  }
  async function runChecks(targets:Sentence[],context:string) {
    if (!online) return inspectLocally(doc,targets,context);
    const request = {sentences:targets,references:doc.references,referenceNumbers:doc.referenceNumbers};
    const cites = post("cites",request).then(res=>res.json()).catch(e=>({error:explain(e)}));
    const res = await post("compile",{context,sentences:targets,cited:supports.map(s=>s.sentenceId)});
    const {diagnostics} = await res.json();
    const result = await cites;
    const checks:CiteCheck[] = result.checks ?? targets.map(s=>({
      sentenceId:s.id,marker:"",reference:null,status:"skipped",detail:"没能核对。"+result.error
    }));
    return {diagnostics,checks,warnings:result.warnings ?? []};
  }
  async function compile() {
    resetMessages();
    const targets = compiled && changed.length ? changed : sentences;
    const context = [doc.title,docText(doc),...doc.references].join("\n");
    if (!targets.length) return setError("没找到正文，请粘贴论文，或把标题与正文分行。");
    if (context.length > LIMITS.context) return setError(contextAdvice);
    if (targets.reduce((n,s) => n+s.text.length,0) > LIMITS.section) return setError(splitAdvice);
    setBusy("正在编译论断、核对引用…");
    const targetIds = targets.map(s => s.id);
    try {
      const {checks,diagnostics,warnings} = await runChecks(targets,context);
      const fresh = mergeCompile(w.diagnostics,diagnostics,targetIds,["causal","general","missing","concept"]);
      const merged = mergeCompile(fresh,citeDiagnostics(checks),targetIds,["citation"]);
      // 服务不可用时，旧的引用报错不能因此变绿。
      const safe = merged.filter(d => !(d.kind === "citation" && d.state === "resolved" &&
        checks.some(c => c.sentenceId === d.sentenceId && c.status === "skipped")));
      set({...w,doc,diagnostics:safe,checks:[...w.checks.filter(c => !targetIds.includes(c.sentenceId)),...checks],
        checked:[...new Set([...w.checked,...targetIds])],dirty:w.dirty.filter(id => !targetIds.includes(id))});
      setInfo([`已编译 ${targetIds.length} 句。`,...warnings].join(" "));
    } catch (e) { setError(explain(e)); }
    finally { setBusy(""); }
  }
  function change(s:Sentence) {
    resetMessages();
    const dirty = [...new Set([...w.dirty,s.id])];
    const next = replaceSentence(doc,s.id,s.text);
    const index = ranges(next).findIndex(r=>r.sentences.some(item=>item.id===s.id));
    set({...w,doc:next,index,dirty,evidence:invalidateEvidence(w.evidence,s.id),
      checks:w.checks.filter(c => c.sentenceId !== s.id),
      diagnostics:w.diagnostics.map(d => d.sentenceId === s.id ? {...d,state:"edited"} : d),
      results:{...w.results,[s.id]:[]}});
    setInfo("这句待重新编译。已选证据需在「证据清单」中重新确认。");
  }
  function toggle(d:Diagnostic) {
    if (d.id.startsWith("withdrawn:")) {
      set({...w,hidden:w.hidden.includes(d.id) ? w.hidden.filter(id => id !== d.id) : [...w.hidden,d.id]});
    } else set({...w,diagnostics:w.diagnostics.map(x => x.id === d.id ? {...x,state:x.state === "ignored" ? "open":"ignored"} : x)});
  }
  function update(items:Paper[]) {
    const id = finding!.id;
    set(old => {
      const records = new Map((old.results[id] || []).map(p => [p.key,p]));
      items.forEach(p => records.set(p.key,p));
      return {...old,results:{...old.results,[id]:[...records.values()]}};
    });
  }
  function choose(paper:Paper,confirmedByUser:boolean) {
    const i = existingReference(doc.references,paper);
    const duplicate = w.evidence.some(e=>e.sentenceId===finding!.id && e.paper.key===paper.key && counts(e));
    if (duplicate) { setFinding(undefined);setInfo("该句已选用这篇文献。可在证据清单中查看。");return; }
    const prior = w.evidence.filter(e=>e.sentenceId!==finding!.id || e.paper.key!==paper.key);
    set({...w,evidence:[...prior,{sentenceId:finding!.id,paper,confirmedByUser}],
      withdrawn:w.withdrawn.filter(k => k !== paper.key && k !== "ref:"+i)});
    setFinding(undefined);
    setInfo("已选用这篇文献。导出时会加上引用标注和文末条目。");
  }
  function review(item:Evidence, keep:boolean) {
    const evidence = keep ? w.evidence.map(e=>e===item ? {...e,confirmedByUser:true,needsReview:false} : e)
      : w.evidence.filter(e=>e!==item);
    const remaining = supportsOf(doc,evidence);
    const sid = item.sentenceId;
    const needsCheck = !keep && !remaining.some(s=>s.sentenceId===sid);
    set({...w,evidence,withdrawn:w.withdrawn.filter(k=>remaining.some(s=>s.key===k)),
      dirty:needsCheck ? [...new Set([...w.dirty,sid])] : w.dirty});
    if (needsCheck) setInfo("已移除最后一条新增证据，请重新编译该句。");
  }
  function saveFile(file:Blob,extension:string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = (doc.title || "论文").slice(0,80)+extension;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),30000);
  }
  async function download() {
    resetMessages();
    setPanel("");
    setBusy("正在生成 Word…");
    try {
      const file = await word(manuscript(doc,w.evidence));
      saveFile(file,".docx");
    } catch { setError("没能生成 Word，请刷新后重试。"); }
    finally { setBusy(""); }
  }

  const disabled = !ready || !!busy;
  return <main>
    <header className="mast">
      <div className="brand"><svg viewBox="0 0 36 36" aria-hidden="true"><path d="M4 6h28M4 16h8m12 0h8M4 26h28" stroke="currentColor" strokeWidth="2.4"/>
        <path d="M10 22 18 10l7 12M18 11v21" stroke="var(--red)" strokeWidth="2.6" fill="none"/></svg>论证编译器</div>
      <nav>
        <button className="mode" disabled={disabled} onClick={()=>setPanel("mode")}>
          {online ? service==="mock" ? "模拟演示" : "AI 联网" : "本地检查"} <span>⌄</span>
        </button>
        {w.doc && <button disabled={disabled} onClick={()=>setPanel("evidence")}>证据清单{w.evidence.length ? " · "+w.evidence.length : ""}</button>}
        {w.doc && <><button disabled={disabled} onClick={() => setPanel("withdraw")}>撤证{lost.length ? " · "+lost.length : ""}</button>
          <button disabled={disabled} onClick={() => setPanel("export")}>导出全文 ↗</button></>}
        <button disabled={disabled || !w.draft} onClick={() => setPanel("clear")}>清除</button>
      </nav>
    </header>
    {!w.doc && <div className="intro">
      <h1>从一句论断，到一条证据<span>。</span></h1>
      <p>放入论文，找出哪句话站不住脚，再找真实文献来补上证据。</p>
    </div>}
    <div className="toolbar">
      {w.doc && <button disabled={disabled} onClick={()=>setPanel("revise")}>编辑全文</button>}
      {!w.doc && <div className="actions">
        <label className="file"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 16V3M6 9l6-6 6 6M4 14v6h16v-6"/></svg>
          上传 Word<input type="file" accept=".docx" disabled={disabled} onChange={e => {
            const f=e.target.files?.[0];e.target.value="";if(f && (!w.draft.trim() || confirm("用上传的文件替换当前原稿？"))) void upload(f);
          }}/></label>
        <button disabled={disabled} onClick={() => {if(!w.draft.trim() || confirm("用示例论文替换当前原稿？")) load(sample,{demo:true});}}>试用示例论文</button>
      </div>}
      {sections.length > 1 && <label className="range">编译范围
        <select value={w.index} disabled={disabled} onChange={e => {resetMessages();set({...w,index:Number(e.target.value)});}}>
          {sections.map((s,i) => <option key={i} value={i}>{s.label}{s.sentences.some(x => w.dirty.includes(x.id)) ? " · 待重新编译" : ""}</option>)}
        </select></label>}
      <div className="actions run">
        <small>{sentences.reduce((n,s) => n+s.text.length,0)} 字{changed.length ? ` · 改了 ${changed.length} 句` : ""}</small>
        <button className="primary" disabled={disabled || !w.draft.trim()} onClick={compile}>
          {busy.startsWith("正在编译") ? "编译中…" : compiled ? changed.length ? "重新编译" : "再编译本节" : "编译"}</button>
      </div>
    </div>
    {busy.startsWith("正在编译") && <div className="progress"/>}
    {service==="mock" && <p className="warning">模拟演示使用固定结果，文献和判断不能用于正式论文。</p>}
    {w.demo && <p className="warning">{demoInfo}</p>}
    {!!pending && <button className="review" onClick={()=>setPanel("evidence")} disabled={disabled}>有 {pending} 条证据待复核，暂不导出 →</button>}
    {!!w.excluded.length && <p className="warning">原文含{w.excluded.join("、")}。{omitted}</p>}
    {!saved && <p role="alert">浏览器存储不可用或已满，刷新会丢失进度。请先导出。</p>}
    {error && <p role="alert">{error}</p>}
    <div aria-live="polite" className="status">{busy || info}</div>
    {!w.doc ? <div className="start">
      <div className="page">
        <div className="folio">论文原稿 <small>{w.draft.length ? w.draft.length+" 字" : "可直接粘贴"}</small></div>
        <textarea aria-label="论文原文" placeholder="在这里粘贴论文…" readOnly={disabled} spellCheck={false} value={w.draft}
          onChange={e => load(e.target.value,{demo:w.demo,excluded:w.excluded})}/>
      </div>
      <aside className="guide">
        <h2><span>01</span> 批注示例</h2>
        <p className="example">“两者同时出现，<em>因此前者导致了后者</em>。”</p>
        <svg viewBox="0 0 260 44" aria-hidden="true"><path d="M186 2l-32 28H9m9-7-10 7 10 7" /></svg>
        <p className="ink"><b>因果跳跃</b><br/>同时出现，能说明谁导致了谁吗？</p>
        <h2><span>02</span> 编译范围</h2>
        <div className="kinds">{Object.values(KIND_LABEL).map(k=><span key={k}>{k}</span>)}</div>
        <p>{online ? privacy : localPrivacy}</p>
        <h2><span>03</span> 原稿格式</h2>
        <p>标题、节标题和每条参考文献请单独成行。长文按节或分段编译，每次最多 6000 字、160 句，全文最多 6 万字。</p>
        <p>{omitted}</p>
      </aside>
    </div> : <>
      <div className="summary">
        <b>{compiled ? changed.length ? `待重查 ${changed.length} 句 · 其余 ${open.length} 处报错` : `本节 ${open.length} 处报错` : "本节尚未编译"}</b>
        {!online && compiled && <span className="secondary">本地规则 · 未联网核实</span>}
        {Object.entries(KIND_LABEL).map(([k,label]) => open.some(d => d.kind === k) && <span key={k}>{label} {open.filter(d => d.kind === k).length}</span>)}
        {shown.some(d => d.state === "resolved") && <span className="green">已解决 {shown.filter(d => d.state === "resolved").length}</span>}
        <small>点原句改稿或找证据</small>
      </div>
      {!!skipped.length && <details className="warning"><summary>没能核对 {skipped.length} 处引用，请稍后再编译本节</summary>
        {skipped.map((c,i) => <p key={i}>{c.marker} {c.reference} {c.detail}</p>)}</details>}
      <Proof key={w.index} doc={doc} sentences={sentences} issues={shown} dirty={w.dirty}
        marked={new Set(w.evidence.filter(e=>counts(e) && !withdrawn.has(existingReference(doc.references,e.paper)>=0 ? "ref:"+existingReference(doc.references,e.paper) : e.paper.key)).map(e=>e.sentenceId))}
        busy={disabled} change={change} find={setFinding} toggle={toggle}/>
    </>}
    <footer>{w.doc ? online ? privacy : localPrivacy : "原稿保存在当前浏览器。共用设备使用后，请清除进度。"} {saved && w.draft && "进度已保存在本机。"}</footer>
    {finding && !online && <LocalFinder sentence={finding} close={()=>setFinding(undefined)} choose={choose}
      chosen={w.evidence.filter(e=>e.sentenceId===finding.id && counts(e)).map(e=>e.paper.key)}/>}
    {finding && online && <Finder sentence={finding} close={() => setFinding(undefined)} update={update}
      papers={w.results[finding.id] || []} chosen={w.evidence.filter(e => e.sentenceId === finding.id && counts(e)).map(e => e.paper.key)} choose={choose}/>}
    {panel==="mode" && <Dialog title="检查方式" close={()=>setPanel("")}>
      <h3>本地检查</h3><p>{localPrivacy} 可自行录入证据，或主动提交关键词查题录。</p>
      <h3>AI 联网</h3><p>{privacy} 找证据时还会发送所选论断、检索词和文献文字。</p>
      {service==="local" ? <p className="warning">服务端未配置密钥。按 README 设置 .env.local 并重启后即可选择 AI 联网。</p> :
        service==="mock" ? <p>当前为独立的模拟演示环境。</p> : <>
          <p>切换将保留原稿、修改和已选证据，清空旧报错与候选列表，需要重新编译。每次打开页面默认本地检查。</p>
          <button className="primary" onClick={()=>{
            setOnline(!online);resetMessages();setPanel("");
            set({...w,checks:[],results:{},checked:[],dirty:[],diagnostics:[],hidden:[],withdrawn:[]});
          }}>{online ? "切换到本地检查" : "同意并切换到 AI 联网"}</button>
        </>}
    </Dialog>}
    {panel==="evidence" && <EvidenceList items={w.evidence} sentences={all} close={()=>setPanel("")} review={review}/>}
    {panel==="revise" && <Dialog title="回到全文编辑？" close={()=>setPanel("")}>
      <p>保留当前修改和已确认的引用，把各节合并成可编辑的原稿。批注、候选文献与证据关联将清空，待复核的证据不会写入原稿。建议先导出备份。</p>
      <button className="primary" onClick={()=>{
        const m=manuscript(doc,w.evidence);
        const draft=[m.title,...m.sections.flatMap(s=>[s.title,...s.paragraphs]),...(m.references.length ? ["参考文献",...m.references] : [])].filter(Boolean).join("\n");
        load(draft,{demo:w.demo,excluded:w.excluded});setPanel("");
      }}>确认编辑全文</button>
    </Dialog>}
    {panel === "clear" && <Dialog title="清除本机进度？" close={() => setPanel("")}>
      <p>会清除本浏览器里的原稿、修改、报错和选用的证据。此操作无法撤销。</p>
      <button className="primary" onClick={() => {load("");setPanel("");}}>确认清除</button>
    </Dialog>}
    {panel === "withdraw" && <Dialog title="撤证" close={() => setPanel("")}>
      <p>临时撤掉文献，看全文哪些论断会失去支撑。只在本机推算，不改变原稿和导出。原文引用只表示有对应条目，不能证明它实际支持这句话。</p>
      <b role="status">{supports.length ? `${lost.length} 句失去支撑` : "暂无证据。可以点原句找证据。"}</b>
      {[...new Map(supports.map(s => [s.key,s.label]))].map(([key,label]) => <section key={key} className="paper">
        <small>{key.startsWith("ref:") ? "原文引用" : "新选用"} · {withdrawn.has(key) ? "已撤掉" : "使用中"}</small>
        <h3>{label}</h3>
        <button onClick={() => set({...w,withdrawn:withdrawn.has(key) ? w.withdrawn.filter(k => k !== key) : [...w.withdrawn,key]})}>
          {withdrawn.has(key) ? "放回" : "撤掉"}</button>
        {supports.filter(s => s.key === key).map(s => {
          const n = alive.filter(x => x.sentenceId === s.sentenceId).length;
          return <p key={s.sentenceId}><strong className={n <= 1 ? "warning" : ""}>{!n ? "失去支撑" : n === 1 ? "只有一条证据" : `还有 ${n} 条证据`}</strong>　{all.find(x => x.id === s.sentenceId)?.text}</p>;
        })}
      </section>)}
    </Dialog>}
    {panel === "export" && <Dialog title="导出全文" close={() => setPanel("")}>
      <p>包含所有节、修改和选用的文献。撤证只是临时推算。{omitted}</p>
      {w.demo && <p className="warning">{demoInfo}</p>}
      <p>全文 {all.length} 句 · 未检查或待重查 {unchecked} 句 · 已选用 {w.evidence.filter(counts).length} 条证据 · 待复核 {pending} 条（不导出）</p>
      <div className="actions"><button className="primary" onClick={download}>下载 Word</button>
      <button onClick={()=>saveFile(new Blob([tex(manuscript(doc,w.evidence))],{type:"text/plain;charset=utf-8"}),".tex")}>下载 LaTeX</button>
      <button onClick={()=>saveFile(new Blob(["\uFEFF",reviewReport(doc,w,online ? service==="mock" ? "模拟演示" : "AI 联网" : "本地规则")],{type:"text/plain;charset=utf-8"}),"·复核清单.txt")}>下载复核清单</button></div>
      <p>点击下方按钮会把全文以 LaTeX 源码发送到 Overleaf，并在新标签页打开。</p>
      <button onClick={() => overleaf(manuscript(doc,w.evidence))}>在 Overleaf 打开 ↗</button>
    </Dialog>}
  </main>;
}
