import test from "node:test";
import assert from "node:assert/strict";
import { memoryCandidate, recallMemory, shortCircuit, compareMemoryRuns } from "../memory.ts";

// Synthetic, pre-verified host projections. No learner data or Pi endpoint.
const day = 86_400_000;
const scope = "inference";
const options = { scope, now: 121 * day, query: "预测精度", budget: 5000 };
function row(id, date, kind, text, via, extra = {}) {
  const source = { id: "ref-" + id, scope: extra.scope ?? scope, via, quote: text };
  if (["user", "assistant", "answer"].includes(via)) {
    source.conversationId = "discussion-" + date;
    source.turnId = "turn-" + id;
  }
  return { id, scope, at: date * day, kind, text, sources: [source], ...extra };
}
const original = row("idea", 1, "idea", "预测精度提升，按时交付数一定增加。", "user");
const counter = row("same-order", 15, "observation", "只依赖排序，名次不变，两次均交付 4 个。", "receipt",
  { counters: original.id, conditions: "固定到达、服务时间和截止时间" });
const correction = row("revision", 20, "idea", "得先改变决策才有机会多交付。", "user",
  { supersedes: original.id, conditions: "只在排序变化且影响超时请求时重验" });
const evidence = row("experiment", 120, "observation", "更换准入策略，交付数变为 5，不能归因于预测器。", "receipt",
  { supports: correction.id });
const timeline = [original, counter, correction, evidence];
const ids = result => result.records.map(item => item.id);

test("猜想、反例、修订、新结果按当时证据回放，旧表述可检索新判断", () => {
  const asOf = date => recallMemory(timeline, { ...options, now: date * day });
  assert.deepEqual(ids(asOf(10)), [original.id]);
  assert.equal(asOf(16).records.find(r => r.id === original.id).status, "contested");
  assert.ok(!ids(asOf(30)).includes(evidence.id));
  assert.deepEqual(ids(asOf(121)).sort(), [correction.id, counter.id, evidence.id].sort());
  const history = recallMemory(timeline, { ...options, history: true });
  assert.deepEqual(recallMemory(timeline.toReversed(), { ...options, history: true }), history);
  const ordered = history.records.toSorted((a,b) => a.at - b.at);
  assert.deepEqual(ordered.map(item => item.id), timeline.map(item => item.id));
  assert.equal(ordered[0].status, "superseded");
  assert.equal(ordered[0].sources[0].quote, original.text);
  assert.equal(ordered[1].counters, original.id);
  assert.equal(ordered[2].conditions, correction.conditions);
  assert.equal(ordered[3].supports, correction.id);
  const anchored = timeline.map(r => ({ ...r, questionId: "q1" }));
  const why = recallMemory(anchored, { ...options, query: "我当时为什么放弃？", questionId: "q1", history: true });
  assert.deepEqual(ids(why).sort(), ids(history).sort());
});

test("撤回后从旧索引重建也不复活；撤去单份来源不影响另一份独立证据", () => {
  const amended = {...correction, revisionReason:"名次没有变化"};
  const audit = { ...options, query:"名次没有变化", history:true };
  assert.ok(recallMemory([original,amended],audit).context.includes(amended.revisionReason));
  assert.ok(!recallMemory([amended],audit).context.includes(amended.revisionReason));
  const rebuilt = JSON.parse(JSON.stringify(timeline));
  const withdrawn = recallMemory(rebuilt, { ...options, withdrawn: [correction.id] });
  // Both experiments have their own receipts; only the link to the withdrawn
  // idea goes away. Neither the idea nor the earlier version may be current.
  assert.deepEqual(ids(withdrawn).sort(), [counter.id, evidence.id].sort());
  assert.equal(withdrawn.records.find(r => r.id === evidence.id).supports, undefined);
  assert.ok(!withdrawn.context.includes(correction.text));
  const compacted = recallMemory([original], { ...options, superseded: [original.id] });
  assert.equal(compacted.context, "");
  const sources = ["one", "two"].map(id => ({ id, scope, via: "paper",
    anchor: { resourceId: id, revision: "r3", page: 4, quote: "Prediction accuracy." } }));
  const claim = { ...original, kind: "claim", sources };
  const reduced = recallMemory([claim], { ...options, withdrawnSources: ["one"] });
  assert.deepEqual(reduced.records[0].sources, [sources[1]]);
  const page = JSON.parse(reduced.context);
  assert.equal(page.摘要, claim.text);
  assert.deepEqual(page.定位, [{ id: "two", resourceId: "two", revision: "r3", page: 4, 原文: "Prediction accuracy." }]);
  assert.equal(recallMemory([claim], { ...options, withdrawnSources: ["one", "two"] }).context, "");
});

