import test from "node:test";
import assert from "node:assert/strict";
import {filtersFromForm, emptyFilter, matchesPublication, providerFilters, publicationKind} from "../lib/publications.ts";
import { POST } from "../app/api/search/route.ts";
import { POST as translate } from "../app/api/translate/route.ts";

const item={year:2020,type:"journal-article",title:"Ceramsite in concrete"};
const request=(data:unknown)=>new Request("http://localhost/api/search",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)
});
test("起止年份含边界，允许单侧留空，无年份只出现在不限年份时",()=>{
  assert.equal(matchesPublication(item,{from:2020,to:2020}),true);
  assert.equal(matchesPublication(item,{to:2019}),false);
  assert.equal(matchesPublication(item,{from:2021}),false);
  assert.equal(matchesPublication({...item,year:null},{}),true);
  assert.equal(matchesPublication({...item,year:null},{to:2026}),false);
  for(const input of [{from:"2024",to:"2020"},{from:"2e03"},{to:"202"},{kind:"constructor"},{kind:"review,type:grant"}])
    assert.equal(filtersFromForm({...emptyFilter,...input}),null);
  assert.deepEqual(filtersFromForm({...emptyFilter,from:"2021",kind:"journal"}),{from:2021,kind:"journal"});
});

test("不同文献库的同类记录合并，会议摘要不视为会议全文，题名明确的综述单列",()=>{
  for(const type of ["proceedings-article","conference-paper"])assert.equal(publicationKind({...item,type}),"conference");
  assert.equal(publicationKind({...item,type:"conference-abstract"}),undefined);
  assert.equal(publicationKind({...item,type:"dissertation"}),"thesis");
  assert.equal(publicationKind({...item,title:"Ceramsite: A systematic review"}),"review");
  assert.equal(publicationKind({...item,title:"Peer review of concrete research"}),"journal");
  assert.equal(publicationKind({...item,title:"陶粒混凝土综述"}),"review");
  assert.equal(providerFilters(false,{}),"");
  assert.equal(providerFilters(false,{kind:"conference"}),"type:proceedings-article");
});

test("会议论文在结果内筛选和重新查库一致，排除期刊和单独的会议摘要",async t=>{
  process.env.PAPER_DATA_DIR=":memory:";
  const oa=[
    ["a","article","conference"],["b","conference-paper","conference"],
    ["c","article","journal"],["d","conference-abstract","conference"]
  ].map(([id,type,source])=>({id:"https://example.org/"+id,type,publication_year:2023,
    title:"Ceramsite study "+id,primary_location:{source:{type:source}}}));
  const sent:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:URL)=>{
    const filter=url.searchParams.get("filter")||"";
    sent.push(filter);
    if(!url.searchParams.has("search"))return Response.json({message:{items:[]}});
    const types=filter.match(/(?:^|,)type:([^,]+)/)?.[1].split("|");
    const results=oa.filter(r=>!types||types.includes(r.type));
    return Response.json({results});
  });
  const call=async(filters:unknown)=>(await POST(request({term:"ceramsite",filters}))).json();
  const all=await call({});
  const local=all.papers.filter((p:typeof item)=>matchesPublication(p,{kind:"conference"}));
  assert.equal(local.length,2);
  const remote=await call({kind:"conference",from:"2022"});
  assert.deepEqual(remote.papers,local);
  assert.ok(sent.includes("from-pub-date:2022-01-01,type:proceedings-article"));
  assert.ok(sent.some(s=>s.includes("from_publication_date:2022-01-01")&&s.includes("type:")));
});

test("按年、按类型对两库发送限定条件，返回的越界记录仍在服务端拦截",async t=>{
  process.env.PAPER_DATA_DIR=":memory:";
  const sent:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:URL)=>{
    sent.push(url.searchParams.get("filter")||"");
    if(url.searchParams.has("search"))return Response.json({results:[
      {title:"Ceramsite in lightweight concrete",publication_year:2021,type:"article",id:"https://example.org/a"},
      {title:"Ceramsite conference",publication_year:2021,type:"article",id:"https://example.org/b",primary_location:{source:{type:"conference"}}},
      {title:"Ceramsite early study",publication_year:2019,type:"article",id:"https://example.org/c"}
    ]});
    return Response.json({message:{items:[
      {title:["Ceramsite material preparation"],issued:{"date-parts":[[2023]]},type:"journal-article",DOI:"10.1016/example"},
      {title:["Ceramsite thesis"],type:"dissertation",DOI:"10.1111/example"}
    ]}});
  });
  const call=(filters:unknown)=>POST(request({term:"ceramsite",filters}));
  assert.equal((await call({from:"2021",to:"2020"})).status,400);
  assert.equal((await call({kind:"invalid"})).status,400);
  assert.equal((await call({from:2021})).status,400);
  assert.equal(sent.length,0);
  const result=await (await call({from:"2021",to:"2023",kind:"journal"})).json();
  assert.equal(result.papers.length,2);
  assert.deepEqual(new Set(sent),new Set(["from_publication_date:2021-01-01,to_publication_date:2023-12-31,type:article",
    "from-pub-date:2021-01-01,until-pub-date:2023-12-31,type:journal-article"]));
});

test("翻译仅接收长度受限的英文摘要，未安装模型时不向外部发送数据",async t=>{
  process.env.PAPER_DATA_DIR=":memory:";
  process.env.PAPER_TRANSLATOR_DIR="missing-translation-environment";
  const outbound=t.mock.method(globalThis,"fetch",async()=>{throw new Error()});
  for(const abstract of ["","中文摘要","X".repeat(2401)])assert.equal((await translate(request({abstract}))).status,400);
  assert.equal((await translate(request({abstract:"A public abstract."}))).status,503);
  assert.equal(outbound.mock.callCount(),0);
});
