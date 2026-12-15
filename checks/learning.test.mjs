import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { branch } from "../contracts/v03.examples.ts";
import { HistoryStore } from "../runtime/history.ts";
import { openLearning } from "../services/learning/index.ts";

const scope = { kind: "project", id: "paper" };
const cards = [{ id: "DG_018", summary: "边界" }];
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "parallax-learning-"));
  let store = new HistoryStore(dir);
  t.after(async () => {
    store.db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { conversationId: id } = store.open(scope);
  const learning = openLearning(store, cards);
  return {
    store, id, learning,
    reopen() {
      store.db.close();
      store = new HistoryStore(dir);
      return openLearning(store, cards);
    },
  };
}

test("跳过不产生证据，先备建议需确认，重启恢复嵌套短课并返回原页", async t => {
  const { id, learning, reopen } = await fixture(t);
  const change = action => learning.changeRoute(id, action);
  const [known] = (await change({ type: "add", title: "调度" })).nodes;
  await change({ type: "skip", nodeId: known.id });
  const missing = (await change({ type: "add", title: "排队" })).nodes.at(-1);
  const main = (await change({ type: "add", title: "核查时延", requires: [known.id, missing.id] })).nodes.at(-1);
  const route = await change({ type: "visit", nodeId: main.id });
  assert.deepEqual(route.evidence, []);
  const turn = { turnId: "q", conversationId: id, scope, activity: "lesson", action: "ask", text: "我想补一下先备" };
  const { suggestion } = await learning.coaching(turn);
  assert.deepEqual(suggestion.steps, ["排队", "返回：核查时延"]);
  await change({ type: "propose", proposal: suggestion });
  assert.deepEqual((await change({ type: "reject" })).nodes, route.nodes);
  await change({ type: "undo" });
  assert.equal((await change({ type: "accept" })).current, missing.id);
  await change({ type: "resume", nodeId: main.id });
  const point = { ...branch.point, selection: { ...branch.point.page, quote: "表 3" }, customInstruction: "只追问" };
  const short = await change({ ...branch, point });
  assert.equal(short.nodes.at(-1).branchFrom, main.id);
  assert.deepEqual(short.nodes.at(-1).requires, []);
  await change({ ...branch, title: "到达时刻" });
  const reopened = reopen();
  assert.deepEqual((await reopened.route(id)).returnPoint, branch.point);
  const inner = await reopened.changeRoute(id, { type: "return" });
  assert.equal(inner.current, short.current);
  assert.deepEqual(inner.returnPoint, point);
  const merged = await reopened.changeRoute(id, { type: "merge" });
  assert.deepEqual(merged.restored, point);
  assert.equal(merged.current, main.id);
  assert.equal(merged.nodes.find(item => item.id === short.current).status, "done");
  assert.equal((await reopened.route(id)).restored, undefined);
  assert.deepEqual(merged.evidence, []);
});

test("依据公开作答与提示，按能力去重、按范围查询；到期后纠正，路线撤回不复活证据", async t => {
  const { store, id, learning } = await fixture(t);
  const answer = {
    turnId: "t1", conversationId: id, scope, activity: "teach_back", action: "ask",
    text: "排队四秒、服务六秒，所以请求总共用时十秒。",
  };
  const request = { turnId: "t1", conversationId: id, goal: "核查时延", hints: "未给提示" };
  const report = {
    turnId: "t1", ability: "explain", quote: answer.text, kind: "performance",
    help: "none", reason: "区分了排队与服务。", verdict: "supported",
  };
  store.begin(answer);
  const record = (override = {}) => learning.record(answer, request, JSON.stringify({ ...report, ...override }));
  await assert.rejects(learning.record({ ...answer, text: "改过的作答" }, request, "{}"), /原文/);
  await record({ quote: "编造引文" });
  assert.equal((await learning.abilities(id))[0].status, "pending");
  assert.equal((await learning.abilities(id))[0].verification,"failed");
  await record();
  await record({quote:"后一次核对失效"});
  assert.equal((await learning.abilities(id))[0].status,"supported");
  await record();
  const rows = await learning.abilities(id, { ability: "explain" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "supported");
  assert.equal(rows[0].verification,undefined);
  assert.equal(rows[0].quote, answer.text);
  assert.deepEqual(await learning.abilities(id, { dueOnly: true }), []);
  const hinted = { ...answer, turnId: "t2" };
  store.begin(hinted);
  await learning.record(hinted, { ...request, turnId: "t2", hints: "还有等待时间。" },
    JSON.stringify({ ...report, turnId: "t2", help: "hint" }));
  const { conversationId: other } = store.open(scope);
  assert.deepEqual(await learning.abilities(other), []);
  assert.equal((await learning.abilities(other, { scope })).length, 2);
  const free = store.open({ kind: "free" }).conversationId;
  await learning.changeRoute(free, { type: "link", target: scope });
  await assert.rejects(learning.abilities(free, { scope }), /范围/);
  await assert.rejects(learning.changeRoute(free, { type: "correct", evidenceId: rows[0].id, reason: "误判" }), /证据/);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 2 * 86400000 });
  const due = await learning.abilities(id, { dueOnly: true });
  assert.deepEqual(due.map(item => item.status), ["assisted"]);
  await learning.changeRoute(id, { type: "link", target: { kind: "question", id: "q" } });
  await learning.changeRoute(id, { type: "correct", evidenceId: due[0].id, reason: "老师代答" });
  await learning.changeRoute(id, { type: "undo" });
  const corrected = await learning.route(id);
  assert.deepEqual(corrected.links, []);
  assert.equal(corrected.evidence[0].status, "withdrawn");
  assert.deepEqual(await learning.abilities(id, { dueOnly: true }), []);
});

