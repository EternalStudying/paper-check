import { useEffect, useRef, useState } from "react";
import { explain, post } from "../lib/client.ts";
import { Button } from "./Actions.tsx";
import { Icon } from "./Icon.tsx";

function numbers(s:string) {
  return s.normalize("NFKC").replace(/(\d)\s+%/g,"$1%").match(/[-+]?\d+(?:\.\d+)?%?/g)?.sort().join("|") || "";
}

export function AbstractPreview({abstract}:{abstract:string}) {
  const [text,setText]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [show,setShow]=useState(false);
  const current=useRef<AbortController|null>(null);
  useEffect(()=>()=>current.current?.abort(),[]);
  const english=/[a-z]{3}/i.test(abstract) &&
    (abstract.match(/[a-z]/gi)?.length||0) > (abstract.match(/[一-鿿]/g)?.length||0);
  async function translate() {
    if(text){setShow(!show);return;}
    if(busy){current.current?.abort();setBusy(false);return;}
    const job=new AbortController();
    current.current=job;
    setBusy(true);setError("");
    try{
      const response=await post("translate",{abstract},job.signal);
      const result=await response.json();
      if(!job.signal.aborted){setText(result.translation);setShow(true);}
    }catch(e){
      if(!job.signal.aborted)setError(explain(e));
    }finally{if(current.current===job && !job.signal.aborted)setBusy(false);}
  }
  return <div className="abstract-preview">
    <div className="preview-tools">
      <details>
        <summary>查看摘要{abstract.length>=2400?"节选":""}<Icon name="down" size={15}/></summary>
        <p lang={english?"en":undefined}>{abstract}</p>
      </details>
      {english && <Button onClick={translate} aria-expanded={show}>
        <Icon name={busy?"loading":"translate"} size={16}/>
        {busy?"停止翻译":text?show?"收起译文":"显示译文":error?"重新翻译":"翻译成中文"}
      </Button>}
    </div>
    {error && <small role="alert">{error}</small>}
    {busy && <small role="status">正在翻译摘要，首次加载可能需要几秒…</small>}
    {show && text && <div className="translation">
      <small>机器翻译 · 仅供阅读，数据核对仍用原文</small>
      {numbers(abstract)!==numbers(text) && <p className="warning">译文中的数字或百分号与原文不一致，请对照原文。</p>}
      <p tabIndex={0}>{text}</p>
    </div>}
  </div>;
}
