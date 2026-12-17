import type { ReactNode } from "react";
import { Menu } from "@base-ui/react/menu";
import { Select } from "@base-ui/react/select";
import { Icon } from "./Icon.tsx";

type MenuProps={
  label:string;trigger:ReactNode;children:(Item:typeof Menu.Item)=>ReactNode;disabled?:boolean;
  variant?:"export"|"more"|"compile-menu";
};

export function ActionMenu({label,trigger,children,disabled,variant="more"}:MenuProps) {
  return <Menu.Root modal={false}>
    <div className={"popover "+variant}>
      <Menu.Trigger aria-label={label} disabled={disabled}>{trigger}</Menu.Trigger>
    </div>
    <Menu.Portal>
      <Menu.Positioner className="menu-position" side={variant==="compile-menu"?"top":"bottom"}
        align="end" sideOffset={8} collisionPadding={12}>
        <Menu.Popup aria-label={label} className={"options options-"+variant}>{children(Menu.Item)}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}

type PickerProps={
  label:string;value:string;items:{value:string;label:string}[];choose:(value:string)=>void;
  disabled?:boolean;placeholder?:string;variant:"chapter"|"sentence"|"filter"|"scope"|"page";
};

export function ValuePicker({label,value,items,choose,disabled,placeholder,variant}:PickerProps) {
  const selected=items.some(item=>item.value===value)?value:null;
  return <Select.Root items={items} value={selected} disabled={disabled} modal={false}
    onValueChange={next=>{if(next!==null)choose(next);}}>
    <Select.Trigger type="button" className={"picker picker-"+variant} aria-label={label}>
      {variant==="chapter" && <Icon name="chapter" size={16}/>}
      {variant==="scope" && <Icon name="book" size={16}/>}
      <Select.Value className="picker-value" placeholder={placeholder}/>
      <Icon name="down" size={16}/>
    </Select.Trigger>
    <Select.Portal>
      <Select.Positioner className="menu-position" sideOffset={7} align="start" alignItemWithTrigger={false} collisionPadding={12}>
        <Select.Popup className={"options options-"+variant}>
          <Select.List aria-label={label} className="picker-list">
            {items.map(item=><Select.Item key={item.value} value={item.value} className="picker-item">
              <Select.ItemText>{item.label}</Select.ItemText>
              <Select.ItemIndicator><Icon name="check" size={17}/></Select.ItemIndicator>
            </Select.Item>)}
          </Select.List>
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>;
}
