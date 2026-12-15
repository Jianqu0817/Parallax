import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const EVIDENCE_DIR = path.join(WEB_DIR, 'evidence', 'v05');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'http://127.0.0.1:5173/';

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Vite timeout');
}

async function run() {
  await mkdir(EVIDENCE_DIR, { recursive: true });
  const vite = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32' ? ['/c', 'npm', 'run', 'dev'] : ['run', 'dev'],
    { cwd: WEB_DIR, stdio: 'pipe' },
  );

  let browser;
  const pageErrors = [];

  try {
    await waitForServer(URL);
    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
      args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader'],
    });
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.px-shell');

    // 0. Recall toggle in Composer must default to empty questionId (never auto-select q-1)
    await page.getByRole('button', { name: '回查改判' }).click();
    const recallSelect = page.getByLabel('选择回查问题');
    assert.equal(await recallSelect.inputValue(), '', 'Recall question selector must default to all history ("")');
    await page.getByRole('button', { name: '回查改判：开' }).click();

    // 1. Approve seeded experiment and explicitly save completed observation from ResearchPanel -> inspect in Memory Center
    await page.getByRole('button', { name: '问题与受托研究' }).click();
    await page.waitForSelector('[data-testid="question-text-q-1"]');
    await page.getByRole('button', { name: '批准本次操作' }).first().click();
    await page.waitForFunction(() => document.body.innerText.includes('合成回放观察'));
    await page.getByRole('button', { name: '保存实验结果到记忆中心' }).first().click();
    await page.waitForFunction(() => document.body.innerText.includes('已保存到记忆中心'));
    await page.getByRole('button', { name: '前往记忆中心查看' }).first().click();

    await page.waitForSelector('[aria-label="外部文件修订差异"]');
    await page.waitForSelector('[data-memory-id="mem-idea-2"]');
    await page.waitForFunction(() => document.body.innerText.includes('任务 #task-seed-1'));

    // Also save a personal idea explicitly linked to q-1
    await page.getByLabel('关联研究问题').selectOption('q-1');
    await page.getByLabel('新增判断或偏好内容').fill('仅当排序不变时，减小长度预测误差不会改善吞吐。');
    await page.getByRole('button', { name: '记入记忆中心' }).click();
    await page.waitForFunction(() =>
      document.body.innerText.includes('仅当排序不变时，减小长度预测误差不会改善吞吐。'),
    );

    const ideaCard = page.locator('[data-memory-id="mem-idea-2"]');
    await ideaCard.getByRole('button', { name: '展开来源与条件' }).click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-memory-timeline-1920.png') });

    // 2. Accept external diff -> external diff section closes and mem-idea-2 updates
    await page.getByRole('button', { name: '采纳外部修改' }).click();
    await page.waitForFunction(() => !document.querySelector('[aria-label="外部文件修订差异"]'));
    await page.waitForFunction(() =>
      document.body.innerText.includes('仅当预测精度提升改变了调度排序、准入或抢占决策时'),
    );

    // 3. Revise (Aufheben) mem-idea-2 -> creates superseding revision and marks mem-idea-2 superseded
    await page.locator('[data-memory-id="mem-idea-2"]').getByRole('button', { name: '基于此条改判（Aufheben）' }).click();
    await page.getByLabel('修订后判断').fill('在纯按预测排序调度下，MAE 改善不改变按时交付数。');
    await page.getByLabel('旧判断仍成立的条件').fill('仅在调度器不依赖预测值绝对阈值准入时成立');
    await page.getByRole('button', { name: '保存修订（保留旧版）' }).click();
    await page.waitForFunction(() =>
      document.querySelector('[data-memory-id="mem-idea-2"]')?.getAttribute('data-memory-status') === 'superseded',
    );

    // 4. Withdraw mem-pref-1 and run rebuild -> must stay hidden
    await page.locator('[data-memory-id="mem-pref-1"]').getByRole('button', { name: '撤回' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-memory-id="mem-pref-1"]'));
    await page.getByRole('button', { name: '重建索引' }).click();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('[data-memory-id="mem-pref-1"]').count(), 0, 'Rebuild must not resurrect withdrawn item');

    // 5. Switch global -> sees mem-proj-other, then switch isolated at 1366x768 -> hides it
    await page.getByRole('button', { name: '授权全局 (global)' }).click();
    await page.waitForSelector('[data-memory-id="mem-proj-other"]');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: '完全隔离 (isolated)' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-memory-id="mem-proj-other"]'));
    const badge = await page.getByTestId('memory-range-badge').innerText();
    assert.ok(badge.includes('完全隔离'));
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-isolation-and-diff-1366.png') });

    // 6. Switch to dark theme + pure research mode at 1366x768
    await page.getByRole('button', { name: '纯研究' }).click();
    await page.waitForSelector('.px-shell[data-display-mode="research"]');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '深海夜色' }).click();
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-dark-research-memory-1366.png') });

    assert.equal(pageErrors.length, 0);
    console.log('E2E_V05_PASSED', { screenshots: 3, pageErrors: 0 });
  } finally {
    if (browser) await browser.close();
    if (process.platform === 'win32' && vite.pid) {
      spawn('taskkill', ['/pid', String(vite.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      vite.kill();
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
