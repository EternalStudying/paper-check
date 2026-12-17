import { Header, Footer } from "../components/Site";
import { Icon } from "../components/Icon";

export const metadata={title:"页面未找到"};
export default function NotFound() {
  return <main className="reading-page"><Header/>
    <div className="empty-view"><h1>页面未找到</h1>
      <a href="/" className="action-link">返回首页<Icon name="right"/></a></div>
    <Footer/></main>;
}
