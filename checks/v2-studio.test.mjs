import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { HistoryStore } from "../runtime/history.ts";
import { studioTools } from "../runtime/studioTools.ts";
import { Workspace } from "../services/workspace/index.ts";
import { openLearning } from "../services/learning/index.ts";
import { openMemory } from "../services/memory/index.ts";
import { openResearch } from "../services/praxis/tasks.ts";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "px-studio-"));
  const store = new HistoryStore(root);
  const workspace = new Workspace(root);
  const memory = openMemory(store, workspace, root, assert.fail);
  const research = openResearch(store, root, {}, assert.fail, () => {});
  const scope = { kind: "free" };
  const { conversationId: id } = store.open(scope);
  const host = {
    ...openLearning(store, []), ...research,
    listSpaces: async () => store.listSpaces(),
    changeSpace: async edit => store.changeSpace(edit),
    loadWorkspace: async key => store.loadWorkspace(key),
    saveWorkspace: async (key, patch) => store.saveWorkspace(key, patch),
  };
  t.after(async () => {
    await research.close();
    store.db.close();
    await rm(root, { recursive: true, force: true });
  });

  function turn(text, extra = {}, approve = () => true) {
    const input = { scope, conversationId: id, turnId: randomUUID(), text, action: "ask", activity: "read", ...extra };
    store.begin(input);
    const approvals = [], tracked = [];
    let declined = false;
    const tools = studioTools({
      host, memory, turn: input, signal: new AbortController().signal, online: false,
      access: () => store.conversation(id),
      writesBlocked: () => declined,
      declineWrite() { declined = true; },
      async approve(operation, target) { approvals.push({ operation, target }); return approve(); },
      allows: ref => extra.sources?.some(s => s.resourceId === ref.resourceId && s.revision === ref.revision) ?? false,
      track: (refs, ids) => tracked.push({ refs, ids }),
      run: (_call, _label, action) => action(),
    });
    return {
      input, approvals, tracked, names: tools.map(tool => tool.name),
      call: (name, action, args = {}) => tools.find(tool => tool.name === name).execute(randomUUID(), { action, ...args }),
    };
  }
  return { root, store, host, id, turn, workspace, memory };
}

test("创建多领域课程、改名和重设关联，保持自由对话位置；拒绝后不能换工具写入", async t => {
  const { store, id, turn } = await fixture(t);
  const { call } = turn("帮我把新排队论课程归到运筹和系统两边。");
  const spaces = (action, args) => call("organize_spaces", action, args);
  const domain = async name => (await spaces("create", { kind: "domain", name })).data.id;
  const domainIds = [await domain("运筹"), await domain("系统")];
  const course = await spaces("create", { kind: "course", name: "排队论", domainIds });
  assert.deepEqual(course.data.domainIds, domainIds);
  assert.ok(course.effect.refresh.includes("spaces"));
  const courseId = course.data.id;
  await spaces("rename", { id: courseId, name: "队列" });
  await spaces("domains", { id: courseId, domainIds: [domainIds[1]] });
  const saved = (await spaces("list")).data.spaces.find(space => space.id === courseId);
  assert.equal(saved.name, "队列");
  assert.deepEqual(saved.domainIds, [domainIds[1]]);
  assert.deepEqual(store.scope(id), { kind: "free" });
  const denied = turn("先别归档。", {}, () => false);
  await assert.rejects(denied.call("organize_spaces", "archive", { id: courseId }), /拒绝/);
  await assert.rejects(denied.call("study_notebook", "note", { text: "不要另存" }), /拒绝/);
  assert.equal(store.listSpaces().find(space => space.id === courseId).archived, false);
  assert.deepEqual(store.loadWorkspace(id), {});
});

test("补课返回点只交给工作台，草稿不进入模型；跳过不产生能力证据，建议未自动接受", async t => {
  const { turn, store, id, host } = await fixture(t);
  const { call } = turn("绕到概率论补一下，之后再接着读。");
  store.saveWorkspace(id, { draftText: "没发送的草稿", source: { resourceId: "paper", revision: "v1" },
    currentPage: 3, scrollByDocPage: { "paper@v1#3": 360 } });
  const route = (action, args) => call("study_route", action, args);
  const main = (await route("add", { title: "服务时间" })).data.nodes[0].id;
  await route("visit", { nodeId: main });
  const branch = await route("branch", { title: "概率论" });
  assert.equal(branch.data.canReturn, true);
  const back = await route("return");
  assert.equal(back.data.current, main);
  assert.equal(back.effect.restored.scrollTop, 360);
  assert.equal(back.effect.restored.draft, "没发送的草稿");
  assert.doesNotMatch(JSON.stringify([back.data, branch.data]), /没发送的草稿/);
  await route("skip", { nodeId: main });
  await route("propose", { title: "调整", reason: "补先备", steps: ["复习期望"] });
  await assert.rejects(route("accept", { nodeId: main }), /路线面板/);
  const snap = await host.route(id);
  assert.equal(snap.nodes.length, 2);
  assert.equal(snap.nodes[0].status, "skipped");
  assert.deepEqual(snap.evidence, []);
  assert.equal(snap.proposal.title, "调整");
});

