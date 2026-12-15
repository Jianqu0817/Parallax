import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { HistoryStore } from "../runtime/history.ts";
import { openLibrary } from "../runtime/library.ts";
import { Workspace } from "../services/workspace/index.ts";
import { openResearch } from "../services/praxis/tasks.ts";
import { comparison } from "../contracts/v02.examples.ts";

async function fixture(t, review = assert.fail) {
  const root = await mkdtemp(join(tmpdir(), "parallax-research-"));
  const files = [];
  const notices = [];
  let store, library, host;
  async function close() {
    await host.close();
    library.close();
    store.db.close();
  }
  function open() {
    store = new HistoryStore(root);
    library = openLibrary({ dataDir: root, pickPaths: async () => files }, store, new Workspace(root));
    host = openResearch(store, root, library.api, review, message => notices.push(message));
  }
  open();
  t.after(async () => { await close(); await rm(root, { recursive: true, force: true }); });
  const id = store.open({ kind: "free" }).conversationId;
  return {
    id, root, notices,
    get host() { return host; },
    get store() { return store; },
    async reopen() { await close(); open(); },
    async importPapers() {
      for (const block of comparison.blocks) {
        const file = join(root, block.title + ".md");
        await writeFile(file, "Introduction\f".repeat(block.page - 1) + block.text);
        files.push(file);
      }
      return library.api.importSources(id, "files");
    },
    async settled(taskId) {
      await t.waitFor(() => assert.ok(!host.running()), { interval: 5, timeout: 4000 });
      return (await host.research(id)).tasks.find(task => task.id === taskId);
    },
  };
}

test("拒绝首个实验审批后暂停，不自动要求下一项联网授权",async t=>{
  const f=await fixture(t);
  const {id:questionId}=await f.host.saveQuestion(f.id,"能否改善调度？");
  const task=await f.host.startResearch(f.id,{questionId,sources:[],scope:"模拟",experiment:"rank-always",publicQuery:"scheduling"});
  assert.match((await f.settled(task.id)).approval,/合成实验/);
  await f.host.controlResearch(f.id,task.id,{type:"deny"});
  const paused=await f.settled(task.id);
  assert.equal(paused.status,"paused");
  assert.equal(paused.approval,undefined);
  assert.equal(paused.artifact,undefined);
  await f.host.controlResearch(f.id,task.id,{type:"resume"});
  assert.match((await f.settled(task.id)).approval,/Crossref/);
});

test("双会话只共享原话；实验按次授权，收窄、暂停重开与拒绝联网保留唯一产物", async t => {
  const f = await fixture(t);
  const { id } = f;
  const other = f.store.open({ kind: "free" }).conversationId;
  const original = "只要预测更准，交付一定更多？";
  const { id: questionId } = await f.host.saveQuestion(id, original);
  assert.equal(f.store.recent()[0].conversationId, id);
  const request = { questionId, sources: [], scope: "排序调度", experiment: "rank-always", publicQuery: "scheduling" };
  await assert.rejects(f.host.startResearch(other, request), /未关联/);
  const linked = await f.host.saveQuestion(other, "不能替换已有原话", questionId);
  assert.equal(linked.original, original);
  const task = await f.host.startResearch(id, request);
  const control = action => f.host.controlResearch(id, task.id, action);
  const state = () => f.settled(task.id);
  assert.equal((await f.host.research(other)).tasks.length, 0);
  await assert.rejects(f.host.controlResearch(other, task.id, { type: "approve" }), /当前会话/);
  assert.match((await state()).approval, /合成实验/);
  f.store.setAccess(id, "read");
  await assert.rejects(control({ type: "approve" }), /仅阅读/);
  f.store.setAccess(id, "autonomous");
  await control({ type: "approve" });
  const done = await state();
  assert.match(done.observation, /3 → 1/);
  assert.match(done.inference, /否定严格必增/);
  assert.match(done.approval, /Crossref/);
  const file = join(f.root, done.artifact);
  const saved = await stat(file);
  await assert.rejects(control({ type: "narrow", scope: "额外读取", sources: [{ resourceId: "x", revision: "1" }] }), /收窄/);
  await control({ type: "narrow", scope: "排除端侧", sources: [], publicQuery: "server scheduling" });
  assert.match((await state()).approval, /server scheduling/);
  await control({ type: "pause" });
  await f.reopen();
  assert.equal((await state()).status, "paused");
  await control({ type: "resume" });
  assert.match((await state()).approval, /Crossref/);
  await control({ type: "deny" });
  assert.equal((await state()).status,"paused");
  await control({ type: "resume" });
  const final = await state();
  assert.equal(final.status, "completed");
  assert.equal(final.scope, "排除端侧");
  assert.equal(final.papers, undefined);
  assert.equal(final.artifact, done.artifact);
  assert.equal(final.checkpoints.filter(c => c.detail.includes("正在执行合成回放")).length, 1);
  assert.equal((await stat(file)).mtimeMs, saved.mtimeMs);
  assert.equal(f.notices.length, 1);

  // 已完成步骤的外部产物消失时，恢复不能重新运行或继续联网。
  const second = await f.host.startResearch(id, request);
  await f.settled(second.id);
  await f.host.controlResearch(id, second.id, { type: "approve" });
  const savedTask = await f.settled(second.id);
  await f.host.controlResearch(id, second.id, { type: "pause" });
  await rm(join(f.root, savedTask.artifact));
  await f.host.controlResearch(id, second.id, { type: "resume" });
  const stopped = await f.settled(second.id);
  assert.equal(stopped.status, "failed");
  assert.match(stopped.error, /产物缺失/);
});

