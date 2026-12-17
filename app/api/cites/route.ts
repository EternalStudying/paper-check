import { findMarkers, matchReference, referenceTitle, placeholderReference } from "../../../lib/cites.ts";
import { LIMITS } from "../../../lib/limits.ts";
import { endpoint, Notice, scope, str } from "../../../lib/server/api.ts";
import { lookup, pool } from "../../../lib/server/catalog.ts";
import { siteOf, siteQuery } from "../../../lib/sites.ts";
import { norm } from "../../../lib/text.ts";
import type { CiteCheck } from "../../../lib/types.ts";

type Result = Pick<CiteCheck,"status"|"detail">;
const skipped: Result = { status:"skipped", detail:"没能核对，部分文献来源暂时繁忙，请稍后再试。" };

export const POST = endpoint(async data => {
  const sentences = scope(data);
  if (!Array.isArray(data.references) || data.references.length>2000 || data.references.some(r => !str(r))) throw new Notice("请检查文末参考文献格式。");
  const refs = data.references.map(str);
  if (refs.join("\n").length>LIMITS.context) throw new Notice("文末参考文献超过 6 万字。");
  const numbers = data.referenceNumbers;
  if (numbers!==undefined && (!Array.isArray(numbers) || numbers.length!==refs.length ||
      numbers.some(n=>!Number.isInteger(n) || n<1 || n>9999) || new Set(numbers).size!==numbers.length))
    throw new Notice("参考文献编号应为不重复的正整数，请检查文末条目。");
  const warnings: string[] = [];
  const search = lookup(message => warnings.push(message));
  async function check(ref: string): Promise<Result> {
    if (placeholderReference(ref)) return {status:"placeholder",detail:"这条引用尚未补全。"};
    const title = referenceTitle(ref);
    if (title.length > 500) return { status:"skipped", detail:"没能核对，条目过长，请检查文献是否分行。" };
    const known = {status:"found",detail:"文献数据库有对应记录。"} as const;
    const open = await search("OpenAlex", title);
    let match = matchReference(ref, open?.map(x => x.paper) ?? []);
    if (match?.status === "found") return known;
    let web: Awaited<ReturnType<typeof search>> | undefined;
    if (!match && /[一-鿿]/.test(title)) {
      // 只核对来源和题名，网页日期不能当作出版年份。题名够长时，平台页面正文里逐字出现也算。
      const key = norm(title);
      // 只搜题名常漏掉老文章，再带上作者和刊名搜一次。
      const full = ref.replace(/[[［【][^\]］】]*[\]］】]/g, " ").replace(/[,，]?\s*(?:19|20)\d{2}[\s\S]*$/, "").replace(/[.．。,，]/g, " ");
      for (const term of [title + " " + siteQuery, full]) {
        web = await search("DeepSeek", term, 10);
        if (!web) break;
        if (web.some(({paper,text}) => siteOf(paper.url) && (matchReference(ref,[{title:paper.title,year:null}]) ||
          (key.length >= 10 && norm(text ?? "").split(key).length > 1 && !norm(paper.title).includes(key)))))
          return {status:"found",detail:"文献库未收录，但在知网等网站找到同名页面。"};
      }
    }
    const cross = await search("Crossref", title);
    match = matchReference(ref, [...open ?? [], ...cross ?? []].map(x => x.paper));
    if (match?.status === "found") return known;
    // 中文文献主要靠知网等平台核对，OpenAlex 收录很少，它不可用时仍能下结论。
    if (!cross || web === null || (!open && (match || !web))) return skipped;
    if (match) return {status:"year-mismatch",detail:`数据库年份为 ${match.hit.year}，与条目不符，请核对版本。`};
    return {status:"not-found",detail:"没查到对应记录，可能是数据库未收录，不等于造假。"};
  }
  const pending: {sentenceId: string; marker:string; index:number}[] = [];
  for (const s of sentences) for (const marker of findMarkers(s.text,refs,numbers)) {
    for (const index of [...marker.refs, ...(marker.dangling ? [-1] : [])])
      pending.push({sentenceId:s.id,marker:marker.raw,index});
    if (pending.length > 500) throw new Notice("引用太多，请分段放入，每次最多核对 500 处标记。");
  }
  const indexes = [...new Set(pending.map(p => p.index).filter(i => i >= 0))];
  if (indexes.length > 40) throw new Notice("本节引用超过 40 篇，请分成更小的节再编译。");
  const results = await pool(indexes, 3, i => check(refs[i]));
  const checks: CiteCheck[] = pending.map(({sentenceId,marker,index}) => ({
    sentenceId, marker, reference:refs[index] ?? null,
    ...(index < 0 ? {status:"dangling" as const,detail:"文末没有对应条目，请补全或更正标记。"} : results[indexes.indexOf(index)])
  }));
  return { checks, warnings };
});
