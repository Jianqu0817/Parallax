import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";
import { pdfFixture } from "./pdf.mjs";
import { searchEndpoint } from "../contracts/rc2.ts";

delete process.env.PARALLAX_API_KEY;

async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),"px-teacher-"));
  const dataDir=join(root,"data"),folder=join(root,"研究 文件");
  await mkdir(folder);
  const opened=[], steps=[];
  const endpoint=await startEndpoint(({tool,text,end})=>{
    const next=steps.shift();
    if (next) return tool(...next);
    text("继续讨论。"); end();
  });
  const host=await createHost({dataDir,pickFile:async()=>join(folder,"scan.pdf"),openExternal:async url=>{opened.push(url)}});
  const config={model:"demo",baseUrl:endpoint.baseUrl,api:"openai-completions"};
  await host.saveModelSettings(config);
  const scope={kind:"free"};
  const {conversationId}=await host.open(scope);
  t.after(async()=>{await host.close();await endpoint.close();await rm(root,{recursive:true,force:true});});
  async function ask(text,calls=[],options={},approve=false){
    const turnId="q-"+endpoint.requests.length;
    steps.push(...calls);
    const first=endpoint.requests.length;
    const events=[];
    for await (const e of host.run({turnId,text,scope,conversationId,action:"ask",activity:"read",...options})){
      events.push(e);
      if(e.type==="approval")await host.decide(e.requestId,approve);
    }
    assert.equal(events.at(-1)?.status,"completed",JSON.stringify(events.at(-1)));
    const requests=endpoint.requests.slice(first);
    const tools=requests[0].tools.map(t=>t.function.name);
    const receipts=requests.slice(1).map(r=>r.messages.at(-1).content);
    return {turnId,events,requests,tools,receipts};
  }
  return {host,conversationId,config,folder,opened,ask};
}

test("普通对话：列目录、按页读 PDF、新建、拒绝覆盖后继续，跨轮和摘录不授路径",async t=>{
  const {host,conversationId,folder,ask}=await setup(t);
  await writeFile(join(folder,"Paper.pdf"),pdfFixture(["Abstract","Score 77"]));
  const text="帮我读一下“"+folder+"”里的资料，写个小结。";
  const first=await ask(text,[["list_files",{path:"."}],["read_file",{path:"Paper.pdf",page:2}],
    ["write_file",{path:"总结.md",text:"只保存第一页之外的结论。"}]]);
  assert.match(first.receipts[0],/Paper.pdf/);
  assert.match(first.receipts[1],/Score 77/);
  assert.doesNotMatch(first.receipts[1],/Abstract/);
  assert.ok(!first.events.some(e=>e.type==="approval"));
  const before=await readFile(join(folder,"总结.md"),"utf8");
  const denied=await ask(text,[["write_file",{path:"总结.md",text:"覆盖"}],["write_file",{path:"绕过.md",text:"另一份"}]]);
  assert.equal(denied.events.filter(e=>e.type==="approval").length,1);
  assert.equal(denied.events.filter(e=>e.activity?.state==="declined").length,2);
  assert.ok(denied.events.some(e=>e.text==="继续讨论。"));
  assert.equal(await readFile(join(folder,"总结.md"),"utf8"),before);
  await assert.rejects(readFile(join(folder,"绕过.md")),{code:"ENOENT"});
  const follow=await ask("我们换个话题");
  assert.ok(!follow.tools.includes("read_file"));
  assert.doesNotMatch(JSON.stringify(follow.requests[0]),/Score 77/);
  assert.ok(!(await ask(text,[],{materialPrompt:true})).tools.includes("write_file"));
  await host.setAccess(conversationId,"read");
  const readOnly=await ask(text);
  assert.ok(readOnly.tools.includes("read_file") && !readOnly.tools.includes("write_file"));
});

test("公开检索直达，私人查询等确认，来源链接绑定真实回执，关闭联网生效",async t=>{
  const {host,config,opened,ask}=await setup(t);
  const url="https://www.example.org/paper";
  const original=globalThis.fetch;
  let sent=0;
  t.mock.method(globalThis,"fetch",async(input,opts)=>{
    const u=new URL(input instanceof Request ? input.url : String(input));
    if (u.hostname==="127.0.0.1") return original(input,opts);
    assert.equal(u.hostname,"api.mwmbl.org");
    sent++;
    return Response.json({results:[{url,title:"Example paper",content:"Test abstract"}]});
  });
  const pub=await ask("搜索一个公开问题",[["web_search",{query:"example paper"}]]);
  assert.equal(sent,1);
  assert.ok(!pub.events.some(e=>e.type==="approval"));
  assert.equal(pub.events.find(e=>e.activity?.state==="done")?.activity.links[0]?.url,url);
  await host.openReference(pub.turnId,url);
  await assert.rejects(host.openReference(pub.turnId,url+"/forged"));
  assert.deepEqual(opened,[url]);
  const priv=await ask("核实我的私人计划",[["web_search",{query:"private subject",privateData:true}]]);
  assert.equal(sent,1);
  assert.ok(priv.events.some(e=>e.operation && e.target==="private subject"));
  await host.saveModelSettings({...config,searchMode:"off"});
  const off=await ask("有什么建议？");
  assert.ok(!off.tools.includes("web_search") && !off.tools.includes("read_web"));
  assert.equal(searchEndpoint("https://api.z.ai.invalid/v1"),undefined);
  await assert.rejects(host.saveModelSettings({...config,searchMode:"zai"}),/官方接口/);
});

test("同一张扫描页：直接路径、阅读器、模型读页都能识别且不签发逐字引文",{skip:process.platform!=="win32"},async t=>{
  const {host,folder,conversationId,ask}=await setup(t);
  const canvas=createCanvas(600,300);
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,600,300);
  ctx.fillStyle="#111";ctx.font="52px Arial";ctx.fillText("Project 2048",50,156);
  const pixels=Buffer.from(ctx.getImageData(0,0,600,300).data);
  const rgb=Buffer.alloc(600*300*3);
  for(let i=0;i<600*300;i++) pixels.copy(rgb,i*3,i*4,i*4+3);
  const stream="q 200 0 0 100 0 0 cm BI /W 600 /H 300 /CS /RGB /BPC 8 /F /AHx ID\n"+rgb.toString("hex")+">\nEI Q\n";
  const file=join(folder,"scan.pdf");
  await writeFile(file,pdfFixture([{stream}]));
  const doc=await host.pickSource(conversationId);
  const view=await host.ocrPage(conversationId,{...doc,page:1},"en-US");
  assert.match(view.text,/2048/);
  const local=await ask("看“"+file+"”",[["read_file",{path:file,page:1,language:"en-US"}]]);
  assert.match(local.receipts[0],/2048/);
  const fromLibrary=await ask("这篇第一页写了什么？",[["read_page",{page:1,language:"en-US"}]],{sources:[doc]});
  assert.match(fromLibrary.receipts[0],/2048/);
  const mark=fromLibrary.events.find(e=>e.type==="source")?.anchor;
  assert.ok(mark && mark.page===1 && !mark.quote);
  await host.revokeSource(conversationId,doc.resourceId);
  await assert.rejects(host.ocrPage(conversationId,{...doc,page:1}));
});
