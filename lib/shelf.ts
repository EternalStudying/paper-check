import { emptyWork, workTitle, type Work } from "./work.ts";

export type Connection = {mode:"local"|"online"|"mock";access?:"locked"|"granted";offline?:boolean};
export type View = "home"|"library"|"draft"|"review"|"edit"|"evidence"|"withdraw"|"search";
export type Route = {view:View;id:string;sid?:string};
export const home:Route={id:"",view:"home"};
export const library:Route={id:"",view:"library"};

export function routeFor(hash:string):Route {
  if (hash==="#library") return library;
  const parts=/^#paper\/([\w-]+)\/(draft|review|edit|evidence|withdraw|search)(?:\/(s\d+))?$/.exec(hash);
  return parts ? {view:parts[2] as View,id:parts[1],sid:parts[3]} : home;
}
export function pathFor({id,view,sid}:Route) {
  if(view==="library") return "/#library";
  if(!id || view==="home") return "/";
  return "/#paper/"+id+"/"+view+(sid?"/"+sid:"");
}
export function resume(w:Work):Route {
  return {id:w.id,view:w.doc?(w.editing!==undefined?"edit":"review"):"draft"};
}

export async function connection():Promise<Connection> {
  try {
    const r=await fetch("/api/status",{cache:"no-store",signal:AbortSignal.timeout(4800)});
    if(!r.ok) throw new Error();
    const data=await r.json();
    if (!["local","online","mock"].includes(data.mode)) throw new Error();
    return data;
  } catch { return {mode:"local",offline:true}; }
}

export function legacyWork(value:string):Work {
  const prior=JSON.parse(value);
  if (typeof prior?.draft!=="string" || !Array.isArray(prior.diagnostics) || !Array.isArray(prior.evidence))
    throw new Error("旧稿格式有误");
  const {lastOnline,...rest}=prior;
  return {...emptyWork(),...rest,id:"imported",rev:"v1",updated:Date.now(),online:lastOnline??true};
}

export type Library = {
  all:()=>Promise<Work[]>;
  save:(w:Work,previous:string)=>Promise<void>;
  remove:(w:Work)=>Promise<void>;
  close:()=>void;
};
export class Conflict extends Error {}

// 用一个读写事务比较前一版并写入。旧标签页不能覆盖另一个标签页刚保存或删除的稿件。
export async function openLibrary(mock:boolean):Promise<Library> {
  const name=mock?"paper-check-test":"paper-check";
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open(name,1);
    r.onupgradeneeded=()=>r.result.createObjectStore("works",{keyPath:"id"});
    r.onerror=()=>reject(r.error);
    r.onsuccess=()=>resolve(r.result);
    r.onblocked=()=>reject(new Error("存储被占用"));
  });
  db.onversionchange=()=>db.close();
  function write(id:string,expected:string,work?:Work) {
    return new Promise<void>((resolve,reject)=>{
      const tx=db.transaction("works","readwrite");
      const works=tx.objectStore("works");
      const get=works.get(id);
      get.onsuccess=()=>{
        if ((get.result?.rev ?? "")!==expected) {
          reject(new Conflict());
          tx.abort();
        } else if (work) works.put(work);
        else works.delete(id);
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  }
  return {
    all:()=>new Promise<Work[]>((resolve,reject)=>{
      const all=db.transaction("works").objectStore("works").getAll();
      all.onsuccess=()=>resolve(all.result);
      all.onerror=()=>reject(all.error);
    }),
    save:(w,prev)=>write(w.id,prev,w),
    remove:w=>write(w.id,w.rev),
    close:()=>db.close()
  };
}

export async function migrate(db:Library,mock:boolean) {
  const key="argument-compiler-v1"+(mock?"-mock":"");
  const raw=localStorage.getItem(key);
  if (!raw) return;
  const old=legacyWork(raw);
  const {validatedCopy}=await import("./archive.ts");
  const w={...validatedCopy(old),id:old.id,rev:old.rev,updated:old.updated};
  try { await db.save(w,""); }
  catch(e) { if (!(e instanceof Conflict)) throw e; }
  // 首次迁移必须确认事务已经落盘，保留格式异常或迁移期间变更的原记录。
  const copy=(await db.all()).find(p=>p.id===w.id);
  if (copy?.rev==="v1" && copy.draft===w.draft && localStorage.getItem(key)===raw)
    localStorage.removeItem(key);
}

export type Unfinished={work:Work;previous:string[]};
export const recoveryKey=(mock:boolean)=>mock?"paper-check-pending-test":"paper-check-pending";

// 页面关闭时 IndexedDB 的读取可能尚未回调。只为未完的写入留一份标签页内的快照。
// 若另一个标签页抢先提交，旧内容只写入单独的副本。
export async function recoverWrites(db:Library,mock:boolean) {
  const key=recoveryKey(mock);
  const raw=sessionStorage.getItem(key);
  if(!raw)return false;
  const records=JSON.parse(raw) as Unfinished[];
  const {validatedCopy}=await import("./archive.ts");
  const saved=new Map((await db.all()).map(w=>[w.id,w.rev]));
  let conflict=false;
  for (const {work,previous} of records) {
    const {id,rev,updated}=work;
    if(!/^[\w-]+$/.test(id) || !/^[a-f0-9]{24}$/.test(rev) || !Number.isSafeInteger(updated) ||
        !Array.isArray(previous) || !previous.every(p=>typeof p==="string")) throw new Error("快照格式有误");
    if(saved.get(id)===rev || saved.has("copy-"+rev))continue;
    const w={...validatedCopy(work),id,rev,updated};
    const last=saved.get(id)??"";
    if(previous.includes(last)) {
      try {await db.save(w,last);continue;}
      catch(e){if(!(e instanceof Conflict))throw e;}
    }
    await db.save({...w,id:"copy-"+rev,name:workTitle(w)+" · 恢复副本"},"");
    conflict=true;
  }
  if(sessionStorage.getItem(key)===raw) sessionStorage.removeItem(key);
  return conflict;
}
