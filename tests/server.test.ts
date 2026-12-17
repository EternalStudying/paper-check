import test, { beforeEach, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mockHandler } from "../scripts/mock-services.mjs";
import { POST as compile } from "../app/api/compile/route.ts";
import { POST as cites } from "../app/api/cites/route.ts";
import { POST as evidence } from "../app/api/evidence/route.ts";
import { POST as read } from "../app/api/read/route.ts";
import { publicIP, download } from "../lib/server/download.ts";
import { judge } from "../lib/server/reading.ts";
import { link } from "../lib/server/catalog.ts";
import { siteRecord } from "../lib/sites.ts";
import { sample } from "../lib/sample.ts";
import { buildDoc, blocksFromText, docText } from "../lib/text.ts";
import { ranges } from "../lib/limits.ts";
import { citeDiagnostics, events } from "../lib/client.ts";
import { mergeCompile, supportsOf, viewDiagnostics, replaceSentence } from "../lib/desk.ts";
import { manuscript, word, tex } from "../lib/files.ts";
import type { Diagnostic, EvidenceEvent, Paper } from "../lib/types.ts";

// 使用独立模拟服务的原始 HTTP 处理器，在进程内转交请求；测试不需要监听端口。
let options:{responses?:string[];fail?:string[];pdf?:string;web?:{title:string;url:string;date:string}[];offline?:string};
let calls:string[];
afterEach(() => mock.restoreAll());
beforeEach(() => {
  options = {};
  calls = [];
  const base = "http://127.0.0.1:4100";
  Object.assign(process.env,{DEEPSEEK_API_KEY:"mock",DEEPSEEK_BASE_URL:base,
    OPENALEX_BASE_URL:base+"/oa",CROSSREF_BASE_URL:base+"/cr",DAILY_LIMIT:"1000",
    PAPER_DATA_DIR:":memory:",TRUST_PROXY:"1",MINUTE_LIMIT:"1000"});
  mock.method(globalThis,"fetch",async (url:URL|string,init:RequestInit) => {
    const u = new URL(url);
    assert.equal(u.origin,base);
    const headers = new Headers(init.headers);
    assert.equal(headers.get("user-agent"),"ArgumentCompiler/1.0");
    calls.push(u.pathname);
    if (options.offline === u.pathname) throw new Error("模拟断线");
    if (options.web && u.pathname === "/v1/tools/search") return Response.json({results:options.web});
    if (u.pathname.includes("/chat/")) {
      assert.equal(JSON.parse(String(init.body)).model,"deepseek-flash");
      assert.equal(headers.get("authorization"),"Bearer mock");
    } else if (u.pathname.includes("/works")) assert.equal(headers.has("authorization"),false);
    const request = {url:u.pathname+u.search,async *[Symbol.asyncIterator]() { if (init.body) yield init.body; }};
    let status = 0;
    let payload = "";
    await mockHandler(options)(request,{writeHead(code:number){status=code;},end(data:string){payload=data;}});
    return new Response(payload,{status});
  });
});
const req = (body:unknown,ip="127.0.0.1") => new Request("http://localhost/api/test",{
  method:"POST",body:JSON.stringify(body),headers:{"x-real-ip":ip,"content-type":"application/json"}
});
const sentence = {id:"s5",text:"骑手都会选择最近的路线。"};
const issue = {sentenceId:"s5",kind:"general",reason:"没有覆盖所有人",direction:"缩小范围",suggestion:"部分骑手可能选择最近的路线。"};
const answer = (...diagnostics:unknown[]) => JSON.stringify({diagnostics});
async function find(exclude:string[] = []) {
  const res = await evidence(req({claim:sentence.text,exclude,pdf:"http://127.0.0.1:9999"}));
  assert.match(res.headers.get("content-type")!,/ndjson/);
  const received:EvidenceEvent[] = [];
  const papers:Paper[] = [];
  await events(res,e => {
    received.push(e);
    if (e.type === "papers") papers.push(...e.papers);
  });
  return {received,papers,steps:received.map(e => e.type === "step" ? e.text : "").join("")};
}
test("四个接口缺密钥返回中文提示，不调用外部服务",async () => {
  delete process.env.DEEPSEEK_API_KEY;
  for (const fn of [compile,cites,evidence,read]) {
    const res = await fn(req({}));
    assert.equal(res.status,503);
    assert.match((await res.json()).error,/本地检查/);
  }
  assert.equal(calls.length,0);
});
test("请求体流式限制、全文上限和每个 IP 的独立额度",async () => {
  assert.equal((await compile(req({context:"x".repeat(530000)}))).status,413);
  assert.equal((await compile(req({sentences:[sentence],context:"x".repeat(60001)}))).status,400);
  assert.equal((await compile(req({sentences:[{...sentence,text:"文".repeat(6001)}]}))).status,400);
  process.env.DAILY_LIMIT = "1";
  for (const [ip,status] of [["192.0.2.1",200],["192.0.2.1",429],["192.0.2.2",200]] as const)
    assert.equal((await compile(req({sentences:[sentence]},ip))).status,status);
});
test("空白和坏 JSON 各重试一次，连续失败不能当作零报错",async () => {
  options.responses = ["  \n ",answer(issue),"{oops",answer(issue),"bad"," "];
  for (let i=0;i<2;i++) {
    const res = await compile(req({sentences:[sentence]}));
    assert.equal((await res.json()).diagnostics[0].kind,"general");
  }
  assert.equal((await compile(req({sentences:[sentence]}))).status,502);
  assert.equal(calls.length,6);
});
test("所有批注都无法对应原句时不当作校阅通过，合法的空结果除外",async()=>{
  options.responses=[answer({...issue,sentenceId:"outside"}),answer({kind:"bad"}),answer()];
  assert.equal((await compile(req({sentences:[sentence]}))).status,502);
  assert.deepEqual(await (await compile(req({sentences:[sentence]}))).json(),{diagnostics:[]});
});
test("不向文献服务发送未填的条目，拒绝重复和无效的编号",async()=>{
  const body={sentences:[{id:"s1",text:"如前文所述[1]。"}],references:["出处待补充","第二条"]};
  for(const referenceNumbers of [[1,1],[1,"2"],[1,2,3],[0,2],{},[3.14,2]]) {
    assert.equal((await cites(req({...body,referenceNumbers}))).status,400);
  }
  const res=await cites(req(body));
  assert.equal((await res.json()).checks[0].status,"placeholder");
  assert.equal(calls.length,0);
});
test("过滤越界、非法种类、同句同类和已有引用的缺证据，只清空不合规的建议句",async () => {
  const cited = {...issue,sentenceId:"s6",suggestion:"部分骑手可能选择最近的路线[1]。"};
  options.responses = [answer(null,issue,issue,{...issue,sentenceId:"else"},{...issue,kind:"citation"},
    {...cited,kind:"missing"},{...issue,kind:"causal",suggestion:"上升了50%。"},
    {...issue,sentenceId:"s6",kind:"concept"},cited)];
  const res = await compile(req({sentences:[sentence,{id:"s6",text:"骑手都会选择最近的路线[1]。"}]}));
  const {diagnostics} = await res.json();
  assert.deepEqual(diagnostics,[
    {...issue,id:"general:s5",state:"open"},
    {...issue,id:"causal:s5",kind:"causal",suggestion:"",state:"open"},
    {...issue,id:"concept:s6",sentenceId:"s6",kind:"concept",suggestion:"",state:"open"},
    {...cited,id:"general:s6",state:"open"}
  ]);
});
test("编译报错按句数封顶，最多 20 条",async () => {
  for (const [length,count] of [[10,5],[50,10],[120,20]]) {
    const sentences = Array.from({length},(_,i)=>({...sentence,id:"s"+i}));
    options.responses = [answer(...sentences.map(s => ({...issue,sentenceId:s.id})))];
    assert.equal((await (await compile(req({sentences}))).json()).diagnostics.length,count);
  }
});
test("限流、无记录、年份不符、悬空标记和命中记录分别处理",async () => {
  const request = () => req({sentences:[{...sentence,text:"观点[1-4]。"}],
    references:["甲. 模拟研究不同的题名[J]. 2020.","乙. 模拟骑手访谈目录[J]. 1990.","丙. 模拟骑手访谈目录[J]. 2020."]});
  const result = await (await cites(request())).json();
  assert.deepEqual(result.checks.map((c:{status:string}) => c.status),["not-found","year-mismatch","found","dangling"]);
  assert.equal(citeDiagnostics(result.checks).length,3);
  options.fail = ["oa","v1"];
  const degraded = await (await cites(request())).json();
  assert.deepEqual(degraded.checks.map((c:{status:string}) => c.status),["skipped","skipped","found","dangling"]);
  assert.deepEqual(citeDiagnostics(degraded.checks).map(d => d.reason.includes("文末没有")), [true]);
  assert.deepEqual(degraded.warnings.sort(),[
    "部分文献来源暂时繁忙，结果可能不全（DeepSeek 搜索）。",
    "部分文献来源暂时繁忙，结果可能不全（OpenAlex）。"
  ]);
  assert.equal(degraded.checks[0].detail,"没能核对，部分文献来源暂时繁忙，请稍后再试。");
});
test("流中来源 429 不影响其他来源，网页只留中文文献平台的论文页",async () => {
  options.fail = ["cr"];
  const {papers,received,steps} = await find();
  assert.match(steps,/部分文献来源暂时繁忙，结果可能不全（Crossref）。/);
  assert.equal(received[0].type,"step");
  assert.equal(received.at(-1)?.type,"done");
  assert.ok(papers.some(p => p.verified && p.relation === "supports"));
  assert.ok(papers.some(p => p.relation === "opposes"));
  const web = papers.filter(p => !p.verified);
  assert.deepEqual(web.map(p => [p.title,p.venue,p.year,p.issue,p.level]),[["模拟 · 网页线索（未收录）","模拟学刊",2020,"1","仅摘要"]]);
  assert.ok(papers.some(p => p.verified && p.level === "仅题录" && p.relation === "unclear"));
});
test("同题名去重，PDF 不可用时保留摘要，继续找排除前批",async () => {
  const {papers,steps} = await find();
  assert.equal(papers.length,new Set(papers.map(p => p.title)).size);
  assert.match(steps,/没能读到全文/);
  assert.ok(papers.some(p => p.hasPdf && p.level === "仅摘要"));
  assert.ok(papers.every(p => p.title.includes("模拟")));
  const keys = papers.map(p => p.key);
  const more = (await find(keys)).papers;
  assert.ok(more.length > 0 && more.every(p => !keys.includes(p.key)));
  assert.equal((await find([...keys,...more.map(p => p.key)])).papers.length,0);
});
test("伪造原句、仅符号都不成立，页码数错时按原句所在页更正，逐字核对忽略全角与空格",async () => {
  const data = {relation:"supports",quote:"ＡＢ 研究。",quotePage:2,reason:"依据"};
  assert.equal(judge(data,["题名","AB研究"]).quotePage,2);
  assert.equal(judge({...data,quotePage:1},["题名","AB研究"]).quotePage,2);
  for (const input of [{...data,quote:"乱编原句"},{...data,quote:"..."}]) {
    const output = judge(input,["题名","AB研究"]);
    assert.equal(output.relation,"unclear");
    assert.equal(output.quote,"");
    assert.equal(output.quotePage,null);
  }
  options.responses = [JSON.stringify({zh:"甲",en:"A",against:"B"}),JSON.stringify({papers:[{index:0,...data}]})];
  const result = (await find()).papers.find(p => p.verified)!;
  assert.equal(result.level,"仅摘要");
  assert.equal(result.relation,"unclear");
  assert.equal(result.quote,"");
});
test("用户 PDF 空白、题名不匹配、正常逐页核对；不使用客户端链接",async () => {
  const body = {claim:"观点",title:"模拟题名",url:"http://localhost",pages:[""]};
  assert.match((await (await read(req(body))).json()).error,/扫描件/);
  assert.equal((await (await read(req({...body,pages:["另一篇论文"]}))).json()).mismatch,true);
  assert.equal(calls.length,0);
  const result = await (await read(req({...body,pages:["模拟题名","模拟全文的逐字原句"]}))).json();
  assert.equal(result.judgment.level,"全文");
  assert.equal(result.judgment.quotePage,2);
  assert.deepEqual(calls,["/chat/completions"]);
});
test("拒绝本机、私网、IPv6 映射、非网页协议和含凭据链接",async () => {
  for (const ip of ["127.0.0.1","10.0.0.1","169.254.169.254","100.64.0.1","172.16.1.1","192.168.1.1","::1","::ffff:127.0.0.1","fc00::1","fe80::2","2001:db8::1"])
    assert.equal(publicIP(ip),false,ip);
  assert.ok(publicIP("8.8.8.8") && publicIP("2606:4700:4700::1111"));
  for (const url of ["http://localhost/a","http://127.1","http://[::ffff:7f00:1]","http://0x7f000001","http://10.0.0.1"])
    await assert.rejects(download(url),/非公网/);
  for (const url of ["file:///etc","data:text/plain,test","javascript:alert(1)","https://a:b@example.org"])
    assert.equal(link(url),"");
});
test("示例第一节 → 五种报错 → 选用、撤证、改一句重编译 → 全文 Word 与 TeX",async () => {
  const doc = buildDoc(blocksFromText(sample));
  const sentences = ranges(doc)[0].sentences;
  const data = {sentences,context:docText(doc),references:doc.references};
  const diagnostics:Diagnostic[] = (await (await compile(req(data))).json()).diagnostics;
  const {checks} = await (await cites(req(data))).json();
  assert.deepEqual(checks.map((c:{status:string}) => c.status),["found","placeholder"]);
  assert.equal(citeDiagnostics(checks)[0].reason.startsWith("[3]"),true);
  const all = [...diagnostics,...citeDiagnostics(checks)];
  assert.deepEqual(new Set(all.map(d => d.kind)),new Set(["citation","missing","concept","causal","general"]));
  const missing = all.find(d => d.kind === "missing")!;
  const paper = (await find()).papers.find(p => p.relation === "supports")!;
  const selected = [{sentenceId:missing.sentenceId,paper,confirmedByUser:false}];
  const supports = supportsOf(doc,selected);
  const status = (keys:string[]) => viewDiagnostics(all,supports,new Set(keys)).find(d => d.id === missing.id)?.state;
  assert.equal(status([]),"resolved");
  assert.equal(status([paper.key]),"open");
  const causal = all.find(d => d.kind === "causal")!;
  const edited = replaceSentence(doc,causal.sentenceId,causal.suggestion);
  const fresh = await (await compile(req({sentences:[{id:causal.sentenceId,text:causal.suggestion}],context:docText(edited)}))).json();
  const merged = mergeCompile(all,fresh.diagnostics,[causal.sentenceId],["missing","concept","causal","general"]);
  assert.equal(merged.find(d => d.id === causal.id)?.state,"resolved");
  assert.ok(merged.some(d => d.kind === "concept" && d.state === "open"));
  const out = manuscript(edited,selected);
  assert.ok(tex(out).includes(causal.suggestion) && tex(out).includes(paper.title) && tex(out).includes("谁能决定停下来"));
  assert.ok((await word(out)).size > 1000);
});

