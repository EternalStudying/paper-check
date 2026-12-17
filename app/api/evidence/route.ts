import type { EvidenceEvent, Paper } from "../../../lib/types.ts";
import { norm } from "../../../lib/text.ts";
import { pdfPages } from "../../../lib/pdf.ts";
import { endpoint, ensureActive, Notice, object, str, withCancellation } from "../../../lib/server/api.ts";
import { ask } from "../../../lib/server/remote.ts";
import { claimOf, judge, rank, read } from "../../../lib/server/reading.ts";
import { lookup, pool, type RecordHit } from "../../../lib/server/catalog.ts";
import { download } from "../../../lib/server/download.ts";
import { siteOf, siteQuery } from "../../../lib/sites.ts";

type Emit = (event: EvidenceEvent) => void;

function unique(hits:RecordHit[], excluded:Set<string>) {
  const result: RecordHit[] = [];
  for (const h of hits) {
    const p = h.paper;
    if (excluded.has(p.key) || excluded.has(norm(p.title))) continue;
    const old = result.find(x => x.paper.key === p.key || norm(x.paper.title) === norm(p.title));
    if (!old) { result.push(h); continue; }
    if (!old.paper.verified && p.verified) Object.assign(old,h);
    if (p.verified && old.paper.verified) {
      old.pdf ||= h.pdf;
      old.paper.hasPdf = !!old.pdf;
      old.paper.abstract ||= p.abstract;
      if (!old.paper.doi && p.doi) old.paper.key = old.paper.doi = p.doi;
    }
  }
  return result;
}

