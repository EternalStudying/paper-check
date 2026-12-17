import { endpoint, Notice, object, scope, str } from "../../../lib/server/api.ts";
import { ask } from "../../../lib/server/remote.ts";
import { contextAdvice, LIMITS } from "../../../lib/limits.ts";
import { findMarkers } from "../../../lib/cites.ts";
import type { Diagnostic } from "../../../lib/types.ts";

const kinds = ["missing", "causal", "general", "concept"] as const;
const prompt = `像严格且克制的论文编辑。context 是全文背景，只给 sentences 中的句子报错，按重要性排序，不超过 limit 条。
按下面的顺序判断，同一句可报多个独立问题，每类最多一条：
general 以偏概全：用少数例子或局部样本推出更大范围的结论。
causal 因果跳跃：句内用“因此、导致、所以”等从 A 推到 B，中间的推理不成立或缺了一环。
concept 概念不清：关键的理论概念没有界定，全文其他地方也没有解释，读者无法判断它指什么。
missing 缺证据：断言某种事实、影响、变化或学界现状，却没有引用、材料或数据。句中没有推理过程、只是直接下断言的，属于 missing，不是 causal。已有引用的句子不报。
只报会让论证站不住的硬伤。场景描写、过渡句、研究步骤、提问、作者说明自己要做什么、常识，以及 context 里已经给出依据的句子，都不要报。不评价文笔、排版和语病。
没问题返回 {"diagnostics":[]}，宁缺毋滥。reason 用一句大白话说清哪里站不住，direction 说明可以怎么补。
suggestion 会整句替换原句，所以必须是改好的完整句子：只改有问题的地方，其余信息、数字和引用标记原样保留，不得删减内容，不得新增事实、数据或文献，不要代写。通常把语气放缓、把范围缩小就能改好，尽量给出，实在做不到才留空字符串。
格式 {"diagnostics":[{"sentenceId":"s1","kind":"general","reason":"样本未覆盖所有人","direction":"限定讨论范围","suggestion":"部分受访者可能有这种体验。"}]}`;

export const POST = endpoint(async data => {
  const sentences = scope(data);
  const context = str(data.context);
  if (context.length > LIMITS.context) throw new Notice(contextAdvice);
  const cited = new Set(Array.isArray(data.cited) ? data.cited : []);
  // 报错太多等于没有重点，按句数限量。
  const limit = Math.min(20, Math.max(5, Math.ceil(sentences.length / 5)));
  const ids = new Set(sentences.map(s=>s.id));
  const result = await ask("compile", prompt, { limit, context, sentences, cited: sentences.filter(s => cited.has(s.id)).map(s => s.id) },
    v => Array.isArray(v.diagnostics) && v.diagnostics.length<=LIMITS.sentences*kinds.length && (!v.diagnostics.length || v.diagnostics.some(d=>
      object(d) && typeof d.sentenceId==="string" && ids.has(d.sentenceId) && kinds.some(k=>k===d.kind) &&
      [d.reason,d.direction].every(s=>!!str(s) && str(s).length<=600))));
  const diagnostics: Diagnostic[] = [];
  for (const d of result.diagnostics as unknown[]) {
    if (!object(d)) continue;
    const s = sentences.find(s => s.id === d.sentenceId);
    const kind = kinds.find(k => k === d.kind);
    if (!s || !kind || diagnostics.some(x => x.sentenceId === s.id && x.kind === kind)) continue;
    if (kind === "missing" && (cited.has(s.id) || findMarkers(s.text, []).length || /[（(](?:19|20)\d\d[a-z]?[）)]/.test(s.text))) continue;
    const [reason, direction] = [d.reason, d.direction].map(str);
    if (!reason || !direction || reason.length > 600 || direction.length > 600) continue;
    let suggestion = str(d.suggestion);
    const markers = (text:string) => findMarkers(text,[]).map(m => m.raw).join("|");
    const numbers = (text:string) => text.normalize("NFKC").match(/\d+(?:\.\d+)?%?/g) ?? [];
    const original = numbers(s.text).join("|");
    // 建议句会整句替换原文，明显变短说明丢了内容。
    if (suggestion.length > 6000 || suggestion.length < s.text.length * 0.6 || markers(s.text) !== markers(suggestion) ||
        numbers(suggestion).join("|") !== original) suggestion = "";
    diagnostics.push({ id: kind + ":" + s.id, kind, sentenceId: s.id, reason, direction, suggestion, state: "open" });
    if (diagnostics.length === limit) break;
  }
  return { diagnostics };
});
