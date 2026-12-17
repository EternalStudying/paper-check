import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "node:net";

const require = createRequire(import.meta.url);
const port = 3210;
const host = "127.0.0.1";
const url = "http://" + host + ":" + port;
const check = createServer();
check.once("error",()=>{
  console.error("Port 3210 is busy. If the app is already running, visit " + url);
  process.exitCode=1;
});
check.listen(port,host,()=>check.close(()=>{
  const server=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"start","-H",host,"-p",String(port)],
    {stdio:"inherit",env:{...process.env,PUBLIC_AI:"1"}});
  console.log("Open " + url + "  |  Press Ctrl+C to stop.");
  const smoke = process.env.ARGUMENT_SMOKE==="1";
  const timeout = smoke ? setTimeout(()=>{server.kill();process.exitCode=1;},30000) : undefined;
  let opened=false;
  const timer=setInterval(async()=>{
    try {
      const res=await fetch(url+"/api/status",{signal:AbortSignal.timeout(1500)});
      if (!res.ok || !(await res.json()).mode || opened) return;
      opened=true;
      clearInterval(timer);
      if (smoke) {
        clearTimeout(timeout);
        console.log("Startup self-test passed.");
        server.kill();
        return;
      }
      if (process.platform==="win32") {
        spawn("rundll32.exe",["url.dll,FileProtocolHandler",url],{windowsHide:true,stdio:"ignore"}).unref();
      }
    } catch { /* wait for startup */ }
  },800);
  server.on("exit",code=>{clearInterval(timer);clearTimeout(timeout);process.exitCode=smoke ? (opened?0:1) : code??0;});
}));
