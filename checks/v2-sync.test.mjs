import { mkdtemp, writeFile, mkdir, rm, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHost } from '../runtime/index.ts';
import { startEndpoint } from './endpoint.mjs';

test('对话授权绑定与自动同步：新增、变更、跨会话、重启、撤权和解除', {timeout:30000},async t=>{
  const home=await mkdtemp(join(tmpdir(),'parallax-sync-'));
  const root=join(home,'阅读材料');
  await mkdir(root);
  await writeFile(join(root,'PARALLAX.md'),'项目约定不应成为论文');
  const paper=join(root,'论文.md');
  await writeFile(paper,'第一版');
  const notices=[];
  const options={dataDir:join(home,'data'),pickFile:async()=>null,onAgentChange:id=>notices.push(id)};
  let host=await createHost(options);
  const endpoint=await startEndpoint(({request,tool,text,end})=>{
    if(request.messages.at(-1).role!=='tool') return tool('bind_workspace',{path:root});
    text('已收到绑定处理结果。');end();
  });
  t.after(async()=>{await host.close();await endpoint.close();await rm(home,{recursive:true,force:true,maxRetries:3})});
  await host.saveModelSettings({model:'parallax-test',baseUrl:endpoint.baseUrl,api:'openai-completions',searchMode:'off'});
  const scope={kind:'project',id:'p'};
  const {conversationId:id}=await host.open(scope);
  const other=(await host.open(scope)).conversationId;
  async function ask(allow){
    let approvals=0;
    for await (const e of host.run({conversationId:id,scope,turnId:randomUUID(),text:'把“'+root+'”绑定为工作区。',activity:'auto',action:'ask'})){
      if (e.type==='approval') {approvals++;await host.decide(e.requestId,allow)}
      if (e.type==='end') assert.equal(e.status,'completed');
    }
    assert.equal(approvals,1);
  }
  await ask(false);
  assert.equal((await host.agentWorkspace(other)).root,undefined);
  await ask(true);
  assert.equal((await host.agentWorkspace(other)).root,root);
  const current=async()=> (await host.library(id)).filter(d=>d.current);
  assert.deepEqual(await current(),[]);
  const wait=async predicate=>{
    for(let i=0;i<100;i++) { if (await predicate()) return; await sleep(60); }
    assert.fail('未收到预期的同步变化。'+JSON.stringify((await host.agentWorkspace(id)).jobs));
  };
  await host.changeAgentWorkspace(id,{type:'autoSync',enabled:true});
  assert.equal((await host.agentWorkspace(other)).autoSync,false);
  await wait(async()=> (await current()).length===1 && notices.includes(id));
  const first=(await current())[0];
  assert.equal(first.title,'论文.md');
  assert.deepEqual(await host.library(other),[]);
  await writeFile(paper,'第二版新增一段');
  await wait(async()=> (await current()).some(doc=>doc.revision!==first.revision));
  await host.close();
  await writeFile(join(root,'补充.txt'),'第二篇');
  host=await createHost(options);
  await host.open(scope,id);
  await wait(async()=> (await current()).length===2);
  await host.revokeSource(id,first.resourceId);
  await writeFile(join(root,'再次补充.md'),'第三篇');
  await wait(async()=> (await current()).some(d=>d.title==='再次补充.md'));
  assert.equal((await current()).length,2);
  await host.changeAgentWorkspace(other,{type:'unbind'});
  assert.equal((await host.agentWorkspace(id)).autoSync,false);
  await rename(paper,join(root,'不再读取.md'));
  await sleep(1250);
  assert.equal((await current()).length,2);
  assert.equal(endpoint.requests.length,4);
});
