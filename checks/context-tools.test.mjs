import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;

const scope = { kind: "free" };
const heading = "表 1：排队时间。";
const row = "A7 B2; "; // 7 chars = 2 estimated tokens in Pi 1.10.
const model = "GLM-5.3-Flash";

async function fixture(t, selectionText, pageText, reply) {
  const dataDir = await mkdtemp(join(tmpdir(), "px-context-tools-"));
  const path = join(dataDir, "合成表.txt");
  await writeFile(path, selectionText + "\f" + pageText);
  const endpoint = await startEndpoint(reply);
  const host = await createHost({ dataDir, pickFile: async () => path });
  t.after(async () => {
    await host.close();
    await endpoint.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  await host.saveModelSettings({
    api: "openai-completions", baseUrl: endpoint.baseUrl, model,
    contextProfile: "study-500k", contextWindow: 500000, maxTokens: 65536,
  });
  const { conversationId } = await host.open(scope);
  const { resourceId, revision } = await host.pickSource(conversationId);
  const selection = { resourceId, revision, page: 1, quote: selectionText };
  const session = join(dataDir, "pi", "sessions", conversationId + ".jsonl");
  assert.equal(endpoint.requests.length, 0);
  async function ask(turnId, text, extra = {}) {
    const turn = { conversationId, scope, turnId, text, action: "ask", activity: "read", ...extra };
    const events = await Array.fromAsync(host.run(turn));
    assert.equal(events.at(-1).status, "completed", JSON.stringify(events.at(-1)));
    assert.ok(!events.some(e => e.type === "context" && e.phase === "compacting"));
    return host.getDiscussion(conversationId);
  }
  return { ask, session, selection, requests: endpoint.requests };
}

test("500K：整页大于可用输入时，续答只收到成对的可回查凭证，Pi 仍存完整工具结果", async t => {
  const page = "TABLE_BEGIN\n" + row.repeat(200_000) + "\nTABLE_END: excluding queue time.";
  const { ask, session, selection, requests } = await fixture(t, heading, page, ({ count, tool, text, end }) => {
    if (count === 1) return tool("read_page", { page: 2 });
    text("尚未看到表格正文，需要分段核对。");
    end();
  });
  const stats = await ask("table", "请再看第二页表格。", { selection });
  assert.equal(requests.length, 2);
  const [first, next] = requests;
  assert.ok(JSON.stringify(first.messages).includes(heading));
  assert.deepEqual(next.messages.slice(0, -2), first.messages);
  for (const request of requests) {
    assert.equal(request.max_tokens, 65536);
    assert.ok(!/TABLE_BEGIN|TABLE_END|A7 B2;/.test(JSON.stringify(request)), "表格片段不应混入出站请求");
  }
  const [call, result] = next.messages.slice(-2);
  const [tool] = call.tool_calls;
  assert.equal(tool.function.name, "read_page");
  assert.equal(result.role, "tool");
  assert.equal(result.tool_call_id, tool.id);
  const { toolCallId, note, ...ref } = JSON.parse(result.content);
  assert.equal(toolCallId, tool.id);
  assert.deepEqual(ref, { resourceId: selection.resourceId, revision: selection.revision, page: 2 });
  assert.match(note, /未提供正文/);
  assert.ok(stats.estimatedInput < 375000);
  const raw = await readFile(session, "utf8");
  const entries = raw.trim().split(/\r?\n/).map(line => JSON.parse(line));
  const local = entries.find(e => e.message?.role === "toolResult" && e.message.toolCallId === tool.id);
  assert.equal(local.message.toolName, "read_page");
  assert.ok(JSON.parse(local.message.content[0].text).text === page, "本地第 2 页应逐字保留");
  assert.ok(!entries.some(e => e.type === "compaction"));
});

for (const viaTool of [false, true]) {
  test(`500K：上轮${viaTool ? "读页工具" : "临时选段"}的 60K 材料不再发送，后续估算也不再计入`, async t => {
    const material = "TEMPORARY_EVIDENCE " + row.repeat(30_000);
    const { ask, selection, requests } = await fixture(t, viaTool ? heading : material, viaTool ? material : "附录",
      ({ count, tool, text, end, response, request }) => {
        if (viaTool && count === 1) return tool("read_page", { page: 2 });
        text("我们先对齐每行的计量单位。");
        if (count === (viaTool ? 2 : 1)) {
          // Simulate an upstream usage record that includes this turn's 60K of evidence.
          const usage = { prompt_tokens: 62000, completion_tokens: 20, total_tokens: 62020 };
          const chunk = { id: "chatcmpl-" + count, object: "chat.completion.chunk", model: request.model, choices: [], usage };
          response.write("data: " + JSON.stringify(chunk) + "\n\n");
        }
        end();
      });
    const prior = await ask("evidence", viaTool ? "请查看第二页。" : "请看这个选段。", { selection });
    assert.equal(requests.length, viaTool ? 2 : 1);
    assert.ok(JSON.stringify(requests.at(-1).messages.at(-1)).includes(material));
    assert.equal(prior.inputTokens, 62000);
    const next = await ask("followup", "我来核对单位。");
    assert.equal(requests.length, viaTool ? 3 : 2);
    const request = requests.at(-1);
    assert.equal(request.max_tokens, 65536);
    const body = JSON.stringify(request);
    assert.ok(body.includes("我们先对齐每行的计量单位。"));
    assert.ok(!body.includes("TEMPORARY_EVIDENCE") && body.length < 35000);
    assert.ok(next.estimatedInput < 10000, `短追问仍估算为 ${next.estimatedInput} tokens`);
  });
}
