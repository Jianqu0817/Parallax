import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHost } from "../runtime/index.ts";
import { openPi } from "../runtime/pi.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;
const scope = { kind: "free" };
const old = "我的猜想是等待时间一定缩短。";
const draft = "我的调度草稿：" + "A7 B2; ".repeat(55_000); // >96K; an earlier turn can leave intact.
const material = "表一：服务时间。" + "C1 D3; ".repeat(15_000);
const question = "请核对我选的这张表。";
const handover = "学生还在独立核算等待时间。";
const reply = "先检查单位。";
const isSummary = request => JSON.stringify(request.messages.at(-1)).includes("你负责交接一段学习与研究经历");

// Send accounting on the actual OpenAI stream. Do not seed Pi or overwrite its transcript.
function report({ response, request, count }, input, output) {
  const usage = { prompt_tokens: input, completion_tokens: output, total_tokens: input + output };
  const chunk = { id: "chatcmpl-" + count, object: "chat.completion.chunk", model: request.model, choices: [], usage };
  response.write("data: " + JSON.stringify(chunk) + "\n\n");
}

async function fixture(t,withClaim=true) {
  const dataDir = await mkdtemp(join(tmpdir(), "px-context-edge-"));
  const file = join(dataDir, "合成表.txt");
  await writeFile(file, material);
  const options = { dataDir, pickFile: async () => file };
  let host = await createHost(options);
  let mode, total, turnId;
  const endpoint = await startEndpoint(ctx => {
    const { request, text, end } = ctx;
    if (isSummary(request)) {
      if (mode === "cancelled") void host.cancel(turnId);
      text(mode === "failed" ? "不完整的交接" :
        "【学习交接】" + handover);
    } else if (mode === "overflow") {
      mode = undefined;
      report(ctx, 500_000, 0);
      return end("length");
    } else {
      text(reply);
      if (total) report(ctx, total - 10, 10);
    }
    end();
  });
  t.after(async () => {
    await host.close();
    await endpoint.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  await host.saveModelSettings({
    api: "openai-completions", baseUrl: endpoint.baseUrl, model: "GLM-5.3-Flash",
    contextProfile: "study-500k", contextWindow: 500000, maxTokens: 65536,
  });
  const { conversationId } = await host.open(scope);
  const { resourceId, revision } = await host.pickSource(conversationId);
  const selection = { resourceId, revision, page: 1, quote: material };
  const transcript = join(dataDir, "pi", "sessions", conversationId + ".jsonl");
  async function entries() {
    return (await readFile(transcript, "utf8")).trim().split(/\r?\n/).map(line => JSON.parse(line));
  }
  async function ask(id, text, { usage, behavior, ...extra } = {}) {
    turnId = id;
    total = usage;
    mode = behavior;
    const turn = { conversationId, scope, turnId, activity: "read", action: "ask", text, ...extra };
    const start = endpoint.requests.length;
    const events = await Array.fromAsync(host.run(turn));
    const requests = endpoint.requests.slice(start);
    const expected = ["failed", "cancelled"].includes(behavior) ? behavior : "completed";
    assert.equal(events.at(-1).status, expected, JSON.stringify(events.at(-1)));
    for (const request of requests) {
      assert.equal(request.max_tokens, 65536);
      if (isSummary(request)) assert.equal(request.tools?.length ?? 0, 0);
    }
    const stats = await host.getDiscussion(conversationId);
    if (usage) assert.equal(stats.inputTokens + stats.outputTokens, usage);
    return { events, requests, stats, turn };
  }
  async function reopen() {
    await host.close();
    host = await createHost(options);
    return (await host.open(scope, conversationId)).history;
  }
  async function manual() {
    const session = await openPi(dataDir, conversationId, "小Z", []);
    try { await session.compact(); } finally { session.dispose(); }
    assert.ok(isSummary(endpoint.requests.at(-1)));
  }
  if (withClaim) await ask("claim", old);
  return { ask, entries, selection, manual, reopen, requests: endpoint.requests };
}

test("500K：上轮用量未超线，加本轮材料后 375000 不整理，375001 先整理再答", async t => {
  async function run(usage) {
    const { ask, entries, selection } = await fixture(t);
    assert.ok(usage < 375000);
    await ask("draft", draft, { usage });
    const { requests, stats } = await ask("check", question, { selection });
    assert.ok(JSON.stringify(requests.at(-1).messages.at(-1)).includes(material));
    return { requests, estimated: stats.estimatedInput, checkpoint: (await entries()).find(e => e.type === "compaction") };
  }
  // Calibrate this build's live prompt overhead, including the temporary layer removed from previous usage.
  const probe = await run(330000);
  const delta = probe.estimated - 330000;
  assert.ok(delta > 29000 && delta < 31000, "未计入本轮约 30K 的选择：" + delta);
  const exact = await run(375000 - delta);
  assert.equal(exact.estimated, 375000);
  assert.equal(exact.requests.length, 1);
  assert.equal(exact.checkpoint, undefined);
  const over = await run(375001 - delta);
  assert.deepEqual(over.requests.map(isSummary), [true, false]);
  assert.equal(over.checkpoint.tokensBefore, 375001);
  assert.equal(over.checkpoint.details.kind, "parallax-learning");
  assert.ok(over.estimated <= 375000);
  assert.ok(JSON.stringify(over.requests[1].messages).includes(handover));
});

for (const [behavior, label] of [["failed", "失败"], ["cancelled", "被取消"]]) {
  test(`500K：手动交接后再次整理${label}，保留旧检查点及新输入，不回退编程摘要或重复回答`, async t => {
    const { ask, entries, selection, manual, reopen, requests } = await fixture(t);
    await ask("draft", draft);
    await manual();
    const before = (await entries()).filter(e => e.type === "compaction");
    assert.equal(before.length, 1);
    assert.equal(before[0].details.kind, "parallax-learning");
    await ask("new", "第二次演算：" + draft, { usage: 355000 });
    const failed = await ask("check", question, { selection, behavior });
    assert.deepEqual(failed.requests.map(isSummary), [true]);
    assert.ok(!failed.events.some(event => event.type === "delta"));
    assert.ok(JSON.stringify(failed.requests[0].messages).includes(handover));
    const count = requests.length;
    const history = await reopen();
    assert.equal(requests.length, count);
    assert.deepEqual(history.map(h => h.turn.text), [old, draft, "第二次演算：" + draft, question]);
    assert.deepEqual(history.at(-1).turn, failed.turn);
    const records = await entries();
    assert.deepEqual(records.filter(e => e.type === "compaction"), before);
    assert.equal(records.filter(e => e.message?.role === "user" && JSON.stringify(e.message).includes(question)).length, 1);
    const resumed = await ask("resume", "先不查表，回到我的演算。");
    assert.deepEqual(resumed.requests.map(isSummary), [false]);
    assert.ok(JSON.stringify(resumed.requests[0].messages).includes(handover));
    assert.ok(JSON.stringify(resumed.requests[0].messages.at(-1)).includes("先不查表，回到我的演算。"));
  });
}

test("500K：上游输入满窗而无输出，Pi 溢出恢复走学习交接，原问题只答一次", async t => {
  const { ask, entries } = await fixture(t);
  await ask("draft", draft);
  const { events, requests } = await ask("overflow", "我卡在最后一步。", { behavior: "overflow" });
  assert.deepEqual(requests.map(isSummary), [false, true, false]);
  assert.ok(JSON.stringify(requests[2].messages).includes(handover));
  assert.ok(JSON.stringify(requests[2].messages.at(-1)).includes("我卡在最后一步。"));
  assert.equal(events.filter(e => e.type === "delta").map(e => e.text).join(""), reply);
  const records = await entries();
  assert.equal(records.filter(e => e.type === "compaction" && e.details.kind === "parallax-learning").length, 1);
  assert.equal(records.filter(e => e.message?.role === "user" && JSON.stringify(e.message).includes("我卡在最后一步。")).length, 1);
});

test("只有一轮长草稿时，满窗零输出仍可交接，不丢本次问题", async t => {
  const { ask } = await fixture(t,false);
  await ask("one",draft);
  const { requests } = await ask("continue","接着看最后一步。",{behavior:"overflow"});
  assert.deepEqual(requests.map(isSummary),[false,true,false]);
  assert.ok(JSON.stringify(requests[2]).includes(handover));
  assert.ok(JSON.stringify(requests[2]).includes("接着看最后一步。"));
});
