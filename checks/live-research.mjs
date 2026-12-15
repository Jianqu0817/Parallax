// Explicit integration check: synthetic papers, approved fixed replay, actual isolated review and later recall.
import {mkdtemp,copyFile,readFile,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as pause} from "node:timers/promises";
import {createHost} from "../dist/v0.5/resources/app/host.mjs";
import {comparison} from "../contracts/v02.examples.ts";
if (!process.env.PARALLAX_API_KEY) throw Error("请配置主模型");
const dataDir=await mkdtemp(join(tmpdir(),"px-actual-"));
const files=comparison.blocks.map(b=>join(dataDir,b.title+".txt"));
const options={dataDir,pickFile:async()=>null,pickPaths:async()=>files};
const scope={kind:"project",id:"测量条件"};
const result={};
let host;
try{
  await copyFile(join(process.env.LOCALAPPDATA,"Parallax","model.json"),join(dataDir,"model.json"));
  for(const [i,b] of comparison.blocks.entries())await writeFile(files[i],"引言\f".repeat(b.page-1)+b.text);
  host=await createHost(options);
  result.model=await host.getModelInfo();
  const {conversationId:id}=await host.open(scope);
  const docs=await host.importSources(id,"files");
  const original="预测精度提高，按时交付数一定增加。";
  const {id:questionId}=await host.saveQuestion(id,original);
  const save=async item=>(await host.updateMemory(id,{type:"save",item:{...item,questionId}})).items[0];
  const idea=await save({kind:"idea",text:original});
  const job=await host.startResearch(id,{questionId,scope:"核对 Alpha 和 Beta 的端到端延迟与排队口径，单独做排序不变的合成反例。",
    sources:docs,experiment:"rank-always",review:true});
  async function wait(){
    const until=Date.now()+120000;
    while(Date.now()<until){
      const task=(await host.research(id)).tasks.find(t=>t.id===job.id);
      if(task.status!=="running")return task;
      await pause(600);
    }
    return host.controlResearch(id,job.id,{type:"pause"});
  }
  let task=await wait();
  if(task.status==="waiting") {
    await host.controlResearch(id,job.id,{type:"approve"});
    task=await wait();
  }
  result.task=task;
  if(!task.artifact)throw Error("缺实验产物");
  const counter=await save({kind:"observation",taskId:job.id,text:task.observation,counters:idea.id});
  const revised=await save({kind:"idea",text:"误差减小必须先改变决策，才可能增加交付。",supersedes:idea.id,supports:counter.id});
  await save({kind:"idea",text:"还要对准入阈值变化另做对照。",supports:revised.id});
  await host.close();
  host=await createHost(options);
  const {conversationId}=await host.open(scope);
  const question={turnId:"revisit",conversationId,scope,text:"我原来为什么放弃这个猜想？有哪些新依据或待做的核查？简短回答。",activity:"discuss",action:"ask",recall:{questionId,history:true}};
  const start=performance.now();
  const timer=setTimeout(()=>host.cancel("revisit"),90000);
  result.answer="";
  try{
    for await(const event of host.run(question)){
      if(event.type==="delta"){result.firstReplyMs??=Math.round(performance.now()-start);result.answer+=event.text;}
      if(event.type==="end")result.status=event.status;
      if(event.type==="approval")await host.decide(event.requestId,false);
    }
  }finally{clearTimeout(timer);}
  const entries=(await readFile(join(dataDir,"pi","sessions",conversationId+".jsonl"),"utf8")).trim().split("\n");
  result.inputTokens=entries.map(line=>JSON.parse(line).message).findLast(msg=>msg?.role==="assistant")?.usage?.input;
}catch{result.incomplete=true;}
finally{
  await host?.close();
  await writeFile(join(import.meta.dirname,"../artifacts/live-research.json"),JSON.stringify(result,null,2));
  await rm(dataDir,{recursive:true,force:true});
}
