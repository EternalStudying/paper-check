import { useState } from "react";
import { KIND_LABEL, type Kind } from "../lib/types.ts";

const examples:Record<Kind,{before:string;mark:string;after:string;reason:string;advice:string}> = {
  missing: {
    before:"配送倒计时",mark:"改变了",after:"骑手选择路线的方式。",
    reason:"倒计时是否改变了骑手的路线选择，需要证据支持。",
    advice:"补充骑手的访谈记录，或引用对比倒计时启用前后配送路线的研究。"
  },
  causal: {
    before:"等餐时间越长，骑手就越着急，因此等餐",mark:"直接导致了",after:"交通违规。",
    reason:"等餐时间长和交通违规同时出现，能说明两者有因果关系吗？",
    advice:"赶时间、路况和配送距离也可能影响骑手的选择。要说「直接导致」，还得排除这些解释。"
  },
  general: {
    before:"从这家店门口几名骑手的经历来看，",mark:"全国所有骑手",after:"都把准时送达放在第一位。",
    reason:"一家店的几名骑手无法代表全国骑手。",
    advice:"把结论限定在观察范围内，例如「在这家店门口接受访谈的几名骑手都把准时送达放在第一位」。"
  },
  concept: {
    before:"在这里，骑手的选择体现了",mark:"时间正义",after:"。",
    reason:"文中没有定义「时间正义」，读者很难判断哪些行为体现了它。",
    advice:"说明你如何判断骑手能否支配时间，例如能否自行决定暂停接单以及暂停多久。"
  },
  citation: {
    before:"一项关于城市午间配送的研究也讨论过骑手如何分配等候时间",mark:"[3]",after:"。",
    reason:"示例论文的第 [3] 条参考文献标有「虚构」，无法支持原句。",
    advice:"核对文末条目，找到并读过真实来源后，再确认它能否支撑这句话。"
  }
};

export function Tour({privacy,omitted}:{privacy:string;omitted:string}) {
  const [kind,setKind] = useState<Kind>("causal");
  const example = examples[kind];
  return <section className="guide">
    <h2>五类论证疏漏</h2>
    <div className="kinds" role="group" aria-label="选择问题类型查看示例">
      {(Object.keys(examples) as Kind[]).map(k => <button key={k} data-kind={k} aria-pressed={kind===k}
        onClick={()=>setKind(k)}>{KIND_LABEL[k]}</button>)}
    </div>
    <div className="example" aria-live="polite">
      <div>
        <small>原句</small>
        <p>{example.before}<mark key={kind}>{example.mark}</mark>{example.after}</p>
      </div>
      <div>
        <small>为何标出</small>
        <p>{example.reason}</p>
        <p>{example.advice}</p>
      </div>
    </div>
    <div className="facts" id="guide">
      <h2>使用说明</h2>
      <div>
        <details open><summary>如何开始检查？</summary>
          <p>粘贴正文或导入 Word，选好章节后点「编译论证」。点开原句，就能查看批注、改写或找证据。修改后可重新编译。</p>
        </details>
        <details><summary>支持什么格式？有字数限制吗？</summary>
          <p>支持纯文本和 15 MB 以内的 .docx 文件。论文标题、节标题和每条参考文献请单独成行，在文献列表前写上「参考文献」。每次最多检查 6000 字、160 句，全文最多 6 万字。{omitted}</p>
        </details>
        <details><summary>论文会发到哪里？</summary><p>{privacy}</p></details>
        <details><summary>怎样保留修改和证据？</summary>
          <p>在「证据清单」里确认改写后的句子仍有文献支持，再从「导出全文」下载 Word、LaTeX 或复核清单。导出稿会重新排版，请保留原稿。</p>
        </details>
      </div>
    </div>
  </section>;
}
