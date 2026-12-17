"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LocalFinder } from "../components/LocalFinder.tsx";
import { EvidenceList } from "../components/EvidenceList.tsx";
import { reviewReport } from "../lib/report.ts";
import { inspectLocally } from "../lib/local.ts";
import { Proof, type ProofHandle } from "../components/Proof.tsx";
import { Icon } from "../components/Icon.tsx";
import { Tour } from "../components/Tour.tsx";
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
const localPrivacy = "浏览器在本地检查措辞，核对文内引用和文末条目。主动联网查文献时，只发送你输入的关键词。";
const privacy = "使用 AI 检查时，论文全文会发送给 DeepSeek。核对引用时，文献库会收到文献标题。找证据还会发送原句和检索词。本站不保存论文，进度仅存于本浏览器。";
const mockPrivacy = "演示时，全文会发送给配置的模拟服务。请使用示例论文。";
const demoInfo = "示例论文供演示，第 [3] 条文献是虚构的。";
const omitted = "图片、表格、脚注、尾注不检查，也不会导出。";

export default function Page() {
  const [w,set] = useState(blank);
  const proof = useRef<ProofHandle>(null);
  const [service,setService] = useState<"local"|"online"|"mock">("local");
  const [online,setOnline] = useState(true);
  const activeStorage = service === "mock" ? storage+"-mock" : storage;
  const [ready,setReady] = useState(false);
  const [saved,setSaved] = useState(true);
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  const [info,setInfo] = useState("");
  const [dragging,setDragging] = useState(false);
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
      setOnline(mode!=="local");
      try {
        const prior = localStorage.getItem(mode==="mock" ? storage+"-mock" : storage);
        if (prior) {
          const work = JSON.parse(prior);
          if (typeof work.draft !== "string" || !Array.isArray(work.diagnostics)) throw new Error();
          // 刷新后沿用上次的检查方式，批注才不用重新编译。旧版没有这个记录，当时只有 AI 检查。
          setOnline(work.lastOnline ?? true);
          set({...blank,...work});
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
    setBusy("正在读取 Word…");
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
    setBusy("正在编译…");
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
      if (!w.doc) window.scrollTo(0,0);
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
    setInfo("这句待重新编译，已选证据需重新确认，确认前不导出。");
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
    if (duplicate) { setFinding(undefined);setInfo("这句已选过这篇文献。");return; }
    const prior = w.evidence.filter(e=>e.sentenceId!==finding!.id || e.paper.key!==paper.key);
    set({...w,evidence:[...prior,{sentenceId:finding!.id,paper,confirmedByUser}],
      withdrawn:w.withdrawn.filter(k => k !== paper.key && k !== "ref:"+i)});
    setFinding(undefined);
    setInfo("已选用，导出时会自动加上引用。");
  }
  function review(item:Evidence, keep:boolean) {
    const evidence = keep ? w.evidence.map(e=>e===item ? {...e,confirmedByUser:true,needsReview:false} : e)
      : w.evidence.filter(e=>e!==item);
    const remaining = supportsOf(doc,evidence);
    const sid = item.sentenceId;
    const needsCheck = !keep && !remaining.some(s=>s.sentenceId===sid);
    set({...w,evidence,withdrawn:w.withdrawn.filter(k=>remaining.some(s=>s.key===k)),
      dirty:needsCheck ? [...new Set([...w.dirty,sid])] : w.dirty});
    if (needsCheck) setInfo("已移除最后一条新增证据，请重新编译这句。");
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
  const compiling = busy.startsWith("正在编译");
  const trySample = () => {
    if (!w.draft.trim() || confirm("用示例论文替换当前论文？")) load(sample,{demo:true});
  };
  function selectWord(file?:File) {
    if (file && !disabled && (!w.draft.trim() || confirm("用这份 Word 替换当前论文？"))) void upload(file);
  }

  const modeName = online ? service==="mock" ? "模拟演示" : "AI 检查" : "本地检查";
  const backToTop = <a href="#top">返回顶部<Icon name="up" size={15}/></a>;
  const clear = <button className="quiet clear" disabled={disabled} onClick={()=>setPanel("clear")}>
    <Icon name="clear" size={16}/>清除</button>;
  const toolbar = <div className="toolbar">
    {w.doc && <button disabled={disabled} onClick={()=>setPanel("revise")}><Icon name="edit" size={16}/>编辑全文</button>}
    {sections.length > 1 && <label className="range"><span>编译范围</span>
      <select value={w.index} disabled={disabled} onChange={e => {resetMessages();set({...w,index:Number(e.target.value)});}}>
        {sections.map((s,i) => <option key={i} value={i}>{s.label}{s.sentences.some(x => w.dirty.includes(x.id)) ? "，待重新编译" : ""}</option>)}
      </select></label>}
    <small className="count">
      <span>{sections.length > 1 && "本节 "}{sentences.reduce((n,s) => n+s.text.length,0)} 字</span>
      <span>{sentences.length} 句</span>
      {!!changed.length && <span>改了 {changed.length} 句</span>}
    </small>
    {!w.doc && w.draft && clear}
    <button className="primary compile" disabled={disabled || !w.draft.trim()} onClick={compile}>
      {compiling ? "编译中…" : compiled ? changed.length ? "重新编译" : "再编译本节" : w.doc ? "编译" : "编译论证"}
      {!compiling && <Icon name="right" size={19}/>}
    </button>
  </div>;

  const messages = <div className="messages">
    {!saved && <p role="alert">进度没能存下来，刷新会丢，请先导出。</p>}
    {error && <p role="alert">{error}</p>}
    <p aria-live="polite">{busy || info}</p>
    {!!pending && <button className="review" onClick={()=>setPanel("evidence")} disabled={disabled}>有 {pending} 条证据待确认，确认前不导出</button>}
    {service==="mock" && <p>模拟演示使用固定结果，文献和判断不能用于正式论文。</p>}
    {w.demo && <p>{demoInfo}</p>}
    {!!w.excluded.length && <p>原文含{w.excluded.join("、")}。{omitted}</p>}
  </div>;

  return <main id="top" className={w.doc ? "workspace" : "home"}>
    <header className="mast">
      <div className="brand">论证编译器</div>
      <nav aria-label="论文工具">
        {!w.doc && <a href="#guide" className="guide-link"><Icon name="book"/>使用说明</a>}
        <button className="mode" aria-haspopup="dialog" disabled={disabled} onClick={()=>setPanel("mode")}>
          <Icon name={online ? "ai" : "local"} size={17}/>{modeName}<Icon name="down" size={14}/>
        </button>
        {w.doc && <>
          <button className="quiet" disabled={disabled} onClick={()=>setPanel("evidence")}>证据清单{w.evidence.length > 0 && <i>{w.evidence.length}</i>}</button>
          <button className="quiet" disabled={disabled} onClick={() => setPanel("withdraw")}>撤证{lost.length > 0 && <i>{lost.length}</i>}</button>
          {clear}
          <button className="primary export" disabled={disabled} onClick={() => setPanel("export")}><Icon name="download" size={16}/>导出全文</button>
        </>}
      </nav>
    </header>

    {w.doc ? <section aria-label="编译结果">
      <div className="verdict">
        <h1>{compiled ? changed.length ? `${changed.length} 句待重新编译，其余 ${open.length} 处报错` : `本节 ${open.length} 处报错` : "本节尚未编译"}</h1>
        <div className="legend">
          {Object.entries(KIND_LABEL).map(([k,label]) => {
            const matches = open.filter(d => d.kind === k);
            return matches.length > 0 && <button key={k} className="chip" data-kind={k}
              title={`定位到${label}的原句`} onClick={()=>proof.current?.locate(matches.map(d=>d.sentenceId))}>
              {label} {matches.length}</button>;
          })}
          {shown.some(d => d.state === "resolved") && <span className="chip solved">已解决 {shown.filter(d => d.state === "resolved").length}</span>}
        </div>
      </div>
      <div className="window">
        {toolbar}
        {compiling && <div className="progress"/>}
        {messages}
        {!!skipped.length && <details className="skipped"><summary>{skipped.length} 处引用没能核对，稍后可以再编译一次</summary>
          {skipped.map((c,i) => <p key={i}>{c.marker} {c.reference} {c.detail}</p>)}</details>}
        <Proof ref={proof} key={w.index} doc={doc} sentences={sentences} issues={shown} dirty={w.dirty}
          marked={new Set(w.evidence.filter(e=>counts(e) && !withdrawn.has(existingReference(doc.references,e.paper)>=0 ? "ref:"+existingReference(doc.references,e.paper) : e.paper.key)).map(e=>e.sentenceId))}
          busy={disabled} change={change} find={setFinding} toggle={toggle}/>
        <footer>
          <span>{!online && compiled ? "本地检查结果，未联网核实。" : "点击原句可修改或查找证据。"}</span>
          {backToTop}
        </footer>
      </div>
    </section> : <>
      <section className="intro-block">
        <h1>好的论证，<span>经得起追问。</span></h1>
        <p className="intro">逐句审读论文，标出推理疏漏，查找文献依据。</p>
      </section>
      <section className="window" aria-label="原稿编辑器" data-dragging={dragging}
        onDragOver={e => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={e => {
          if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDragging(false);
        }}
        onDrop={e => {
          setDragging(false);
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          if (e.dataTransfer.files.length > 1) return setError("请一次放入一份 Word 文档。");
          selectWord(e.dataTransfer.files[0]);
        }}>
        <div className="paper-head">
          <h2>论文初稿</h2>
          <button className="quiet" disabled={disabled} onClick={trySample}><Icon name="sample" size={17}/>填入示例</button>
          <label className="file"><Icon name="upload" size={17}/>导入 Word<input type="file" accept=".docx" disabled={disabled} onChange={e => {
            selectWord(e.target.files?.[0]);e.target.value="";
          }}/></label>
        </div>
        <textarea className="draft" aria-label="论文原文" placeholder="粘贴正文，或拖入 .docx 文件" readOnly={disabled} spellCheck={false} value={w.draft}
          onChange={e => load(e.target.value,{demo:w.demo,excluded:w.excluded})}/>
        {messages}
        {compiling && <div className="progress"/>}
        {toolbar}
      </section>
      <div className="privacy">
        <Icon name="lock" size={15}/>
        <span>{!ready ? "正在读取检查方式…" : !online ? "本地检查仅在浏览器内运行，不发送论文。" : service==="mock" ? "当前为模拟演示。" : "AI 检查会将全文发送给 DeepSeek。"}
          {saved && <span className="saved">{w.draft ? "进度已自动保存到本浏览器。" : "进度仅存于本浏览器。"}</span>}
          <button className="text-button" disabled={disabled} onClick={()=>setPanel("mode")}>检查设置</button>
        </span>
      </div>
      <Tour privacy={!online ? localPrivacy : service==="mock" ? mockPrivacy : privacy} omitted={omitted}/>
      <footer>在共用电脑上，离开前请清除进度。{backToTop}</footer>
    </>}
    {finding && !online && <LocalFinder sentence={finding} close={()=>setFinding(undefined)} choose={choose}
      chosen={w.evidence.filter(e=>e.sentenceId===finding.id && counts(e)).map(e=>e.paper.key)}/>}
    {finding && online && <Finder sentence={finding} close={() => setFinding(undefined)} update={update}
      papers={w.results[finding.id] || []} chosen={w.evidence.filter(e => e.sentenceId === finding.id && counts(e)).map(e => e.paper.key)} choose={choose}/>}
    {panel==="mode" && <Dialog title="检查方式" close={()=>setPanel("")}>
      <section className="method" data-active={online}>
        <h3><Icon name="ai"/>{service==="mock" ? "模拟演示" : "AI 检查"}
          {service==="local" ? <small>暂不可用</small> : online && <small>当前方式</small>}
        </h3>
        <p>{service==="mock" ? mockPrivacy : privacy}</p>
      </section>
      <section className="method" data-active={!online}><h3><Icon name="local"/>本地检查{!online && <small>当前方式</small>}</h3><p>{localPrivacy}</p></section>
      {service!=="mock" && (online || service==="online") && <>
          {w.doc && <p>切换会清空报错，需要重新编译。改过的正文和已选证据会保留。</p>}
          <button className="primary" onClick={()=>{
            setOnline(!online);resetMessages();setPanel("");
            set({...w,checks:[],results:{},checked:[],dirty:[],diagnostics:[],hidden:[],withdrawn:[]});
          }}>{online ? "改用本地检查" : "改用 AI 检查"}</button>
        </>}
    </Dialog>}
    {panel==="evidence" && <EvidenceList items={w.evidence} sentences={all} close={()=>setPanel("")} review={review}/>}
    {panel==="revise" && <Dialog title="编辑全文" close={()=>setPanel("")}>
      <p>会保留正文修改和已确认的引用，清空批注和证据关联。待确认的证据不会写入。</p>
      <button className="primary" onClick={()=>{
        const m=manuscript(doc,w.evidence);
        const draft=[m.title,...m.sections.flatMap(s=>[s.title,...s.paragraphs]),...(m.references.length ? ["参考文献",...m.references] : [])].filter(Boolean).join("\n");
        load(draft,{demo:w.demo,excluded:w.excluded});setPanel("");
      }}>确认编辑</button>
    </Dialog>}
    {panel === "clear" && <Dialog title="清除进度" close={() => setPanel("")}>
      <p>清空本浏览器里的论文、报错和已选证据，无法撤销。</p>
      <button className="primary" onClick={() => {load("");setPanel("");}}>确认清除</button>
    </Dialog>}
    {panel === "withdraw" && <Dialog title="撤证" close={() => setPanel("")}>
      <p>先撤掉一篇文献，看看哪些句子会失去支撑。这只是推算，不影响导出。</p>
      <b role="status">{supports.length ? `${lost.length} 句失去支撑` : "暂无证据"}</b>
      {[...new Map(supports.map(s => [s.key,s.label]))].map(([key,label]) => <section key={key} className="paper">
        <small>{key.startsWith("ref:") ? "原文引用" : "新选用"}，{withdrawn.has(key) ? "已撤掉" : "使用中"}</small>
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
      <dl className="export-summary">
        <div><dt>全文</dt><dd>{all.length} 句</dd></div>
        <div><dt>待编译</dt><dd>{unchecked} 句</dd></div>
        <div><dt>已选证据</dt><dd>{w.evidence.filter(counts).length} 条</dd></div>
        <div><dt>待确认</dt><dd>{pending} 条</dd></div>
      </dl>
      {!!pending && <p className="warning">待确认的证据不会导出。</p>}
      <p>{omitted}撤证不影响导出。</p>
      {w.demo && <p className="warning">{demoInfo}</p>}
      <div className="actions"><button className="primary" onClick={download}>下载 Word</button>
      <button onClick={()=>saveFile(new Blob([tex(manuscript(doc,w.evidence))],{type:"text/plain;charset=utf-8"}),".tex")}>下载 LaTeX</button>
      <button onClick={()=>saveFile(new Blob(["\uFEFF",reviewReport(doc,w,online ? service==="mock" ? "模拟演示" : "AI 检查" : "本地规则")],{type:"text/plain;charset=utf-8"}),"·复核清单.txt")}>下载复核清单</button></div>
      <div className="external-export">
        <small>在线打开会把全文发给 Overleaf。</small>
        <button onClick={() => overleaf(manuscript(doc,w.evidence))}>在 Overleaf 打开</button>
      </div>
    </Dialog>}
  </main>;
}
