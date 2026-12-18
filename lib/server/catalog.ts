import { providerFilters, type PublicationFilter } from "../publications.ts";
import { norm } from "../text.ts";
import { chineseNames, splitName } from "../gbt.ts";
import type { Paper } from "../types.ts";
import { ensureActive, str, object, Notice, type Data } from "./api.ts";
import { deepBase, post, remote } from "./remote.ts";
import { siteOf, siteRecord } from "../sites.ts";

export type RecordHit = { paper: Paper; pdf: string; text?: string };
export type Source = "OpenAlex" | "Crossref" | "DeepSeek";
export function link(value: unknown) {
  try {
    const u = new URL(str(value));
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href;
  } catch {}
  return "";
}
function inverted(index: unknown) {
  if (!object(index)) return "";
  const words: string[] = [];
  for (const [word, positions] of Object.entries(index)) {
    if (Array.isArray(positions)) for (const pos of positions)
      if (Number.isInteger(pos) && pos >= 0 && pos < 30000) words[pos] = word;
  }
  return words.join(" ").trim();
}
const field = (v: unknown) => typeof v === "number" ? String(v) : str(v);
const first = (v: unknown) => str(Array.isArray(v) ? v[0] : v);
const nested = (v: unknown): Data => object(v) ? v : {};
const plain = (s: string) => s.replace(/<[^>]*>/g,"").replaceAll("&amp;", "&").trim();

function record(row: Data, source: Source): RecordHit | null {
  const oa = source === "OpenAlex";
  const web = source === "DeepSeek";
  const summary = str(row.summary) || str(row.snippet);
  const site = web && siteOf(str(row.url)) ? siteRecord(plain(str(row.title)), summary) : null;
  const title = site?.title ?? plain(first(row.title) || str(row.title) || str(row.display_name));
  if (!norm(title)) return null;
  const doi = web ? "" : str(row.DOI || row.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").toLowerCase();
  const location = nested(row.primary_location);
  const b = nested(row.biblio);
  const date = nested(row.issued || row.published || row["published-print"] || row["published-online"])["date-parts"];
  const year = Number(row.publication_year || (Array.isArray(date) && date[0]?.[0]) || str(row.date).match(/(?:19|20)\d{2}/)?.[0]) || null;
  const people = oa ? row.authorships : row.author;
  const authors = Array.isArray(people) ? people.filter(object).flatMap(a => {
    // 论文上原本写的名字最准，数据库归并后的名字可能是另一个人。
    const raw = str(a.raw_author_name);
    const name = /[一-鿿]/.test(raw) ? raw : str(nested(a.author).display_name || a.name);
    if (a.family) return [{ family: str(a.family), given: str(a.given) }];
    return /[一-鿿]/.test(name) ? chineseNames(name) : [splitName(name)];
  }).filter(a => a.family) : [];
  const pdf = oa ? link(nested(row.best_oa_location).pdf_url) : "";
  const url = link(row.URL || row.url || location.landing_page_url || row.id) || (doi ? link("https://doi.org/" + doi) : "");
  if (web && !url) return null;
  const sourceType=str(nested(location.source).type);
  const type=oa && row.type==="article" && sourceType==="conference" ? "conference-paper" :
    !oa && row.type==="posted-content" && row.subtype && row.subtype!=="preprint" ? "other" : str(row.type);
  const paper: Paper = {
    key: doi || norm(title), title, authors, year, doi, url,
    type, venue: oa ? str(nested(location.source).display_name) : first(row["container-title"]),
    volume: field(b.volume || row.volume), issue: field(b.issue || row.issue),
    pages: field(row.page) || [...new Set([field(b.first_page),field(b.last_page)].filter(Boolean))].join("-"),
    abstract: web ? "" : oa ? inverted(row.abstract_inverted_index) : plain(str(row.abstract)),
    verified: !web, level: "仅题录", relation: "unclear", reason: "可能相关，需要自己读",
    quote: "", quotePage: null, hasPdf: !!pdf
  };
  // 网页自带的日期不是出版年份，只认平台写明的刊名、年份和期号。
  if (web) Object.assign(paper, site ?? { year: null });
  return { paper, pdf, ...(web && { text: plain(str(row.title) + "\n" + summary) }) };
}

export async function query(source: Source, term: string, count = 8, filters:PublicationFilter={}): Promise<RecordHit[]> {
  let rows;
  if (source === "DeepSeek") {
    rows = (await remote(deepBase() + "/v1/tools/search",
      post({ query: Array.from(term).slice(0,128).join(""), count }))).results;
  } else {
    const oa = source === "OpenAlex";
    const base = oa ? process.env.OPENALEX_BASE_URL || "https://api.openalex.org"
      : process.env.CROSSREF_BASE_URL || "https://api.crossref.org";
    const url = new URL(base.replace(/\/+$/, "") + "/works");
    if (oa) {
      url.searchParams.set("search", term);
      url.searchParams.set("per-page", String(count));
      url.searchParams.set("select","id,doi,title,publication_year,authorships,primary_location,best_oa_location,biblio,abstract_inverted_index,type");
      if (process.env.OPENALEX_API_KEY) url.searchParams.set("api_key", process.env.OPENALEX_API_KEY);
    } else {
      url.searchParams.set("query.bibliographic", term);
      url.searchParams.set("rows", String(count));
    }
    const filter=providerFilters(oa,filters);
    if(filter)url.searchParams.set("filter",filter);
    const data = await remote(url);
    rows = oa ? data.results : nested(data.message).items;
  }
  if (!Array.isArray(rows)) throw new Error();
  const hits = rows.slice(0, count).filter(object).map(r => record(r, source)).filter(x => x !== null);
  if (rows.length && !hits.length) throw new Error();
  return hits;
}

export function lookup(report: (message: string) => void, filters:PublicationFilter={}) {
  const blocked = new Set<Source>();
  let line: Promise<unknown> = Promise.resolve();
  // Crossref 匿名并发很容易被限流，同一次请求里排队查。限流先等一下再试一次。
  function run(source: Source, term: string, count?: number): Promise<RecordHit[]> {
    const once = () => query(source, term, count, filters);
    const twice = () => once().catch(async e => {
      if (!(e instanceof Notice) || e.status !== 429 || e.retryAfter) throw e;
      await new Promise(done => setTimeout(done, 1200));
      return once();
    });
    if (source !== "Crossref") return twice();
    const turn = line.then(() => { if (blocked.has(source)) throw new Error(); return twice(); });
    line = turn.catch(() => {});
    return turn;
  }
  return async (source: Source, term: string, count?: number) => {
    if (blocked.has(source)) return null;
    try { return await run(source, term, count); }
    catch (e) {
      ensureActive();
      if (source==="DeepSeek" && e instanceof Notice && e.status===503) throw e;
      const reason = e instanceof Notice && e.status === 429 ? "暂时繁忙" : "暂时无法连接";
      if (!blocked.has(source)) report(`部分文献来源${reason}，结果可能不全（${source === "DeepSeek" ? "DeepSeek 搜索" : source}）。`);
      blocked.add(source);
      return null;
    }
  };
}

export async function pool<T,R>(items: T[], concurrency: number, run: (item:T) => Promise<R>) {
  const results: R[] = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency,items.length) }, async () => {
    while (cursor < items.length) {
      ensureActive();
      const i = cursor++;
      results[i] = await run(items[i]);
    }
  }));
  return results;
}
