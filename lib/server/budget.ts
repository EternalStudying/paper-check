import { randomUUID } from "node:crypto";
import { Notice, object, type Data } from "./api.ts";
import { renderBudgetRequired, serviceMode } from "./access.ts";

// 全站单一账本，金额单位为百万分之一元。仅允许官方 Flash 文本和独立搜索。
// https://api-docs.deepseek.com/zh-cn/quick_start/pricing/ 取高峰、缓存未命中价格。
const ceiling = 5_000_000;
const inputRate = 2, outputRate = 8, searchCost = 5_000;
export const outputLimit = 8192;
const unavailable = () => new Notice("无法确认全站 AI 预算，已暂停付费请求。可继续使用本地检查。", 503);

// 单条写语句在数据库端判断余额并记账，避免不同实例先查余额、再同时扣款。
// 不创建账本、不按日期清零。只有随机请求号和金额离开应用，绝不发送稿件。
const reserve = `INSERT INTO paper_budget (id, micros, pending)
  SELECT ?, ?, ? WHERE (SELECT COALESCE(SUM(micros),0) FROM paper_budget) <= ?`;
const settle = `UPDATE paper_budget SET micros=?, pending=0
  WHERE id=? AND pending=1 AND micros=?`;

async function execute(sql:string, values:(number|string)[]) {
  const url = process.env.PAPER_BUDGET_URL?.trim();
  const token = process.env.PAPER_BUDGET_TOKEN?.trim();
  if (!url || !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.turso\.io\/?$/i.test(url) || !token) throw unavailable();
  const args = values.map(value => ({type:typeof value==="number"?"integer":"text", value:String(value)}));
  try {
    const response = await fetch(url.replace(/\/$/,"") + "/v2/pipeline", {
      method:"POST", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(8000),
      headers:{"Content-Type":"application/json", Authorization:"Bearer "+token},
      body:JSON.stringify({requests:[{type:"execute",stmt:{sql,args}},{type:"close"}]})
    });
    if (!response.ok) { await response.body?.cancel(); throw unavailable(); }
    const [result] = (await response.json()).results;
    const count = result?.response?.result?.affected_row_count;
    if (result?.type!=="ok" || result.response?.type!=="execute" || (count!==0 && count!==1)) throw unavailable();
    return count;
  } catch { throw unavailable(); }
}

export async function reservePaidRequest(url:string, body:RequestInit["body"]) {
  if (!renderBudgetRequired()) return;
  if (serviceMode()!=="online" || typeof body!=="string") throw unavailable();
  const search = url==="https://api.deepseek.com/v1/tools/search";
  let amount=searchCost;
  if (!search) {
    const request = JSON.parse(body);
    if (url!=="https://api.deepseek.com/chat/completions" || request.model!=="deepseek-flash" ||
        request.max_tokens!==outputLimit || request.thinking?.type!=="disabled" ||
        request.tools || request.stream || request.n!==undefined) throw unavailable();
    // 请求只含两条纯文本消息。按 UTF-8 字节数加模板余量预留输入，限制最大输出。
    amount = (Buffer.byteLength(body)+2048)*inputRate + outputLimit*outputRate;
  }
  const id=randomUUID();
  if (!await execute(reserve,[id,amount,search?0:1,ceiling-amount])) {
    throw new Notice("全站累计 5 元 AI 预算不足以支付本次请求。可继续使用本地检查。",503);
  }
  // 搜索按次保守记账。超时、取消、账单缺失或不一致均不自动退还预留。
  if (search) return;
  return async (data:Data) => {
    const u=data.usage;
    if (!object(u)) return;
    const input=u.prompt_tokens, output=u.completion_tokens;
    if (typeof input!=="number" || !Number.isSafeInteger(input) || input<1 ||
        typeof output!=="number" || !Number.isSafeInteger(output) || output<0 ||
        u.total_tokens!==input+output) return;
    const cost=input*inputRate+output*outputRate;
    // 实际用量超出预估时冻结剩余额度，等待管理员核账。
    if (!await execute(settle,[cost>amount ? ceiling : cost,id,amount]) || cost>amount) throw unavailable();
  };
}
