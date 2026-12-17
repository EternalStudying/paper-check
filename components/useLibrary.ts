import { useEffect, useRef, useState } from "react";
import { Conflict, connection, home, library, migrate, openLibrary, pathFor, recoverWrites, recoveryKey, resume, routeFor,
  type Connection, type Library, type Route, type Unfinished, type View } from "../lib/shelf.ts";
import { identity, workTitle, type Work } from "../lib/work.ts";

export function useLibrary() {
  const [papers,setPapers]=useState<Work[]>([]);
  const [route,setRoute]=useState<Route>(home);
  const [ready,setReady]=useState(false);
  const [service,setService]=useState<Connection>({mode:"local"});
  const [notice,setNotice]=useState("");
  const [unsaved,setUnsaved]=useState<string[]>([]);
  const [preference,setPreference]=useState(false);
  const db=useRef<Library|null>(null);
  const records=useRef(new Map<string,Work>());
  const pending=useRef(new Map<string,Unfinished>());
  const failed=useRef(new Set<string>());
  const [saving,setSaving]=useState(false);

  function refresh() {
    setPapers([...records.current.values()].sort((a,b)=>b.updated-a.updated));
  }

  useEffect(()=>{
    let alive=true;
    let key="";
    const readAddress=()=>setRoute(routeFor(location.hash));
    const protect=()=>{
      if(!key || !pending.current.size)return true;
      try {
        sessionStorage.setItem(key,JSON.stringify([...pending.current.values()]));
        return true;
      } catch {return false;}
    };
    const leaving=(e:BeforeUnloadEvent)=>{
      if (!protect() || failed.current.size) e.preventDefault();
    };
    window.addEventListener("hashchange",readAddress);
    window.addEventListener("popstate",readAddress);
    window.addEventListener("beforeunload",leaving);
    window.addEventListener("pagehide",protect);
    void (async()=>{
      const status=await connection();
      if (!alive) return;
      const mock=status.mode==="mock";
      let pref=false;
      try { pref=localStorage.getItem("paper-mode")==="ai"; } catch { /* 临时会话 */ }
      setPreference(pref);
      setService(status);
      try {
        const store=await openLibrary(mock);
        if (!alive) {store.close();return;}
        db.current=store;
        try { await migrate(store,mock); }
        catch {if(alive)setNotice("旧稿暂时无法导入，原记录仍在此浏览器中。");}
        try {
          if(await recoverWrites(store,mock) && alive) setNotice("其他页面已修改原稿。刷新前的内容已另存到「我的稿件」。");
          key=recoveryKey(mock);
        } catch {if(alive)setNotice("刷新前的内容暂时无法恢复，已保存的稿件仍可打开。");}
        const all=await store.all();
        if (!alive) return;
        records.current=new Map(all.map(w=>[w.id,w]));
        refresh();
      } catch {
        if(!alive) return;
        setNotice("浏览器未开启本地存储。离开前请下载稿件。");
      }
      readAddress();
      setReady(true);
    })();
    async function sync() {
      if(!db.current) return;
      try {
        const before=new Map(records.current);
        const list=await db.current.all();
        if(!alive) return;
        const current=new Map(list.map(p=>[p.id,p]));
        for(const [id,w] of records.current) {
          if (pending.current.has(id) || failed.current.has(id) || w!==before.get(id)) current.set(id,w);
        }
        for (const id of before.keys()) if(!records.current.has(id)) current.delete(id);
        records.current=current;
        refresh();
      } catch {if(alive)setNotice("暂时无法读取稿件，请稍后刷新。");}
    }
    window.addEventListener("focus",sync);
    return ()=>{
      alive=false;
      window.removeEventListener("popstate",readAddress);
      window.removeEventListener("hashchange",readAddress);
      window.removeEventListener("beforeunload",leaving);
      window.removeEventListener("pagehide",protect);
      window.removeEventListener("focus",sync);
      db.current?.close();
      db.current=null;
    };
  },[]);

  function go(target:Route,replace=false,scroll=true) {
    const path=pathFor(target);
    if (location.pathname+location.search+location.hash!==path) {
      if (replace) history.replaceState(null,"",path);
      else history.pushState(null,"",path);
    }
    setRoute(target);
    if(scroll) window.scrollTo({top:0,behavior:"instant"});
  }
  function prefer(online:boolean) {
    setPreference(online);
    try {localStorage.setItem("paper-mode",online?"ai":"local");} catch { /* 隐私浏览 */ }
  }
  function mark(id:string,problem:boolean) {
    if(problem) failed.current.add(id);
    else failed.current.delete(id);
    setUnsaved([...failed.current]);
  }
  function save(work:Work,afterSave?:()=>void) {
    const id=work.id || identity();
    const w={...work,id,rev:identity(),updated:Date.now()};
    // 网络返回时另一标签页可能已经改稿。始终比较操作开始时读到的版本。
    const prev=work.id ? work.rev : "";
    records.current.set(id,w);
    refresh();
    if (!db.current) {mark(id,true);return w;}
    const prior=pending.current.get(id);
    const previous=prior?.work.rev===prev ? prior.previous : [];
    const entry={work:w,previous:[...previous,prev]};
    pending.current.set(id,entry);
    setSaving(true);
    db.current.save(w,prev).then(()=>{
      if (pending.current.get(id)===entry) mark(id,false);
      afterSave?.();
    }).catch(e=>{
      if (pending.current.get(id)!==entry) return;
      mark(id,true);
      setNotice(e instanceof Conflict?"这份稿件已在其他页面变更。当前改动可以另存为副本。":"保存失败，请留出浏览器存储空间或下载稿件。");
    }).finally(()=>{
      if (pending.current.get(id)===entry) pending.current.delete(id);
      setSaving(!!pending.current.size);
    });
    return w;
  }

  function add(work:Work,view?:View,replace=false) {
    const w=save({...work,id:""});
    go(view ? {id:w.id,view} : resume(w),replace,!replace);
    return w;
  }
  async function remove(w:Work) {
    try {
      if(db.current && !failed.current.has(w.id)) await db.current.remove(w);
      records.current.delete(w.id);
      mark(w.id,false);
      refresh();
      if(route.id===w.id) go(library,true);
    } catch {setNotice("稿件已在其他页面变更，请刷新后再删除。");}
  }
  function duplicate(w:Work) {
    const failedVersion=failed.current.has(w.id);
    const copy=save({...w,id:"",name:workTitle(w)+" · 副本"},()=>{
      if(!failedVersion || !db.current) return;
      void db.current.all().then(list=>{
        if(records.current.get(w.id)?.rev!==w.rev) return;
        const saved=list.find(item=>item.id===w.id);
        if(saved)records.current.set(w.id,saved);
        else records.current.delete(w.id);
        mark(w.id,false);
        setNotice("");
        refresh();
      }).catch(()=>setNotice("副本已保存，请刷新后再看原稿。"));
    });
    go(resume(copy));
  }
  const read=(id:string)=>records.current.get(id);
  return {papers,route,ready,service,notice,setNotice,unsaved,saving,preference,prefer,setService,go,save,read,add,remove,duplicate};
}
