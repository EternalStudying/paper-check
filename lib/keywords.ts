import { norm } from "./text.ts";
import type { Paper } from "./types.ts";

// 第一项是显示名称，第二项用于英文检索，其余是可识别的拼写、缩写。
// 保持上位概念独立，例如轻骨料不等于陶粒。
const lexicon = [
  ["陶粒","ceramsite","expanded clay aggregate","expanded clay","leca"],
  ["轻骨料","lightweight aggregate","轻集料","light-weight aggregate"],
  ["混凝土","concrete","uhpc","lwac","混凝土材料"],
  ["土木工程","civil engineering","structural engineering","concrete","混凝土","土木"],
  ["建筑材料","construction materials","building materials","混凝土","concrete","cement","水泥","砂浆","mortar","lwac"],
  ["水泥","cement","cementitious"],["砂浆","mortar"],["超高性能混凝土","ultra high performance concrete","uhpc"],
  ["预湿","prewetting","预浸湿","pre-wetting","pre-wetted","prewetted","presoaked","pre-soaked","pre-saturated"],
  ["内养护","internal curing","自养护"],["自收缩","autogenous shrinkage","自生收缩","autogenous deformation"],
  ["干燥收缩","drying shrinkage","干缩"],["抗压强度","compressive strength","compression strength"],
  ["抗折强度","flexural strength"],["抗拉强度","tensile strength"],["抗裂","cracking resistance","crack resistance"],
  ["粉煤灰","fly ash"],["磷石膏","phosphogypsum"],["矿渣","slag"],["钢纤维","steel fiber","steel fibre"],
  ["沥青","asphalt","bitumen","bituminous"],["路面","pavement"],["吸声","sound absorption"],["孔隙率","porosity"],
  ["水处理","water treatment","wastewater","污水处理","废水处理"],["吸附","adsorption"],
  ["大学生","college students","university students","undergraduates"],["短视频","short video","short-form video","tiktok"],
  ["学习成绩","academic performance","学业成绩","学业表现","academic achievement"],
  ["心理学","psychology","psychological","心理"],["教育","education","教育学","educational","teaching","教学"],
  ["工作记忆","working memory"],["认知负荷","cognitive load"],["时间控制","time control","temporal control"],
  ["外卖骑手","food delivery riders","外卖员","配送骑手","delivery riders","food couriers"],
  ["平台劳动","platform labor","platform work","platform labour","gig work"],["算法管理","algorithmic management"],
  ["社会学","sociology","sociological"],["经济学","economics","economic"],
  ["机器学习","machine learning"],["大语言模型","large language models","大模型","llm","llms"],
  ["人工智能","artificial intelligence"],["计算机","computer science","computing"],["神经网络","neural network"],
  ["迁移学习","transfer learning"],["注意力机制","attention mechanism"],["深度学习","deep learning"]
];

