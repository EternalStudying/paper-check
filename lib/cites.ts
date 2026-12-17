import type { Paper } from "./types.ts";
import { norm } from "./text.ts";
import { splitName } from "./gbt.ts";

export const placeholderReference = (ref:string) => /（虚构）|\(虚构\)|虚构作者|不存在的|待补充|待核实|待填写/.test(ref);

export type Marker = { raw: string; refs: number[]; dangling: boolean };

/** 找出一句话里的引用标记，并对应到文末条目（下标从 0 开始） */
export function findMarkers(sentence: string, references: string[], numbers?: number[]): Marker[] {
  const out: Marker[] = [];
  for (const m of sentence.matchAll(/[[［【]\s*(\d{1,4}(?:\s*[-–—~,，、]\s*\d{1,4})*)\s*[\]］】]/g)) {
    const nums: number[] = [];
    for (const part of m[1].split(/[,，、]/)) {
      const [a, b] = part.split(/[-–—~]/).map((x) => parseInt(x, 10));
      if (b !== undefined && (b < a || b - a > 500)) nums.push(0);
      else for (let k = a; k <= (b ?? a); k++) nums.push(k);
    }
    const hit = nums.map(k => numbers ? numbers.indexOf(k) : k - 1).filter(i => i >= 0 && i < references.length);
    out.push({ raw: m[0], refs: [...new Set(hit)], dangling: hit.length < nums.length });
  }
  const byNameYear = (name: string, year: string) => {
    const clean = name.replace(/\s*(?:et al\.?|等人?|and .*|& .*|和.*|、.*)$/i, "").trim();
    return references.findIndex((r) => {
      if (!r.includes(year)) return false;
      const key = norm(clean);
      if (/[一-鿿]/.test(clean)) {
        for (let len = Math.min(4, key.length); len >= 2; len--) if (norm(r).includes(key.slice(-len))) return true;
        return false;
      }
      return key.length >= 2 && norm(r).includes(key);
    });
  };
  for (const m of sentence.matchAll(/[（(]([^（()）]{2,120})[）)]/g)) {
    for (const part of m[1].split(/[;；]/)) {
      const ny = /^\s*([^\d,，]{2,60}?)[,，\s]+((?:19|20)\d{2})[a-z]?(?:[:：,，].*)?\s*$/.exec(part);
      if (!ny) continue;
      const i = byNameYear(ny[1], ny[2]);
      out.push({ raw: `（${part.trim()}）`, refs: i >= 0 ? [i] : [], dangling: i < 0 });
    }
  }
  // 叙述式标记容易与普通年份混淆。没有文末匹配时只标出带引述动词的写法。
  for (const m of sentence.matchAll(/([一-鿿]{2,4}|[A-Z][A-Za-z'’-]+(?: et al\.?)?)\s*[（(]((?:19|20)\d{2})[a-z]?[）)]/g)) {
    const i = byNameYear(m[1], m[2]);
    if (i >= 0) out.push({ raw: m[0], refs: [i], dangling: false });
    else if (/^\s*(?:认为|指出|发现|提出|强调|的研究|argue|suggest|found|show)/i.test(sentence.slice(m.index + m[0].length)))
      out.push({raw:m[0],refs:[],dangling:true});
  }
  return out;
}

/** 从一条参考文献里取出题名，取不到就返回整条 */
export function referenceTitle(ref: string): string {
  ref = ref.replace(/^[[［【]\s*\d+\s*[\]］】]\s*/, "");
  const tagged = /^(.*?)\s*[[［【](?:J|M|D|C|N|R|S|P|G|EB|DB|CP|A|Z)(?:\/OL)?[\]］】]/i.exec(ref);
  if (tagged) {
    const head = tagged[1];
    const parts = head.split(/[.．。]\s*/).filter((x) => x.trim());
    const last = parts[parts.length - 1]?.trim() ?? "";
    return last || head;
  }
  const cn = /《([^》]{4,})》/.exec(ref);
  if (cn) return cn[1];
  const apa = /\((?:19|20)\d{2}[a-z]?\)[.,]?\s*([^.]{8,}?)[.?]/.exec(ref);
  if (apa) return apa[1].trim();
  return ref;
}

export type Known = { title: string; year: number | null };

/** 候选题名完整出现在条目里才算对上；年份允许差一年（网络首发与正式刊出） */
export function matchReference(ref: string, found: Known[]): { status: "found" | "year-mismatch"; hit: Known } | null {
  const r = norm(ref);
  const title = norm(referenceTitle(ref));
  const hits = found.filter((k) => {
    const key = norm(k.title);
    return key.length >= 4 && (title === r ? (key === r || (key.length >= 6 && r.includes(key))) : title === key);
  });
  if (!hits.length) return null;
  const withoutTitle = title !== r ? ref.replace(referenceTitle(ref), "") : ref;
  const years = [...withoutTitle.split(/doi:|https?:/i)[0].matchAll(/(?:19|20)\d{2}/g)].map((m) => +m[0]);
  const good = hits.find((h) => !h.year || !years.length || years.some((y) => Math.abs(y - h.year!) <= 1));
  return good ? { status: "found", hit: good } : { status: "year-mismatch", hit: hits[0] };
}

/** 新选用的证据若已在文末，撤证和导出都复用原条目。 */
export function existingReference(refs:string[], paper:Paper) {
  return refs.findIndex(r => {
    if (paper.doi) {
      const tail = r.toLowerCase().split(paper.doi.toLowerCase())[1];
      if (tail !== undefined && /^(?:$|\s|[。；,，;]|\.(?:$|\s))/.test(tail)) return true;
    }
    return norm(referenceTitle(r)) === norm(paper.title) && matchReference(r,[paper])?.status === "found";
  });
}

const TAG = /[[［【](?:J|M|D|C|N|R|S|P|G|EB|DB|CP|A|Z)(?:\/OL)?[\]］】]/i;

/** 用户从知网等平台粘贴的引用格式。核对是同一篇后原样保留，不改写、不补字段。 */
export function pasteCitation(raw: string, paper: Paper): Paper {
  // 平台常把几种格式一起复制出来，只取带 [J] 这类标识的一条。
  const lines = raw.slice(0, 5000).split(/\n+/).map(l => l.replace(/\s+/g, " ").replace(/^\s*[[［【]\s*\d+\s*[\]］】]\s*/, "").trim());
  const tagged = lines.filter(l => TAG.test(l));
  if (!tagged.length) throw new Error("没认出引用格式。请复制 GB/T 7714 那一条，里面有 [J] 或 [D] 这样的标识。");
  const title = norm(paper.title);
  const same = (l: string) => norm(referenceTitle(l)) === title ||
    // 题名里自带句点时，按句点取题名会取错，改看标识前是否以题名结尾。
    (/[.．。]/.test(paper.title) && norm(l.split(TAG)[0]).endsWith(title));
  const line = tagged.find(same);
  if (!line) throw new Error("题名和这篇文献对不上，请确认复制的是同一篇。");
  const after = line.slice(line.search(TAG));
  const years = [...after.split(/doi:|https?:/i)[0].matchAll(/(?:19|20)\d{2}/g)].map(m => +m[0]);
  if (!years.length) throw new Error("引用格式里没有年份，请复制完整的一条。");
  if (paper.year && !years.some(y => Math.abs(y - paper.year!) <= 1)) throw new Error(`年份和页面上的 ${paper.year} 年对不上，请核对。`);
  const head = line.split(TAG)[0];
  let cut = 0;
  while (cut < head.length && norm(head.slice(cut)) !== title) cut++;
  const names = head.slice(0, cut).replace(/[\s.．。“《]+$/, "");
  if (!norm(names)) throw new Error("引用格式里没有作者，请复制完整的一条。");
  const authors = names.split(/[,，;；、]/).map(n => n.trim()).filter(Boolean).map(splitName);
  return { ...paper, authors, citation: /[.．。]$/.test(line) ? line : line + "." };
}