test("PDF 下载每跳重新检查，内网重定向、超大响应和错误魔数一律拒绝",async t => {
  const {default:https} = await import("node:https");
  const {Readable} = await import("node:stream");
  const {EventEmitter} = await import("node:events");
  const replies = [
    {statusCode:302,headers:{location:"http://127.0.0.1/secret"},data:""},
    {statusCode:200,headers:{"content-length":String(16*1024*1024)},data:"%PDF-"},
    {statusCode:200,headers:{},data:"<html>not PDF</html>"},
    {statusCode:200,headers:{},data:"%PDF-1.7"}
  ];
  const get = t.mock.method(https,"get",(config:{hostname:string},cb:(r:unknown)=>void) => {
    assert.equal(config.hostname,"8.8.8.8");
    const reply = replies.shift()!;
    cb(Object.assign(Readable.from([Buffer.from(reply.data)]),reply));
    return new EventEmitter();
  });
  const url = "https://8.8.8.8/test.pdf";
  await assert.rejects(download(url),/非公网/);
  assert.equal(get.mock.callCount(),1);
  await assert.rejects(download(url),/不可用或太大/);
  await assert.rejects(download(url),/无效 PDF/);
  assert.equal(new TextDecoder().decode(await download(url)),"%PDF-1.7");
});

