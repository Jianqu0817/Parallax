import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const EVIDENCE_DIR = path.join(WEB_DIR, 'evidence', 'v04');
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

    // 1. Open Research Workbench -> approve seeded synthetic replay experiment + foreground chat still works
    await page.getByRole('button', { name: '问题与受托研究' }).click();
    await page.waitForSelector('[data-testid="question-text-q-1"]');
    await page.getByRole('button', { name: '批准本次操作' }).first().click();
    await page.waitForFunction(() => document.body.innerText.includes('合成回放观察'));

    // Also test foreground discussion continuing alongside research task
    await page.getByLabel('输入问题或自己的判断').fill('排除了端侧后，先只看排序不变的情况。');
    await page.getByRole('button', { name: '发送' }).click();
    await page.waitForSelector('.px-msg-ai[data-turn-status="completed"]', { timeout: 10000 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-question-and-tasks-1920.png') });

    // 2. Start a new task, narrow scope, then deny experiment at narrow 820x720
    await page.setViewportSize({ width: 820, height: 720 });
    await page.getByRole('button', { name: '启动后台研究' }).click();
    await page.waitForSelector('[aria-label="后台操作授权请求"]');
    await page.getByRole('button', { name: '收窄范围' }).first().click();
    await page.getByLabel('收窄后范围').fill('仅核对表 3 与排名不变反例，不含端侧');
    await page.getByRole('button', { name: '应用新范围' }).click();
    await page.getByRole('button', { name: '拒绝（保留已完成证据）' }).first().click();
    await page.waitForFunction(() => document.body.innerText.includes('已拒绝实验授权'));
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-narrow-and-deny-820.png') });

    assert.equal(pageErrors.length, 0);
    console.log('E2E_V04_PASSED', { screenshots: 2, pageErrors: 0 });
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
