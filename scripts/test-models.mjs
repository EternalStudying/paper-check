// 用真实本地模型检查两条处理链，题录固定，不读取用户稿件、密钥或远端文献库。
import assert from "node:assert/strict";
import test from "node:test";
import { POST as search } from "../app/api/search/route.ts";
import { POST as translate } from "../app/api/translate/route.ts";

const claim="预湿陶粒使混凝土的自收缩降低了42.6%。";
const abstract="Prewetting of ceramsite reduced autogenous shrinkage by 42.6% in lightweight concrete.";
const title="The effect of prewetting on autogenous shrinkage in ceramsite concrete";
const request=(path,data)=>new Request("http://localhost/api/"+path,{
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
});

test("本地翻译保留实验数值，E5 为相关题录定位原句",async t=>{
  Object.assign(process.env,{PAPER_DATA_DIR:":memory:",SITE_ORIGIN:"",PAPER_ACCESS_CODES:"",
    DEEPSEEK_API_KEY:"",OPENALEX_API_KEY:"",OPENALEX_BASE_URL:"",CROSSREF_BASE_URL:""});
  const urls=[];
  t.mock.method(globalThis,"fetch",async url=>{
    urls.push(decodeURIComponent(String(url)));
    if(url.hostname==="api.openalex.org")return Response.json({results:[]});
    if(url.hostname==="api.crossref.org")return Response.json({message:{items:[
      {title:["The use of ceramsite for water treatment"],abstract:"Wastewater treatment with ceramsite filters removes nitrogen.",type:"journal-article",DOI:"10.1234/test1"},
      {title:[title],abstract,type:"journal-article",DOI:"10.1234/test2"},
    ]}});
    throw new Error("意外请求");
  });
  const translation=await translate(request("translate",{abstract}));
  const result=await translation.json();
  assert.equal(translation.status,200,result.error);
  assert.match(result.translation,/[一-鿿]/);
  assert.match(result.translation,/42\.6\s*%/);
  assert.equal(urls.length,0);

  const response=await search(request("search",{term:"ceramsite",semantic:true,claim}));
  const data=await response.json();
  assert.equal(response.status,200,data.error);
  assert.equal(data.semantic,true,data.warnings.join(" "));
  assert.equal(data.papers[0].title,title);
  assert.equal(data.matches[0].semantic.passage,abstract);
  assert.ok(urls.length>0 && urls.every(url=>!url.includes("42.6")&&!url.includes("陶粒")));
});
