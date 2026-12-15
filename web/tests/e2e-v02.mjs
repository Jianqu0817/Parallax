import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const EVIDENCE_DIR = path.join(WEB_DIR, 'evidence', 'v02');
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
  throw new Error(`Vite server timeout`);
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

    // 1. Open Library -> import files -> search bilingual query comparing Alpha & Beta
    await page.getByRole('button', { name: /资料库与跨论文检索/ }).click();
    await page.waitForSelector('.px-lib-item');
    await page.getByRole('button', { name: '导入文件' }).click();
    await page.waitForFunction(() => document.body.innerText.includes('Gamma'));

    await page.getByLabel('选择 a@r1 参与比较').check();
    await page.getByLabel('选择 b@r1 参与比较').check();
    await page.getByLabel('跨论文检索问题').fill('哪些方法真正降低了端到端延迟？');
    await page.getByRole('button', { name: '检索并比较' }).click();
    await page.waitForSelector('.px-compare-table');
    await page.waitForSelector('.px-limit-box');

    // Open PaperCard for Alpha
    await page.getByRole('button', { name: '查看论文卡' }).first().click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-library-comparison-1920.png') });

    // 2. Dual reading Alpha p.3 + Beta p.5 + figure region box selection at 1366x768
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: '回看第 3 页' }).first().click();
    await page.waitForSelector('.px-figure-canvas');
    await page.getByRole('button', { name: '框选区块 #1' }).click();
    await page.waitForSelector('.px-selection-bar');
    await page.getByRole('button', { name: '并读第二篇' }).click();
    await page.waitForSelector('.px-secondary-pane');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-dual-reader-region-1366.png') });

    // Verify "问小Z" preserves user's existing draft instead of overwriting it
    await page.getByLabel('输入问题或自己的判断').fill('我的原始草稿：');
    await page.getByRole('button', { name: '问小Z' }).click();
    assert.equal(await page.getByLabel('输入问题或自己的判断').inputValue(), '我的原始草稿：');

    // Verify 0 quiet runs after library + dual read + region select
    const runs = await page.evaluate(() => window.__PARALLAX_DEMO__?.getRunCount() ?? -1);
    assert.equal(runs, 0, 'Library search and dual quiet reading must trigger 0 model runs');

    // 3. Narrow 820x720 + restricted gap & failed scanned PDF view
    await page.setViewportSize({ width: 820, height: 720 });
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByLabel('演示异常状态').selectOption('source_unavailable');
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.getByRole('tab', { name: /资料库/ }).click();
    await page.getByRole('button', { name: '检索并比较' }).click();
    await page.waitForSelector('.px-gap-box');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-gap-and-failed-820.png') });

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    console.log('E2E_V02_PASSED', { screenshots: 3, pageErrors: 0 });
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
