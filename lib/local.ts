import { findMarkers, pasteCitation, referenceTitle, placeholderReference } from "./cites.ts";
import { norm } from "./text.ts";
import type { CiteCheck, Diagnostic, Doc, Kind, Paper, Sentence } from "./types.ts";

/** 仅在浏览器运行。标记需要作者复核的措辞，不推断文献是否真实或支持论断。 */
export function inspectLocally(doc:Doc, targets:Sentence[], context:string) {
  const checks:CiteCheck[] = [];
  const diagnostics:Diagnostic[] = [];
  for (const {id,text} of targets) {
    function flag(kind:Kind, reason:string, direction:string, suggestion="") {
      diagnostics.push({id:kind+":"+id,kind,sentenceId:id,state:"open",reason,direction,suggestion});
    }
    const markers = findMarkers(text,doc.references,doc.referenceNumbers);
    for (const m of markers) {
      if (m.dangling) checks.push({sentenceId:id,marker:m.raw,reference:null,status:"dangling",detail:"文末缺少对应条目，请核对编号或作者年份。"});
      for (const i of m.refs) {
        const reference = doc.references[i];
        if (placeholderReference(reference)) {
          checks.push({sentenceId:id,marker:m.raw,reference,status:"placeholder",detail:"这条引用尚未补全。"});
        }
      }
    }
    if (/[？?][”’」』]?$/.test(text) || /^(?:本文|本研究)(?:将|拟|旨在|主要讨论|尝试|探讨|计划)/.test(text)) continue;

    const general = /全国所有|所有|一切|普遍|无一例外|毫无例外|必然|均会|人人都|全都/.exec(text);
    const causal = /(?:直接|必然)?(?:导致|引发|造成|决定了)|是.{1,20}的(?:唯一|根本)原因/.exec(text);
    const concept = /(?:体现了|反映了|彰显了|实现了|具有)([\u4e00-\u9fff]{2,10}?(?:正义|公平|认同|异化|韧性|素养|资本|赋权|内卷|现代性|主体性|幸福感|获得感|效能感))(?=[，。；、]|$)/.exec(text)?.[1];
    const uncertain = /可能|或许|尚未|未必|不一定|有待|难以|无法|不能|不足以|不代表|并非|未能|没有证据|是否|并不|并未/.test(text);
    const tentative = /可能与.+有关|可能影响|部分.{1,40}(?:把|会|是|能|认为|出现)/.test(text);
    if (uncertain && !tentative && !/研究(?:表明|发现|显示|证明)|调查(?:显示|表明|发现)|数据显示|\d+(?:\.\d+)?[%％]/.test(text)) continue;
    if (general && (!uncertain || tentative)) {
      const word = general[0];
      const suggestion = /^(全国所有|所有)$/.test(word) ? text.replace(word,"部分").replace(/都(?=把|会|是|能)/,"") : "";
      flag("general","“"+word+"”扩大了结论适用的范围，样本能覆盖这些对象吗？","说明抽样范围、时间和例外。缩小范围后仍需给出依据。",suggestion);
    }
    if (causal && !uncertain) {
      const suggestion = /^(?:直接|必然)?(?:导致|造成|引发)/.test(causal[0]) ?
        text.replace(/(?:直接|必然)?(?:导致|造成|引发)了?/,"可能与").replace(/因此|所以/,"").replace(/([。！]?)$/, "有关$1") : "";
      flag("causal","“"+causal[0]+"”表达了因果关系。观察到两者同时出现，还需要解释先后顺序与其他因素。","说明对照条件或替代解释。只有相关数据时，可把结论限定为相关。",/[,，；、[【［]/.test(text.slice(causal.index)) ? "" : suggestion);
    }
    if (concept && !new RegExp(concept+"[”，, ]{0,3}(?:是指|指的是|定义为|界定为|指|表示)|(?:将|把)"+concept+"(?:定义为|界定为|理解为)").test(context))
      flag("concept","文中未找到“"+concept+"”的明确定义。","补一句定义，再说明你用哪些可观察的现象判断它。");
    const claim = /研究(?:表明|发现|显示|证明)|调查(?:显示|表明|发现)|数据显示|显著|改变了|影响了|增加了|提高了|降低了|减少了|呈[正负]相关|相关性|增长了?|下降了?|\d+(?:\.\d+)?[%％]/.exec(text);
    if (!markers.length && (claim || causal || general || tentative)) {
      flag("missing","这句用了“"+((claim ?? causal ?? general)?.[0] ?? (text.includes("可能") ? "可能" : "部分"))+"”作判断，句内没找到引用标记。","核对上下文中的材料。若为自采数据，请交代样本和方法，否则补上直接支持这句的文献。");
    }
  }
  return {diagnostics,checks,warnings:[] as string[]};
}

/** 只接收作者交叉核对过的条目和摘录，不能升级为数据库核实或 AI 阅读。 */
export function manualReference(raw:string):Paper {
  const citation = raw.trim().replace(/^[[［【]\s*\d+\s*[\]］】]\s*/,"");
  const title = referenceTitle(citation);
  const year = Number(citation.split(/[\]］】]/).at(-1)?.match(/(?:19|20)\d{2}/)?.[0]);
  if (/[\r\n]/.test(citation) || citation.length > 1500 || !year || !norm(title) || title === citation)
    throw new Error("请按一行填写作者、题名、文献类型和年份，如「作者. 题名[J]. 刊名, 2024.」。");
  if (placeholderReference(citation)) throw new Error("条目仍有虚构或占位标记，请核对原文后再录入。");
  return pasteCitation(citation,{
    key:"manual:"+norm(title)+":"+year,title,year,venue:"",type:"",authors:[],volume:"",issue:"",pages:"",
    verified:false,doi:"",url:"",level:"仅题录",relation:"unclear",reason:"作者自行阅读并摘录，未联网核实。",
    quote:"",quotePage:null,hasPdf:false,abstract:"",manual:true
  });
}

export function manualPaper(raw:string,quote:string):Paper {
  const paper=manualReference(raw);
  if (norm(quote).length < 4 || quote.length > 1000) throw new Error("请摘录 4 至 1000 字的原文依据，便于复查。");
  return {...paper,quote:quote.trim()};
}
