import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const EVIDENCE_DIR = path.join(WEB_DIR, 'evidence', 'v03');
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

    // 1. Open paper page 3, set draft & L2 help ceiling, then branch to short lesson
    await page.getByRole('button', { name: '打开合成论文第 3 页' }).click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]');
    await page.getByLabel('输入问题或自己的判断').fill('我的草稿：先看表 3 再补排队论');
    await page.getByLabel('帮助深度上限').selectOption('2');

    await page.getByRole('tab', { name: /路线/ }).click();
    await page.waitForSelector('[aria-label="任务图节点"]');
    await page.getByRole('button', { name: '拒绝，保留原主线' }).click();
    await page.getByRole('button', { name: /开临时短课/ }).click();
    await page.waitForSelector('[aria-label="分支返回点"]');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-roadmap-branch-1920.png') });

    // 2. Return to original task -> verify page 3, draft, and L2 restored!
    await page.getByRole('button', { name: '返回原任务与位置' }).click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]');
    assert.equal(await page.getByLabel('输入问题或自己的判断').inputValue(), '我的草稿：先看表 3 再补排队论');
    assert.equal(await page.getByLabel('帮助深度上限').inputValue(), '2');

    // 3. Switch to Roadmap cognitive cards at 1366x768 & filter due-only
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('tab', { name: /路线/ }).click();
    await page.waitForSelector('[aria-label="证据式认知卡"]');
    await page.getByLabel('仅看到期复习').check();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-cognitive-cards-1366.png') });

    assert.equal(pageErrors.length, 0);
    console.log('E2E_V03_PASSED', { screenshots: 2, pageErrors: 0 });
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
