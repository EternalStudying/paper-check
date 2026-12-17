import { mentionsTopic } from "./keywords.ts";

type Reading = { value:string; unit:string; clause:string; literal:string; role:"start"|"end"|"amount" };
export type ReviewPoint = {kind:"condition"|"measurement"; label:string; note:string; excerpt:string; found:boolean};

// 只看紧邻本次读数的限定词，避免把「从 10% 提高到 20%」里的两个数字混为一谈。
function readingRole(prefix:string):Reading["role"] {
  const before=prefix.trimEnd().replace(/(?:大约|约为|约|接近|\b(?:approximately|roughly|about|nearly))$/i,"").trimEnd();
  if(/(?:从|由|起始值为|初始值为|\bfrom)$/i.test(before))return "start";
  if(/(?:至|到|达|到了|达到|变为|增为|降为|终值为|\b(?:to|reached|reaching))$/i.test(before))return "end";
  return "amount";
}

// 同时比较值、符号和单位。年份、参考文献编号和无单位数字不作为数据项。
export function readings(text:string):Reading[] {
  const rows:Reading[]=[];
  for(const clause of text.normalize("NFKC").replaceAll("−","-").split(/[。！？!?\n;；]|(?<!\d)\.\s+|(?<=\d)\.(?!\d)\s+/)){
    for(const m of clause.matchAll(/(?<![\d.])(?<!\d,)([+-]?\d+(?:\.\d+)?)\s*(%|MPa|GPa|kPa|mm|cm|kg|mg|°C|小时|天|分钟)(?![a-z0-9/])/gi)){
      const value=m[1].replace(/(\.\d*?)0+$/,"$1").replace(/\.$/,"");
      const role=readingRole(clause.slice(Math.max(0,m.index-45),m.index));
      rows.push({value,unit:m[2].toLowerCase(),literal:m[0],clause:clause.trim(),role});
    }
  }
  return rows;
}
function snippet(text:string,at:number) {
  const start=Math.max(0,at-75);
  const end=Math.min(text.length,at+105);
  return (start?"…":"")+text.slice(start,end)+(end<text.length?"…":"");
}

// 只报告可观察到的文字。即使所有数值都出现了，仍需核对指标、方向和对照组。
export function reviewEvidenceText(sentence:string,source:string):ReviewPoint[] {
  const rows:ReviewPoint[]=[];
  const dry=sentence.match(/(?:绝干|烘干|干燥|干)(?:陶粒|轻骨料|轻集料)(?:组)?/);
  if(dry) {
    const term=dry[0].includes("陶粒") ? /(?:绝干|烘干|干燥|干)陶粒|\b(?:dry|dried)[ -]+(?:ceramsite|expanded clay|leca)\b/i :
      /(?:绝干|烘干|干燥|干)轻[骨集]料|\b(?:dry|dried)[ -]+lightweight aggregates?\b/i;
    const at=source.search(term);
    rows.push({kind:"condition",label:dry[0]+(/对照/.test(sentence)?"作对照":""),found:at>=0,
      note:at>=0?"出现干态表述，需核对分组":"未找到对应干态表述",excerpt:at>=0?snippet(source,at):""});
  }
  if(mentionsTopic(sentence,"预湿")) {
    const found=mentionsTopic(source,"预湿");
    rows.push({kind:"condition",label:"预湿处理",found,note:found?"出现预湿表述，需核对条件":"未找到预湿表述",excerpt:""});
  }
  const values=readings(source);
  for(const check of readings(sentence)){
    const matches=values.filter(v=>v.value===check.value && v.unit===check.unit);
    const hit=matches.find(v=>v.role===check.role);
    const excerpt=hit??matches[0];
    const clause=check.clause.split(/[,，]/).find(s=>s.includes(check.literal))??check.clause;
    const offset=clause.indexOf(check.literal);
    const label=offset<0?check.literal:clause.slice(Math.max(0,offset-18),offset+check.literal.length).trim();
    rows.push({kind:"measurement",label,found:!!hit,note:hit?"数值与单位相同，需核对指标和方向":
      excerpt?"数值相同，但起点、变化幅度和终值不能互换":"未找到相同数值与单位",
      excerpt:excerpt?snippet(excerpt.clause,excerpt.clause.indexOf(excerpt.value)):""});
  }
  return rows;
}