test("紧邻教师答复与板书保留出处，不跨新选段、撤权或已撤回的记忆", async t => {
  const { store, id } = await fixture(t);
  const base = { conversationId: id, scope, activity: "teach_back", action: "ask" };
  const source = { resourceId: "public", revision: "r1" };
  store.begin({ ...base, turnId: "prior", text: "解释一下" });
  store.record({ type: "delta", turnId: "prior", seq: 1, text: "两项是同时开始的。" });
  store.record({ type: "board", turnId: "prior", seq: 2, blockId: "formula", markdown: "max(4, 3)" });
  store.db.prepare("INSERT INTO context_turns(turn, entry, refs, memory_ids, temporary) VALUES(?,?,?,?,0)")
    .run("prior", "prior", JSON.stringify([source]), '["memo"]');
  const answer = { ...base, turnId: "attempt", text: "并行用时取较大值，故四秒。" };
  store.begin(answer);
  const view = { allows: ref => ref.revision === "r1", memories: new Set(["memo"]) };
  const hints = (access, turn = answer) => store.teacherHints(turn, undefined, access);
  assert.deepEqual(hints(view), [
    { turnId: "prior", kind: "answer", text: "两项是同时开始的。" },
    { turnId: "prior", kind: "board", text: "max(4, 3)" },
  ]);
  assert.deepEqual(hints({ ...view, allows: () => false }), []);
  assert.deepEqual(hints({ ...view, memories: new Set() }), []);
  assert.deepEqual(hints(view, { ...answer, selection: { ...source, page: 2, quote: "另一题" } }), []);
});

