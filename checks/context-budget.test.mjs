import assert from "node:assert/strict";
import test from "node:test";
import { clampMaxTokensToContext } from "@earendil-works/pi-ai/api/simple-options";
import { convertToLlm } from "@earendil-works/pi-coding-agent";
import { STUDY_PROFILE, studyProfile, budgetStage, estimateRequest, estimateText, fitToolResults } from "../runtime/contextBudget.ts";

const assistant = totalTokens => ({
  role: "assistant", content: [], timestamp: 10, stopReason: "stop", usage: { totalTokens },
});
const tool = (toolName, toolCallId, body) => ({
  role: "toolResult", toolName, toolCallId, timestamp: 12, isError: false,
  content: [{ type: "text", text: JSON.stringify(body) }],
});

test("500K：区分准备线、严格大于的压缩线和 Pi 实际压低最大输出的边界", () => {
  assert.equal(STUDY_PROFILE.contextWindow - STUDY_PROFILE.reserveTokens, 375_000);
  assert.equal(STUDY_PROFILE.keepRecentTokens, 96_000);
  for (const [tokens, stage, output] of [
    [319_999, "normal", 65_536], [320_000, "prepare", 65_536],
    [375_000, "prepare", 65_536], [375_001, "compact", 65_536],
    [377_794, "compact", 65_536], [377_795, "compact", 65_535], [400_000, "compact", 40_000],
  ]) {
    const messages = [assistant(tokens)];
    assert.equal(estimateRequest(messages), tokens);
    assert.equal(budgetStage(tokens), stage);
    const context = { messages: convertToLlm(messages) };
    assert.equal(clampMaxTokensToContext(STUDY_PROFILE, context, STUDY_PROFILE.maxTokens), output);
  }
});

test("1M：准备与压缩按新窗口计算，压缩线仍保留完整 65,536 生成预算", () => {
  const profile = studyProfile("study-1m");
  assert.equal(profile.contextWindow - profile.reserveTokens, 750_000);
  assert.equal(profile.keepRecentTokens, 192_000);
  assert.equal(budgetStage(375_001, profile), "normal");
  assert.equal(budgetStage(639_999, profile), "normal");
  assert.equal(budgetStage(640_000, profile), "prepare");
  assert.equal(budgetStage(750_000, profile), "prepare");
  assert.equal(budgetStage(750_001, profile), "compact");
  const context = { messages: convertToLlm([assistant(750_000)]) };
  assert.equal(clampMaxTokensToContext(profile, context, profile.maxTokens), 65_536);
});

test("Pi 无用量时的中英文估算包含系统段、工具定义、摘要外框与图片；新摘要使旧用量失效", () => {
  assert.equal(estimateText("这次直接讲"), 2);
  assert.equal(estimateText("Go on."), 2);
  const toolsAdded = [{ name: "read_page", description: "核对原文", parameters: { type: "object" } }];
  const messages = [
    { role: "system", content: "小Z", sections: { scope: "限定两篇" }, toolsAdded, timestamp: 1 },
    { role: "compactionSummary", summary: "交接", tokensBefore: 378_000, timestamp: 11 },
    assistant(370_000),
    { role: "user", timestamp: 12, content: [{ type: "image", mimeType: "image/png", data: "AA==" }] },
  ];
  const summaryText = convertToLlm(messages)[1].content[0].text;
  assert.ok(summaryText.length > "交接".length);
  assert.equal(estimateRequest(messages), estimateText("小Z\n\n限定两篇") + estimateText(JSON.stringify(toolsAdded))
    + estimateText(summaryText) + Math.ceil(4800 / 3.5));
});

test("上一轮未超限，本轮临时材料使总请求越线；修正上一轮材料只影响投影", () => {
  const stored = assistant(290_000);
  const question = { role: "user", content: "x".repeat(350_000), timestamp: 11 };
  assert.equal(estimateRequest([stored, question]), 390_000);
  assert.equal(budgetStage(estimateRequest([stored, question])), "compact");
  const projected = { ...stored, usage: { totalTokens: 190_000 } };
  assert.equal(estimateRequest([projected, question]), 290_000);
  assert.equal(stored.usage.totalTokens, 290_000);
});

test("续答遇到大页：保留调用和短回执，整页换为版本位置，不截取表格或变更原文", () => {
  const short = tool("math_check", "one", { ok: true, result: "5" });
  const ref = { resourceId: "paper", revision: "v2", page: 31 };
  const page = tool("read_page", "two", { ...ref, text: "表头\n".repeat(100_000) + "不包含排队时间。" });
  const call = {
    ...assistant(374_900), stopReason: "toolUse",
    content: [short, page].map(({ toolName, toolCallId }) => ({
      type: "toolCall", name: toolName, id: toolCallId, arguments: {},
    })),
  };
  const results = [short, page];
  const original = structuredClone(results);
  assert.equal(budgetStage(estimateRequest([call, ...results])), "compact");
  const projected = fitToolResults(results, STUDY_PROFILE.compactAbove - estimateRequest([call]));
  assert.ok(estimateRequest([call, ...projected]) <= STUDY_PROFILE.compactAbove);
  assert.deepEqual(projected.map(r => r.toolCallId), call.content.map(c => c.id));
  assert.deepEqual(projected[0], short);
  const { note, toolCallId, ...anchor } = JSON.parse(projected[1].content[0].text);
  assert.equal(toolCallId, "two");
  assert.deepEqual(anchor, ref);
  assert.match(note, /未提供正文/);
  assert.deepEqual(results, original);
  assert.deepEqual(fitToolResults(results, estimateRequest(results)), original);
  assert.throws(() => fitToolResults(results, 1), /回查位置/);
});

test("多文献回查保留独立版本和页码；预算不足不删提问、工具调用或失败状态", () => {
  const evidence = ["A", "B"].map(resourceId => ({ resourceId, revision: "v1", page: 3 }));
  const search = tool("search_sources", "many", { evidence: evidence.map(ref => ({ ...ref, quote: "x".repeat(1200) })) });
  const failed = { ...tool("read_page", "denied", "已撤权"), isError: true };
  const projected = fitToolResults([search, failed], 100);
  assert.deepEqual(JSON.parse(projected[0].content[0].text).evidence, evidence);
  assert.deepEqual(projected[1], failed);
  assert.throws(() => fitToolResults([{ role: "user", content: "还在推导", timestamp: 1 }], 0), /空间不足/);
  assert.throws(() => fitToolResults([assistant(50), search], 20), /空间不足/);
});
