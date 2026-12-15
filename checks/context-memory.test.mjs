import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { HistoryStore } from "../runtime/history.ts";
import { openLibrary } from "../runtime/library.ts";
import { openLearning } from "../services/learning/index.ts";
import { openMemory } from "../services/memory/index.ts";
import { Workspace } from "../services/workspace/index.ts";

const scope = { kind: "project", id: "schedule" };
const query = "调度";
const estimate = text => Math.ceil(Buffer.byteLength(text) / 3);

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "px-context-memory-"));
  const store = new HistoryStore(dataDir);
  const workspace = new Workspace(dataDir);
  const file = join(dataDir, "synthetic.md");
  const library = openLibrary({ dataDir, pickFile: async () => file }, store, workspace);
  const memory = openMemory(store, workspace, dataDir, async () => null);
  const id = store.open(scope).conversationId;
  t.after(async () => {
    library.close();
    store.db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  async function save(item) {
    const snapshot = await memory.updateMemory(id, { type: "save", item });
    return snapshot.items.find(record => record.text === item.text).id;
  }
  async function allowFor(conversationId) {
    const docs = await library.api.library(conversationId);
    return ref => docs.some(doc => doc.current && doc.resourceId === ref.resourceId && doc.revision === ref.revision);
  }
  async function project(conversationId, budget = 4000, history = false) {
    return memory.project(conversationId, query, budget, history, undefined, estimate, await allowFor(conversationId));
  }
  return { id, store, memory, file, library, save, project, allowFor, workspace };
}

test("按完整序列化请求计量，只报告预算内真正注入的 ID；隔离和撤回使旧摘要依据失效", async t => {
  const { id, store, memory, save, project } = await fixture(t);
  const first = await save({ kind: "idea", text: "调度的第一步是选择次序。" });
  const second = await save({ kind: "idea", text: "调度还要考虑截止时间。" });
  const full = await project(id);
  assert.deepEqual(new Set(full.ids), new Set([first, second]));
  const firstLine = full.context.split("\n")[0];
  const one = await project(id, estimate(firstLine));
  assert.deepEqual(one, { context: firstLine, ids: [JSON.parse(firstLine).id], permitted:new Set([first,second]) });
  assert.deepEqual(await project(id, 1), { context: "", ids: [], permitted:new Set([first,second]) });
  const other = store.open({ kind: "course", id: "schedule" }).conversationId;
  assert.deepEqual((await project(other)).ids, []);
  await memory.updateMemory(other, { type: "setRange", range: { mode: "global" } });
  assert.deepEqual((await project(other)).ids, full.ids);
  await memory.updateMemory(id, { type: "setRange", range: { mode: "isolated" } });
  assert.deepEqual(await memory.permittedIds(other, () => true), new Set());
  await memory.updateMemory(id, { type: "withdraw", id: first });
  assert.deepEqual(await memory.permittedIds(id, () => true), new Set([second]));
});

test("撤权、版本更新和跨会话授权都拦截原文、作答、观点、工具结果及其二次引用，保留独立手记", async t => {
  const { id, store, memory, file, library, save, project, allowFor, workspace } = await fixture(t);
  const learning = openLearning(store, []);
  const quote = "调度原文：旧版不包含排队。";
  await writeFile(file, quote);
  const { resourceId, revision } = await library.pick(id);
  const ref = { resourceId, revision };
  const anchor = { ...ref, page: 1, quote };
  await save({ kind: "claim", text: "调度文献命题", anchor });
  function record(turnId, extra = {}, cited = false) {
    const turn = { conversationId: id, turnId, scope, text: "调度作答：" + turnId,
      activity: "teach_back", action: "ask", ...extra };
    store.begin(turn);
    let seq = 0;
    if (cited) store.record({ turnId, seq: ++seq, type: "source", anchor });
    store.record({ turnId, seq: ++seq, type: "delta", text: "调度意见：" + turnId });
    store.record({ turnId, seq: ++seq, type: "end", status: "completed" });
    return turn;
  }
  const selected = record("selection", { selection: anchor });
  const rawId = await save({ kind: "idea", turnId: selected.turnId, text: selected.text });
  await save({ kind: "idea", text: "调度改写：保留原来的口径。", supersedes: rawId });
  record("citation", {}, true);
  await save({ kind: "opinion", text: "调度意见摘记", turnId: "citation" });
  const answer = record("named", { sources: [ref], text: "调度从开始服务计时，不包含入队后等待服务的时间。" });
  const request = { conversationId: id, turnId: answer.turnId, goal: query };
  const report = { turnId: answer.turnId, ability: "explain", quote: answer.text, kind: "performance",
    help: "none", reason: "学生自行区分了计时起点。", verdict: "supported" };
  // There is a public teacher reply before this answer. A report that omits
  // the student's contribution must not turn into a verified memory.
  const pending = await learning.record(answer, request, JSON.stringify(report));
  assert.equal(pending.status, "pending");
  const [unverified] = await learning.abilities(id);
  await assert.rejects(save({ kind: "ability", text: "调度能力记录", evidenceId: unverified.id }), /原始证据不足/);
  await learning.record(answer, request, JSON.stringify({ ...report, contribution: "explanation", teacherRefs: [] }));
  const [ability] = await learning.abilities(id);
  assert.equal(ability.status, "supported");
  await save({ kind: "ability", text: "调度能力记录", evidenceId: ability.id });

  // Old turns need no context table. A tool-only turn and its descendant have
  // no source event, so only the host's request ledger identifies the input.
  const trace = store.db.prepare("INSERT INTO context_turns(turn,entry,refs,memory_ids,temporary) VALUES(?,?,?,?,0)");
  record("tool");
  trace.run("tool", "entry-tool", JSON.stringify([ref]), "[]");
  const toolId = await save({ kind: "opinion", text: "调度工具意见", turnId: "tool" });
  record("derived");
  trace.run("derived", "entry-derived", "[]", JSON.stringify([toolId]));
  await save({ kind: "opinion", text: "调度二次引用", turnId: "derived" });
  const freeId = await save({ kind: "idea", text: "调度独立手记" });
  const before = await project(id, 8000, true);
  assert.equal(before.ids.length, 8);
  assert.match(before.context, /旧版不包含排队/);
  assert.ok((await memory.permittedIds(id, await allowFor(id))).has(toolId));

  const other = store.open(scope).conversationId;
  const verify = t.mock.method(workspace, "verify");
  assert.deepEqual((await project(other, 8000, true)).ids, [freeId]);
  assert.deepEqual(await memory.permittedIds(other, await allowFor(other)), new Set([freeId]));
  assert.equal(verify.mock.callCount(), 0);
  await writeFile(file, "调度新版本：包含排队和服务时间。");
  const [updated] = await library.api.importSources(id, "refresh");
  assert.notEqual(updated.revision, revision);
  assert.deepEqual((await project(id, 8000, true)).ids, [freeId]);
  assert.deepEqual(await memory.permittedIds(id, await allowFor(id)), new Set([freeId]));
  assert.equal(await memory.context(id, query, 8000, true), (await project(id)).context);
  const updatedId = await save({ kind: "claim", text: "调度新结论",
    anchor: { resourceId, revision: updated.revision, page: 1, quote: "包含排队和服务时间" } });
  const approved = await allowFor(id);
  assert.ok((await project(id)).ids.includes(updatedId));
  await library.api.revokeSource(id, resourceId);
  assert.deepEqual(await memory.permittedIds(id, approved), new Set([freeId]));
  assert.deepEqual((await project(id, 8000, true)).ids, [freeId]);
});

test("旧工作区升级：补齐跨轮转述，保留学生原话，禁检和新对话不继承论文", async t => {
  const dir = await mkdtemp(join(tmpdir(),"px-context-upgrade-"));
  let store = new HistoryStore(dir);
  t.after(async()=>{store.db.close();await rm(dir,{recursive:true,force:true});});
  const first = store.open(scope).conversationId;
  const other = store.open(scope).conversationId;
  const ref = {resourceId:"doc",revision:"old"};
  for (const [turnId,conversationId,extra] of [
    ["paper",first,{selection:{...ref,page:1,quote:"原文"}}],
    ["retell",first,{}], ["disabled",first,{sources:[]}], ["other",other,{}],
  ]) {
    store.begin({turnId,conversationId,scope,activity:"read",action:"ask",text:"独立推导",...extra});
    store.record({turnId,seq:1,type:"end",status:"completed"});
    store.db.prepare("INSERT INTO context_turns VALUES (?,?,?,?,0)").run(
      turnId,"entry-"+turnId,JSON.stringify(turnId==="paper"?[ref]:[]),"[]");
  }
  const original = store.open(scope,first).history;
  store.db.exec("PRAGMA user_version=0");
  for (let restart=0;restart<2;restart++) {
    store.db.close();
    store = new HistoryStore(dir);
    const refs = id=>JSON.parse(store.db.prepare("SELECT refs FROM context_turns WHERE turn=?").get(id).refs);
    assert.deepEqual(refs("retell"),[ref]);
    assert.deepEqual(refs("disabled"),[]);
    assert.deepEqual(refs("other"),[]);
    assert.deepEqual(store.open(scope,first).history,original);
  }
});
