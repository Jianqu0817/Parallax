import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile,readFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createServer} from "node:http";
import {once} from "node:events";
import {startEndpoint} from "./endpoint.mjs";
import {turn} from "../contracts/examples.ts";
import {comparison} from "../contracts/v02.examples.ts";
import {createHost} from "../runtime/index.ts";
import {modelFailure} from "../runtime/pi.ts";

delete process.env.PARALLAX_API_KEY;
async function fixture(t,reply){
  const dataDir=await mkdtemp(join(tmpdir(),"px-rc2-test-"));
  const endpoint=await startEndpoint(reply);
  const picks=[], timings=[];
  const options={dataDir,pickFile:async()=>null,pickPaths:async()=>picks,pickDirectory:async()=>dataDir,
    onTiming:sample=>timings.push(sample)};
  let host=await createHost(options);
  t.after(async()=>{await host.close();await endpoint.close();await rm(dataDir,{recursive:true,force:true});});
  await host.saveModelSettings({api:"openai-completions",baseUrl:endpoint.baseUrl,model:"parallax-test"});
  const {id}=await host.changeSpace({type:"create",kind:"project",name:"调度"});
  const scope={kind:"project",id};
  const {conversationId}=await host.open(scope);
  const ask=(turnId,text,extra={})=>host.run({...turn,turnId,text,scope,conversationId,selection:undefined,...extra});
  return {host,dataDir,id,conversationId,scope,picks,timings,ask,requests:endpoint.requests,
    async restart(){await host.close();host=await createHost(options);return host;}};
}

