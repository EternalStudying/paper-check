"use client";

import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";

export function Header({children,onHome,onLibrary,inside,location}:{
  children?:ReactNode;onHome?:()=>void;onLibrary?:()=>void;inside?:boolean;location?:"library"|"guide"|"privacy"|"pdfs";
}) {
  return <header className="mast">
    <a className="brand" href="/" onClick={e=>{
      if(onHome && !e.ctrlKey && !e.metaKey && !e.shiftKey) {e.preventDefault();onHome();}
    }}>论证编译器</a>
    <nav aria-label="主导航">
      {!inside && <a className="guide-link" href="/guide" aria-current={location==="guide"?"page":undefined}>
        <Icon name="book" size={17}/>使用指南</a>}
      {!inside && location!=="pdfs" && <a className="pdf-nav" href="/pdfs"><Icon name="sources" size={17}/>PDF 文献库</a>}
      {location!=="library" && <a className="library-link" href="/#library" onClick={e=>{
        if(onLibrary && !e.ctrlKey && !e.metaKey && !e.shiftKey) {e.preventDefault();onLibrary();}
      }}><Icon name="folder" size={17}/>我的稿件</a>}
      {children}
    </nav>
  </header>;
}

export function Footer({children}:{children?:ReactNode}) {
  return <footer className="site-end">
    <span>论证编译器</span>
    <nav aria-label="页脚">{children}<a href="/guide">使用指南</a><a href="/privacy">数据与隐私</a></nav>
  </footer>;
}