test("仅选段时只新增小Z笔记和待核原文，保留已有记录；不把机器生成的请求写成学生立场", async t => {
  const { id, turn, store, root, workspace } = await fixture(t);
  const path = join(root, "source.md");
  const quote = "误差更小，不保证收益更高。";
  await writeFile(path, quote);
  const doc = await workspace.bind(id, path);
  const selection = { resourceId: doc.resourceId, revision: doc.revision, page: 1, quote };
  await workspace.verify(id, selection);
  store.saveWorkspace(id, { source: doc, localNotes: [{ id: "before", text: "先前笔记" }], draftText: "我的草稿" });
  const only = turn("请核对此处。", { selection, materialPrompt: true, sources: [] });
  assert.deepEqual(only.names, ["study_notebook"]);
  const note = await only.call("study_notebook", "note", { text: "记下例外" });
  const verify = await only.call("study_notebook", "verify", { text: "阈值变了吗？" });
  const saved = store.loadWorkspace(id);
  assert.equal(saved.draftText, "我的草稿");
  assert.equal(saved.localNotes[0].id, note.effect.note.id);
  assert.match(saved.localNotes[0].text, /^小Z/);
  assert.equal(saved.localNotes[1].id, "before");
  assert.equal(saved.dialecticaItems[0].id, verify.effect.dialectica.id);
  assert.equal(saved.dialecticaItems[0].origin, "excerpt");
  assert.equal(saved.dialecticaItems[0].originalClaim, quote);
  assert.deepEqual(saved.dialecticaItems[0].verificationQuestions, ["阈值变了吗？"]);
  const auto = turn("请核对选段。", { materialPrompt: true });
  await assert.rejects(auto.call("study_memory", "idea"), /摘录/);
  await assert.rejects(auto.call("study_notebook", "verify", { text: "核对" }), /提供自己的判断/);
});

test("记忆保留整轮原话和出处，不暴露其他空间、撤回记录或受限引文；批准后重新核对权限", async t => {
  const { id, turn, memory, store, workspace, root } = await fixture(t);
  const save = turn("以后讲排队论先用地铁举例。");
  await save.call("study_memory", "preference", { text: "老师臆测" });
  assert.equal(save.approvals[0].target, save.input.text);
  const [item] = (await memory.memory(id)).items;
  assert.equal(item.turnId, save.input.turnId);
  assert.equal(item.text, save.input.text);
  const sameTurn = await save.call("study_memory", "search", { query: "地铁" });
  assert.equal(sameTurn.data.records, "", "本次发言不应依赖刚为它生成的记忆");
  const other = store.open({ kind: "free" }).conversationId;
  await memory.updateMemory(other, { type: "save", item: { kind: "idea", text: "地铁的私有记录" } });
  const file = join(root, "private.md");
  await writeFile(file, "地铁的未选原文");
  const doc = await workspace.bind(id, file);
  await memory.updateMemory(id, { type: "save", item: { kind: "claim", text: "地铁的未选原文",
    anchor: { resourceId: doc.resourceId, revision: doc.revision, page: 1, quote: "地铁的未选原文" } } });
  const lookup = turn("我之前怎么说的？");
  const search = () => lookup.call("study_memory", "search", { query: "地铁" });
  const result = await search();
  assert.match(result.data.records, /地铁举例/);
  assert.doesNotMatch(result.data.records, /未选原文|私有记录/);
  assert.deepEqual(lookup.tracked.at(-1).ids, [item.id]);
  await memory.updateMemory(id, { type: "withdraw", id: item.id });
  assert.equal((await search()).data.records, "");
  const changed = turn("保存为偏好。", {}, () => { store.setAccess(id, "read"); return true; });
  await assert.rejects(changed.call("study_memory", "idea"), /仅阅读/);
  await assert.rejects(changed.call("study_route", "add", { title: "不能写入" }), /仅阅读/);
});

test("关联问题不重写原话；研究范围和启动须确认，暂停后恢复仍等待单独实验审批", async t => {
  const { host, turn, id, store } = await fixture(t);
  const other = store.open({ kind: "free" }).conversationId;
  const old = await host.saveQuestion(other, "误差降低是否必然改善调度？");
  const { call, approvals } = turn("继续追踪问题 " + old.id);
  const research = (action, args) => call("research_desk", action, args);
  const linked = await research("link", { questionId: old.id, original: "替换为肯定句" });
  assert.equal(linked.data.original, old.original);
  const request = { questionId: old.id, scope: "合成排序", experiment: "rank-always" };
  await assert.rejects(research("start", { ...request, sources: [{ resourceId: "forbidden", revision: "v1" }] }), /未获授权/);
  await assert.rejects(research("start", { ...request, publicQuery: "private" }), /关闭联网/);
  const denied = turn("暂不启动", {}, () => false);
  await assert.rejects(denied.call("research_desk", "start", request), /已拒绝/);
  assert.deepEqual((await host.research(id)).tasks, []);
  const task = await research("start", request);
  const taskId = task.data.id;
  assert.equal(task.data.status, "running");
  await t.waitFor(() => assert.ok(!host.running()));
  assert.equal((await research("pause", { taskId })).data.status, "paused");
  await research("resume", { taskId });
  await t.waitFor(() => assert.ok(!host.running()));
  const snapshot = await research("inspect", { taskId });
  assert.equal(snapshot.data.status, "waiting");
  assert.match(snapshot.data.approval, /合成实验/);
  assert.equal(snapshot.data.observation, undefined);
  await assert.rejects(research("approve", { taskId }), /研究面板/);
  assert.equal(approvals.length, 3);
  assert.deepEqual((await host.research(other)).tasks, []);
  assert.equal((await research("list")).data.tasks.length, 1);
  const save = turn("能改善地铁调度吗？");
  await assert.rejects(save.call("research_desk", "save", { original: "一定改善。" }), /原话/);
  assert.equal((await save.call("research_desk", "save")).data.original, save.input.text);
});
