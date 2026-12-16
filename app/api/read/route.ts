import { endpoint, Notice, required } from "../../../lib/server/api.ts";
import { claimOf, read } from "../../../lib/server/reading.ts";
import { LIMITS, pdfAdvice, scanAdvice } from "../../../lib/limits.ts";

export const POST = endpoint(async data => {
  const claim = claimOf(data);
  const title = required(data.title,1000,"请提供文献题名。");
  const pages = data.pages;
  if (!Array.isArray(pages) || pages.some(p => typeof p !== "string") || !pages.join("").trim()) throw new Notice(scanAdvice);
  if (pages.length > LIMITS.pages || pages.join("").length > LIMITS.pdf) throw new Notice(pdfAdvice);
  return read(claim,title,pages);
}, 1024 * 1024);
