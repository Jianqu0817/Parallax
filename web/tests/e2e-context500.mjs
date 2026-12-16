import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const out = join(import.meta.dirname, '../evidence/v2-beta2/context500');
await mkdir(out, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 5188, strictPort: true } });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  await server.listen();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  // Supply only the host at the public mount boundary. No desktop, model or credentials.
  await page.route('**/src/main.tsx', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `
      import { mountWorkbench } from '/src/mount.tsx';
      localStorage.setItem('parallax.ui.prefs.v2',JSON.stringify({
        soundEnabled:false, splashEnabled: false, hasSeenFirstLaunch: true, xiaoZMode:'hidden'
      }));
      const settings = {
        model:'GLM-5.3-Flash', api:'anthropic-messages', baseUrl:'https://example.invalid',
        contextWindow:65536, maxTokens:8192
      };
      const discussion = {
        discussion:'正在核对：预测误差降低，按时交付是否一定更多？\\n小Z 已提示：把两次执行顺序并排列出来。\\n关联材料：《调度练习》第 3 页，表 2。',
        correction:'', estimatedInput:342191, maxOutput:65536, keptFrom:'第 42 轮',
        stopReason:'stop', inputTokens:341980, outputTokens:126
      };
      window.calls = [];
      mountWorkbench(document.getElementById('root'), {
        async open() { return {conversationId:'study', access:'read', history:[]}; },
        async loadWorkspace() {
          return {selectedCompareSources:[{resourceId:'练习', revision:'v1'}],
            selectedAnchor:{resourceId:'练习',revision:'v1',quote:'两次顺序相同',page:3}};
        },
        async getModelSettings() {
          return {...(window.payload ?? settings), thinking:window.thinking ?? 'server', hasKey:true};
        },
        async saveModelSettings(payload) { window.payload = payload; return {hasKey:true}; },
        async getDiscussion(id) { if (id !== 'study') throw Error('wrong id'); return {...discussion}; },
        async correctDiscussion(id, correction) {
          if (window.rejectEdit) throw Error('未保存，请重试');
          discussion.correction = correction;
          return this.getDiscussion(id);
        },
        async cancel() { window.ready(true); },
        async *run(turn) {
          window.calls.push(turn);
          const turnId = turn.turnId;
          yield {turnId, seq:1, type:'context', phase:'compacting'};
          const cancelled = await new Promise((resolve) => window.ready = resolve);
          if (cancelled) {
            yield {turnId, seq:2, type:'end', status:'cancelled', reason:'已停止'};
            return;
          }
          yield {turnId, seq:2, type:'context', phase:'ready'};
          await new Promise((resolve) => window.reply = resolve);
          yield {turnId, seq:3, type:'delta', text:'把两次执行顺序并排列出来。'};
          yield {turnId, seq:4, type:'end', status:'completed'};
        }
      });
    `,
  }));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const screenshot = (name) => page.screenshot({ path: join(out, name + '.png') });
  const openSettings = async () => {
    await button('设置').click();
    await button('模型配置').click();
    await page.locator('.px-profile-summary').waitFor();
  };
  const limit = page.getByLabel('单次输出上限');
  const vision = page.getByRole('checkbox', { name: '按需查看 PDF 原图' });
  const preset = button('学习与研究 · 500K');
  await page.goto('http://127.0.0.1:5188');
  await openSettings();
  assert.equal(await vision.isChecked(), true);
  await vision.uncheck();
  await screenshot('00-vision');
  assert.equal(await limit.inputValue(), '8192');
  assert.equal(await preset.getAttribute('aria-pressed'), 'false');
  await preset.click();
  assert.equal(await limit.inputValue(), '65536');
  assert.equal(await limit.isEditable(), false);
  assert.match(await page.locator('.px-profile-summary').innerText(), /8,192.*由服务端决定/);
  await page.waitForFunction(() => {
    const pill = document.querySelector('.px-profile-row .selection-pill');
    return pill && Math.abs(pill.getBoundingClientRect().x - pill.parentElement.getBoundingClientRect().x) < 0.5;
  });
  await screenshot('01-profile-change');
  await button('自定义').click();
  assert.equal(await limit.inputValue(), '8192');
  await preset.click();
  await button('保存配置').click();
  await page.getByRole('dialog', { name: '设置', exact: true }).waitFor({ state:'hidden' });
  assert.deepEqual(await page.evaluate(() => window.payload), {
    model:'GLM-5.3-Flash', api:'anthropic-messages', baseUrl:'https://example.invalid',
    contextWindow:500000, maxTokens:65536, contextProfile:'study-500k', searchMode:'free', vision:false,
  });
  await page.evaluate(() => { window.thinking = 'enabled'; });
  await openSettings();
  assert.equal(await vision.isChecked(), false);
  await vision.check();
  assert.match(await page.locator('.px-profile-summary').innerText(), /500,000.*65,536.*已明确启用/);
  await page.setViewportSize({ width:900, height:620 });
  await screenshot('02-profile-reopen');
  await page.getByLabel('模型名称').fill('another-model');
  assert.equal(await vision.isChecked(), false);
  await vision.check();
  assert.equal(await preset.count(), 0);
  assert.equal(await limit.inputValue(), '');
  await limit.fill('6000');
  await button('保存配置').click();
  await page.getByRole('dialog', { name: '设置', exact: true }).waitFor({ state:'hidden' });
  assert.deepEqual(await page.evaluate(() => window.payload), {
    model:'another-model',api:'anthropic-messages',baseUrl:'https://example.invalid',maxTokens:6000,searchMode:'free',vision:true
  });
  await openSettings();
  assert.equal(await vision.isChecked(), true);
  await button('关闭设置').click();
  await page.setViewportSize({ width:1366, height:768 });
  await button('讨论方式').click();
  await page.getByLabel(/仅使用选段/).check();
  await button('收起讨论方式').click();
  await page.getByText('仅用所选片段，不查整页').waitFor();
  await page.getByLabel('输入问题或自己的判断').fill('两次的误差我已经算好了，只给一个线索。');
  await button('发送').click();
  const progress = page.getByText('正在整理前文，原对话仍可回看');
  await progress.waitFor();
  const [turn] = await page.evaluate(() => window.calls);
  assert.deepEqual(turn.sources, []);
  assert.equal(turn.selection.quote, '两次顺序相同');
  await screenshot('03-progress');
  await page.evaluate(() => window.ready());
  await progress.waitFor({ state:'detached' });
  await page.evaluate(() => window.reply());
  await page.locator('[data-turn-status="completed"]').waitFor();
  await button('当前讨论').click();
  const edit = page.getByLabel('我的纠正');
  const text = '顺序我也比过了。下一步只检查准入条件，不要先给答案。';
  await edit.fill(text);
  await page.evaluate(() => { window.rejectEdit = true; });
  await button('保存纠正').click();
  await page.getByRole('alert').getByText('未保存，请重试').waitFor();
  assert.equal(await edit.inputValue(), text);
  await page.evaluate(() => { window.rejectEdit = false; });
  await button('保存纠正').click();
  await page.getByText('已保存纠正').waitFor();
  await page.getByText('高级详情').click();
  assert.match(await page.locator('dialog dl').innerText(), /342,191[\s\S]*第 42 轮[\s\S]*65,536[\s\S]*341,980[\s\S]*126[\s\S]*stop/);
  await screenshot('04-discussion');
  await page.keyboard.press('Escape');
  await button('设置').click();
  await button('深海夜色').click();
  await button('关闭设置').click();
  await page.setViewportSize({ width:900, height:620 });
  await button('当前讨论').click();
  await edit.waitFor();
  assert.equal(await edit.inputValue(), text);
  await screenshot('05-discussion-dark');
  await edit.fill('');
  await button('清除纠正').click();
  await page.getByText('已清除纠正').waitFor();
  await button('关闭当前讨论').click();
  assert.equal(await page.evaluate(() => window.calls.length), 1);
  await page.setViewportSize({ width:1920, height:1080 });
  await button('沉浸课堂').click();
  await button('恢复自动检索资料').click();
  await page.getByLabel('沉浸课堂提问输入').fill('这次直接讲，可以查我勾选的练习。');
  await button('提问').click();
  await page.locator('.vn-dock__speech').getByText('正在整理前文，原对话仍可回看').waitFor();
  assert.deepEqual(await page.evaluate(() => window.calls[1].sources), [{resourceId:'练习', revision:'v1'}]);
  await screenshot('06-immersive');
  await button('停止').click();
  await page.locator('.vn-dock__speech').getByText('已停止').waitFor();
  assert.equal(await progress.count(), 0);
  await button('当前讨论').click();
  await edit.waitFor();
  assert.equal(await edit.inputValue(), '');
  assert.deepEqual(errors, []);
  console.log('PASS: profile, payload, readback, retrieval off/on, transient progress, correction, error, clear, immersive cancellation.');
} finally {
  await browser.close();
  await server.close();
}