test("仅审查明确勾选的已核原句，合并保留冲突，退出中断的模型请求不重复发送", async t => {
  const inputs = [];
  const f = await fixture(t, async (system, prompt, signal) => {
    const input = JSON.parse(prompt);
    inputs.push(input);
    if (inputs.length > 1) await delay(10_000, null, { signal });
    const review = { anchor: input.sources[0], dispute: "fact", conditions: "单机", stance: "support", reason: "支持" };
    return JSON.stringify({ reviews: [
      review, { ...review, stance: "oppose", reason: "反对" },
      { ...review, anchor: { ...review.anchor, page: 999 }, reason: "伪造页" },
    ] });
  });
  const { id } = f;
  const docs = await f.importPapers();
  const original = "Alpha 和 Beta 谁更快，端到端延迟是否降低？";
  const { id: questionId } = await f.host.saveQuestion(id, original);
  const request = { questionId, sources: [], scope: "只比较服务器", review: true };
  let task = await f.host.startResearch(id, request);
  assert.equal((await f.settled(task.id)).evidence, undefined);
  assert.equal(inputs.length, 0);
  request.sources = [docs[0]];
  task = await f.host.startResearch(id, request);
  const result = await f.settled(task.id);
  assert.equal(result.status, "completed", result.error);
  assert.equal(result.conflicts.length, 2);
  assert.doesNotMatch(result.reviewText, /伪造页/);
  assert.deepEqual(inputs[0], { original, scope: request.scope, sources: result.evidence.evidence.map(e => e.anchor) });
  assert.ok(inputs[0].sources.every(anchor => anchor.resourceId === docs[0].resourceId));
  task = await f.host.startResearch(id, request);
  await t.waitFor(() => assert.equal(inputs.length, 2));
  await f.reopen();
  assert.equal((await f.settled(task.id)).status, "paused");
  await f.host.controlResearch(id, task.id, { type: "resume" });
  const recovered = await f.settled(task.id);
  assert.ok(recovered.gaps.some(line => line.includes("未重复调用")));
  assert.equal(inputs.length, 2);
});

test("联网中止会停止实际请求；未完成的委托不通知完成", async t => {
  let started;
  t.mock.method(globalThis, "fetch", (url, { signal }) => new Promise((_, reject) => {
    started = { url, signal };
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  const f = await fixture(t);
  const { id } = f;
  const { id: questionId } = await f.host.saveQuestion(id, "私下原话");
  const task = await f.host.startResearch(id, { questionId, scope: "本机资料", sources: [], publicQuery: "latency" });
  assert.equal((await f.settled(task.id)).status, "waiting");
  assert.equal(started, undefined);
  await f.host.controlResearch(id, task.id, { type: "approve" });
  await t.waitFor(() => assert.ok(started));
  assert.equal(started.url.searchParams.get("query.title"), "latency");
  assert.equal((await f.host.controlResearch(id, task.id, { type: "cancel" })).status, "cancelled");
  assert.ok(started.signal.aborted);
  assert.deepEqual(f.notices, []);
});
