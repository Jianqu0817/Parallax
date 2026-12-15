import {readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync} from "node:fs";
import {join,resolve,basename} from "node:path";
import {tmpdir} from "node:os";
import {createHost} from "../runtime/index.ts";
import assert from "node:assert/strict";
import {startEndpoint} from "./endpoint.mjs";

delete process.env.PARALLAX_API_KEY;

const qa=resolve("artifacts/release-qa/rc1-20261214");
const out=resolve("artifacts/rc2-second");
mkdirSync(out,{recursive:true});
const json=path=>JSON.parse(readFileSync(path,"utf8").replace(/^\uFEFF/,""));
const source=name=>json(join(qa,"evidence",name+".json"));
const baseline=source("papers-benchmark-results").tiers.tier100;
const {questions}=source("qa-ground-truth-20");
const selected=source("real-papers-30-extracted").selected100;
const required=new Set(questions.flatMap(q=>q.requiredArxivIds));
const files=selected.sort((a,b)=>Number(required.has(b.arxivId))-Number(required.has(a.arxivId)))
  .map(p=>join(qa,"papers",basename(p.pdfPath)));
files.push(join(qa,"papers","special","image_only_real_page.pdf"));
const state=join(out,"benchmark-state.json");
const previous=process.argv.includes("--reuse")?json(state):null;
const dataDir=previous?.dataDir??mkdtempSync(join(tmpdir(),"parallax-rc2-"));
if(previous)assert.ok(dataDir.startsWith(join(tmpdir(),"parallax-rc2-")) && existsSync(join(dataDir,"workbench.sqlite")));
const timings=[];
const host=await createHost({dataDir,pickFile:async()=>null,pickPaths:async()=>files,onTiming:sample=>timings.push(sample)});
const scope={kind:"project",id:"rc2-public-benchmark"};
const {conversationId:id}=await host.open(scope,previous?.id);
const start=performance.now();
try{
  const docs=previous?await host.library(id):await host.importSources(id,"files","project");
  const count=docs.reduce((sum,doc)=>sum+doc.pages,0);
  const meta=previous??{dataDir,id,importMs:Math.round(performance.now()-start)};
  if(!previous)writeFileSync(state,JSON.stringify(meta));
  console.log({files:docs.length,count,importMs:meta.importMs});
  assert.equal(docs.length,101);
  assert.equal(count,baseline.totalPages);
  const queries=["哪些方法真正降低了流式视频推理延迟或 KV Cache 显存？","Speculative decoding n-gram batch size 128 speedup",
    "TurboQuant MSE 3-bit Llama-3-8B","PecSched GPU idle rate reservation","Sarathi-Serve work-conserving throughput optimal"];
  const measure=async (query,sources=[])=>{
    const t=performance.now();
    const result=await host.searchSources(id,{query,sources});
    return {ms:Math.round(performance.now()-t),...timings.at(-1),...result,
      evidence:result.evidence.map(e=>({title:docs.find(d=>d.resourceId===e.anchor.resourceId).title,page:e.anchor.page,quote:e.anchor.quote}))};
  };
  const stats=times=>{
    const sorted=times.toSorted((a,b)=>a-b);
    const middle=Math.floor(sorted.length/2);
    return {times,median:(sorted[middle]+sorted[Math.floor((sorted.length-1)/2)])/2,max:Math.max(...times)};
  };
  const report={files:docs.length,count,importMs:meta.importMs,queries,rc1:{},rc2:{},evaluation:[]};
  for(const mode of ["cold","warm"]){
    const runs=[];
    for(const query of queries)runs.push(await measure(query));
    report.rc1[mode]=stats(baseline.searchLatenciesMs[mode]);
    report.rc2[mode]={...stats(runs.map(r=>r.ms)),runs};
    console.log(mode,report.rc2[mode].times);
  }
  for(const q of questions){
    const refs=docs.filter(d=>q.namedSources.some(ns=>d.title.includes(ns))).map(({resourceId,revision})=>({resourceId,revision}));
    const r=await measure(q.query,refs);
    const requiredCovered=q.requiredArxivIds.every(arxiv=>r.evidence.some(e=>e.title.includes(arxiv)));
    const pageHit=r.evidence.some(e=>q.requiredArxivIds.some(a=>e.title.includes(a)) && q.expectedPages.includes(e.page));
    const old=baseline.retrievalEval20.find(item=>item.id===q.id);
    report.evaluation.push({id:q.id,query:q.query,named:refs.length,rc1Ms:old.searchMs,requiredCovered,pageHit,...r});
    console.log(q.id,r.ms,r.evidence.map(e=>e.page).join(","),requiredCovered,pageHit);
  }
  const pairs=report.evaluation.filter(r=>r.named===2);
  report.dual=stats(pairs.map(r=>r.ms));
  report.dualBefore=stats(pairs.map(r=>r.rc1Ms));
  const endpoint=await startEndpoint(({request,text,tool,end})=>{
    const last=request.messages.at(-1);
    const body=typeof last.content==="string"?last.content:JSON.stringify(last.content);
    if(last.role==="user" && body.includes("我刚才那句话")){
      return tool("search_sources",{query:"PolyKV int8 TurboQuant 3-bit"});
    }
    text("已核对。");end();
  });
  report.loopback=[];
  try{
    await host.saveModelSettings({api:"openai-completions",baseUrl:endpoint.baseUrl,model:"parallax-test"});
    const reopened=await host.open(scope);
    assert.equal((await host.library(reopened.conversationId)).length,101);
    for(const i of [0,1,4,5,6,7,8,9,16]){
      const {conversationId}=await host.open(scope);
      const q=questions[i];
      const dual=q.namedSources.length===2;
      const sources=dual?docs.filter(d=>q.namedSources.some(ns=>d.title.includes(ns)))
        .map(({resourceId,revision})=>({resourceId,revision})):undefined;
      const offset=timings.length;
      const events=await Array.fromAsync(host.run({conversationId,scope,turnId:conversationId+q.id,
        text:q.query,activity:"read",action:dual?"compare":"ask",intent:"direct",sources}));
      assert.equal(events.at(-1).status,"completed");
      const evidence=events.filter(e=>e.type==="source").map(({anchor})=>({
        title:docs.find(d=>d.resourceId===anchor.resourceId).title,page:anchor.page,quote:anchor.quote
      }));
      const wire=endpoint.requests.at(-1).messages;
      const {content}=wire.at(-1);
      const input=typeof content==="string"?content:content.map(item=>item.text).join("\n");
      for(const e of evidence)assert.ok(input.includes(JSON.stringify(e.quote)));
      if(dual)assert.doesNotMatch(wire[0].content,/首步 challenge|判别实验/);
      report.loopback.push({id:q.id,manualSources:sources?.length??0,timing:timings.slice(offset),evidence});
      console.log("Pi loopback",q.id,evidence.map(e=>e.page),timings.slice(offset));
      assert.ok(timings.slice(offset).some(sample=>sample.rankMs!==undefined));
      if(i===16)assert.equal(evidence.length,0);
      else assert.ok(q.requiredArxivIds.every(arxiv=>evidence.some(e=>e.title.includes(arxiv))));
    }
    const transcript=readFileSync("artifacts/release-qa/rc2-20261215-0946/plan2-teaching/transcripts.jsonl","utf8")
      .trim().split(/\r?\n/).map(line=>JSON.parse(line));
    const poly=docs.find(d=>d.title.includes("2604.24971"));
    const sources=[{resourceId:poly.resourceId,revision:poly.revision}];
    const {conversationId}=await host.open(scope);
    for(const n of [1,2]){
      const original=transcript.find(t=>t.turnId.startsWith("S4-t"+n+"-"));
      const events=await Array.fromAsync(host.run({conversationId,scope,turnId:conversationId+"S4-"+n,
        text:original.userText,activity:"teach_back",action:n===1?"ask":"compare",ownReasoning:"shared",
        helpCeiling:n===1?undefined:4,sources}));
      assert.equal(events.at(-1).status,"completed");
      const evidence=events.filter(e=>e.type==="source").map(e=>e.anchor);
      const current=JSON.stringify(endpoint.requests.at(-1).messages.at(-1));
      report.loopback.push({id:original.turnId,manualSources:1,evidence});
      console.log(original.turnId,evidence.map(e=>e.page));
      if(n===2){
        assert.match(current,/single compressed cache \(K at int8, V at TurboQuant MSE 3-bit\)/);
        assert.ok(evidence.some(e=>e.quote.replace(/\s+/g," ").includes("single compressed cache (K at int8, V at TurboQuant MSE 3-bit)")));
      }
    }
    for(const scope of [{kind:"free"},{kind:"project",id:"no-grant"}]){
      const other=(await host.open(scope)).conversationId;
      assert.equal((await host.library(other)).length,0);
    }
  }finally{await endpoint.close();}
  writeFileSync(join(out,"papers.json"),JSON.stringify(report,null,2));
  const quotes=id=>report.loopback.find(r=>r.id===id).evidence.filter(e=>e.page===3).map(e=>e.quote);
  assert.ok(quotes("Q02").some(text=>/Dmse ≤\s*√3π\s*2 · 1\s*4b[^]*At b = 3, Dmse ≈ 0\.03/.test(text)));
  assert.ok(quotes("Q05").some(text=>/Table 1\.[^]*AS-20K[^]*AudioMAE[^]*kr A I V[^]*\n0\.6 35\.5 /.test(text)));
  assert.ok(quotes("Q05").some(text=>/Table 2\.[^]*Mel-spectrogram[^]*Dataset N[^]*ESC-50 256 /.test(text)));
}finally{await host.close();}
