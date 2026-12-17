import { useMemo } from "react";
import { analyzeClaim } from "../lib/claim-analysis.ts";
import { Icon } from "./Icon.tsx";

export function ClaimAssessment({sentence,source,scope}:{sentence:string;source:string;scope:string}){
  const {summary,findings,missing}=useMemo(()=>analyzeClaim(sentence,source),[sentence,source]);
  if(!source)return null;
  if(!findings.length && !missing.length)return <div className="claim-assessment">
    <small>未识别出可自动核对的指标关系。请对照研究对象、实验条件和结论，判断这段话能否支持原句。</small>
  </div>;
  return <div className="claim-assessment">
    <h4>证据判断 · {scope}</h4>
    <strong>{summary}</strong>
    {missing.length>0 && <p>未核实的条件　{missing.join("、")}</p>}
    {findings.map((item,index)=><div className="claim-finding" key={index} data-state={item.state}>
      <b>{item.label}</b>
      <span>{item.note}</span>
      {item.quote && <details><summary>查看对应原文<Icon name="down" size={14}/></summary><p>{item.quote}</p></details>}
    </div>)}
    <small>按同一分句内的指标、方向和数据比对。未提及不代表反对，选用前请核实原文。</small>
  </div>;
}
