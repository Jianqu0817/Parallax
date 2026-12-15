import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), "px-domain-"));
  const picks = [];
  const host = await createHost({ dataDir, pickFile: async () => null, pickPaths: async () => picks,
    pickDirectory: async () => dataDir });
  t.after(async () => {
    await host.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  async function space(kind, name, domainIds) {
    const { id } = await host.changeSpace({ type: "create", kind, name, domainIds });
    const scope = { kind, id };
    const { conversationId } = await host.open(scope);
    return { scope, conversationId };
  }
  async function add(id, grant, title, text) {
    picks[0] = join(dataDir, title + ".md");
    await writeFile(picks[0], text);
    const [doc] = await host.importSources(id, "files", grant);
    assert.equal(doc.grant, grant);
    return doc;
  }
  const first = await space("domain", "系统");
  const second = await space("domain", "运筹");
  const course = await space("course", "调度课", [first.scope.id, second.scope.id]);
  const project = await space("project", "实验", [first.scope.id]);
  return { host, first, second, course, project, add };
}

test("领域多库单向共享：版本、索引与论文卡按真实归属读取，解除关联、删除和撤权立即生效", async t => {
  const { host, first, second, course, project, add } = await fixture(t);
  const a = first.conversationId, b = second.conversationId;
  const c = course.conversationId, p = project.conversationId;
  const d = (await host.open(first.scope)).conversationId;
  const shared = await add(a, "domain", "排队", "调度延迟包括排队时间。");
  const other = await add(b, "domain", "工作", "服务时间不含等待。");
  const secret = await add(a, "conversation", "私有", "私有材料");
  const projectDoc = await add(p, "project", "项目", "实验记录");
  const ids = async id => new Set((await host.library(id)).map(doc => doc.resourceId));
  assert.deepEqual(await ids(d), new Set([shared.resourceId]));
  assert.deepEqual(await ids(c), new Set([shared.resourceId, other.resourceId]));
  assert.deepEqual(await ids(p), new Set([shared.resourceId, projectDoc.resourceId]));
  assert.deepEqual(await ids(a), new Set([shared.resourceId, secret.resourceId]));
  await assert.rejects(host.importSources(c, "files", "domain"));
  await assert.rejects(host.pageView(c, { ...secret, page: 1 }));
  await assert.rejects(host.pageView(c, { ...projectDoc, page: 1 }));
  assert.equal((await host.pageView(c, { ...other, page: 1 })).text, "服务时间不含等待。");
  const search = () => host.searchSources(c, { query: "调度延迟包括排队时间", sources: [shared] });
  assert.equal((await search()).evidence[0].anchor.resourceId, shared.resourceId);
  const card = await host.paperCard(d, shared, "deep");
  assert.equal((await host.paperCard(c, shared, "read")).title, card.title);
  await assert.rejects(host.paperCard(c, shared, "correct", "越权改写"), /原领域/);
  await assert.rejects(host.revokeSource(c, shared.resourceId), /原领域/);
  await host.changeSpace({ type: "domains", id: course.scope.id, domainIds: [second.scope.id] });
  assert.deepEqual(await ids(c), new Set([other.resourceId]));
  assert.equal((await search()).evidence.length, 0);
  await assert.rejects(host.paperCard(c, shared, "read"));
  await assert.rejects(host.pageView(c, { ...shared, page: 1 }));
  await host.changeSpace({ type: "trash", id: first.scope.id });
  assert.deepEqual(await ids(p), new Set([projectDoc.resourceId]));
  await assert.rejects(host.pageView(p, { ...shared, page: 1 }));
  await host.changeSpace({ type: "recover", id: first.scope.id });
  assert.ok((await ids(p)).has(shared.resourceId));
  await host.revokeSource(d, shared.resourceId);
  await assert.rejects(host.findInSource(p, shared, "时间"));
  assert.deepEqual(await ids(p), new Set([projectDoc.resourceId]));
});

test("领域记忆只继承有权证据；私有、隔离、迁入、回收站及撤销的记录不进入面板或后续请求", async t => {
  const { host, first, course, project, add } = await fixture(t);
  const a = first.conversationId, c = course.conversationId, p = project.conversationId;
  const endpoint = await startEndpoint();
  t.after(() => endpoint.close());
  await host.saveModelSettings({ api: "openai-completions", baseUrl: endpoint.baseUrl, model: "parallax-test" });
  async function ask(turnId, text) {
    const events = await Array.fromAsync(host.run({ ...course, turnId, text, activity: "read",
      action: "ask", recall: { history: true } }));
    assert.equal(events.at(-1).status, "completed");
    return JSON.stringify(endpoint.requests.at(-1));
  }
  const save = (id, item) => host.updateMemory(id, { type: "save", item });
  const range = (id, mode) => host.updateMemory(id, { type: "setRange", range: { mode } });
  const shared = await add(a, "domain", "共享", "调度延迟采用全程计时。");
  const secret = await add(a, "conversation", "私有", "调度延迟隐藏附件。");
  const note = "调度延迟首先区分服务和等待。";
  const [{ id: noteId }] = (await save(a, { kind: "idea", text: note })).items;
  for (const [doc, quote] of [[shared, "全程计时"], [secret, "隐藏附件"]]) {
    await save(a, { kind: "claim", text: "调度延迟：" + quote, anchor: { ...doc, page: 1, quote } });
  }
  await save(p, { kind: "idea", text: "调度延迟兄弟项目内容。" });
  const panel = async id => JSON.stringify(await host.memory(id));
  assert.match(await panel(c), /全程计时/);
  assert.equal((await host.memory(c, "调度延迟")).items.find(item => item.id === noteId).inherited, true);
  assert.equal((await host.memory(a)).items.find(item => item.id === noteId).inherited, undefined);
  assert.doesNotMatch(await panel(c), /隐藏附件|兄弟项目/);
  assert.match(await panel(p), /全程计时/);
  assert.doesNotMatch(await panel(a), /兄弟项目/);
  await assert.rejects(host.updateMemory(c, { type: "withdraw", id: noteId }), /原领域/);
  await assert.rejects(save(c, { kind: "idea", text: "不应覆盖领域记录", supersedes: noteId }), /原领域/);
  await host.updateMemory(c, { type: "export" });
  const restored = await host.updateMemory(c, { type: "import" });
  assert.ok(restored.items.every(item => item.inherited && item.conversationId === a));
  const firstRequest = await ask("initial", "以前怎样算调度延迟？");
  assert.ok(firstRequest.includes(note));
  assert.match(firstRequest, /全程计时/);
  assert.doesNotMatch(firstRequest, /隐藏附件|兄弟项目/);
  await range(c, "isolated");
  assert.deepEqual(await host.library(c), []);
  await assert.rejects(host.pageView(c, { ...shared, page: 1 }));
  assert.deepEqual((await host.memory(c)).items, []);
  await range(c, "current");
  await host.revokeSource(a, shared.resourceId);
  assert.doesNotMatch(await panel(c), /全程计时/);
  await range(a, "isolated");
  assert.deepEqual((await host.memory(c)).items, []);
  await range(a, "current");
  await host.changeConversation({ type: "trash", conversationId: a });
  assert.deepEqual((await host.memory(c)).items, []);
  await host.changeConversation({ type: "recover", conversationId: a });
  assert.ok((await panel(c)).includes(note));
  await host.changeSpace({ type: "domains", id: course.scope.id, domainIds: [] });
  assert.doesNotMatch(await ask("after-unlink", "换种问法，调度延迟的定义是什么？"), /区分服务和等待|全程计时|隐藏附件/);
  await host.changeConversation({ type: "move", conversationId: p, scope: first.scope });
  assert.doesNotMatch(await panel(a), /兄弟项目/);
});
