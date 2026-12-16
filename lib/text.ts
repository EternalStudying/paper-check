import type { Doc, Paragraph, Section } from "./types.ts";

export type Block = { heading: boolean; text: string };

const CLOSERS = "”’」』）)】]\"'";
const ABBREV = /(?:\b(?:et al|e\.g|i\.e|vs|etc|Fig|Dr|Mr|Ms|Prof|No|Vol|pp|cf)|\b[A-Z])$/;

/** 切句。引号、括号和紧跟句末的引用标号归到前一句。 */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    let end = "。！？!?".includes(ch);
    if (ch === "." && !end) {
      const next = text.slice(i + 1);
      end = /^\s+["“(]?[A-Z一-鿿]/.test(next) && !ABBREV.test(text.slice(start, i));
    }
    if (!end) continue;
    let j = i + 1;
    while (j < text.length) {
      if ("。！？!?".includes(text[j]) || CLOSERS.includes(text[j])) j++;
      else {
        const cite = /^[[［【]\s*\d[\d,，、\-–—~\s]*[\]］】]/.exec(text.slice(j));
        if (!cite) break;
        j += cite[0].length;
      }
    }
    const s = text.slice(start, j).trim();
    if (s) out.push(s);
    start = j;
    i = j - 1;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

const HEADING =
  /^(?:第[一二三四五六七八九十百\d]+[章节部分]|[一二三四五六七八九十]+、|[（(][一二三四五六七八九十]+[）)]|\d+(?:\.\d+)+\s*\S|\d+[\s、.．]\s*\S|(?:中文)?摘\s*要|引\s*言|绪\s*论|前\s*言|导\s*论|结\s*论|结\s*语|文献综述|参考文献|致\s*谢|附\s*录|abstract|introduction|conclusion|references|bibliography)/i;

export function looksLikeHeading(text: string): boolean {
  const t = text.trim();
  return t.length <= 40 && !/[。！？!?；;，,：:]$/.test(t) && HEADING.test(t);
}

const isReferences = (t: string) =>
  /^(?:[一二三四五六七八九十\d]+[、.．\s]*)?(?:主要)?(?:参考文献|引用文献|references|bibliography|works cited)\s*[:：]?$/i.test(t.trim());

export function blocksFromText(raw: string): Block[] {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[　 \t ]+/g, " ").trim())
    .filter(Boolean)
    .map((text) => ({ text, heading: looksLikeHeading(text) || isReferences(text) }));
}

export function buildDoc(blocks: Block[]): Doc {
  const rest = [...blocks];
  let title = "";
  const first = rest[0];
  if (first && rest.length > 1 && first.text.length <= 50 && !/[。！？；.!?;”」）)\]】]$/.test(first.text) && !isReferences(first.text)) {
    if (first.heading ? !HEADING.test(first.text) : true) {
      title = first.text;
      rest.shift();
    }
  }
  const sections: Section[] = [];
  const references: string[] = [];
  const referenceNumbers: number[] = [];
  let inRefs = false;
  let n = 0;
  let p = 0;
  const open = (t: string) => sections.push({ id: `sec${sections.length + 1}`, title: t, paragraphs: [] });
  for (const b of rest) {
    if (isReferences(b.text)) {
      inRefs = true;
      continue;
    }
    if (inRefs) {
      // 编号条目（如「1. 作者」）会被误认成标题，只有致谢、附录才结束参考文献
      if (/^(?:致\s*谢|附\s*录|acknowledg)/i.test(b.text)) inRefs = false;
      else {
        const number = /^(?:[[［【]\s*(\d+)\s*[\]］】]|(\d+)[.．、])/.exec(b.text);
        referenceNumbers.push(number ? Number(number[1] || number[2]) : references.length + 1);
        references.push(b.text.replace(/^(?:[[［【]\s*\d+\s*[\]］】]|\d+[.．、])\s*/, ""));
        continue;
      }
    }
    if (b.heading) {
      open(b.text);
      continue;
    }
    if (!sections.length) open(title ? "正文" : "");
    let offset = 0;
    const para: Paragraph = {
      id: `p${++p}`,
      sentences: splitSentences(b.text).map((text) => {
        const at = b.text.indexOf(text, offset);
        const gap = b.text.slice(offset, at);
        offset = at + text.length;
        return { id: `s${++n}`, text, ...(gap && { gap }) };
      }),
    };
    sections[sections.length - 1].paragraphs.push(para);
  }
  return { title, sections, references, ...(referenceNumbers.some((n,i) => n !== i+1) && { referenceNumbers }) };
}

export const sectionLength = (s: Section) =>
  s.paragraphs.reduce((a, p) => a + p.sentences.reduce((b, x) => b + x.text.length, 0), 0);

export const docText = (d: Doc) =>
  d.sections
    .map((s) => `${s.title}\n${s.paragraphs.map((p) => p.sentences.map((x) => (x.gap ?? "") + x.text).join("")).join("\n")}`)
    .join("\n\n");

/** 只留字母、数字和汉字，用于比对标题和原句 */
export const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