test("空间与手稿：切换、立即退出、失败回滚、修订链与项目授权隔离",async t=>{
  const f=await fixture(t);
  const {conversationId:a,scope,id}=f;
  let host=f.host;
  for(const block of comparison.blocks){
    const path=join(f.dataDir,block.title+".md");
    await writeFile(path,"Introduction\f".repeat(block.page-1)+block.text);
    f.picks.push(path);
  }
  const [alpha,beta]=await host.importSources(a,"files","project");
  f.picks.splice(1);
  const [local]=await host.importSources(a,"files");
  const anchor={resourceId:alpha.resourceId,revision:alpha.revision,page:3,quote:comparison.blocks[0].text};
  assert.equal((await host.findInSource(a,alpha,"Queueing")).hits[0].page,3);
  const snapshot={source:{resourceId:alpha.resourceId,revision:alpha.revision,title:alpha.title,pages:alpha.pages},
    currentPage:3,draftText:"尚未发出",helpCeiling:3,
    localNotes:[{id:"n",text:"注意服务时间",createdAt:1,...anchor},{id:"n2",text:"另记",createdAt:2}],
    dialecticaItems:[{id:"d",originalClaim:"时间必降",relatedAnchor:anchor,createdAt:2,
      aiJudgment:"不一定",consensus:[],disputedPremises:[],supportingEvidence:[],opposingEvidence:[],
      verificationQuestions:[],status:"revised",revisions:[{text:"只看服务时间",note:"不含排队",at:3}]}]};
  await host.saveWorkspace(a,snapshot);
  const b=(await host.open(scope)).conversationId;
  assert.deepEqual(await host.loadWorkspace(b),{});
  assert.deepEqual((await host.library(b)).map(d=>d.grant),["project","project"]);
  await assert.rejects(host.readPage(local.resourceId,local.revision,3));
  await host.saveWorkspace(b,{draftText:"另一会话"});
  await host.changeSpace({type:"rename",id,name:"排队调度"});
  await host.changeSpace({type:"archive",id});
  assert.equal(host.recent().length,0);
  await assert.rejects(host.open(scope,a),/归档/);
  await host.changeSpace({type:"restore",id});
  await host.open(scope,a);
  const cyclic={};cyclic.self=cyclic;
  await assert.rejects(host.saveWorkspace(a,{draftText:"破损",localNotes:[cyclic]}));
  assert.deepEqual(await host.loadWorkspace(a),snapshot);
  await host.saveWorkspace(a,{draftText:"退出前最后一句"});
  host=await f.restart();
  assert.equal(host.recent()[0].conversationId,a);
  assert.equal((await host.listSpaces())[0].name,"排队调度");
  assert.equal((await host.open(scope,a)).history.length,0);
  assert.deepEqual(await host.loadWorkspace(a),{...snapshot,draftText:"退出前最后一句"});
  assert.equal((await host.loadWorkspace(b)).draftText,"另一会话");
  assert.deepEqual((await host.memory(a)).items,[]);
  assert.equal(f.requests.length,0);
  for(const isolate of [{kind:"free"},{kind:"project",id:"other"}]){
    const {conversationId:c}=await host.open(isolate);
    assert.deepEqual(await host.library(c),[]);
    assert.deepEqual(await host.loadWorkspace(c),{});
    await assert.rejects(host.open(isolate,a));
    await assert.rejects(host.readPage(anchor.resourceId,anchor.revision,3));
    await assert.rejects(host.pageView(c,anchor));
    assert.equal((await host.searchSources(c,{query:"Alpha",sources:[alpha]})).evidence.length,0);
  }
  await host.open(scope,b);
  assert.equal(await host.readPage(anchor.resourceId,anchor.revision,3),anchor.quote);
  const ask=async (turnId,text,extra={})=>Array.fromAsync(f.ask(turnId,text,{conversationId:b,...extra}));
  const pair=await ask("pair","Alpha 和 Beta 谁更快？哪些降低了端到端延迟？");
  assert.deepEqual(new Set(pair.filter(e=>e.type==="source").map(e=>e.anchor.resourceId)),new Set([alpha.resourceId,beta.resourceId]));
  assert.equal(pair.at(-1).status,"completed");
  assert.doesNotMatch(JSON.stringify(f.requests),/退出前最后一句|注意服务时间|时间必降/);
  await ask("chat","你好");
  assert.ok(!JSON.stringify(f.requests.at(-1)).includes(anchor.quote));
  await ask("skip","论文 Alpha 有多快？",{sources:[]});
  assert.equal(f.timings.filter(s=>s.rankMs!==undefined && s.candidates>0).length,1);
  await assert.rejects(host.paperCard(b,alpha,"verify"),/深读/);
  await host.paperCard(b,alpha,"deep");
  assert.equal((await host.library(b)).find(d=>d.resourceId===alpha.resourceId).stage,"deep");
  const checked=await host.paperCard(b,alpha,"verify");
  assert.match(checked.limitations.join(""),/已逐条/);
  assert.equal((await host.library(a)).find(d=>d.resourceId===alpha.resourceId).stage,"verified");
  await host.revokeSource(b,alpha.resourceId);
  await ask("revoked","资料库里的 Alpha 呢？");
  assert.ok(!JSON.stringify(f.requests.at(-1)).includes(anchor.quote));
  await assert.rejects(host.readPage(anchor.resourceId,anchor.revision,3));
  assert.equal((await host.searchSources(b,{query:"Alpha",sources:[alpha]})).evidence.length,0);
  assert.equal((await host.importSources(b,"refresh")).length,0);
  assert.equal((await host.library(b)).length,1);
});

