const SITES = [["cnki.net","知网"],["cqvip.com","维普"],["wanfangdata.com.cn","万方"],["cnki.com.cn","知网"]] as const;
export const siteQuery = SITES.slice(0, 3).map(([host]) => "site:" + host).join(" OR ");

/** 链接确实属于中文文献平台时返回平台名，不看路径和网页标题。 */
export function siteOf(url: string) {
  try {
    const host = new URL(url).hostname.replace(/\.$/, "");
    return SITES.find(([site]) => host === site || host.endsWith("." + site))?.[1] ?? "";
  } catch { return ""; }
}

const source = /[《]?([^\s《》\d:：,，。！？；-][^《》\n:：。！？；]{0,30}?)[》]?\s*[,，]?\s*((?:19|20)\d{2})\s*年\s*第?\s*0*(\d{1,3})\s*期(?:[（(]?\s*(\d+)\s*[-–—]\s*(\d+))?/;

/** 从平台的网页标题和摘要片段里取题录。取不到刊名和年份的，多半是检索页、报纸或栏目页。 */
export function siteRecord(pageTitle: string, summary: string) {
  let title = pageTitle.replace(/\s*[-_|｜—]\s*(?:中国知网|手机知网|知网阅读|知网|万方|维普|CNKI|VIP|CQVIP|Wanfang)[^-_|｜—]*$/i, "").trim();
  const tail = /\s*[-_]\s*([^-_]{2,40}?)\s*((?:19|20)\d{2})年0*(\d{1,3})期$/.exec(title);
  if (tail) title = title.slice(0, tail.index).trim();
  const cited = /出处[:：]/.test(summary) ? source.exec(summary.slice(summary.search(/出处[:：]/) + 3))
    : source.exec(summary.split("\n").slice(-2).join(" ").trim());
  const venue = tail?.[1] ?? cited?.[1] ?? "";
  const marked = /摘\s*要\s*[:：]?\s*([\s\S]+)/.exec(summary)?.[1];
  const body = marked ?? summary.split("\n").filter(line => !line.includes(title) && line.trim() !== venue && !/^(?:19|20)\d{2}年\d{1,3}期$/.test(line.trim())).join(" ");
  return {
    title,
    venue,
    year: Number(tail?.[2] ?? cited?.[2]) || null,
    issue: tail?.[3] ?? cited?.[3] ?? "",
    pages: cited?.[4] ? `${cited[4]}-${cited[5]}` : "",
    abstract: body.replace(/(?:关键词|\[?著录项目)[\s\S]*$/, "").replace(/\s+/g, " ").trim().slice(0, 1500)
  };
}