test("新增或删除引用只清空建议句，合法的零报错仍返回空数组",async () => {
  options.responses = [answer({...issue,suggestion:"部分骑手可能选择最近的路线[1]。"}),
    answer(issue),answer()];
  const bodies = [[sentence],[{...sentence,text:"骑手选择最近的路线[1]。"}],[sentence]];
  for (const [i,sentences] of bodies.entries()) {
    const res = await compile(req({sentences}));
    assert.equal(res.status,200);
    assert.deepEqual((await res.json()).diagnostics,i === 2 ? [] : [
      {...issue,id:"general:s5",state:"open",suggestion:""}
    ]);
  }
});

test("证据流以逐块 UTF-8 解码，缺少完成事件时明确报告中断",async () => {
  const source = new TextEncoder().encode('{"type":"step","text":"在读摘要"}\n{"type":"done","note":"完成"}');
  const stream = new ReadableStream({start(controller) {
    for (const byte of source) controller.enqueue(Uint8Array.of(byte));
    controller.close();
  }});
  const received:EvidenceEvent[] = [];
  await events(new Response(stream),event => received.push(event));
  assert.deepEqual(received,[{type:"step",text:"在读摘要"},{type:"done",note:"完成"}]);
  await assert.rejects(events(new Response('{"type":"step","text":"检索中"}\n'),()=>{}),/查找中断/);
});

