import { endpoint, required, Notice, requestSignal } from "../../../lib/server/api.ts";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

let running=0;

// One directly invoked interpreter per click. No shell, files from the request or network.
export const POST=endpoint(async data=>{
  const abstract=required(data.abstract,2400,"请选择不超过 2400 字符的英文摘要。");
  if(!/[a-z]{2}/i.test(abstract))throw new Notice("请提供英文摘要。");
  const home=resolve(/* turbopackIgnore: true */ process.env.PAPER_TRANSLATOR_DIR || ".paper-data/translator");
  const python=join(home,"env",process.platform==="win32"?"Scripts/python.exe":"bin/python");
  const model=join(home,"en_zh");
  const script=join(process.cwd(),"scripts","translate.py");
  if(![python,script,join(model,"model","model.bin"),join(model,"sentencepiece.model")].every(f=>existsSync(f)))
    throw new Notice("此服务尚未安装英译中模型，请按项目说明安装后重试。",503);
  if(running>=2)throw new Notice("翻译任务较多，请稍后再试。",429);
  running++;
  try {
    const translation=await new Promise<string>((done,fail)=>{
      const child=execFile(python,["-I",script,model],{
        windowsHide:true,encoding:"utf8",maxBuffer:64000,signal:requestSignal(60000),
        env:{NODE_ENV:process.env.NODE_ENV,SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:process.env.TEMP,TMP:process.env.TMP}
      },(error,out)=>{
        if(error || !/[一-鿿]/.test(out))fail(new Notice("摘要翻译未完成，请稍后重试或阅读原文。",502));
        else done(out.trim());
      });
      child.stdin?.on("error",()=>fail(new Notice("翻译服务启动失败，请检查本机模型。",503)));
      child.stdin?.end(abstract,"utf8");
    });
    return {translation};
  } finally { running--; }
},16384,false);
