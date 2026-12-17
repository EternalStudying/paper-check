import { splitSentences } from "./text.ts";
import { mentionsTopic } from "./keywords.ts";
import { readings, reviewEvidenceText } from "./evidence-review.ts";

const indicators=["自收缩","干燥收缩","抗压强度","抗折强度","抗拉强度","耐久性","孔隙率","吸声",
  "工作记忆","认知负荷","学习成绩","学习动机","选择性注意","注意力","吸附","收缩","强度"];
type Direction="up"|"down"|"none"|"unknown";
function direction(s:string):Direction {
  if(/未显著|未提高|未降低|未增加|未下降|不增加|未改变|无显著|不显著|没有显著|未发现|未见|未能|并未|没有(?:降低|提高|增加|减少)|无明显|无影响|\b(?:no|not|neither|insignificant|unchanged|non-significant|failed to)\b/i.test(s))return "none";
  const up=/[升增][至到]|提高|提升|增大|增加|增长|升高|上升|增强|高于|正相关|\b(?:increas\w*|rais\w*|improv\w*|higher|enhanc\w*|rose|greater|positive(?:ly)?)\b/i.test(s);
  const down=/[降减][至到]|降低|下降|减少|减小|减弱|低于|负相关|\b(?:decreas\w*|reduc\w*|declin\w*|lower\w*|fell|less|negative(?:ly)?)\b/i.test(s);
  return up===down?"unknown":up?"up":"down";
}
function metricNames(s:string) {
  const all=indicators.filter(t=>mentionsTopic(s,t));
  return all.filter(t=>!all.some(x=>x!==t && x.includes(t)));
}
function clauses(text:string) {
  return splitSentences(text).flatMap(sentence=>sentence.split(/[，；;。！？\n]|,\s+|\s+(?:while|whereas|but|and)\s+|而|并且|同时/i)
    .map(s=>s.trim()).filter(Boolean).map(s=>({
      sentence,part:s,metrics:metricNames(s),trend:direction(s),values:readings(s)
    })));
}
export type Finding={label:string;state:"consistent"|"conflict"|"limited"|"missing";note:string;quote:string};

function compare(target:ReturnType<typeof clauses>[number],source:ReturnType<typeof clauses>):Finding {
  const label=target.part.slice(0,110);
  const result=(state:Finding["state"],note:string,quote=""):Finding=>({label,state,note,quote});
  const sameMetric=source.filter(s=>target.metrics.every(m=>s.metrics.includes(m)));
  const comparable=sameMetric.filter(s=>s.metrics.length===target.metrics.length);
  const check=target.values[0];
  const sameValue=(s:typeof target)=>!!check && s.values.some(v=>v.value===check.value && v.unit===check.unit);
  if(!comparable.length){
    const misplaced=source.find(s=>sameValue(s) && s.metrics.length);
    if(misplaced)return result("limited","相同数字出现在其他指标或多个指标旁，不能直接引用。",misplaced.sentence);
    if(sameMetric.length)return result("limited","多项指标并列，需逐项核对。",sameMetric[0].sentence);
    return result("missing","未找到对应指标。");
  }
  const statements=comparable.filter(s=>s.trend!=="unknown");
  if(!statements.length)return result("limited","提到该指标，未能确认变化方向。",comparable[0].sentence);
  const conflict=statements.find(s=>s.trend!=="none" && s.trend!==target.trend);
  const uncertain=statements.find(s=>s.trend==="none" || /可能|或许|假设|\b(?:may|might|could|hypothes\w*)\b/i.test(s.part));
  const aligned=statements.filter(s=>s.trend===target.trend);
  if(conflict && aligned.length)return result("limited","同时存在不同方向的结果，请核对组别和条件。",conflict.sentence);
  if(uncertain)return result("limited","有否定、无显著差异或不确定表述，请核对原意。",uncertain.sentence);
  if(conflict)return result("conflict","同一指标出现相反方向，请核对比较基准。",conflict.sentence);
  const best=aligned.find(s=>sameValue(s))??aligned[0];
  if(!best)return result("missing","未找到可以比较的结果。");
  if(check){
    if(!sameValue(best))return result("limited","方向相同，未在同一指标旁找到该数值与单位。",best.sentence);
    if(target.values.length!==1 || best.values.length!==1 || check.role==="start" ||
      best.values[0].role!==check.role || /分别|\brespectively\b/i.test(best.part+" "+target.part))
      return result("limited","需区分变化幅度、终值和多组结果。",best.sentence);
  }
  return result("consistent",check?"指标、方向与数值表述一致，仍需核实条件。":"指标与方向表述一致，仍需核实条件。",best.sentence);
}

// 这个结果只用于提示读者核对上下文，不会更改论文的支持状态。
export function analyzeClaim(claim:string,source:string) {
  const targets=clauses(claim).filter(s=>s.metrics.length && (s.trend==="up" || s.trend==="down"));
  const evidence=clauses(source);
  const findings=targets.map(t=>compare(t,evidence));
  const causal=/导致|引起|使得|造成|\b(?:causes?|caused|leads? to|led to)\b/i;
  const associative=/相关性?|关联|\b(?:correlat\w*|associat\w*)\b/i;
  if(causal.test(claim) && associative.test(source) && !causal.test(source)){
    findings.push({label:"因果关系",state:"limited",note:"原文出现相关或关联表述，不能据此推断因果。",
      quote:splitSentences(source).find(s=>associative.test(s))||""});
  }
  const missing=reviewEvidenceText(claim,source).filter(p=>p.kind==="condition" && !p.found).map(p=>p.label);
  if(/对照/.test(claim) && !/对照|比较组|\b(?:controls?|reference|baseline)\b/i.test(source))missing.push("对照分组");
  for(const topic of ["陶粒","轻骨料","水泥","外卖骑手","大学生","短视频","平台劳动","算法管理","神经网络","人工智能"]){
    if(mentionsTopic(claim,topic) && !mentionsTopic(source,topic))missing.push(topic);
  }
  const summary=findings.some(f=>f.state==="conflict")?"发现方向冲突":
    !findings.length?"需人工判断关系":
    findings.every(f=>f.state==="consistent") && !missing.length?"指标表述一致，实验条件待核实":
    findings.some(f=>f.state==="consistent")?"仅部分条件或指标吻合":"证据不足，需核实";
  return {summary,findings,missing};
}
