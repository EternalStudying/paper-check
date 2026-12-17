import {execFileSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import assert from "node:assert/strict";

// 仅发布到回环地址。测试临时容器和匿名卷，不连接实际文献服务或模型。
const name = "paper-check-test-"+randomBytes(6).toString("hex");
const image = process.argv[2] || "paper-check:local";
const code = randomBytes(24).toString("base64url");
const docker = (...args)=>execFileSync("docker",args,{
  encoding:"utf8",timeout:60000,
  env:{...process.env,PAPER_ACCESS_CODES:code}
}).trim();
const container = docker("run","--detach","--name",name,"--cap-drop=ALL","--security-opt=no-new-privileges",
  "--volume","/app/data","--publish","127.0.0.1::3000","--env","PAPER_ACCESS_CODES",
  "--env","DEEPSEEK_API_KEY=container-test","--env","DEEPSEEK_BASE_URL=http://127.0.0.1:1",
  "--env","OPENALEX_BASE_URL=http://127.0.0.1:1","--env","CROSSREF_BASE_URL=http://127.0.0.1:1",
  "--env","DAILY_LIMIT=1","--health-interval=2s",image);
try {
  assert.match(container,/^[0-9a-f]{64}$/);
  const base=()=>"http://"+docker("port",container,"3000/tcp");
  let url=base();
  async function ready() {
    for(let i=0;i<30;i++){
      if(docker("inspect","--format","{{.State.Health.Status}}",container)==="healthy") {
        const res=await fetch(url+"/api/health");
        assert.equal(res.status,200);
        assert.deepEqual(await res.json(),{ok:true});
        return;
      }
      await pause(500);
    }
    throw new Error("健康检查没有就绪");
  }
  await ready();
  assert.notEqual(docker("exec",container,"id","-u"),"0");
  docker("exec",container,"node","-e","if(require('node:fs').readdirSync('/app').some(f=>f.startsWith('.env')))process.exit(1)");
  for (const path of ["/","/privacy","/guide","/pdfs","/art/folio.webp","/art/mountains.webp","/fonts/titles.woff","/icon.svg","/ui-licenses.txt","/robots.txt"]) {
    const r=await fetch(url+path);
    assert.equal(r.status,200,path);
    assert.ok((await r.arrayBuffer()).byteLength>20);
    assert.equal(r.headers.get("x-powered-by"),null);
  }
  assert.equal((await fetch(url+"/.env.local")).status,404);
  assert.equal((await fetch(url+"/not-a-page")).status,404);
  console.log("✓ 非 root、健康检查、静态文件、页面和 404");
  const headers={"Content-Type":"application/json"};
  const send=(path,data,method="POST")=>fetch(url+"/api/"+path,{method,headers:{...headers,Origin:url},body:JSON.stringify(data)});
  const status=async()=> (await fetch(url+"/api/status",{headers})).json();
  assert.deepEqual(await status(),{mode:"online",access:"locked"});
  assert.equal((await send("search",{})).status,401);
  assert.equal((await send("translate",{abstract:"Testing access."})).status,401);
  const res=await send("session",{code});
  assert.equal(res.status,204);
  const cookie=res.headers.get("set-cookie");
  assert.match(cookie,/HttpOnly/i);
  assert.match(cookie,/SameSite=Strict/i);
  assert.ok(!cookie.includes(code));
  headers.Cookie=cookie.split(";")[0];
  assert.equal((await status()).access,"granted");
  assert.equal((await send("search",{term:""})).status,400);
  console.log("✓ 未授权请求被拒绝、访问码建立会话、错误输入被拒绝");
  docker("restart","--time","6",container);
  url=base();
  await ready();
  assert.equal((await status()).access,"granted");
  const limited=await send("search",{term:""});
  assert.equal(limited.status,429);
  assert.ok(Number(limited.headers.get("retry-after"))>0);
  assert.equal((await send("session",{},"DELETE")).status,204);
  assert.equal((await status()).access,"locked");
  console.log("✓ 重启保留会话和限额、返回 429 与重试时间、注销使旧令牌失效");
} finally {
  docker("rm","--force","--volumes",container);
}
