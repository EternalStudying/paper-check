import test from "node:test";
import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformSync } from "next/dist/build/swc/index.js";
import { blocksFromText, buildDoc } from "../lib/text.ts";
import { placeNotes } from "../components/noteLayout.ts";
import { allSentences } from "../lib/desk.ts";
import type { Paper } from "../lib/types.ts";

// node --test 不直接加载 TSX，用项目已安装的 Next 编译器在内存中加载组件。
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === "./Dialog" ? "./Dialog.tsx" : specifier,context);
  },
  load(url,context,next) {
    if (!url.endsWith(".tsx")) return next(url,context);
    const filename = fileURLToPath(url);
    const {code} = transformSync(readFileSync(filename,"utf8"),{
      filename, module:{type:"commonjs"},
      jsc:{target:"es2022",parser:{syntax:"typescript",tsx:true},transform:{react:{runtime:"automatic"}}}
    });
    return {shortCircuit:true,format:"commonjs",source:code};
  }
});
const require = createRequire(import.meta.url);
const {Finder}:typeof import("../components/Finder.tsx") = require("../components/Finder.tsx");
const {Proof}:typeof import("../components/Proof.tsx") = require("../components/Proof.tsx");
const {default:Page}:typeof import("../app/page.tsx") = require("../app/page.tsx");
hooks.deregister();

test("已核实的部分支持只能人工确认，反对和来源不明的文献没有选用入口，知网等平台的可以", () => {
  const paper:Paper = {
    key:"mock",title:"模拟文献",authors:[],year:null,venue:"",volume:"",issue:"",pages:"",doi:"",url:"",
    type:"article",abstract:"",verified:true,level:"仅摘要",relation:"qualifies",reason:"",quote:"",quotePage:null,hasPdf:false
  };
  const render = (changes:Partial<Paper>) => renderToStaticMarkup(createElement(Finder,{
    sentence:{id:"s1",text:"论断。"},papers:[{...paper,...changes}],chosen:[],close(){},update(){},choose(){}
  }));
  for (const level of ["仅摘要","全文"] as const) {
    const partial = render({level});
    assert.match(partial,/我读过了，它支持这句/);
    assert.doesNotMatch(partial,/>选用</);
    assert.doesNotMatch(render({level,relation:"opposes"}),/我读过了|>选用</);
    assert.doesNotMatch(render({level,verified:false}),/我读过了|>选用</);
  }
  assert.match(render({relation:"supports"}),/>选用</);
  const site = {verified:false,url:"https://wap.cnki.net/x",venue:"模拟学刊",year:2020};
  assert.match(render(site),/我读过了，它支持这句/);
  assert.doesNotMatch(render({...site,relation:"supports"}),/>选用</);
  assert.doesNotMatch(render({...site,relation:"opposes"}),/我读过了/);
  assert.doesNotMatch(render({...site,url:"https://example.org/x"}),/我读过了/);
  assert.match(render({level:"仅题录",relation:"unclear"}),/我读过了，它支持这句/);
});

const draft = "第一句。第二句。";
const doc = buildDoc(blocksFromText(draft));
test("首页显示简短用途说明，编译后隐藏",t => {
  const intro = "逐句审读论文，标出推理疏漏，查找文献依据。";
  assert.ok(renderToStaticMarkup(createElement(Page)).includes(intro));
  const state = React.useState;
  t.mock.method(React,"useState",(initial:unknown) =>
    state(initial && typeof initial === "object" && "draft" in initial ? {...initial,draft,doc,checked:["s1","s2"]} : initial));
  const compiled = renderToStaticMarkup(createElement(Page));
  assert.match(compiled,/本节 0 处报错/);
  assert.ok(!compiled.includes(intro));
});

test("展开报错只淡化其他引线，切换或收起后更新透明度",t => {
  const sentences = allSentences(doc);
  const lines = sentences.map(({id},i) => ({id,state:"open",path:"M0,0 H20",x:0,y:i*50,top:i*50}));
  const issues = sentences.map(({id}) => ({id,sentenceId:id,kind:"missing" as const,state:"open" as const,
    reason:"缺少依据",direction:"补证据",suggestion:""}));
  // 服务端没有布局测量，用两条已测量的引线和展开状态渲染真实 SVG。
  const state = React.useState;
  let active = "";
  let first = true;
  t.mock.method(React,"useState",(initial:unknown) => {
    if (first) { first = false; return state(active); }
    return state(Array.isArray(initial) ? lines : initial);
  });
  for (const [id,expected] of [["s1",[1,0.2]],["s2",[0.2,1]],["",[1,1]]] as const) {
    active = id;
    first = true;
    const html = renderToStaticMarkup(createElement(Proof,{
      doc,sentences,issues,dirty:[],marked:new Set<string>(),busy:false,change(){},find(){},toggle(){}
    }));
    assert.deepEqual([...html.matchAll(/<g [^>]*opacity="([\d.]+)"/g)].map(m => Number(m[1])),expected);
    assert.equal(html.includes('aria-expanded="true"'),!!active);
  }
});

test("相邻批注利用正文空白，展开后保留前面的批注位置且不重叠", () => {
  const notes = [200,240,280,310].map(y=>({y,height:104,expanded:false}));
  const initial = placeNotes(notes,500,36);
  assert.ok(initial);
  assert.ok(initial[0].end < notes[0].y);
  notes[1] = {...notes[1],expanded:true,height:380};
  const expanded = placeNotes(notes,500,36);
  assert.ok(expanded);
  assert.equal(expanded[0].top,initial[0].top);
  assert.equal(expanded[1].top,initial[1].top);
  for (let i=1;i<notes.length;i++) {
    assert.ok(expanded[i].top >= expanded[i-1].top + notes[i-1].height);
  }
});

test("只有批注集中堆积才切换列表，长文里分散的批注仍与原句对齐", () => {
  const notes = Array.from({length:30},(_,i)=>({y:200+i*150,height:104,expanded:false}));
  const normal = placeNotes(notes,5000,36);
  assert.deepEqual(normal?.map(n=>n.end),notes.map(n=>n.y));
  assert.equal(placeNotes(notes.map(n=>({...n,y:n.y/10})),5000,36),null);
  assert.deepEqual(placeNotes([],100,36),[]);
});
