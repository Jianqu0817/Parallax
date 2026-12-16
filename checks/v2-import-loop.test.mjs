import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";
import { pdfFixture } from "./pdf.mjs";

delete process.env.PARALLAX_API_KEY;
const scope = {kind:"free"};

async function fixture(t,searchMode="off") {
  const root = await mkdtemp(join(tmpdir(),"px-import-loop-"));
  const folder = join(root,"计时 论文");
  await mkdir(folder);
  const picker = t.mock.fn(async()=>null);
  const options = {dataDir:join(root,"app"),pickFile:picker,pickPaths:picker,pickWorkspace:picker};
  const calls = [];
  const endpoint = await startEndpoint(({request,tool,text,end})=>{
    const next = calls.shift();
    if (next) {
      const [name,args] = next;
      return tool(name,typeof args==="function" ? args(JSON.parse(request.messages.at(-1).content)) : args);
    }
    text("已处理。");
    end();
  });
  let host = await createHost(options);
  t.after(async()=>{
    await host.close();
    await endpoint.close();
    await rm(root,{recursive:true,force:true,maxRetries:3});
  });
  await host.saveModelSettings({model:"offline",api:"openai-completions",baseUrl:endpoint.baseUrl,searchMode});
  const {conversationId:id} = await host.open(scope);

  async function ask(text,steps=[],input={}) {
    calls.push(...steps);
    const start = endpoint.requests.length;
    const events = [];
    for await (const event of host.run({scope,conversationId:id,text,turnId:randomUUID(),activity:"auto",action:"ask",...input})) {
      events.push(event);
      if (event.type==="approval") await host.decide(event.requestId,false);
    }
    assert.equal(events.at(-1)?.status,"completed",JSON.stringify(events));
    assert.equal(events.some(e=>e.type==="approval"),false,"意外请求审批");
    assert.equal(picker.mock.callCount(),0,"聊天导入不应弹选择器");
    assert.equal(calls.length,0);
    const requests = endpoint.requests.slice(start);
    const receipts = requests.slice(1).map(row=>row.messages.at(-1).content);
    assert.equal(receipts.length,steps.length,JSON.stringify(receipts));
    return {events,receipts:receipts.map((value,index)=>steps[index][0]==='view_pdf_page'?value:JSON.parse(value)),tools:requests[0].tools.map(t=>t.function.name),
      prompt:JSON.stringify(requests[0].messages)};
  }
  return {id,folder,ask,get host(){return host;},async reopen(){
    await host.close();
    host = await createHost(options);
    return host.open(scope,id);
  }};
}

test("Pi：只在聊天中指定目录，空库导入后同轮核对、请求并排并记笔记；重开恢复，临时目录权限到期",async t=>{
  const app = await fixture(t);
  const {id,folder,ask} = app;
  const quote = "Start Q7: after admission";
  const note = "甲文第二页：接纳后才开始计时。";
  await writeFile(join(folder,"甲.pdf"),pdfFixture(["Heading",quote]));
  await writeFile(join(folder,"乙.md"),"计时包含等待。");
  assert.deepEqual(await app.host.library(id),[]);
  let primary,secondary;
  const {events,receipts,tools} = await ask('把“'+folder+'”中的论文和笔记收进资料库，核对甲的第二页，与乙并排打开，再把起算点记下来。',[
    ["import_sources",{paths:[folder]}],
    ["read_page",({documents=[]})=>{
      function pageRef(title,page) {
        const {resourceId,revision} = documents.find(doc=>doc.title===title) ?? {};
        return {resourceId,revision,page};
      }
      primary = pageRef("甲.pdf",2);
      secondary = pageRef("乙.md",1);
      return {...primary,quote};
    }],
    ["open_document",()=>({...primary,secondary})],
    ["study_notebook",{action:"note",text:note}],
  ]);
  for (const name of ["import_sources","read_page","open_document","study_notebook"]) assert.ok(tools.includes(name),name);
  const [imported,read,opened,saved] = receipts;
  assert.equal(imported.total,2,JSON.stringify(imported));
  assert.ok(imported.documents.every(doc=>doc.grant==="conversation" && doc.stage==="indexed"));
  assert.equal(read.text,quote);
  assert.equal(opened.requested,true);
  assert.deepEqual(opened.reader,{primary,secondary});
  assert.equal(saved.saved,true);
  const effects = events.flatMap(e=>e.activity?.effect ?? []);
  assert.ok(effects.some(effect=>effect.refresh?.includes("library")));
  assert.deepEqual(effects.find(effect=>effect.reader)?.reader,{primary,secondary});
  assert.equal(effects.find(effect=>effect.note)?.note.id,saved.id);
  const anchor = events.find(e=>e.type==="source")?.anchor;
  assert.deepEqual(anchor,{...primary,quote});

  await writeFile(join(folder,"新增.md"),"不能顺便导入。");
  const {history} = await app.reopen();
  assert.deepEqual(history[0].events.find(e=>e.type==="source").anchor,anchor);
  const {localNotes} = await app.host.loadWorkspace(id);
  assert.equal(localNotes.length,1);
  assert.equal(localNotes[0].id,saved.id);
  assert.equal(localNotes[0].text,"小Z："+note);
  assert.equal((await app.host.pageView(id,primary)).text,quote);
  assert.deepEqual(await app.host.importSources(id,"refresh"),[]);
  assert.equal((await app.host.library(id)).length,2);
  assert.equal((await app.host.agentWorkspace(id)).root,undefined);
  const only=await ask("只把划选内容记入笔记，别查其他资料。",[["study_notebook",{action:"note",text:quote}]],
    {sources:[],selection:anchor});
  assert.equal(only.receipts[0].saved,true);
  assert.ok(only.tools.includes("study_notebook"));
  assert.ok(!only.tools.some(name=>["list_sources","import_sources","read_page","workspace_jobs","read_file","web_search"].includes(name)));
  const follow = await ask("再看一下入库的第二页。",[["read_page",primary]]);
  assert.equal(follow.receipts[0].text,quote);
  for (const name of ["import_sources","list_files","read_file","write_file"]) assert.ok(!follow.tools.includes(name),name);
  const off = await ask('只讨论这句话，不查“'+folder+'”。',[],{sources:[]});
  for (const name of ["import_sources","list_sources","read_page","open_document","search_sources","list_files","read_file"]) {
    assert.ok(!off.tools.includes(name),name);
  }
  assert.ok(!off.prompt.includes(quote));
});

