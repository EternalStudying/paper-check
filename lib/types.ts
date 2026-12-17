export type Sentence = { id: string; text: string; gap?: string };
export type Paragraph = { id: string; sentences: Sentence[] };
export type Section = { id: string; title: string; paragraphs: Paragraph[] };
export type Doc = { title: string; sections: Section[]; references: string[]; referenceNumbers?: number[] };

export type Kind = "missing" | "causal" | "general" | "concept" | "citation";

export const KIND_LABEL: Record<Kind, string> = {
  missing: "缺证据",
  causal: "因果跳跃",
  general: "以偏概全",
  concept: "概念不清",
  citation: "引用存疑",
};

/** 一处报错。state 只记录用户或编译给出的结论，是否因证据而解决由 desk.ts 推算。 */
export type Diagnostic = {
  id: string;
  kind: Kind;
  sentenceId: string;
  reason: string;
  direction: string;
  suggestion: string;
  state: "open" | "ignored" | "edited" | "resolved";
};

export type Relation = "supports" | "opposes" | "qualifies" | "unclear";
export type ReadLevel = "全文" | "仅摘要" | "仅题录";
export type Author = { family: string; given: string };

export type Paper = {
  key: string;
  title: string;
  authors: Author[];
  year: number | null;
  venue: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  url: string;
  type: string;
  abstract: string;
  verified: boolean;
  level: ReadLevel;
  relation: Relation;
  reason: string;
  quote: string;
  quotePage: number | null;
  hasPdf: boolean;
  /** 用户从知网等平台粘贴的引用格式，导出时原样使用 */
  citation?: string;
  manual?: boolean;
  userExcerpt?: boolean;
  localPdf?:string;
  pdfOffset?:number;
};

/** 用户为某个论断选用的一条证据 */
export type Evidence = { sentenceId: string; paper: Paper; confirmedByUser: boolean; needsReview?: boolean; original?:string };

export type CiteCheck = {
  sentenceId: string;
  marker: string;
  reference: string | null;
  status: "found" | "year-mismatch" | "not-found" | "dangling" | "placeholder" | "skipped";
  detail: string;
};

export type EvidenceEvent =
  | { type: "step"; text: string }
  | { type: "papers"; papers: Paper[] }
  | { type: "paper"; paper: Paper }
  | { type: "done"; note: string }
  | { type: "error"; message: string };
