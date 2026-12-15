import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;

const profiles = [
  { model: "parallax-test" },
  { model: "GLM-5.3-Flash", contextProfile: "study-500k", contextWindow: 500000, maxTokens: 65536 },
];
const student = "我想先用鸽巢原理自己证明。";
const teacher = "那先把对象和抽屉分别列出来。";
const heading = "FIRST_EDITION 表一：服务时间。";
const span = "SELECTED_SPAN 单位为毫秒。";
const outside = "OUTSIDE_SPAN 样本共七组。";
const appendix = "PAGE_TWO_Q7 Timing starts after admission.";
const interpretation = "按附录的定义，入队之前的等待没有算进去。";
const revised = "NEW_EDITION 从提交开始计时。";

for (const profile of profiles) {
  for (const change of ["撤权", "换版", "关闭检索，仅提供选段"]) {
    test(`${profile.contextProfile ?? "默认"} · read_page 后${change}：本地保留，后续请求及重开均隔离`, async t => {
      const dataDir = await mkdtemp(join(tmpdir(), "px-context-access-"));
      const file = join(dataDir, "合成报告.txt");
      const options = { dataDir, pickFile: async () => null, pickPaths: async () => [file] };
      let answer = teacher;
      let readNextPage = false;
      const endpoint = await startEndpoint(({ tool, text, end }) => {
        if (readNextPage) {
          readNextPage = false;
          return tool("read_page", { page: 2 });
        }
        text(answer);
        end();
      });
      let host = await createHost(options);
      t.after(async () => {
        await host.close();
        await endpoint.close();
        await rm(dataDir, { recursive: true, force: true });
      });
      await host.saveModelSettings({ api: "openai-completions", baseUrl: endpoint.baseUrl, ...profile });
      const scope = { kind: "free" };
      const { conversationId } = await host.open(scope);
      const history = [];
      async function ask(turnId, text, context = {}) {
        const turn = { conversationId, scope, turnId, text, action: "ask", activity: "read", ...context };
        const start = endpoint.requests.length;
        const events = await Array.fromAsync(host.run(turn));
        assert.equal(events.at(-1).status, "completed", JSON.stringify(events.at(-1)));
        history.push({ turn, events });
        return endpoint.requests.slice(start);
      }

      await ask("proof", student);
      await writeFile(file, [heading, span, outside].join("\n") + "\f" + appendix);
      const [{ resourceId, revision }] = await host.importSources(conversationId, "files");
      const selection = { resourceId, revision, page: 1, quote: heading };
      answer = interpretation;
      readNextPage = true;
      const read = await ask("report", "请核对附录里的计时起点。", { selection });
      assert.equal(read.length, 2);
      assert.ok(!JSON.stringify(read[0]).includes(appendix));
      const [call, result] = read[1].messages.slice(-2);
      assert.equal(call.tool_calls[0].function.name, "read_page");
      assert.equal(result.role, "tool");
      assert.equal(result.tool_call_id, call.tool_calls[0].id);
      assert.equal(JSON.parse(result.content).text, appendix);

      const memo = "附录线索：原作者排除了入队前等待。";
      await host.updateMemory(conversationId,{type:"save",item:{kind:"opinion",turnId:"report",text:memo}});
      answer = "我会核对。";
      const [prior] = await ask("checked", "附录线索", {recall:{history:true}});
      assert.ok(JSON.stringify(prior.messages.at(-1)).includes(memo));
      let context = {recall:{history:true}};
      let expected;
      if (change === "撤权") {
        await host.revokeSource(conversationId, resourceId);
      } else if (change === "换版") {
        await writeFile(file, revised);
        const [updated] = await host.importSources(conversationId, "refresh");
        assert.equal(updated.resourceId, resourceId);
        assert.notEqual(updated.revision, revision);
        context = { ...context, selection: { ...selection, revision: updated.revision, quote: revised } };
        expected = revised;
      } else {
        context = { ...context, sources: [], selection: { ...selection, quote: span } };
        expected = span;
      }

      answer = "我们继续。";
      const question = expected ? "请解释这段话。" : "回到刚才的证明，下一步呢？";
      const immediate = await ask("changed", question, context);
      await host.close();
      host = await createHost(options);
      assert.deepEqual((await host.open(scope, conversationId)).history, history);
      const reopened = await ask("resume", expected ? "只谈现在这句话。" : "我上次想用什么方法？", context);
      const raw = await readFile(join(dataDir, "pi", "sessions", conversationId + ".jsonl"), "utf8");
      const local = raw.trim().split(/\r?\n/).map(line => JSON.parse(line).message).filter(Boolean);
      assert.ok(local.some(m => m.role === "toolResult" && m.toolName === "read_page" && JSON.stringify(m.content).includes(appendix)));
      assert.ok(local.some(m => m.role === "assistant" && JSON.stringify(m.content).includes(interpretation)));

      answer = JSON.stringify({turnId:"changed",ability:"explain",quote:question,
        kind:"performance",help:"none",verdict:"insufficient",reason:"仅有提问。"});
      await host.assess({conversationId,turnId:"changed",goal:"核对计时起点",task:"请核对附录里的计时起点。"});
      const review = JSON.stringify(endpoint.requests.at(-1));
      assert.ok(review.includes(question));
      for (const forbidden of [heading, outside, appendix, interpretation, memo]) assert.ok(!review.includes(forbidden),forbidden);
      const leaks = [];
      for (const [phase, requests] of [["同对话", immediate], ["重开", reopened]]) {
        assert.equal(requests.length, 1);
        const [request] = requests;
        const messages = JSON.stringify(request.messages);
        assert.ok(messages.includes(student) && messages.includes(teacher), `${phase}丢失了无关的师生讨论`);
        if (expected) assert.ok(JSON.stringify(request.messages.at(-1)).includes(expected));
        const body = JSON.stringify(request);
        for (const forbidden of [heading, outside, appendix, interpretation, memo]) {
          if (body.includes(forbidden)) leaks.push([phase, forbidden]);
        }
      }
      assert.deepEqual(leaks, []);
    });
  }
}