test("无建议句、空白和新增数字保留报错，理由或方向缺失仍丢弃", async () => {
  for (const suggestion of [undefined, "", "  ", "有 5 人。", "有 ５０ 人。"]) {
    options.responses = [answer(
      {...issue,reason:" ",kind:"concept"}, {...issue,direction:null,kind:"causal"},
      {...issue,suggestion}
    )];
    const res = await compile(req({sentences:[{...sentence,text:"有 15 人。"}]}));
    assert.deepEqual((await res.json()).diagnostics,[{...issue,id:"general:s5",state:"open",suggestion:""}]);
  }
});

const chineseTitle = "模拟平台与数字劳动研究";
async function webCheck(url:string, pageTitle:string, title = chineseTitle) {
  options.web = [{title:pageTitle,url,date:"2026-01-02"}];
  const result = await (await cites(req({sentences:[{id:"s1",text:"原文[1]。"}],
    references:[`甲. ${title}[J]. 1990.`]}))).json();
  assert.equal(result.checks.length,1);
  return result.checks[0];
}
test("三个中文来源及其子域名的同题名页面可核对引用，网页日期不作出版年份", async () => {
  for (const host of ["cnki.net","kns.cnki.net","wanfangdata.com.cn","d.wanfangdata.com.cn","cqvip.com","qikan.cqvip.com"]) {
    const check = await webCheck("https://"+host+"/article",chineseTitle);
    assert.equal(check.status,"found",host);
    assert.equal(check.detail,"文献库未收录，但在知网等网站找到同名页面。");
    assert.deepEqual(citeDiagnostics([check]),[]);
  }
  const tagged = await webCheck("https://kns.cnki.net/article",chineseTitle+" - 中国知网");
  assert.equal(tagged.status,"found");
});
test("不信任伪装域名、路径、相似题名，同名网页不能覆盖数据库的年份冲突",async () => {
  for (const host of ["notcnki.net","wanfangdata.com.cn.example.org","cqvip.com.evil.org","example.org/cnki.net"]) {
    const check = await webCheck("https://"+host,chineseTitle);
    assert.equal(check.status,"not-found",host);
    assert.equal(citeDiagnostics([check]).length,1);
  }
  assert.equal((await webCheck("https://kns.cnki.net/",chineseTitle+"续篇")).status,"not-found");
  assert.equal((await webCheck("https://wap.cnki.net/",chineseTitle+"-模拟学刊2026年02期-手机知网")).status,"found");
  const title = "模拟骑手访谈目录";
  const mismatch = await webCheck("https://qikan.cqvip.com/",title,title);
  assert.equal(mismatch.status,"year-mismatch");
  assert.match(mismatch.detail,/2020/);
});
test("文献来源断线时提示结果可能不全，其他来源继续返回", async () => {
  options.offline = "/oa/works";
  const {steps,papers} = await find();
  assert.match(steps,/部分文献来源暂时无法连接，结果可能不全（OpenAlex）。/);
  assert.ok(papers.some(p => p.verified));
});
test("PDF 允许 20 万字，只有阅读接口的请求体上限提高到 1 MiB", async () => {
  const title = "模拟题名";
  const payload = (n:number) => ({claim:"论断",title,pages:[title+"文".repeat(n-title.length)]});
  const body = payload(200000);
  assert.ok(Buffer.byteLength(JSON.stringify(body)) > 512*1024);
  const accepted = await read(req(body));
  assert.equal(accepted.status,200);
  assert.equal((await accepted.json()).judgment.level,"全文");
  const tooLong = await read(req(payload(200001)));
  assert.equal(tooLong.status,400);
  assert.match((await tooLong.json()).error,/120 页、20 万字/);
  assert.equal((await read(req({pages:["x".repeat(1024*1024)]}))).status,413);
  for (const fn of [compile,cites,evidence]) assert.equal((await fn(req(body))).status,413);
  assert.deepEqual(calls,["/chat/completions"]);
});

