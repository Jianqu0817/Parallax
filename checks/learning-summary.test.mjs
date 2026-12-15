import assert from "node:assert/strict";
import test from "node:test";
import { summarizeLearning } from "../runtime/learningSummary.ts";

const claim = { id: "s42", role: "student", text: "只看排序时，误差变小不一定增加按时数。" };
const hint = { id: "t43", role: "teacher", text: "把两次顺序并排列出。" };
const quote = ({ id, text }) => ({ id, quote: text });
const reply = (range, sections) => JSON.stringify({ range, sections });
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
      return reply(range, {
        从这里接着想: [{ text: "等学生列出顺序。" }],
        学生自己的工作: [quote(claim)], 小Z已经做过什么: [quote(hint)],
      });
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
      return reply(request.range, {
        学生自己的工作: [quote(claim), quote(change)],
        分歧与改判: [{ text: "学生算出同序，阈值场景仍未核实。" }],
      });
    },
  });
  assert.ok(summary.includes(`学生 [s42] "${claim.text}"`));
  assert.ok(summary.includes(`学生 [s44] "${change.text}"`));
  assert.match(summary, /【分歧与改判】/);
  assert.doesNotMatch(summary, /等学生列出顺序/);
  for (const fake of [{ id: "s42", quote: "等学生列出顺序。" }, quote(hint)]) {
    await assert.rejects(summarizeLearning({
      ...next, generate: async (_, prompt) => reply(JSON.parse(prompt).range, { 学生自己的工作: [fake] }),
    }), /引文或作者/);
  }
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
        return reply(request.range, { 小Z已经做过什么: [quote(hint)] });
      },
    });
    assert.ok(!summary.includes(boundary));
  }
});

test("拒收通用摘要、空节、越界或错位引文与超长正文，不作第二次生成", async () => {
  const range = { firstEntryId: "s42", lastEntryId: "t43", firstKeptEntryId: "s44" };
  const valid = { 学生自己的工作: [quote(claim)] };
  for (const raw of [
    "", "## Goal\nComplete code.", reply(range, {}), reply(range, { 依据与条件: [] }),
    reply(range, { 从这里接着想: [{ text: "  " }] }),
    reply({ ...range, firstKeptEntryId: "s45" }, valid),
    reply({ ...range, lastEntryId: "s42" }, valid),
    reply(range, { 学生自己的工作: [{ id: "s42", quote: "误差变小一定增加按时数。" }] }),
    reply(range, { 学生自己的工作: [{ text: "学生说“这次直接讲”。" }] }),
    reply(range, { 依据与条件: [{ id: "s44", quote: input.boundary }] }),
    reply(range, { 依据与条件: [{ text: "长".repeat(12_000) }] }),
    JSON.stringify({ range, sections: valid, saveMemory: true }),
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
      return reply(range, { 学生自己的工作: [quote(claim)] });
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
      return reply(JSON.parse(prompt).range, { 学生自己的工作: [quote(claim)] });
    },
  }), { name: "AbortError" });
  await assert.rejects(summarizeLearning({ ...options, generate: assert.fail }), { name: "AbortError" });
});
