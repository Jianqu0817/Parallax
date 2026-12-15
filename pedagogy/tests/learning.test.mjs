import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { learningCases, turn } from "../../contracts/examples.ts";
import { coach, judgeEvidence } from "../../intelligence/learning.ts";
import { composeLesson, suggestRoute } from "../index.ts";

const response = "服务只占 6 秒，从到达到离开要算上等待的 4 秒，所以是 10 秒。";
const answer = { ...turn, activity: "teach_back", text: response, selection: undefined };
const assessment = {
  turnId: answer.turnId, ability: "explain", kind: "performance", quote: response,
  reason: "区分服务和等待，并在串行情境正确合成。", help: "none", verdict: "supported",
};
function grade(change, extra = {}) {
  return judgeEvidence({
    goal: "解释时延", ability: "explain", now: "2026-12-14T10:00:00Z", hints: "没有给提示", answer,
    report: JSON.stringify({ ...assessment, ...change }), ...extra,
  });
}
test("模拟学生：跳过、自然反讲、代答、提示完成有不同证据效力", () => {
  const text = "这一块我已经会了，跳过。";
  const skipped = grade({ kind:"self_report", quote:text }, { answer:{...answer, text} });
  assert.equal(skipped.status, "insufficient");
  assert.equal(skipped.due, undefined);
  assert.equal(grade({}, {hints:undefined}).status, "supported");
  const explanation = grade({});
  assert.equal(explanation.status, "supported");
  assert.equal(explanation.quote, response);
  assert.equal(grade({ kind:"teacher" }).status, "insufficient");
  assert.equal(grade({}, { hints:response }).status, "insufficient");
  const assisted = grade({ help:"hint" }, { hints:"看一下到达和开始服务的两个时刻。" });
  assert.equal(assisted.status, "assisted");
  assert.ok(assisted.due < explanation.due);
  assert.equal(grade({ verdict:"counter" }).status, "counter");
  for (const result of [grade({turnId:"other"}), grade({quote:"编造的作答"}), grade({}, {ability:"derive"}),
    grade({}, {report:"我认为已经掌握"})]) {
    assert.equal(result.status, "pending");
  }
  assert.equal(grade({help:"solution"}).status, "insufficient");
});

const known = { id:"s", title:"调度", requires:[], readiness:"known_by_report", status:"skipped", reason:"自述已会" };
const missing = { id:"q", title:"排队", requires:[], readiness:"unfamiliar", status:"ready", reason:"自述未学" };
const main = { id:"p", title:"比较时延", requires:["s","q"], readiness:"unknown", status:"visiting", reason:"原问题" };
const nodes = [main, known, missing];
const route = { nodes, current:"p", links:[], history:[], evidence:[] };
const availableCards = ["DG_018", "MS_071", "FS_015", "FS_001"].map(id => ({id,summary:"原卡不应整段注入"}));

test("只补必要先备，保留返回点；一次完成不自动批量更新能力", () => {
  const path = suggestRoute("p", nodes);
  assert.deepEqual(path.skip, ["s"]);
  assert.deepEqual(path.steps.map(step => step.id), ["q"]);
  assert.equal(path.next, "branch");
  assert.equal(suggestRoute("q", nodes, path.returnTo).next, "return");
  const lesson = { ...answer, activity:"lesson", intent:"unspecified" };
  const before = structuredClone(route);
  const result = coach({ turn:lesson, route, availableCards });
  assert.deepEqual(result.suggestion.steps, ["排队","返回：比较时延"]);
  assert.deepEqual(route,before);
  assert.equal(coach({ turn:lesson, route:{...route,proposal:result.suggestion}, availableCards }).suggestion, undefined);
  const rejected = { ...route, history:[{action:"reject", title:result.suggestion.title}] };
  assert.equal(coach({ turn:lesson, route:rejected, availableCards }).suggestion, undefined);
  assert.equal(suggestRoute("p", [main,known,{...missing, requires:["p"]}]).next, "clarify");
});

test("按已定位困难取真实教学卡，安静、直答、探索开场与低上限不注入", () => {
  const record = { ...assessment, goal:main.title, conversationId:answer.conversationId, status:"counter" };
  const snapshot = {...route, evidence:[record]};
  const diagnose = { ...answer, activity:"diagnose", ownReasoning:"shared", customInstruction:"只说两句话" };
  const guidance = coach({turn:diagnose, route:snapshot, availableCards});
  assert.deepEqual(guidance.cards, ["DG_018", "MS_071"]);
  const newer = {...record, turnId:"later", status:"supported"};
  const after = evidence => coach({turn:diagnose, route:{...route,evidence}, availableCards}).cards;
  assert.deepEqual(after([newer,record]), ["MS_071"]);
  assert.deepEqual(after([{...newer,ability:"derive"},record]), guidance.cards);
  const manifest = readFileSync(new URL("../../knowledge-base/MANIFEST.yaml", import.meta.url),"utf8");
  for (const id of guidance.cards) assert.ok(manifest.includes("card_id: " + id));
  for (const raw of [response,diagnose.customInstruction,record.goal,availableCards[0].summary]) {
    assert.ok(!guidance.instruction.includes(raw));
  }
  for (const override of [{activity:"read"}, {intent:"direct"}, {activity:"research",ownReasoning:"not_shared"}, {helpCeiling:1}]) {
    const outcome = coach({turn:{...diagnose,...override}, route:snapshot, availableCards});
    assert.deepEqual(outcome.cards, []);
    assert.equal(outcome.instruction,"");
  }
  const context = {goal:"审查证据", task:"论文", difficulties:["boundary"]};
  const quiet = composeLesson(learningCases.quiet, context);
  assert.equal(quiet.context, undefined);
  assert.equal(quiet.instruction,"");
  const concise = composeLesson({...learningCases.ask, customInstruction:"两句话，不要延伸"},context);
  assert.equal(concise.firstMove,"answer");
  assert.equal(concise.context.preference, "两句话，不要延伸");
  assert.match(concise.instruction,/句数/);
  assert.ok(!concise.instruction.includes(concise.context.preference));
});

