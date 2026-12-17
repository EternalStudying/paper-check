"use client";

import { useId, useRef, type ReactNode } from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { motion, useReducedMotion } from "motion/react";
import { Icon, type IconName } from "./Icon.tsx";

type ButtonProps = Omit<BaseButton.Props,"className"|"render"> & {
  variant?:"primary"|"outline"|"quiet";
  className?:string;
};

// 触摸、键盘和鼠标共用同一个原生按钮。禁用和减少动态效果时保持静止。
export function Button({variant="outline",className="",...props}:ButtonProps) {
  const reduce=useReducedMotion();
  return <BaseButton {...props} className={`action ${variant} ${className}`.trim()}
    render={<motion.button whileTap={props.disabled || reduce ? undefined : {scale:0.97}}
      transition={{type:"spring",stiffness:560,damping:31,mass:0.6}}/>}/>;
}

type SearchFieldProps={
  label:string;placeholder:string;value:string;change:(next:string)=>void;
  disabled?:boolean;invalid?:boolean;limit?:number;clearLabel?:string;
};
export function SearchField({label,placeholder,value,change,disabled,invalid,limit=120,clearLabel="清空检索词"}:SearchFieldProps) {
  const input=useRef<HTMLInputElement>(null);
  return <div className="search-field">
    <input ref={input} type="search" aria-label={label} placeholder={placeholder} value={value} disabled={disabled}
      maxLength={limit} aria-invalid={invalid} onChange={e=>change(e.target.value)}
      onKeyDown={e=>{
        if(e.key==="Escape" && !e.nativeEvent.isComposing && value){e.preventDefault();change("");}
      }}/>
    {value && <Button type="button" variant="quiet" className="clear-search icon" disabled={disabled}
      aria-label={clearLabel} onClick={()=>{change("");input.current?.focus();}}><Icon name="close" size={15}/></Button>}
  </div>;
}

export function SelectionMark({group}:{group:string}) {
  const reduce=useReducedMotion();
  // 仅在标记换到另一项时滑动。稿纸增高时，标记应跟随整个工具栏一起移动。
  return <motion.span aria-hidden="true" className="selection-mark" layoutId={reduce?undefined:group} layoutDependency={group}
    transition={{type:"spring",stiffness:530,damping:36,mass:0.74}}/>;
}

type Choice<T extends string>={value:T;label:ReactNode;icon?:IconName};
type ChoicesProps<T extends string>={
  label:string;className:string;options:Choice<T>[];value:T;disabled?:boolean;
  choose:(next:T)=>void;
};

// 保持单选。再次点当前项时，也允许调用方收起正在编辑的访问码。
export function Choices<T extends string>({label,className,options,value,choose,disabled}:ChoicesProps<T>) {
  const id=useId();
  return <ToggleGroup className={className} aria-label={label} value={[value]} disabled={disabled}
    onValueChange={([next])=>choose(next??value)}>
    {options.map(option=><Toggle key={option.value} value={option.value}>
      {value===option.value && <SelectionMark group={id}/>}
      {option.icon && <Icon name={option.icon} size={17}/>}{option.label}
    </Toggle>)}
  </ToggleGroup>;
}
