import { blocksFromText, type Block } from "./text.ts";
import { allSentences, counts } from "./desk.ts";
import { existingReference, findMarkers } from "./cites.ts";
import { authorYear, formatReference } from "./gbt.ts";
import type { Doc, Evidence, Paper } from "./types.ts";
import { LIMITS } from "./limits.ts";

type Element = { type:string; children?:Element[]; styleName?:string; styleId?:string; value?:string };
export async function importDraft(file:File) {
  if (/\.txt$/i.test(file.name)) {
    if (file.size>LIMITS.context*4) throw new Error("文本过长，请将全文分成 6 万字以内的稿件。");
    const bytes=await file.arrayBuffer();
    let draft="";
    try {draft=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
    catch {throw new Error("请将文本保存为 UTF-8 编码后重新导入。");}
    if(!draft.trim() || draft.includes("\0")) throw new Error("没有找到可读文字，请选择纯文本文件。");
    return {draft,excluded:[] as string[],blocks:undefined};
  }
  if (!/\.docx?$/i.test(file.name)) throw new Error("请选择 .docx 或 .txt 文件。");
  const result=await importWord(file);
  return {...result,draft:result.blocks.map(b=>b.text).join("\n")};
}
export async function importWord(file:File) {
  if (/\.doc$/i.test(file.name)) throw new Error("旧版 .doc 暂不支持，请在 Word 中另存为 .docx。");
  if (!/\.docx$/i.test(file.name)) throw new Error("请选择 .docx 文件。");
  if (file.size > LIMITS.file) throw new Error("Word 超过 15 MB，请去掉图片后再试。");
  const mammoth = (await import("mammoth/mammoth.browser.min.js")).default;
  const blocks:Block[] = [];
  const excluded = new Set<string>();
  function collect(node:Element):string {
    const skip = new Map([["image","图片"],["table","表格"],["noteReference","脚注或尾注"]]);
    const label = skip.get(node.type);
    if (label) excluded.add(label);
    if (node.type === "table") node.children?.forEach(collect);
    if (label) return "";
    if (node.type === "text") return node.value ?? "";
    if (node.type === "tab") return " ";
    if (node.type === "break") return "\n";
    return node.children?.map(collect).join("") ?? "";
  }
  try {
    await mammoth.convertToHtml({arrayBuffer:await file.arrayBuffer()}, {
      includeEmbeddedStyleMap:false, externalFileAccess:false,
      transformDocument(doc:Element) {
        for (const node of doc.children ?? []) {
          const text = collect(node);
          if (node.type !== "paragraph") continue;
          const heading = /^(heading|标题|title)/i.test(node.styleName || node.styleId || "");
          blocks.push(...blocksFromText(text).map(b => ({...b,heading:heading || b.heading})));
        }
        // 只读取文档树的文字，不生成或插入外部 HTML。
        return {...doc,children:[]};
      }
    });
  } catch { throw new Error("没能打开 Word，请确认文件未加密，或改用粘贴文字。"); }
  if (!blocks.length) throw new Error("没找到正文。图片、表格、脚注不参与检查，也不会导出。");
  return {blocks,excluded:[...excluded]};
}

export function manuscript(doc:Doc,evidence:Evidence[]) {
  const markers = allSentences(doc).flatMap(s => findMarkers(s.text,doc.references,doc.referenceNumbers));
  const numeric = markers.some(m => /^[[【［]/.test(m.raw)) || !markers.length;
  const numbers = doc.referenceNumbers || doc.references.map((_,i) => i+1);
  const references = doc.references.map((r,i) => (numeric ? `[${numbers[i]}] ` : "")+r);
  // 不能把悬空的 [3] 意外绑定到新增的第 3 篇文献。
  const reserved = markers.flatMap(m => /^[[【［]/.test(m.raw) ? (m.raw.match(/\d+/g) ?? []).map(Number) : []);
  const start = [...numbers,...reserved].reduce((a,b) => Math.max(a,b),0);
  const additions = new Map<string,number>();
  const labels = new Map<string,string[]>();
  function label(p:Paper) {
    const existing = existingReference(doc.references,p);
    if (existing < 0 && !additions.has(p.key)) {
      const number = start + additions.size + 1;
      additions.set(p.key,number);
      references.push((numeric ? `[${number}] ` : "") + formatReference(p));
    }
    return numeric ? `[${existing >= 0 ? numbers[existing] : additions.get(p.key)}]` : authorYear(p);
  }
  const selected = evidence.filter(counts);
  for (const s of allSentences(doc)) {
    const used = findMarkers(s.text,doc.references,doc.referenceNumbers).flatMap(m => m.refs);
    const marks = selected.filter(e => e.sentenceId === s.id &&
      !used.includes(existingReference(doc.references,e.paper))).map(e => label(e.paper));
    labels.set(s.id,[...new Set(marks)].filter(m => !s.text.includes(m)));
  }
  return { title:doc.title, references, sections:doc.sections.map(section => ({
    title:section.title, paragraphs:section.paragraphs.map(p => p.sentences.map(s => {
      const mark = labels.get(s.id)?.join("") || "";
      return (s.gap ?? "") + s.text.replace(/([。！？.!?]?[”’」』"']?)$/, end => mark + end);
    }).join(""))
  }))};
}
type Manuscript = ReturnType<typeof manuscript>;

export async function word(m:Manuscript) {
  const { AlignmentType, Document, Packer, Paragraph, HeadingLevel } = await import("docx");
  const children = [];
  if (m.title) children.push(new Paragraph({text:m.title,heading:HeadingLevel.TITLE}));
  for (const s of m.sections) {
    if (s.title) children.push(new Paragraph({text:s.title,heading:HeadingLevel.HEADING_1}));
    for (const text of s.paragraphs) children.push(new Paragraph({text,indent:{firstLine:480},spacing:{line:400,after:120}}));
  }
  if (m.references.length) children.push(new Paragraph({text:"参考文献",heading:HeadingLevel.HEADING_1}));
  for (const text of m.references) children.push(new Paragraph({text,spacing:{after:100}}));
  // 写明中文字体和黑色标题，避免套用 Word 的英文字体和蓝色标题。
  const font = (eastAsia:string) => ({ascii:"Times New Roman",hAnsi:"Times New Roman",cs:"Times New Roman",eastAsia});
  const heading = (size:number) => ({run:{font:font("黑体"),size,bold:true,color:"000000"},paragraph:{spacing:{before:240,after:160}}});
  return Packer.toBlob(new Document({creator:"论证编译器",sections:[{children}],styles:{default:{
    document:{run:{font:font("宋体"),size:24}},
    title:{...heading(36),paragraph:{alignment:AlignmentType.CENTER,spacing:{after:320}}},
    heading1:heading(28)
  }}}));
}

const escapes:Record<string,string> = {
  "\\":"\\textbackslash{}", "{":"\\{", "}":"\\}", "$":"\\$", "&":"\\&", "#":"\\#", "%":"\\%", "_":"\\_",
  "^":"\\textasciicircum{}", "~":"\\textasciitilde{}", "[":"{[}", "]":"{]}"
};
export const texEscape = (s:string) => s.replace(/[\u0000-\u001f\u007f]/g," ").replace(/[\\{}$&#%_^~[\]]/g,ch => escapes[ch]);

export function tex(m:Manuscript) {
  const lines = [
    "\\documentclass[UTF8,fontset=fandol,a4paper]{ctexart}",
    "\\usepackage[margin=2.6cm]{geometry}",
    "\\ctexset{section/format=\\raggedright\\large\\bfseries}",
    "\\setlength{\\emergencystretch}{3em}",
    "\\begin{document}"
  ];
  if (m.title) lines.push(`\\begin{center}\\LARGE\\bfseries ${texEscape(m.title)}\\end{center}`);
  for (const s of m.sections) {
    if (s.title) lines.push(`\\section*{${texEscape(s.title)}}`);
    lines.push(...s.paragraphs.map(texEscape));
  }
  if (m.references.length) lines.push("\\section*{参考文献}","\\small\\raggedright\\setlength{\\parskip}{0.5em}",...m.references.map(texEscape));
  return [...lines,"\\end{document}"].join("\n\n");
}

export function overleaf(m:Manuscript) {
  const form = document.createElement("form");
  form.action = "https://www.overleaf.com/docs";
  form.method = "post";
  form.target = "_blank";
  form.rel = "noopener noreferrer";
  const bytes = new TextEncoder().encode(tex(m));
  const encoded = btoa(Array.from(bytes,b => String.fromCharCode(b)).join(""));
  for (const [name,value] of Object.entries({snip_uri:"data:application/x-tex;base64," + encoded,engine:"xelatex"})) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
  form.remove();
}
