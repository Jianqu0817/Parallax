// Exercise the real Node import used by QA; no model, key or shared data.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildApp } from "../desktop/build.mjs";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;
const staging=mkdtempSync(resolve("desktop/build-math-"));
const installed=process.argv.includes("--rc2");
const version=process.argv.includes("--second")?"v1.0.0-rc2.2":"v1.0.0-rc2";
const app=join(installed?resolve("dist",version):staging,"resources","app");
const endpoint=await startEndpoint(({count,tool,text,end})=>{
  if(count===1) return tool("math_check",{operation:"solve",expression:"x^2-5*x+6=0"});
  text("核对完毕。");
  end();
});
let host;
try{
  if(!installed){
    await buildApp(app);
    cpSync("dist/math-worker",join(staging,"math-worker"),{recursive:true});
  }
  const {createHost}=await import(pathToFileURL(join(app,"host.mjs")));
  host=await createHost({dataDir:join(staging,"data"),pickFile:async()=>null});
  await host.saveModelSettings({baseUrl:endpoint.baseUrl,model:"local-test",api:"openai-completions"});
  const scope={kind:"free"};
  const {conversationId}=await host.open(scope);
  const events=await Array.fromAsync(host.run({conversationId,scope,turnId:"solve",
    text:"解方程 x^2-5*x+6=0",activity:"auto",action:"ask"}));
  assert.equal(events.at(-1).status,"completed");
  const result=endpoint.requests[1].messages.at(-1);
  assert.equal(result.role,"tool");
  const receipt=JSON.parse(result.content);
  console.log(installed?"installed host.mjs":"staged host.mjs",receipt);
  assert.equal(receipt.ok,true);
  assert.equal(receipt.result,"{2, 3}");
  assert.match(receipt.steps.at(-1),/代入 x = 3/);
}finally{
  await host?.close();
  await endpoint.close();
  rmSync(staging,{recursive:true,force:true,maxRetries:3});
}