test("RC2 独立评估：教师板书与已给答案不算学生贡献，允许独立迁移", () => {
  const teacherHints = [{turnId:"public-1",kind:"board",text:"板书：**" + response.replaceAll(" ","") + "**"}];
  // Simulate a mistaken evaluator labeling a copied passage independent.
  for (const hints of ["","没有给提示"]) {
    const observed = grade({contribution:"explanation"},{hints,teacherHints});
    assert.equal(observed.status,"insufficient");
    assert.match(observed.reason,/public-1/);
  }
  const paraphrase = "一共十秒，服务六秒，其余四秒是等待。";
  assert.equal(grade({quote:paraphrase,contribution:"repetition"},
    {answer:{...answer,text:paraphrase},hints:"",teacherHints}).status,"insufficient");
  const newText = "若两个阶段并行两秒，十秒中有两秒重叠，故总用时八秒。";
  const own = {answer:{...answer,text:response + newText},hints:"",teacherHints};
  const wrongSpan = grade({quote:response,contribution:"transfer"},own);
  assert.equal(wrongSpan.status,"pending");
  assert.equal(wrongSpan.quote,response);
  assert.equal(wrongSpan.due,undefined);
  assert.equal(grade({quote:newText},own).status,"pending");
  const transfer = grade({quote:newText,contribution:"transfer",reason:"排除重叠部分。"},own);
  assert.equal(transfer.status,"supported");
  assert.equal(transfer.quote,newText);
  assert.match(transfer.reason,/迁移/);
  assert.equal(grade({quote:newText,help:"hint"},own).status,"assisted");
  assert.equal(grade({contribution:"explanation"},{hints:"",teacherHints:[]}).status,"supported");
});

test("多处引文保留中间条件，错序、篡改与格式错误不作能力判断", () => {
  const parts = ["服务只占 6 秒", "所以是 10 秒"];
  for (const quote of [parts, parts.join("……"), parts.join("...")]) {
    const result = grade({quote});
    assert.equal(result.status, "pending");
    assert.equal(result.quote, response.slice(0,-1));
  }
  for (const quote of [[...parts].reverse(), [...parts,"无条件成立"], "等待的 3 秒", null]) {
    const result = grade({quote});
    assert.equal(result.verification, "failed");
    assert.equal(result.due, undefined);
  }
  assert.equal(grade({}, {report:"{"}).verification, "failed");
  const teacherHints = parts.map((text,i)=>({kind:"answer",turnId:"t"+i,text}));
  assert.equal(grade({quote:parts, contribution:"explanation"},{teacherHints}).status, "pending");
});

test("同题讲解后自构数例按本次贡献评，局部推导不丢失也不自动通过", () => {
  const text = "两段各耗时 4 秒，若并行启动，总时长取最大值，仍是 4 秒。";
  const extra = {answer:{...answer,text},teacherHints:[{kind:"board",turnId:"t1",text:response}],hints:""};
  const example = {quote:text, contribution:"explanation"};
  assert.equal(grade(example, extra).status, "supported");
  assert.equal(grade({...example,help:"hint"}, extra).status, "assisted");
  const partial = grade({...example, kind:"teacher",help:"solution",verdict:"partial",reason:"自行构造并行情形，未交代同步代价。"}, extra);
  assert.equal(partial.quote, text);
  assert.match(partial.reason, /同步代价/);
  assert.equal(partial.due, undefined);
  assert.equal(partial.status, "partial");
});

test("否定和前提不能被省略号反转；连续原话可重新核对", () => {
  for (const missing of ["并不", "只有在调度次序改变且资源足够时才"]) {
    const text = "预测更准" + missing + "意味着交付更多";
    const input = {answer: {...answer, text}};
    const proposed = grade({quote:"预测更准……意味着交付更多"},input);
    assert.equal(proposed.status,"pending");
    assert.equal(proposed.quote,text);
    assert.equal(proposed.due,undefined);
    assert.equal(grade({quote:text,reason:"指出了推论的边界。"},input).status,"supported");
  }
});
