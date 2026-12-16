// Runs in the Electron main process of an isolated copy of the assembled app.
// Only the native picker and upstream inference are substituted.
import { app, dialog } from "electron";
import { join } from "node:path";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";

const data = process.env.PARALLAX_DATA_DIR;
const output = process.env.PARALLAX_EVIDENCE;
const measurements=join(output,"rc2-state.json");
const results={windows:[]};
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [join(data, "合成资料.md")] });
dialog.showErrorBox = (_, message) => { console.error(message); app.exit(1); };

async function exercise(window) {
  const view = window.webContents;
  const run = expression => view.executeJavaScript(expression);
  async function wait(expression) {
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      if (await run("!!(" + expression + ")")) return;
      await pause(80);
    }
    throw Error("控件或结果未出现：" + expression);
  }
  async function click(label, parent = "body") {
    const button = `[...document.querySelectorAll('${parent} button')].find(b => b.innerText.trim().startsWith('${label}') && !b.disabled)`;
    await wait(button);
    await run(button + ".click()");
  }
  async function type(text) {
    await run("document.querySelector('.px-composer textarea').focus()");
    await view.insertText(text);
  }
  async function capture(name) {
    await run("document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))");
    view.invalidate();
    await view.capturePage();
    await pause(400);
    writeFileSync(join(output, name + ".png"), (await view.capturePage()).toPNG());
  }
  async function narrowReader(width,height){
    window.setSize(width,height);
    await pause(400);
    const before=await run("document.querySelector('.px-pager__input')?.value");
    if(before!=="3") throw Error("窄窗初始页不是第 3 页");
    const metrics=await run(`(()=>{
      const buttons=['.px-composer textarea','.px-composer button[type=submit]','[aria-label=上一页]','[aria-label=下一页]'];
      const blocked=buttons.filter(sel=>{
        const element=document.querySelector(sel);
        if(!element) return true;
        const {x,y,width,height}=element.getBoundingClientRect();
        return !width || !height || !element.contains(document.elementFromPoint(x+width/2,y+height/2));
      });
      return {blocked,width:innerWidth,height:innerHeight,scale:devicePixelRatio};
    })()`);
    results.windows.push({width,height,...metrics,windowSize:window.getSize()});
    await capture("reader-"+width);
    if(metrics.blocked.length) throw Error("窄窗控件被挡："+metrics.blocked.join(","));
    for(const [label,page] of [["上一页","2"],["下一页","3"]]){
      await wait("!document.querySelector('[aria-label="+label+"]').disabled");
      await run("document.querySelector('[aria-label="+label+"]').click()");
      await wait("document.querySelector('.px-pager__input').value==='"+page+"'");
    }
  }
  try {
    await wait("document.querySelector('.px-composer textarea')");
    const clair=await run("!!document.querySelector('.px-sidebar__new') && !!document.querySelector('.px-composer button[title=打开资料]')");
    await wait("!document.querySelector('.px-brand-splash')");
    await run("document.querySelector('.px-welcome__skip')?.click()");
    if (existsSync(join(data, "status"))) {
      await wait("document.querySelectorAll('[data-turn-status=completed]').length === 2");
      if(clair){
        const prior=JSON.parse(readFileSync(measurements,"utf8"));
        const saved=await run(`window.parallax.recent().then(([c])=>window.parallax.loadWorkspace(c.conversationId))`);
        prior.afterRestart={
          page:await run("document.querySelector('.px-pager__input')?.value==='3'"),
          draft:await run("document.querySelector('.px-composer textarea').value==='明天先核对排队时间'"),
          help:saved.helpCeiling===3,
          note:saved.localNotes?.some(n=>n.page===3 && n.quote?.includes('排队等待'))??false,
          revision:saved.dialecticaItems?.some(d=>d.originalClaim.includes('总耗时') && d.revisions.some(r=>r.note==='队列可能变长'))??false,
        };
        writeFileSync(measurements,JSON.stringify(prior,null,2));
        await capture("06-reopen");
      }
      await click("回到原文");
      await wait("document.querySelector('mark')?.innerText === '表 3 的服务时间不含排队等待。'");
      writeFileSync(join(data, "status"), "probe:restored");
      window.close();
      return;
    }
    await capture("01-workbench");
    await click(clair?"打开资料":"打开学习资料");
    if(clair){
      await wait("document.querySelector('.px-pager__input')");
      await run("document.querySelector('.px-pager__input').select()");
      await view.insertText("3");
      await run("document.querySelector('.px-pager__num').requestSubmit()");
    }
    await wait("document.querySelector('article')?.innerText.includes('表 3')");
    if(clair){
      await narrowReader(1093,614);
      await narrowReader(900,620);
      await wait("document.querySelector('article')?.innerText.includes('表 3')");
    }
    if(clair){
      await run(`(()=>{
        const picker=document.querySelector('#px-sentence-picker');
        picker.value=[...picker.options].find(o=>o.value.startsWith('表 3 的服务时间')).value;
        picker.dispatchEvent(new Event('change',{bubbles:true}));
      })()`);
    } else await click("表 3 的服务时间");
    await wait("document.querySelector('.px-selection-bar')");
    if(clair){
      await click("摘录笔记",".px-selection-bar");
      await wait("document.querySelector('.px-selection-bar')?.innerText.includes('已记入手稿')");
    }
    await type("表 3 的服务时间包含排队吗？");
    if(clair){
      results.sendVisibleWithSelection=await run(`(()=>{
        const b=document.querySelector('.px-composer button[type=submit]');
        const {x,y,width,height}=b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(x+width/2,y+height/2));
      })()`);
      await capture("selection-900");
    }
    if(clair && !results.sendVisibleWithSelection){
      await run("document.querySelector('.px-composer textarea').dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter',ctrlKey:true}))");
    }else await click("发送");
    await wait("document.querySelector('[data-turn-status=completed]')?.innerText.includes('不含')");
    await click("回到原文");
    await wait("document.querySelector('mark')?.innerText === '表 3 的服务时间不含排队等待。'");
    await capture("02-source");
    if(clair) window.setSize(1280,820);
    await click("查看白板");
    await wait("document.querySelector('.px-chalkboard')?.innerText.includes('排队时间')");
    await capture("03-board");
    await type("只要服务时间缩短，总耗时就一定会缩短。");
    await click("辨析", ".px-composer");
    await wait("document.querySelector('[data-testid=dialectica-original-claim]')?.innerText === '只要服务时间缩短，总耗时就一定会缩短。'");
    await wait("document.querySelector('.px-dia-card--ai')?.innerText.includes('反而')");
    if(clair){
      await click("记录认识修订");
      for(const [label,value] of [["修订后的陈述…","只在排队时间不变时成立"],["改判依据或新反例","队列可能变长"]]){
        await run("document.querySelector('input[placeholder="+label+"]').focus()");
        await view.insertText(value);
      }
      await click("保存修订");
      await wait("document.body.innerText.includes('队列可能变长')");
    }
    await capture("04-compare");
    await click("返回阅读位置");
    await wait("document.querySelector('article')?.innerText.includes('表 3')");
    await click("沉浸课堂");
    await wait("document.querySelector('[aria-label=沉浸式课堂]')");
    await capture("05-immersive");
    if(clair){
      await click("专注工作台");
      await wait("document.querySelector('.px-composer textarea')");
      await click("讨论方式");
      await run(`(()=>{
        const level=document.querySelector('[aria-label=帮助深度上限]');
        level.value='3';level.dispatchEvent(new Event('change',{bubbles:true}));
      })()`);
      await click("讨论方式",".px-composer");
      await type("明天先核对排队时间");
      writeFileSync(measurements,JSON.stringify(results,null,2));
    }
    writeFileSync(join(data, "status"), "probe:workbench");
  } catch (error) {
    console.error(error.message, await run("document.body.innerText.slice(0,1200)"));
    await capture("failed");
  }
  window.close();
}
app.on("browser-window-created", (_event, window) => {
  window.show = () => {};
  window.webContents.setBackgroundThrottling(false);
  window.webContents.on("console-message", event => {
    if (event.level === "error") console.error(event.message);
  });
  window.webContents.once("did-finish-load", () => exercise(window));
});
await import("./startup.mjs");
