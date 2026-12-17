import { testPdf } from "./pdf-fixture.mjs";
import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";

const host=process.env.PDF_TEST_HOST || "http://127.0.0.1:3210";
const engine=process.env.PDF_TEST_ENGINE||"chromium";
const browser=await ({chromium,webkit,firefox})[engine].launch({channel:process.env.PDF_TEST_CHANNEL,headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1020}});
const p=await context.newPage();
p.setDefaultTimeout(12000);
const calls=[];
context.on("request",req=>{if(req.method()==="POST")calls.push(req.url())});
const errors=[];
context.on("pageerror",err=>errors.push(err.message));
const button=(name,page=p)=>page.getByRole("button",{name,exact:true}).first();
const click=name=>button(name).click();
const picker=(page,name)=>page.getByRole("combobox",{name,exact:true});
const option=(name)=>p.getByRole("option",{name,exact:true});
const screen=async name=>{
  if(process.env.PDF_TEST_SHOTS)await p.screenshot({path:process.env.PDF_TEST_SHOTS+"/"+name+".png"});
};
const file=(name,buffer)=>({name,mimeType:"application/pdf",buffer});
const readyUpload=page=>page.locator(".pdf-upload input:enabled").waitFor({state:"attached"});
const citation="Lin Q. Prewetting and shrinkage[J]. Materials Lab, 2024, 12(2): 11-15.";
try{
  const buffer=testPdf("Prewetting and shrinkage\nLin Q. Materials Lab, 2024","",
    "Results\nPrewetted ceramsite reduced autogenous shrinkage by 42.6%.\nCompressive strength increased by 23.2%.",
    "Appendix. Autogenous shrinkage was measured at day 7.");
  const other=testPdf("Control materials\nAutogenous shrinkage in lightweight concrete.");
  await p.goto(host);
  await p.locator('.mast .pdf-nav').click();
  await readyUpload(p);
  await screen("文献库空白页");
  await p.setViewportSize({width:375,height:812});
  await screen("手机文献库");
  await p.setViewportSize({width:1440,height:1020});
  await p.getByLabel("导入 PDF").setInputFiles([file("Prewetting and shrinkage.pdf",buffer),file("Duplicate.pdf",buffer),file("Control materials.pdf",other),file("invalid.pdf",Buffer.from("bad"))]);
  await p.getByText(/已新增 2 篇/).waitFor();
  assert.match(await p.locator(".pdf-error").innerText(),/已入库/);
  assert.equal(await p.locator(".pdf-entry").count(),2);
  if(engine==="chromium"){
    // 在测试上下文中把原件转为旧版的 Blob 格式，再走同一套翻页、预览和摘录流程。
    await p.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{
        const r=indexedDB.open("paper-check-pdf-library");
        r.onsuccess=()=>resolve(r.result);
        r.onerror=()=>reject(r.error);
      });
      try{
        await new Promise((resolve,reject)=>{
          const tx=db.transaction("files","readwrite");
          const cursor=tx.objectStore("files").openCursor();
          cursor.onsuccess=()=>{
            const row=cursor.result;
            if(!row)return;
            if(!(row.value instanceof ArrayBuffer) || !row.value.byteLength){tx.abort();return;}
            row.update(new Blob([row.value],{type:"application/pdf"}));
            row.continue();
          };
          tx.oncomplete=resolve;
          tx.onabort=()=>reject(tx.error||new Error("未保存完整的 PDF 原件"));
        });
      }finally{db.close();}
    });
  }
  await p.reload();
  await readyUpload(p);
  assert.equal(await p.locator("select").count(),0);
  const scope=picker(p,"检索文献范围");
  await scope.click();
  await option("Control materials").click();
  assert.equal(await p.locator(".pdf-entry").count(),1);
  await scope.click();
  await option("全部文献（2）").click();
  await click("精确短语");
  assert.equal(await button("精确短语").getAttribute("aria-pressed"),"true");
  await click("关键词");
  const search=async query=>{
    await p.getByLabel("检索 PDF 全文").fill(query);
    await click("搜索全文");
    await p.locator(".pdf-results-heading").waitFor();
  };
  await search("自收缩");
  assert.equal(await p.locator(".pdf-hit").count(),3);
  await p.setViewportSize({width:390,height:844});
  assert.equal(await p.evaluate(()=>document.body.scrollWidth),390);
  await screen("手机检索结果");
  await p.setViewportSize({width:1440,height:1020});
  await screen("个人PDF文献库");
  await search("自收缩 42.6%");
  assert.equal(await p.locator(".pdf-hit").count(),1);
  await click("定位第 3 页");
  const pages=picker(p,"定位 PDF 页码");
  await pages.waitFor();
  assert.match(await pages.innerText(),/第 3 \/ 4 页/);
  await pages.click();
  await option("第 2 / 4 页").click();
  await p.getByText("此页没有可提取文字，请预览原页。").waitFor();
  await click("下一页");
  await click("预览原页");
  await p.locator(".pdf-image canvas:visible").waitFor();
  await screen("PDF原页预览");
  await p.getByLabel(/文末题录/).fill(citation);
  await click("保存题录");
  await p.getByText(/题录已保存/).waitFor();
  await p.goto(host);
  await p.locator(".draft:not([readonly])").fill("预湿陶粒的自收缩降低了42.6%，抗压强度提高了23.2%。");
  await click("编译论证");
  await p.locator("[data-sentence]").first().click();
  await click("找证据");
  await click("PDF 文献库");
  await search("自收缩 42.6%");
  await click("定位第 3 页并摘录");
  const quote=p.getByLabel("PDF 原文摘录");
  assert.match(await quote.inputValue(),/42\.6%/);
  assert.equal(await p.getByLabel(/文末题录/).inputValue(),citation);
  await quote.fill("Changed amount 99%.");
  assert.equal(await button("确认支持并引用").isDisabled(),true);
  await click("摘录当前命中句");
  await p.locator(".pdf-plaintext").evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
  });
  await click("摘录选中文字");
  assert.match(await quote.inputValue(),/23\.2%/);
  await p.setViewportSize({width:390,height:844});
  assert.equal(await p.evaluate(()=>document.body.scrollWidth),390);
  await screen("手机摘录");
  await p.setViewportSize({width:1440,height:1120});
  await p.evaluate(()=>window.scrollTo(0,0));
  await screen("PDF页码与证据核对");
  await click("确认支持并引用");
  await p.locator("article sup").first().waitFor();
  await p.reload();
  await p.locator(".workbar button").filter({hasText:"证据清单"}).click();
  const locate=p.getByRole("link",{name:"定位第 3 页"});
  const [tab]=await Promise.all([context.waitForEvent("page"),locate.click()]);
  await tab.locator(".pdf-plaintext").waitFor();
  assert.match(await picker(tab,"定位 PDF 页码").innerText(),/第 3 \/ 4 页/);
  assert.match(await tab.locator(".pdf-plaintext mark").innerText(),/23\.2%/);
  // 同一站点、同一浏览器、相同的 PDF，跨模式既不能读取原页，也不能更新题录或移除对方的副本。
  const parallel=await context.newPage();
  parallel.setDefaultTimeout(12000);
  const status="**/api/status";
  await parallel.route(status,r=>r.fulfill({status:503,json:{mode:"local"}}));
  await parallel.goto(tab.url());
  await button("重新连接",parallel).waitFor();
  assert.equal(await parallel.locator(".pdf-entry,.pdf-plaintext,.pdf-upload").count(),0);
  await parallel.unroute(status);
  await parallel.route(status,r=>r.fulfill({json:{mode:"mock"}}));
  await button("重新连接",parallel).click();
  await parallel.getByText(/未找到本机文献/).waitFor();
  assert.equal(await parallel.locator(".pdf-entry").count(),0);
  await readyUpload(parallel);
  await parallel.getByLabel("导入 PDF").setInputFiles(file("Simulation.pdf",buffer));
  await parallel.getByText(/已新增 1 篇/).waitFor();
  await button("阅读与编辑题录",parallel).click();
  assert.equal(await parallel.getByLabel(/文末题录/).inputValue(),"");
  await parallel.getByLabel(/文末题录/).fill(citation.replace("Prewetting and shrinkage","Simulation"));
  await button("保存题录",parallel).click();
  await parallel.getByText(/题录已保存/).waitFor();
  await button("返回列表",parallel).click();
  await button("移除 Simulation",parallel).click();
  await button("确认移除",parallel).click();
  await parallel.getByText(/已从文献库移除/).waitFor();
  await parallel.close();
  await tab.reload();
  await tab.locator(".pdf-plaintext mark").waitFor();
  assert.equal(await tab.getByLabel(/文末题录/).inputValue(),citation);
  await button("预览原页",tab).click();
  await tab.locator(".pdf-image canvas:visible").waitFor();
  await button("返回列表",tab).click();
  await button("移除 Prewetting and shrinkage",tab).click();
  await button("确认移除",tab).click();
  await tab.getByText(/已从文献库移除/).waitFor();
  await tab.close();
  await p.reload();
  await locate.waitFor();
  assert.match(await p.locator(".paper blockquote").first().innerText(),/42\.6%/);
  const [missing]=await Promise.all([context.waitForEvent("page"),locate.click()]);
  await missing.getByText(/未找到本机文献/).waitFor();
  await readyUpload(missing);
  const title="跨语言检索与证据回查的长标题测试"+"VeryLongUnbrokenTitle".repeat(6);
  const lengthy=testPdf(...Array.from({length:120},(_,i)=>"Page "+(i+1)+" of the synthetic reference."));
  await missing.getByLabel("导入 PDF").setInputFiles(file(title+".pdf",lengthy));
  await missing.getByText(/已新增 1 篇/).waitFor();
  await missing.setViewportSize({width:320,height:700});
  await picker(missing,"检索文献范围").click();
  await missing.getByRole("option",{name:title,exact:true}).click();
  assert.equal(await missing.evaluate(()=>document.body.scrollWidth),320);
  await button("阅读与编辑题录",missing).click();
  const index=picker(missing,"定位 PDF 页码");
  await index.click();
  await missing.getByRole("option",{name:"第 120 / 120 页",exact:true}).click();
  assert.match(await missing.locator(".pdf-plaintext").innerText(),/Page 120/);
  assert.equal(await missing.evaluate(()=>document.body.scrollWidth),320);
  assert.equal(await button("下一页",missing).isDisabled(),true);
  await missing.close();
  assert.deepEqual(calls,[]);
  assert.deepEqual(errors,[]);
  console.log(engine,"PDF library OK: batch, duplicate, persisted search, page 3 after blank page, preview, exact quote, link, mode isolation, deletion, no POST.");
}catch(error){
  console.log((await p.locator("body").innerText()).slice(0,680),errors,calls);
  throw error;
}finally{await browser.close();}
