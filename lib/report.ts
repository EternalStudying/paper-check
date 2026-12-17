import { allSentences, counts, supportsOf, viewDiagnostics } from "./desk.ts";
import { formatReference } from "./gbt.ts";
import { KIND_LABEL, type CiteCheck, type Diagnostic, type Doc, type Evidence } from "./types.ts";

const states = {open:"待修改",edited:"待重查",resolved:"已解决",ignored:"已忽略"};

export function reviewReport(doc:Doc, work:{
  diagnostics:Diagnostic[]; evidence:Evidence[]; checked:string[]; dirty:string[]; checks:CiteCheck[]; demo:boolean;
}, mode:string) {
  const sentences = allSentences(doc);
  const current = sentences.filter(s=>work.checked.includes(s.id) && !work.dirty.includes(s.id));
  const issues = viewDiagnostics(work.diagnostics,supportsOf(doc,work.evidence),new Set());
  const lines = [doc.title || "未命名论文","论证复核清单 · "+mode,
    "已检查且未改动 "+current.length+" / "+sentences.length+" 句 · 新增证据 "+work.evidence.filter(counts).length+" 条",
    "不计临时撤证。查到题录只说明存在记录，仍需核对原文、样本和研究方法。"];
  if(work.demo || mode==="模拟演示") lines.push("练习稿，仅用于熟悉校阅流程。");
  if(mode==="本地规则") lines.push("仅检查措辞与引用对应关系，未自动联网核实题录。");
  for (const section of doc.sections) {
    lines.push("","── "+(section.title || "正文")+" ──");
    for (const s of section.paragraphs.flatMap(p=>p.sentences)) {
      const status = work.dirty.includes(s.id) ? "待重查" : work.checked.includes(s.id) ? "已检查" : "未检查";
      lines.push("",s.id+" · "+status+"　"+s.text);
      for(const d of issues.filter(d=>d.sentenceId===s.id)) {
        lines.push("  "+KIND_LABEL[d.kind]+" · "+states[d.state]);
        if(d.state==="open" || d.state==="ignored") lines.push("  "+d.reason,"  "+d.direction);
      }
      for(const c of work.checks.filter(c=>c.sentenceId===s.id && ["found","skipped"].includes(c.status)))
        lines.push("  "+c.marker+" "+c.detail);
      for(const e of work.evidence.filter(e=>e.sentenceId===s.id)) {
        const p = e.paper;
        const source = p.localPdf ? "PDF 文献库摘录，题录由本人填写" : p.manual ? "手动摘录，未联网核实" : (p.verified ? "已查到题录" : "未核实")+" · "+p.level;
        lines.push("  "+(counts(e) ? "已选用" : "待复核，不写入论文")+" · "+source+" · "+(e.confirmedByUser?"作者确认":"模型判断"),
          "  "+formatReference(p));
        if (p.quote) lines.push("  依据"+(p.quotePage ? "（PDF 第 "+p.quotePage+" 页）" : "")+"　"+p.quote);
        if (p.url) lines.push("  "+p.url);
      }
    }
  }
  const ids=new Set(sentences.map(s=>s.id));
  const detached=work.evidence.filter(e=>!ids.has(e.sentenceId));
  if(detached.length)lines.push("","── 原句已移除，需重新关联 ──");
  for(const e of detached) {
    lines.push(e.original || "原句已移除",formatReference(e.paper));
    if(e.paper.quote)lines.push(e.paper.quote);
    if(e.paper.url)lines.push(e.paper.url);
  }
  return lines.join("\r\n");
}
