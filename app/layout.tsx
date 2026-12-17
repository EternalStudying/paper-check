import type { Metadata } from "next";
import "@fontsource/noto-serif-sc/400.css";
import "@fontsource/noto-serif-sc/500.css";
import "./style.css";

export const metadata: Metadata = {title:"论证编译器",description:"逐句审读论文，标出推理疏漏，查找文献依据。"};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="zh-CN">
    <head>
      <link rel="preload" href="/fonts/titles.woff" as="font" type="font/woff" crossOrigin="anonymous"/>
      <link rel="preload" href="/fonts/brush.woff" as="font" type="font/woff" crossOrigin="anonymous"/>
      <link rel="preload" href="/art/mountains.webp" as="image" fetchPriority="high"/>
    </head>
    <body>{children}</body>
  </html>;
}
