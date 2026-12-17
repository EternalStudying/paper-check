import type { Paper } from "./types.ts";

export const kinds={
  journal:"期刊论文",conference:"会议论文",thesis:"学位论文",
  review:"综述",preprint:"预印本",book:"图书与章节",report:"报告"
};
type Kind=keyof typeof kinds;
export type PublicationFilter={from?:number;to?:number;kind?:Kind};
export type PublicationForm={from:string;to:string;kind:string};
export const emptyFilter:PublicationForm={from:"",to:"",kind:""};

export function filtersFromForm(input:PublicationForm):PublicationFilter|null {
  const result:PublicationFilter={};
  for(const key of ["from","to"] as const){
    const value=input[key];
    if(!value)continue;
    if(!/^[1-9]\d{3}$/.test(value))return null;
    result[key]=Number(value);
  }
  if(result.from && result.to && result.from>result.to)return null;
  if(input.kind){
    if(!Object.hasOwn(kinds,input.kind))return null;
    result.kind=input.kind as Kind;
  }
  return result;
}

const byType:Record<string,Kind>={
  article:"journal","journal-article":"journal",review:"review",
  "proceedings-article":"conference","conference-paper":"conference",
  dissertation:"thesis",preprint:"preprint","posted-content":"preprint",
  book:"book","book-chapter":"book",monograph:"book",report:"report"
};
export function publicationKind(p:Pick<Paper,"type"|"title">):Kind|undefined {
  const type=Object.hasOwn(byType,p.type)?byType[p.type]:undefined;
  // Crossref 通常只标注期刊文章。只补充题名明确自称综述的文献。
  if(type==="journal" && /(?:综述|系统评价|荟萃分析)|\b(?:a |systematic |scoping |literature |narrative |critical |comprehensive )review\b|\bmeta[- ]analysis\b/i.test(p.title))return "review";
  return type;
}
export function publicationLabel(p:Pick<Paper,"type"|"title">) {
  const kind=publicationKind(p);
  return kind?kinds[kind]:"其他类型";
}
export function matchesPublication(p:Pick<Paper,"type"|"title"|"year">,filter:PublicationFilter) {
  if(filter.from && (!p.year || p.year<filter.from))return false;
  if(filter.to && (!p.year || p.year>filter.to))return false;
  return !filter.kind || publicationKind(p)===filter.kind;
}

const providerTypes:Record<Kind,[string,string]>={
  // OpenAlex 的会议来源也会收录为 article，取回后由 catalog 归类并按实际类型复筛。
  journal:["article","journal-article"],conference:["conference-paper|article","proceedings-article"],
  thesis:["dissertation","dissertation"],review:["review|article","journal-article"],
  preprint:["preprint","posted-content"],book:["book|book-chapter","book"],report:["report","report"]
};
export function providerFilters(oa:boolean,{from,to,kind}:PublicationFilter) {
  const filters:string[]=[];
  if(from)filters.push((oa?"from_publication_date:":"from-pub-date:")+from+"-01-01");
  if(to)filters.push((oa?"to_publication_date:":"until-pub-date:")+to+"-12-31");
  if(kind){
    if(!oa && kind==="book")filters.push("type:book","type:book-chapter","type:monograph");
    else filters.push("type:"+providerTypes[kind][oa?0:1]);
  }
  return filters.join(",");
}
