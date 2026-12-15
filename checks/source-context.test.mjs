import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { HistoryStore } from "../runtime/history.ts";
import { openLibrary } from "../runtime/library.ts";
import { Workspace } from "../services/workspace/index.ts";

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
  const selection = {resourceId:first.resourceId, revision:first.revision, page:1, quote};
  assert.ok(!tools([], selection).available());
  assert.match(await tools([], selection).readPage(2), /不在本轮授权范围内/);
  await writeFile(path, quote + "\fSecond edition");
  const [second] = await lib.api.importSources(conversationId, "refresh");
  assert.equal(first.resourceId, second.resourceId);
  assert.notEqual(first.revision, second.revision);
  assert.match(await previous.readPage(2), /已更新/);
  assert.match(await previous.search("Latency"), /已更新/);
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
