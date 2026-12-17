import { emptyFilter, kinds, type PublicationForm } from "../lib/publications.ts";

type Props={
  value:PublicationForm; change:(value:PublicationForm)=>void;
  disabled:boolean;invalid:boolean;newest:boolean;sort:(newest:boolean)=>void;
};
export function PublicationFilters({value,change,disabled,invalid,newest,sort}:Props) {
  const year=new Date().getFullYear();
  const recent=([3,5,10].find(n=>value.from===String(year-n+1) && value.to===String(year)))||0;
  const period=recent?String(recent):value.from || value.to?"custom":"";
  return <fieldset className="publication-filters" disabled={disabled} aria-label="文献筛选">
    <div className="publication-controls">
      <label>发表年份
        <select value={period} onChange={e=>{
          const n=e.target.value;
          if(n==="custom")return;
          change({...value,from:n?String(year-Number(n)+1):"",to:n?String(year):""});
        }}>
          <option value="">不限年份</option>
          {[3,5,10].map(n=><option key={n} value={n}>近 {n} 年</option>)}
          {period==="custom" && <option value="custom">自定义</option>}
        </select>
      </label>
      <div className="year-bounds">
        <input type="text" inputMode="numeric" aria-label="起始年份" placeholder="起始年" maxLength={4}
          value={value.from} aria-invalid={invalid} onChange={e=>change({...value,from:e.target.value})}/>
        <span>至</span>
        <input type="text" inputMode="numeric" aria-label="结束年份" placeholder="结束年" maxLength={4}
          value={value.to} aria-invalid={invalid} onChange={e=>change({...value,to:e.target.value})}/>
      </div>
      <label>文献类型
        <select value={value.kind} onChange={e=>change({...value,kind:e.target.value})}>
          <option value="">全部类型</option>
          {Object.entries(kinds).map(([key,name])=><option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label>排序
        <select value={newest?"new":"match"} onChange={e=>sort(e.target.value==="new")}>
          <option value="match">相关度优先</option><option value="new">最新优先</option>
        </select>
      </label>
      <button type="button" className="text-button" disabled={!period && !value.kind && !newest}
        onClick={()=>{change(emptyFilter);sort(false);}}>重置筛选</button>
    </div>
    {invalid && <small role="alert">请填写四位年份，起始年不能晚于结束年。单侧可留空。</small>}
  </fieldset>;
}
