import test from "node:test";
import assert from "node:assert/strict";
import { keywordPlan, scoreCandidate, contextTerms, orderHits, type KeywordHit } from "../lib/keywords.ts";
import { POST } from "../app/api/search/route.ts";
import type { Paper } from "../lib/types.ts";

function paper(title:string,abstract="",type="article"):Paper {
  return {title,abstract,type,authors:[],verified:true,year:2024,venue:"",volume:"",issue:"",pages:"",
    doi:"",key:title,url:"https://example.org/paper",level:"仅题录",hasPdf:false,relation:"unclear",quote:"",quotePage:null,reason:""};
}
const score=(title:string,term="干陶粒组",field="",abstract="",type="article")=>
  scoreCandidate(paper(title,abstract,type),keywordPlan(term,field),"OpenAlex",0);

test("不因“干”“陶”“组”零散重合召回医学插图、考古或陶瓷制品",()=>{
  for (const text of ["图 2研究组（n = 115）干预前后的 VWF 活动。","图 1研究组（n = 115）干预前后的 VWF 抗原。",
    "哈达陶勒盖组时代讨论","6天龄与10天龄大鼠的睾丸组织的基因差异表达","陶瓷粉料喷雾干燥制粒","Figure 2. Ceramsite prewetting"])
    assert.equal(score(text),null);
  assert.equal(score("Ceramsite",undefined,"","","component"),null);
  assert.equal(score("Lightweight concrete shrinkage"),null);
  assert.ok(score("干陶粒混凝土的对照试验")?.dryMention);
  assert.ok(score("Dry ceramsite in concrete")?.dryMention);
  assert.equal(score("Prewetting of ceramsite")?.dryMention,false);
});

test("查询同时保留干态与预湿对照。精确短语关闭扩展，保留科研术语中的组",()=>{
  assert.deepEqual(keywordPlan("干陶粒组").queries,["干陶粒","dry ceramsite","ceramsite prewetting"]);
  assert.ok(keywordPlan("干陶粒组","混凝土").queries.includes("ceramsite concrete prewetting"));
  assert.ok(!keywordPlan("干陶粒组","水处理").queries.some(q=>q.includes("prewetting")));
  const literal=keywordPlan("干陶粒组","",true);
  assert.deepEqual(literal.queries,["干陶粒组"]);
  assert.equal(scoreCandidate(paper("仅陶粒混凝土"),literal,"Crossref",1),null);
  assert.ok(scoreCandidate(paper("干陶粒组收缩变化"),literal,"Crossref",1));
  assert.equal(keywordPlan("人类基因组").queries[0],"人类基因组");
});

test("短语保留英文词形，词表外的原句术语只在本地与题名比对",()=>{
  assert.equal(scoreCandidate(paper("Wet aggregates"),keywordPlan("wet aggregate","",true),"OpenAlex",0),null);
  assert.deepEqual(keywordPlan("陶粒与混凝土").topics.map(t=>t[0]),["陶粒","混凝土"]);
  const plan=keywordPlan("urban transport");
  const context=contextTerms("Pedestrian accessibility in urban transport",plan);
  const first=score("Urban transport planning","urban transport")!;
  const second=score("Pedestrian accessibility in urban transport","urban transport")!;
  assert.equal(orderHits([first,second],context)[0].paper.title,second.paper.title);
  assert.deepEqual(plan.queries,["urban transport"]);
});

test("同名词按用户限定的领域过滤，必须同时命中关键词和领域",()=>{
  assert.equal(score("Ceramsite for wastewater treatment","陶粒","混凝土"),null);
  assert.ok(score("Ceramsite for wastewater treatment","陶粒","水处理"));
  assert.equal(score("混凝土的试验研究","陶粒","混凝土"),null);
  assert.ok(score("陶粒预湿的研究","陶粒","混凝土","用于混凝土试件"));
  assert.ok(score("Working memory in cognitive psychology","工作记忆","心理学"));
  assert.equal(score("Working memory architectures in deep learning","工作记忆","心理学"),null);
  assert.ok(score("城市韧性与社区治理","韧性","社区治理"));
  assert.equal(score("混凝土韧性与裂纹","韧性","社区治理"),null);
  assert.equal(score("computer networking","net"),null);
});

test("本地按原句重点重排，题名与摘要分开说明，相关性不能生成支持结论",()=>{
  const a=score("Influence of ceramsite prewetting on autogenous shrinkage of concrete")!;
  const b=score("Ceramsite concrete and compressive strength")!;
  const c=score("Moisture studies","干陶粒组","","Ceramsite prewetting")!;
  const plan=keywordPlan("干陶粒组");
  const context=contextTerms("预湿可降低自收缩，另有 42.6% 的结果。",plan);
  assert.deepEqual(context,["预湿","自收缩"]);
  assert.equal(orderHits([b,c,a],context)[0],a);
  assert.equal(orderHits([a,b],contextTerms("抗压强度",plan))[0],b);
  assert.deepEqual(c.abstractHits,["陶粒"]);
  assert.equal(c.paper.abstract,"");
  assert.equal(a.paper.relation,"unclear");
  assert.equal(a.paper.level,"仅题录");
  const partial=score("ceramsite concrete","陶粒 自收缩")!;
  assert.equal(partial.complete,false);
  assert.equal(orderHits([partial,a])[0],a);
});

test("关键词接口只发送可见查询，合并两库重复题录，支持 OpenAlex 字符串题名",async t=>{
  process.env.PAPER_DATA_DIR=":memory:";
  delete process.env.DEEPSEEK_API_KEY;
  const sent:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:URL)=>{
    const params=url.searchParams;
    sent.push(params.get("search")||params.get("query.bibliographic")||"");
    const title="Ceramsite prewetting and concrete shrinkage";
    if(params.has("search"))return Response.json({results:[
      {title,id:"https://example.org/a",doi:"https://doi.org/10.1111/abc",type:"article"},
      {title:"Dry ceramsite and concrete mix",id:"https://example.org/b",type:"article"},
      {title:"图 2 干陶粒组",id:"https://example.org/c",type:"component"}
    ]});
    return Response.json({message:{items:[{title:[title],DOI:"10.1111/ABC",type:"journal-article"}]}});
  });
  const req=(field:string)=>new Request("http://localhost/api/search",{method:"POST",
    headers:{"content-type":"application/json"},body:JSON.stringify({term:"干陶粒组",field,claim:"机密 42.6%"})});
  assert.equal((await POST(req("A".repeat(49)))).status,400);
  const result=await(await POST(req("混凝土"))).json() as {papers:Paper[];matches:Omit<KeywordHit,"paper">[]};
  assert.equal(result.papers.length,2);
  assert.equal(result.matches.length,2);
  assert.ok(result.papers.some(p=>p.title.startsWith("Dry ceramsite")));
  assert.ok(result.papers.every(p=>!p.abstract && p.relation==="unclear"));
  assert.ok(sent.length<=4);
  assert.deepEqual(new Set(sent),new Set(keywordPlan("干陶粒组","混凝土").queries));
});
