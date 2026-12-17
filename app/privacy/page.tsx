import { Header, Footer } from "../../components/Site";
import { Icon } from "../../components/Icon";

export const metadata={title:"数据与隐私",description:"稿件如何保存在浏览器，使用各项联网功能时会发送哪些内容。"};

export default function Privacy(){
  return <main className="reading-page">
    <Header location="privacy"/>
    <div className="page-heading"><h1>数据与隐私</h1>
      <a href="/" className="action-link">回到首页<Icon name="right" size={16}/></a>
    </div>
    <article className="privacy-copy">
      <section><h2>稿件存在哪里？</h2>
        <p>稿件、批注、检索结果和选用的证据保存在当前浏览器中。网站不建立服务器稿件库，在其他设备或浏览器里无法直接取回。</p>
        <p>在「我的稿件」里可以下载和导入备份。备份文件包含正文和校阅资料，未经加密，请妥善保管。删除站内稿件不会删除已经下载的文件。</p>
        <p>在「我的稿件」里打开稿件旁的菜单，可删除该稿及其关联记录。清除站点数据也会删除所有本地稿件，请提前导出。在共用设备上，使用后请删除稿件并退出联网服务。</p>
      </section>
      <section><h2>什么时候会发送稿件？</h2>
        <p>粘贴、导入、编辑、切换检查方式和本地检查都由浏览器完成。选择联网操作后，本站服务器会转发对应内容。</p>
        <dl>
          <div><dt>AI 检查</dt><dd>点击编译后，论文全文和待查句子会发送给 DeepSeek。即使只检查一节或一句，全文也会作为背景发送。</dd></div>
          <div><dt>核对引用</dt><dd>AI 检查会将文献题名或条目信息发送给 OpenAlex、Crossref 或 DeepSeek 搜索。</dd></div>
          <div><dt>智能检索</dt><dd>当前论断、候选文献和可读取的文献内容会发送给 DeepSeek。检索词会发送给相应文献库和搜索服务。</dd></div>
          <div><dt>关键词检索</dt><dd>联网查询时，只提交选定的年份、文献类型和界面列出的检索词，包括你填写的领域、点选的相关词和自动扩展词。默认由浏览器结合原句排序。启用 AI 语义检索后，原句会发给本站服务端的离线模型，不会随查询自动发给外部文献库。桌面版在本机运行。</dd></div>
          <div><dt>翻译摘要</dt><dd>点击翻译后，仅把当前文献的摘要节选发给本站服务端的离线英中模型。桌面版在本机运行。不会发送你的原句或个人摘录。</dd></div>
          <div><dt>PDF 文献库</dt><dd>导入的 PDF 副本、逐页文字和题录保存在当前浏览器中。全文检索与页码定位不上传文件。移除库内副本会保留已摘录的证据，清除站点数据会删除文献库。稿件备份不含 PDF，请保留原件。</dd></div>
          <div><dt>智能检索中上传文献</dt><dd>浏览器提取 PDF 文字后，会将文字、文献标题和当前论断发送给 DeepSeek。请仅使用有权分享的内容。</dd></div>
          <div><dt>导出</dt><dd>下载 Word、LaTeX 和复核清单在浏览器内完成。「在 Overleaf 打开」会将导出稿全文发送给 Overleaf。</dd></div>
        </dl>
        <p>外部服务如何处理数据，请查阅各服务的隐私政策。涉及未公开研究或保密材料时，请确认授权范围，或只使用本地功能。</p>
      </section>
      <section><h2>访问和用量</h2>
        <p>启用访问码的站点使用有效期为 7 天的会话 Cookie。服务器记录会话标识的摘要和用量计数，限额按访问码或来源区分。到期记录在后续请求中清理，退出联网服务会撤销当前会话。</p>
      </section>
    </article>
    <Footer/>
  </main>;
}
