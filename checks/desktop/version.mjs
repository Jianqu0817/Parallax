import {app, dialog} from "electron";
import {join} from "node:path";
import {writeFileSync} from "node:fs";
import {setTimeout as pause} from "node:timers/promises";
const {PARALLAX_DATA_DIR:data,PARALLAX_EVIDENCE:output,PARALLAX_TEST:version}=process.env;
dialog.showOpenDialog=async()=>({canceled:false,filePaths:["Alpha.pdf","Beta.pdf"].map(f=>join(data,f))});
dialog.showErrorBox=(_,message)=>{console.error(message);app.exit(1)};
async function exercise(window){
  const view=window.webContents;
  const run=expr=>view.executeJavaScript(expr);
  async function wait(expr,timeout=5000){
    const until=Date.now()+timeout;
    while(Date.now()<until){
      if(await run("!!("+expr+")"))return;
      await pause(80);
    }
    throw Error("没有出现："+expr);
  }
  async function click(label,within="body"){
    const expr=`[...document.querySelectorAll('${within} button')].find(b=>b.innerText.trim().startsWith('${label}')&&!b.disabled)`;
    await wait(expr);
    await run(expr+".click()");
  }
  async function fill(label,text){
    const field=`document.querySelector('[aria-label="${label}"]')`;
    await wait(field);
    await run(field+".focus()");
    await view.insertText(text);
  }
  async function capture(name){
    await run("document.fonts.ready.then(()=>true)");
    view.invalidate();
    await view.capturePage();
    await pause(1200);
    writeFileSync(join(output,name+".png"),(await view.capturePage()).toPNG());
  }
  try{
    await wait("document.querySelector('.px-composer textarea')");
    const clair=await run("!!document.querySelector('.px-sidebar__new')");
    await wait("!document.querySelector('.px-brand-splash')");
    await run("document.querySelector('.px-welcome__skip')?.click()");
    const pageThree=clair?"document.querySelector('.px-pager__input')?.value==='3'":"document.querySelector('[data-testid=reader-page-indicator]')?.innerText.includes('3 / 3')";
    if(version==="v0.2" || version==="live"){
      await click("资料库与跨论文检索");
      await click("导入文件");
      await wait("document.querySelectorAll('.px-lib-item').length===2");
      await run("document.querySelectorAll('.px-lib-item input[type=checkbox]').forEach(b=>b.click())");
      await fill("跨论文检索问题","哪些方法真正降低了端到端延迟？");
      await click("检索并比较");
      await wait("document.querySelectorAll('.px-compare-table tbody tr').length===2");
      await capture("compare");
      if(version==="live"){
        await fill("输入问题或自己的判断","请用两句话比较 Alpha 和 Beta 的端到端延迟，注明各自的页码。");
        await click("发送");
        await wait("document.querySelector('[data-turn-status=completed],[data-turn-status=failed]')",120000);
        const reply=await run("document.querySelector('[data-turn-status]')?.innerText");
        writeFileSync(join(output,"answer.txt"),reply);
        await capture("real");
        await wait("document.querySelectorAll('[data-turn-status=completed] .px-cite-btn').length>=2");
      }
      await click("回看第 3 页");
      await click("框选区块 #1");
      await wait("document.querySelector('.px-selection-bar')?.innerText.includes('service time')");
      await capture("region");
    }
    if(version==="v0.3"){
      if(process.env.PARALLAX_PASS==="1"){
        await click(clair?"打开资料":"打开学习资料");
        if(clair){
          await wait("document.querySelector('.px-pager__input')");
          await run("document.querySelector('.px-pager__input').select()");
          await view.insertText("3");
          await run("document.querySelector('.px-pager__num').requestSubmit()");
          await click("讨论方式");
        }
        await wait(pageThree);
        await fill("输入问题或自己的判断","等待与服务的关系");
        await run("const level=document.querySelector('[aria-label=帮助深度上限]'); level.value='2'; level.dispatchEvent(new Event('change',{bubbles:true}));");
        await click("学习路线与认知证据");
        await click("开临时短课");
        await wait("document.querySelector('[aria-label=分支返回点]')");
        await capture("branch");
      }else{
        await click("学习路线与认知证据");
        await click("返回原任务与位置");
        await wait(pageThree);
        if(clair) await click("讨论方式");
        await wait("document.querySelector('[aria-label=帮助深度上限]')?.value==='2' && document.querySelector('.px-composer textarea').value==='等待与服务的关系'");
        await capture("resume");
      }
    }
    if(version==="v0.4"){
      await click("问题与受托研究");
      await fill("新建独立研究问题","只要提高预测精度，按时交付数一定增加吗？");
      await click("立为独立问题");
      await wait("document.querySelector('[data-testid^=question-text]')");
      if(clair) await run(`(()=>{
        const mode=document.querySelector('[aria-label=验证实验方式]');
        mode.value='rank-always';
        mode.dispatchEvent(new Event('change',{bubbles:true}));
      })()`);
      await click("启动后台研究");
      await wait("document.querySelector('.px-approval-card')");
      await fill("输入问题或自己的判断","先只看固定排序。");
      await click("发送");
      await wait("document.querySelector('[data-turn-status=completed]')");
      await click("批准");
      await wait("document.body.innerText.includes('实际运行观察')");
      await run("document.querySelector('.px-approval-card')?.scrollIntoView();document.querySelectorAll('.px-dia-panel').item(1)?.scrollIntoView()");
      await capture("experiment");
      if (process.env.PARALLAX_RELEASE) {
        await click("保存实验结果到记忆中心");
        await click("前往记忆中心查看");
        await wait("document.querySelector('[data-memory-id]')?.innerText.includes('实验观察')");
        await wait(clair?"document.querySelector('[data-memory-id]')?.innerText.includes('只要提高预测精度')":"document.querySelector('[data-memory-id]')?.innerText.includes('任务 #')");
        if(clair && !await run(`window.parallax.recent().then(async ([c])=>{
          const {tasks}=await window.parallax.research(c.conversationId);
          const {items}=await window.parallax.memory(c.conversationId);
          return items.some(i=>i.kind==='observation' && i.taskId===tasks[0].id && i.quote===tasks[0].observation);
        })`)) throw Error("记忆没有关联实际实验回执");
        await click("回查改判", ".px-composer");
        await wait("document.querySelector('[aria-label=选择回查问题]')?.value === ''");
        await wait("['选择回查问题','关联研究问题'].every(label=>{const el=document.querySelector('[aria-label='+label+']'); return el && el.getBoundingClientRect().right <= el.closest('form').getBoundingClientRect().right})");
        await capture("receipt");
      }
    }
    if(version==="v0.5"){
      await click("记忆中心");
      await fill("新增判断或偏好内容","只要预测误差下降，交付数就会上升。");
      await click("记入记忆中心");
      await click("基于此条改判");
      await wait("document.querySelector('[aria-label=修订后判断]')");
      await run("document.querySelector('[aria-label=修订后判断]').select()");
      await view.insertText("若系统只按排序执行，排序未变时交付数可以不变。");
      await click("保存修订");
      await wait("document.querySelector('[data-memory-status=superseded]')");
      await run("document.querySelector('[data-memory-id]').scrollIntoView()");
      await capture("revision");
      await click("撤回","[data-memory-status=current]");
      await wait("!document.querySelector('[data-memory-status=current]')");
      await click("重建索引");
      await click("完全隔离");
      await wait("document.querySelector('[data-testid=memory-range-badge]')?.innerText.includes('隔离')||document.body.innerText.includes('范围：isolated')");
      await capture("isolated");
    }
    writeFileSync(join(data,"result"),"ok");
  }catch(err){
    writeFileSync(join(data,"result"),err.message+"\n"+await run("document.body.innerText.slice(0,1200)"));
    await capture("failed");
  }
  window.close();
}
app.on("browser-window-created",(_,window)=>{
  window.show=()=>{};
  window.webContents.setBackgroundThrottling(false);
  window.webContents.on("console-message",event=>{if(event.level==="error")console.error(event.message)});
  window.webContents.once("did-finish-load",()=>exercise(window));
});
await import("./startup.mjs");
