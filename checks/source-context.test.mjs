import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { HistoryStore } from "../runtime/history.ts";
import { openLibrary } from "../runtime/library.ts";
import { Workspace } from "../services/workspace/index.ts";
import { createHost } from "../runtime/index.ts";
import { startEndpoint } from "./endpoint.mjs";

test("补查按初始授权与实时版本的交集读取，同一页同一引文只在本版本内去重", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "px-source-"));
  const path = join(dataDir, "Report.md");
  const store = new HistoryStore(dataDir);
  const lib = openLibrary({ dataDir, pickPaths: async () => [path] }, store, new Workspace(dataDir));
  t.after(async () => {
    lib.close();
    store.db.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  const scope = { kind: "free" };
  const {conversationId} = store.open(scope);
  const input = {conversationId, scope, turnId:"t1", activity:"read", action:"ask", text:"哪个版本更快？"};
  const quote = "Latency includes queueing.";
  await writeFile(path, quote + "\fFirst edition");
  const [first] = await lib.api.importSources(conversationId, "files");
  const emitted = [];
  function tools(sources, selection) {
    const turn = {...input, sources, selection};
    return lib.sourceToolkit(turn, lib.authorizedScope(turn), new AbortController().signal, a => emitted.push(a));
  }
  const previous = tools([first]);
  const oldTurn = { ...input, sources: [first] };
  const oldText = await lib.turnInput(oldTurn, lib.authorizedScope(oldTurn), "study-500k");
  assert.equal(oldText.citations("文献1，第2页")[0].revision, first.revision);
  assert.equal(oldText.citations("（文献1，第1–2页）")[0].page, 1);
  assert.deepEqual(oldText.citations("文献1，第1–7页"), []);
  const selection = {resourceId:first.resourceId, revision:first.revision, page:1, quote};
  assert.ok(!tools([], selection).available());
  assert.match(await tools([], selection).readPage(2), /不在本轮授权范围内/);
  await writeFile(path, quote + "\fSecond edition");
  const [second] = await lib.api.importSources(conversationId, "refresh");
  assert.equal(first.resourceId, second.resourceId);
  assert.notEqual(first.revision, second.revision);
  assert.deepEqual(oldText.citations("文献1，第2页"), []);
  assert.match(await previous.readPage(2), /已更新/);
  assert.match(await previous.search("Latency"), /已更新/);
  assert.match(await previous.search("Latency", undefined, undefined, true), /已更新/);
  assert.match(await previous.readCard(), /已更新/);
  const both = tools([first, second]);
  assert.match(await both.readPage(2, first.resourceId), /请指定/);
  assert.equal(JSON.parse(await both.readPage(2, first.resourceId, undefined, first.revision)).text, "First edition");
  assert.equal(JSON.parse(await both.readPage(2, second.resourceId, undefined, second.revision)).text, "Second edition");
  const matches = JSON.parse(await both.search("Latency"));
  assert.deepEqual(new Set(matches.evidence.map(e=>e.revision)), new Set([first.revision,second.revision]));
  assert.equal(JSON.parse(await both.search("Latency")).alreadyProvided,2);
  assert.equal(emitted.filter(a=>a.quote===quote).length,2);
  await lib.api.revokeSource(conversationId,first.resourceId);
  assert.match(await both.readPage(2, second.resourceId, undefined, second.revision), /已撤权/);
});

test("长窗资料：同一组约 200K 的三份资料，500K 先给目录按需定位，1M 逐页直读", async t => {
  const dataDir = await mkdtemp(join(tmpdir(), "px-paper-input-"));
  const paths = ["A.md", "B.md", "C.md"].map(title => join(dataDir, title));
  const table = "A7 B2; ".repeat(100_000);
  const selected = "NOTES_BEGIN";
  const appendix = "APPENDIX_END: waiting is excluded.";
  await writeFile(paths[0], selected);
  await writeFile(paths[1], "TABLE_BEGIN\n" + table + "\nTABLE_END");
  await writeFile(paths[2], "Notes\f\f" + appendix);
  let docs;
  const endpoint = await startEndpoint(({ count, text, tool, end }) => {
    if (count === 1) return tool("search_sources", {
      query: "Waiting is excluded", resourceId: docs[2].resourceId, exact: true,
    });
    if (count === 2) return tool("read_page", { resourceId: docs[2].resourceId, page: 3, quote: appendix });
    text("不含等待（文献3，第3页）。");
    end();
  });
  let searches = 0;
  const host = await createHost({ dataDir, pickPaths: async () => paths,
    onTiming(sample) { if ("rankMs" in sample) searches++; } });
  t.after(async () => {
    await host.close();
    await endpoint.close();
    await rm(dataDir, { recursive: true, force: true });
  });
  const scope = { kind: "free" };
  const { conversationId } = await host.open(scope);
  docs = await host.importSources(conversationId, "files");
  const sources = docs.map(({ resourceId, revision }) => ({ resourceId, revision }));
  async function ask(contextProfile, turnId, extra) {
    await host.saveModelSettings({ api: "openai-completions", baseUrl: endpoint.baseUrl, model: "GLM-5.3-Flash", contextProfile });
    const events = await Array.fromAsync(host.run({ conversationId, scope, turnId, text: "计时包括哪一段？",
      activity: "auto", action: "ask", ...extra }));
    assert.equal(events.at(-1).status, "completed");
    return events.filter(event => event.type === "source").map(event => event.anchor);
  }
  const read = await ask("study-500k", "index", { sources });
  assert.equal(endpoint.requests.length, 3);
  assert.doesNotMatch(JSON.stringify(endpoint.requests[0]), /NOTES_BEGIN|TABLE_BEGIN|TABLE_END|APPENDIX_END/);
  const result = JSON.parse(endpoint.requests[1].messages.at(-1).content);
  assert.deepEqual(result.matchingPages, [3]);
  assert.deepEqual(result.unavailablePages, [2]);
  assert.deepEqual(read, [{ ...sources[2], page: 3, quote: appendix }]);
  const full = await ask("study-1m", "full", { sources });
  assert.equal(endpoint.requests.length, 4);
  const wire = JSON.stringify(endpoint.requests.at(-1).messages.at(-1));
  for (const fragment of [selected, table, appendix]) assert.ok(wire.includes(fragment));
  assert.deepEqual(full, [{ ...sources[2], page: 3, quote: "" }]);
  await ask("study-1m", "excerpt", { selection: { ...sources[0], page: 1, quote: selected }, sources: [] });
  assert.doesNotMatch(JSON.stringify(endpoint.requests.at(-1)), /TABLE_BEGIN|APPENDIX_END|search_sources/);
  assert.equal(searches, 0);
});