test("短期偏好、闲聊、自述、教师代答不记为长期能力；误解追溯到具体作答和提示", () => {
  const preference = row("style", 1, "preference", "以后先讲直觉", "user");
  assert.equal(memoryCandidate(preference), null);
  const stable = { ...preference, stable: true };
  assert.deepEqual(ids(recallMemory([stable], { ...options, includePreferences: true })), [stable.id]);
  assert.equal(memoryCandidate({ ...stable, text: "模型猜测的偏好" }), null);
  assert.equal(memoryCandidate({ ...original, kind: "chat" }), null);
  assert.deepEqual(ids(recallMemory([original, { ...correction, kind: "chat" }], options)), [original.id]);
  assert.equal(memoryCandidate({ ...original, kind: "ability" }), null);
  const teacher = row("review", 5, "opinion", "需要复核", "assistant");
  assert.equal(memoryCandidate({ ...teacher, kind: "ability" }), null);
  assert.equal(memoryCandidate(teacher).kind, "opinion");
  const answer = row("mistake", 20, "ability", "服务时间就是端到端时延。", "answer");
  const record = { ...answer.sources[0], ability: "explain", status: "counter", goal: "解释排队时间",
    hints: "提示过计时起点", reason: "漏掉排队" };
  const candidate = { ...answer, text: record.reason, sources: [record] };
  const hit = recallMemory([candidate], { ...options, query: "端到端时延" });
  assert.deepEqual(hit.records[0].sources, [record]);
  const answerView = JSON.parse(hit.context);
  assert.equal(answerView.摘要, record.reason);
  assert.equal(answerView.定位[0].作答, record.quote);
  assert.equal(answerView.定位[0].hints, record.hints);
  assert.equal(memoryCandidate({ ...candidate, sources: [{ ...record, status: "withdrawn" }] }), null);
  assert.equal(memoryCandidate({ ...candidate, sources: [{ ...record, turnId: "" }] }), null);
});

test("先隔离再排名，连关系上的外域标识也不泄露；类比需要共同机制和失效处", () => {
  const other = row("secret-title", 110, "idea", "预测精度与分诊决策", "user", { scope: "triage" });
  const rows = [other, { ...original, supports: other.id }];
  const local = recallMemory(rows, options);
  assert.deepEqual(local, recallMemory([original], options));
  const analogy = { from: original.id, to: other.id, similarity: "预测须改变资源分配才可能改变结果",
    boundary: "分诊风险与交付数量不共用效用函数" };
  assert.equal(shortCircuit(local, analogy), null);
  const both = recallMemory(rows, { ...options, additionalScopes: ["triage"] });
  assert.equal(shortCircuit(both, { ...analogy, boundary: "" }), null);
  assert.deepEqual(shortCircuit(both, analogy), { ...analogy, kind: "analogy" });
});

test("近期任务优先，过期仅回查，无关历史不靠日期入选", () => {
  const old = row("task-1", 20, "task", "返回调度实验", "checkpoint");
  const recent = row("task-2", 100, "task", old.text, "checkpoint");
  const expired = row("task-3", 118, "task", old.text, "checkpoint", { expiresAt: 120 * day });
  const rows = [expired, old, recent, row("unrelated", 121, "episode", "浏览光谱仪手册", "checkpoint")];
  const focus = { ...options, query: "调度实验" };
  assert.deepEqual(ids(recallMemory(rows, focus)), [recent.id, old.id]);
  const audit = recallMemory(rows, { ...focus, history: true });
  assert.equal(audit.records.find(item => item.id === expired.id).status, "expired");
});

test("同一时间线长短输入对照；实测缺失不填模拟首答耗时或 token", t => {
  const noise = Array.from({ length: 30 }, (_, i) => row("other-" + i, i, "episode", "细胞膜结构", "checkpoint"));
  function sample(budget) {
    const result = recallMemory([...timeline, ...noise], { ...options, history: true, budget });
    assert.equal(result.context.length, result.units);
    assert.ok(result.units <= budget);
    const lines = result.context.split("\n").map(line => JSON.parse(line));
    for (const [i, line] of lines.entries()) {
      const record = result.records[i];
      const [source] = record.sources;
      assert.equal(line.原文, source.quote);
      assert.equal(line.来源, source.via);
      assert.equal(line.定位[0].会话, source.conversationId);
      assert.equal(line.定位[0].回合, source.turnId);
      assert.equal(line.状态, record.status);
      assert.equal(line.条件, record.conditions);
      assert.equal(line.修订了, record.supersedes);
      assert.equal(line.反驳, record.counters);
      assert.equal(line.支持, record.supports);
    }
    return { units: result.units, injected: lines.map(r => r.id), sources: lines.flatMap(r => r.定位.map(s => s.id)),
      current: lines.filter(r => r.状态 === "current").map(r => r.id) };
  }
  const pair = { expectedSources: timeline.map(r => r.sources[0].id), relevant: timeline.map(r => r.id),
    obsolete: [original.id], short: sample(800), long: sample(5000) };
  const summary = compareMemoryRuns([pair]);
  t.diagnostic(JSON.stringify(summary));
  for (const stats of [summary.short, summary.long]) {
    assert.equal(stats.recall, 1);
    assert.equal(stats.stale + stats.unrelated, 0);
    assert.equal(stats.meanInputTokens, null);
    assert.equal(stats.meanFirstReplyMs, null);
  }
  // Insufficient budget never produces half a quotation or an orphan locator.
  const tiny = recallMemory(timeline, { ...options, history: true, budget: 80 });
  assert.equal(tiny.context, "");
  assert.equal(tiny.omitted, timeline.length);
  const mock = { ...pair, short: { ...pair.short, inputTokens: 10, firstReplyMs: 1 },
    long: { ...pair.long, inputTokens: 25, firstReplyMs: 4, injected: ["other"], current: [original.id] } };
  const analysis = compareMemoryRuns([mock, pair]).long;
  assert.equal(analysis.measured, 1);
  assert.equal(analysis.meanInputTokens, 25);
  assert.equal(analysis.meanFirstReplyMs, 4);
  assert.equal(analysis.unrelated, 1);
  assert.equal(analysis.stale, 1);
});
