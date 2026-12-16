import test from "node:test";
import assert from "node:assert/strict";
import { blocksFromText, buildDoc, docText, norm, splitSentences } from "../lib/text.ts";
import { findMarkers, matchReference, referenceTitle, pasteCitation } from "../lib/cites.ts";
import { authorYear, chineseNames, formatReference, splitName } from "../lib/gbt.ts";
import { allSentences, collapsed, counts, mergeCompile, replaceSentence, supportsOf, viewDiagnostics } from "../lib/desk.ts";
import type { Diagnostic, Evidence, Paper } from "../lib/types.ts";
import { importWord, manuscript, tex, texEscape, word } from "../lib/files.ts";
import { ranges } from "../lib/limits.ts";
import { sample } from "../lib/sample.ts";
import { pdfPages } from "../lib/pdf.ts";
import { Document, Packer, Paragraph, Table, TableRow, TableCell } from "docx";

const paper:Paper = {
  key:"k",title:"模拟研究",authors:[{family:"张三",given:""}],year:2021,venue:"模拟期刊",volume:"1",issue:"2",pages:"8-9",
  doi:"",url:"",type:"article",abstract:"",verified:true,level:"仅摘要",relation:"supports",reason:"",quote:"文字",quotePage:null,hasPdf:false
};
const evidence:Evidence = {paper,sentenceId:"s1",confirmedByUser:false};
const diag:Diagnostic = {id:"missing:s1",kind:"missing",sentenceId:"s1",reason:"理由",direction:"方向",suggestion:"建议句",state:"open"};
const parse = (s:string) => buildDoc(blocksFromText(s));

