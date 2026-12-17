"use client";

import { Button } from "@base-ui/react/button";

export default function PageError({retry}:{error:unknown;retry:()=>void}) {
  return <main className="reading-page">
    <div className="empty-view">
      <h1>页面暂时无法显示</h1>
      <p>请重试，已保存的稿件可从「我的稿件」重新打开。</p>
      <div className="actions">
        <Button className="action primary" onClick={()=>retry()}>重试</Button>
        <a href="/">返回首页</a>
      </div>
    </div>
  </main>;
}
