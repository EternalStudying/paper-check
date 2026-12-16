import { LIMITS, pdfAdvice, scanAdvice } from "./limits.ts";

export async function pdfPages(bytes: Uint8Array) {
  if (bytes.length > LIMITS.file) throw new Error("PDF 超过 15 MB，请压缩后重试。");
  if (new TextDecoder().decode(bytes.subarray(0,5)) !== "%PDF-") throw new Error("文件不是有效的 PDF，请换一个文件。");
  const { getDocumentProxy, extractText } = await import("unpdf");
  const doc = await getDocumentProxy(bytes, { verbosity: 0 });
  try {
    if (doc.numPages > LIMITS.pages) throw new Error(pdfAdvice);
    const { text } = await extractText(doc, {mergePages:false});
    if (text.join("").length > LIMITS.pdf) throw new Error(pdfAdvice);
    if (!text.join("").trim()) throw new Error(scanAdvice);
    return text;
  } finally { await doc.loadingTask.destroy(); }
}
