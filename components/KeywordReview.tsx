import { useMemo, useState } from "react";
import type { KeywordHit } from "../lib/keywords.ts";
import type { Paper } from "../lib/types.ts";
import { reviewEvidenceText } from "../lib/evidence-review.ts";
import { AbstractPreview } from "./AbstractPreview.tsx";
import { ClaimAssessment } from "./ClaimAssessment.tsx";
import { Button } from "./Actions.tsx";
import { Icon } from "./Icon.tsx";

export function KeywordReview({sentence,hit,choose,chosen}:{
  sentence:string;hit:KeywordHit;chosen:boolean;choose:(paper:Paper,confirmed:boolean)=>void;
}){
  const [open,setOpen]=useState(false);
  const [quote,setQuote]=useState("");
  const [page,setPage]=useState("");
  const p=hit.paper;
  const text=quote.trim();
  const points=useMemo(()=>reviewEvidenceText(sentence,text||hit.preview),[sentence,text,hit.preview]);
  const numbers=points.filter(point=>point.kind==="measurement");
  const validPage=!page || (!!text && /^[1-9]\d{0,4}$/.test(page));
  function confirm(){
    if(!validPage)return;
    choose(text ? {...p,quote:text,quotePage:page?Number(page):null,userExcerpt:true} : p,true);
  }
  return <>
    {!open && !!numbers.length && <small className="measurement-note">
      {text?"摘录":hit.preview?"摘要节选":"无摘要"} · {text||hit.preview ?
        "找到相同数值和单位 "+numbers.filter(n=>n.found).length+" / "+numbers.length+" 项，结论待核实" :
        numbers.length+" 项数据待核对"}
    </small>}
    <div className="actions">
      <a target="_blank" rel="noopener noreferrer" href={p.url}>打开原文<Icon name="outside" size={15}/></a>
      <Button onClick={()=>setOpen(!open)} aria-expanded={open}>{open?"收起核对":hit.preview?"看摘要并核对":"核对原句"}</Button>
      {chosen ? <b>已选用</b> : !open && !text && !page &&
        <Button onClick={confirm}>我读过了，它支持这句</Button>}
    </div>
    <div className="keyword-review" hidden={!open}>
      {hit.preview ? <AbstractPreview abstract={hit.preview}/> : <small>文献库未提供摘要，可粘贴原文进行核对。</small>}
      {open && <ClaimAssessment sentence={sentence} source={text||hit.preview} scope={text?"所贴原文":"摘要范围"}/>}
      {points.length>0 && <details className="literal-review">
        <summary>逐项查看原词与数值<Icon name="down" size={15}/></summary>
        {!text && !hit.preview && <small>等待原文</small>}
        {points.map((point,i)=><div className="review-point" key={i}>
          <div><span>{point.label}</span>
            <small>{text||hit.preview?point.note:"待核对"}</small></div>
          {point.excerpt && <p>{point.excerpt}</p>}
        </div>)}
        <small>仅比对文字、数值和单位。相同数字可能对应不同指标，请核实对照组和变化方向。</small>
      </details>}
      {!chosen && <>
        <label>原文摘录（选填）
          <textarea rows={3} maxLength={1000} value={quote} placeholder="粘贴实验结果或相关段落，替换摘要进行本机核对"
            onChange={e=>{setQuote(e.target.value);if(!e.target.value.trim())setPage("");}}/>
        </label>
        {text && <label>PDF 页码（选填）
          <input type="text" inputMode="numeric" maxLength={5} value={page} onChange={e=>setPage(e.target.value)}/>
        </label>}
        {!validPage && <p role="alert">页码请填写正整数。</p>}
        <small>请阅读原文后再确认。确认后，摘录和页码会随证据保存到本机。</small>
        <div className="actions">
          <Button variant="primary" disabled={!validPage} onClick={confirm}>我读过了，它支持这句</Button>
        </div>
      </>}
    </div>
  </>;
}
