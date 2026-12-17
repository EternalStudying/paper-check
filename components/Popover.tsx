import { lazy, Suspense, type ComponentProps } from "react";
import { Icon } from "./Icon.tsx";

// 初始空稿只有单节。打开稿件或出现多节时再加载菜单、定位和键盘导航逻辑。
const ActionMenu=lazy(()=>import("./Floating.tsx").then(m=>({default:m.ActionMenu})));
const ValuePicker=lazy(()=>import("./Floating.tsx").then(m=>({default:m.ValuePicker})));

export function Popover(props:ComponentProps<typeof ActionMenu>) {
  const fallback=<div className={"popover "+(props.variant??"more")}>
    <button disabled aria-label={props.label} aria-busy="true">{props.trigger}</button>
  </div>;
  return <Suspense fallback={fallback}><ActionMenu {...props}/></Suspense>;
}

export function Picker(props:ComponentProps<typeof ValuePicker>) {
  const fallback=<button type="button" className={"picker picker-"+props.variant} disabled aria-busy="true">
    {props.variant==="chapter" && <Icon name="chapter" size={16}/>}
    {props.variant==="scope" && <Icon name="book" size={16}/>}
    <span className="picker-value">{props.items.find(item=>item.value===props.value)?.label??props.placeholder}</span>
    <Icon name="down" size={16}/>
  </button>;
  return <Suspense fallback={fallback}><ValuePicker {...props}/></Suspense>;
}
