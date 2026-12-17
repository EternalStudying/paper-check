import type { Author, Paper } from "./types.ts";

const isCjk = (s: string) => /[一-鿿]/.test(s);

const SURNAMES = "王李张刘陈杨黄赵吴周徐孙马朱胡郭何林高罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤柯柴庄温康施牛樊葛邢安齐易乔伍庞颜倪鲁耿聂焦左洪";
const COMPOUND = /^(?:欧阳|司马|上官|诸葛|东方|皇甫|尉迟|公孙|慕容|令狐|司徒|夏侯|端木|南宫|申屠)$/;

/** 文献库里的中文作者名。有的把名写在姓前面，有的把几位作者写在一起，按姓氏还原，拿不准就保持原来的顺序。 */
export function chineseNames(raw: string): Author[] {
  const one = (family: string) => ({ family, given: "" });
  const name = raw.normalize("NFKC").trim();
  const comma = /^([一-鿿]{1,2})\s*,\s*([一-鿿]{1,2})$/.exec(name);
  if (comma && (comma[1].length === 1 || COMPOUND.test(comma[1]))) return [one(comma[1] + comma[2])];
  return name.split(/[,，、;；]/).map(x => x.trim()).filter(Boolean).flatMap(part => {
    const [a, b, ...more] = part.split(/\s+/);
    if (!b) return [one(a)];
    if (more.length) return [one(part.replace(/\s+/g, ""))];
    const family = (s: string) => COMPOUND.test(s) || (s.length === 1 && SURNAMES.includes(s));
    if (family(a)) return [one(a + b)];
    if (family(b) || (b.length === 1 && a.length > 1)) return [one(b + a)];
    if (a.length > 1 && b.length > 1) return [one(a), one(b)];
    return [one(a + b)];
  });
}

export function splitName(name: string): Author {
  const n = name.trim();
  if (isCjk(n)) return { family: n.replace(/\s+/g, ""), given: "" };
  if (n.includes(",")) {
    const [family, given] = n.split(",", 2);
    return { family: family.trim(), given: given.trim() };
  }
  const parts = n.split(/\s+/);
  let i = parts.length - 1;
  while (i > 1 && /^(?:van|von|de|der|den|la|le|di|da|del|ten|ter)$/i.test(parts[i - 1])) i--;
  return { family: parts.slice(i).join(" "), given: parts.slice(0, i).join(" ") };
}

const authorText = (a: Author) => {
  if (isCjk(a.family)) return a.family + a.given;
  const initials = a.given.split(/[\s.-]+/).filter(Boolean).map((x) => x[0].toUpperCase()).join(" ");
  return `${a.family.toUpperCase()}${initials ? ` ${initials}` : ""}`;
};

const TYPE: Record<string, string> = {
  article: "J", "journal-article": "J", review: "J", book: "M", monograph: "M", "book-chapter": "M",
  dissertation: "D", "proceedings-article": "C", "conference-paper": "C", report: "R", preprint: "EB/OL", "posted-content": "EB/OL",
};

/** GB/T 7714 顺序编码制条目。缺的字段直接略去，不编造。 */
export function formatReference(p: Paper): string {
  if (p.citation) return p.citation;
  const cjk = isCjk(p.title);
  const names = p.authors.slice(0, 3).map(authorText);
  if (p.authors.length > 3) names.push(cjk ? "等" : "et al");
  const head = `${names.length ? `${names.join(", ")}. ` : ""}${p.title}[${TYPE[p.type] ?? "J"}]`;
  let src = [p.venue, p.year ? String(p.year) : ""].filter(Boolean).join(", ");
  if (p.volume) src += `${src ? ", " : ""}${p.volume}`;
  if (p.issue) src += `(${p.issue})`;
  if (p.pages) src += `${src ? ": " : ""}${p.pages}`;
  return `${head}. ${src ? `${src}.` : ""}${p.doi ? ` DOI:${p.doi}.` : ""}`.trim();
}

export function authorYear(p: Paper): string {
  const a = p.authors[0];
  const name = a ? (isCjk(a.family) ? a.family + a.given : a.family) : p.title.slice(0, 8);
  const more = p.authors.length > 1 ? (isCjk(name) ? "等" : " et al.") : "";
  return `（${name}${more}，${p.year ?? "年份不详"}）`;
}
