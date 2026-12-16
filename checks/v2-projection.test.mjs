import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { fitToolResults } from "../runtime/contextBudget.ts";
import { HistoryStore } from "../runtime/history.ts";
import { createStudyContext } from "../runtime/studyContext.ts";

const ref = { resourceId: "paper", revision: "v3" };
const area = { ...ref, page: 3, region: { x: 0, y: 0.2, width: 0.5, height: 0.4 } };
const image = { type: "image", mimeType: "image/png", data: createCanvas(16, 16).toBuffer("image/png").toString("base64") };
const text = text => ({ type: "text", text });
const call = (name, id, args) => ({ type: "toolCall", id, name, arguments: args });
const reply = (...content) => ({
  role: "assistant", content, timestamp: Date.now(), usage: { totalTokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  stopReason: content.some(block => block.type === "toolCall") ? "toolUse" : "stop",
});
const receipt = (toolName, toolCallId, value) => ({
  role: "toolResult", toolName, toolCallId, timestamp: Date.now(), isError: false, content: [text(JSON.stringify(value))],
});
const page = receipt("view_pdf_page", "visual", { ...area, title: "PRIVATE_PAGE" });
const livePage = { ...page, content: [...page.content, image] };

for (const profile of [false, "study-500k"]) {
  test(`${profile || "默认"}：页图仅供本轮；历史和交接保留原话、公开判断与工具线索，撤权后仅保留独立原话`, async t => {
    const dir = await mkdtemp(join(tmpdir(), "px-projection-"));
    const store = new HistoryStore(dir);
    t.after(async () => { store.db.close(); await rm(dir, { recursive: true, force: true }); });
    const scope = { kind: "free" };
    const { conversationId } = store.open(scope);
    const manager = SessionManager.inMemory(dir);
    const signal = new AbortController().signal;
    let authorized = true;
    const allows = source => authorized && source.resourceId === ref.resourceId && source.revision === ref.revision;
    const summaries = [];
    function ask(turnId, question, instruction = "") {
      const turn = { conversationId, scope, turnId, text: question, activity: "read", action: "ask" };
      store.begin(turn);
      manager.appendMessage({ role: "user", content: instruction + question, timestamp: Date.now() });
      const deps = { refs: [], memoryIds: [] };
      return createStudyContext(manager, {
        turn, store, signal, phase() {},
        async read() {
          return { view: { allows, memories: new Set() }, permitted: allows, material: "", header: "", memory: "",
            boundary: "", boundaryDeps: deps, dependencies: deps };
        },
      }, profile, async (_, prompt) => {
        summaries.push(JSON.parse(prompt));
        return "【学习交接】检查计时口径。";
      }, 1, "");
    }

    const claim = "我不认为图中的延迟一定包含排队。";
    const teacher = "横轴标的是服务时间。";
    const first = ask("claim", claim, "我的教学偏好：OLD_PREFERENCE\n");
    const [user] = await first.project([]);
    assert.match(user.content, /OLD_PREFERENCE/);
    const mixed = reply(call("view_pdf_page", "visual", area), call("math_check", "math", { expression: "3+4" }));
    const math = receipt("math_check", "math", { ok: true, result: "7" });
    manager.appendMessage(mixed);
    first.retainImage(manager.appendMessage(page),livePage);
    manager.appendMessage(math);
    const live = [user, mixed, livePage, math];
    assert.deepEqual((await first.project(live)).slice(-3), live.slice(-3));
    for (const i of [1, 2]) {
      const read = reply(call("read_page", "r" + i, { page: i, quote: "PRIVATE_QUOTE" }));
      const result = receipt("read_page", "r" + i, { ...ref, page: i, text: "PRIVATE_BODY".repeat(1000) });
      manager.appendMessage(read);
      manager.appendMessage(result);
      live.push(read, result);
      assert.deepEqual(await first.project(live), live);
    }
    authorized = false;
    assert.doesNotMatch(JSON.stringify(await first.project(live)), /PRIVATE_|iVBOR/);
    authorized = true;
    manager.appendMessage(reply(text(teacher)));
    const second = ask("follow", "刚才那句话哪里需要补条件？");
    const history = await second.project(live);
    assert.equal(history[0].content, claim);
    assert.deepEqual(history[1].content.map(block => block.name), ["math_check"]);
    assert.deepEqual(history[2], math);
    assert.equal(history.length, 5);
    assert.ok(JSON.stringify(history).includes(teacher));
    assert.match(JSON.stringify(history), /read_page×2/);
    assert.doesNotMatch(JSON.stringify(history), /PRIVATE_|OLD_PREFERENCE|iVBOR/);
    const { compaction } = await second.nativeCompact("manual", signal);
    assert.deepEqual(compaction.details.refs, [ref]);
    assert.equal(summaries[0].entries[0].text, claim);
    assert.ok(JSON.stringify(summaries).includes(teacher));
    assert.doesNotMatch(JSON.stringify(summaries), /PRIVATE_|OLD_PREFERENCE|iVBOR/);
    authorized = false;
    assert.deepEqual((await second.project(live)).map(m => m.content), [claim, "刚才那句话哪里需要补条件？"]);
  });
}

test("学习档剩余空间放不下页图时保留原定位与未看图说明", () => {
  const [folded] = fitToolResults([livePage], 140);
  assert.equal(folded.content.length, 1);
  const { toolCallId, note, ...locator } = JSON.parse(folded.content[0].text);
  assert.equal(toolCallId, livePage.toolCallId);
  assert.deepEqual(locator, area);
  assert.match(note, /未提供页图/);
  assert.equal(livePage.content[1], image);
});
