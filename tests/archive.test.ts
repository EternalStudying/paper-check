import test from "node:test";
import assert from "node:assert/strict";
import { backup, unpack } from "../lib/archive.ts";
import { editDraft, editorText, emptyWork, exampleWork, initialDoc, replaceText, switchMode } from "../lib/work.ts";
import { allSentences } from "../lib/desk.ts";
import { manualPaper } from "../lib/local.ts";
import { reviewReport } from "../lib/report.ts";
import { manuscript } from "../lib/files.ts";

const paper=manualPaper("甲. 研究时间分配的另一种方法[J]. 某期刊, 2021.","研究报告中的一段摘录。");
const file=(raw:unknown)=>new File([JSON.stringify(raw)],"本地稿件.paper.json",{type:"application/json"});

test("校阅备份保留两种检查、编辑进度和证据，恢复时清除站点内的标识",async()=>{
  const work=switchMode({...exampleWork(),id:"owner-id",rev:"private-rev",updated:32,editing:"正在续写",
    evidence:[{paper,sentenceId:"s1",confirmedByUser:true}],results:{s2:[paper]}},true);
  const raw=await backup(work).text();
  assert(!raw.includes("owner-id") && !raw.includes("private-rev"));
  assert.deepEqual(await unpack(file(JSON.parse(raw))),JSON.parse(JSON.stringify({...work,id:"",rev:"",updated:0})));
});
test("每篇稿件的检索领域可以随备份恢复，兼容未记录领域的旧版文件",async()=>{
  const work=exampleWork();
  const saved=JSON.parse(await backup({...work,searchField:"材料科学"}).text());
  assert.equal((await unpack(file(saved))).searchField,"材料科学");
  delete saved.work.searchField;
  assert.equal((await unpack(file(saved))).searchField,undefined);
  for(const searchField of ["文".repeat(49),123,{}]){
    await assert.rejects(unpack(file({...saved,work:{...saved.work,searchField}})),/完整 JSON/);
  }
});
test("无效的备份版本、原句编号、站外脚本链接和无效关联都被拒绝",async()=>{
  const contents=JSON.parse(await backup({...exampleWork(),results:{s2:[paper]}}).text());
  await assert.rejects(unpack(file({})),/完整 JSON/);
  await assert.rejects(unpack(file({...contents,version:4})),/完整 JSON/);
  const {work}=contents;
  for(const change of [
    {index:400},{dirty:["s999"]},{results:{s2:[{...paper,url:"javascript:void(0)"}]}},
    {results:{s2:[{...paper,url:"https://user:password@paper.example"}]}},{doc:{sections:[]}},
    {evidence:[{paper,sentenceId:"s999",confirmedByUser:true}]}
  ]) await assert.rejects(unpack(file({...contents,work:{...work,...change}})),/完整 JSON/);
});
test("普通正文不插入标题，改正文时保留 Word 样式指定的章节标题",()=>{
  const plain=initialDoc({...emptyWork(),draft:"论文题目\n这是第一句。"});
  assert.equal(manuscript(plain,[]).sections[0].title,"");
  const blocks=[{text:"论文题目",heading:true},{text:"无编号的章节",heading:true},{text:"第一句。",heading:false}];
  const draft=editDraft({...emptyWork(),blocks},"论文题目\n无编号的章节\n下一句。");
  const doc=initialDoc(draft);
  assert.equal(doc.sections[0].title,"无编号的章节");
  const changed=replaceText({...draft,doc},editorText(doc).replace("下一句","第三句"));
  assert.equal(changed.doc!.sections[0].title,"无编号的章节");
  assert.equal(allSentences(changed.doc!).length,1);
});
test("重复句删减后不直接继承证据，孤立摘录仍在复核清单里",()=>{
  const draft="第一句。相同的结论。隔开的句子。相同的结论。最后一句。";
  const w={...emptyWork(),draft,evidence:[{paper,confirmedByUser:true,sentenceId:"s2"}]};
  const result=replaceText({...w,doc:initialDoc(w)},draft.replace("相同的结论。",""));
  assert(result.evidence[0].needsReview);
  assert(!allSentences(result.doc!).some(s=>s.id===result.evidence[0].sentenceId));
  assert.equal(manuscript(result.doc!,result.evidence).references.length,0);
  assert.match(reviewReport(result.doc!,result,"本地规则"),/研究报告中的一段摘录/);
});
