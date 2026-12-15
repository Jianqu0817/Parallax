import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;

const claim = "我猜预测误差下降，按时交付一定更多。";
const revision = "我改口了：只按预测值排序时，两次顺序相同，按时数不一定增加。";
const paper = "Aster latency: service only, 71 ms, excluding queue time.";
const opinion = "甲只计服务，乙从入队开始计时。";
const firstInference = "两篇的延迟计时区间不同。";
const secondInference = "跨表速度排名缺少共同起点。";
const summaryPrompt = "你负责交接一段学习与研究经历";
const systemText = request => JSON.stringify(request.messages.filter(m => m.role === "system"));
const lastText = request => request.messages.at(-1).content[0].text;

// The two paraphrases occur only in model output. Neither can be reconstructed
// by forwarding the raw turn, and the second depends on the first handover.
function handover({ entries, previousSummary }) {
  const quotes = [];
  for (const quote of [claim, revision]) {
    const source = entries.find(entry => entry.role === "student" && entry.text.includes(quote));
    const previous = previousSummary.split("\n").find(line => line.endsWith(JSON.stringify(quote)));
    const id = source?.id ?? previous?.match(/^学生 \[([^\]]+)\]/)?.[1];
    if (id) quotes.push({ id, quote });
  }
  const next = quotes.some(item => item.quote === revision) ? "学生已核对两次顺序。" : "等学生检验执行顺序。";
  const sections = { 从这里接着想: [{ text: next }], 学生自己的工作: quotes };
  if (previousSummary.includes(firstInference)) sections.依据与条件 = [{ text: secondInference }];
  else if (entries.some(entry => entry.role === "teacher" && entry.text.includes(opinion))) {
    sections.依据与条件 = [{ text: firstInference }];
  }
  return "【学习交接】" + Object.values(sections).flat().map(item=>item.text ?? "[["+item.id+"]]").join("\n");
}

