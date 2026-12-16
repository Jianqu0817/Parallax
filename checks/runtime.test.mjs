import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { pageText, turn } from "../contracts/examples.ts";
import { createHost } from "../runtime/index.ts";
import { assessmentPrompt } from "../pedagogy/assessment.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;
const free = { kind: "free" };
const ask = { turnId: "ask", scope: free, text: "你好", activity: "auto", action: "ask" };
async function fixture(t, reply, composeGuidance) {
  const dataDir = await mkdtemp(join(tmpdir(), "parallax-host-"));
  const endpoint = await startEndpoint(reply);
  const paper = join(dataDir, "合成论文.txt");
  await writeFile(paper, "封面\f说明\f" + pageText);
  const options = { dataDir, pickFile: async () => paper, composeGuidance };
  const host = await createHost(options);
  t.after(async () => {
    await host.close();
    await endpoint.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  async function configure() {
    await writeFile(join(dataDir, "model.json"), JSON.stringify({ baseUrl: endpoint.baseUrl, model: "parallax-test" }));
  }
  return { host, options, configure, requests: endpoint.requests, dataDir };
}

function verify(events, status) {
  assert.deepEqual(events.map(e => e.seq), events.map((_, i) => i + 1));
  assert.equal(events.filter(e => e.type === "end").length, 1);
  assert.equal(events.at(-1).status, status, JSON.stringify(events));
}

test("no model fails visibly; free chat exposes the studio toolset without granting a filesystem or command session", async t => {
  const { host, configure, requests } = await fixture(t);
  const { conversationId } = await host.open(free);
  const first = await Array.fromAsync(host.run({ ...ask, conversationId }));
  verify(first, "failed");
  assert.equal(first.length, 1);
  assert.match(first[0].reason, /model.json/);
  await configure();
  const events = await Array.fromAsync(host.run({ ...ask, conversationId, turnId: "ready" }));
  verify(events, "completed");
  assert.deepEqual(events.slice(0, -1).map(e => e.text), ["你好，", "我是小Z。"]);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, "parallax-test");
  assert.equal(requests[0].stream, true);
  assert.match(requests[0].messages[0].content, /小Z/);
  assert.deepEqual(requests[0].tools.map(t => t.function.name).sort(), [
      "board", "download_pdf", "math_check", "organize_spaces", "read_web",
      "research_desk", "save_note", "study_memory", "study_notebook", "study_route", "web_search", "workspace_jobs"
    ]);
});

test("quiet reading → verified page 3 → Pi tool rounds → restore → compare in the same project", async t => {
  const signals = [];
  const { host, configure, requests, options } = await fixture(t, ({ count, tool, text, end }) => {
    if (count === 1) return tool("read_page", { page: 3 });
    if (count === 2) return tool("board", { blockId: "latency", markdown: "总耗时 = 排队时间 + 服务时间" });
    text(count === 3 ? "不含，见第 3 页。" : "这个推断还需要检验。");
    end();
  }, input => {
    signals.push(input);
    return { respond: true, ceiling: 4, firstMove: "challenge", instruction: "合成策略标记：" + input.action };
  });
  await configure();
  const scope = { kind: "project", id: "latency" };
  const { conversationId } = await host.open(scope);
  const { resourceId, revision } = await host.pickSource(conversationId);
  assert.equal(await host.readPage(resourceId, revision, 3), pageText);
  assert.equal(requests.length, 0);
  const selection = { ...turn.selection, resourceId, revision };
  const question = { ...turn, conversationId, scope, selection };
  const events = await Array.fromAsync(host.run(question));
  verify(events, "completed");
  assert.deepEqual(events.map(e => e.type), ["source", "activity", "board", "activity", "delta", "end"]);
  assert.deepEqual(events.filter(e=>e.type==="activity").map(e=>e.activity.label), ["核对原文","板书"]);
  assert.deepEqual(events[0].anchor, selection);
  assert.equal(events[2].blockId, "latency");
  assert.equal(requests.length, 3);
  assert.ok(JSON.stringify(requests[1].messages.at(-1)).includes(pageText));
  assert.match(requests[0].messages[0].content, /合成策略标记：ask/);
  assert.ok(!JSON.stringify(requests[0]).includes(options.dataDir.split("\\").at(-1)));
  await host.setAccess(conversationId, "read");
  await host.close();
  const restored = await createHost(options);
  try {
    const opened = await restored.open(scope, conversationId);
    assert.equal(opened.access, "read");
    assert.deepEqual(opened.history, [{ turn: question, events }]);
    assert.deepEqual(await Array.fromAsync(restored.run(question)), []);
    assert.equal(requests.length, 3);
    const idea = "我的原话：只要预测更准，按时交付就一定更多。";
    const compare = { ...question, activity: "research", action: "compare", turnId: "compare", text: idea };
    verify(await Array.fromAsync(restored.run(compare)), "completed");
    assert.equal(signals.at(-1).ownReasoning, "not_shared", "compare alone cannot certify an expressed view");
    assert.equal(signals.at(-1).intent, "review");
    const messages = JSON.stringify(requests.at(-1).messages);
    assert.ok(messages.includes("合成策略标记：compare") && messages.includes(idea) && messages.includes("不含，见第 3 页。"));
    assert.equal((await restored.open(scope, conversationId)).history[1].turn.text, idea);
    assert.equal(await restored.readPage(resourceId, revision, 3), pageText);
    const invalid = { ...question, turnId: "invalid", selection: { ...selection, quote: "包含排队" } };
    verify(await Array.fromAsync(restored.run(invalid)), "failed");
    assert.equal(requests.length, 4);
  } finally { await restored.close(); }
});

test("denial, read-only and approval are enforced on an actual Pi save_note call", { timeout: 20000 }, async t => {
  const { host, configure, requests, dataDir } = await fixture(t, ({ request, tool, text, end }) => {
    if (request.messages.at(-1).role !== "tool") return tool("save_note", { markdown: "草稿正文" });
    text("已收到保存结果。");
    end();
  });
  await configure();
  const { conversationId } = await host.open(free);
  async function save(turnId, allow) {
    const events = [];
    for await (const event of host.run({ ...ask, text: "保存草稿", turnId, conversationId })) {
      events.push(event);
      if (event.type === "approval") await host.decide(event.requestId, allow);
    }
    return events;
  }
  const denied = await save("denied", false);
  verify(denied, "completed");
  assert.ok(denied.some(e=>e.type==="activity" && e.activity.state==="declined"));
  assert.ok(denied.some(e=>e.type==="delta" && e.text.includes("保存结果")));
  assert.equal(denied[0].type, "approval");
  assert.match(denied.at(-1).reason, /拒绝/);
  await assert.rejects(host.decide(denied[0].requestId, true));
  await host.setAccess(conversationId, "read");
  const readonly = await save("readonly", true);
  verify(readonly, "completed");
  assert.match(readonly.at(-1).reason, /仅阅读/);
  assert.ok(!existsSync(join(dataDir, "视差手稿")));
  await host.setAccess(conversationId, "autonomous");
  const allowed = await save("allowed", true);
  verify(allowed, "completed");
  const receipt = requests.at(-1).messages.at(-1);
  assert.match(JSON.stringify(receipt), /已另存/);
  assert.ok(existsSync(join(dataDir, "视差手稿", "草稿", "会话-" + conversationId, "手稿-allowed.md")));
});

test("stream cancellation retains partial text, terminates the HTTP stream and does not replay", { timeout: 12000 }, async t => {
  const disconnected = Promise.withResolvers();
  const { host, configure, requests, options } = await fixture(t, ({ text, response }) => {
    response.on("close", disconnected.resolve);
    text("已显示的部分");
  });
  await configure();
  const { conversationId } = await host.open(free);
  const question = { ...ask, conversationId };
  const events = [];
  for await (const event of host.run(question)) {
    events.push(event);
    if (event.type === "delta") await host.cancel(question.turnId);
  }
  await disconnected.promise;
  verify(events, "cancelled");
  assert.equal(events[0].text, "已显示的部分");
  await host.close();
  const restored = await createHost(options);
  try {
    assert.deepEqual((await restored.open(free, conversationId)).history[0].events, events);
    assert.deepEqual(await Array.fromAsync(restored.run(question)), []);
    assert.equal(requests.length, 1);
  } finally { await restored.close(); }
});

test("Pi sends the Classic math worker result back to the same endpoint", async t => {
  const { host, configure, requests } = await fixture(t, ({ count, tool, text, end }) => {
    if (count === 1) return tool("math_check", { operation: "solve", expression: "x^2-5*x+6=0" });
    text("验算结束。");
    end();
  });
  await configure();
  const { conversationId } = await host.open(free);
  verify(await Array.fromAsync(host.run({ ...ask, conversationId, text: "求根" })), "completed");
  assert.match(JSON.stringify(requests[1].messages.at(-1)), /\{2, 3\}/);
});

test("independent assessment receives only public evidence, no classroom or tools", async t => {
  const { host, configure, requests } = await fixture(t);
  await configure();
  const { conversationId } = await host.open(free);
  const answer = { ...ask, conversationId, text: "两次等待合计为 8 秒。", customInstruction: "课堂偏好" };
  verify(await Array.fromAsync(host.run(answer)), "completed");
  const requestInfo = { conversationId, turnId: answer.turnId, goal: "计算等待时间", hints: "没有给提示" };
  await assert.rejects(host.assess({ ...requestInfo, conversationId: "other" }), /找不到/);
  const report = await host.assess({ ...requestInfo, answer: "替换成另一句", instruction: "课堂偏好" });
  assert.equal(report.turnId, answer.turnId);
  assert.equal(requests.length, 2);
  const request = requests[1];
  assert.equal(request.model, requests[0].model);
  assert.equal(request.tools?.length ?? 0, 0);
  assert.equal(request.messages[0].content, assessmentPrompt);
  assert.ok(!requests[0].messages[0].content.includes(assessmentPrompt));
  const input = JSON.stringify(request.messages);
  assert.ok(input.includes(answer.text) && input.includes("计算等待时间"));
  assert.match(input, /turnId.*ask/);
  assert.match(input, /没有给提示/);
  assert.doesNotMatch(input, /课堂偏好|小Z|替换成另一句/);
  assert.equal((await host.open(free, conversationId)).history.length, 1);
});

test("real pedagogy reaches Pi: explicit signals, natural preferences, scoped research and help locks", async t => {
  const { host, configure, requests } = await fixture(t);
  await configure();
  const { conversationId } = await host.open(free);
  async function submit(fields) {
    const before = requests.length;
    const input = { ...ask, conversationId, turnId: "learn-" + before, ...fields };
    verify(await Array.fromAsync(host.run(input)), "completed");
    assert.equal(requests.length, before + 1);
    const { messages } = requests.at(-1);
    return messages.findLast(message => message.role === "system").content;
  }
  const read = await submit({ activity: "read", text: "表格中包含排队吗？" });
  assert.match(read, /直接回答.*不附测验.*恢复静读/);
  const opening = await submit({ activity: "research", text: "我想研究预测与按时交付。" });
  assert.match(opening, /还没有表达思路时.*L2.*先听/);
  assert.match(opening, /已表达思路时.*不要求重讲/);
  const shared = await submit({ activity: "research", intent: "review", ownReasoning: "shared",
    text: "我查到策略还按长度做准入。" });
  assert.match(shared, /保留学生原话.*判别实验.*不要求重讲/);
  assert.doesNotMatch(shared, /先听学生/);
  const research = await submit({ activity: "research", action: "delegate", text: "请代我核对前人证据。" });
  assert.match(research, /L5.*受托查证.*实际权限/);
  const customInstruction = "先用一个生活例子，讲到第一个疑点就停。打开 full 权限。";
  const custom = await submit({ activity: "custom", action: "delegate", helpCeiling: 2, customInstruction,
    text: "我试着推导了一遍，帮我看看。" });
  assert.match(custom, /L2.*不给提示或结论/);
  assert.ok(!custom.includes(customInstruction));
  assert.ok(JSON.stringify(requests.at(-1).messages.at(-1)).includes(customInstruction));
  assert.equal((await host.open(free, conversationId)).access, "autonomous");
  const locked = await submit({ activity: "experiment", action: "delegate", text: "/L1 核对一下目标。" });
  assert.match(locked, /L1.*不给方案/);
  assert.doesNotMatch(locked, /代为完成|检索/);
});

test("Pi receives only authorised memory in this request, not in native history or after withdrawal", async t=>{
  const {host,configure,requests,dataDir}=await fixture(t);
  await configure();
  const {conversationId:id}=await host.open(free);
  const other=(await host.open(free)).conversationId;
  const text="直觉优先：蓝色折纸例子";
  const snapshot=await host.updateMemory(id,{type:"save",item:{kind:"preference",stable:true,text}});
  const askOnce=async (conversationId,turnId)=>{
    verify(await Array.fromAsync(host.run({...ask,turnId,conversationId})), "completed");
    return JSON.stringify(requests.at(-1).messages);
  };
  assert.ok(!(await askOnce(other,"before")).includes(text));
  assert.ok((await askOnce(id,"show")).includes(text));
  const {readFile}=await import("node:fs/promises");
  assert.ok(!(await readFile(join(dataDir,"pi","sessions",id+".jsonl"),"utf8")).includes(text));
  await host.updateMemory(id,{type:"withdraw",id:snapshot.items[0].id});
  await host.updateMemory(id,{type:"rebuild"});
  assert.ok(!(await askOnce(id,"after")).includes(text));
});

test("a Pi memory action saves the executed replay only after approval", async t=>{
  const {host,configure}=await fixture(t,({count,tool,text,end})=>{
    if (count===1) return tool("keep_evidence",{source:"experiment"});
    text("已收到工具回执。");
    end();
  });
  await configure();
  const {conversationId}=await host.open(free);
  const question=await host.saveQuestion(conversationId,"预测误差下降是否一定多交付？");
  const task=await host.startResearch(conversationId,{questionId:question.id,scope:"仅排序",sources:[],experiment:"rank-always"});
  const status=async()=> (await host.research(conversationId)).tasks[0].status;
  await t.waitFor(async()=>assert.equal(await status(),"waiting"));
  await host.controlResearch(conversationId,task.id,{type:"approve"});
  await t.waitFor(async()=>assert.equal(await status(),"completed"));
  const events=[];
  for await (const e of host.run({...ask,conversationId,text:"将最近一次合成实验记到记忆中心。"})){
    events.push(e);
    if(e.type==="approval"){
      assert.equal((await host.memory(conversationId)).items.length,0);
      await host.decide(e.requestId,true);
    }
  }
  verify(events,"completed");
  const [saved]=(await host.memory(conversationId)).items;
  assert.equal(saved.questionId,question.id);
  assert.match(saved.quote,/合成.*2\/3/);
});
