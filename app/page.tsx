"use client";

import { Button, SelectionMark } from "../components/Actions.tsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { Header, Footer } from "../components/Site.tsx";
import { Draft } from "../components/Draft.tsx";
import { Review } from "../components/Review.tsx";
import { Library } from "../components/Library.tsx";
import { useLibrary } from "../components/useLibrary.ts";
import { AccessForm, CompileButton, ModeSwitch, NoticeBar, type CompileProgress } from "../components/Controls.tsx";
import { EvidenceList, Withdraw } from "../components/EvidenceList.tsx";
import { EvidenceSearch } from "../components/EvidenceSearch.tsx";
import { Export, download } from "../components/Export.tsx";
import { Icon } from "../components/Icon.tsx";
import { check } from "../lib/check.ts";
import { allSentences, collapsed, supportsOf } from "../lib/desk.ts";
import { importDraft } from "../lib/files.ts";
import { existingReference } from "../lib/cites.ts";
import { contextAdvice, LIMITS, ranges } from "../lib/limits.ts";
import { connection, home, library, resume, type Connection, type View } from "../lib/shelf.ts";
import { applyCheck, editDraft, editorText, emptyWork, exampleWork, initialDoc, replaceText, reviewEvidence,
  reviseSentence, switchMode, workTitle, type Work } from "../lib/work.ts";
import type { Diagnostic, Paper, Sentence } from "../lib/types.ts";
import { explain } from "../lib/client.ts";

type History = {id:string;past:Work[];future:Work[]};
const emptyHistory:History={id:"",past:[],future:[]};

