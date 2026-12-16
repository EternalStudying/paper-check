import { endpoint, required, Notice } from "../../../lib/server/api.ts";
import { lookup } from "../../../lib/server/catalog.ts";
import { norm } from "../../../lib/text.ts";

// 用户主动提交检索词。无需模型，只显示题录，禁止直接推断支持关系。
export const POST = endpoint(async data => {
  const term = required(data.term,120,"请输入 2 至 120 字的检索词。");
  if (norm(term).length < 2) throw new Notice("检索词太短");
  const warnings:string[] = [];
  const search = lookup(m => warnings.push(m));
  const groups = await Promise.all([search("Crossref",term,6),search("OpenAlex",term,6)]);
  const seen = new Set<string>();
  const papers = [];
  for (const hit of groups.flat()) {
    if (!hit) continue;
    const p = hit.paper;
    const key = norm(p.title);
    if (!p.url || seen.has(p.key) || seen.has(key)) continue;
    seen.add(key);
    seen.add(p.key);
    papers.push({...p,abstract:""});
  }
  return {papers,warnings};
}, 4096, false);