test("教师引文须对回同一条公开记录；定位失败保留学生原答，修正后可重新送评", async t => {
  const { store, id, learning, reopen } = await fixture(t);
  const base = { conversationId: id, scope, activity: "teach_back", action: "ask" };
  const task = "判断通勤时长是否缩短";
  const text = "还要考虑等车。";
  store.begin({ ...base, turnId: "first-explanation", text: task });
  store.record({ type: "board", turnId: "first-explanation", seq: 1, blockId: "sum", markdown: text });
  const answer = { ...base, turnId: "new-example", text: "车程少三分钟，等车多五分钟，合计反而多两分钟。" };
  store.begin(answer);
  const request = { conversationId: id, turnId: answer.turnId, task, goal: task };
  const report = {
    turnId: answer.turnId, ability: "explain", quote: answer.text, kind: "performance",
    contribution: "explanation", verdict: "supported", help: "hint", reason: "根据提示补入等待时间，独立算出净变化。",
  };
  const ref = { turnId: "first-explanation", kind: "board", quote: "考虑等车" };
  const record = fields => learning.record(answer, request, JSON.stringify({ ...report, ...fields }));
  for (const fields of [
    { reason: "教师在 turnId=second-explanation 已给完整解法。", verdict: "insufficient" },
    { teacherRefs: [{ ...ref, turnId: "second-explanation" }] },
    { teacherRefs: [{ ...ref, kind: "answer" }] },
    { teacherRefs: [{ ...ref, quote: "不考虑等车" }] },
    { teacherRefs: [{ ...ref, turnId: "missing" }], verdict: "insufficient", quote: "" },
  ]) {
    const result = await record(fields);
    assert.equal(result.status, "pending");
    assert.equal(result.verification, "failed");
    assert.equal(result.due, undefined);
  }
  const [pending] = await learning.abilities(id);
  assert.doesNotMatch(pending.reason, /second-explanation/);
  assert.equal(pending.status, "pending");
  assert.equal(pending.quote, answer.text);
  await record({ teacherRefs: [ref] });
  const records = await reopen().abilities(id);
  assert.equal(records.length, 1);
  assert.equal(records[0].status, "assisted");
  assert.match(records[0].reason, /教师板书（first-explanation）/);
});

test("同一教师讲解和板书下，区分复述、代入、自构例和迁移；同一作答的解释不替代推导", async t => {
  const { store, id, learning, reopen } = await fixture(t);
  const base = { conversationId: id, scope, activity: "teach_back", action: "ask" };
  const task = "怎样判断改走高速能否节省时间？";
  const principle = "高速不一定更快。";
  const step = "普通路耗时40分钟，高速行驶25分钟再加收费站等待12分钟。比较40和25+12。";
  store.begin({ ...base, turnId: "teacher", text: task });
  store.record({ type: "delta", turnId: "teacher", seq: 1, text: principle });
  store.record({ type: "board", turnId: "teacher", seq: 2, blockId: "formula", markdown: step });

  const apply = "25+12=37，比40少3分钟，所以选高速。";
  const example = "我举个反例：走普通路20分钟，高速开15分钟但要排队8分钟，反而慢3分钟。";
  const transfer = "若普通路也堵了x分钟，高速等待y分钟，则25+y<40+x时才省时，即y<15+x。";
  for (const [turnId, text] of Object.entries({ apply, copy: principle, example, transfer })) {
    store.begin({ ...base, turnId, text });
  }
  const cases = [
    { turnId: "copy", ability: "explain", expected: "insufficient", reason: "评估器误把照抄当作独立说明" },
    { turnId: "apply", ability: "derive", help: "hint", expected: "assisted", reason: "教师已列式，学生完成求和与比较" },
    { turnId: "example", ability: "explain", expected: "supported", reason: "自选时间构造了反例" },
    { turnId: "example", ability: "derive", verdict: "partial", expected: "partial", reason: "仅算出一组差值，未推导一般条件" },
    { turnId: "transfer", ability: "derive", contribution: "transfer", expected: "supported", reason: "引入普通路拥堵，推出新的等待上界" },
  ];
  for (const { turnId, ability, expected, ...judgment } of cases) {
    const answer = store.answer(id, turnId);
    if (turnId === "apply") {
      assert.ok(store.teacherHints(answer).some(h => h.kind === "board" && h.text === step));
    }
    assert.deepEqual(store.teacherHints(answer, task), [
      { kind: "answer", turnId: "teacher", text: principle },
      { kind: "board", turnId: "teacher", text: step },
    ]);
    const request = { conversationId: id, turnId, task, goal: task, ability };
    const report = {
      turnId, ability, kind: "performance", quote: answer.text,
      help: "none", contribution: "explanation", verdict: "supported", ...judgment,
    };
    const result = await learning.record(answer, request, JSON.stringify(report));
    assert.equal(result.status, expected, judgment.reason);
    if (turnId !== "copy") assert.equal(result.quote, answer.text);
    if (turnId === "transfer") assert.match(result.reason, /迁移/);
  }
  const records = await reopen().abilities(id);
  assert.equal(records.length, cases.length);
  for (const { turnId, ability, expected } of cases) {
    assert.equal(records.find(row => row.turnId === turnId && row.ability === ability)?.status, expected);
  }
});
