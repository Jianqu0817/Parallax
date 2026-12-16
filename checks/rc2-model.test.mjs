import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { isolatedReview, openPi, saveModelSettings } from "../runtime/pi.ts";
import { learningTools } from "../runtime/tools.ts";
import { turn } from "../contracts/examples.ts";

export async function messagesFixture(t, reply) {
  const dataDir = await mkdtemp(join(tmpdir(), "parallax-messages-"));
  const requests = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw);
    requests.push(request);
    const { text, tool, stop, name = "math_check" } = reply(request, requests.length);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    function send(type, fields = {}) {
      res.write("event: " + type + "\ndata: " + JSON.stringify({ type, ...fields }) + "\n\n");
    }
    send("message_start", { message: { id: "msg_" + requests.length, type: "message", role: "assistant",
      model: request.model, content: [], usage: { input_tokens: 1, output_tokens: 0 } } });
    if (tool || text) {
      const content_block = tool ? { type: "tool_use", id: "check_1", name, input: {} }
        : { type: "text", text: "" };
      send("content_block_start", { index: 0, content_block });
      const delta = tool ? { type: "input_json_delta", partial_json: JSON.stringify(tool) }
        : { type: "text_delta", text };
      send("content_block_delta", { index: 0, delta });
      send("content_block_stop", { index: 0 });
    }
    send("message_delta", { delta: { stop_reason: stop ?? (tool ? "tool_use" : "end_turn") },
      usage: { output_tokens: 1 } });
    send("message_stop");
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  await writeFile(join(dataDir, "model.json"), JSON.stringify({
    baseUrl: "http://127.0.0.1:" + server.address().port, api: "anthropic-messages",
    model: "GLM-5.3-flash", useEnvironment: false,
  }));
  return { requests, dataDir };
}

test("Anthropic：课堂与工具续答尊重端点默认，独立结构化评估单独关闭思考，保留预算和隔离", async t => {
  const { requests, dataDir } = await messagesFixture(t, (_, count) => {
    if (count === 1) return { tool: { operation: "calculate", expression: "2+3" } };
    if (count === 4) return { text: "残缺", stop: "max_tokens" };
    return { text: count === 2 ? "等于五。" : "独立核查" };
  });
  const signal = new AbortController().signal;
  const tools = learningTools({ turn: { ...turn, selection: undefined }, access: () => "read", signal });
  const session = await openPi(dataDir, "class", "课堂", tools, undefined, "课堂专属资料");
  try {
    await session.prompt("验算 2+3");
    assert.equal(session.getLastAssistantText(), "等于五。");
  } finally {
    session.dispose();
  }
  assert.equal(await isolatedReview(dataDir, "核查", "证据", signal), "独立核查");
  await assert.rejects(isolatedReview(dataDir, "核查", "证据", signal), /输出上限/);
  assert.equal(requests.length, 4);
  t.diagnostic(JSON.stringify(requests.map(({ thinking, max_tokens, tools }) =>
    ({ thinking: thinking ?? null, max_tokens, tools: tools?.map(tool => tool.name) ?? [] }))));
  assert.match(JSON.stringify(requests[1].messages.at(-1)), /tool_result/);
  assert.equal(JSON.parse(requests[1].messages.at(-1).content[0].content).result, "5");
  assert.doesNotMatch(JSON.stringify(requests[2]), /课堂|math_check/);
  for (const request of requests.slice(0, 2)) assert.equal(request.thinking, undefined);
  for (const request of requests.slice(2)) assert.deepEqual(request.thinking, { type: "disabled" });
  for (const request of requests) {
    assert.equal(request.max_tokens, 4096);
  }
});

test("空召回标记仅投影到当轮，不写入 Pi 历史或独立核查", async t => {
  const { requests, dataDir } = await messagesFixture(t, () => ({ text: "收到。" }));
  const marker = "本轮未找到可引用的历史记忆。";
  const session = await openPi(dataDir, "empty", "课堂", [], async () => "");
  try {
    await session.prompt("上次提到什么？");
  } finally {
    session.dispose();
  }
  const transcript = await readFile(join(dataDir, "pi", "sessions", "empty.jsonl"), "utf8");
  assert.ok(transcript.includes("上次提到什么？"));
  assert.ok(!transcript.includes(marker));
  assert.ok(JSON.stringify(requests[0].messages).includes(marker));
  await isolatedReview(dataDir, "核查", "证据", new AbortController().signal);
  assert.ok(!JSON.stringify(requests[1]).includes(marker));
});

test("学习档只允许 GLM-5.3-Flash 明确选用；切回自定义时保留指定值", async t => {
  const { dataDir } = await messagesFixture(t, () => ({}));
  const original = JSON.parse(await readFile(join(dataDir, "model.json"), "utf8"));
  const custom = { ...original, contextWindow: 65536, maxTokens: 8192 };
  saveModelSettings(dataDir, custom);
  for (const invalid of [
    { contextProfile: "study-1m", model: "other" },
    { contextProfile: "study-2m" },
  ]) {
    assert.throws(() => saveModelSettings(dataDir, { ...custom, ...invalid }), /学习与研究档/);
  }
  saveModelSettings(dataDir, { ...custom, contextProfile: "study-1m" });
  saveModelSettings(dataDir, custom);
  const saved = JSON.parse(await readFile(join(dataDir, "model.json"), "utf8"));
  assert.equal(saved.contextProfile, undefined);
  assert.equal(saved.contextWindow, 65536);
  assert.equal(saved.maxTokens, 8192);
});

