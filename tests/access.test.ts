import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { GET as status } from "../app/api/status/route.ts";
import { GET as health } from "../app/api/health/route.ts";
import { POST as session, DELETE as leave } from "../app/api/session/route.ts";
import { endpoint } from "../lib/server/api.ts";
import { ask } from "../lib/server/remote.ts";
import { POST as evidence } from "../app/api/evidence/route.ts";
import { POST as compile } from "../app/api/compile/route.ts";
import { POST as cites } from "../app/api/cites/route.ts";
import { POST as search } from "../app/api/search/route.ts";
import { POST as read } from "../app/api/read/route.ts";

const code=randomBytes(24).toString("hex");
const another=randomBytes(24).toString("hex");
const host="https://paper.example";
const request=(body:unknown={},headers:Record<string,string>={},signal?:AbortSignal)=>new Request(host+"/api/check",{
  method:"POST",headers:{origin:host,"content-type":"application/json",...headers},body:JSON.stringify(body),signal
});
const restricted=endpoint(async()=>({ok:true}));
let dir:string;
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),"paper-auth-"));
  Object.assign(process.env,{NODE_ENV:"test",DEEPSEEK_BASE_URL:"",OPENALEX_BASE_URL:"",CROSSREF_BASE_URL:""});
  Object.assign(process.env,{PAPER_DATA_DIR:dir,SITE_ORIGIN:host,DEEPSEEK_API_KEY:"key",PAPER_ACCESS_CODES:code+","+another,
    DAILY_LIMIT:"40",MINUTE_LIMIT:"20",TRUST_PROXY:"0",SITE_DAILY_LIMIT:"100",PROVIDER_DAILY_LIMIT:"4",PUBLIC_AI:"0"});
});
test("服务地址误配会阻止对外传输，测试环境只接受回环地址",async t=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("不得联网"));
  Object.assign(process.env,{PAPER_ACCESS_CODES:"",DEEPSEEK_API_KEY:"mock"});
  assert.equal(health().status,503);
  assert.equal((await search(request({term:"论文"}))).status,503);
  const local="http://127.0.0.1:4100";
  Object.assign(process.env,{DEEPSEEK_BASE_URL:local,OPENALEX_BASE_URL:local+"/oa",CROSSREF_BASE_URL:local+"/cr"});
  assert.deepEqual(await status(request()).json(),{mode:"mock"});
  process.env.DEEPSEEK_API_KEY="example";
  for (const bad of ["http://api.example","https://a:b@example.org","invalid","https://example.org?key=value"]) {
    process.env.DEEPSEEK_BASE_URL=bad;
    assert.equal(health().status,503);
  }
});
test("凭证被上游拒绝后停止，不重试也不透出上游响应",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>Response.json({error:"private"},{status:401}));
  const cookie=await enter();
  const res=await compile(request({sentences:[{id:"s1",text:"某条论断。"}]},{cookie}));
  assert.equal(res.status,503);
  assert(!(await res.text()).includes("private"));
  assert.equal(mock.mock.callCount(),1);
});
test("断开证据流时取消正在等待的外部请求",async t=>{
  let signal:AbortSignal|undefined;
  t.mock.method(globalThis,"fetch",async (_url:unknown,init:RequestInit)=>{
    signal=init.signal!;
    return new Promise<Response>((_,reject)=>signal!.addEventListener("abort",()=>reject(new Error("cancelled")),{once:true}));
  });
  const cookie=await enter();
  const res=await evidence(request({claim:"检索这条论断。"},{cookie}));
  const reader=res.body!.getReader();
  assert(!(await reader.read()).done);
  assert.equal(signal?.aborted,false);
  await reader.cancel();
  assert.equal(signal?.aborted,true);
});
afterEach(()=>{
  // Windows 不能移除仍被 SQLite 占用的测试目录。只关闭当前用例的连接。
  const runtime=globalThis as typeof globalThis & {paperLedger?:{dir:string;db:{close():void}}};
  if(runtime.paperLedger?.dir===dir){
    runtime.paperLedger.db.close();
    delete runtime.paperLedger;
  }
  rmSync(dir,{recursive:true,force:true});
});
async function enter(value=code) {
  const result=await session(request({code:value}));
  assert.equal(result.status,204);
  const c=result.headers.get("set-cookie")!;
  for (const flag of ["HttpOnly","Secure","SameSite=Strict","Path=/api"]) assert(c.includes(flag));
  return c.split(";")[0];
}
test("所有联网入口都检查访问权，注销和更换访问码立即生效",async t=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("不得联网"));
  assert.deepEqual(await status(request()).json(),{mode:"online",access:"locked"});
  for (const route of [compile,search,cites,read,evidence]) assert.equal((await route(request())).status,401);
  assert.equal((await session(request({code:"bad"}))).status,401);
  const cookie=await enter();
  const r=request({text:"不允许出现在记录中的测试文字"},{cookie});
  assert.deepEqual(await status(r).json(),{mode:"online",access:"granted"});
  assert.equal((await restricted(r)).status,200);
  assert.equal(leave(request({},{cookie})).status,204);
  assert.equal((await restricted(request({},{cookie}))).status,401);
  const old=await enter();
  process.env.PAPER_ACCESS_CODES=another;
  assert.equal((await restricted(request({},{cookie:old}))).status,401);
  for (const file of readdirSync(dir)) {
    const raw=readFileSync(join(dir,file));
    for(const secret of [code,old.split("=")[1],"不允许出现在记录中的测试文字"]) assert(!raw.includes(secret));
  }
});
test("跨站来源、错误媒体类型和登录重试过多都被拒绝",async()=>{
  assert.equal((await session(request({code},{origin:"https://other.example"}))).status,403);
  assert.equal((await restricted(request({},{"sec-fetch-site":"same-site"}))).status,403);
  assert.equal((await session(request({code},{"content-type":"text/plain"}))).status,415);
  for(let i=0;i<8;i++) assert.equal((await session(request({code:"无效"}))).status,401);
  assert.equal((await session(request({code}))).status,429);
});
test("同一访问码跨会话共用配额，站点总量另计，拒绝后有重试时间",async()=>{
  Object.assign(process.env,{DAILY_LIMIT:"1",SITE_DAILY_LIMIT:"2"});
  const call=async (value:string)=>restricted(request({},{cookie:await enter(value)}));
  assert.equal((await call(code)).status,200);
  const denied=await call(code);
  assert.equal(denied.status,429);
  assert(Number(denied.headers.get("retry-after"))>0);
  assert.equal((await call(another)).status,200);
  assert.equal(health().status,200);
  process.env.PAPER_ACCESS_CODES="";
  assert.equal((await restricted(request())).status,429);
});
test("默认忽略转发头，重启后仍保留配额",async()=>{
  Object.assign(process.env,{PAPER_ACCESS_CODES:"",DAILY_LIMIT:"1",PUBLIC_AI:"1"});
  assert.equal((await restricted(request({},{"x-real-ip":"192.0.2.1"}))).status,200);
  assert.equal((await restricted(request({},{"x-real-ip":"192.0.2.2"}))).status,429);
  const result=spawnSync(process.execPath,["--input-type=module","-e",`
    import {endpoint} from "./lib/server/api.ts";
    const res=await endpoint(async()=>({}))(new Request("https://paper.example/api/test",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}));
    console.log(res.status);`],{encoding:"utf8"});
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout.trim(),"429");
});
test("模型重试也消耗供应商总额度，取消后不再调用",async t=>{
  process.env.PROVIDER_DAILY_LIMIT="1";
  const mock=t.mock.method(globalThis,"fetch",async()=>Response.json({choices:[]}));
  await assert.rejects(ask("test","",{},()=>false),/联网额度/);
  assert.equal(mock.mock.callCount(),1);
  const stop=new AbortController();
  const cookie=await enter();
  const result=await endpoint(async()=>{
    stop.abort();
    return ask("test","",{},()=>true);
  })(request({},{cookie},stop.signal));
  assert.equal(result.status,504);
  assert.equal(mock.mock.callCount(),1);
});
test("生产构建只有明确开放或配置授权才能使用模型，空配置不会放开权限",async()=>{
  Object.assign(process.env,{NODE_ENV:"production",PAPER_ACCESS_CODES:""});
  assert.deepEqual(await status(request()).json(),{mode:"local"});
  assert.equal((await restricted(request())).status,503);
  process.env.PAPER_ACCESS_CODES="too-short";
  assert.equal(health().status,503);
  assert.equal((await restricted(request())).status,503);
});
