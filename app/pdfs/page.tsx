import { Header, Footer } from "../../components/Site.tsx";
import { PdfLibrary } from "../../components/PdfLibrary.tsx";
import { Icon } from "../../components/Icon.tsx";

export const metadata={title:"PDF 文献库",description:"在浏览器内管理论文、检索全文并定位原文页码。"};
export default function PdfPage(){
  return <main className="bookshelf">
    <Header location="pdfs"/>
    <section className="shelf">
      <div className="page-heading"><h1>PDF 文献库</h1><a className="action-link" href="/"><Icon name="back" size={16}/>返回写作</a></div>
      <PdfLibrary/>
    </section>
    <Footer/>
  </main>;
}