test("500K：两次越线增量交接、重开与改判，撤权阻断跨文献归纳，重评只用原答", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "px-study-workflow-"));
  const files = ["Aster.txt", "Birch.txt"].map(name => join(dataDir, name));
  const options = { dataDir, pickFile: async () => null, pickPaths: async () => files };
  const summaries = [];
  let reply, usage;
  const endpoint = await startEndpoint(({ request, text, end, response }) => {
    if (JSON.stringify(request.messages.at(-1)).includes(summaryPrompt)) {
      const input = JSON.parse(lastText(request).split("[User]: ")[1].split("\n</conversation>")[0]);
      summaries.push(input);
      text(handover(input));
    } else {
      text(reply);
      if (usage) {
        const chunk={id:"after-summary",object:"chat.completion.chunk",model:request.model,choices:[],usage};
        response.write("data: "+JSON.stringify(chunk)+"\n\n");
        usage=undefined;
      }
    }
    end();
  });
  let host = await createHost(options);
  t.after(async () => {
    await host.close();
    await endpoint.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  const profile = { model: "GLM-5.3-Flash", contextProfile: "study-500k", contextWindow: 500000, maxTokens: 65536 };
  await host.saveModelSettings({ api: "openai-completions", baseUrl: endpoint.baseUrl, ...profile });
  const scope = { kind: "free" };
  const { conversationId } = await host.open(scope);
  const history = [];
  async function reopen() {
    await host.close();
    host = await createHost(options);
    const settings = await host.getModelSettings();
    for (const [key, value] of Object.entries(profile)) assert.equal(settings[key], value);
    assert.deepEqual((await host.open(scope, conversationId)).history, history);
  }

  async function ask(turnId, text, extra = {}, answer = "我们接着看。") {
    const turn = { conversationId, scope, turnId, text, activity: "read", action: "ask", ...extra };
    reply = answer;
    const start = endpoint.requests.length;
    const events = await Array.fromAsync(host.run(turn));
    assert.equal(events.at(-1).status, "completed", JSON.stringify(events.at(-1)));
    history.push({ turn, events });
    const requests = endpoint.requests.slice(start);
    for (const request of requests.slice(0, -1)) {
      assert.equal(request.model, profile.model);
      assert.ok(JSON.stringify(request.messages.at(-1)).includes(summaryPrompt));
      assert.equal(request.tools?.length ?? 0, 0);
    }
    const teacher = requests.at(-1);
    assert.equal(teacher.model, profile.model);
    assert.equal(teacher.max_tokens, profile.maxTokens);
    assert.ok(!JSON.stringify(teacher.messages.at(-1)).includes(summaryPrompt));
    assert.ok(JSON.stringify(teacher.messages.at(-1)).includes(text), turnId + " 丢失本轮原话");
    return teacher;
  }

  await ask("claim", claim);
  await writeFile(files[0], paper);
  await writeFile(files[1], "Birch latency: 83 ms from queue admission to completion.");
  const docs = await host.importSources(conversationId, "files");
  const sources = docs.map(({ resourceId, revision }) => ({ resourceId, revision }));
  assert.equal(sources.length, 2);
  const comparison = await ask("papers", "两篇的 latency 能直接比较吗？", {
    sources, selection: { ...sources[0], page: 1, quote: paper },
  }, opinion);
  assert.ok(JSON.stringify(comparison).includes(paper));

  // No usage or session injection. Eight blocks fit (360K); nine cannot (405K).
  const rows = "A 7 B 2; ".repeat(17_500);
  let block = 0;
  let retained = 0;
  async function crossLimit(target) {
    let teacher;
    for (let i = 0; i < 9 && summaries.length < target; i++) {
      const id = "trace-" + ++block;
      teacher = await ask(id, "我的调度草稿 " + id + "：" + rows);
      const before = retained + 1;
      retained = JSON.stringify(teacher.messages).match(/我的调度草稿 trace-\d+：/g)?.length ?? 0;
      if (before <= 8) {
        assert.equal(summaries.length, target - 1, "尚未越线就发起了交接");
        assert.equal(retained, before, "未整理就丢弃了近期原文");
      } else {
        assert.ok(retained >= 2 && retained <= 8, "应先交接旧讨论，再带近期原文和新问题续答");
      }
    }
    assert.equal(summaries.length, target);
    return JSON.stringify(teacher.messages);
  }
  const first = await crossLimit(1);
  assert.ok(first.includes(firstInference) && first.includes(claim));
  assert.ok(!first.includes("trace-1：") && first.includes("trace-8："));
  await reopen();
  const correction = "当前只检验排序，暂不讨论准入。";
  await host.correctDiscussion(conversationId, correction);
  for (const [id, text, helpCeiling] of [
    ["continue", "继续，我还在算。", 1], ["hint", "只再给一条线索。", 3], ["explain", "这次直接讲。", 4],
  ]) {
    const request = await ask(id, text, { helpCeiling });
    assert.ok(systemText(request).includes("帮助上限 L" + helpCeiling));
    const body = JSON.stringify(request);
    assert.ok(body.includes(correction) && body.includes(firstInference));
  }
  await ask("revised", revision);
  const second = await crossLimit(2);
  assert.ok(summaries[1].previousSummary.includes(firstInference));
  assert.ok(!JSON.stringify(summaries[1].entries).includes(opinion));
  assert.ok(summaries[1].entries.some(entry => entry.role === "student" && entry.text.includes(revision)));
  assert.ok(second.includes(secondInference) && !second.includes(firstInference));
  for (const quote of [claim, revision]) {
    const entry = summaries.flatMap(input => input.entries).find(e => e.role === "student" && e.text.includes(quote));
    const attributed = "学生 [" + entry.id + "] " + JSON.stringify(quote);
    assert.ok(second.includes(JSON.stringify(attributed).slice(1, -1)), "改判后缺少学生引文：" + quote);
  }
  await reopen();
  const paraphrase="之前核查过，这两张表不能直接排快慢。";
  const recap=await ask("recap","刚才那两张表呢？",{},paraphrase);
  assert.ok(JSON.stringify(recap.messages).includes(secondInference));
  const unrelated = "换个问题：怎样用鸽巢原理证明有两人同月出生？";
  const hint = "先把月份看成十二个抽屉。";
  // This usage describes the second, compressed prefix. After withdrawal
  // the permitted raw discussion is much larger than this accounting.
  usage={prompt_tokens:120000,completion_tokens:10,total_tokens:120010};
  const resumed = await ask("pigeonhole", unrelated, {}, hint);
  assert.ok(JSON.stringify(resumed).includes(secondInference));
  assert.ok(JSON.stringify(resumed).includes(paraphrase));

  async function reassess() {
    reply = JSON.stringify({ turnId: "claim", ability: "explain", kind: "performance", quote: claim,
      help: "none", contribution: "unknown", verdict: "insufficient", reason: "只提出猜想，尚未检验。" });
    const start = endpoint.requests.length;
    await host.assess({ conversationId, turnId: "claim", goal: "说明预测与按时交付的关系" });
    assert.equal(endpoint.requests.length, start + 1);
    const review = endpoint.requests[start];
    assert.equal(review.model, profile.model);
    assert.equal(review.max_tokens, profile.maxTokens);
    assert.equal(review.tools?.length ?? 0, 0);
    assert.equal(JSON.parse(lastText(review)).answer, claim);
    const body = JSON.stringify(review);
    for (const forbidden of [paper, opinion, firstInference, secondInference, revision, correction, unrelated, hint]) {
      assert.ok(!body.includes(forbidden), "评估混入：" + forbidden);
    }
  }
  await reassess();
  const start = endpoint.requests.length;
  await host.revokeSource(conversationId, sources[0].resourceId);
  await reopen();
  const next = await ask("next", "那最少要有多少人？");
  assert.ok(summaries.length>2,"撤权重建原文后不应沿用已作废摘要的短窗口计量");
  assert.equal(summaries[2].previousSummary,"");
  const messages = JSON.stringify(next.messages);
  // The student's new question stays. The teacher saw the withdrawn
  // inference, so keep that response locally, not in a new provider request.
  assert.ok(messages.includes(unrelated));
  assert.ok(!messages.includes(hint));
  const saved = (await host.open(scope,conversationId)).history;
  assert.ok(JSON.stringify(saved).includes(hint));
  await reassess();
  for (const request of endpoint.requests.slice(start)) {
    const body = JSON.stringify(request);
    for (const forbidden of [paper, opinion, firstInference, secondInference, paraphrase]) {
      assert.ok(!body.includes(forbidden), "撤权后仍发送：" + forbidden);
    }
  }
});
