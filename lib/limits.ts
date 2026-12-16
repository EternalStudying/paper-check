import type { Doc, Sentence } from "./types.ts";

export const LIMITS = { context: 60000, section: 6000, sentences: 160, pdf: 200000, pages: 120, file: 15 * 1024 * 1024 };
export const splitAdvice = "每次最多检查 6000 字、160 句。请把过长的句子分段后再放入。";
export const contextAdvice = "全文背景最多 6 万字。请分篇放入，保留需要的参考文献。";
export const pdfAdvice = "PDF 最多 120 页、20 万字。请改用较短的文献。";
export const scanAdvice = "没读出文字，可能是扫描件。请先做文字识别，再上传可复制文字的 PDF。";

export function ranges(doc: Doc) {
  const result: { label: string; sentences: Sentence[] }[] = [];
  for (const section of doc.sections) {
    const groups: Sentence[][] = [];
    let size = 0;
    for (const s of section.paragraphs.flatMap(p => p.sentences)) {
      if (!groups.length || size + s.text.length > LIMITS.section || groups.at(-1)!.length >= LIMITS.sentences) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1)!.push(s);
      size += s.text.length;
    }
    groups.forEach((sentences, i) => result.push({
      label: (section.title || "正文") + (groups.length > 1 ? ` · 第 ${i+1}/${groups.length} 段` : ""),
      sentences
    }));
  }
  return result;
}
