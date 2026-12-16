// Run from web/. No desktop, real directories, model APIs or credentials.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

function fixture(mountWorkbenchWithOptions) {
  localStorage.setItem('parallax.ui.prefs.v2', JSON.stringify({
    soundEnabled: false, splashEnabled: false, hasSeenFirstLaunch: true, xiaoZMode: 'hidden',
  }));
  const scope = { kind: 'project', id: 'paper' };
  const workspace = { autoSync: false, trusted: false, hasInstructions: false, skills: [], history: [], jobs: [] };
  const docs = ['计时口径', '排队时间'].map((title, index) => ({
    title, pages: 6, indexedPages: 6, revision: 'v1', resourceId: String(index), current: true,
    stage: 'indexed', format: index === 0 ? 'pdf' : 'text',
  }));
  const note = { id: 'n', author: 'agent', text: '小Z：计时起点尚需核对', createdAt: Date.now() };
  const dialectica = {
    id: 'd', originalClaim: '从请求抵达开始计时。', origin: 'excerpt', createdAt: Date.now(),
    status: 'open', verificationQuestions: ['是否计入排队时间？'], revisions: [], consensus: [],
    disputedPremises: [], supportingEvidence: [], opposingEvidence: [], aiJudgment: '',
  };
  let decide;
  let round = 0;
  window.calls = [];
  window.turns = [];
  window.saved = {};
  window.syncChange = (id) => {
    if (id === 'chat' && workspace.autoSync) workspace.jobs.unshift({
      id: 'auto', title: '自动同步', detail: '已更新 1 份资料', updatedAt: Date.now(), status: 'completed', kind: 'sync',
    });
    window.notifyChange(id);
  };
  window.unmount = mountWorkbenchWithOptions(document.getElementById('root'), {
    onAgentChange(listen) {
      window.notifyChange = listen;
      return () => { delete window.notifyChange; };
    },
    async open() { return { conversationId: 'chat', access: 'read', history: [] }; },
    async setAccess(id, access) { return access; },
    async listSpaces() { return [{ ...scope, name: '推理性能研究', archived: false }]; },
    async saveWorkspace(id, patch) { Object.assign(window.saved, patch); return { savedAt: 'now' }; },
    async library() { window.calls.push('library'); return docs; },
    async pageView(id, ref) {
      if (ref.page === 4) {
        const canvas = document.createElement('canvas');
        canvas.height = 580;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#3277ba';
        ctx.fillRect(15, 58, 110, 97);
        ctx.fillStyle = '#ebac44';
        ctx.fillRect(150, 464, 111, 76);
        return { ...ref, image: canvas.toDataURL(), status: 'image_only', spans: [], text: '' };
      }
      const text = docs[ref.resourceId].title + ' · 第 ' + ref.page + ' 页正文';
      return { ...ref, status: 'text', spans: [], text };
    },
    async agentWorkspace(id) {
      window.calls.push('snapshot:' + id);
      return structuredClone(workspace);
    },
    async changeAgentWorkspace(id, action) {
      window.calls.push(action);
      if (action.type === 'bind') {
        workspace.root = 'D:/研究/计时方法与队列';
        workspace.history = [{ id: 'h', label: '新建文件', path: '比较/口径.md', at: Date.now() }];
      }
      if (action.type === 'trust') {
        workspace.trusted = workspace.hasInstructions = action.enabled;
        workspace.skills = action.enabled ? [{ name: 'compare', description: '核对两篇论文的计时方法。' }] : [];
      }
      if (action.type === 'sync') workspace.jobs = [{
        id: 'j', title: '同步论文', detail: '正在读取第 1 份资料', updatedAt: Date.now(), status: 'running', kind: 'sync',
      }];
      if (action.type === 'autoSync') workspace.autoSync = action.enabled;
      const job = workspace.jobs.find(item => item.id === action.id);
      if (action.type === 'pause') job.status = 'paused';
      if (action.type === 'resume') {
        job.status = 'running';
        queueMicrotask(() => {
          if (job.kind === 'sync') Object.assign(job, { status: 'completed', detail: '已同步 2 份资料。' });
          else Object.assign(job, { status: 'completed', detail: '核查完成', result: '第 3 页未说明排队时间。' });
          window.notifyChange(id);
        });
      }
      if (action.type === 'undo') workspace.history[0].undone = true;
      if (action.type === 'unbind') { workspace.root = undefined; workspace.autoSync = false; }
      return structuredClone(workspace);
    },
    async decide(id, allowed) { window.calls.push({ id, allowed }); decide(allowed); },
    async *run(turn) {
      window.turns.push(turn);
      const { turnId } = turn;
      round++;
      let seq = 0;
      const activity = (id, label, state, effect) => ({ turnId, seq: ++seq, type: 'activity', activity: { id, label, state, effect } });
      if (round === 1) {
        workspace.jobs.unshift({ id: 'review', kind: 'review', title: '分开核查两份文献',
          status: 'running', detail: '已核对 1 / 2 页', updatedAt: Date.now() });
        yield activity('review', '开始独立核查', 'done', { refresh: ['tasks'] });
        yield activity('n', '记下核对要点', 'done', { note });
        yield activity('d', '添加待核问题', 'done', { dialectica });
      } else if (round === 3) {
        for (const doc of docs) {
          yield { turnId, seq: ++seq, type: 'source', anchor: {
            resourceId: doc.resourceId, revision: doc.revision, page: 3, quote: doc.format === 'text' ? '' : doc.title,
          } };
        }
        const full = { resourceId: '0', revision: 'v1', page: 4, quote: '' };
        const crop = { ...full, region: { x: .5, y: .8, width: .37, height: .13 } };
        for (const anchor of [full, crop, crop]) yield { turnId, seq: ++seq, type: 'source', anchor };
      } else {
        yield activity('a', '更新比较表', 'running');
        const response = new Promise(resolve => { decide = resolve; });
        yield { turnId, seq: ++seq, type: 'approval', requestId: 'write', operation: '覆盖文件', target: '比较/口径.md' };
        const allowed = await response;
        yield activity('a', '更新比较表', allowed ? 'done' : 'declined');
        if (allowed) yield activity('read', '并排打开原文', 'done', { reader: {
          primary: { ...docs[0], page: 3 }, secondary: { ...docs[1], page: 5 },
        } });
      }
      yield { turnId, seq: ++seq, type: 'delta', text: '可以继续核对。' };
      yield { turnId, seq: ++seq, type: 'end', status: 'completed' };
    },
  }, { initialScope: scope, initialConversationId: 'chat' });
}