export default function Page() {
  const shelf=useLibrary();
  const {service,ready,route,go,save}=shelf;
  const [blank]=useState(emptyWork());
  const [error,setError]=useState("");
  const [warning,setWarning]=useState("");
  const [uploading,setUploading]=useState(false);
  const [progress,setProgress]=useState<CompileProgress>();
  const [authorize,setAuthorize]=useState(false);
  const [history,setHistory]=useState<History>(emptyHistory);
  const startSearch=useRef(false);
  const running=useRef<AbortController|null>(null);
  const stored=shelf.papers.find(p=>p.id===route.id);
  const enabled=service.mode==="online" && service.access!=="locked";
  // 换设备、配置变更或短暂断网后，作者仍能查阅已保存的 AI 批注。
  const archived=service.mode==="local" && !!stored?.doc && !!(stored.online?stored:stored.other)?.checked.length;
  const defaultOnline=service.mode==="mock" || (enabled && shelf.preference);
  const w=useMemo(()=>{
    if(!stored) return {...blank,online:defaultOnline};
    return switchMode(stored,service.mode==="mock" || ((enabled || archived) && stored.online));
  },[stored,blank,defaultOnline,enabled,archived,service.mode]);
  const savedOnly=archived && w.online;
  const view=route.view==="library"?"library":!w.doc?"draft":route.view==="draft"?"edit":route.view==="home"?"review":route.view;
  const oversized=!w.doc && w.draft.length>LIMITS.context;
  const doc=useMemo(()=>initialDoc(oversized?blank:w),[w.doc,w.blocks,w.draft,blank,oversized]);
  const sections=useMemo(()=>ranges(doc),[doc]);
  const sentences=sections[w.index]?.sentences??[];
  const all=useMemo(()=>allSentences(doc),[doc]);
  const supports=useMemo(()=>supportsOf(doc,w.evidence),[doc,w.evidence]);
  const withdrawn=new Set(w.withdrawn);
  const lost=collapsed(supports,withdrawn);
  const pending=w.evidence.filter(e=>e.needsReview).length;
  const changed=sentences.filter(s=>w.dirty.includes(s.id));
  const tool=view==="search"?"review":view;
  const compiled=!!sentences.length && sentences.every(s=>w.checked.includes(s.id));
  const finding=all.find(s=>s.id===route.sid);
  const busy=!ready || uploading || !!progress;
  const reviewing=view!=="library" && !!w.doc;
  const currentHistory=history.id===w.id?history:emptyHistory;
  const failed=shelf.unsaved.includes(w.id);

  function reset(){ setError("");setWarning(""); }
  function stop() {
    running.current?.abort();
    running.current=null;
    setProgress(undefined);
    setUploading(false);
  }
  useEffect(()=>{
    const expired=()=>{shelf.setService({...service,access:"locked"});setAuthorize(true);};
    window.addEventListener("paper-auth-expired",expired);
    return ()=>window.removeEventListener("paper-auth-expired",expired);
  },[service]);
  useEffect(()=>{
    if (view!=="search") startSearch.current=false;
    setAuthorize(false);
  },[route.id,route.sid,view]);
  useEffect(()=>()=>running.current?.abort(),[]);
  useEffect(()=>{
    const clear=()=>{stop();reset();};
    window.addEventListener("popstate",clear);
    return ()=>window.removeEventListener("popstate",clear);
  },[]);
  useEffect(()=>{
    if(!ready)return;
    document.title=view==="library"?"我的稿件 · 论证编译器":reviewing?"稿件校阅 · 论证编译器":"论证编译器 · 中文论文校阅与文献核对";
  },[view,ready,reviewing]);

  function navigate(target:View,sid?:string,replace=false) {
    stop(); reset(); setAuthorize(false);
    go({id:w.id,view:target,sid},replace);
  }
  function homePage() {stop();reset();setAuthorize(false);go(home);}
  function openLibrary(){stop();reset();go(library);}
  function update(next:Work,remember=false) {
    if (remember) setHistory({id:w.id,past:[...currentHistory.past.slice(-19),view==="edit"?{...w,editing:undefined}:w],future:[]});
    return save(next);
  }
  function restore(redo:boolean) {
    const {past,future}=currentHistory;
    const next=redo?future.at(-1):past.at(-1);
    if (!next || busy) return;
    reset();
    save({...next,rev:w.rev});
    setHistory({id:w.id,past:redo?[...past,w]:past.slice(0,-1),future:redo?future.slice(0,-1):[...future,w]});
  }
  useEffect(()=>{
    if(!reviewing || view==="edit" || busy) return;
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented || e.isComposing || e.altKey || !(e.ctrlKey || e.metaKey) ||
          (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select")))) return;
      const name=e.key.toLowerCase();
      if(name!=="z" && name!=="y")return;
      e.preventDefault();
      restore(name==="y" || e.shiftKey);
    };
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  });
  function mode(online:boolean) {
    setAuthorize(false);
    if (online===w.online || busy)return;
    reset();
    setHistory(emptyHistory);
    if(!archived) shelf.prefer(online);
    if(w.id) save(switchMode(w,online));
  }
  function grant(s:Connection) {
    shelf.setService(s);
    setAuthorize(false);
    if(s.mode==="online")mode(true);
  }
  async function logout(){
    try{
      const r=await fetch("/api/session",{method:"DELETE",headers:{"Content-Type":"application/json"}});
      if(!r.ok)throw new Error();
      shelf.setService({...service,access:"locked"});
      mode(false);
    } catch {setError("未能退出联网服务，请重试。");}
  }
  async function reconnect() {
    const next=await connection();
    if(next.offline){setError("暂时无法连接，请稍后重试。");return;}
    if((next.mode==="mock")!==(service.mode==="mock")) {location.reload();return;}
    reset();
    shelf.setService(next);
  }

  function setDraft(text:string) {
    reset();
    const next=editDraft(w,text);
    if (w.id) save(next);
    else if (text) shelf.add(next,"draft",true);
  }
  function example(){
    reset();
    const existing=shelf.papers.find(p=>p.demo);
    if (existing) go(resume(existing));
    else shelf.add(exampleWork(),"review");
  }
  async function upload(files:File[]) {
    if(busy)return;
    reset();
    if(files.length!==1) {setError("请一次导入一份文件。");return;}
    const file=files[0];
    const request=new AbortController();
    running.current=request;
    setUploading(true);
    try{
      const result=await importDraft(file);
      if(request.signal.aborted)return;
      if(result.draft.length>LIMITS.context)throw new Error(contextAdvice);
      shelf.add({...emptyWork(w.online),...result,name:file.name.replace(/\.(docx|txt)$/i,"")},"draft");
    } catch(e){if(!request.signal.aborted)setError(explain(e));}
    finally {if(running.current===request){running.current=null;setUploading(false);}}
  }
  async function compile(full=false) {
    if(busy || savedOnly || oversized || running.current || !w.id)return;
    reset();
    if(!sentences.length){setError("没有找到正文，请把标题与正文分行。");return;}
    const request=new AbortController();
    running.current=request;
    const plan=full?sections.map((s,i)=>({targets:s.sentences,index:i})):
      [{targets:compiled && changed.length?changed:sentences,index:w.index}];
    const warnings=new Set<string>();
    let next=w;
    let done=0;
    let index=w.index;
    try {
      for (const step of plan) {
        index=step.index;
        setProgress({current:done+1,total:plan.length});
        const result=await check(next,doc,step.targets,request.signal);
        request.signal.throwIfAborted();
        result.warnings.forEach(s=>warnings.add(s));
        next=save(applyCheck(next,doc,step.targets,result));
        if(!w.doc && done===0)go({view:"review",id:next.id});
        done++;
      }
      setWarning([...warnings].join(" "));
    } catch(e){
      if(!request.signal.aborted) {
        if(done)next=save({...next,index});
        setError((full?"第 "+(index+1)+" 节未完成。":"")+explain(e));
      }
    } finally {
      if (running.current===request) {
        running.current=null;
        setProgress(undefined);
        if (done) setHistory(emptyHistory);
      }
    }
  }
  function cancelCompile() {
    const latest=shelf.read(w.id);
    stop();
    if(!w.doc && latest?.doc)go({view:"review",id:w.id});
  }
  function change(s:Sentence){reset();update(reviseSentence(w,s),true);}
  function toggle(d:Diagnostic){
    if(d.id.startsWith("withdrawn:"))update({...w,hidden:w.hidden.includes(d.id)?w.hidden.filter(x=>x!==d.id):[...w.hidden,d.id]},true);
    else update({...w,diagnostics:w.diagnostics.map(item=>item.id===d.id?
      {...item,state:item.state==="ignored"?"open":"ignored"}:item)},true);
  }
  function select(index:number) {
    reset();save({...w,index});
    if(route.sid)go({id:w.id,view:"review"},true);
    if(reviewing)window.scrollTo({top:0});
  }
  function locate(id:string,replace=false) {
    const index=sections.findIndex(s=>s.sentences.some(t=>t.id===id));
    if(index<0)return;
    if(index!==w.index)save({...(shelf.read(w.id)??w),index});
    if(replace && view==="search" && startSearch.current) window.history.back();
    else navigate("review",id,replace);
  }
  function showEvidence(s:Sentence) {
    startSearch.current=true;
    go({view:"review",id:w.id,sid:s.id},true,false);
    navigate("search",s.id);
  }
  function collect(papers:Paper[]) {
    if(!finding)return;
    const live=shelf.read(w.id);
    if(!live)return;
    const records=new Map((live.results[finding.id]||[]).map(p=>[p.key,p]));
    for(const p of papers)records.set(p.key,p);
    save({...live,results:{...live.results,[finding.id]:[...records.values()]}});
  }
  function choose(paper:Paper,confirmedByUser:boolean) {
    if(!finding)return;
    const live=shelf.read(w.id)??w;
    const existing=existingReference(doc.references,paper);
    const prior=live.evidence.filter(e=>e.sentenceId!==finding.id || e.paper.key!==paper.key);
    update({...live,evidence:[...prior,{sentenceId:finding.id,paper,confirmedByUser}],
      withdrawn:live.withdrawn.filter(k=>k!==paper.key && k!=="ref:"+existing)},true);
    locate(finding.id,true);
  }
  function applyEdits() {
    try{
      const raw=w.editing??editorText(doc);
      if(raw.length>LIMITS.context)throw new Error(contextAdvice);
      if(w.editing!==undefined)update(replaceText(w,raw),true);
      navigate("review");
    }catch(e){setError(explain(e));}
  }
  const controls=<ModeSwitch online={w.online} disabled={busy} service={service} archived={archived} change={mode} unlock={()=>setAuthorize(!authorize)}/>;
  const run=savedOnly?null:<CompileButton disabled={busy || oversized || !w.draft.trim()} progress={progress} multiple={sections.length>1}
    label={!w.doc?sections.length>1?"编译本节":"编译论证":compiled?"重新编译":sections.length>1?"编译本节":"编译论证"}
    run={compile} stop={cancelCompile}/>;
  const privacyContent=authorize && service.access==="locked" ? <AccessForm onGrant={grant} cancel={()=>setAuthorize(false)}/> :
    service.offline ? <><span>联网服务暂不可用</span><button className="text-button" onClick={reconnect}>重试</button></> :
    service.mode==="mock" ? <a href="/privacy"><Icon name="lock" size={14}/>模拟环境，仅使用示例数据</a> : null;
  const privacy=privacyContent && <div className="privacy">{privacyContent}</div>;
  const notices=<>
    {oversized && <NoticeBar warning>全文超过 6 万字，请删减 {(w.draft.length-LIMITS.context).toLocaleString("zh-CN")} 字或拆成多份稿件。</NoticeBar>}
    {error && <NoticeBar warning close={()=>setError("")}>{error}</NoticeBar>}
    {warning && <NoticeBar close={()=>setWarning("")}>{warning}</NoticeBar>}
    {!w.doc && !!w.excluded.length && <NoticeBar>未导入{w.excluded.join("、")}，请保留原文件。</NoticeBar>}
  </>;
  const saving=!w.id?null:<small className="save-state" title="仅保存到本浏览器">
    <Icon name={failed?"warning":"check"} size={14}/>{failed?"未保存":shelf.saving?"保存中":"已保存"}</small>;

  return <main id="top" className={reviewing?"workspace":view==="library"?"bookshelf":"home"}>
    <Header onHome={homePage} onLibrary={openLibrary} inside={reviewing} location={view==="library"?"library":undefined}>
      {reviewing && <>
        {view!=="edit" ? <Export work={w} disabled={busy} mock={service.mode==="mock"} error={setError} review={()=>navigate("evidence")}/> :
          <Button variant="quiet" onClick={()=>{save({...w,editing:undefined});navigate("review");}}>取消修改</Button>}
      </>}
    </Header>
    <noscript>请开启 JavaScript，才能在浏览器中编辑和保存稿件。</noscript>
    {shelf.notice && <NoticeBar warning close={()=>shelf.setNotice("")}>{shelf.notice}</NoticeBar>}
    {failed && <NoticeBar warning>本次改动尚未保存。<button className="text-button" onClick={()=>shelf.duplicate(w)}>另存副本</button>
      <button className="text-button" onClick={()=>download(new Blob([w.editing??(w.doc?editorText(w.doc):w.draft)],{type:"text/plain;charset=utf-8"}),workTitle(w),".txt")}>
        下载正文</button></NoticeBar>}
    {ready && route.id && !stored ?
    <section className="empty-view"><h1>未找到这份稿件</h1><p>稿件保存在创建它的浏览器中。</p>
      <Button onClick={openLibrary}>查看我的稿件</Button></section> :
    view==="library" ? <>
      {notices}
      <Library papers={shelf.papers} open={item=>{reset();go(resume(item));}} save={save} remove={shelf.remove} duplicate={shelf.duplicate}
        create={homePage} restore={shelf.add} unsaved={shelf.unsaved}/>
    </> :
    view==="draft" ? <>
      <Draft work={w} disabled={busy} uploading={uploading} total={all.length} sections={sections} change={setDraft} select={select}
        example={example} upload={upload} mode={controls} compile={run} notices={notices}
        privacy={privacy} run={()=>compile()}/>
    </> :
    <div className="work-area">
      <div className="workbar">
        <nav className="inline-tabs" aria-label="稿件工具">
          {([["review","校阅","review"],["edit","编辑全文","manuscript"],["evidence","证据清单","sources"],["withdraw","撤证","withdraw"]] as const).map(([key,label,icon])=>
          <button key={key} aria-current={tool===key?"page":undefined} disabled={busy}
            onClick={()=>{
              if(view===key)return;
              if(view==="edit" && w.editing!==undefined){
                try {
                  if(w.editing.length>LIMITS.context)throw new Error(contextAdvice);
                  update(replaceText(w,w.editing),true);
                }catch(e){setError(explain(e));return;}
              }
              navigate(key);
            }}>
            {tool===key && <SelectionMark group="workspace-tools"/>}
            <Icon name={icon} size={17}/>{label}
            {key==="evidence" && !!w.evidence.length && <i className={pending?"pending":""}>{w.evidence.length}</i>}
            {key==="withdraw" && !!w.withdrawn.length && <i>{w.withdrawn.length}</i>}
          </button>)}
        </nav>
        <div className="work-status">
          {w.demo && <span className="stamp">示例稿</span>}
          {saving}
          {view!=="edit" && <>
            <Button variant="quiet" title="撤销" aria-label="撤销" disabled={busy || !currentHistory.past.length} onClick={()=>restore(false)}><Icon name="undo"/></Button>
            <Button variant="quiet" title="重做" aria-label="重做" disabled={busy || !currentHistory.future.length} onClick={()=>restore(true)}><Icon name="redo"/></Button>
          </>}
        </div>
      </div>
      {notices}
      {view==="review" && w.editing!==undefined &&
       <NoticeBar>有未应用的全文修改。<button className="text-button" onClick={()=>navigate("edit")}>继续编辑</button></NoticeBar>}
      {view==="review" && pending>0 && <button className="review" onClick={()=>navigate("evidence")}>
        {pending} 条证据待确认<Icon name="right" size={16}/></button>}
      {view==="review" && !!withdrawn.size &&
        <button className="review" onClick={()=>navigate("withdraw")}>已暂时撤掉 {withdrawn.size} 篇文献<Icon name="right" size={16}/></button>}
      {view==="edit" ?
        <section className="edit-paper window">
          <div><h2>{workTitle(w)}</h2><small>{(w.editing??editorText(doc)).length.toLocaleString("zh-CN")} 字</small></div>
          <textarea aria-label="编辑全文" spellCheck={false} value={w.editing??editorText(doc)}
            onChange={e=>{reset();save({...w,editing:e.target.value});}}/>
          <div className="edit-actions">
            <Button variant="primary" onClick={applyEdits}><Icon name="check" size={16}/>保存并校阅</Button>
          </div>
        </section> :
       view==="evidence" ?
        <EvidenceList doc={doc} checks={w.checks} items={w.evidence} sentences={all} back={()=>navigate("review")} locate={locate}
          review={(item,keep,id)=>{reset();update(reviewEvidence(w,item,keep,id),true);}}/> :
       view==="withdraw" ?
        <Withdraw sentences={all} supports={supports} withdrawn={withdrawn} lost={lost.length} locate={locate}
          toggle={key=>update({...w,withdrawn:withdrawn.has(key)?w.withdrawn.filter(k=>k!==key):[...w.withdrawn,key]},true)}
          reset={()=>update({...w,withdrawn:[]},true)}/> :
       view==="search" && finding ?
        <EvidenceSearch key={finding.id} work={w} sentence={finding} service={service} start={startSearch.current}
          rememberField={field=>{
            const live=shelf.read(w.id)??w;
            if((live.searchField||"")!==field)save({...live,searchField:field});
          }}
          grant={shelf.setService} choose={choose} update={collect} back={()=>locate(finding.id,true)}/> :
        <Review w={w} sections={sections} supports={supports} busy={busy} change={change} toggle={toggle} find={showEvidence}
          select={select} mode={controls} compile={run} privacy={privacy} jump={route.sid}/>}
    </div>}
    <Footer>{service.access==="granted" && <button className="text-button" disabled={busy} onClick={logout}>退出联网服务</button>}</Footer>
  </main>;
}
