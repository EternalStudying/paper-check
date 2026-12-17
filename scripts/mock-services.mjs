import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

// 两条原样的题录来自任务提供的示例，只用于标题核对。其余虚构文献一律显式标注模拟。
const supplied = new Map([
  ["“算法逻辑”下的数字劳动:一项对平台经济下外卖送餐员的研究",2019],
  ["Platform labor: on the gendered and racialized exploitation of low-income service work in the ‘on-demand’ economy",2017]
]);
const issues = [
  ["配送倒计时改变了", "missing", "句子断言倒计时改变了路线选择，却没有提供依据。", "找一篇记录骑手路线选择的研究。","配送倒计时可能影响部分骑手的路线选择。"],
  ["直接导致", "causal", "同时出现的着急和违规，不能证明前者导致后者。","先说明可能的联系，保留其他解释。","等餐时间较长时，骑手的急切感可能与交通违规有关。"],
  ["全国所有", "general", "一家店的观察无法代表全国骑手。","把范围限定在观察到的人。","从这家店门口几名骑手的经历来看，他们可能比较看重准时送达。"],
  ["体现了时间正义", "concept", "读者还不知道怎样判断时间正义。","把抽象概念换成可观察的选择。","这里讨论的是骑手能否自行安排时间。"]
];
function chat({messages}) {
  const task = messages[0].content.split(" ")[1].split("。")[0];
  const input = JSON.parse(messages[1].content);
  if (task === "compile") return { diagnostics:input.sentences.flatMap(({id,text}) =>
    issues.filter(([phrase]) => text.includes(phrase)).map(([,kind,reason,direction,suggestion]) =>
      ({sentenceId:id,kind,reason,direction,suggestion}))) };
  if (task === "terms" && input.exclude.length)
    return {zh:"配送时限",en:"delivery deadlines",against:"delivery deadlines counterexamples"};
  if (task === "terms") return {zh:"骑手路线",en:"courier routes",against:"no impact on routes"};
  if (task === "rank") return {papers:input.papers.map(({abstract},index) => ({
    index,relation:abstract.includes("无关")?"opposes":abstract?"supports":"unclear",
    quote:abstract,reason:"模拟判断，请勿用于正式论文。"
  }))};
  if (task === "read") {
    const page = input.pages.find(p => p.text.trim().length > 5);
    return {quote:page?.text.slice(0,100),quotePage:page?.page,relation:"supports",reason:"模拟全文判断，请自行复核。"};
  }
  return {};
}

export function mockHandler(options = {}) {
  return async (req,res) => {
    const url = new URL(req.url,"http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const send = (data,status=200) => {
      res.writeHead(status,{"Content-Type":"application/json"});
      res.end(JSON.stringify(data));
    };
    const source = url.pathname.split("/")[1];
    if (options.fail?.includes(source)) return send({retryAfter:30},429);
    if (url.pathname.endsWith("/chat/completions")) {
      const content = options.responses?.shift() ?? JSON.stringify(chat(body));
      return send({choices:[{message:{content}}]});
    }
    if (url.pathname.endsWith("/tools/search")) {
      return send({results:[{title:"模拟 · 网页线索（未收录）-模拟学刊2020年01期-手机知网",url:"https://wap.cnki.net/mock",summary:"模拟 · 网页线索（未收录）\n模拟页面提到骑手的路线安排。\n模拟学刊\n2020年01期"},
        {title:"模拟新闻",url:"https://example.org/news",summary:"模拟新闻"}]});
    }
    const term = url.searchParams.get("search") || url.searchParams.get("query.bibliographic") || "";
    const entries = /时间控制|time control/i.test(term) ? ["模拟 · 时间控制与平台劳动"] : /配送时限|delivery deadlines/.test(term)
      ? ["模拟 · 时限下的路径规划","模拟 · 不同配送区域的比较"]
      : ["模拟 · 配送倒计时与路线选择","模拟 · 路线选择的不同解释","模拟 · 骑手访谈目录","模拟 · 城市送餐时间"];
    if (supplied.has(term)) {
      if (source === "oa") return send({results:[{title:term,publication_year:supplied.get(term)}]});
      return send({message:{items:[{title:[term],issued:{"date-parts":[[supplied.get(term)]]}}]}});
    }
    const records = entries.map((title,index) => ({
      title,year:2020,
      abstract:["模拟访谈发现倒计时会影响骑手选择路线。","模拟观察显示部分骑手的路线与倒计时无关。","","模拟样本的路线会随倒计时改变。"][index] || ""
    }));
    if (source === "oa") return send({results:records.map(({title,year,abstract},i) => ({
      title,publication_year:year,authorships:[{author:{display_name:"模拟作者"}}],type:"article",
      primary_location:{source:{display_name:"模拟学刊"},landing_page_url:"https://example.org/mock/"+i},
      abstract_inverted_index:abstract ? {[abstract]:[0]} : null,
      best_oa_location:i===0 ? {pdf_url:options.pdf || "http://127.0.0.1/unavailable.pdf"} : null
    }))});
    if (source === "cr") return send({message:{items:records.map(({title,year,abstract},i) => ({
      title:[title],issued:{"date-parts":[[year]]},abstract,author:[{family:"模拟作者"}],
      "container-title":["模拟学刊"],type:"journal-article",URL:"https://example.org/mock/"+i
    }))}});
    send({},404);
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.MOCK_PORT || 4100);
  createServer(mockHandler()).listen(port,"127.0.0.1",() => {
    console.log(`模拟服务已启动。另开终端运行：
DEEPSEEK_API_KEY=mock DEEPSEEK_BASE_URL=http://127.0.0.1:${port} OPENALEX_BASE_URL=http://127.0.0.1:${port}/oa CROSSREF_BASE_URL=http://127.0.0.1:${port}/cr npm run dev`);
  });
}
