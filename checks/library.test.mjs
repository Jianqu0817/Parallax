import test from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {mkdir, mkdtemp, rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {createHost} from "../runtime/index.ts";
import {comparison} from "../contracts/v02.examples.ts";
import {turn} from "../contracts/examples.ts";
import {startEndpoint} from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;
test("目录、重排、授权、卡片、跨文档 Pi 提示和外部修订后旧版回跳",async t=>{
  const dataDir = await mkdtemp(join(tmpdir(),"px-library-"));
  const papers = join(dataDir,"papers");
  await mkdir(papers);
  for(const block of comparison.blocks) {
    await writeFile(join(papers,block.title+".md"), "Introduction\f".repeat(block.page-1)+block.text);
  }
  const endpoint = await startEndpoint();
  await writeFile(join(dataDir,"model.json"),JSON.stringify({baseUrl:endpoint.baseUrl,model:"local-test"}));
  const options = {dataDir,pickFile:async()=>null,pickPaths:async()=>[papers]};
  let host = await createHost(options);
  t.after(async()=>{await host.close();await endpoint.close();await rm(dataDir,{force:true,recursive:true});});
  const {conversationId:id} = await host.open(turn.scope);
  const docs = await host.importSources(id,"directory");
  assert.deepEqual(docs.map(d=>d.stage),["indexed","indexed"],JSON.stringify(docs));
  const sources = docs.map(({resourceId,revision})=>({resourceId,revision}));
  const query = "Alpha 和 Beta 谁更快？哪些降低了端到端延迟？";
  for(const order of [sources,sources.toReversed()]) {
    const result = await host.searchSources(id,{sources:order,query});
    assert.deepEqual([...new Set(result.evidence.map(e=>e.anchor.page))].sort(),[3,5],JSON.stringify(result));
    assert.ok(result.limitations.length);
  }
  const other = (await host.open({kind:"project",id:"isolated"})).conversationId;
  assert.equal((await host.searchSources(other,{sources,query})).evidence.length,0);
  assert.equal(endpoint.requests.length,0);
  const started = performance.now();
  const events = await Array.fromAsync(host.run({...turn,conversationId:id,text:query,sources,selection:undefined}));
  assert.equal(events.at(-1).status,"completed");
  const input = JSON.stringify(endpoint.requests[0].messages);
  console.log("回环端点两文档总耗时 ms",Math.round(performance.now()-started),"输入字符",input.length);
  for (const block of comparison.blocks) assert.ok(input.includes(block.text));
  const old = docs.find(d=>d.title==="Alpha.md");
  await host.paperCard(id,old,"deep");
  await host.paperCard(id,old,"correct","更正计时口径");
  assert.equal((await host.importSources(id,"refresh")).length,0);
  // An editor may temporarily truncate a file while the user is refreshing it.
  await writeFile(join(papers,old.title),"");
  const [failed] = await host.importSources(id,"refresh");
  assert.equal(failed.stage, "failed");
  const retained = (await host.library(id)).find(d=>d.current && d.resourceId===old.resourceId);
  assert.equal(retained?.revision, old.revision);
  assert.match(retained.status, /更新失败/);
  assert.ok((await host.searchSources(id,{query,sources:[]})).evidence
    .some(item=>item.anchor.revision===old.revision));
  await writeFile(join(papers,old.title),"New edition");
  const [updated] = await host.importSources(id,"refresh");
  assert.equal(old.resourceId,updated.resourceId);
  assert.notEqual(old.revision,updated.revision);
  await host.close();
  host = await createHost(options);
  assert.equal((await host.paperCard(id,old,"read")).correction,"更正计时口径");
  assert.equal(await host.readPage(old.resourceId,old.revision,3),comparison.blocks[0].text);
  assert.equal((await host.library(id)).length,3);
});