const unique = <T,>(values:T[])=>[...new Set(values)];
const tokenize = (s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const known = new Map<string,string[]>();
// 对应多个领域的词优先认领自己的主词条。
for(const row of lexicon) for(const key of row) if(!known.has(tokenize(key))) known.set(tokenize(key),row);
for(const row of lexicon) for(const key of row.slice(0,2)) known.set(tokenize(key),row);
const phrases=[...known.keys()].sort((a,b)=>b.length-a.length);
const filler=/^(?:的|与|和|及|对|影响|研究|分析|关于|基于|实验|试验|作用|效果|of|on|in|the|a|an|and|or|for|to|with|by|effect|effects|study)$/;
const segmenter=new Intl.Segmenter("zh",{granularity:"word"});

function concepts(text:string):string[][] {
  const result:string[][]=[];
  let rest=tokenize(text);
  function add(words:string[]) {
    if(!result.some(row=>row[0]===words[0]))result.push(words);
  }
  while(rest) {
    const phrase=phrases.find(p=>rest.startsWith(p) && (!/[a-z0-9]$/.test(p) || !/[a-z0-9]/.test(rest[p.length]||"")));
    if(phrase){
      add(known.get(phrase)!);
      rest=rest.slice(phrase.length).trimStart();
      continue;
    }
    const block=rest.match(/^[\u3400-\u9fff]+|^[a-z0-9]+|^\S+/u)![0];
    // 不让前面的“的、及、与”等连词吞掉紧随其后的专业词。
    const nextTerm=block.search(/^[的与和及对]/)===0 && phrases.some(p=>block.startsWith(p,1));
    const word=nextTerm ? block[0] : block.length>4 && /[\u3400-\u9fff]/.test(block)
      ? segmenter.segment(block).containing(0)!.segment : block;
    if(word.length>1 && !filler.test(word))add([word]);
    rest=rest.slice(word.length).trimStart();
  }
  return result;
}

export type KeywordPlan = {
  topics:string[][]; fields:string[][]; queries:string[]; materialCondition:boolean; exact:boolean;
};
export function keywordPlan(term:string,field="",exact=false):KeywordPlan {
  if(exact) return {topics:[[tokenize(term)]],fields:field ? [[tokenize(field)]] : [],
    queries:[[term.trim(),field.trim()].filter(Boolean).join(" ")],materialCondition:false,exact};
  const clean=term.normalize("NFKC").trim().replace(/(?:实验组|试验组|对照组|处理组|样品组|组别|组)(?=$|[\s,，、])/g,
    (suffix,offset:number,raw:string)=>/[\u3400-\u9fff]{2}$/.test(raw.slice(0,offset)) && !/(基因|蛋白|小|模|重|分|机|群|课题|组合)$/.test(raw.slice(0,offset)) ? "" : suffix);
  // 干态是实验条件。保留中文原词，另查预湿对比研究，不能将其当成干态的同义词。
  const materialCondition=/(?:^|\s)干(?:燥)?(?:陶粒|轻骨料|轻集料)/.test(clean);
  const base=materialCondition?clean.replace(/干(?:燥)?(?=陶粒|轻骨料|轻集料)/g,""):clean;
  const topics=concepts(base);
  const fields=concepts(field);
  if(!topics.length && norm(term)) topics.push([tokenize(term)]);
  if(!fields.length && norm(field)) fields.push([tokenize(field)]);
  const primary=[clean,field.trim()].filter(Boolean).join(" ");
  const all=[...topics,...fields];
  const queries=[primary];
  if(/[\u3400-\u9fff]/.test(primary) && all.some(r=>r.length>1)){
    const english=all.map(row=>row[1]||row[0]);
    if(materialCondition)queries.push("dry "+unique(english).join(" "));
    if(materialCondition && !english.includes("prewetting") && (!field.trim() || /混凝土|土木|建筑材料|水泥|砂浆|concrete/i.test(field)))english.push("prewetting");
    queries.push(unique(english).join(" "));
  }
  return {topics,fields,queries:unique(queries),materialCondition,exact};
}

function contains(text:string,word:string,exact=false) {
  const key=tokenize(word);
  if(!key)return false;
  if(/[\u3400-\u9fff]/.test(key))return text.replaceAll(" ","").includes(key.replaceAll(" ",""));
  const hay=" "+text+" ";
  if(exact)return hay.includes(" "+key+" ");
  return hay.includes(" "+key+" ") || (key.length>3 && hay.includes(" "+key+"s ")) ||
    (key.length>4 && key.endsWith("s") && hay.includes(" "+key.slice(0,-1)+" "));
}
const matches=(text:string,row:string[],exact=false)=>row.some(word=>contains(text,word,exact));
const tags=(text:string)=>lexicon.filter(row=>matches(text,row)).map(row=>row[0]);

export type KeywordHit = {
  paper:Paper; source:string; titleHits:string[]; abstractHits:string[];
  titleTags:string[]; abstractTags:string[]; score:number; complete:boolean; dryMention:boolean;
};
export function scoreCandidate(paper:Paper,plan:KeywordPlan,source:string,position:number):KeywordHit|null {
  const title=tokenize(paper.title);
  if(!paper.url || !title || /^(?:component|dataset|paratext|peer-review|grant|journal-issue|journal-volume|supplementary-material|erratum|retraction)$/i.test(paper.type)
    || /^(?:图|表|fig(?:ure)?|table|supplementary (?:table|figure)|附图|附表)\s*[sS]?\d/i.test(title)
    || /^(?:correction to|erratum to|retracted|retraction notice)\b/i.test(title))return null;
  const abstract=tokenize(paper.abstract.slice(0,12000));
  const inTitle=(row:string[])=>matches(title,row,plan.exact);
  const inEither=(row:string[])=>inTitle(row)||matches(abstract,row,plan.exact);
  // 领域是硬条件，不能只因期刊名相同或数据库排位靠前就保留。
  if(!plan.fields.every(inEither))return null;
  const hit=plan.topics.filter(inEither);
  if(!hit.length || hit.length*2<plan.topics.length)return null;
  const matched=[...new Map([...hit,...plan.fields].map(row=>[row[0],row])).values()];
  const titleHits=matched.filter(inTitle).map(r=>r[0]);
  const abstractHits=matched.filter(r=>!inTitle(r)).map(r=>r[0]);
  const complete=hit.length===plan.topics.length;
  const dryMention=plan.materialCondition && /干(?:燥)?(?:陶粒|轻骨料|轻集料)|\b(?:dry|dried) (?:ceramsite|lightweight aggregate|expanded clay)/.test(title+" | "+abstract);
  const score=(dryMention?12:0)+titleHits.length*10+abstractHits.length*4+(paper.doi?1:0)+(paper.year?1:0)+1/(position+1)
    +(plan.materialCondition && /干陶粒|干燥陶粒|预湿|pre ?wet|dry ceramsite|moisture content/.test(title)?6:0);
  return {paper:{...paper,abstract:""},source,titleHits,abstractHits,titleTags:tags(title),abstractTags:tags(abstract),score,complete,dryMention};
}

// 原句只在浏览器中使用，不参与生成发给文献库的请求。
export function contextTerms(sentence:string,plan:KeywordPlan) {
  const seen=new Set([...plan.topics,...plan.fields].map(row=>row[0]));
  const source=tokenize(sentence);
  const recognized=lexicon.filter(row=>!seen.has(row[0]) && row.some(word=>known.get(tokenize(word))===row && contains(source,word)))
    .map(row=>row[0]).slice(0,8);
  if(recognized.length)return recognized;
  // 词表外的方向只用较长的原词与题名比对，避免把单字、数字或常见虚词当作主题。
  const tokens=Array.from(segmenter.segment(source),s=>s.segment);
  return unique(tokens.filter(t=>!seen.has(t) && !filler.test(t) &&
    /^(?:[\u3400-\u9fff]{3,}|[a-z]{6,})$/.test(t) &&
    !/^(?:研究表明|结果表明|significant|results|studies|between|research|increase|decrease|higher|lower)$/.test(t))).slice(0,5);
}
export function orderHits(hits:KeywordHit[],context:string[]=[]) {
  const ranked=hits.map(hit=>{
    const title=tokenize(hit.paper.title);
    const extra=context.filter(t=>!known.has(tokenize(t)) && contains(title,t,true));
    const item=extra.length ? {...hit,titleTags:unique([...hit.titleTags,...extra])} : hit;
    const weight=item.score+context.reduce((n,t)=>n+(item.titleTags.includes(t)?9:item.abstractTags.includes(t)?3:0),0);
    return {item,weight};
  });
  return ranked.sort((a,b)=>Number(b.item.complete)-Number(a.item.complete)||b.weight-a.weight).map(r=>r.item);
}
