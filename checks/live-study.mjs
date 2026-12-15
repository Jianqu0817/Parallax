// Manual only: synthetic paired papers, teach-back and isolated assessment.
import { copyFile, mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHost } from "../dist/v0.3/resources/app/host.mjs";
import { comparison } from "../contracts/v02.examples.ts";
import { turn } from "../contracts/examples.ts";

if (!process.env.PARALLAX_API_KEY) throw Error("请配置模型");
const dir=await mkdtemp(join(tmpdir(),"parallax-study-"));
const papers=join(dir,"papers");
const record={};
let host;
try {
  await mkdir(papers);
  for (const b of comparison.blocks) await writeFile(join(papers,b.title+".txt"),"Introduction\f".repeat(b.page-1)+b.text);
  await copyFile(join(process.env.LOCALAPPDATA,"Parallax","model.json"),join(dir,"model.json"));
  host=await createHost({dataDir:dir,pickFile:async()=>null,pickPaths:async()=>[papers]});
  record.model=await host.getModelInfo();
  const {conversationId:id}=await host.open(turn.scope);
  const sources=(await host.importSources(id,"directory")).map(({resourceId,revision})=>({resourceId,revision}));
  const run=async (turnId,activity,text,params)=>{
    const start=performance.now();
    const result={pages:[],answer:""};
    const timeout=setTimeout(()=>host.cancel(turnId),90000);
    try{
      for await(const ev of host.run({turnId,conversationId:id,scope:turn.scope,action:"ask",activity,text,...params})){
        if(ev.type==="source")result.pages.push(ev.anchor.page);
        if(ev.type==="delta"){result.firstReplyMs??=Math.round(performance.now()-start);result.answer+=ev.text;}
        if(ev.type==="approval")await host.decide(ev.requestId,false);
        if(ev.type==="end")result.status=ev.status;
      }
      const transcript=await readFile(join(dir,"pi","sessions",id+".jsonl"),"utf8");
      const last=transcript.trim().split("\n").map(line=>JSON.parse(line).message).findLast(m=>m?.role==="assistant");
      if(last?.usage) result.usage={input:last.usage.input,cacheRead:last.usage.cacheRead,output:last.usage.output};
      return result;
    }finally{clearTimeout(timeout);}
  };
  record.search=await run("query","read","Alpha 和 Beta 谁更快？哪些方法降低了端到端延迟？只写比较结论和出处。",{sources});
  if(record.search.status==="completed"){
    record.teaching=await run("explain","teach_back","串行请求排队4秒，服务6秒，所以端到端耗时为10秒。只报告服务时间会漏掉排队的4秒。",{ownReasoning:"shared"});
    if(record.teaching.status==="completed"){
      await host.assess({conversationId:id,turnId:"explain",goal:"区分排队、服务和端到端时间并解释关系",task:"串行请求，排队4秒，服务6秒",hints:"未提供任何提示",ability:"explain"});
      record.evidence=await host.abilities(id);
    }
  }
}catch{record.error="未完成";}finally{
  await host?.close();
  await writeFile(join(import.meta.dirname,"../artifacts/live-study.json"),JSON.stringify(record,null,2));
  await rm(dir,{recursive:true,force:true});
}
