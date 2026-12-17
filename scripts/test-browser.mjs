import { testPdf } from "./pdf-fixture.mjs";
import axe from "axe-core";
import { chromium, firefox, webkit } from "playwright";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { mockHandler } from "./mock-services.mjs";
import { sample } from "../lib/sample.ts";

// 生产构建 + 本机替身服务。应用中的五个 POST 路由都走真实 Next 进程。
const engine=process.argv[2] || "chromium";
const output=process.env.PAPER_SHOTS;
if(output)mkdirSync(output,{recursive:true});
const dir=mkdtempSync(join(tmpdir(),"paper-site-"));
const code=randomBytes(24).toString("hex");
const stub=createServer(mockHandler());
let browser,server,url;
const errors=[];
const address=async s=>{s.listen(0,"127.0.0.1");await once(s,"listening");return s.address().port;};
const click=(p,name)=>p.getByRole("button",{name,exact:true}).first().click();
const menuItem=(p,name)=>p.getByRole("menuitem",{name,exact:true});
const button=(p,name)=>p.getByRole("button",{name,exact:true}).first();
const link=(p,name)=>p.getByRole("link",{name,exact:true}).first().click();
async function start(keyless=false) {
  const api="http://127.0.0.1:"+(stub.listening?stub.address().port:await address(stub));
  const allocator=createServer();
  const port=await address(allocator);
  await new Promise(resolve=>allocator.close(resolve));
  url="http://127.0.0.1:"+port;
  server=spawn(process.execPath,[fileURLToPath(new URL("../node_modules/next/dist/bin/next",import.meta.url)),"start","-H","127.0.0.1","-p",String(port)],{
    env:{...process.env,NEXT_TELEMETRY_DISABLED:"1",PAPER_ACCESS_CODES:keyless?"":code,PAPER_DATA_DIR:dir,
      DEEPSEEK_API_KEY:keyless?"":"local-test",OPENALEX_API_KEY:"",DEEPSEEK_BASE_URL:api,OPENALEX_BASE_URL:api+"/oa",CROSSREF_BASE_URL:api+"/cr",
      DAILY_LIMIT:"200",MINUTE_LIMIT:"100",PROVIDER_DAILY_LIMIT:"500",SITE_DAILY_LIMIT:"1000",PUBLIC_AI:"0",SITE_ORIGIN:url,TRUST_PROXY:"0",ALLOW_FAKE_IP:"0"},
    stdio:["ignore","pipe","inherit"]
  });
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("本地 Next 服务启动超时，请先执行 npm run build。")),30000);
    server.stdout.on("data",b=>{if(b.toString().includes("Ready")){clearTimeout(timer);resolve();}});
    server.once("exit",()=>{clearTimeout(timer);reject(new Error("生产进程意外退出"));});
  });
  assert.equal((await fetch(url+"/api/health")).status,200);
  assert.deepEqual(await (await fetch(url+"/api/status")).json(),keyless?{mode:"local"}:{mode:"online",access:"locked"});
  browser??=await ({chromium,firefox,webkit})[engine].launch();
}
async function stop() {
  if(server && server.exitCode===null && !server.signalCode){server.kill();await once(server,"exit");}
}
async function screen(p,stage,fullPage=false) {
  if (!output)return;
  await p.evaluate(()=>document.fonts.ready);
  await p.mouse.move(0,0);
  await p.screenshot({path:join(output,engine+"-"+p.viewportSize().width+"-"+stage+".png"),fullPage});
}
async function size(p,stage) {
  await p.evaluate(()=>document.fonts.ready);
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const problems=await p.evaluate(()=>{
    const out=[];
    if(document.documentElement.scrollWidth>innerWidth+1)out.push("页面横向溢出");
    if(document.querySelector("dialog[open]"))out.push("意外弹窗");
    for (const el of document.querySelectorAll("nav,.mast,.workbar,.toolbar,.window,.note,.sheet,.inline-tabs,.chapter,.paper-head,.actions,.options,.notice-bar,.works li,.verdict,.records,.proof article,.access-form,button")){
      if(!el.offsetWidth)continue;
      const rect=el.getBoundingClientRect();
      if(el.scrollWidth>el.clientWidth+2||rect.left<-1||rect.right>innerWidth+1)out.push(el.className+" "+el.innerText.slice(0,25));
    }
    let bottom=0;
    for(const note of document.querySelectorAll(".note")){
      if(!note.offsetWidth)continue;
      const r=note.getBoundingClientRect();
      if(bottom && r.top<bottom-1)out.push("批注重叠");
      bottom=r.bottom;
    }
    return out;
  });
  if(problems.length)errors.push([p.viewportSize().width,stage,problems]);
}
async function page(width,reducedMotion="reduce") {
  const ctx=await browser.newContext({viewport:{width,height:width<500?844:900},isMobile:engine!=="firefox" && width<500,hasTouch:width<500,reducedMotion});
  const p=await ctx.newPage();
  p.setDefaultTimeout(12000);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("dialog",d=>{errors.push("原生弹窗 "+d.type());void d.dismiss()});
  p.on("console",m=>{if(["warning","error"].includes(m.type()) && !/401|404|Failed to load resource: the server responded with a status of 50[23]/.test(m.text()))errors.push([width,m.text().slice(0,480),m.location()]);});
  p.on("console",m=>{if(m.text().startsWith("CSP_BLOCK"))errors.push([width,m.text().slice(0,500)]);});
  await p.addInitScript(()=>document.addEventListener("securitypolicyviolation",e=>{
    console.log("CSP_BLOCK",e.effectiveDirective,e.blockedURI,e.sourceFile,e.lineNumber,e.columnNumber);
  }));
  await ctx.route("**/*",r=>{
    const u=new URL(r.request().url());
    if(u.origin!==url && u.protocol!=="blob:"){errors.push("页面尝试访问外站 "+u.origin);return r.abort();}
    return r.continue();
  });
  await p.goto(url,{waitUntil:"domcontentloaded"});
  await p.locator(".draft:not([readonly])").waitFor();
  await p.waitForLoadState("load");
  await p.evaluate(()=>document.fonts.ready);
  return p;
}
async function action(width,fn,reducedMotion="reduce") {
  const p=await page(width,reducedMotion);
  try {
    await fn(p);
    console.log("✓",engine,width,fn.name);
  } catch(e) {
    await screen(p,fn.name+"-failure");
    console.error((await p.locator("main").innerText()).slice(0,530));
    throw e;
  } finally {await p.context().close();}
}
async function download(p,format) {
  await click(p,"导出全文");
  await size(p,"导出菜单");
  const [file]=await Promise.all([p.waitForEvent("download"),menuItem(p,"下载 "+format).click()]);
  const buf=readFileSync(await file.path());
  assert(buf.length>100);
  return buf;
}
async function unlock(p) {
  await click(p,"AI 检查");
  await p.getByLabel("联网服务访问码").fill(code);
  await click(p,"验证");
  await p.locator(".mode-switch button[aria-pressed=true]").filter({hasText:"AI"}).waitFor();
}
async function controlsFlow(p) {
  const touch=p.viewportSize().width<500 && engine!=="firefox";
  const activate=target=>touch?target.tap():target.click();
  const local=button(p,"本地检查");
  const ai=button(p,"AI 检查");
  await local.waitFor();
  assert.equal(await p.locator(".home .privacy").count(),0);
  if(touch) await ai.tap();
  else {
    await local.focus();
    await p.keyboard.press("ArrowRight");
    assert.ok(await ai.evaluate(el=>el===document.activeElement));
    await p.keyboard.press("Enter");
  }
  await p.getByLabel("联网服务访问码").waitFor();
  await activate(button(p,"取消"));
  assert.equal(await p.locator(".home .privacy").count(),0);
  await unlock(p);
  assert.equal(await p.locator(".home .privacy").count(),0,"验证成功后应收起访问码区域");
  await activate(local);
  assert.equal(await local.getAttribute("aria-pressed"),"true");
  assert.equal(await p.locator(".home .privacy").count(),0);
  await activate(ai);
  assert.equal(await ai.getAttribute("aria-pressed"),"true");
  assert.equal(await p.locator(".home .privacy").count(),0,"切换到 AI 检查时不应追加提示行");
  await activate(local);
  await activate(button(p,"查看示例"));
  const section=p.getByRole("combobox",{name:"编译范围"});
  const next=p.getByRole("option",{name:/谁能决定停下来/});
  await activate(section);
  await next.waitFor();
  await size(p,"章节列表");
  await screen(p,"chapter-menu");
  if(touch) await next.tap();
  else {
    await p.keyboard.press("End");
    await p.keyboard.press("Enter");
  }
  await p.getByRole("heading",{name:/谁能决定停下来/}).waitFor();
  assert.match(await section.innerText(),/谁能决定停下来/);
  await p.getByRole("listbox").waitFor({state:"hidden"});
  const trigger=button(p,"导出全文");
  if(touch) await trigger.tap();
  else await trigger.press("ArrowDown");
  await menuItem(p,"下载 Word").waitFor();
  await screen(p,"export-menu");
  if(!touch){
    await p.keyboard.press("End");
    await p.locator('[role=menuitem]:focus').filter({hasText:"Overleaf"}).waitFor();
    await p.keyboard.press("Escape");
    await p.locator(".export > button:focus").waitFor();
    await trigger.click();
    await menuItem(p,"下载 Word").waitFor();
  }
  // 手机端导出菜单会覆盖部分工具栏。直接点菜单旁的稿件入口，第一次点按应能导航。
  await activate(p.getByRole("link",{name:"我的稿件",exact:true}));
  await p.locator(".works").waitFor();
  assert.equal(await p.getByRole("menu").count(),0);
}
async function motionFlow(p) {
  await p.evaluate(()=>document.fonts.ready);
  await button(p,"本地检查").waitFor();
  const mark=p.locator(".mode-switch .selection-mark");
  async function checkTrack() {
    const gap=await mark.evaluate(async el=>{
      let max=0;
      for(let i=0;i<10;i++){
        await new Promise(done=>requestAnimationFrame(done));
        max=Math.max(max,Math.abs(el.getBoundingClientRect().top-el.parentElement.getBoundingClientRect().top));
      }
      return max;
    });
    assert.ok(gap<1,"切换标记脱离工具栏 "+gap+"px");
  }
  await p.locator(".draft").fill("论文初稿\n一段用来检查编辑区域增高的正文。");
  await checkTrack();
  await p.locator(".draft").fill("");
  await checkTrack();
  await unlock(p);
  await click(p,"本地检查");
  await click(p,"AI 检查");
  await click(p,"本地检查");
  await p.waitForFunction(()=>{
    const selected=document.querySelector('.mode-switch [aria-pressed="true"]');
    const thumb=selected?.querySelector(".selection-mark");
    return selected?.innerText==="本地检查" && thumb && Math.abs(thumb.getBoundingClientRect().left-selected.getBoundingClientRect().left)<1;
  });
  assert.equal(await p.locator(".home .privacy").count(),0);
  // 同一个已登录的浏览器继续编译，避免并行测试重复申请会话。
  await click(p,"AI 检查");
  await checkProgress(p);
}
async function checkProgress(p) {
  const source="一、第一节\n第一段正文。\n\n二、第二节\n第二段正文。";
  await p.locator(".draft").fill(source);
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  await p.route("**/api/compile",async route=>{
    await pending;
    await route.abort().catch(()=>{});
  });
  try {
    await click(p,"更多编译选项");
    await menuItem(p,"编译全文").click();
    await button(p,"取消编译").waitFor();
    for(const width of [320,360,381,390,420,465,466,800]){
      await p.setViewportSize({width,height:844});
      await size(p,"全文编译进度");
      const offset=await p.locator(".working").evaluate(el=>Math.abs(
        el.getBoundingClientRect().top-document.querySelector(".mode-switch").getBoundingClientRect().top));
      assert.ok(offset<5,width+"px 下取消按钮换行");
    }
    await click(p,"取消编译");
    await p.locator(".compile:enabled").waitFor();
    assert.equal(await p.locator(".draft").inputValue(),source);
  } finally {release();}
}
async function localFlow(p) {
  const posts=[];
  p.on("request",r=>{if(r.method()==="POST")posts.push(r.url());});
  await screen(p,"home");
  await size(p,"首页");
  await click(p,"查看示例");
  await p.locator(".proof").waitFor();
  await size(p,"校阅");
  await screen(p,"review",true);
  await click(p,"因果跳跃 1");
  const kinds=p.getByRole("group",{name:"切换本句问题"});
  await click(kinds,"缺证据");
  assert.equal(await button(kinds,"缺证据").getAttribute("aria-pressed"),"true");
  await click(kinds,"因果跳跃");
  await screen(p,"note");
  await click(p,"采用建议句");
  assert.match(await p.locator(".proof article").innerText(),/可能与交通违规有关/);
  await click(p,"撤销");
  assert.match(await p.locator(".proof article").innerText(),/直接导致了交通违规/);
  await click(p,"重做");
  await click(p,"重新编译");
  await click(p,"缺证据 3");
  await click(p,"找证据");
  await click(p,"手动录入");
  await p.getByLabel("文末条目").fill("测试作者. 离线校阅专用题名[J]. 测试学刊, 2024.");
  await p.getByLabel("原文依据").fill("倒计时改变了骑手的路线选择。");
  await click(p,"确认选用");
  await p.locator("article sup").first().waitFor();
  await click(p,"修改这句");
  await p.getByRole("textbox",{name:"修改这句"}).fill("配送倒计时影响了骑手的路线选择。");
  await click(p,"保存修改");
  await p.locator("button.review").first().click();
  await click(p,"确认支持");
  await size(p,"证据清单");
  await screen(p,"evidence");
  await click(p,"原文引用 3");
  await p.locator(".references summary").last().click();
  await size(p,"原文引用");
  await screen(p,"references");
  await p.locator(".references .source-sentence").last().click();
  await p.locator(".proof .current").waitFor();
  assert.match(await p.locator(".proof .current").innerText(),/等候时间/);
  await click(p,"撤证");
  await click(p,"撤掉");await click(p,"放回");
  await p.locator(".workbar button").filter({hasText:"校阅"}).click();
  await click(p,"更多编译选项");await menuItem(p,"编译全文").click();
  await p.locator(".compile:enabled").waitFor();
  await click(p,"编辑全文");
  const area=p.getByRole("textbox",{name:"编辑全文"});
  await area.fill((await area.inputValue()).replace("午饭时间","这是新增的句子。午饭时间"));
  await click(p,"保存并校阅");
  await p.locator(".proof").waitFor();
  await p.reload();
  await p.locator(".proof").waitFor();
  assert.match(await p.locator("article").innerText(),/这是新增的句子/);
  assert.equal(await p.locator("article sup").count(),1);
  const report=await download(p,"复核清单");
  assert(report.toString().includes("测试作者"));
  assert((await download(p,"LaTeX")).toString().includes("测试作者"));
  const word=await download(p,"Word");
  assert.equal(word.subarray(0,2).toString(),"PK");
  await link(p,"我的稿件");
  await click(p,"新建稿件");
  const transfer=await p.evaluateHandle(bytes=>{
    const d=new DataTransfer();
    d.items.add(new File([new Uint8Array(bytes)],"导出稿.docx"));
    return d;
  },[...word]);
  await p.locator(".draft").dispatchEvent("dragover",{dataTransfer:transfer});
  await p.locator(".window").dispatchEvent("drop",{dataTransfer:transfer});
  await p.waitForFunction(()=>document.querySelector("textarea")?.value.includes("测试作者"));
  await p.locator('input[type=file]').setInputFiles({name:"导入错误.docx",mimeType:"application/octet-stream",buffer:Buffer.from("invalid")});
  await p.locator(".notice-bar.alert").waitFor();
  await size(p,"导入失败");
  assert((await p.locator(".draft").inputValue()).includes("测试作者"));
  await link(p,"我的稿件");
  assert.equal(await p.locator(".works li").count(),2);
  await p.locator(".works .popover > button").first().click();
  await menuItem(p,"重命名").click();
  await p.getByLabel("稿件名称").fill("个人论文");
  await click(p,"保存");
  await screen(p,"library");
  await click(p,"管理稿件 个人论文");await menuItem(p,"删除").click();await click(p,"确认删除");
  await p.getByText("个人论文").waitFor({state:"detached"});
  assert.equal(await p.locator(".works li").count(),1);
  await link(p,"使用指南");
  await p.locator(".guide").waitFor();
  for (const [name,mark] of [["缺证据","改变了"],["因果跳跃","直接导致了"],["以偏概全","全国所有骑手"],["概念不清","时间正义"],["引用存疑","[3]"]]) {
    await p.getByRole("radio",{name,exact:true}).check();
    assert.equal(await p.locator(".example:visible mark").innerText(),mark);
  }
  await screen(p,"guide",true);
  await link(p,"数据与隐私");
  await p.locator(".privacy-copy").waitFor();
  assert.deepEqual(posts,[]);
}
async function onlineFlow(p) {
  await unlock(p);
  await p.locator(".draft").fill(sample);
  await size(p,"多节原稿");
  await click(p,"编译本节");
  await p.locator(".proof").waitFor();
  await p.locator(".chip[data-kind=missing]").first().click();
  await click(p,"找证据");
  await button(p,"选用").waitFor();
  await p.locator(".finder-status button.primary").waitFor();
  await size(p,"智能检索");
  await screen(p,"lookup");
  await click(p,"选用");
  await p.locator("article sup").first().waitFor();
  await p.locator(".workbar button").filter({hasText:"证据清单"}).click();
  await p.getByText(/AI 判断/).first().waitFor();
  await click(p,"校阅");
  await click(p,"本地检查");
  await p.getByText("本节待编译").waitFor();
  await click(p,"AI 检查");
  await p.locator(".chip[data-kind=causal]").first().waitFor();
  assert.equal(await p.locator(".workspace .toolbar .privacy").count(),0,"校阅页切换到 AI 检查时不应追加提示行");
  await p.route("**/api/status",r=>r.fulfill({status:503,json:{mode:"local"}}));
  await p.reload();
  await button(p,"AI 记录").waitFor();
  assert.equal(await button(p,"AI 记录").getAttribute("aria-pressed"),"true");
  assert.equal(await p.locator(".compile").count(),0);
  await p.locator(".chip[data-kind=causal]").first().waitFor();
  await p.unroute("**/api/status");
  await click(p,"重试");
  await click(p,"退出联网服务");
  await button(p,"退出联网服务").waitFor({state:"detached"});
  await p.reload();
  await p.locator(".proof").waitFor();
  assert.equal(await button(p,"本地检查").getAttribute("aria-pressed"),"true");
}
async function libraryFlow(p){
  await p.locator(".draft").fill("第一篇稿件\n样本扩大导致普遍变化。");
  await p.waitForURL(/#paper\//);
  const first=p.url();
  assert.match(first,/#paper\//);
  await p.locator("input[type=file]").setInputFiles({name:"第二份.txt",mimeType:"text/plain",buffer:Buffer.from("另一句。")});
  await p.waitForFunction(()=>document.querySelector(".draft")?.value==="另一句。");
  await p.goBack();
  await p.waitForFunction(()=>document.querySelector(".draft")?.value.includes("第一篇稿件"));
  await p.reload();
  await p.waitForFunction(()=>document.querySelector(".draft")?.value.includes("第一篇稿件"));
  await click(p,"编译论证");
  await p.locator(".proof").waitFor();
  await p.locator("[data-sentence]").first().click();await click(p,"找证据");
  await p.goBack();
  assert.match(p.url(),/\/review\/s1$/);
  await p.locator(".proof .current").waitFor();
  await p.reload();
  await p.locator(".proof .current").waitFor();
  await link(p,"我的稿件");
  assert.equal(await p.locator(".works li").count(),2);
}
async function backupFlow(p) {
  const legacy={draft:"上一版的研究记录\n这句话仍然需要保留。",excluded:[],demo:false,index:0,diagnostics:[],checks:[],evidence:[],withdrawn:[],checked:[],dirty:[],results:{},hidden:[],lastOnline:false};
  await p.evaluate(data=>localStorage.setItem("argument-compiler-v1",JSON.stringify(data)),legacy);
  await p.reload();
  await p.locator(".mode-switch button:enabled").first().waitFor();
  await p.evaluate(()=>document.fonts.ready);
  await link(p,"我的稿件");
  await p.locator(".works li").waitFor();
  assert.equal(await p.evaluate(()=>localStorage.getItem("argument-compiler-v1")),null);
  await p.getByText("上一版的研究记录").click();
  assert.equal(await p.locator(".draft").inputValue(),legacy.draft);
  await click(p,"编译论证");
  await p.locator(".proof").waitFor();
  await click(p,"编辑全文");
  await p.getByLabel("编辑全文").fill(legacy.draft+"再补充几句。");
  await link(p,"我的稿件");
  await click(p,"管理稿件 上一版的研究记录");
  const [file]=await Promise.all([p.waitForEvent("download"),menuItem(p,"下载备份").click()]);
  const buffer=readFileSync(await file.path());
  assert(!buffer.toString().includes(code));
  assert.match(buffer.toString(),/再补充几句/);
  const input=p.getByLabel("导入备份");
  await input.setInputFiles({name:"不完整.paper.json",mimeType:"application/json",buffer:Buffer.from("{}")});
  await p.locator(".notice-bar.alert").waitFor();
  assert.equal(await p.locator(".works li").count(),1);
  await input.setInputFiles({name:"恢复.paper.json",mimeType:"application/json",buffer});
  await p.getByLabel("编辑全文").waitFor();
  assert.match(await p.getByLabel("编辑全文").inputValue(),/再补充几句/);
  await click(p,"保存并校阅");
  await click(p,"撤销");
  assert(!((await p.locator(".proof").innerText()).includes("再补充几句")));
  assert.equal(await p.getByText("继续编辑").count(),0);
  await link(p,"我的稿件");
  assert.equal(await p.locator(".works li").count(),2);
  await size(p,"恢复后的稿件库");
}

async function recoveryFlow(p) {
  await unlock(p);
  await p.locator(".draft").fill(sample);
  let calls=0;
  await p.route("**/api/compile",r=>{
    calls++;
    return calls===2?r.fulfill({status:503,json:{error:"暂时不可用"}}):r.continue();
  });
  await click(p,"更多编译选项");await menuItem(p,"编译全文").click();
  await p.getByText(/第 2 节未完成/).waitFor();
  assert.match(await p.getByRole("combobox",{name:"编译范围"}).innerText(),/谁能决定停下来/);
  await p.reload();
  await p.getByText("本节待编译").waitFor();
  await click(p,"编译本节");
  await p.locator(".compile:enabled").waitFor();
  assert.equal(calls,3);
  await p.locator(".chapters").getByLabel("上一节").click();
  await p.locator(".chip[data-kind=causal]").first().waitFor();
  await p.route("**/api/compile",r=>r.fulfill({status:401,json:{error:"会话已过期"}}));
  await click(p,"重新编译");
  await p.getByLabel("联网服务访问码").waitFor();
  await click(p,"取消");
  await button(p,"本地检查").waitFor();
  assert.equal(await button(p,"本地检查").getAttribute("aria-pressed"),"true");
}

async function conflictFlow(p) {
  await unlock(p);
  await p.locator(".draft").fill("共享研究标题\n页面一的初稿。");
  let release;
  const hold=new Promise(resolve=>release=resolve);
  await p.route("**/api/compile",async r=>{await hold;return r.continue();});
  const request=p.waitForRequest("**/api/compile");
  await click(p,"编译论证");
  await request;
  const other=await p.context().newPage();
  try {
    await other.goto(p.url(),{waitUntil:"domcontentloaded"});
    await other.waitForFunction(()=>document.querySelector(".draft")?.value.includes("页面一"));
    await other.locator(".draft").fill("共享研究标题\n第二个页面已经改好了。");
    await other.reload();
    await other.waitForFunction(()=>document.querySelector(".draft")?.value.includes("第二个页面"));
  } finally {release();await other.close();}
  await p.getByText(/这份稿件已在其他页面变更/).waitFor();
  await click(p,"另存副本");
  await p.locator(".notice-bar").first().waitFor({state:"detached"});
  await p.reload();
  await p.locator(".proof").waitFor();
  assert.match(await p.locator(".proof").innerText(),/页面一/);
  await link(p,"我的稿件");
  assert.equal(await p.locator(".works li").count(),2);
  await p.locator(".work-link").filter({hasNotText:"副本"}).first().click();
  assert.match(await p.locator(".draft").inputValue(),/第二个页面/);
}

async function denseFlow(p){
  const draft="高密度校阅\n"+Array.from({length:165},(_,i)=>"观察表明所有样本都会因此直接导致变化"+(i+1)+"。").join("");
  await p.locator(".draft").fill(draft);
  await click(p,"编译本节");
  await p.locator(".dense").waitFor();
  await size(p,"密集列表");
  await p.locator(".chip[data-kind=general]").click();
  await p.locator(".note-kinds").waitFor();
  await size(p,"密集展开");
  await p.setViewportSize({width:360,height:800});
  await p.locator(".sheet").waitFor();
  await size(p,"密集手机");
  assert.equal(await p.locator(".sheet + .continued [data-sentence]").count(),159);
  await click(p,"下一处问题");
  assert.equal(await p.locator(".proof .current").getAttribute("data-sentence"),"s2");
  await click(p,"上一处问题");
  assert.equal(await p.locator(".proof .current").getAttribute("data-sentence"),"s1");
  await screen(p,"dense");
  await click(p,"收起批注");
  await p.locator(".page-turn").getByText("下一节").click();
  await p.getByText("本节待编译").waitFor();
}

async function reloadFlow(p){
  for(let i=0;i<6;i++) {
    const text="刷新中的稿件\n版本"+i+"。";
    // 先加载本轮文字对应的字体分片，再输入并立即刷新，不为稿件写入额外等待。
    await p.evaluate(async text=>{
      await document.fonts.load('17px "Noto Serif SC"',text);
      await document.fonts.ready;
    },text);
    await p.locator(".draft:not([readonly])").fill(text);
    await p.reload();
    await p.locator(".draft:not([readonly])").waitFor();
    assert.equal(await p.locator(".draft").inputValue(),text);
    assert.equal(await p.evaluate(()=>sessionStorage.getItem("paper-check-pending")),null);
  }
  // 模拟页面销毁时 IndexedDB 尚未提交，刷新时另一窗口已有较新版本。
  await p.evaluate(async()=>{
    await document.fonts.ready;
    const record=await new Promise((resolve,reject)=>{
      const req=indexedDB.open("paper-check");
      req.onsuccess=()=>{
        const db=req.result;
        const list=db.transaction("works").objectStore("works").getAll();
        list.onsuccess=()=>{resolve(list.result[0]);db.close()};
        list.onerror=()=>reject(list.error);
      };
    });
    sessionStorage.setItem("paper-check-pending",JSON.stringify([{
      work:{...record,rev:"c".repeat(24),draft:"刷新前未落盘的文字。"},previous:["b".repeat(24)]
    }]));
  });
  await p.reload();
  await p.locator(".draft:not([readonly])").waitFor();
  assert.match(await p.locator(".draft").inputValue(),/版本5/);
  await link(p,"我的稿件");
  await p.locator(".work-link").filter({hasText:"恢复副本"}).click();
  assert.equal(await p.locator(".draft").inputValue(),"刷新前未落盘的文字。");
}

async function auditFlow(p) {
  async function audit(stage){
    await p.evaluate(()=>document.fonts.ready);
    if(!await p.evaluate(()=>!!window.axe)) await p.addScriptTag({content:axe.source});
    const results=await p.evaluate(async()=>{
      const result=await window.axe.run(document,{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa","wcag22aa"]}});
      return result.violations.map(v=>[v.id,v.nodes.length,v.nodes.slice(0,2).map(n=>n.target.join(" ")),v.nodes[0]?.failureSummary?.slice(0,200)]);
    });
    if(results.length)errors.push(["无障碍检查",stage,results]);
  }
  await audit("首页");
  await click(p,"查看示例");
  await p.locator(".proof").waitFor();
  await click(p,"因果跳跃 1");
  await audit("批注");
  await click(p,"找证据");
  await click(p,"PDF 文献库");
  await p.locator(".pdf-upload input:enabled").waitFor({state:"attached"});
  await audit("文献库导入");
  await click(p,"手动录入");
  await audit("录入");
  await click(p,"撤证");
  await audit("撤证");
  await click(p,"证据清单");
  await p.locator(".references summary").first().click();
  await audit("原文引用");
  await click(p,"编辑全文");
  await audit("编辑");
  await link(p,"我的稿件");
  await audit("稿件库");
  await link(p,"使用指南");
  await p.locator(".guide").waitFor();
  await audit("指南");
  await link(p,"数据与隐私");
  await p.locator(".privacy-copy").waitFor();
  await audit("隐私");
}

async function keywordFlow(p) {
  const submitted=[];
  p.on("request",req=>{if(req.method()==="POST")submitted.push(req.postDataJSON());});
  await p.locator(".draft").fill("预湿陶粒的自收缩降低了42.6%，抗压强度提高了23.2%。");
  await click(p,"编译论证");
  await p.locator("[data-sentence]").first().click();
  await click(p,"找证据");
  const term=p.getByLabel("按关键词查文献");
  await term.fill("可清空的检索词");
  await click(p,"清空检索词");
  assert.equal(await term.inputValue(),"");
  assert.ok(await term.evaluate(el=>el===document.activeElement));
  await term.fill("预湿陶粒如何影响混凝土的抗压强度？");
  const picker=name=>p.getByRole("combobox",{name,exact:true});
  const choose=async(name,option)=>{
    const activate=el=>p.viewportSize().width<500 && engine!=="firefox"?el.tap():el.click();
    await activate(picker(name));
    await activate(p.getByRole("option",{name:option,exact:true}));
    await p.getByRole("listbox").waitFor({state:"hidden"});
    assert.equal(await picker(name).innerText(),option);
  };
  await picker("排序").waitFor();
  assert.equal(await p.locator("select").count(),0);
  const center=el=>el.y+el.height/2;
  assert.ok(Math.abs(center(await term.boundingBox())-center(await button(p,"清空检索词").boundingBox()))<2);
  await size(p,"检索筛选");
  await screen(p,"keywords",true);
  await click(p,"AI 语义检索");
  await click(p,"精确短语");
  assert.equal(await button(p,"精确短语").getAttribute("aria-pressed"),"true");
  assert.equal(await button(p,"AI 语义检索").getAttribute("aria-pressed"),"false");
  await choose("发表年份","近 3 年");
  await choose("发表年份","自定义年份");
  await p.getByLabel("结束年份").fill("2022");
  await p.getByLabel("起始年份").fill("2023");
  assert.ok(await button(p,"联网查询").isDisabled());
  await p.getByLabel("起始年份").fill("2020");
  await choose("文献类型","会议论文");
  await picker("排序").press("ArrowDown");
  await p.locator('[role="option"]:focus').waitFor();
  await p.keyboard.press("End");
  await p.locator('[role="option"]:focus').filter({hasText:"最新优先"}).waitFor();
  await p.keyboard.press("Enter");
  await p.getByRole("listbox").waitFor({state:"hidden"});
  assert.equal(await picker("排序").innerText(),"最新优先");
  await size(p,"年份范围");
  await screen(p,"filters",true);
  if(p.viewportSize().width===1300){
    for(const width of widths){
      await p.setViewportSize({width,height:810});
      await size(p,"自定义筛选");
    }
    await p.setViewportSize({width:1300,height:900});
    console.log("✓",engine,"自定义筛选",widths.length);
  }
  assert.deepEqual(submitted,[]);
  await click(p,"联网查询");
  await button(p,"停止查询").waitFor({state:"detached"});
  assert.deepEqual(submitted[0].filters,{from:"2020",to:"2022",kind:"conference"});
  assert.equal(submitted[0].exact,true);
  assert.ok(!("claim" in submitted[0]));
  await click(p,"重置筛选");
  assert.equal(await picker("发表年份").innerText(),"不限年份");
  assert.equal(await picker("文献类型").innerText(),"全部类型");
  assert.equal(await picker("排序").innerText(),"相关度优先");
  await term.fill("时间控制");
  await click(p,"AI 语义检索");
  await click(p,"联网查询");
  await button(p,"我读过了，它支持这句").waitFor();
  assert.match(submitted[1].claim,/42\.6%/);
  assert.equal(submitted[1].semantic,true);
  await click(p,"看摘要并核对");
  await size(p,"核对摘录");
  await screen(p,"review-abstract",true);
}

async function keylessFlow(p) {
  const calls=[];
  p.on("request",req=>{if(req.method()==="POST")calls.push(new URL(req.url()).pathname)});
  const draft="对照组研究\n短视频的普及导致大学生成绩普遍下降。";
  await p.locator(".draft").fill(draft);
  assert.equal(await button(p,"AI 检查").count(),0);
  await click(p,"专注编辑");
  await screen(p,"focus");
  await click(p,"退出专注编辑");
  await p.locator(".draft").press("Control+Enter");
  await p.locator(".proof").waitFor();
  await p.locator("[data-sentence]").first().press("Enter");
  await click(p,"找证据");
  await p.getByLabel("按关键词查文献").fill("时间控制");
  assert.deepEqual(calls,[]);
  await click(p,"联网查询");
  await button(p,"我读过了，它支持这句").waitFor();
  await click(p,"我读过了，它支持这句");
  await p.locator("article sup").first().waitFor();
  // 让校阅页完成字体和延迟菜单加载，避免刷新中断请求被记录为资源错误。
  await p.locator(".export > button:enabled").waitFor();
  await p.evaluate(()=>document.fonts.ready);
  await p.reload();
  await p.locator("article sup").first().waitFor();
  assert.deepEqual(calls,["/api/search"]);
  await p.locator(".export > button:enabled").waitFor();
  await p.evaluate(()=>document.fonts.ready);
  await p.route("**/api/status",r=>r.fulfill({status:503,json:{mode:"local"}}));
  await p.reload();
  await p.getByText("联网服务暂不可用").waitFor();
  await click(p,"重新编译");
  await p.locator(".compile:enabled").waitFor();
  await p.unroute("**/api/status");
  await click(p,"重试");
  await p.getByText("联网服务暂不可用").waitFor({state:"detached"});
  await p.locator("article sup").first().waitFor();
}

async function pdfFlow(p) {
  const title="Working time of delivery workers";
  await unlock(p);
  await p.route("**/api/evidence",r=>r.fulfill({contentType:"application/x-ndjson",body:[
    {type:"papers",papers:[{key:"book",title,verified:true,year:2020,url:"",venue:"",type:"article",volume:"",issue:"",pages:"",
      doi:"",authors:[],abstract:"",hasPdf:false,level:"仅题录",relation:"unclear",reason:"",quote:"",quotePage:null}]},
    {type:"done",note:""}].map(s=>JSON.stringify(s)+"\n").join("")}));
  await p.locator(".draft").fill("配送倒计时改变了骑手选择路线的方式。");
  await click(p,"编译论证");
  await p.locator(".chip[data-kind=missing]").first().click();
  await click(p,"找证据");
  const pdf=p.getByLabel("上传 PDF",{exact:true}).first();
  await pdf.setInputFiles({name:"文件.pdf",mimeType:"application/pdf",buffer:testPdf("Different article")});
  await p.getByText(/前 3 页没有找到/).waitFor();
  await pdf.setInputFiles({name:"文件.pdf",mimeType:"application/pdf",buffer:testPdf(title)});
  await p.getByText(/PDF 第 1 页/).waitFor();
  await click(p,"选用");
  await p.locator("article sup").first().waitFor();
}

const widths=[320,340,355,360,370,375,380,381,390,412,430,475,480,500,600,610,611,650,670,671,720,768,800,801,860,920,1024,1100,1200,1366,1440,1920,2560];
async function sweep(p) {
  for(const step of ["初稿","长文","校阅","展开","导出","检索","编辑","稿件库"]){
    if(step==="长文")await p.locator(".draft").fill(sample);
    if(step==="校阅"){await click(p,"编译本节");await p.locator(".proof").waitFor();}
    if(step==="展开")await click(p,"因果跳跃 1");
    if(step==="导出")await click(p,"导出全文");
    if(step==="检索"){await p.keyboard.press("Escape");await click(p,"找证据");await click(p,"手动录入");}
    if(step==="编辑")await click(p,"编辑全文");
    if(step==="稿件库")await link(p,"我的稿件");
    for (const w of widths) {
      await p.setViewportSize({width:w,height:810});
      await size(p,step);
    }
    console.log("✓",engine,step,widths.length);
  }
}
try {
  await start();
  const jobs=[[1440,localFlow],[390,localFlow],[1280,onlineFlow],[375,onlineFlow],[820,libraryFlow],[393,backupFlow],
    [1230,controlsFlow],[360,controlsFlow],[1160,motionFlow,"no-preference"],
    [810,recoveryFlow],[960,conflictFlow],[970,reloadFlow],[1070,denseFlow],[1180,sweep],[1090,pdfFlow],
    ...(engine==="chromium"?[[1190,auditFlow],[412,auditFlow]]:[])];
  const selected=process.argv.slice(3).map(Number);
  // 限制同时加载首页的浏览器上下文，避免在 CI 中因资源争用打断字体、脚本和图片加载。
  const results=[];
  const pending=jobs.filter(([w])=>!selected.length||selected.includes(w));
  while(pending.length)results.push(...await Promise.allSettled(pending.splice(0,5).map(args=>action(...args))));
  const localJobs=[[414,keylessFlow],[392,keywordFlow],[1300,keywordFlow]]
    .filter(([width])=>!selected.length || selected.includes(width));
  if(localJobs.length){
    await stop();
    await start(true);
    results.push(...await Promise.allSettled(localJobs.map(args=>action(...args))));
  }
  for(const r of results)if(r.status==="rejected")errors.push(r.reason.stack);
  if(errors.length) {
    console.error(JSON.stringify(errors,null,2));
    process.exitCode=1;
  }
} finally {
  await browser?.close();
  await stop();
  stub.close();
  rmSync(dir,{recursive:true,force:true});
}