test("材料比较不冒充学生判断，改口和低上限按当轮生效，空记忆不等于关闭",async t=>{
  const f=await fixture(t);
  const ask=async (turnId,text,extra={})=>{
    const events=await Array.fromAsync(f.ask(turnId,text,extra));
    assert.equal(events.at(-1).status,"completed");
    const {messages}=f.requests.at(-1);
    return {system:messages.find(m=>m.role==="system").content,user:JSON.stringify(messages.at(-1))};
  };
  const other=(await f.host.open({kind:"free"})).conversationId;
  await f.host.updateMemory(other,{type:"save",item:{kind:"idea",text:"私有对照内容 MAE-331"}});
  await f.host.saveWorkspace(f.conversationId,{draftText:"未发草稿 X-92"});
  await f.host.updateMemory(f.conversationId,{type:"setRange",range:{mode:"isolated"}});
  await assert.rejects(Array.fromAsync(f.ask("quiet","静读",{action:"observe"})));
  assert.equal(f.requests.length,0);
  const empty=await ask("recall","我之前留下什么判断？",{recall:{history:true}});
  assert.match(empty.user,/本轮未找到可引用的历史记忆/);
  assert.match(empty.system,/不推断功能关闭/);
  assert.doesNotMatch(empty.user,/MAE-331|X-92/);
  const dual=await ask("dual","这两篇用的是同一个基线吗？",{action:"compare",sources:comparison.sources,intent:"direct"});
  assert.match(dual.system,/比较材料/);
  assert.doesNotMatch(dual.system+dual.user,/首步 challenge|辨析我的判断|我的判断：|判别实验/);
  const review=await ask("review","误差下降就一定交付更多。",{action:"compare",activity:"debate"});
  assert.match(review.system,/保留学生原话/);
  assert.match(review.system,/保留异议/);
  const hint=await ask("hint","只给我一条线索。",{helpCeiling:3,intent:"direct",activity:"socratic"});
  assert.match(hint.system,/L3.*一条.*线索.*不给完整答案/);
  assert.doesNotMatch(hint.system,/直接回答当前问题|先给关键区别/);
  const listen=await ask("listen","先听我说完。",{helpCeiling:0,action:"compare"});
  assert.match(listen.system,/L0.*只倾听/);
  assert.doesNotMatch(listen.system,/先给关键区别|判别实验/);
  const direct=await ask("direct","现在直接讲。",{intent:"direct",activity:"research",ownReasoning:"shared"});
  assert.match(direct.system,/直接回答当前问题/);
  assert.doesNotMatch(direct.system,/首步 challenge|先听学生/);
});

