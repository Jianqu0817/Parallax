import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { HistoryStore } from "../runtime/history.ts";
import { Workspace } from "../services/workspace/index.ts";
import { openLearning } from "../services/learning/index.ts";
import { openResearch } from "../services/praxis/tasks.ts";
import { openMemory } from "../services/memory/index.ts";

const project = { kind: "project", id: "timing" };
const save = item => ({ type: "save", item });
const idea = text => save({ kind: "idea", text });
const range = (mode, conversationIds) => ({ type: "setRange", range: { mode, conversationIds } });

async function fixture(t, target) {
  const dir = await mkdtemp(join(tmpdir(), "parallax-memory-"));
  const workspace = new Workspace(dir);
  let store = new HistoryStore(dir);
  const open = () => openMemory(store, workspace, dir, async () => target ?? dir);
  const id = store.open(project).conversationId;
  const api = open();
  t.after(async () => {
    store.db.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, store, workspace, id, api, change: action => api.updateMemory(id, action),
    reopen() {
      store.db.close();
      store = new HistoryStore(dir);
      return open();
    } };
}

test("按实际回执重放猜想、反例、修订与新依据，原文和摘要分离", async t => {
  const f = await fixture(t);
  const { id, store, dir, change, workspace } = f;
  const tasks = openResearch(store, dir, {}, () => assert.fail(), () => {});
  const text = "提高预测精度，按时交付数必然增加。";
  const question = await tasks.saveQuestion(id, text);
  const weather = await tasks.saveQuestion(id, "降雨预测");
  const { id: taskId } = await tasks.startResearch(id, {
    questionId: question.id, scope: "单机合成排序", sources: [], experiment: "rank-always",
  });
  await t.waitFor(() => assert.ok(!tasks.running()));
  await assert.rejects(change(save({ kind: "observation", text: "还未执行", taskId })), /回执/);
  await tasks.controlResearch(id, taskId, { type: "approve" });
  await t.waitFor(() => assert.ok(!tasks.running()));
  const task = (await tasks.research(id)).tasks[0];
  assert.equal(task.status, "completed", task.error);
  await tasks.close();
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const day = 86400000;
  const first = (await change(save({ kind: "idea", text, questionId: question.id }))).items[0];
  t.mock.timers.tick(14 * day);
  const counter = await change(save({ kind: "observation", text: "提高精度没有改变排序。", taskId, counters: first.id }));
  assert.equal(counter.items[0].quote, task.observation);
  assert.equal(counter.items[1].status, "contested");
  t.mock.timers.tick(5 * day);
  const revised = (await change(save({ kind: "idea", text: "要先改变执行顺序。", supersedes: first.id,
    questionId: question.id }))).items[0];
  t.mock.timers.tick(100 * day);
  const file = join(dir, "synthetic.md");
  await writeFile(file, "摘要\f同一排序不改变调度决策。");
  const { resourceId, revision } = await workspace.bind(id, file);
  const anchor = { resourceId, revision, page: 2, quote: "同一排序不改变调度决策。" };
  const claim = { kind: "claim", text: "论文仅讨论给定条件下的调度。", supports: revised.id,
    questionId: question.id, anchor };
  await assert.rejects(change(save({ ...claim, anchor: { ...anchor, quote: "没说过" } })), /原文/);
  const latest = (await change(save(claim))).items[0];
  await change(save({ kind: "idea", text: "气象实验降雨预测精度提高。", questionId: weather.id }));
  const api = f.reopen();
  const history = await api.memory(id, "预测精度");
  assert.equal(history.items.length, 5);
  assert.equal(history.items.find(item => item.id === first.id).status, "superseded");
  const context = await api.context(id, "预测精度", 4000);
  assert.ok(context.includes(revised.text) && context.includes(anchor.quote) && context.includes(task.observation));
  assert.ok(!context.includes(first.text));
  const focused = await api.context(id, "之前为什么放弃了预测精度猜想？", 3000, true, question.id);
  const timeline = focused.split("\n").map(line => JSON.parse(line));
  assert.equal(timeline.length, 4);
  assert.ok(timeline.every(row => row.问题 === question.id));
  assert.equal(timeline.find(row => row.状态 === "superseded").原文, first.text);
  assert.equal(timeline.find(row => row.反驳 === first.id).定位[0].原文, task.observation);
  assert.equal(timeline.find(row => row.修订了 === first.id).id, revised.id);
  assert.equal(timeline.find(row => row.支持 === revised.id).id, latest.id);
  assert.equal(await api.context(id, "预测精度", 3000, true, "unknown"), "");
  assert.equal(await api.context(id, "预测精度", 20), "");
  await api.updateMemory(id, { type: "revokeSource", sourceId: latest.sourceId });
  const rebuilt = await api.updateMemory(id, { type: "rebuild" });
  assert.equal(rebuilt.items.find(item => item.id === latest.id).status, "unsupported");
  assert.ok(!(await api.context(id, "调度", 4000)).includes(anchor.quote));
  assert.ok(!(await api.context(id, "之前", 3000, true, question.id)).includes(latest.id));
});

test("当前、指定、全局与双向隔离先限制读取，不泄漏外域关系", async t => {
  const { id, store, api, change } = await fixture(t);
  const same = store.open(project).conversationId;
  const other = store.open({ kind: "course", id: "timing" }).conversationId;
  const free = store.open({ kind: "free" }).conversationId;
  const free2 = store.open({ kind: "free" }).conversationId;
  const secret = (await api.updateMemory(other, idea("分诊课程保密标题"))).items[0];
  await api.updateMemory(same, idea("同项目资料"));
  assert.deepEqual((await api.memory(id)).items.map(row => row.conversationId), [same]);
  await api.updateMemory(free, idea("自由会话"));
  assert.deepEqual((await api.memory(free2)).items, []);
  const global = await change(range("global"));
  assert.equal(global.items.length, 3);
  const own = (await change(save({ kind: "idea", text: "跨域对照", supports: secret.id }))).items[0];
  const selected = await change(range("selected", [same]));
  assert.deepEqual(selected.items.map(row => row.conversationId), [same]);
  await assert.rejects(change({ type: "withdraw", id: secret.id }), /范围/);
  const isolated = await change(range("isolated"));
  assert.equal(isolated.items[0].id, own.id);
  assert.ok(!JSON.stringify(isolated).includes(secret.id));
  assert.equal(await api.context(id, "分诊课程", 1000), "");
  const outsider = await api.updateMemory(other, range("global"));
  assert.ok(!JSON.stringify(outsider).includes(own.text));
  store.setAccess(id, "read");
  await assert.rejects(change(idea("禁止写入")), /仅阅读/);
});

test("逐句核实用户、老师和真实作答，纠正评估后不再注入", async t => {
  const { id, store, api, change } = await fixture(t);
  const learning = openLearning(store, []);
  const answer = { turnId: "t1", conversationId: id, scope: project, action: "ask", activity: "teach_back",
    text: "排队四秒、服务六秒，所以请求总共用时十秒。" };
  store.begin(answer);
  store.record({ turnId: "t1", seq: 1, type: "delta", text: "注意计时口径。" });
  store.record({ turnId: "t1", seq: 2, type: "end", status: "completed" });
  await assert.rejects(change(save({ kind: "idea", turnId: "t1", text: "我懂了" })), /原话/);
  await assert.rejects(change(save({ kind: "preference", text: "请简短" })), /长期偏好/);
  const opinion = await change(save({ kind: "opinion", turnId: "t1", text: "小Z提醒计时。" }));
  assert.equal(opinion.items[0].quote, "注意计时口径。");
  await learning.record(answer, { conversationId: id, turnId: "t1", goal: "解释时延", hints: "未给提示" },
    JSON.stringify({ turnId: "t1", ability: "explain", quote: answer.text, kind: "performance",
      help: "none", reason: "区分了排队与服务。", verdict: "supported" }));
  const [{ id: evidenceId }] = await learning.abilities(id);
  await change(save({ kind: "ability", evidenceId, text: "解释时延" }));
  assert.match(await api.context(id, "时延", 1000), /排队四秒.*未给提示/);
  await learning.changeRoute(id, { type: "correct", evidenceId, reason: "误判" });
  assert.ok(!(await api.context(id, "时延", 1000)).includes(answer.text));
});

test("外部编辑先看差异、再作修订，旧备份和重建都不能复活撤回记录", async t => {
  const { id, change, api, dir, reopen } = await fixture(t);
  const old = (await change(idea("旧思路：直接加速。"))).items[0];
  const file = join(dir, "视差手稿", "记忆", id, old.id + ".md");
  const ledger = join(dir, "视差手稿", "记忆", id, "记录.json");
  await writeFile(file, "第一稿");
  assert.deepEqual((await api.memory(id)).changes, [{ id: old.id, before: old.text, after: "第一稿" }]);
  const text = "新思路：应先检查额外开销。";
  await writeFile(file, text);
  await assert.rejects(change({ type: "acceptEdit", id: old.id }), /刷新/);
  const preview = await change({ type: "rebuild" });
  assert.equal(preview.items[0].text, old.text);
  assert.equal(preview.changes[0].after, text);
  const revision = (await change({ type: "acceptEdit", id: old.id })).items[0];
  assert.equal(revision.text, text);
  assert.equal(revision.supersedes, old.id);
  assert.equal(await readFile(file, "utf8"), old.text);
  await writeFile(file, "丢弃草稿");
  await api.memory(id);
  assert.deepEqual((await change({ type: "discardEdit", id: old.id })).changes, []);
  await change({ type: "export" });
  const destination = await fixture(t, dir);
  const restored = await destination.change({ type: "import" });
  assert.equal(restored.items.length, 2);
  assert.equal(restored.items[0].text, text);
  assert.ok((await destination.api.context(destination.id, "新思路", 1000)).includes(text));
  const beforeWithdrawal = await readFile(ledger, "utf8");
  await change({ type: "withdraw", id: revision.id });
  const returned = reopen();
  await returned.updateMemory(id, { type: "import" });
  const rebuilt = await returned.updateMemory(id, { type: "rebuild" });
  assert.deepEqual(rebuilt.items.map(item => item.status), ["superseded"]);
  assert.equal(await returned.context(id, "新思路 旧思路", 2000), "");
  await writeFile(ledger, beforeWithdrawal);
  await assert.rejects(returned.updateMemory(id, idea("冲突写入")), /未覆盖/);
  const stale = await returned.updateMemory(id, { type: "rebuild" });
  assert.deepEqual(stale.items.map(item => item.status), ["superseded"]);
});