test("Pi：聊天提供公开 arXiv 直链，受控 HTTPS 回包归档后同轮读页；重开仍可定位",async t=>{
  const app = await fixture(t,"free");
  const url = "https://arxiv.org/pdf/1706.03762";
  const pdf = pdfFixture(["Synthetic fixture", "Page two from controlled HTTPS"]);
  const get = t.mock.method(https,"get",(_url,_options,receive)=>{
    const stream = Readable.from([Buffer.from(pdf)]);
    receive(Object.assign(stream,{statusCode:200,headers:{"content-type":"application/pdf"}}));
    return stream;
  });
  const {receipts,events} = await app.ask("请把这份公开论文下载进资料库，再读第二页："+url,[
    ["download_pdf",{url}],
    ["read_page",({documents=[]})=>({resourceId:documents[0]?.resourceId,revision:documents[0]?.revision,page:2})],
  ]);
  assert.equal(get.mock.callCount(),1);
  assert.equal(get.mock.calls[0].arguments[0].href,url);
  const [download,read] = receipts;
  assert.equal(download.url,url);
  assert.equal(download.documents.length,1);
  assert.equal(read.text,"Page two from controlled HTTPS");
  const anchor = events.find(e=>e.type==="source").anchor;
  assert.equal(anchor.revision,download.documents[0].revision);
  assert.equal(events.find(e=>e.activity?.links)?.activity.links[0].url,url);
  await app.reopen();
  assert.equal((await app.host.pageView(app.id,anchor)).text,read.text);
  assert.deepEqual(await readdir(app.folder),[]);
  assert.ok(!(await app.ask("不要联网查资料。",[],{sources:[]})).tools.includes("download_pdf"));
});

test("工作区当前权限、受保护目录和小型对话目录与实际工具一致", async t=>{
  const {host,id,folder,ask} = await fixture(t);
  await writeFile(join(folder,"一.md"),"正文一。");
  await writeFile(join(folder,"二.md"),"正文二。");
  await ask('将“'+folder+'”放进当前资料库。',[["import_sources",{paths:[folder]}]]);
  const docs=await host.library(id);
  assert.equal(docs.length,2);
  const background=await ask("换个话题。");
  for(const {resourceId,revision} of docs) {
    assert.ok(background.prompt.includes(resourceId));
    assert.ok(background.prompt.includes(revision));
  }
  assert.match(background.prompt,/当前无可用的持续绑定目录/);
  if(process.platform==="win32"){
    const blocked=await ask(String.raw`请导入“C:\Users\example\AppData\Local\Parallax-QA\papers”。`);
    assert.match(blocked.prompt,/路径检查未通过.*应用数据/);
    assert.ok(!blocked.tools.includes("import_sources"));
  }
  await host.saveModelSettings({...await host.getModelSettings(),vision:true});
  const pdf=join(folder,"示例.pdf");
  await writeFile(pdf,pdfFixture(["Single page"]));
  const invalid=await ask('导入“'+pdf+'”并试读不存在的第二页。',[
    ["import_sources",{paths:[pdf]}],
    ["view_pdf_page",({documents:[{resourceId,revision}]})=>({resourceId,revision,page:2})],
  ]);
  assert.match(invalid.receipts[1],/页码超出/);
  assert.ok(invalid.events.some(e=>e.activity?.label==="查看 PDF 原图" && e.activity?.state==="failed"));
  await host.setAccess(id,"read");
  const readOnly=await ask('帮我在“'+folder+'”写个文件。');
  assert.match(readOnly.prompt,/仅阅读模式已停用文件写入/);
  assert.ok(readOnly.tools.includes("read_file"));
  assert.ok(!readOnly.tools.includes("write_file") && !readOnly.tools.includes("import_sources"));
  assert.doesNotMatch(readOnly.prompt,/仅在用户要求时写入指定范围/);
});
