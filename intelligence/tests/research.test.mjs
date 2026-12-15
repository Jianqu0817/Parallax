import assert from "node:assert/strict";
import test from "node:test";
import { planResearch, runRankReplay, mergeResearch } from "../research.ts";

const original = "我认为，只要预测得更准，按时交付数就一定更多。";
const scope = "包含仅按预测长度排序的调度器，不讨论端侧。";
const rank = { kind: "rank", quantifier: "always" };
const proposal = planResearch({ original, scope, test: rank });
const receipt = { receiptId: "mock-run", artifact: "mock-trace" };

test("受托辨析：盲审只看到原话、边界和逐字核过的版本；不按问题中的关键词选择实验", () => {
  const page = { resourceId: "paper", revision: "r1", page: 3, title: "Test", text: "The policy uses ranks only." };
  const anchor = { resourceId: "paper", revision: "r1", page: 3, quote: page.text };
  const hit = { anchor, reason: "规划者的意见", score: 1, kind: "body" };
  const stale = { ...hit, anchor: { ...anchor, revision: "r0" } };
  const search = { evidence: [hit, stale, hit], gaps: [], limitations: [] };
  const plan = planResearch({ original, scope }, search, [page]);
  assert.equal(plan.test, undefined);
  assert.deepEqual(JSON.parse(plan.review.prompt), { original, scope, sources: [anchor] });
  assert.equal(plan.gaps.length, 1);
  assert.equal(plan.facts[0].attribution, "source");

  const support = { anchor, dispute: "fact", stance: "support", conditions: "同策略", reason: "原文说只用名次。" };
  const oppose = { ...support, stance: "oppose", reason: "原文未交代准入规则。" };
  const other = { ...oppose, conditions: "有抢占" };
  const result = mergeResearch(plan, {
    reviews: [support, support, oppose, other, { ...support, anchor: stale.anchor }, { anchor }],
    exhausted: true,
  });
  assert.deepEqual(result.reviews, [support, oppose, other]);
  assert.deepEqual(result.conflicts, [support, oppose]);
  assert.equal(result.inference, null);
  assert.equal(result.stop, "inconclusive");
});

test("方案、脚本、缺产物的回执和与轨迹矛盾的计数均不产生实验结论", () => {
  const draft = mergeResearch(proposal);
  assert.equal(draft.stop, "continue");
  assert.equal(draft.receipt, undefined);
  const observation = runRankReplay(proposal.test.jobs);
  const invalid = structuredClone(observation);
  invalid.after.onTime++;
  for (const executed of [{ script: "run()" }, receipt, { observation }, { ...receipt, observation: invalid }]) {
    const result = mergeResearch(proposal, { executed });
    assert.equal(result.observation, undefined);
    assert.equal(result.inference, null);
    assert.equal(result.stop, "inconclusive");
  }
});

test("固定排序的合成回放：误差降低，决策和按时数不变；仅否定严格必增", () => {
  const observation = runRankReplay(proposal.test.jobs);
  const executed = { ...receipt, observation };
  const result = mergeResearch(proposal, { executed });
  assert.equal(observation.synthetic, true);
  for (const arm of [observation.before, observation.after]) {
    assert.deepEqual(arm.trace.map(row => [row.id, row.completedMs]), [["B", 2], ["A", 6]]);
    assert.equal(arm.onTime, 1);
  }
  assert.deepEqual([observation.before.mae, observation.after.mae], [2, 0]);
  assert.equal(result.sameOrder, true);
  assert.equal(result.stop, "sufficient");
  assert.equal(proposal.original, original);
  const weaker = planResearch({ original: "可能会有收益。", scope, test: { ...rank, quantifier: "sometimes" } });
  assert.equal(mergeResearch(weaker, { executed }).inference, null);
});

test("改变预测名次的正对照：观察到收益不能证明必然性", () => {
  const jobs = [
    { id: "A", tokens: 4, deadlineMs: 6, before: 2, after: 4 },
    { id: "B", tokens: 2, deadlineMs: 3, before: 5, after: 2 },
  ];
  const executed = { ...receipt, observation: runRankReplay(jobs) };
  const plan = planResearch({ original, scope, test: { ...rank, jobs } });
  const result = mergeResearch(plan, { executed });
  assert.equal(result.sameOrder, false);
  assert.equal(result.deltaOnTime, 1);
  assert.equal(result.inference, null);
  const weaker = planResearch({ original: "可能会有收益。", scope, test: { ...rank, quantifier: "sometimes", jobs } });
  assert.equal(mergeResearch(weaker, { executed }).stop, "sufficient");
  assert.equal(mergeResearch(proposal, { executed }).observation, undefined);
});
