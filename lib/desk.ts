import type { Diagnostic, Doc, Evidence, Kind } from "./types.ts";
import { existingReference, findMarkers, placeholderReference } from "./cites.ts";
import { siteOf } from "./sites.ts";

/** 一个论断背后的一条支撑：原文已有的引用，或用户新选用的文献 */
export type Support = { sentenceId: string; key: string; label: string };

export const refKey = (i: number) => `ref:${i}`;

/** 数据库核实过的可以选用。只在知网等平台有的，要用户读过并粘贴了引用格式才算。 */
export const counts = (e: Evidence) => !e.needsReview && e.paper.relation !== "opposes" && (e.paper.manual
  ? e.confirmedByUser && !!e.paper.citation && !!e.paper.quote
  : !e.paper.verified
  ? e.confirmedByUser && !!e.paper.citation && !!siteOf(e.paper.url)
  : e.confirmedByUser || (e.paper.relation === "supports" && e.paper.level !== "仅题录"));

export function invalidateEvidence(items:Evidence[], id:string) {
  return items.map(e => e.sentenceId === id ? {...e,needsReview:true} : e);
}

export function supportsOf(doc: Doc, evidence: Evidence[]): Support[] {
  const out: Support[] = [];
  const seen = new Set<string>();
  const add = (s: Support) => {
    const id = `${s.sentenceId}|${s.key}`;
    if (!seen.has(id)) {
      seen.add(id);
      out.push(s);
    }
  };
  for (const s of allSentences(doc))
    for (const m of findMarkers(s.text, doc.references, doc.referenceNumbers))
      for (const i of m.refs) if (!placeholderReference(doc.references[i])) add({ sentenceId: s.id, key: refKey(i), label: doc.references[i] });
  for (const e of evidence) if (counts(e)) {
    const i = existingReference(doc.references,e.paper);
    add({sentenceId:e.sentenceId,key:i >= 0 ? refKey(i) : e.paper.key,label:i >= 0 ? doc.references[i] : e.paper.title});
  }
  return out;
}

export const allSentences = (doc: Doc) => doc.sections.flatMap((s) => s.paragraphs.flatMap((p) => p.sentences));

/** 撤证后，原本有支撑、现在一条都不剩的句子 */
export function collapsed(supports: Support[], withdrawn: Set<string>): string[] {
  const alive = new Set(supports.filter(s => !withdrawn.has(s.key)).map(s => s.sentenceId));
  return [...new Set(supports.map(s => s.sentenceId))].filter(id => !alive.has(id));
}

/** 加上撤证和证据的影响之后，页面上真正要显示的报错 */
export function viewDiagnostics(diags: Diagnostic[], supports: Support[], withdrawn: Set<string>): Diagnostic[] {
  const alive = new Set(supports.filter((s) => !withdrawn.has(s.key)).map((s) => s.sentenceId));
  const view = diags.map((d) =>
    d.kind === "missing" && d.state === "open" && alive.has(d.sentenceId) ? { ...d, state: "resolved" as const } : d,
  );
  for (const id of collapsed(supports, withdrawn)) {
    const prior = view.find(d => d.sentenceId === id && d.kind === "missing");
    if (prior) {
      if (prior.state === "resolved") view[view.indexOf(prior)] = { ...prior, state: "open" };
      continue;
    }
    view.push({
      id: `withdrawn:${id}`,
      kind: "missing",
      sentenceId: id,
      reason: "撤掉证据后，这句话没有其他文献支撑了。",
      direction: "放回证据，或者再找一条独立的文献。",
      suggestion: "",
      state: "open",
    });
  }
  return view;
}

/** 重新编译只覆盖本次检查的句子，其他句子的结论原样保留 */
export function mergeCompile(old: Diagnostic[], fresh: Diagnostic[], targets: string[], kinds: Kind[]): Diagnostic[] {
  const hit = new Set(targets);
  const scope = new Set(kinds);
  fresh = fresh.filter(d => hit.has(d.sentenceId) && scope.has(d.kind));
  const kept = old.filter((d) => !hit.has(d.sentenceId) || !scope.has(d.kind));
  const prior = old.filter((d) => hit.has(d.sentenceId) && scope.has(d.kind));
  const same = (a: Diagnostic, b: Diagnostic) => a.sentenceId === b.sentenceId && a.kind === b.kind && (a.kind !== "citation" || a.id === b.id);
  const gone = prior.filter((d) => !fresh.some((f) => same(f, d))).map((d) => ({ ...d, state: "resolved" as const }));
  const next = fresh.map((f) => {
    const was = prior.find((d) => same(f, d));
    return was?.state === "ignored" ? { ...f, state: "ignored" as const } : f;
  });
  return [...kept, ...gone, ...next];
}

export function replaceSentence(doc: Doc, id: string, text: string): Doc {
  return {
    ...doc,
    sections: doc.sections.map((s) => ({
      ...s,
      paragraphs: s.paragraphs.map((p) => ({
        ...p,
        sentences: p.sentences.map((x) => (x.id === id ? { ...x, text } : x)),
      })),
    })),
  };
}
