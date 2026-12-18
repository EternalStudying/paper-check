import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { ask } from "../lib/server/remote.ts";
import { serviceMode } from "../lib/server/access.ts";
import { lookup, query } from "../lib/server/catalog.ts";

const schema=readFileSync(new URL("../scripts/init-budget.sql",import.meta.url),"utf8");
const run=()=>ask("test","",{"text":"仅供测试的稿件"},()=>true);
const search=()=>query("DeepSeek","仅供测试的稿件");

function fixture(t:TestContext, used=0) {
  Object.assign(process.env,{
    RENDER:"true", PAPER_PAID_AI:"1", PUBLIC_AI:"1", PAPER_ACCESS_CODES:"",
    DEEPSEEK_API_KEY:"fake-key", DEEPSEEK_MODEL:"deepseek-flash", DEEPSEEK_BASE_URL:"",
    PAPER_BUDGET_URL:"https://test.turso.io", PAPER_BUDGET_TOKEN:"fake-db-token",
    PAPER_DATA_DIR:":memory:", PROVIDER_DAILY_LIMIT:"500", OPENALEX_BASE_URL:"", OPENALEX_API_KEY:""
  });
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(schema);
  if (used) db.prepare("INSERT INTO paper_budget VALUES ('earlier',?,0)").run(used);
  const state={paid:0, database:0, offline:false, bill:true, invalid:false, networkError:false};
  t.mock.method(globalThis,"fetch",async (url:string|URL, init:RequestInit)=>{
    const body=String(init.body);
    if (String(url)==="https://test.turso.io/v2/pipeline"){
      state.database++;
      assert.equal(new Headers(init.headers).get("authorization"),"Bearer fake-db-token");
      assert(!body.includes("稿件") && !body.includes("fake-key"));
      if (state.offline) return new Response(null,{status:503});
      const {sql,args}=JSON.parse(body).requests[0].stmt;
      const values=args.map((a:{type:string;value:string})=>a.type==="integer"?Number(a.value):a.value);
      const n=db.prepare(sql).run(...values).changes;
      return Response.json({results:[{type:"ok",response:{type:"execute",result:{affected_row_count:n}}}]});
    }
    if (String(url).startsWith("https://api.openalex.org/")) return Response.json({results:[]});
    state.paid++;
    if (state.networkError) throw new Error("lost response");
    if (String(url).endsWith("/v1/tools/search")) return Response.json({results:[]});
    assert.equal(JSON.parse(body).max_tokens,8192);
    return Response.json({
      choices:[{message:{content:state.invalid && state.paid===1?"invalid":"{}"}}],
      usage:state.bill?{prompt_tokens:100,completion_tokens:10,total_tokens:110}:undefined
    });
  });
  const total=()=>Number(db.prepare("SELECT SUM(micros) AS spent FROM paper_budget").get()?.spent);
  return {db,state,total};
}

test("Render 默认关闭，密钥、访问码或公开开关均不能单独开启付费功能",async t=>{
  const {state}=fixture(t);
  delete process.env.PAPER_PAID_AI;
  process.env.PAPER_ACCESS_CODES="example-authorization-code";
  assert.equal(serviceMode(),"local");
  await assert.rejects(run(),/预算/);
  assert.deepEqual(await query("OpenAlex","混凝土"),[]);
  process.env.PAPER_PAID_AI="1";
  delete process.env.PAPER_BUDGET_TOKEN;
  assert.equal(serviceMode(),"local");
  await assert.rejects(search(),/预算/);
  assert.equal(state.paid+state.database,0);
});

test("模型按高峰价结算，每次重试和独立搜索都计入同一账本",async t=>{
  const {db,state,total}=fixture(t);
  state.invalid=true;
  await run();
  assert.equal(total(),560);
  await search();
  assert.equal(total(),5560);
  assert.equal(state.paid,3);
  db.exec(schema);
  assert.equal(total(),5560);
});

test("全站剩余 0.005 元时并发搜索只允许一次，跨天、换密钥不恢复",async t=>{
  const {state,total}=fixture(t,4_995_000);
  const results=await Promise.allSettled([search(),search(),search()]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(total(),5_000_000);
  t.mock.method(Date,"now",()=>Date.UTC(2099,0,1));
  process.env.DEEPSEEK_API_KEY="another-test-key";
  await assert.rejects(run(),/5 元/);
  await assert.rejects(lookup(()=>{})("DeepSeek","试验"),/5 元/);
  assert.equal(state.paid,1);
});

test("账本中断、未初始化、未知模型或自定义计价地址都不允许发出付费请求",async t=>{
  const {db,state}=fixture(t);
  state.offline=true;
  await assert.rejects(run(),/预算/);
  state.offline=false;
  db.exec("DROP TABLE paper_budget");
  await assert.rejects(search(),/预算/);
  db.exec(schema);
  process.env.DEEPSEEK_MODEL="other";
  await assert.rejects(run(),/预算/);
  process.env.DEEPSEEK_BASE_URL="https://example.org";
  await assert.rejects(search(),/预算/);
  assert.equal(state.paid,0);
});

test("缺少用量时不退还预留，余额不足时阻止下一次模型请求",async t=>{
  const {total,state}=fixture(t,4_910_000);
  state.bill=false;
  await run();
  assert(total()>4_975_000 && total()<=5_000_000);
  await assert.rejects(run(),/5 元/);
  assert.equal(state.paid,1);
});

test("供应商响应丢失时不退还预留，自动重试也必须重新申请额度",async t=>{
  const {state,total}=fixture(t,4_910_000);
  state.networkError=true;
  await assert.rejects(run(),/5 元/);
  assert.equal(state.paid,1);
  assert(total()>4_975_000 && total()<=5_000_000);
});
