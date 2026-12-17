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
    reason:"第 [3] 条还没填入出处，读者无法按它找到原文。",
    advice:"核对文末条目，找到并读过真实来源后，再确认它能否支撑这句话。"
  }
};

export function Tour() {
  const kinds=Object.keys(examples) as Kind[];
  return <section className="guide">
    <h2>五类论证疏漏</h2>
    <div className="kinds" role="radiogroup" aria-label="选择问题类型查看示例">
      {kinds.map(k=><label key={k} data-kind={k}>
        <input type="radio" name="kind" value={k} defaultChecked={k==="causal"} aria-controls={"example-"+k}/>
        {KIND_LABEL[k]}
      </label>)}
    </div>
    {kinds.map(k=>{
      const example=examples[k];
      return <div key={k} className="example" id={"example-"+k} data-kind={k}>
        <div>
          <small>原句</small>
          <p>{example.before}<mark>{example.mark}</mark>{example.after}</p>
        </div>
        <div>
          <small>为何标出</small>
          <p>{example.reason}</p>
          <p>{example.advice}</p>
        </div>
      </div>;
    })}
    <div className="facts" id="guide">
      <h2>常见问题</h2>
      <div>
        <details open><summary>怎么开始？</summary>
          <p>粘贴正文或导入 .docx、UTF-8 编码的 .txt 文件。选择检查方式后点「编译论证」。长文可按节检查，也可以在按钮旁选择「编译全文」。</p>
        </details>
        <details><summary>如何让章节和文献正确分行？</summary>
          <p>标题、节标题和每条文献各占一行。用「一、研究背景」这类编号划分章节，在文献列表前另起一行写「参考文献」。</p>
        </details>
        <details><summary>文件有多大限制？</summary>
          <p>全文最多 6 万字，按每节 6000 字、160 句自动分组。单个 Word 或 PDF 文件最多 15 MB。文献 PDF 最多 120 页、20 万字，需包含可复制的文字。</p>
        </details>
        <details><summary>两种检查方式有什么区别？</summary>
          <p>本地检查识别常见措辞，核对文内引用与文末条目。AI 检查使用全文作为背景，并联网核对题录。两种结果分别保存，切换不会发送论文。</p>
          <p>没有标记的句子仍可能有问题。查到题录只说明存在对应记录，文献是否支持原句仍需阅读原文。</p>
        </details>
        <details><summary>如何处理原句和证据？</summary>
          <p>点带下划线的句子，可以修改、忽略或找证据。在「PDF 文献库」中可以检索本机文献，选取原文并保存页码。手动录入时填写文献条目和原文摘录。改写已选证据对应的句子后，在「证据清单」中重新确认。</p>
          <p>「撤证」让你查看失去某篇文献后，哪些论断还剩其他依据。撤证不会删除引用或改变导出内容。</p>
        </details>
        <details><summary>怎样保留修改？</summary>
          <p>稿件只存于当前浏览器。换设备或清除数据前，在「我的稿件」中点稿件旁的「⋯」，选择「下载备份」。在新设备上选择「导入备份」，就能接着校阅。导入会新建一份稿件。</p>
          <p>Word 和 LaTeX 按正文重新排版。图片、表格、脚注和尾注不会导出，请保留原文件。复核清单可另行下载，包含原句、问题和证据摘录。</p>
        </details>
      </div>
    </div>
  </section>;
}