test("fake-ip 仅显式开启时放行域名解析结果，逐跳拒绝 IP 字面量、混合私网和其他内网",async t => {
  const {default:dns} = await import("node:dns/promises");
  const {default:https} = await import("node:https");
  const {Readable} = await import("node:stream");
  const {EventEmitter} = await import("node:events");
  const saved = process.env.ALLOW_FAKE_IP;
  t.after(() => {
    if (saved === undefined) delete process.env.ALLOW_FAKE_IP;
    else process.env.ALLOW_FAKE_IP = saved;
  });
  let ips = ["198.18.0.1"];
  const lookup = t.mock.method(dns,"lookup",async () => ips.map(address => ({address,family:4})));
  let redirect = "";
  const get = t.mock.method(https,"get",(config:{hostname:string;servername:string},cb:(r:unknown)=>void) => {
    assert.equal(config.hostname,ips[0]);
    assert.equal(config.servername,"paper.example.org");
    cb(Object.assign(Readable.from([Buffer.from("%PDF-1.7")]),{
      statusCode:redirect ? 302 : 200, headers:redirect ? {location:redirect} : {}
    }));
    return new EventEmitter();
  });
  const url = "https://paper.example.org/article.pdf";
  delete process.env.ALLOW_FAKE_IP;
  await assert.rejects(download(url),/非公网/);
  process.env.ALLOW_FAKE_IP = "0";
  await assert.rejects(download(url),/非公网/);
  assert.equal(get.mock.callCount(),0);
  process.env.ALLOW_FAKE_IP = "1";
  for (const ip of ["198.18.0.1","198.19.255.254"]) {
    ips = [ip];
    assert.equal(publicIP(ip),false);
    assert.equal(new TextDecoder().decode(await download(url)),"%PDF-1.7");
    await assert.rejects(download("https://"+ip+"/x"),/非公网/);
  }
  assert.equal(lookup.mock.callCount(),4);
  for (const blocked of ["127.0.0.1","10.0.0.1","172.16.0.1","169.254.169.254","192.168.1.1","::1"]) {
    ips = ["198.18.0.1",blocked];
    await assert.rejects(download(url),/非公网/);
  }
  assert.equal(get.mock.callCount(),2);
  ips = ["198.18.0.1"];
  redirect = "https://198.18.0.1/redirect";
  await assert.rejects(download(url),/非公网/);
  assert.equal(get.mock.callCount(),3);
});

