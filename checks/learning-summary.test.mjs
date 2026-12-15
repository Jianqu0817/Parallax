import assert from "node:assert/strict";
import test from "node:test";
import { summarizeLearning } from "../runtime/learningSummary.ts";

const claim = { id: "s42", role: "student", text: "只看排序时，误差变小不一定增加按时数。" };
const hint = { id: "t43", role: "teacher", text: "把两次顺序并排列出。" };
const input = {
  entries: [claim, hint], firstKeptEntryId: "s44", boundary: "留在第 3 页，等学生列出顺序。",
  signal: new AbortController().signal, estimate: text => text.length,
};

test("模拟学生连续交接：保留原作者与否定，合并改判；归纳不变成可引的原话", async () => {
  const previousSummary = await summarizeLearning({
    ...input,
    entries: [{ ...claim, privateDraft: "未发草稿" }, { ...hint, thinking: "隐藏推理" }],
    async generate(system, prompt, signal) {
      assert.equal(signal, input.signal);
      assert.match(system, /不替学生补完证明/);
      assert.match(system, /不判正式掌握/);
      assert.doesNotMatch(prompt, /未发草稿|隐藏推理/);
      const { entries, range, boundary } = JSON.parse(prompt);
      assert.deepEqual(entries, input.entries);
      assert.equal(boundary, input.boundary);
      assert.deepEqual(range, { firstEntryId: "s42", lastEntryId: "t43", firstKeptEntryId: "s44" });
      return "【学习交接】等学生列出顺序。[[s42]][[t43]]";
    },
  });
  assert.ok(previousSummary.includes(`小Z [t43] "${hint.text}"`));

  const change = { id: "s44", role: "student", text: "两次顺序没变。要是加入准入阈值，我得再想想。" };
  const next = { ...input, previousSummary, entries: [change], firstKeptEntryId: "s45" };
  const summary = await summarizeLearning({
    ...next,
    async generate(_system, prompt) {
      const request = JSON.parse(prompt);
      assert.deepEqual(request.entries, [change]);
      assert.equal(request.previousSummary, previousSummary);
      return "【学习交接】学生算出同序，阈值场景仍未核实。[[s42]][[s44]]";
    },
  });
  assert.ok(summary.includes(`学生 [s42] "${claim.text}"`));
  assert.ok(summary.includes(`学生 [s44] "${change.text}"`));
  assert.match(summary, /学生算出同序，阈值场景仍未核实/);
  assert.doesNotMatch(summary, /等学生列出顺序/);
});

test("转述即使伪装成原话，也不能截掉否定词、改作者或引用未来消息",async () => {
  const entry={...claim,text:"我并不赞成直接按时延排序。最后一步还没证完。"};
  const summary=await summarizeLearning({...input,entries:[entry,hint],
    generate:async()=> '【学习交接】\n学生 [t43] "赞成直接按时延排序。"\n[[s42]][[t43]][[s44]]'});
  assert.ok(summary.includes('学生 [s42] '+JSON.stringify(entry.text)));
  assert.ok(summary.includes('小Z [t43] '+JSON.stringify(hint.text)));
  assert.doesNotMatch(summary,/^学生 \[t43\]|s44/m);
  assert.match(summary,/^转述：学生 /m);
});

test("自然改写与反向选择：不把历史等待要求当本轮上限，只传边界，不拿保留区作引文", async () => {
  for (const boundary of ["让我接着独立算", "先别揭底，我还在推", "这次直接讲"]) {
    const summary = await summarizeLearning({
      ...input, boundary,
      async generate(system, prompt) {
        assert.match(system, /当前选择优先/);
        const request = JSON.parse(prompt);
        assert.equal(request.boundary, boundary);
        assert.deepEqual(request.entries, [claim, hint]);
        return "【学习交接】[[t43]]";
      },
    });
    assert.ok(!summary.includes(boundary));
  }
});

test("拒收通用摘要、空节、越界或错位引文与超长正文，不作第二次生成", async () => {
  for (const raw of [
    "", "## Goal\nComplete code.", "【学习交接】  ", "【学习交接】[[s44]]",
    "【学习交接】[[unknown]]", "【学习交接】"+"长".repeat(12_000),
    JSON.stringify({ saveMemory: true }),
  ]) {
    let calls = 0;
    await assert.rejects(summarizeLearning({ ...input, generate: async () => { calls++; return raw; } }), /学习交接/);
    assert.equal(calls, 1);
  }
  for (const entries of [[], [claim, claim], [{ ...claim, id: "s44" }]]) {
    await assert.rejects(summarizeLearning({ ...input, entries, generate: assert.fail }), /学习交接/);
  }
});

test("超大历史只在轮次间分批，工具回执随原轮传入；无法完整容纳一轮就停止", async () => {
  const tool = { id: "r43", role: "tool", text: "模拟结果：" + "行".repeat(200_000) };
  const proof = { id: "s44", role: "student", text: "证".repeat(200_000) + "尚未证完" };
  const batches = [];
  const options = {
    ...input, entries: [claim, hint, tool, proof], firstKeptEntryId: "s45",
    async generate(system, prompt) {
      assert.ok(system.length + prompt.length <= 375_000);
      const { range, entries, previousSummary } = JSON.parse(prompt);
      batches.push([entries, range.firstKeptEntryId]);
      if (entries[0].id === proof.id) assert.ok(previousSummary.includes(claim.text));
      return "【学习交接】[[s42]]";
    },
  };
  assert.ok((await summarizeLearning(options)).includes(claim.text));
  assert.deepEqual(batches, [[[claim, hint, tool], "s44"], [[proof], "s45"]]);
  await assert.rejects(summarizeLearning({
    ...input, entries: [{ ...proof, id: "s42", text: proof.text.repeat(2) }], generate: assert.fail,
  }), /单轮原文/);
});

test("取消或生成失败不返回过期摘要", async () => {
  const controller = new AbortController();
  const options = { ...input, signal: controller.signal, previousSummary: "【学生自己的工作】\n转述：还在推导。" };
  await assert.rejects(summarizeLearning({
    ...options, generate: async () => { throw new Error("请求失败"); },
  }), /请求失败/);
  await assert.rejects(summarizeLearning({
    ...options,
    async generate(_, prompt) {
      controller.abort();
      return "【学习交接】[[s42]]";
    },
  }), { name: "AbortError" });
  await assert.rejects(summarizeLearning({ ...options, generate: assert.fail }), { name: "AbortError" });
});
