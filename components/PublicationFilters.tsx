import { useState, type ReactNode } from "react";
import { emptyFilter, kinds, type PublicationForm } from "../lib/publications.ts";
import { Button } from "./Actions.tsx";
import { Icon } from "./Icon.tsx";
import { Picker } from "./Popover.tsx";

const periods=[
  {value:"all",label:"不限年份"},
  ...[3,5,10].map(n=>({value:String(n),label:"近 "+n+" 年"})),
  {value:"custom",label:"自定义年份"},
];
const types=[{value:"all",label:"全部类型"},...Object.entries(kinds).map(([value,label])=>({value,label}))];
const orders=[{value:"match",label:"相关度优先"},{value:"new",label:"最新优先"}];

type Props={
  value:PublicationForm; change:(value:PublicationForm)=>void;
  disabled:boolean;invalid:boolean;newest:boolean;sort:(newest:boolean)=>void;
  children:ReactNode;hasField:boolean;clearField:()=>void;
};
export function PublicationFilters({value,change,disabled,invalid,newest,sort,children,hasField,clearField}:Props) {
  const [period,setPeriod]=useState("all");
  function selectPeriod(next:string){
    setPeriod(next);
    if(next==="custom")return;
    const year=new Date().getFullYear();
    change({...value,from:next==="all"?"":String(year-Number(next)+1),to:next==="all"?"":String(year)});
  }
  const reset=period!=="all" || value.kind || newest || hasField;
  return <fieldset className="publication-filters" disabled={disabled} aria-label="文献筛选">
    <div className="publication-controls">
      {children}
      <div><span>发表年份</span>
        <Picker label="发表年份" variant="filter" value={period} items={periods} disabled={disabled} choose={selectPeriod}/>
      </div>
      <div><span>文献类型</span>
        <Picker label="文献类型" variant="filter" value={value.kind||"all"} disabled={disabled} items={types}
          choose={next=>change({...value,kind:next==="all"?"":next})}/>
      </div>
      <div><span>排序</span>
        <Picker label="排序" variant="filter" value={newest?"new":"match"} items={orders} disabled={disabled}
          choose={next=>sort(next==="new")}/>
      </div>
    </div>
    {reset && <div className="filter-adjust">
      {period==="custom" && <div className="year-bounds">
        <input type="text" inputMode="numeric" aria-label="起始年份" placeholder="起始年" maxLength={4}
          value={value.from} aria-invalid={invalid} onChange={e=>change({...value,from:e.target.value})}/>
        <span>至</span>
        <input type="text" inputMode="numeric" aria-label="结束年份" placeholder="结束年" maxLength={4}
          value={value.to} aria-invalid={invalid} onChange={e=>change({...value,to:e.target.value})}/>
      </div>}
      <Button type="button" variant="quiet" disabled={disabled}
        onClick={()=>{setPeriod("all");change(emptyFilter);sort(false);clearField();}}><Icon name="reset" size={14}/>重置筛选</Button>
    </div>}
    {invalid && <small role="alert">年份请填四位数字，起始年不能晚于结束年。可只填一端。</small>}
  </fieldset>;
}
