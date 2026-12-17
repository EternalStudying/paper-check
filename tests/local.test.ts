import test from "node:test";
import assert from "node:assert/strict";
import { inspectLocally, manualPaper } from "../lib/local.ts";
import { sample } from "../lib/sample.ts";
import { blocksFromText,buildDoc } from "../lib/text.ts";
import { citeDiagnostics } from "../lib/client.ts";
import { counts,supportsOf,allSentences,invalidateEvidence,viewDiagnostics } from "../lib/desk.ts";
import { manuscript } from "../lib/files.ts";
import { reviewReport } from "../lib/report.ts";
import { judge } from "../lib/server/reading.ts";
import { GET } from "../app/api/status/route.ts";
import { POST } from "../app/api/search/route.ts";

function inspect(text:string) {
  const doc = buildDoc(blocksFromText(text));
  const {diagnostics,checks} = inspectLocally(doc,allSentences(doc),text);
  return [...diagnostics,...citeDiagnostics(checks)];
}
test("示例五类问题都能离线定位，原稿不发往服务端",t=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("不应访问网络"));
  const issues=inspect(sample);
  assert.deepEqual(new Set(issues.map(d=>d.kind)),new Set(["missing","causal","general","concept","citation"]));
  assert.ok(issues.find(d=>d.kind==="citation")?.reason.includes("出处待补充"));
  assert.equal(issues.filter(d=>d.kind==="citation").length,1);
});
test("独立稿件支持同一句多处提示，放缓语气仍需为数据补证据",()=>{
  const kinds=(s:string)=>inspect(s).map(d=>d.kind).sort();
  assert.deepEqual(kinds("短视频的普及导致大学生成绩普遍下降。"),["causal","general","missing"]);
  assert.deepEqual(kinds("已有研究发现，部分学生的成绩可能下降。"),["missing"]);
  assert.deepEqual(kinds("这是否会导致成绩下降？"),[]);
  assert.deepEqual(kinds("这不能证明阅读导致视力下降。"),[]);
  assert.deepEqual(kinds("这一选择体现了时间正义。时间正义是指个体对时间的自主支配。"),[]);
  assert.deepEqual(kinds("数据显示，成绩下降了10%[2]。\n参考文献\n[2] 甲. 测试条目[J]. 测试, 2024."),[]);
  assert.deepEqual(kinds("成绩下降了10%[2]。"),["citation"]);
});
const citation="测试作者. 测试专用题名[J]. 测试刊名, 2023.";
const quote="这是一段测试依据，不能用于论文。";
test("手录证据需要作者、题名、年份、摘录与确认，保留未核实状态",()=>{
  for (const raw of ["无格式",citation.replace("2023",""),citation.replace("测试作者. ","")])
    assert.throws(()=>manualPaper(raw,quote));
  assert.throws(()=>manualPaper(citation,"。"));
  const paper=manualPaper(citation,quote);
  assert.equal(paper.verified,false);
  assert.equal(counts({paper,sentenceId:"s1",confirmedByUser:false}),false);
  assert.equal(counts({paper,sentenceId:"s1",confirmedByUser:true}),true);
});
test("改句后仅本句证据待复核，不再解除缺证据或写入导出；重确认可恢复",()=>{
  const text="阅读习惯改变了成绩。另一句。";
  const doc=buildDoc(blocksFromText(text));
  const e={paper:manualPaper(citation,quote),sentenceId:"s1",confirmedByUser:true};
  const pending=invalidateEvidence([e,{...e,sentenceId:"s2"}],"s1");
  assert.deepEqual(pending.map(counts),[false,true]);
  const supports=supportsOf(doc,pending);
  assert.deepEqual(supports.map(s=>s.sentenceId),["s2"]);
  assert.equal(viewDiagnostics(inspect(text),supports,new Set())[0].state,"open");
  assert.doesNotMatch(manuscript(doc,pending).sections[0].paragraphs[0],/成绩\[/);
  assert.equal(manuscript(doc,[pending[0]]).references.length,0);
  assert.match(manuscript(doc,[{...pending[0],needsReview:false}]).sections[0].paragraphs[0],/成绩\[1\]/);
});
test("导出避开原文悬空编号，不会把新文献错挂到旧引用",()=>{
  const doc=buildDoc(blocksFromText("第一句[1-3]。第二句。"));
  const m=manuscript(doc,[{paper:manualPaper(citation,quote),sentenceId:"s2",confirmedByUser:true}]);
  assert.match(m.references[0],/^\[4\]/);
  assert.equal(m.sections[0].paragraphs[0],"第一句[1-3]。第二句[4]。");
});
test("原句核对保留小数点、正负号与百分号",()=>{
  for (const quote of ["实验结果为15%。","实验结果为+1.5%。","实验结果为-1.5倍。"])
    assert.equal(judge({quote,relation:"supports"},"实验结果为-1.5%。").relation,"unclear");
});
test("状态接口不泄漏密钥。主动关键词查找不依赖大模型，只返回去重后的题录",async t=>{
  process.env.PAPER_DATA_DIR=":memory:";
  process.env.DEEPSEEK_API_KEY="test-key";
  assert.deepEqual(await GET().json(),{mode:"online"});
  delete process.env.DEEPSEEK_API_KEY;
  assert.deepEqual(await GET().json(),{mode:"local"});
  const urls:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:URL)=>{
    urls.push(url.href);
    const hit={title:["Library habits and learning"],URL:"https://example.org/book",abstract:"不能仅凭此摘要下判断"};
    return Response.json({results:[hit],message:{items:[hit]}});
  });
  const req=(term:string)=>new Request("http://localhost/api/search",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({term,claim:"private-text"})});
  assert.equal((await POST(req(" "))).status,400);
  const {papers}=await (await POST(req("reading habits"))).json();
  assert.equal(urls.length,2);
  assert.ok(urls.every(u=>!u.includes("private-text")&&!u.includes("deepseek")));
  assert.equal(papers.length,1);
  assert.equal(papers[0].level,"仅题录");
  assert.equal(papers[0].relation,"unclear");
  assert.equal(papers[0].abstract,"");
});
test("暂时撤证不改变复核清单，待复核证据只保留在清单中",()=>{
  const doc=buildDoc(blocksFromText("阅读时长可能与成绩有关。"));
  const evidence=[{paper:manualPaper(citation,quote),sentenceId:"s1",confirmedByUser:true,needsReview:true}];
  const diagnostics=inspect("阅读时长可能与成绩有关。");
  const report=reviewReport(doc,{demo:false,checked:["s1"],dirty:[],diagnostics,evidence,checks:[]},"本地规则");
  assert.match(report,/待复核，不写入论文/);
  assert.match(report,/缺证据 · 待修改/);
  assert.ok(report.includes(quote));
  assert.equal(manuscript(doc,evidence).references.length,0);
  assert.ok(!supportsOf(buildDoc(blocksFromText(sample)),[]).some(s=>s.label.includes("出处待补充")));
});
