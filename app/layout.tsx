import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {title:"论证编译器",description:"逐句检查论文里的论断和引用，找证据，改稿，导出。"};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