const out = join(import.meta.dirname, '../evidence/v2-beta2/workspace');
await mkdir(out, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 5173, strictPort: true } });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const errors = [];
page.on('pageerror', error => { errors.push(String(error)); console.error(error); });
page.on('requestfailed', request => console.error(request.url(), request.failure()));
page.setDefaultTimeout(6500);
const shot = name => page.screenshot({ path: join(out, name + '.png') });
const button = name => page.getByRole('button', { name, exact: true });
const tab = name => page.getByRole('tab', { name });
const settings = async () => { await button('设置').click(); await button('工作区').click(); };
try {
  await server.listen();
  await page.route('**/src/main.tsx', route => route.fulfill({ contentType: 'text/javascript',
    body: "import { mountWorkbenchWithOptions } from '/src/mount.tsx'; (" + fixture + ")(mountWorkbenchWithOptions);",
  }));
  await page.goto('http://127.0.0.1:5173', { timeout: 30000 });
  await settings();
  assert.equal(await button('绑定目录').isDisabled(), true);
  await button('切换为自主权限').click();
  await button('绑定目录').click();
  await page.getByRole('checkbox', { name: /信任此目录/ }).check();
  await page.getByText('compare', { exact: true }).waitFor();
  await page.getByLabel('同步授权范围').selectOption('project');
  const autoSync = page.getByRole('checkbox', { name: '自动同步新增与变更' });
  assert.equal(await autoSync.isChecked(), false);
  await autoSync.check();
  await shot('settings');
  await button('增量同步').click();
  await button('暂停').click();
  await shot('paused');
  await button('恢复').click();
  await page.getByText('已同步 2 份资料。').waitFor();
  await button('操作历史 · 1').click();
  await button('撤销').click();
  await button('确认撤销').click();
  await page.getByText('已撤销', { exact: true }).waitFor();
  const calls = await page.evaluate(() => window.calls);
  assert.equal(calls.filter(call => call === 'library').length, 2);
  assert.deepEqual(calls.find(call => call.type === 'autoSync'), { type: 'autoSync', enabled: true });
  assert.deepEqual(calls.find(call => call.type === 'sync'), { type: 'sync', grant: 'project' });
  await button('关闭设置').click();
  const input = page.getByLabel('输入问题或自己的判断');
  await input.fill('记下要点，再标出待核原文。');
  await page.evaluate(() => window.syncChange('other'));
  assert.equal(await page.evaluate(() => window.calls.length), calls.length);
  await page.evaluate(() => window.syncChange('chat'));
  await page.waitForFunction(() => window.calls.filter(call => call === 'library').length === 3);
  assert.equal(await input.inputValue(), '记下要点，再标出待核原文。');
  await button('发送').click();
  await page.getByText('是否计入排队时间？', { exact: true }).waitFor();
  await shot('dialectica');
  await tab('手稿笔记').click();
  await page.getByText('小Z：计时起点尚需核对').waitFor();
  await page.getByRole('article').getByRole('button', { name: '写下我的判断' }).click();
  assert.equal(await page.getByTestId('dialectica-original-claim').innerText(), '从请求抵达开始计时。');
  await tab('手稿笔记').click();
  await page.getByLabel('新增手稿笔记').fill('我的未完成推导');
  await input.fill('把对照表改好，再并排打开两页。');
  await button('发送').click();
  await button('允许本次操作').waitFor();
  await input.fill('这段话我还没写完');
  await shot('approval');
  await button('允许本次操作').click();
  await page.locator('.px-dual-reader--active p').filter({ hasText: '计时口径 · 第 3 页正文' }).waitFor();
  await page.locator('.px-dual-reader--active p').filter({ hasText: '排队时间 · 第 5 页正文' }).waitFor();
  await shot('reader');
  assert.equal(await input.inputValue(), '这段话我还没写完');
  await button('下一页').click();
  const figure = page.locator('.px-figure-canvas');
  await figure.evaluate(el => el.scrollIntoView({ block: 'start' }));
  const box = await figure.boundingBox();
  await page.mouse.move(box.x + box.width * .05, box.y + box.height * .1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .43, box.y + box.height * .27);
  await page.mouse.up();
  await button('问小Z').click();
  assert.equal(await input.inputValue(), '这段话我还没写完');
  assert.equal(await page.evaluate(() => window.turns.length), 2);
  await input.fill('看看左边蓝框的原图，跟右边的表格口径一致吗？');
  await button('发送').click();
  const first = button('回到原文 · 计时口径 · 第 3 页');
  const second = button('回到原文 · 排队时间 · 第 3 页');
  await first.waitFor();
  await second.waitFor();
  const turn = await page.evaluate(() => window.turns.at(-1));
  assert.deepEqual(turn.workbench, {
    mode: '专注工作台', panel: '原文阅读', boardVisible: false,
    primary: { resourceId: '0', revision: 'v1', page: 4 },
    secondary: { resourceId: '1', revision: 'v1', page: 5 },
  });
  assert.equal(turn.selection.quote, '');
  assert.ok(turn.selection.region.width > .3);
  assert.equal(turn.sources, undefined);
  await second.scrollIntoViewIfNeeded();
  await shot('two-citations');
  await input.fill('保留这条新问题');
  const crop = button('回到原文 · 计时口径 · 第 4 页 · 局部');
  const full = button('回到原文 · 计时口径 · 第 4 页 · 原图');
  await crop.click();
  const region = page.getByTestId('citation-region');
  await region.waitFor();
  await page.waitForFunction(() => {
    const rect = document.querySelector('[data-testid="citation-region"]')?.getBoundingClientRect();
    const view = document.querySelector('.px-reader__scroll').getBoundingClientRect();
    return rect && rect.top >= view.top && rect.bottom <= view.bottom;
  });
  await shot('image-citation');
  assert.equal(await input.inputValue(), '保留这条新问题');
  assert.ok((await page.evaluate(() => window.saved.selectedAnchor.region.y)) < .2);
  await full.click();
  await region.waitFor({ state: 'detached' });
  await page.waitForFunction(() => {
    const rect = document.querySelector('.px-figure-canvas')?.getBoundingClientRect();
    return rect && Math.abs(rect.top - document.querySelector('.px-reader__scroll').getBoundingClientRect().top) < 2;
  });
  assert.equal(await page.locator('.px-region-box').count(), 0);
  assert.equal(await page.evaluate(() => window.turns.length), 3);
  await second.click();
  await page.getByLabel('第 3 页正文').getByText('排队时间 · 第 3 页正文').waitFor();
  await first.click();
  await page.getByTestId('citation-highlight').filter({ hasText: '计时口径' }).waitFor();
  await tab('手稿笔记').click();
  assert.equal(await page.getByLabel('新增手稿笔记').inputValue(), '我的未完成推导');
  await button('沉浸课堂').click();
  await page.setViewportSize({ width: 900, height: 620 });
  await settings();
  await button('解除绑定').waitFor();
  assert.equal(await autoSync.isChecked(), true);
  await button('暂停').click();
  await page.getByText(/可能产生费用/).waitFor();
  await shot('classroom');
  await button('恢复').click();
  await page.getByText('查看结果', { exact: true }).click();
  await page.getByText('第 3 页未说明排队时间。').waitFor();
  await button('解除绑定').click();
  await button('绑定目录').waitFor();
  assert.equal(await autoSync.count(), 0);
  await button('绑定目录').click();
  assert.equal(await autoSync.isChecked(), false);
  await button('关闭设置').click();
  await page.getByLabel('沉浸课堂提问输入').fill('再看一次写入范围');
  await button('提问').click();
  await button('查看并确认操作').click();
  await button('拒绝').click();
  await page.getByText('已拒绝该操作').waitFor();
  assert.deepEqual(await page.evaluate(() => window.calls.filter(call => call.id === 'write').map(call => call.allowed)), [true, false]);
  assert.equal(await page.evaluate(() => { window.unmount(); return 'notifyChange' in window; }), false);
  assert.deepEqual(errors, []);
  console.log('Agent UI: passed.');
} catch (error) {
  await shot('error');
  throw error;
} finally {
  await browser.close();
  await server.close();
}
