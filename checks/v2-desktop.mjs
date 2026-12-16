// Real Windows build, generated papers, isolated profile and Pi loopback only.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron } from '../web/node_modules/playwright-core/index.mjs';
import { pdfFixture } from './pdf.mjs';
import { startEndpoint } from './endpoint.mjs';

const version = JSON.parse(await readFile('package.json','utf8')).version;
const executablePath=resolve('dist','v'+version,'Parallax.exe');
const evidence=await mkdtemp(resolve('artifacts','v2-desktop-'));
const folder=await mkdtemp(join(tmpdir(),'parallax-v2-'));
const data=join(folder,'test-data');
const root=join(folder,'研究试验');
const plans=[];
const receipts=[];
let app, page;
const endpoint=await startEndpoint(({request,text,tool,end})=>{
  const last=request.messages.at(-1);
  if (last.role==='tool') receipts.push(last.content);
  const step=plans.shift();
  if (step) {
    const [name,args]=step;
    if (!request.tools.some(t=>t.function.name===name)) {
      text('未注册工具：'+name);end();return;
    }
    return tool(name,typeof args==='function'?args():args);
  }
  text('本机回环：已收到工作台的执行回执。');
  end();
});
const btn=(name,parent=page)=>parent.getByRole('button',{name,exact:true});
async function shot(name) {
  await sleep(350);
  const png=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG());
  await writeFile(join(evidence,name+'.png'),png);
}
async function settings(){
  await btn('设置').click();
  await btn('工作区',page.getByRole('dialog',{name:'设置',exact:true})).click();
}
async function send(message,steps){
  plans.push(...steps);
  await page.locator('.px-composer textarea').fill(message);
  await btn('发送',page.locator('.px-composer')).click();
}
async function complete(n){
  await page.locator('[data-turn-status="completed"]').nth(n-1).waitFor();
  assert.equal(plans.length,0);
}
const {SystemRoot,TEMP,TMP,LOCALAPPDATA,APPDATA,USERPROFILE,PATH}=process.env;
try {
  console.log(evidence);
  await mkdir(data);
  await mkdir(join(root,'.parallax','skills','metrics'),{recursive:true});
  await writeFile(join(root,'PARALLAX.md'),'先看计时边界。');
  await writeFile(join(root,'.parallax','skills','metrics','SKILL.md'),'---\nname: metrics\ndescription: 统一计时口径\n---\n检查队列耗时。');
  await writeFile(join(root,'甲.md'),'甲文标题\f甲文从入队开始计时。');
  await writeFile(join(root,'乙.md'),'乙文标题\f乙文不计入排队耗时。');
  await writeFile(join(data,'model.json'),JSON.stringify({
    model:'parallax-loopback',baseUrl:endpoint.baseUrl,api:'openai-completions',useEnvironment:false,searchMode:'off',
  }));
  app=await _electron.launch({executablePath,env:{SystemRoot,TEMP,TMP,LOCALAPPDATA,APPDATA,USERPROFILE,PATH,PARALLAX_DATA_DIR:data}});
  page=await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.locator('.px-composer textarea').waitFor();
  await page.locator('.px-brand-splash').waitFor({state:'hidden'});
  const guide = page.getByRole('dialog',{name:'初次使用视差'});
  await guide.waitFor();
  await shot('welcome');
  await btn('下一步',guide).click();
  await shot('scenes');
  await btn('下一步',guide).click();
  await shot('spaces');
  await btn('开始使用',guide).click();
  await guide.waitFor({state:'hidden'});
  await app.evaluate(({dialog},dir)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[dir]})},root);
  await settings();
  await btn('绑定目录').click();
  await btn('解除绑定').waitFor();
  await page.getByRole('checkbox',{name:/信任此目录/}).click();
  await page.getByText('metrics',{exact:true}).waitFor();
  await shot('workspace');
  await btn('模型配置',page.getByRole('dialog',{name:'设置',exact:true})).click();
  const vision=page.getByRole('checkbox',{name:'按需查看 PDF 原图'});
  await vision.waitFor();
  assert.equal(await vision.isChecked(),false);
  await vision.scrollIntoViewIfNeeded();
  await shot('model');
  await vision.check();
  await btn('保存配置').click();
  await vision.waitFor({state:'hidden'});
  const ref=title=>{
    const doc=JSON.parse(receipts[0]).documents.find(d=>d.title===title);
    return {resourceId:doc?.resourceId,revision:doc?.revision,page:2};
  };
  await send('把工作区中的两篇资料导入资料库，确认计时起点，把第二页并排打开。',[
    ['import_sources',{paths:['.']}],
    ['open_document',()=>({...ref('甲.md'),secondary:ref('乙.md')})],
  ]);
  await complete(1);
  assert.equal(JSON.parse(receipts[0]).total,2);
  await page.locator('.px-dual-reader--active p').filter({hasText:'甲文从入队'}).waitFor();
  await page.locator('.px-dual-reader--active p').filter({hasText:'乙文不计入'}).waitFor();
  await shot('reader');
  console.log('PASS directory + dual reader');
  await send('运行 Python 核算 17 加 23，新建 核算.md。',[
    ['run_python',{code:'print(17+23)'}],
    ['write_file',{path:'核算.md',text:'40 ms'}],
  ]);
  await btn('允许本次操作').waitFor();
  await shot('approval');
  await btn('允许本次操作').click();
  await complete(2);
  const frame = JSON.stringify(endpoint.requests[3].messages.at(-1));
  assert.ok(frame.includes('原文阅读') && frame.includes('并读') && frame.includes('甲.md') && frame.includes('乙.md'),frame);
  assert.equal(JSON.parse(receipts[2]).output.trim(),'40');
  assert.equal(await readFile(join(root,'核算.md'),'utf8'),'40 ms');
  await settings();
  await page.getByRole('button',{name:/操作历史 · 1/}).click();
  await btn('撤销').click();
  await btn('确认撤销').click();
  await page.getByText('已撤销',{exact:true}).waitFor();
  await assert.rejects(readFile(join(root,'核算.md')), {code:'ENOENT'});
  console.log('PASS Python approval + undo');
  await page.getByRole('checkbox',{name:'自动同步新增与变更'}).click();
  await page.getByRole('checkbox',{name:'自动同步新增与变更',checked:true}).waitFor();
  await page.getByRole('button',{name:/后台任务 · [1-9]/}).click();
  await page.locator('.px-agent-entry [data-status=completed]').waitFor();
  await writeFile(join(root,'丙.md'),'第三份证据。');
  await page.locator('.px-agent-entry [data-status=completed]').nth(1).waitFor();
  await shot('jobs');
  await btn('关闭设置').click();
  await page.getByRole('tab',{name:/资料库/}).click();
  await page.locator('.px-lib-item').filter({hasText:'丙.md'}).waitFor();
  assert.equal(endpoint.requests.length,6);
  console.log('PASS workspace watch + push notification + visible library');
  await send('请用终端运行 Write-Output (19+23)。',[['run_terminal',{command:'Write-Output (19+23)'}]]);
  await btn('允许本次操作').waitFor();
  await shot('terminal');
  await btn('允许本次操作').click();
  await complete(3);
  const result=JSON.parse(receipts.at(-1));
  assert.equal(result.output.trim(),'42');
  console.log('PASS terminal approval + PowerShell 42');
  const path=join(folder,'图形.pdf');
  await writeFile(path,pdfFixture([{stream:"0.05 0.3 0.9 rg 10 15 48 60 re f\n0.9 0.05 0.02 rg 80 15 m 115 15 l 97 75 l h f\n0.05 0.7 0.1 rg 143 15 45 24 re f\n"}]));
  const pageRef=()=>{
    const {revision,resourceId}=JSON.parse(receipts[5]).documents[0];
    return {page:1,resourceId,revision};
  };
  await send('将“'+path+'”导入本对话，看一下原图，再放大中间。',[
    ['import_sources',{paths:[path]}],
    ['view_pdf_page',pageRef],
    ['view_pdf_page',()=>({...pageRef(),region:{x:0.35,y:0.1,width:0.3,height:0.8}})],
  ]);
  await complete(4);
  assert.ok(JSON.stringify(endpoint.requests.at(-1).messages).includes('iVBORw0KGgo'));
  const citations=page.locator('[data-turn-status="completed"]').nth(3).getByRole('button',{name:/回到原文 · 图形/});
  await citations.nth(1).waitFor();
  assert.match(await citations.nth(0).innerText(),/原图/);
  assert.match(await citations.nth(1).innerText(),/局部/);
  await shot('citations');
  await citations.nth(1).click();
  await page.getByTestId('citation-region').waitFor();
  await shot('zoom');
  console.log('PASS PDF pixels + region jump');
} catch(error) {
  if (app && page) await shot('failure').catch(()=>{});
  console.log(receipts.map(s=>s.slice(0,200)));
  throw error;
} finally {
  await app?.close();
  await endpoint.close();
  await rm(folder,{recursive:true,force:true,maxRetries:3});
}
