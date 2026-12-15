// Recheck the independent reviewer only. Never submit an existing experiment again.
import {readFile, writeFile, mkdtemp, rm, copyFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createHost} from "../runtime/index.ts";
import {comparison} from "../contracts/v02.examples.ts";
const dataDir=await mkdtemp(join(tmpdir(),"px-review-"));
const files=comparison.blocks.map(b=>join(dataDir,b.title+".txt"));
const report={};
let host;
try {
  await copyFile(join(process.env.LOCALAPPDATA,"Parallax","model.json"),join(dataDir,"model.json"));
  for(const [i,b] of comparison.blocks.entries())await writeFile(files[i],"Introduction\f".repeat(b.page-1)+b.text);
  host=await createHost({dataDir,pickFile:async()=>null,pickPaths:async()=>files});
  const {conversationId:id}=await host.open({kind:"free"});
  const sources=await host.importSources(id,"files");
  const q=await host.saveQuestion(id,"预测精度提高，按时交付数一定增加。");
  await host.startResearch(id,{questionId:q.id,scope:"核对 Alpha 和 Beta 的端到端延迟与排队口径，单独做排序不变的合成反例。",sources,review:true});
  const until=Date.now()+180000;
  do{
    await new Promise(resolve=>setTimeout(resolve,600));
    report.task=(await host.research(id)).tasks[0];
  }while(report.task.status==="running" && Date.now()<until);
}catch{report.error="未完成";}
finally {
  await host?.close();
  await writeFile(join(import.meta.dirname,"../artifacts/live-review.json"),JSON.stringify(report,null,2));
  await rm(dataDir,{recursive:true,force:true});
}