test("对话连续性与话题切换：提供当前授权来源线索，按需用工具重查原文，严守新选区、禁检、换版、撤权与隔离边界",async t=>{
  let docAlpha;
  let betaDoc;
  let nextDoc;
  const f=await fixture(t,({request,count,tool,text,end})=>{
    const last=request.messages.at(-1);
    const body=typeof last.content==="string"?last.content:JSON.stringify(last.content);
    if(last.role==="user" && /刚才那句话/.test(body) && !/先放一边|换个问题/.test(body)){
      const target=nextDoc && body.includes(nextDoc.revision) ? nextDoc : docAlpha;
      return tool("search_sources",{query:"service time queueing",resourceId:target.resourceId});
    }
    text("已核对。"+count);end();
  });
  const path=join(f.dataDir,"Alpha.md");
  const betaPath=join(f.dataDir,"Beta.md");
  await writeFile(path,"Introduction\f"+comparison.blocks[0].text);
  await writeFile(betaPath,"Introduction\f"+comparison.blocks[1].text);
  f.picks.push(path);
  [docAlpha]=await f.host.importSources(f.conversationId,"files");
  f.picks.splice(0,1,betaPath);
  [betaDoc]=await f.host.importSources(f.conversationId,"files");

  const prior="我的说法是 Alpha service time includes queueing。你怎么看？";
  const ask=async (id,text,extra={})=>{
    const events=await Array.fromAsync(f.ask(id,text,extra));
    assert.equal(events.at(-1).status,"completed");
    const reqs=f.requests;
    const lastUserReq=[...reqs].reverse().find(r=>r.messages.at(-1).role==="user");
    return {events, req:reqs.at(-1), messages:JSON.stringify(reqs.at(-1).messages), lastUser:JSON.stringify(lastUserReq.messages.at(-1))};
  };

  // 1. Direct follow-up, no-"我" paraphrase, and split-sentence paraphrase all have prior utterance + active source provenance + verification tools.
  for(const [id,follow] of [
    ["follow-direct","我刚才那句话，具体哪里错了？"],
    ["follow-no-wo","刚才那句话具体哪里错了？"],
    ["follow-split","我刚才那句话。具体哪里错了？"],
  ]){
    const r0=await ask(id+"-prior",prior,{sources:[docAlpha]});
    assert.match(r0.lastUser,/excludes queueing/);
    const r1=await ask(id,follow);
    assert.ok(r1.messages.includes(prior));
    assert.match(r1.messages,/上一轮涉及的当前授权资料.*Alpha\.md/);
    assert.deepEqual(r1.req.tools.map(t=>t.function.name).sort(),[
      "board", "download_pdf", "list_sources", "math_check", "open_document",
      "organize_spaces", "parallel_review", "read_card", "read_page", "read_web",
      "refresh_library", "research_desk", "save_note", "search_sources", "study_memory",
      "study_notebook", "study_route", "update_paper_card", "web_search", "workspace_jobs"
    ]);
    assert.ok(r1.events.some(e=>e.type==="source" && e.anchor.resourceId===docAlpha.resourceId && e.anchor.quote.includes("excludes queueing")));
  }

  // 2. Topic switch: opposite intent does NOT carry Alpha.md passages into the new question's pre-search.
  await ask("before-switch",prior,{sources:[docAlpha]});
  const switched=await ask("switch","先不讨论我刚才说的，换个问题，吞吐和延迟怎么换算？");
  assert.doesNotMatch(switched.lastUser,/GPU A|excludes queueing/);
  assert.ok(!switched.lastUser.includes(prior));
  assert.ok(!switched.events.some(e=>e.type==="source"));

  // 3. Two-paper ambiguity: after comparing two papers, provenance exposes BOTH without guessing one.
  await ask("compare-both","比较 Alpha 和 Beta 的延迟",{sources:[docAlpha,betaDoc]});
  const ambig=await ask("ambig-follow","那篇论文的硬件是什么？");
  assert.match(ambig.lastUser,/Alpha\.md/);
  assert.match(ambig.lastUser,/Beta\.md/);

  // 4. Cross-discipline natural dialogue continuity & topic switch (no papers required).
  const econ=await f.host.open({kind:"free"});
  const econAsk=async (id,text)=>Array.fromAsync(f.host.run({...turn,conversationId:econ.conversationId,scope:{kind:"free"},turnId:id,text,selection:undefined}));
  await econAsk("econ-1","我认为地铁票涨价一定增加总收入。");
  await econAsk("econ-2","刚才那个推断漏了什么前提？");
  const econMessages=JSON.stringify(f.requests.at(-1).messages);
  assert.ok(econMessages.includes("地铁票涨价一定增加总收入"));
  assert.ok(!f.requests.at(-1).tools.some(t=>["read_card","search_sources","read_page"].includes(t.function.name)));
  await econAsk("econ-3","先不讨论票价了，换个问题，机会成本是什么？");
  assert.ok(JSON.stringify(f.requests.at(-1).messages.at(-1)).includes("机会成本"));

  // 5. Security & override boundaries: new selection, retrieval disabled, refresh, revocation, and isolation.
  await ask("before-sel",prior,{sources:[docAlpha]});
  const selAnchor={resourceId:betaDoc.resourceId,revision:betaDoc.revision,page:2,quote:comparison.blocks[1].text};
  const withSel=await ask("new-sel","刚才那句话和这段有关吗？",{selection:selAnchor});
  assert.doesNotMatch(withSel.lastUser,/上一轮涉及的当前授权资料/);
  assert.match(withSel.lastUser,/所选原文.*Beta\.md/);
  assert.match(withSel.messages,/不在本轮授权范围内/);

  await ask("before-optout",prior,{sources:[docAlpha]});
  const optout=await ask("optout","我刚才那句话，对照原文哪里错了？",{sources:[]});
  assert.match(optout.lastUser,/本轮已关闭资料库检索/);
  assert.doesNotMatch(optout.lastUser,/上一轮涉及的当前授权资料|excludes queueing/);
  assert.ok(!optout.req.tools.some(t=>["read_card","search_sources","read_page"].includes(t.function.name)));

  await ask("before-update",prior,{sources:[docAlpha]});
  await writeFile(path,"Introduction\fService time excludes queueing on system B.");
  [nextDoc]=await f.host.importSources(f.conversationId,"refresh");
  const afterUpdate=await ask("after-update","请核对我刚才那句话里的错误。",{sources:[nextDoc]});
  assert.doesNotMatch(afterUpdate.lastUser,/GPU A/);
  assert.match(afterUpdate.lastUser,/已更新为新版本/);
  assert.ok(afterUpdate.events.some(e=>e.type==="source" && e.anchor.revision===nextDoc.revision && e.anchor.quote.includes("system B")));

  await ask("before-withdrawal",prior,{sources:[nextDoc]});
  await f.host.revokeSource(f.conversationId,nextDoc.resourceId);
  const afterRevoke=await ask("after-withdrawal","请核对我刚才那句话里的错误。",{sources:[nextDoc]});
  assert.doesNotMatch(afterRevoke.lastUser,/system B/);
  assert.match(afterRevoke.lastUser,/未获授权或已撤权/);
  assert.ok(!afterRevoke.req.tools.some(t=>["read_card","search_sources","read_page"].includes(t.function.name)));
});