test("引号、句尾标记、缩写、小数和英文间隔",() => {
  assert.deepEqual(splitSentences("“好！”【2】甲说。乙说？"),["“好！”【2】","甲说。","乙说？"]);
  assert.deepEqual(splitSentences("Dr. Jones paid 1.3 dollars. Next."),["Dr. Jones paid 1.3 dollars.","Next."]);
  assert.ok(docText(parse("A short paper. Next.\nAnother sentence.")).includes("paper. Next."));
  assert.equal(norm(" Ａ，Ｂ！中 文"),"ab中文");
});
test("示例按节切分，文末条目和附录分开，分段不丢句子",() => {
  const doc = parse(sample+"\n附录\n附加文字。");
  assert.equal(doc.sections.length,3);
  assert.equal(doc.references.length,3);
  assert.match(doc.sections[2].title,/附录/);
  assert.equal(referenceTitle(doc.references[0]),"“算法逻辑”下的数字劳动:一项对平台经济下外卖送餐员的研究");
  const long = parse("一句。".repeat(350));
  assert.deepEqual(ranges(long).map(r => r.sentences.length),[160,160,30]);
  assert.deepEqual(ranges(long).flatMap(r => r.sentences),allSentences(long));
  assert.equal(ranges(parse(("大".repeat(3100)+"。").repeat(2))).length,2);
});
test("范围与混合标记、作者年份、跳号条目",() => {
  const refs = ["孙萍. 甲研究. 2019.","van Doorn N. B. 2017.","张某. 2020."];
  assert.deepEqual(findMarkers("内容［1–2，2、4］",refs)[0],{raw:"［1–2，2、4］",refs:[0,1],dangling:true});
  assert.deepEqual(findMarkers("（孙萍，2019；van Doorn, 2017）",refs).map(x => x.refs),[[0],[1]]);
  assert.deepEqual(findMarkers("孙萍（2019）",refs)[0].refs,[0]);
  assert.equal(findMarkers("李四（2023）认为",refs)[0].dangling,true);
  assert.deepEqual(findMarkers("毕业年份（2023）",refs),[]);
  const d = parse("正文[2][4]。\n参考文献\n[2] 乙\n[4] 丁");
  assert.deepEqual(supportsOf(d,[]).map(x => x.label),["乙","丁"]);
  assert.equal(findMarkers("[3]",d.references,d.referenceNumbers)[0].dangling,true);
});
test("同题名才匹配，首发年份允许差一年，近似题名不能代替",() => {
  const ref = "张三. 模拟劳动研究与时间安排[J]. 模拟期刊, 2018.";
  assert.equal(matchReference(ref,[{title:"模拟劳动研究",year:2018}]),null);
  assert.equal(matchReference(ref,[{title:referenceTitle(ref),year:2019}])?.status,"found");
  assert.equal(matchReference(ref,[{title:referenceTitle(ref),year:2021}])?.status,"year-mismatch");
});
test("只有已核实且支持或人工确认的证据生效",() => {
  assert.ok(counts(evidence));
  assert.ok(!counts({...evidence,paper:{...paper,level:"仅题录"}}));
  assert.ok(!counts({...evidence,paper:{...paper,relation:"opposes"}}));
  assert.ok(counts({...evidence,confirmedByUser:true,paper:{...paper,level:"仅题录",relation:"unclear"}}));
  assert.ok(!counts({...evidence,confirmedByUser:true,paper:{...paper,verified:false}}));
});
test("同一篇支撑多句，撤掉最后一条才失去支撑，放回恢复",() => {
  const d = parse("一句[1][1]。二句。\n参考文献\n[1] 甲");
  const supports = supportsOf(d,[evidence,evidence,{...evidence,sentenceId:"s2"}]);
  assert.equal(supports.length,3);
  assert.deepEqual(collapsed(supports,new Set(["k"])),["s2"]);
  assert.deepEqual(collapsed(supports,new Set(["k","ref:0"])),["s1","s2"]);
  assert.equal(viewDiagnostics([diag],supports,new Set())[0].state,"resolved");
  const gone = viewDiagnostics([{...diag,state:"resolved"}],supports,new Set(["ref:0","k"]));
  assert.deepEqual(gone.map(d => d.state),["open","open"]);
  assert.equal(diag.state,"open");
});
test("局部重新编译保留其他句和忽略状态",() => {
  const other = {...diag,id:"other",sentenceId:"s2"};
  const result = mergeCompile([diag,other],[],["s1"],["missing"]);
  assert.equal(result.find(d => d.id === diag.id)?.state,"resolved");
  assert.ok(result.includes(other));
  assert.equal(mergeCompile([{...diag,state:"ignored"}],[diag],["s1"],["missing"])[0].state,"ignored");
  const d = parse("甲。乙。");
  assert.equal(docText(replaceSentence(d,"s2","丙。")).trim(),"甲。丙。");
  assert.equal(docText(d).trim(),"甲。乙。");
});
test("GB/T 条目与两种正文标注，新增编号接在最大编号之后",() => {
  assert.deepEqual(splitName("Niels van Doorn"),{given:"Niels",family:"van Doorn"});
  assert.equal(formatReference(paper),"张三. 模拟研究[J]. 模拟期刊, 2021, 1(2): 8-9.");
  assert.equal(authorYear(paper),"（张三，2021）");
  const a = manuscript(parse("原句[4]。第二句。\n参考文献\n[4] 甲"),[evidence,{...evidence,sentenceId:"s2"}]);
  assert.equal(a.sections[0].paragraphs[0],"原句[4][5]。第二句[5]。");
  assert.equal(a.references.length,2);
  const b = manuscript(parse("原句（孙萍，2019）。\n参考文献\n孙萍. 2019."),[evidence]);
  assert.match(b.sections[0].paragraphs[0],/（张三，2021）/);
  assert.doesNotMatch(b.references[1],/^\[/);
});
test("LaTeX 特殊字符和用户命令全部转义，包含未编译节",() => {
  assert.equal(texEscape("\\{}$&#%_^~[]"),"\\textbackslash{}\\{\\}\\$\\&\\#\\%\\_\\textasciicircum{}\\textasciitilde{}{[}{]}");
  const code = tex(manuscript(parse(sample.replace("如何","\\input{bad}%如何")),[]));
  assert.ok(code.includes("ctexart") && code.includes("二、谁能决定停下来") && code.includes("参考文献"));
  assert.ok(!code.includes("\\input{bad}"));
});
test("真实 Word 二进制往返，保留两节、文末和新证据",async () => {
  const blob = await word(manuscript(parse(sample),[evidence]));
  const { default:JSZip } = await import("jszip");
  const styles = await (await JSZip.loadAsync(await blob.arrayBuffer())).file("word/styles.xml")!.async("string");
  assert.match(styles,/w:eastAsia="宋体"/);
  assert.match(styles,/w:eastAsia="黑体"/);
  const result = await importWord(new File([blob],"demo.docx"));
  const d = buildDoc(result.blocks);
  assert.equal(d.sections.length,2);
  assert.equal(d.references.length,4);
  assert.match(docText(d),/\[4\]/);
  assert.match(docText(d),/访谈/);
});
test("Word 表格排除，旧版 .doc 明确提示",async () => {
  const table = new Table({rows:[new TableRow({children:[new TableCell({children:[new Paragraph("不要导入")]})]})]});
  const blob = await Packer.toBlob(new Document({sections:[{children:[new Paragraph("只留这一句。"),table]}]}));
  const result = await importWord(new File([blob],"demo.docx"));
  assert.deepEqual(result.excluded,["表格"]);
  assert.deepEqual(result.blocks.map(b => b.text),["只留这一句。"]);
  await assert.rejects(importWord(new File([],"demo.doc")),/另存为/);
});

function makePdf(content:string) {
  const stream = `BT /F1 12 Tf 30 100 Td (${content}) Tj ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let pdf = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((obj,i) => {
    xref += String(pdf.length).padStart(10,"0")+" 00000 n \n";
    pdf += `${i+1} 0 obj\n${obj}\nendobj\n`;
  });
  return new TextEncoder().encode(pdf+xref+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF`);
}
test("unpdf 实际提取 PDF 文字，空白页和伪 PDF 被拒绝",async () => {
  assert.deepEqual(await pdfPages(makePdf("Mock paper")),["Mock paper"]);
  await assert.rejects(pdfPages(makePdf("")),/扫描件/);
  await assert.rejects(pdfPages(new Uint8Array([1])),/有效的 PDF/);
});
test("同一篇原文引用和新选用证据在撤证与导出中只计一次",() => {
  const doc = parse("句子[1]。\n参考文献\n[1] 张三. 模拟研究[J]. 模拟期刊, 2021.");
  const supports = supportsOf(doc,[evidence]);
  assert.equal(supports.length,1);
  assert.deepEqual(collapsed(supports,new Set(["ref:0"])),["s1"]);
  const m = manuscript(doc,[evidence]);
  assert.equal(m.references.length,1);
  assert.equal(m.sections[0].paragraphs[0],"句子[1]。");
});
test("Overleaf 以新标签 POST，base64 可还原为完整转义后的 UTF-8 稿件",async () => {
  const {overleaf} = await import("../lib/files.ts");
  const inputs:Record<string,string> = {};
  let submitted = false;
  const form = {
    action:"",method:"",target:"",
    append(input:HTMLInputElement){inputs[input.name] = input.value;},
    submit(){submitted=true;},remove(){}
  };
  const fake = {createElement:(tag:string) => tag === "form" ? form : {},body:{append(node:unknown){assert.equal(node,form);}}};
  Object.defineProperty(globalThis,"document",{value:fake,configurable:true});
  const m = manuscript(parse(sample),[evidence]);
  try { overleaf(m); } finally { Reflect.deleteProperty(globalThis,"document"); }
  assert.ok(submitted);
  assert.equal(form.action,"https://www.overleaf.com/docs");
  assert.equal(form.method.toLowerCase(),"post");
  assert.equal(form.target,"_blank");
  assert.equal(inputs.engine,"xelatex");
  assert.equal(inputs.snip_uri.split(",")[0],"data:application/x-tex;base64");
  assert.equal(Buffer.from(inputs.snip_uri.split(",")[1],"base64").toString(),tex(m));
});

