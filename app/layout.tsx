import type { Metadata, Viewport } from "next";
import "@fontsource/noto-serif-sc/400.css";
import "@fontsource/noto-serif-sc/500.css";
import "./style.css";
import "./workspace.css";
import "./actions.css";
import "./pdf-library.css";

export const viewport: Viewport = {themeColor:"#faf8f2",colorScheme:"light"};
export const metadata: Metadata = {
  applicationName:"论证编译器",
  title:{default:"论证编译器 · 中文论文校阅与文献核对",template:"%s · 论证编译器"},
  description:"逐句审读论文，标出推理疏漏，查找文献依据。支持本地检查、文献复核和 Word、LaTeX 导出。",
  ...(process.env.SITE_ORIGIN ? {
    metadataBase:new URL(process.env.SITE_ORIGIN),
    openGraph:{siteName:"论证编译器",locale:"zh_CN",type:"website",
      images:[{url:"/art/share.jpg",width:1200,height:630,alt:"论证编译器 · 好的论证，经得起追问。"}]},
    twitter:{card:"summary_large_image",images:["/art/share.jpg"]}
  } : {})
};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="zh-CN">
    <head>
      <link rel="preload" href="/fonts/titles.woff" as="font" type="font/woff" crossOrigin="anonymous"/>
    </head>
    <body>{children}</body>
  </html>;
}
