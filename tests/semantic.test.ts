import test from "node:test";
import assert from "node:assert/strict";
import { keywordPlan, scoreCandidate, primaryHit } from "../lib/keywords.ts";
import { analyzeClaim } from "../lib/claim-analysis.ts";
import { applySemantic } from "../lib/server/semantic.ts";
import { judge } from "../lib/server/reading.ts";
import { POST } from "../app/api/search/route.ts";
import type { Paper } from "../lib/types.ts";

const claim="改用干陶粒组作对照，预湿后的自收缩降低了42.6%，抗压强度提高了23.2%。";
const source="Compared with dry ceramsite controls, prewetting reduced autogenous shrinkage by 42.6% and increased compressive strength by 23.2%.";
const states=(text:string)=>analyzeClaim(claim,text).findings.map(f=>f.state);
test("同一指标分句内核对方向、数字和单位，保留对应原句",()=>{
  assert.deepEqual(states(source),["consistent","consistent"]);
  assert.deepEqual(analyzeClaim(claim,source).missing,[]);
  assert.equal(analyzeClaim(claim,source).findings[0].quote,source);
  assert.deepEqual(states("自收缩降低了23.2%，抗压强度提高了42.6%。"),["limited","limited"]);
  assert.deepEqual(states("自收缩增加42.6%。抗压强度提高了23.2 MPa。"),["conflict","limited"]);
  assert.deepEqual(states("自收缩降至42.6%。"),["limited","missing"]);
  assert.deepEqual(states("Autogenous shrinkage decreased by 42.6%. No significant increase in compressive strength was observed."),["consistent","limited"]);
  assert.deepEqual(states("Autogenous shrinkage and compressive strength were tested."),["limited","limited"]);
  assert.deepEqual(states("The compressive strength increased by 23.2%."),["missing","consistent"]);
});
test("无显著差异、相反结论、混合结果和标题相关必须区分",()=>{
  const status=(s:string)=>analyzeClaim("工作记忆提高了。",s).findings[0].state;
  assert.equal(status("Working memory did not improve."),"limited");
  assert.equal(status("Working memory decreased."),"conflict");
  assert.equal(status("Working memory decreased. Working memory increased."),"limited");
  assert.equal(status("工作记忆与注意的关系"),"limited");
  assert.equal(status("无关研究"),"missing");
});
test("即使数值和单位相同，也要区分起点、变化量与终值",()=>{
  const pairs=[
    ["孔隙率降低了20%。","孔隙率降低到20%。"],
    ["孔隙率降低至 20%。","孔隙率降低了２０％。"],
    ["抗压强度提高了20%。","抗压强度提高到了约 20%。"],
    ["抗压强度增加了 20 MPa。","Compressive strength increased to 20 MPa."],
    ["抗压强度提高到 20 MPa。","Compressive strength increased by 20 MPa."],
    ["学习成绩下降了10%。","学习成绩从10%下降到5%。"],
  ];
  for(const [target,quote] of pairs){
    const result=analyzeClaim(target,quote).findings[0];
    assert.equal(result.state,"limited",target+quote);
    assert.match(result.note,/变化幅度|终值/);
    const verdict=judge({relation:"supports",quote,quotePage:2},["",quote],target);
    assert.equal(verdict.relation,"qualifies",target+quote);
    assert.equal(verdict.quotePage,2);
  }
  for(const [target,quote] of [
    ["抗压强度提高了20%。","Compressive strength increased by 20%."],
    ["孔隙率降低到 20%。","孔隙率降至20%。"],
  ])assert.equal(judge({relation:"supports",quote},quote,target).relation,"supports");
  const unknown="样本覆盖率提高到20%。";
  assert.equal(judge({relation:"supports",quote:unknown},unknown,"样本覆盖率提高了20%。").relation,"qualifies");
});
test("不同研究对象和相关性证据不能用来确认因果",()=>{
  const analysis=analyzeClaim("短视频导致大学生学习成绩下降。","Short video use was associated with lower academic performance in school children.");
  assert.ok(analysis.missing.includes("大学生"));
  assert.ok(analysis.findings.some(f=>f.label==="因果关系" && f.state==="limited"));
});
test("即使模型声称支持，只有一项或相反方向的引文不能自动计入支撑",()=>{
  const check=(quote:string)=>judge({relation:"supports",reason:"全部支持",quote},quote,claim);
  assert.equal(check(source).relation,"supports");
  assert.equal(check("自收缩降低42.6%，抗压强度提高23.2%。").relation,"qualifies");
  assert.equal(check(source.replace("increased","decreased")).relation,"qualifies");
  assert.equal(check(source.replace("23.2%","25%")).relation,"qualifies");
  assert.equal(judge({relation:"supports",quote:source},"Different quote.",claim).relation,"unclear");
});
test("语义补充受领域与精确模式限制，摘要只按索引摘录，低相似候选丢弃",()=>{
  const paper={title:"Pre-soaked porous shale",url:"https://example.org/article",type:"article",
    abstract:"The experiment tracked early concrete deformation.",relation:"unclear",level:"仅题录"} as Paper;
  const plan=keywordPlan("陶粒");
  assert.equal(scoreCandidate(paper,plan,"OpenAlex",0),null);
  assert.equal(scoreCandidate(paper,keywordPlan("陶粒","心理学"),"OpenAlex",0,true),null);
  assert.equal(scoreCandidate(paper,keywordPlan("陶粒","",true),"OpenAlex",0,true),null);
  const h=scoreCandidate(paper,plan,"OpenAlex",0,true)!;
  const strong={topic:.9,claim:.91,sentence:0};
  const results=applySemantic([h,h],[strong,{topic:.7,claim:.68,sentence:0}]);
  assert.equal(results.length,1);
  assert.ok(primaryHit(results[0]) && !results[0].complete);
  assert.equal(results[0].semantic?.passage,paper.abstract);
  assert.equal(results[0].paper.relation,"unclear");
  assert.equal(applySemantic([h],[{...strong,sentence:42}])[0].semantic?.passage,undefined);
  assert.throws(()=>applySemantic([h],[]));
});
test("语义模型缺失时退回普通检索，原句和摘录不外发",async t=>{
  process.env.PAPER_DATA_DIR=":memory:";
  process.env.PAPER_SEMANTIC_DIR="missing-e5-environment";
  const urls:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:URL)=>{
    urls.push(decodeURIComponent(String(url)));
    const make=(title:string)=>({title,id:"https://example.org/"+title,type:"article"});
    return Response.json(url.searchParams.has("search")?{results:[make("ceramsite"),make("unrelated")]}:{message:{items:[]}});
  });
  const call=(semantic:boolean,exact=false)=>POST(new Request("http://localhost/api/search",{method:"POST",
    headers:{"content-type":"application/json"},body:JSON.stringify({term:"ceramsite",semantic,exact,claim,quote:"绝密摘录"})}));
  const result=await (await call(true)).json();
  assert.equal(result.semantic,false);
  assert.equal(result.papers.length,1);
  assert.match(result.warnings[0],/语义模型/);
  assert.equal((await (await call(true,true)).json()).warnings.length,0);
  assert.equal((await (await call(false)).json()).warnings.length,0);
  assert.ok(urls.length>0 && urls.every(s=>!s.includes("42.6")&&!s.includes("绝密")&&!s.includes("陶粒")));
});