async function evidence(claim:string, exclude:string[], emit:Emit) {
  const step = (text:string) => emit({type:"step",text});
  const search = lookup(step);
  step("正在把论断改写为中英文检索词，同时寻找反面证据…");
  const terms = await ask("terms", `提炼学术检索词，继续找时换同义词和角度，避开 exclude 中的文献。每组 2 到 4 个词，用空格隔开，不超过 100 字，不写整句。
zh 中文核心词，zh2 换一组中文同义词或上位概念，en 英文核心词，against 能找到相反结论的英文词。
格式 {"zh":"劳动时间 外卖骑手","zh2":"平台劳动 时间控制","en":"working hours delivery riders","against":"rider autonomy flexible schedule"}`,
    {claim,exclude:exclude.slice(-40)}, d => ["zh","en","against"].every(k => !!str(d[k]) && str(d[k]).length <= 128) && str(d.zh2).length<=128);
  const [zh,zh2,en,against] = [terms.zh,terms.zh2,terms.en,terms.against].map(str);
  step(`正在查文献库和知网、维普、万方…`);
  const remaining = new Set(exclude);
  const words = (...list:string[]) => [...new Set(list.filter(Boolean))];
  const groups = await Promise.all([
    pool(words(zh,en,against,zh2),2,t => search("OpenAlex",t)),
    pool(words(en,zh),1,t => search("Crossref",t)),
    pool(words(zh,zh2),2,t => search("DeepSeek",Array.from(t).slice(0,60).join("") + " " + siteQuery,10))
  ]);
  // 网页只留中文文献平台上写明刊名和年份的论文页，新闻、报纸和检索页不要。
  const hits = unique(groups.flat(2).filter(x => x !== null && (x.paper.verified ||
    (!!siteOf(x.paper.url) && !!x.paper.venue && !!x.paper.year && !/(?:学报|期刊|杂志)$/.test(x.paper.title)))) as RecordHit[],remaining);
  step("正在按题名去重，核对网页里的候选文献…");
  await pool(hits.filter(h => !h.paper.verified).slice(0,4), 4, async h => {
    const records = await search("OpenAlex",h.paper.title.slice(0,300),4);
    const match = records?.find(r => norm(r.paper.title) === norm(h.paper.title));
    if (match) Object.assign(h,{...match,paper:{...match.paper,abstract:match.paper.abstract || h.paper.abstract}});
  });
  const candidates = unique(hits,remaining).sort((a,b) => Number(!!b.paper.abstract)-Number(!!a.paper.abstract));
  const shortlist: RecordHit[] = [];
  let budget = 60000;
  for (const h of candidates) {
    if (shortlist.length >= 40 || h.paper.title.length > 1000) continue;
    if (h.paper.abstract.length > budget) h.paper.abstract = "";
    budget -= h.paper.abstract.length;
    shortlist.push(h);
  }
  const selected: RecordHit[] = [];
  const add = (hit:RecordHit) => {
    const same = selected.filter(h => h.paper.verified === hit.paper.verified).length;
    if (same < (hit.paper.verified ? 10 : 6)) selected.push(hit);
  };
  if (shortlist.length) {
    step("正在读摘要，比较支持和反对的依据…");
    try {
      const ranked = await rank(claim,shortlist.map(h => h.paper));
      for (const entry of ranked) {
        if (!object(entry) || typeof entry.index !== "number") continue;
        const hit = shortlist[entry.index];
        if (!hit || selected.includes(hit)) continue;
        if (hit.paper.abstract) Object.assign(hit.paper,judge(entry,hit.paper.abstract,claim));
        add(hit);
      }
    } catch {
      ensureActive();
      step("摘要筛选暂时失败，先列出查到的文献，请自行阅读。");
      shortlist.forEach(add);
    }
  }
  const display = (paper:Paper) => ({...paper,abstract:""});
  if (selected.length) emit({type:"papers",papers:selected.map(h => display(h.paper))});
  // 出版社常拦截下载，一篇失败就换下一篇，读成 3 篇为止。
  const open = selected.filter(h => h.pdf).slice(0,7);
  if (open.length) step("正在逐页读开放 PDF，核对原句与页码…");
  let done = 0;
  let failed = 0;
  await pool(open, 3, async ({paper,pdf}) => {
    if (done >= 3) return;
    try {
      const pages = await pdfPages(await download(pdf));
      if (done >= 3) return;
      const result = await read(claim,paper.title,pages);
      if (!result.judgment) { failed++; return; }
      done++;
      // 全文里没找到能逐字对上的原句时，保留摘要阶段已经核对过的判断。
      if (!result.judgment.quote && paper.quote) return;
      emit({type:"paper",paper:{...display(paper),...result.judgment}});
    } catch { ensureActive();failed++; }
  });
  if (failed && done < 3) step(`有 ${failed} 篇没能读到全文，保留按摘要的判断。可自行上传 PDF。`);
  const verified = selected.filter(h => h.paper.verified).length;
  emit({type:"done",note:selected.length
    ? `本批已核实 ${verified} 篇，未核实 ${selected.length - verified} 篇。核实只代表查到记录。`
    : "这次没有找到新的文献。可以继续找，或稍后再试。"});
}

export const POST = endpoint(async data => {
  const claim = claimOf(data);
  const exclude = Array.isArray(data.exclude) ? data.exclude.map(str).filter(Boolean) : [];
  if (exclude.length > 600 || exclude.some(k=>k.length>1200)) throw new Notice("已查看的文献太多，请换一个论断。");
  const stop=new AbortController();
  let closed = false;
  const stream = new ReadableStream({
    async start(controller) {
      const emit:Emit = event => {
        if (!closed) controller.enqueue(new TextEncoder().encode(JSON.stringify(event) + "\n"));
      };
      try { await withCancellation(stop.signal,()=>evidence(claim,exclude,emit)); }
      catch (e) { emit({ type:"error", message:e instanceof Notice ? e.message : "找证据中断，请稍后重试。" }); }
      finally { if (!closed) controller.close(); }
    },
    cancel() { closed = true;stop.abort(); }
  });
  return new Response(stream, {headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"no-store","X-Accel-Buffering":"no"}});
});