test("知网等平台的论文粘贴引用格式后可选用，导出原样使用，不是同一篇或不完整就拒绝",() => {
  const web:Paper = {...paper,key:"web",title:"论模拟小说中的女性形象",authors:[],year:2017,venue:"模拟论刊",doi:"",
    url:"https://wap.cnki.net/x",verified:false,relation:"supports"};
  const good = "张三,李四.论模拟小说中的女性形象[J].模拟论刊,2017,(07):85-88";
  const cited = pasteCitation("[1]"+good+".\n[1]张三, 李四. 论模拟小说中的女性形象. 模拟论刊 7 (2017): 85-88.",web);
  assert.equal(cited.citation,good+".");
  assert.deepEqual(cited.authors.map(a => a.family),["张三","李四"]);
  const chosen = {...evidence,paper:cited,confirmedByUser:true};
  assert.ok(counts(chosen));
  assert.ok(!counts({...chosen,confirmedByUser:false}));
  assert.ok(!counts({...chosen,paper:web}));
  assert.ok(!counts({...chosen,paper:{...cited,url:"https://cnki.net.example.org/x"}}));
  const out = manuscript(parse(sample),[chosen]);
  assert.ok(out.references.at(-1)!.endsWith("] "+good+"."));
  assert.equal(pasteCitation("张三.论模拟小说中的女性形象[D].模拟大学,2018.",web).authors.length,1);
  const dotted = pasteCitation("张三.短视频3.0时代的模拟研究[J].模拟论刊,2017.",{...web,title:"短视频3.0时代的模拟研究"});
  assert.deepEqual(dotted.authors.map(a => a.family),["张三"]);
  for (const [text,reason] of [
    ["随便写的一句话",/没认出/],["张三.再论模拟小说中的女性形象[J].模拟论刊,2017.",/题名/],
    ["张三.论模拟小说中的女性形象[J].模拟论刊,2009.",/2017 年对不上/],
    ["张三.论模拟小说中的女性形象[J].模拟论刊.",/没有年份/],["论模拟小说中的女性形象[J].模拟论刊,2017.",/没有作者/]
  ] as const) assert.throws(() => pasteCitation(text,web),reason);
});

test("文献库里颠倒、带逗号或连写的中文作者名能还原",() => {
  for (const [raw,...names] of [["贤飞 柯","柯贤飞"],["丽 张","张丽"],["欣桐 丑","丑欣桐"],["孔　睿","孔睿"],["彭 悦","彭悦"],["黄, 良","黄良"],
    ["崔玉香","崔玉香"],["欧阳 明","欧阳明"],["明远 欧阳","欧阳明远"],["袁颖 张拓","袁颖","张拓"],["赵姿卉 王一达，王宋今","赵姿卉","王一达","王宋今"]])
    assert.deepEqual(chineseNames(raw).map(a => a.family),names,raw);
});