test("从知网、维普的真实页面格式里取出题名、刊名、年份、期号和摘要",() => {
  const cnki = siteRecord("她力量的回归：返乡直播创业女性的在地嵌入和身份协商-中华女子学院学报2024年03期-手机知网",
    "她力量的回归：返乡直播创业女性的在地嵌入和身份协商\n电商直播创业的返乡女性创造乡村经济。\n中华女子学院学报\n2024年03期");
  assert.deepEqual(cnki,{title:"她力量的回归：返乡直播创业女性的在地嵌入和身份协商",venue:"中华女子学院学报",year:2024,issue:"3",pages:"",abstract:"电商直播创业的返乡女性创造乡村经济。"});
  const vip = siteRecord("乡村女性民宿主身份构建过程研究——以神农架为例",
    "# 乡村女性民宿主身份构建过程研究——以神农架为例\n出处：《人文地理》2026年第3期36-45,共10页\n摘要：越来越多的女性选择扎根乡村。");
  assert.deepEqual(vip,{title:"乡村女性民宿主身份构建过程研究——以神农架为例",venue:"人文地理",year:2026,issue:"3",pages:"36-45",abstract:"越来越多的女性选择扎根乡村。"});
  assert.equal(siteRecord("返乡创业敲开幸福门-长春日报-知网阅读","正文快照\n来源报纸\n长春日报\n2026年01月08日").venue,"");
});
test("建议句明显变短时清空，避免接受后丢内容",async () => {
  const text = "研究以关键词检索和滚雪球抽样获取文本，覆盖多个平台，最终筛选出典型文本作为分析对象。";
  options.responses = [answer({...issue,suggestion:"样本有限，需谨慎看待。"})];
  const {diagnostics} = await (await compile(req({sentences:[{...sentence,text}]}))).json();
  assert.equal(diagnostics.length,1);
  assert.equal(diagnostics[0].suggestion,"");
});
test("建议句遗漏原文数字时保留报错但不允许直接替换",async()=>{
  options.responses=[answer({...issue,suggestion:"样本中的受访者均选择最近的路线。"})];
  const result=await compile(req({sentences:[{...sentence,text:"15名受访者均选择最近的路线。"}]}));
  assert.equal((await result.json()).diagnostics[0].suggestion,"");
});
