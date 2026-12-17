import test from "node:test";
import assert from "node:assert/strict";
import { findSpans, pageText, queryGroups, searchPages, passage, pdfEvidence, type PdfEntry } from "../lib/pdf-index.ts";
import { counts } from "../lib/desk.ts";
import { backup,unpack } from "../lib/archive.ts";
import { emptyWork,initialDoc } from "../lib/work.ts";

const result="Prewetted ceramsite reduced autogenous shrinkage by 42.6%.";
const pages=["Autogenous shrinkage in concrete", "", "Results. "+result+" Compressive strength increased."];
const entry:PdfEntry={id:"a".repeat(64),name:"lab.pdf",title:"Lab",count:3,size:42,created:1,citation:""};
const citation="林青. 轻骨料收缩试验[J]. 建筑材料学报, 2024, 12(2): 11-15.";

test("中英文术语在同页同时出现，跨过空白页后保留实际页码和小数点",()=>{
  const group=queryGroups("陶粒 自收缩 42.6%",true);
  const found=searchPages(entry.id,pages,group);
  assert.deepEqual(found.map(h=>h.page),[3]);
  assert.equal(passage(pages[2],found[0].position),result);
  assert.deepEqual(searchPages("book",["陶粒","","自收缩降低了42.6%"],group),[]);
  assert.equal(searchPages("book",pages,queryGroups("自收缩",true)).length,2);
  assert.equal(searchPages("book",pages,queryGroups("自收缩",false)).length,0);
});
test("精确短语容忍断行、大小写和全角字符，不改变原始偏移量或小数",()=>{
  const text=pageText("测 试：AutoGenous \n Shrinkage 降低了４２．６％。");
  const [hit]=findSpans(text,queryGroups("autogenous shrinkage",false));
  assert.equal(text.slice(hit.start,hit.end),"AutoGenous\nShrinkage");
  const [value]=findSpans(text,queryGroups("42.6%",false));
  assert.equal(text.slice(value.start,value.end),"４２．６％");
  assert.equal(findSpans("142.6% 42.63%",queryGroups("42.6%",false)).length,0);
  assert.equal(findSpans("internet",queryGroups("net",false)).length,0);
});
test("错误页码、拼接句和修改后的摘录均不能选用，完整题录和原文可回查",()=>{
  for(const [page,quote] of [[2,result],[0,result],[3,result.replace("42.6","52.6")],[3,"Results. Compressive strength increased."]] as const)
    assert.throws(()=>pdfEvidence(entry,pages,page,quote,citation),/不一致/);
  assert.throws(()=>pdfEvidence(entry,pages,3,result,"未填写"));
  const paper=pdfEvidence(entry,pages,3,result,citation);
  assert.equal(paper.quotePage,3);
  assert.equal(paper.quote,result);
  assert.equal(paper.localPdf,entry.id);
  assert.equal(paper.pdfOffset,9);
  const repeated=[result+" "+result];
  assert.equal(pdfEvidence(entry,repeated,1,result,citation,result.length+1).pdfOffset,result.length+1);
  assert.equal(paper.verified,false);
  assert.equal(counts({sentenceId:"s1",paper,confirmedByUser:false}),false);
  assert.equal(counts({sentenceId:"s1",paper,confirmedByUser:true}),true);
});
test("稿件备份保留 PDF 摘录、页码和文献标识，不带其他页面全文",async()=>{
  const w={...emptyWork(),draft:"研究记录\n预湿陶粒减少自收缩。"};
  const doc=initialDoc(w);
  const sentenceId=doc.sections[0].paragraphs[0].sentences[0].id;
  const paper=pdfEvidence(entry,pages,3,result,citation);
  const file=backup({...w,doc,evidence:[{sentenceId,paper,confirmedByUser:true}]});
  assert.ok(!(await file.text()).includes(pages[0]));
  const restored=await unpack(new File([file],"backup.json"));
  assert.equal(restored.evidence[0].paper.localPdf,entry.id);
  assert.equal(restored.evidence[0].paper.quotePage,3);
  assert.equal(restored.evidence[0].paper.pdfOffset,9);
  assert.equal(restored.evidence[0].paper.quote,result);
});
