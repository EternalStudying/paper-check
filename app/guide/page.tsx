import { Header, Footer } from "../../components/Site";
import { Tour } from "../../components/Tour";
import { Icon } from "../../components/Icon";

export const metadata={title:"使用指南",description:"从导入论文、定位论断到核对文献和导出改稿。"};

export default function Guide(){
  return <main className="reading-page">
    <Header location="guide"/>
    <div className="page-heading">
      <h1>使用指南</h1>
      <a href="/" className="action-link">开始校阅<Icon name="right" size={16}/></a>
    </div>
    <Tour/>
    <Footer/>
  </main>;
}
