import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;

test("Pi 并行核查：先确认，拒绝不启动；两页各用独立会话，撤权后不能再看报告", { timeout: 20000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), "px-jobs-"));
  const file = join(folder, "计时.md");
  const lines = ["LEFT-PAGE-71", "UNSELECTED-PAGE-83", "RIGHT-PAGE-29"];
  await writeFile(file, lines.join("\f"));
  const scope = { kind: "free" };
  const host = await createHost({ dataDir: join(folder, "app"), pickPaths: async () => [file], pickFile: async () => null });
  const reviews = [];
  const calls = [];
  // Hold each reviewer open until both requests have arrived. A serial loop cannot pass this barrier.
  const release = Promise.withResolvers();
  const endpoint = await startEndpoint(async ({ request, tool, text, end }) => {
    if (!request.tools?.length) {
      reviews.push(request);
      await release.promise;
      text(JSON.stringify(request.messages).includes(lines[0]) ? "LEFT-REPORT-77" : "RIGHT-REPORT-97");
    } else if (calls.length) {
      return tool(...calls.shift());
    } else {
      text("继续讨论。");
    }
    end();
  });
  t.after(async () => {
    release.resolve();
    await host.close();
    await endpoint.close();
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  });
  await host.saveModelSettings({ model: "offline", api: "openai-completions", baseUrl: endpoint.baseUrl, searchMode: "off" });
  const { conversationId } = await host.open(scope);
  const [doc] = await host.importSources(conversationId, "files");
  assert.equal(doc.pages, 3);
  const pages = [1, 3].map(page => ({ resourceId: doc.resourceId, revision: doc.revision, page }));
  const delegation = { question: "各页计时的起点是什么？", pages };

  async function ask(name, args, allow) {
    const start = endpoint.requests.length;
    calls.push([name, args]);
    const events = [];
    for await (const event of host.run({
      turnId: randomUUID(), scope, conversationId, activity: "auto", action: "ask",
      text: name === "parallel_review" ? "委托独立核查第 1、3 页。前台私信 CHAT-ONLY-81" : "查看之前的任务。",
    })) {
      events.push(event);
      if (event.type !== "approval") continue;
      assert.notEqual(allow, undefined, "查看结果不应要求启动新任务");
      assert.equal(endpoint.requests.length - start, 1, "审批前只应有发起工具调用的主对话");
      assert.equal(reviews.length, 0);
      assert.deepEqual((await host.agentWorkspace(conversationId)).jobs, []);
      assert.match(event.operation, /2 次.*计费/);
      assert.match(event.target, /计时.md · 第 1 页\n计时.md · 第 3 页/);
      await host.decide(event.requestId, allow);
    }
    assert.equal(events.at(-1)?.status, "completed", JSON.stringify(events));
    assert.equal(events.filter(e => e.type === "approval").length, allow === undefined ? 0 : 1);
    assert.equal(calls.length, 0);
    const chat = endpoint.requests.slice(start).filter(request => request.tools?.length);
    assert.equal(chat.length, 2);
    assert.equal(chat[1].messages.at(-1).role, "tool");
    return { events, chat, receipt: JSON.parse(chat[1].messages.at(-1).content) };
  }

  const denied = await ask("parallel_review", delegation, false);
  assert.equal(denied.receipt.declined, true);
  assert.ok(denied.events.some(e => e.activity?.state === "declined"));
  assert.equal(reviews.length, 0);
  assert.deepEqual((await host.agentWorkspace(conversationId)).jobs, []);

  const started = await ask("parallel_review", delegation, true);
  const { id, status } = started.receipt;
  assert.equal(status, "running");
  assert.ok(started.events.some(e => e.activity?.effect?.refresh?.includes("tasks")));
  await t.waitFor(() => assert.equal(reviews.length, 2), { timeout: 5000 });
  assert.equal((await host.agentWorkspace(conversationId)).jobs[0].status, "running");
  release.resolve();
  await t.waitFor(() => assert.equal(host.running(), false), { timeout: 5000 });

  const inputs = reviews.map(request => {
    assert.equal(request.tools?.length ?? 0, 0);
    assert.deepEqual(request.messages.map(message => message.role), ["system", "user"]);
    assert.doesNotMatch(JSON.stringify(request.messages), /CHAT-ONLY-81|UNSELECTED-PAGE-83/);
    const content = request.messages.at(-1).content;
    return JSON.parse(Array.isArray(content) ? content.map(block => block.text).join("") : content);
  });
  assert.deepEqual(inputs.sort((a,b) => a.page - b.page), pages.map(({ page }) => ({
    question: delegation.question, document: doc.title, page, text: lines[page - 1],
  })));
  const list = await ask("workspace_jobs", { action: "list" });
  assert.deepEqual(list.receipt.map(job => job.id), [id]);
  assert.equal(list.receipt[0].status, "completed");
  assert.equal(list.receipt[0].result, undefined);
  const result = await ask("workspace_jobs", { action: "result", id });
  assert.match(result.receipt.result, /第 1 页\nLEFT-REPORT-77\n\n《计时.md》第 3 页\nRIGHT-REPORT-97/);
  await host.revokeSource(conversationId, doc.resourceId);
  assert.deepEqual((await host.agentWorkspace(conversationId)).jobs, []);
  const hidden = await ask("workspace_jobs", { action: "result", id });
  assert.equal(hidden.receipt.ok, false);
  assert.doesNotMatch(JSON.stringify(hidden.chat), /LEFT-REPORT-77|RIGHT-REPORT-97|LEFT-PAGE-71|RIGHT-PAGE-29/);
  assert.equal(reviews.length, 2);
});