test("记忆：学习经历独立保存、可读改判、同项目迁回原归属、不跨隔离范围",async t=>{
  const {host,scope,conversationId:a,dataDir}=await fixture(t);
  const {id:questionId}=await host.saveQuestion(a,"时间口径是什么？");
  const save=async item=>(await host.updateMemory(a,{type:"save",item})).items[0];
  const old=await save({kind:"idea",text:"总时间肯定更短",questionId});
  await save({kind:"idea",text:"排队不变才更短",questionId,supersedes:old.id,revisionReason:"发现缺少条件"});
  await save({kind:"episode",text:"下次从表注继续"});
  await host.updateMemory(a,{type:"export"});
  const summary=await readFile(join(dataDir,"记忆与修订.md"),"utf8");
  for(const phrase of ["调度","时间口径是什么","总时间肯定更短","排队不变才更短","发现缺少条件","下次从表注继续"])assert.ok(summary.includes(phrase));
  const folder=join(dataDir,"视差手稿","记忆");
  assert.match(await readFile(join(folder,"目录-"+a+".md"),"utf8"),/调度 · 时间口径是什么/);
  await rename(join(folder,a),join(folder,"临时移出"));
  const {conversationId:b}=await host.open(scope);
  assert.equal((await host.updateMemory(b,{type:"rebuild"})).items.length,0);
  const result=await host.updateMemory(b,{type:"import"});
  assert.equal(result.items.length,3);
  assert.ok(result.items.every(it=>it.conversationId===a));
  await host.updateMemory(b,{type:"setRange",range:{mode:"isolated"}});
  await assert.rejects(host.updateMemory(b,{type:"import"}),/同项目/);
  const {conversationId:c}=await host.open({kind:"free"});
  await assert.rejects(host.updateMemory(c,{type:"import"}),/同项目/);
});

test("教师已给答案与板书独立送评，不泄露其他课堂内容",async t=>{
  const sentence="服务时间不包括排队时间。";
  const f=await fixture(t,({count,tool,text,end})=>{
    if(count===1)return tool("board",{blockId:"latency",markdown:sentence});
    text(count===2?sentence+"另一段无关内容。":count===3?"课堂追问":"需要独立举例");end();
  });
  await Array.fromAsync(f.ask("hint","给我一点提示",{customInstruction:"课堂秘密"}));
  await Array.fromAsync(f.ask("other","稍等一下"));
  await Array.fromAsync(f.ask("student",sentence));
  await f.host.assess({conversationId:f.conversationId,turnId:"student",goal:"区分计时口径"});
  const review=f.requests.at(-1);
  assert.equal(review.tools?.length??0,0);
  const input=JSON.stringify(review.messages.at(-1));
  const evidence=JSON.parse(review.messages.at(-1).content[0].text);
  assert.deepEqual(evidence.teacherHints,["answer","board"].map(kind=>({kind,turnId:"hint",text:sentence})));
  assert.doesNotMatch(input,/课堂秘密|另一段无关内容|课堂追问/);
});

