import type { Paper, Relation } from "../types.ts";
import { analyzeClaim } from "../claim-analysis.ts";
import { reviewEvidenceText } from "../evidence-review.ts";
import { norm } from "../text.ts";
import { ask } from "./remote.ts";
import { required, str, type Data } from "./api.ts";

export const claimOf = (d: Data) => required(d.claim, 6000, "请提供不超过 6000 字的论断。");
export type Judgment = Pick<Paper,"level"|"relation"|"reason"|"quote"|"quotePage">;
const relations: Relation[] = ["supports","opposes","qualifies","unclear"];
const instruction = `判断文献对论断是支持 supports、反对 opposes、部分支持 qualifies 还是不明确 unclear。
supports 要求研究对象和所说的关系都与论断一致，能直接写进脚注。对象不同、只谈到一部分、只是间接相关或背景相关，一律选 qualifies，并说明差在哪里。没有谈到论断所说的关系选 unclear。
把复合论断分成研究对象、对照条件、各指标的变化方向、幅度与单位逐一核对。区分升至与升高了，相关与因果，无显著差异与反对。只有每一项都能从引用的原文中直接核实才可选 supports。缺失的指标或相反结果写入 reason。
必须逐字摘录能说明判断的完整原句，不翻译、不拼接。证据不足选 unclear，不能只看题名下判断。reason 用一句大白话，不超过 50 字。`;

export function judge(data: Data, source: string | string[], claim=""): Judgment {
  const full = Array.isArray(source);
  const quote = str(data.quote);
  // 保留小数点、正负号、百分号等有实质含义的符号。
  const compact = (s:string) => s.normalize("NFKC").replace(/\s+/g,"").replace(/[。.!?！？]+$/,"");
  const holds = (text = "") => compact(text).includes(compact(quote));
  // 模型常把页码数错。原句逐字在哪一页，就以哪一页为准。
  const claimed = Number(data.quotePage);
  const page = full ? (holds(source[claimed-1]) ? claimed : source.findIndex(holds) + 1) : 0;
  const original = full ? source[page-1] ?? "" : source;
  const relation = relations.find(r => r === data.relation);
  const valid = relation && relation !== "unclear" && norm(quote).length >= 4 && holds(original);
  if(valid && relation==="supports" && claim){
    const analysis=analyzeClaim(claim,quote);
    const gaps=reviewEvidenceText(claim,quote).filter(p=>!p.found);
    const issue=analysis.findings.find(f=>f.state!=="consistent");
    if(issue || gaps.length || analysis.missing.length) {
      return {level:full?"全文":"仅摘要",relation:"qualifies",quote,quotePage:full?page:null,
        reason:issue?.note || "引文未能核实："+(analysis.missing[0]||gaps[0]?.label)+"。"};
    }
  }
  return {
    level: full ? "全文" : "仅摘要",
    relation: valid ? relation : "unclear",
    reason: valid || relation === "unclear" ? str(data.reason) || "请自行阅读原文确认。" : "原句没能逐字对上，请自行阅读。",
    quote: valid ? quote : "",
    quotePage: full && valid ? page : null
  };
}

export async function read(claim:string, title:string, pages:string[]) {
  if (!norm(pages.slice(0,3).join(" ")).includes(norm(title)) || !norm(title))
    return { mismatch:true, warning:"前 3 页没有找到对应题名，可能不是这篇文献。请核对文件和题名后再试。" };
  const data = await ask("read", instruction + `
按所给 PDF 页序从 1 开始标页码。格式 {"relation":"qualifies","reason":"仅涉及部分样本","quote":"逐字原句","quotePage":2}`,
    {claim,title,pages:pages.map((text,i) => ({page:i+1,text}))}, d => relations.includes(d.relation as Relation));
  return { mismatch:false, judgment:judge(data,pages,claim) };
}

export async function rank(claim:string, papers: Paper[]) {
  const result = await ask("rank", instruction + `
按相关性降序，兼顾正反两方，选出至多 16 篇，和论断话题无关的不要选。论断针对中国时，同等相关优先研究中国的文献。无摘要时仅判断是否相关，关系必须 unclear。
格式 {"papers":[{"index":0,"relation":"supports","reason":"摘要报告了该关系","quote":"逐字原句"}]}`,
  {claim,papers:papers.map(({title,abstract},index) => ({index,title,abstract}))}, d => Array.isArray(d.papers));
  return result.papers as unknown[];
}
