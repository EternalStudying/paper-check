import test from "node:test";
import assert from "node:assert/strict";
import { contextFor, editorText, emptyWork, exampleWork, initialDoc, replaceText, reviewEvidence, reviseSentence, switchMode } from "../lib/work.ts";
import { legacyWork, pathFor, routeFor } from "../lib/shelf.ts";
import { allSentences, counts } from "../lib/desk.ts";
import { manualPaper } from "../lib/local.ts";
import { importDraft, manuscript } from "../lib/files.ts";
import { check } from "../lib/check.ts";
import type { Work } from "../lib/work.ts";

function cited():Work {
  const work=exampleWork();
  const paper=manualPaper("李某. 关于平台劳动的访谈[J]. 甲刊, 2022.","仅为离线测试的摘录。");
  const s=allSentences(work.doc!).find(s=>s.text.includes("配送倒计时改变了"))!;
  return {...work,evidence:[{sentenceId:s.id,paper,confirmedByUser:true}]};
}
test("查看示例和切换模式不发出外部请求，原来的校阅结果可以恢复",t=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("不应发请求"));
  const work=cited();
  const online=switchMode(work,true);
  assert.equal(online.diagnostics.length,0);
  assert.deepEqual(online.evidence,work.evidence);
  assert.deepEqual(switchMode(online,false).diagnostics,work.diagnostics);
  const s=allSentences(work.doc!)[0];
  const modified=reviseSentence(online,{...s,text:"另一句。"});
  assert.deepEqual(switchMode(modified,false).dirty,[s.id]);
});
test("保存全文允许分句变化，自动对齐未改的原句、证据和批注",()=>{
  const w=cited();
  const raw=editorText(w.doc!);
  const result=replaceText(w,raw.replace("午饭时间","新插入的一句。午饭时间"));
  const e=result.evidence[0];
  assert.notEqual(e.sentenceId,w.evidence[0].sentenceId);
  assert(counts(e));
  assert(allSentences(result.doc!).find(s=>s.id===e.sentenceId)?.text.includes("改变了"));
  assert(result.diagnostics.some(d=>d.id==="missing:"+e.sentenceId && d.sentenceId===e.sentenceId));
  assert.equal(manuscript(result.doc!,result.evidence).references.length,4);
  assert.throws(()=>replaceText(w,"  "),/正文/);
});
test("整篇改写后变动的原句需确认，删除的原句不把证据转给其他句子",()=>{
  const w=cited();
  const raw=editorText(w.doc!);
  const changed=replaceText(w,raw.replace("改变了","影响了"));
  assert.equal(changed.evidence[0].needsReview,true);
  assert(changed.dirty.includes(changed.evidence[0].sentenceId));
  assert.equal(manuscript(changed.doc!,changed.evidence).references.length,3);
  const gone=replaceText(w,raw.replace("配送倒计时改变了骑手选择路线的方式。",""));
  assert.equal(gone.evidence[0].needsReview,true);
  assert(!allSentences(gone.doc!).some(s=>s.id===gone.evidence[0].sentenceId));
  assert.match(gone.evidence[0].original!,/倒计时/);
  const linked=reviewEvidence(gone,gone.evidence[0],true,"s1");
  assert.equal(manuscript(linked.doc!,linked.evidence).references.length,4);
});
test("同一稿件的导航只使用片段和不含正文的编号",()=>{
  assert.equal(pathFor(routeFor("#paper/abc/review/s2")),"/#paper/abc/review/s2");
  assert.equal(routeFor("#paper/abc/search/not-a-sentence").view,"home");
  assert.equal(routeFor("#library").view,"library");
  assert.equal(legacyWork(JSON.stringify({...emptyWork(),lastOnline:true})).online,true);
  assert.throws(()=>legacyWork("{}"));
});
test("文本导入支持 UTF-8 和 BOM，拒绝空文件和错误扩展名",async()=>{
  const read=(name:string,data:string)=>importDraft(new File([data],name));
  assert.equal((await read("原稿.TXT","\uFEFF文章\n正文。")).draft,"文章\n正文。");
  await assert.rejects(read("empty.txt"," "),/没有找到/);
  await assert.rejects(read("ex.pdf","test"),/docx/);
});
test("纯本地检查不请求 API，在线检查对无引用段落只发起一次编译",async t=>{
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:unknown)=>{
    calls.push(String(url));return Response.json({diagnostics:[]});
  });
  const w=cited();
  const args:Parameters<typeof check>=[w,w.doc!,[allSentences(w.doc!)[0]],new AbortController().signal];
  await check(...args);
  assert.deepEqual(calls,[]);
  await check(switchMode(w,true),args[1],args[2],args[3]);
  assert.deepEqual(calls,["/api/compile"]);
});
test("六万字边界不为隐式标题或空行额外计数",async()=>{
  const draft=("原".repeat(5999)+"。").repeat(10);
  const work={...emptyWork(),draft};
  const doc=initialDoc(work);
  assert.equal(contextFor(doc).length,60000);
  const first=allSentences(doc).slice(0,1);
  const result=await check(work,doc,first,new AbortController().signal);
  assert.deepEqual(result.diagnostics,[]);
});
