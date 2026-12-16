// Windows packaged acceptance. Only dialog choices and upstream inference are fixtures.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { _electron as electron } from "../web/node_modules/playwright-core/index.mjs";
import { startEndpoint } from "./endpoint.mjs";

const version = process.argv.includes("--release")
  ? JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version
  : "1.0.0-rc2.2";
const installed = process.argv.find(arg=>arg.startsWith("--installed="));
const executablePath = installed ? resolve(installed.slice("--installed=".length)) : resolve("dist", "v" + version, "Parallax.exe");
const checkFraming = !!installed || process.argv.includes("--release");
const papers=resolve("artifacts/release-qa/rc1-20261214/papers");
const files=["2604.24971_PolyKV_A_Shared_Asymmetrically-Compressed_KV_Cac.pdf",
  "2412.11741_CSR_Achieving_1_Bit_Key-Value_Cache_via_Sparse_R.pdf"].map(name=>join(papers,name));
const data=mkdtempSync(join(tmpdir(),"parallax-rc2-project-"));
const evidence=resolve("artifacts",checkFraming ? "v"+version : "rc2-second");
mkdirSync(evidence,{recursive:true});
const output=mkdtempSync(join(evidence,"desktop-"));
console.log(output);
const privatePath=join(data,"私有材料.md");
writeFileSync(privatePath,"只在第一个会话使用。");
const endpoint=await startEndpoint(({count,text,end})=>{
  if(count===2){
    text("合成回环：你给出的固定开销反例能说明压缩率不能直接推出更低延迟。");
    return end();
  }
  text("合成回环：两篇论文的任务和指标不同，不能据此横向排名。\n\n");
  text("核对两侧使用的骨干模型、上下文长度、缓存规模和对照方法。分清单个任务报告的分数和不同任务上的平均结果。\n\n".repeat(10));
  end();
});
const state={};
const { SystemRoot, TEMP, TMP, LOCALAPPDATA, APPDATA, USERPROFILE }=process.env;
writeFileSync(join(data,"model.json"),JSON.stringify({baseUrl:endpoint.baseUrl,model:"local-test",useEnvironment:false}));
let app,page;
const shot=name=>page.screenshot({path:join(output,name+".png")});
const button=(name,area=page)=>area.getByRole("button",{name,exact:true});
const library=()=>page.locator("aside .px-nav-item").filter({hasText:"资料库与跨论文检索"}).click();
const input=()=>page.locator(".px-composer textarea");
async function createSpace(name){
  await page.locator("button[title='新建领域、项目或课程空间']").click();
  await page.getByLabel("空间类型").selectOption("project");
  await page.getByLabel("空间名称",{exact:true}).fill(name);
  await button("创建并进入").click();
  await page.locator(".px-scope-crumb__tag").filter({hasText:name}).waitFor();
}
async function picker(paths){
  await app.evaluate(({dialog},choices)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:choices});},paths);
}
async function start(){
  app=await electron.launch({executablePath,env:{SystemRoot,TEMP,TMP,LOCALAPPDATA,APPDATA,USERPROFILE,PARALLAX_DATA_DIR:data}});
  page=await app.firstWindow();
  page.setDefaultTimeout(12000);
  await input().waitFor();
  await page.locator(".px-brand-splash").waitFor({state:"hidden"});
  const skipIntro = page.getByRole('button', { name: '跳过引导', exact: true });
  if (await skipIntro.isVisible()) await skipIntro.click();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1280,820));
}
try{
  await start();
  await createSpace("双篇复验");
  const project=await page.evaluate(async()=>(await window.parallax.listSpaces()).find(s=>s.name==="双篇复验"));
  state.projectId=project.id;
  await button("重命名 双篇复验").click();
  await page.getByLabel("重命名空间",{exact:true}).fill("项目对照");
  await button("保存名称").click();
  await page.locator(".px-scope-crumb__tag").filter({hasText:"项目对照"}).waitFor();
  await library();
  await picker([privatePath]);
  await button("导入文件").click();
  await page.locator('[data-grant="conversation"]').waitFor();
  await picker(files);
  await button("授权给本项目").click();
  await button("导入文件").click();
  await page.locator('[data-grant="project"]').nth(1).waitFor();
  await input().fill("未发草稿，仅此会话");
  await page.locator("button.px-sidebar__new").click();
  await page.waitForFunction(()=>document.querySelector(".px-composer textarea")?.value==="");
  assert.match(await page.locator(".px-scope-crumb__tag").innerText(),/项目对照/);
  await library();
  await page.locator('[data-grant="project"]').nth(1).waitFor();
  assert.equal(await page.locator(".px-lib-item").count(),2);
  await shot("shared");
  await page.locator(".px-lib-item").filter({hasText:"PolyKV"}).getByText("打开阅读").click();
  await page.locator(".px-pager__input").waitFor();
  await button("收起导航栏").click();
  if (checkFraming) {
    await page.locator('.px-shell[data-xiaoz-form="avatar"]').waitFor();
    await shot("reading-avatar");
    await button("沉浸课堂").click();
    await page.locator('.vn-stage__cast [data-framing="half"][data-rig="langcore"] canvas').waitFor();
    assert.equal(await button("半身").getAttribute("aria-pressed"),"true");
  }
  const rig=page.locator('[data-rig="langcore"] canvas:visible').first();
  await rig.waitFor();
  const first=await rig.screenshot();
  await page.mouse.move(320,200);
  await page.waitForTimeout(700);
  state.animated=!first.equals(await rig.screenshot());
  assert.ok(state.animated);
  if (checkFraming) {
    await shot("half");
    await button("全身").click();
    await page.locator('.vn-stage__cast [data-framing="full"][data-rig="langcore"] canvas').waitFor();
    await page.waitForTimeout(650);
    await shot("full");
    await button("半身").click();
    await button("专注工作台").click();
    await page.locator('.px-shell[data-xiaoz-form="avatar"]').waitFor();
  }
  await input().fill("比较 PolyKV 和 CSR 两篇论文的 KV Cache 压缩方案，能按精度损失直接排名吗？");
  await button("发送",page.locator(".px-composer")).click();
  const citations=page.locator('[data-turn-status="completed"] .px-msg-chips .px-cite-btn');
  await citations.nth(1).waitFor();
  // A completed message starts a smooth scroll. Observe it without moving the pointer or scrolling for the user.
  await page.waitForFunction(() => {
    const buttons = [...document.querySelectorAll('[data-turn-status="completed"] .px-msg-chips .px-cite-btn')];
    const pane = document.querySelector(".px-chat-scroll")?.getBoundingClientRect();
    return pane && buttons.length > 1 && buttons.every(button => {
      const bounds = button.getBoundingClientRect();
      return bounds.bottom <= pane.bottom && bounds.top >= pane.top;
    });
  }, undefined, {timeout: 5000});
  const candidates=await citations.evaluateAll(nodes=>nodes.map((el,index)=>{
    const r=el.getBoundingClientRect();
    const center=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return {index,right:r.right,visible:!!center && el.contains(center),page:Number(el.innerText.match(/\d+/)?.[0])};
  }));
  state.citations=candidates;
  await shot("citations");
  assert.ok(candidates.every(item=>item.visible),"引用按钮有遮挡");
  const target=candidates.toSorted((a,b)=>b.right-a.right || b.index-a.index)[0];
  assert.ok(target.visible,"最右侧引用被遮挡");
  await citations.nth(target.index).click();
  await page.waitForFunction(n=>Number(document.querySelector(".px-pager__input")?.value)===n,target.page);
  await page.locator("mark").first().waitFor();
  await shot("page");
  const before=await page.evaluate(()=>window.parallax.recent());
  const sessions=before.filter(c=>c.scope.id===project.id);
  assert.equal(sessions.length,2);
  state.ids=sessions.map(c=>c.conversationId);
  assert.equal(new Set(state.ids).size,2);
  const wire=JSON.stringify(endpoint.requests[0].messages.at(-1));
  assert.ok(wire.includes("2604.24971_") && wire.includes("2412.11741_"));
  assert.doesNotMatch(wire,/未发草稿|私有材料/);
  await button("展开导航栏").click();
  const claim="即使压缩率更高，额外解压耗时也可能抵消收益。";
  await input().fill(claim);
  await button("辨析",page.locator(".px-composer")).click();
  await page.locator(".px-dia-card--ai").filter({hasText:"固定开销反例"}).waitFor();
  await button("记录认识修订").click();
  await page.getByPlaceholder("修订后的陈述…").fill("压缩率不能直接替代延迟。");
  await page.getByPlaceholder("改判依据或新反例").fill("额外解压开销");
  await page.getByText("保存修订（保留原命题）").click();
  await page.getByText(/改判依据：额外解压开销/).waitFor();
  await input().fill("继续分析解压时间");
  await app.close();
  await start();
  await page.waitForFunction(()=>document.querySelector(".px-composer textarea")?.value==="继续分析解压时间");
  const resumed=await page.evaluate(async()=>{
    const [latest]=await window.parallax.recent();
    const ws=await window.parallax.loadWorkspace(latest.conversationId);
    return {id:latest.conversationId,space:latest.scope.id,entries:ws.dialecticaItems?.map(d=>[d.originalClaim,d.revisions.at(-1)?.note])};
  });
  assert.equal(resumed.space,project.id);
  assert.ok(state.ids.includes(resumed.id));
  assert.deepEqual(resumed.entries,[[claim,"额外解压开销"]]);
  state.resumed=resumed;
  if(await button("展开导航栏").isVisible()) await button("展开导航栏").click();
  await library();
  await page.locator(".px-lib-item").filter({hasText:"PolyKV"}).getByText("撤销授权").click();
  await page.locator(".px-lib-item").filter({hasText:"PolyKV"}).waitFor({state:"detached"});
  const access=await page.evaluate(ids=>Promise.all(ids.map(id=>window.parallax.library(id))),state.ids);
  assert.ok(access.every(list=>!list.some(d=>d.title.includes("PolyKV"))));
  state.remaining=access.map(list=>list.map(d=>d.grant));
  await button("在 项目对照 新建对话").click();
  await page.locator('[data-turn-status="completed"]').waitFor({state:"detached"});
  await library();
  await page.locator('[data-grant="project"]').waitFor();
  assert.equal(await page.locator(".px-lib-item").count(),1);
  await button("新建自由对话").click();
  await page.locator(".px-scope-crumb__tag").filter({hasText:"自由对话"}).waitFor();
  await library();
  await page.getByText(/当前空间尚无资料/).waitFor();
  await createSpace("隔离项目");
  await library();
  await page.getByText(/当前空间尚无资料/).waitFor();
  assert.equal(await input().inputValue(),"");
  assert.equal(endpoint.requests.length,2);
  state.isolated=true;
  await shot("isolated");
  console.log(state);
}catch(error){
  if(page)await shot("failed").catch(()=>{});
  throw error;
}finally{
  writeFileSync(join(output,"measurements.json"),JSON.stringify(state,null,2));
  await app?.close();
  await endpoint.close();
  rmSync(data,{recursive:true,force:true,maxRetries:3});
}
