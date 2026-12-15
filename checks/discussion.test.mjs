import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openDiscussion } from "../runtime/discussion.ts";
import { HistoryStore } from "../runtime/history.ts";
import { openLibrary } from "../runtime/library.ts";
import { openLearning } from "../services/learning/index.ts";
import { Workspace } from "../services/workspace/index.ts";

test("当前讨论：只传定位、公开板书和纠正，重启保留；撤权、换版、改选、禁检及记忆撤回后不沿用", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "px-discussion-"));
  const path = join(dataDir, "调度练习.md");
  await writeFile(path, "引言\f排队\f不含滞留时间。");
  const approved = new Set(["m1"]);
  function open() {
    const store = new HistoryStore(dataDir);
    const lib = openLibrary({ dataDir, pickPaths: async () => [path] }, store, new Workspace(dataDir));
    const learning = openLearning(store, []);
    const discussion = openDiscussion(store, lib.api, learning, async () => approved);
    return { store, lib, learning, discussion };
  }
  let {store, lib, learning, discussion} = open();
  const close = () => { lib.close(); store.db.close(); };
  t.after(async () => { close(); await rm(dataDir, {recursive:true,force:true}); });

  const scope = {kind:"project",id:"scheduling"};
  const {conversationId:id} = store.open(scope);
  const other = store.open(scope).conversationId;
  const [doc] = await lib.api.importSources(id, "files");
  const ref = {resourceId:doc.resourceId, revision:doc.revision};
  const page = {...ref, page:3};
  const selection = {...page,quote:"不含滞留时间。"};
  store.saveWorkspace(id,{draftText:"未提交的猜想",localNotes:[{text:"私人札记"}]});
  await learning.changeRoute(id, { type:"branch",title:"计时口径",
    point:{page,selection,draft:"未发草稿",customInstruction:"旧偏好",scrollTop:10,activity:"read"} });
  const first = {conversationId:id,scope,turnId:"prior",text:"我认为误差减小就一定更快。",activity:"auto",action:"ask",selection};
  store.begin(first);
  store.db.prepare("INSERT INTO context_turns VALUES(?,?,?,?,?)").run("prior","entry-17","[]",'["m1"]',32);
  const events = [
    {type:"source",anchor:selection},
    {type:"delta",text:"先并排比较执行顺序。"},
    {type:"board",blockId:"b",markdown:"已被替换的旧板书"},
    {type:"board",blockId:"b",markdown:"A → B"},
    {type:"end",status:"completed"},
  ];
  events.forEach((event,i)=>store.record({...event,turnId:"prior",seq:i+1}));
  const stats = {estimatedInput:2318,maxOutput:65536,keptFrom:"第 12 轮",stopReason:"stop"};
  store.db.prepare("INSERT INTO discussions(conversation,stats) VALUES(?,?)").run(id,JSON.stringify(stats));
  const correction = "请核对按时完成数，不是平均耗时。";
  await discussion.correctDiscussion(id,correction);
  close();
  ({store, lib, learning, discussion} = open());
  const saved = await discussion.getDiscussion(id);
  assert.equal(saved.correction,correction);
  for (const [key,value] of Object.entries(stats)) assert.equal(saved[key],value);
  assert.ok(saved.discussion.includes(first.text));
  assert.match(saved.discussion,/先并排比较执行顺序。/);
  assert.match(saved.discussion,/调度练习.md 第 3 页/);
  assert.doesNotMatch(saved.discussion,/草稿|札记|未提交|旧板书|旧偏好/);
  assert.deepEqual(await discussion.getDiscussion(other),{discussion:"",correction:""});

  const next = {conversationId:id,scope,turnId:"next",text:"这次直接讲。",activity:"auto",action:"ask"};
  store.begin(next);
  const {boundary,refs,memoryIds} = await discussion.project(next);
  assert.deepEqual(refs,[ref]);
  assert.deepEqual(memoryIds,["m1"]);
  assert.match(boundary,/entry-17/);
  assert.match(boundary,/A → B/);
  assert.match(boundary,/计时口径/);
  assert.match(boundary,/第 3 页/);
  assert.ok(boundary.includes(correction));
  assert.doesNotMatch(boundary,/更快|先并排|草稿|未提交|旧偏好|旧板书|札记|不含滞留时间/);
  await assert.rejects(discussion.boundary({...next,scope:{kind:"free"}}),/范围/);
  const restricted = async overrides => {
    const view = await discussion.project({...next,...overrides});
    assert.doesNotMatch(view.boundary,/entry-17|A → B|调度练习|按时完成数/);
    assert.deepEqual(view.refs,[]);
    assert.deepEqual(view.memoryIds,[]);
  };
  await restricted({selection,sources:[]});
  await restricted({selection:{...selection,resourceId:"elsewhere"}});
  assert.doesNotMatch(await discussion.boundary({...next,selection}), /entry-17|A → B/);
  approved.clear();
  assert.doesNotMatch(await discussion.boundary(next), /entry-17|A → B|按时完成数/);
  approved.add("m1");
  await writeFile(path,"新版本\f不再讨论排队。");
  const [updated] = await lib.api.importSources(id,"refresh");
  await restricted({sources:[updated]});
  await lib.api.revokeSource(id,doc.resourceId);
  await restricted({});
  const cleared = await discussion.correctDiscussion(id,"");
  assert.equal(cleared.correction,"");
  assert.equal(cleared.maxOutput,65536);
  assert.equal(store.answer(id,"prior").text,first.text);
});

test("没有资料或路线也能纠正，清空后不再投影", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "px-discussion-free-"));
  const store = new HistoryStore(dataDir);
  t.after(async () => { store.db.close(); await rm(dataDir, {recursive:true,force:true}); });
  const scope = {kind:"free"};
  const {conversationId} = store.open(scope);
  const discussion = openDiscussion(store, {library:async()=>[]}, openLearning(store, []), async()=>new Set());
  const turn = {conversationId,scope,turnId:"first",activity:"auto",action:"ask",text:"继续"};
  assert.equal(await discussion.boundary(turn),"");
  await discussion.correctDiscussion(conversationId,"我还没比较需求弹性。");
  assert.match(await discussion.boundary(turn),/我还没比较需求弹性/);
  await discussion.correctDiscussion(conversationId,"");
  assert.equal(await discussion.boundary(turn),"");
});