test("独立评估：换词复述能对回紧邻的口头讲解；学生补充说明不能冒充教师提示", async t => {
  const explanation = "销售额等于售价乘以售出的件数。";
  const paraphrase = "收入等于单价乘以销量。";
  const own = "若单价翻倍、销量只剩四分之一，收入反而减半。";
  const note = `老师没有告诉我“${own}”，这是我自己推出来的。`;
  const f = await fixture(t, ({ count, text, end }) => {
    if (count <= 2) {
      text(count === 1 ? explanation : "本轮课堂评语不应参与评估。");
    } else {
      const repeat = count === 3;
      text(JSON.stringify({
        turnId: "student", ability: repeat ? "explain" : "derive",
        quote: repeat ? paraphrase : own,
        teacherRefs: [{ turnId: "prompt", kind: "answer", quote: explanation }],
        kind: repeat ? "teacher" : "performance", contribution: repeat ? "repetition" : "transfer",
        help: repeat ? "solution" : "none", verdict: repeat ? "insufficient" : "supported",
        reason: repeat ? "只换了公式的措辞。" : "学生自行改变两个条件并计算净变化。",
      }));
    }
    end();
  });
  await Array.fromAsync(f.ask("prompt", "讲讲收益", { customInstruction: "课堂偏好" }));
  await Array.fromAsync(f.ask("student", paraphrase + own));
  const request = { conversationId: f.conversationId, turnId: "student" };
  const repeat = await f.host.assess({ ...request, goal: "独立说明收入公式" });
  const transfer = await f.host.assess({ ...request, goal: "推算价格变化后的收入", ability: "derive", hints: note });
  for (const review of f.requests.slice(2)) {
    const evidence = JSON.parse(review.messages.at(-1).content[0].text);
    assert.deepEqual(evidence.teacherHints, [{ turnId: "prompt", kind: "answer", text: explanation }]);
    assert.doesNotMatch(JSON.stringify(evidence), /课堂偏好|本轮课堂评语|讲讲收益/);
    assert.equal(review.tools?.length ?? 0, 0);
  }
  assert.equal(repeat.judgment.status, "insufficient");
  assert.equal(transfer.judgment.status, "supported");
  assert.equal(transfer.judgment.quote, own);
  assert.match(transfer.judgment.reason, /教师答复（prompt）/);
});

test("配置不回显，零正文、部分正文、取消保留板书和文字分别还原",async t=>{
  const f=await fixture(t,({count,tool,text,end})=>{
    if(count===1)return end("length");
    if(count===2){text("半句话");return end("length");}
    if(count===3)return tool("board",{blockId:"calc",markdown:"还在计算"});
    text("先说结论");
  });
  const settings=await f.host.getModelSettings();
  assert.equal(settings.hasKey,false);
  assert.ok(!("apiKey" in settings));
  await assert.rejects(f.host.saveModelSettings({...settings,baseUrl:"http://example.test"}),/HTTPS/);
  assert.deepEqual(await f.host.getModelSettings(),settings);
  for(const [id,pattern] of [["empty",/尚未生成正文/],["partial",/保留部分回答/]]){
    const events=await Array.fromAsync(f.ask(id,"你好"));
    assert.equal(events.at(-1).status,"failed");
    assert.match(events.at(-1).reason,pattern);
  }
  for await(const event of f.ask("cancel","继续")){
    if(event.type==="delta") await f.host.cancel("cancel");
  }
  const reopened=await f.restart();
  const {history}=await reopened.open(f.scope,f.conversationId);
  assert.deepEqual(history.at(-1).events.map(e=>e.type),["board","activity","delta","end"]);
  assert.equal(history.at(-1).events.at(-1).status,"cancelled");
  assert.equal(f.requests.length,4);
  assert.doesNotMatch(modelFailure("未知错误"),/429|限流/);
});

test("Pi 真实 HTTP 错误分类，未知服务错误不猜限流，提供方原文不进入工作台",async t=>{
  const f=await fixture(t);
  let code;
  const server=createServer((req,res)=>{
    if(!code)return req.socket.destroy();
    res.writeHead(code,{"content-type":"application/json"});
    res.end(JSON.stringify({error:{message:"原始响应不应出现在界面"}}));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>server.close());
  await f.host.saveModelSettings({baseUrl:"http://127.0.0.1:"+server.address().port+"/v1",model:"test",api:"openai-completions"});
  for(const [status,reason] of [[401,/授权/],[403,/授权/],[429,/限流/],[500,/未完成/],[0,/网络/]]){
    code=status;
    const events=await Array.fromAsync(f.ask("failure-"+status,"你好"));
    assert.equal(events.at(-1).status,"failed");
    assert.match(events.at(-1).reason,reason);
    assert.doesNotMatch(JSON.stringify(events),/原始响应/);
  }
});
