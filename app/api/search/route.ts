import { endpoint, required, Notice, object } from "../../../lib/server/api.ts";
import { lookup, pool } from "../../../lib/server/catalog.ts";
import { keywordPlan, orderHits, scoreCandidate, type KeywordHit } from "../../../lib/keywords.ts";
import { norm } from "../../../lib/text.ts";

import { filtersFromForm, matchesPublication } from "../../../lib/publications.ts";

// 原句只在浏览器参与排序，服务端同时限制文献库查询与返回的年份和类型。
export const POST = endpoint(async data => {
  const term = required(data.term,120,"请输入 2 至 120 字的检索词。");
  if (norm(term).length < 2) throw new Notice("检索词太短");
  const field = data.field === undefined || data.field === "" ? "" :
    required(data.field,48,"研究领域最多 48 字。");
  if (field && norm(field).length<2) throw new Notice("请输入至少两个字的研究领域。");
  const warnings:string[] = [];
  const input=data.filters===undefined?{}:data.filters;
  if(!object(input))throw new Notice("筛选条件格式不正确。");
  const {from="",to="",kind=""}=input;
  if(typeof from!=="string" || typeof to!=="string" || typeof kind!=="string")throw new Notice("筛选条件格式不正确。");
  const filters=filtersFromForm({from,to,kind});
  if(!filters)throw new Notice("请检查年份范围与文献类型。");
  const search = lookup(m=>warnings.push(m),filters);
  const plan = keywordPlan(term,field,data.exact===true);
  const groups = await Promise.all((["OpenAlex","Crossref"] as const).map(async source=>{
    // Crossref 匿名请求按单路处理。OpenAlex 同时保留原词与扩展检索。
    const queries = source==="Crossref" ? plan.queries.slice(-1) : plan.queries;
    const batches = await pool(queries,2,async query=>{
      const records = await search(source,query,20);
      return (records??[]).filter(({paper})=>matchesPublication(paper,filters))
        .map(({paper},i)=>scoreCandidate(paper,plan,source,i))
        .filter((hit):hit is KeywordHit=>!!hit);
    });
    return batches.flat();
  }));
  const seen=new Set<string>();
  const hits:KeywordHit[]=[];
  for (const hit of orderHits(groups.flat())) {
    const key=norm(hit.paper.title);
    if(seen.has(hit.paper.key)||seen.has(key))continue;
    seen.add(key);
    seen.add(hit.paper.key);
    hits.push(hit);
    // 最多 4 批各 20 条，保留全部去重结果供浏览器结合原句重排。
  }
  // 保留旧版 papers 接口。匹配信息按同一顺序单独返回，不写入稿件。
  const papers=hits.map(h=>h.paper);
  const matches=hits.map(({paper:_,...details})=>details);
  return {papers,matches,warnings};
},4096,false);
