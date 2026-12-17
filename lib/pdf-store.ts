import { LIMITS } from "./limits.ts";
import { pdfPages } from "./pdf.ts";
import { pageText, type PdfEntry } from "./pdf-index.ts";

// 单独保存 PDF，避免每次列目录、保存稿件或备份时复制大型文件。
const stores=["entries","pages","files"];
async function open(){
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open("paper-check-pdf-library",1);
    r.onupgradeneeded=()=>{for(const name of stores)r.result.createObjectStore(name);};
    r.onblocked=()=>reject(new Error("文献库正被占用，请关闭旧页面后重试。"));
    r.onerror=()=>reject(r.error);
    r.onsuccess=()=>resolve(r.result);
  });
  db.onversionchange=()=>db.close();
  return db;
}

async function read<T>(name:string,id?:string):Promise<T>{
  const db=await open();
  try{
    const store=db.transaction(name).objectStore(name);
    const request=id?store.get(id):store.getAll();
    return await new Promise<T>((resolve,reject)=>{
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }finally{db.close();}
}
export const pdfList=async()=>(await read<PdfEntry[]>("entries")).sort((a,b)=>b.created-a.created);
export const getPages=(id:string)=>read<string[]|undefined>("pages",id);
export const getPdf=(id:string)=>read<Blob|undefined>("files",id);

async function change(id:string,run:(tx:IDBTransaction,current?:PdfEntry)=>void){
  const db=await open();
  try{
    return await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(stores,"readwrite");
      const request=tx.objectStore("entries").get(id);
      request.onsuccess=()=>{
        try{run(tx,request.result);}
        catch(error){tx.abort();reject(error);}
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close();}
}

export async function importPdf(file:File){
  if(file.size>LIMITS.file)throw new Error("超过 15 MB，请压缩后再导入。");
  const bytes=await file.arrayBuffer();
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  const id=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
  if(await read<PdfEntry|undefined>("entries",id))throw new Error("此文件已入库。");
  const pages=(await pdfPages(new Uint8Array(bytes))).map(pageText);
  const entry:PdfEntry={id,name:file.name,title:file.name.replace(/\.pdf$/i,"")||file.name,
    size:file.size,count:pages.length,created:Date.now(),citation:""};
  await change(id,(tx,prior)=>{
    if(prior)throw new Error("此文件已入库。");
    tx.objectStore("entries").add(entry,id);
    tx.objectStore("pages").add(pages,id);
    tx.objectStore("files").add(file.slice(0,file.size,"application/pdf"),id);
  });
  return entry;
}
export function saveCitation(entry:PdfEntry,citation:string,title:string){
  return change(entry.id,(tx,current)=>{
    if(!current)throw new Error("文献已从其他页面移除，请重新导入。");
    if(current.citation!==entry.citation && current.citation!==citation)
      throw new Error("题录已在其他页面修改，请刷新后再试。");
    tx.objectStore("entries").put({...current,citation,title},entry.id);
  });
}
export function removePdf(entry:PdfEntry){
  return change(entry.id,(tx,current)=>{
    if(current && current.created!==entry.created)throw new Error("文献已更新，请刷新后再试。");
    for(const name of stores)tx.objectStore(name).delete(entry.id);
  });
}
export function pdfError(error:unknown){
  if(error instanceof Error){
    if(error.name==="QuotaExceededError")return "浏览器存储空间不足，请清理不再需要的文献。";
    if(/password/i.test(error.message))return "PDF 已加密，请导入解密后的副本。";
    if(/[一-鿿]/.test(error.message))return error.message;
  }
  return "无法读取文件或访问本地文献库，请检查文件完整性和浏览器存储权限。";
}
