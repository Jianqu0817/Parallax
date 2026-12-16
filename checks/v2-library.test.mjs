import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, symlink, unlink, writeFile } from "node:fs/promises";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { HistoryStore } from "../runtime/history.ts";
import { openLibrary } from "../runtime/library.ts";
import { libraryTools, syncFolder } from "../runtime/libraryTools.ts";
import { openTurnFiles } from "../services/turnFiles/index.ts";
import { Workspace } from "../services/workspace/index.ts";
import { pdfFixture } from "./pdf.mjs";

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(),"px-v2-library-"));
  const folder = join(root,"资料 夹"), dataDir = join(root,"data");
  await mkdir(folder);
  await mkdir(dataDir);
  const store = new HistoryStore(dataDir);
  const workspace = new Workspace(dataDir);
  const library = openLibrary({dataDir,pickFile:async()=>null},store,workspace);
  const scope = {kind:"project",id:"math"};
  const id = store.open(scope).conversationId;
  const signal = new AbortController().signal;
  t.after(async()=>{library.close();store.db.close();await rm(root,{recursive:true,force:true});});
  async function tools(extra={},options={}) {
    const turn = {text:'请将“'+folder+'”中的材料归档到这里。',scope,conversationId:id,...extra};
    const files = await openTurnFiles(turn.text,signal,{protectedRoots:[dataDir]});
    const range = library.authorizedScope(turn);
    const anchors = [];
    const reader = library.sourceToolkit(turn,range,signal,a=>anchors.push(a),[],true);
    const registered = libraryTools({
      turn,signal,files,online:true,access:()=>store.conversation(id),writesBlocked:()=>false,
      approve:async()=>false,declineWrite(){},track(){},allows:()=>true,run:(_id,_label,fn)=>fn(),
      ...options,
    },library,range);
    const names = registered.map(tool=>tool.name);
    const call = (name,args={})=>registered.find(tool=>tool.name===name).execute("call",args);
    return {call,names,anchors,reader};
  }
  return {library,id,folder,store,scope,tools,signal};
}

test("从空库批量导入后立即读页、并排、保存卡片和刷新；临时路径不形成目录授权",async t=>{
  const {library,id,folder,tools,store,scope} = await setup(t);
  await mkdir(join(folder,"章节"));
  await mkdir(join(folder,"secrets"));
  await writeFile(join(folder,"secrets","private.md"),"private");
  await writeFile(join(folder,"章节","甲.md"),"介绍\f从排队开始计时。");
  await writeFile(join(folder,"乙.pdf"),pdfFixture(["Intro","Service time"]));
  await writeFile(join(folder,"略.txt"),"跳过");
  await symlink(join(folder,"secrets"),join(folder,"shortcut"),"junction");
  const {call,reader,anchors} = await tools();
  assert.ok(reader.available());
  const args = {paths:[".","章节/甲.md"],extensions:["md","pdf"]};
  const {data} = await call("import_sources",args);
  assert.equal(data.total,2,JSON.stringify(data));
  const a = data.documents.find(doc=>doc.title==="甲.md");
  const b = data.documents.find(doc=>doc.title==="乙.pdf");
  assert.match(await reader.readPage(2,a.resourceId),/从排队开始/);
  assert.equal(anchors[0].revision,a.revision);
  const opened = await call("open_document",{resourceId:a.resourceId,page:2,secondary:{resourceId:b.resourceId}});
  assert.equal(opened.effect.reader.primary.page,2);
  assert.equal(opened.effect.reader.secondary.revision,b.revision);
  await assert.rejects(call("open_document",{resourceId:b.resourceId,page:3}),/页码/);
  await call("update_paper_card",{resourceId:a.resourceId,action:"deep"});
  assert.ok((await library.api.paperCard(id,a,"read")).summary);
  assert.equal((await call("refresh_library")).data.indexed,2);
  assert.equal((await call("import_sources",args)).data.unchanged,2);
  assert.equal((await library.api.importSources(id,"refresh")).length,0);
  assert.equal((await library.api.library(id)).length,2);
  assert.equal((await library.api.library(store.open(scope).conversationId)).length,0);
  const selected = await tools({sources:[a]});
  assert.ok(!selected.names.includes("import_sources") && !selected.names.includes("download_pdf"));
  await assert.rejects(selected.call("open_document",{resourceId:b.resourceId}),/范围/);
  assert.deepEqual((await tools({sources:[]})).names,[]);
  await library.api.revokeSource(id,b.resourceId);
  await call("import_sources",args);
  assert.equal((await call("list_sources")).data.total,1);
  assert.match(await reader.readPage(1,b.resourceId),/撤权/);
  await assert.rejects(call("import_sources",{...args,grant:"project"}),/拒绝/);
  store.setAccess(id,"read");
  await assert.rejects(call("import_sources",args),/仅阅读/);
});

test("后台目录可中止并增量续跑；变更产生新版，消失仅转旧版，撤权不会被扫描复活",async t=>{
  const {library,id,folder,store,scope,signal} = await setup(t);
  for (const name of ["a","b","c"]) await writeFile(join(folder,name+".md"),name);
  const sync = (abort=signal,progress=()=>{})=>syncFolder(library,id,folder,"project",abort,progress);
  const stop = new AbortController();
  await assert.rejects(sync(stop.signal,()=>stop.abort()),{name:"AbortError"});
  assert.equal((await library.api.library(id)).length,1);
  assert.match(await sync(),/新增或更新 2 份，未变 1 份/);
  const other = store.open(scope).conversationId;
  const originals = await library.api.library(other);
  assert.equal(originals.length,3);
  const old = originals.find(d=>d.title==="a.md");
  await writeFile(join(folder,"a.md"),"a revised");
  await unlink(join(folder,"b.md"));
  await library.api.revokeSource(id,originals.find(d=>d.title==="c.md").resourceId);
  assert.match(await sync(),/新增或更新 1 份.*转历史版本 1 份/);
  const current = (await library.api.library(other)).filter(doc=>doc.current);
  assert.equal(current.length,1);
  assert.equal(current[0].resourceId,old.resourceId);
  assert.notEqual(current[0].revision,old.revision);
});

test("公开 PDF 走出站确认，成功后受管归档；同一链接去重，不落源目录",async t=>{
  const {tools,library,id,folder} = await setup(t);
  const get = t.mock.method(https,"get",(_url,_opts,receive)=>{
    const stream = Readable.from([Buffer.from(pdfFixture(["Full text"]))]);
    receive(Object.assign(stream,{statusCode:200,headers:{"content-type":"application/pdf"}}));
    return stream;
  });
  const url = "https://example.org/file.pdf";
  const {call} = await tools({},{permit:async(host,value,personal)=>{
    assert.equal(host,"example.org");
    assert.equal(value,url);
    if (personal) throw Error("拒绝出站");
  }});
  await assert.rejects(call("download_pdf",{url,privateData:true}),/拒绝出站/);
  await assert.rejects(call("download_pdf",{url:"https://127.0.0.1/paper.pdf"}),/公开/);
  assert.equal(get.mock.callCount(),0);
  const {data} = await call("download_pdf",{url,title:"../paper"});
  const [doc] = data.documents;
  assert.equal((await library.api.pageView(id,{...doc,page:1})).text,"Full text");
  assert.equal((await call("download_pdf",{url})).data.documents[0].revision,doc.revision);
  await library.api.importSources(id,"refresh");
  assert.ok((await library.api.library(id))[0].current);
  assert.deepEqual(await readdir(folder),[]);
});