test("500K · 全局回顾不授予其他空间的私有页；改为隔离后，连同曾召回的独立观点一起退出模型请求", async t => {
  const dataDir=await mkdtemp(join(tmpdir(),"px-cross-study-"));
  const file=join(dataDir,"报告.txt");
  await writeFile(file,heading+"\f"+appendix);
  const endpoint=await startEndpoint(({count,tool,text,end})=>{
    if(count===1) return tool("read_page",{page:2});
    text(count===2 ? interpretation : count===3 ? "旧观点的跨空间转述。" : "继续。");
    end();
  });
  const host=await createHost({dataDir,pickFile:async()=>file});
  t.after(async()=>{
    await host.close();
    await endpoint.close();
    await rm(dataDir,{recursive:true,force:true});
  });
  await host.saveModelSettings({api:"openai-completions",baseUrl:endpoint.baseUrl,...profiles[1]});
  async function ask({conversationId,scope},turnId,extra={}) {
    const events=await Array.fromAsync(host.run({conversationId,scope,turnId,text:"回顾计时线索",
      activity:"read",action:"ask",recall:{history:true},...extra}));
    assert.equal(events.at(-1).status,"completed");
    return JSON.stringify(endpoint.requests.at(-1));
  }
  const first={scope:{kind:"project",id:"source"}}, second={scope:{kind:"course",id:"other"}};
  for(const item of [first,second]) item.conversationId=(await host.open(item.scope)).conversationId;
  const {resourceId,revision}=await host.pickSource(first.conversationId);
  const initial=await ask(first,"original",{selection:{resourceId,revision,page:1,quote:heading}});
  assert.ok(initial.includes(appendix));
  const privateMemo="计时线索：作者的私有附注。", shared="计时线索：独立的量纲检查。";
  for(const item of [{kind:"opinion",text:privateMemo,turnId:"original"},{kind:"idea",text:shared}])
    await host.updateMemory(first.conversationId,{type:"save",item});
  await host.updateMemory(second.conversationId,{type:"setRange",range:{mode:"global"}});
  const global=await ask(second,"recall");
  assert.ok(global.includes(shared));
  for(const item of [heading,appendix,interpretation,privateMemo]) assert.ok(!global.includes(item));
  await host.updateMemory(first.conversationId,{type:"setRange",range:{mode:"isolated"}});
  const isolated=await ask(second,"isolated");
  for(const item of [heading,appendix,interpretation,privateMemo,shared,"旧观点的跨空间转述。"])
    assert.ok(!isolated.includes(item), item);
});
