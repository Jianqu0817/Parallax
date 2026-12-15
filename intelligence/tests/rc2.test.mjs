import { test } from "node:test";
import assert from "node:assert/strict";
import { retrieve, buildCard, verifyCard } from "../index.ts";
import { memoryMarkdown } from "../memory.ts";

const ref = {resourceId:"first", revision:"1"};
const other = {resourceId:"second", revision:"1"};
const first = { ...ref, title:"Signal", page:2, text:"Latency excludes queueing on GPU A." };
const second = { ...other,title:"Beacon",page:5,text:"Latency includes queueing on GPU B." };
export const pair = {
  query:"比较 Signal 与 Beacon 的延迟和吞吐量", sources:[ref,other],
  blocks:[
    ...Array.from({length:8},(_,i)=>({...first,page:i+2,lexicalScore:1,semanticScore:0.9,
      text:"Throughput " + (i+1) + " per second. " + first.text})),
    {...second,page:1,text:"Abstract: latency and throughput.",lexicalScore:1,semanticScore:0.96},
    second,
    {...second,page:6,text:"Throughput was measured with a batch size of 8."},
  ],
};

test("双文：强摘要不挤掉另一篇的正文和条件；少一篇直接报缺",()=>{
  const result = retrieve(pair);
  const selected = result.evidence.filter(e=>e.anchor.resourceId===other.resourceId);
  assert.deepEqual(selected.filter(e=>e.kind==="body").map(e=>e.anchor.page).sort(),[5,6]);
  assert.deepEqual(retrieve({...pair,blocks:pair.blocks.toReversed()}),result);
  const without = blocks => retrieve({...pair,blocks});
  assert.equal(without([first, pair.blocks[8]]).gaps[0].resourceId,other.resourceId);
  assert.equal(without([first]).gaps[0].resourceId,other.resourceId);
});
test("全库：术语不在原文，不能把同形泛词当证据；有明确新文再召回",()=>{
  const query = "查找关于光子晶体（Photonic Crystal）的延迟、阈值和实验数据";
  const noise = {...first,text:"Latency threshold for crystal growth.",lexicalScore:.8,semanticScore:.8};
  const missed = retrieve({query,sources:[],blocks:[noise]});
  assert.equal(missed.evidence.length,0);
  assert.ok(missed.limitations.length);
  const actual = {...second,text:"Photonic crystal response latency measured at 300 K."};
  assert.deepEqual(retrieve({query,sources:[],blocks:[noise,actual]}).evidence.map(e=>e.anchor.quote),[actual.text]);
  const translated = {...second,text:"本表只测服务时间，不含排队。"};
  assert.equal(retrieve({query:"service time",sources:[],blocks:[translated]}).evidence[0].anchor.quote,translated.text);
});
test("核验以原文、页码、版本和正文为准，不以深读次数推断",()=>{
  const source = {...ref,pages:4,title:"Signal"};
  const abstract = {...first,page:1,text:"Abstract: Faster response."};
  const blocks = [first,abstract,{...first,page:3,text:"Limitations\nOnly a single workload."}];
  const initial = buildCard({source,blocks,depth:"initial"});
  const card = buildCard({source,blocks,depth:"deep"});
  assert.notEqual(initial.summary,card.summary);
  assert.match(card.summary,/正文 2 页/);
  assert.equal(verifyCard(card,blocks).verified,true);
  assert.equal(verifyCard(card,blocks.filter(page=>page.page!==2)).verified,false);
  assert.equal(verifyCard(card,blocks.map(page=>({...page,revision:"next"}))).verified,false);
  assert.equal(verifyCard(card,[{...first,text:"Altered."},...blocks.slice(1)]).verified,false);
  const only = buildCard({source,blocks:[abstract],depth:"deep"});
  assert.equal(verifyCard(only,[abstract]).verified,false);
  assert.equal(verifyCard({...card,evidence:[]},blocks).verified,false);
});
test("授权范围内还原原话、反证、修订理由和现行判断；撤销后不再导出相关内容",()=>{
  const entry = {id:"a",conversationId:"c",kind:"idea",at:1000,author:"我",sourceId:"s",turnId:"t1",
    status:"superseded",text:"更准就一定多交付。",quote:"更准就一定多交付。"};
  const revision = {...entry,id:"b",turnId:"t3",at:3000,supersedes:"a",status:"current",
    text:"要看排序是否改变。",quote:"要看排序是否改变。",conditions:"只依赖名次",revisionReason:"出现了同序反例"};
  const counter = {...entry,id:"c",turnId:"t2",at:2000,counters:"a",status:"current",quote:"排序未变，仍交付两次。"};
  const meta = {project:"推理系统",question:"如何验收？"};
  const markdown = memoryMarkdown(revision,[entry,counter,revision],meta);
  for (const content of [...Object.values(meta),entry.quote,counter.quote,revision.text,revision.conditions,revision.revisionReason]) {
    assert.ok(markdown.includes(content));
  }
  const isolated = memoryMarkdown(revision,[revision,{...entry,status:"withdrawn"}],meta);
  assert.ok(!isolated.includes(entry.quote) && !isolated.includes(counter.quote));
  assert.equal(memoryMarkdown({...revision,status:"unsupported"},[entry],meta),"");
  const old = memoryMarkdown(entry,[entry],meta);
  assert.ok(!old.includes(revision.text) && !old.includes("## 现行表述"));
  assert.ok(memoryMarkdown(entry,[entry,revision],meta).includes(revision.revisionReason));
});
