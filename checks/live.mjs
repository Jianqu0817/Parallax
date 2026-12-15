// Explicit real-model check: no reading of course files, no service credentials in the report.
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHost } from "../dist/v0.1/resources/app/host.mjs";
import { turn, pageText } from "../contracts/examples.ts";

const dir = await mkdtemp(join(tmpdir(),"parallax-live-"));
const paper = join(dir,"合成论文.txt");
const record = {configured: Boolean(process.env.PARALLAX_API_KEY), turns: []};
let host;
try {
  await copyFile(join(process.env.LOCALAPPDATA,"Parallax","model.json"),join(dir,"model.json"));
  await writeFile(paper,"封面\f背景\f"+pageText);
  host = await createHost({dataDir:dir, pickFile:async()=>paper});
  record.model = await host.getModelInfo();
  const {conversationId} = await host.open(turn.scope);
  const {resourceId,revision} = await host.pickSource(conversationId);
  const selection = { ...turn.selection, resourceId, revision };
  const questions = [
    {...turn, conversationId, selection},
    {...turn, conversationId, turnId:"t-02", activity:"research",action:"compare",selection,
      text:"我认为只要服务时间缩短，总耗时就一定会缩短。请用一个简短反例检验，限两句话。"},
  ];
  if (record.configured) for (const question of questions) {
    const start = performance.now();
    const result = {events:[],text:"",board:[]};
    const timeout = setTimeout(()=>host.cancel(question.turnId),90000);
    try {
      for await (const e of host.run(question)) {
        if(e.type==="delta") {
          result.firstMs ??= Math.round(performance.now()-start);
          result.text += e.text;
        } else result.events.push(e.type);
        if(e.type==="board") result.board.push(e.markdown);
        if(e.type==="approval") await host.decide(e.requestId,false);
        if(e.type==="end") { result.status=e.status; result.reason=e.reason; }
      }
    } finally { clearTimeout(timeout); }
    record.turns.push(result);
    if(result.status!=="completed") {
      const {readFile} = await import("node:fs/promises");
      const jsonl = await readFile(join(dir,"pi","sessions",conversationId+".jsonl"),"utf8").catch(()=>"");
      record.errorCode = jsonl.match(/errorMessage":"(?:Error: )?(\d{3}|Connection error|Request timed out)/)?.[1] ?? "provider";
      record.diagnostic = jsonl.trim().split("\n").filter(Boolean).map(line=>JSON.parse(line).message)
        .filter(m=>m?.role==="assistant").map(m=>({stop:m.stopReason,tokens:m.usage?.output,
        category:m.errorMessage?.match(/timeout|invalid|rate limit|signature|thinking|ECONNRESET|overloaded|connection|unauthorized|network|fetch failed|aborted|unexpected|terminated|stream|internal_error|\b[45]\d\d\b/gi)}));
      break;
    }
  }
} finally {
  await host?.close();
  await writeFile(join(import.meta.dirname,"../artifacts/live.json"),JSON.stringify(record,null,2));
  await rm(dir,{recursive:true,force:true});
}