for (const [contextProfile, contextWindow, reserveTokens, keepRecentTokens] of [
  ["study-500k", 500_000, 125_000, 96_000],
  ["study-1m", 1_000_000, 250_000, 192_000],
]) {
  test(`${contextProfile} Anthropic：首答、工具续答、评估与交接均留足生成空间且不强制禁用思考`, async t => {
    const { requests, dataDir } = await messagesFixture(t, (_, count) =>
      count === 1 ? { tool:{ operation:"calculate", expression:"2+3" } } : {text:count===4 ? "【学习交接】已验算。" : "收到。"});
    const original = JSON.parse(await readFile(join(dataDir, "model.json"), "utf8"));
    saveModelSettings(dataDir, { ...original, contextProfile, contextWindow:65536, maxTokens:8192 });
    const signal = new AbortController().signal;
    const tools = learningTools({ turn:{...turn,selection:undefined}, access:()=>"read", signal });
    const session = await openPi(dataDir, "class", "课堂", tools);
    try {
      assert.equal(session.model.contextWindow, contextWindow);
      assert.deepEqual(session.settingsManager.getCompactionSettings(session.model), {
        enabled: true, reserveTokens, keepRecentTokens,
      });
      await session.prompt("验算 2+3");
      await session.prompt("草稿："+"A7 B2; ".repeat(keepRecentTokens));
      await session.compact();
    } finally { session.dispose(); }
    await isolatedReview(dataDir,"评估","原答",signal);
    assert.equal(requests.length,5);
    assert.match(JSON.stringify(requests[3].messages),/你负责交接一段学习与研究经历/);
    assert.doesNotMatch(JSON.stringify(requests[4]),/验算 2\+3|草稿/);
    assert.match(JSON.stringify(requests[1].messages.at(-1)), /tool_result/);
    for (const request of requests) {
      assert.equal(request.max_tokens,65536);
      assert.equal(request.thinking,undefined);
    }
    for (const request of requests.slice(3)) {
      assert.equal(request.tools?.length ?? 0,0);
      assert.doesNotMatch(JSON.stringify(request), /课堂/);
    }
  });
}
import { createHost } from "../runtime/index.ts";
import { pdfFixture } from "./pdf.mjs";
import { randomUUID } from "node:crypto";
import { startEndpoint } from "./endpoint.mjs";

for (const api of ["anthropic-messages","openai-completions"]) {
  test(api+": 真实 PDF 像素仅进入当轮，不落盘、不回放，选段与纯文本端点不发送图片",async t=>{
    const region={x:0.5,y:0,width:0.5,height:1};
    const name="view_pdf_page";
    const {requests,dataDir}=api==="anthropic-messages"
      ?await messagesFixture(t,(_,n)=>n===1?{name,tool:{page:1,region}}:{text:"看到原图。"})
      :await startEndpoint(({count,tool,text,end})=>{
        if(count===1)return tool(name,{page:1,region});
        text("看到原图。");end();
      }).then(async endpoint=>{
        const dataDir=await mkdtemp(join(tmpdir(),"parallax-image-"));
        t.after(async()=>{await endpoint.close();await rm(dataDir,{recursive:true,force:true});});
        saveModelSettings(dataDir,{api,model:"custom",vision:true,baseUrl:endpoint.baseUrl});
        return {dataDir,requests:endpoint.requests};
      });
    const path=join(dataDir,"图.pdf");
    await writeFile(path,pdfFixture([{stream:"0.1 0.3 0.9 rg 105 15 54 60 re f\n"}]));
    const host=await createHost({dataDir,pickFile:async()=>null,pickPaths:async()=>[path]});
    try {
      const settings=await host.getModelSettings();
      assert.equal(settings.vision,true);
      await host.saveModelSettings({...settings,searchMode:"off",...(api==="anthropic-messages"&&{contextProfile:"study-500k"})});
      const scope={kind:"free"};
      const {conversationId}=await host.open(scope);
      const [{revision,resourceId}]=await host.importSources(conversationId,"files");
      const primary={revision,resourceId,page:1};
      const workbench={mode:"沉浸课堂",panel:"原文",primary,secondary:{...primary,resourceId:"unknown-sensitive-id"}};
      const ask=async (text,props={})=>{
        const events=await Array.fromAsync(host.run({scope,conversationId,turnId:randomUUID(),activity:"auto",action:"ask",workbench,text,...props}));
        assert.equal(events.at(-1).status,"completed",events.at(-1).reason);
        return events;
      };
      const events=await ask("右边的标记是什么颜色？");
      assert.deepEqual(events.find(e=>e.type==="source")?.anchor,{...primary,quote:"",region});
      const first=JSON.stringify(requests[0].messages);
      assert.match(first,/沉浸课堂/);
      assert.ok(first.includes(resourceId)&&first.includes(revision));
      assert.ok(!first.includes("unknown-sensitive-id"));
      const wire=JSON.stringify(requests[1].messages);
      assert.ok(wire.includes("iVBORw0KGgo"),wire.slice(-900));
      const transcript=await readFile(join(dataDir,"pi","sessions",conversationId+".jsonl"),"utf8");
      assert.ok(!transcript.includes("iVBORw0KGgo"));
      await ask("另一问。");
      assert.ok(!JSON.stringify(requests[2]).includes("iVBORw0KGgo"));
      await ask("不查资料。",{sources:[]});
      assert.ok(!JSON.stringify(requests[3].messages).includes(resourceId));
      assert.ok(!requests[3].tools.some(t=>(t.name??t.function?.name)===name));
      await host.saveModelSettings({...settings,vision:false});
      await ask("只读文字。");
      assert.ok(!requests[4].tools.some(t=>(t.name??t.function?.name)===name));
    } finally { await host.close(); }
  });
}
