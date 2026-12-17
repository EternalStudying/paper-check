import test from "node:test";
import assert from "node:assert/strict";
import {keywordPlan, contextTerms, suggestField, scoreCandidate, orderHits} from "../lib/keywords.ts";
import {reviewEvidenceText} from "../lib/evidence-review.ts";
import type {Paper} from "../lib/types.ts";

const claim="改用干陶粒组作对照，预湿后的自收缩降低了42.6%，抗压强度提高了23.2%。";
function record(title:string,abstract="") {
  return {title,abstract,url:"https://example.org",type:"article"} as Paper;
}

test("研究问题与关键词得到相同的主题，精确短语仍保留原文",()=>{
  const question="预湿陶粒对混凝土自收缩的影响";
  const natural=keywordPlan(question);
  assert.deepEqual(natural.queries,keywordPlan("预湿 陶粒 混凝土 自收缩").queries);
  assert.equal(natural.queries.at(-1),"prewetting ceramsite concrete autogenous shrinkage");
  assert.equal(keywordPlan(question,"",true).queries[0],question);
  assert.equal(scoreCandidate(record("Effect of ceramsite prewetting on autogenous shrinkage of lightweight aggregate concrete"),natural,"OpenAlex",0)?.complete,true);
  assert.deepEqual(keywordPlan(claim).topics.map(t=>t[0]),["陶粒","预湿","自收缩","抗压强度"]);
  assert.ok(!keywordPlan(claim).queries.join(" ").includes("42.6"));
  assert.deepEqual(contextTerms(claim,keywordPlan("干陶粒组")),["预湿","自收缩","抗压强度"]);
});
test("材料、教育和心理学常用术语扩展，不将未知中文拼进英文短语",()=>{
  for(const [q,english] of [
    ["高性能混凝土","high performance concrete"],["混凝土收缩","concrete shrinkage"],
    ["绝干陶粒","dry ceramsite"],["短视频对大学生学习成绩的影响","short video college students academic performance"],
    ["工作记忆对学习成绩的影响","working memory academic performance"],
    ["算法管理对外卖骑手的影响","algorithmic management food delivery riders"]
  ]) assert.ok(keywordPlan(q).queries.includes(english),q);
  const other=keywordPlan("陶粒 未知词");
  assert.ok(other.queries[0].includes("未知词"));
  assert.ok(!/[一-鿿]/.test(other.queries[1]));
  assert.equal(keywordPlan("ceramsite prewetting").queries[0],"ceramsite prewetting");
});
test("明确输入优先，推荐只改变排序，不会强制限制或发送领域",()=>{
  assert.equal(suggestField("陶粒",""),"");
  assert.equal(suggestField("干陶粒组",claim),"混凝土");
  assert.equal(suggestField("陶粒 污水处理",claim),"水处理");
  assert.equal(suggestField("工作记忆",""),"心理学");
  assert.equal(suggestField("注意力机制",""),"计算机");
  const plan=keywordPlan("陶粒");
  const hits=["Ceramsite water treatment","Ceramsite in concrete"].map((title,i)=>scoreCandidate(record(title),plan,"OpenAlex",i)!);
  const result=orderHits(hits,[],"混凝土");
  assert.equal(result.length,2);
  assert.equal(result[0].paper.title,"Ceramsite in concrete");
  assert.deepEqual(plan.queries,["陶粒","ceramsite"]);
});
test("范围限定在摘要节选，逐项区分干态、预湿、数值和单位，不生成支持判定",()=>{
  const hit=scoreCandidate(record("Ceramsite", "Pre-wetted ceramsite. Strength rose by 42.60 %. Other figures include 123.2% and 23.2 MPa."+"x".repeat(2500)),keywordPlan("陶粒"),"Crossref",1)!;
  assert.equal(hit.preview.length,2400);
  assert.equal(hit.paper.abstract,"");
  const rows=reviewEvidenceText(claim,hit.preview);
  assert.deepEqual(rows.map(row=>row.found),[false,true,true,false]);
  assert.match(rows[2].note,/指标和方向/);
  assert.match(rows[2].label,/自收缩/);
  assert.match(rows[3].label,/抗压强度/);
  assert.deepEqual(reviewEvidenceText(claim,"Dry ceramsite. Prewetting. 42.6% and 23.2%.").map(r=>r.found),[true,true,true,true]);
  assert.ok(!reviewEvidenceText(claim,"下降了-42.6%，23.25%").some(row=>row.found));
  assert.equal(rows.filter(p=>p.kind==="measurement").length,2);
  assert.equal(reviewEvidenceText("长度 25 mm","25 mm²")[0].found,false);
  assert.deepEqual(reviewEvidenceText("2025 年的论文[14]。","2025"),[]);
});
