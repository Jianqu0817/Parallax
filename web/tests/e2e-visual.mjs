import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const EVIDENCE_DIR = path.join(WEB_DIR, 'evidence');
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
  throw new Error(`Vite server did not respond within ${timeoutMs}ms`);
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
  const consoleErrors = [];

  try {
    await waitForServer(URL);

    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
      args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader'],
    });

    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('.px-shell');
    await page.waitForTimeout(400);

    // 1. Default workbench screenshot (1920x1080)
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-workbench-default-1920.png') });

    // 2. Open synthetic paper page 3 and verify quiet reading makes 0 model runs
    await page.getByRole('button', { name: '打开合成论文第 3 页' }).click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]');
    assert.match(await page.locator('[data-testid="reader-page-indicator"]').innerText(), /第 3 \/ 5 页/);

    // Flip pages silently
    await page.getByRole('button', { name: '下一页' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="reader-page-indicator"]')?.textContent?.includes('第 4'));
    await page.getByRole('button', { name: '上一页' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="reader-page-indicator"]')?.textContent?.includes('第 3'));

    const runsAfterQuietRead = await page.evaluate(() => window.__PARALLAX_DEMO__?.getRunCount() ?? -1);
    assert.equal(runsAfterQuietRead, 0, 'Quiet reading must trigger 0 model runs');

    // 3. Select quote on page 3 -> Ask Xiao Z -> Streamed answer -> Citation jump
    await page.locator('.px-quick-sentence-btn', { hasText: '表 3 的服务时间不含排队等待。' }).click();
    await page.getByRole('button', { name: '问小Z' }).click();
    assert.equal(await page.getByLabel('输入问题或自己的判断').inputValue(), '', 'Ask Xiao Z binds selection without overwriting draft');
    await page.getByLabel('输入问题或自己的判断').fill('表 3 的服务时间包含排队吗？');
    await page.getByRole('button', { name: '发送' }).click();

    await page.waitForSelector('.px-msg-ai[data-turn-status="completed"]', { timeout: 10000 });
    const aiText = await page.locator('.px-msg-ai__body').first().innerText();
    assert.ok(aiText.includes('不能直接当作端到端延迟'), 'AI answer should contain expected text');

    // Click citation jump button -> check highlight on Page 3 at 1366x768
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: /回到原文 · .+ · 第 3 页/ }).first().click();
    await page.waitForSelector('[data-testid="citation-highlight"]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-paper-qa-and-citation-1366.png') });

    // 3b. Trigger formal assessment (host.assess) on the user's turn at 1366x768
    await page.getByRole('button', { name: '正式评估' }).first().click();
    await page.waitForSelector('.px-assess-form');
    await page.getByLabel('评估目标').fill('核对表 3 服务时间与排队延迟的测量口径');
    await page.getByLabel('任务背景').fill('第 3 页表 3 口径确认');
    await page.getByRole('button', { name: '开始独立评估' }).click();
    await page.waitForSelector('.px-assess-report[data-assess-status="completed"]', { timeout: 10000 });
    const assessReportText = await page.locator('.px-assess-report').innerText();
    assert.ok(assessReportText.includes('能力判定'), 'Formal assessment report should render judgment');
    assert.ok(assessReportText.includes('表 3 的服务时间包含排队吗'), 'Report should quote user turn');
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '07-formal-assessment-1366.png') });

    // 4. Inspect chalkboard at 1920x1080, then Dialectica comparison
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.getByRole('button', { name: /查看白板/ }).first().click();
    await page.waitForSelector('[data-board-id="latency"]');

    await page.getByRole('tab', { name: /辨析/ }).click();
    const myClaim = '只要输出长度预测更准，按时交付的请求就一定更多。';
    await page.getByLabel('输入我的判断').fill(myClaim);
    await page.getByRole('button', { name: '保存原话并进入辨析' }).click();

    await page.waitForSelector('[data-testid="dialectica-original-claim"]');
    await page.waitForFunction(
      () => document.querySelectorAll('.px-msg-ai[data-turn-status="completed"]').length >= 2,
      { timeout: 12000 },
    );
    assert.equal(await page.locator('[data-testid="dialectica-original-claim"]').innerText(), myClaim);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-blackboard-and-dialectica-1920.png') });

    // Return to Page 3 reading position
    await page.getByRole('button', { name: /返回阅读位置/ }).click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]');
    assert.match(await page.locator('[data-testid="reader-page-indicator"]').innerText(), /第 3 \/ 5 页/);

    // 5. Switch to Immersive Classroom -> verify Xiao Z and forest-green chalkboard preserved
    await page.getByRole('button', { name: '沉浸课堂' }).click();
    await page.waitForSelector('.vn-stage');
    await page.getByRole('tab', { name: /板书/ }).click();
    await page.waitForSelector('[data-board-id="latency"]');
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-immersive-classroom-1920.png') });

    // 6. Switch to Pure Research mode + dark theme + celadon palette at 1366x768
    await page.getByRole('button', { name: '纯研究' }).click();
    await page.waitForSelector('.px-shell[data-display-mode="research"]');
    assert.equal(await page.locator('[data-persona="zhipu_xiaoz"]').count(), 0, 'Research mode hides avatar');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '深海夜色' }).click();
    await page.locator('dialog[open] button[data-palette="celadon"]').click();
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '05-research-mode-dark-1366.png') });

    // 7. Switch back to light/clair/focus at narrow 820x720 and test approval + deny + permission deny
    await page.getByRole('button', { name: '专注工作台' }).click();
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '澄明浅色' }).click();
    await page.locator('dialog[open] button[data-palette="clair"]').click();
    await page.getByLabel('演示异常状态').selectOption('approval');
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();

    await page.setViewportSize({ width: 820, height: 720 });
    await page.getByLabel('输入问题或自己的判断').fill('请帮我把对照实验参数写入记录');
    await page.getByRole('button', { name: '发送' }).click();

    await page.waitForSelector('.px-approval-card', { timeout: 10000 });
    await page.getByRole('button', { name: '拒绝' }).click();
    await page.waitForFunction(
      () => document.body.innerText.includes('已拒绝该操作') && document.body.innerText.includes('未执行写入'),
      { timeout: 10000 },
    );
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '06-states-approval-narrow-820.png') });

    // Verify permission elevation denial & tool failure & source unavailable
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByLabel('演示异常状态').selectOption('deny_elevation');
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.locator('.px-access-btn').click();
    await page.getByRole('menuitemradio', { name: /完全访问/ }).click();
    await page.waitForSelector('.px-banner');
    assert.match(await page.locator('.px-banner').innerText(), /宿主未授予/);

    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByLabel('演示异常状态').selectOption('tool_failure');
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.getByLabel('输入问题或自己的判断').fill('请运行受控验算');
    await page.getByRole('button', { name: '发送' }).click();
    await page.waitForSelector('.px-msg-ai[data-turn-status="failed"]', { timeout: 10000 });
    assert.ok((await page.locator('.px-msg-ai[data-turn-status="failed"]').last().innerText()).includes('工具执行失败'));

    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByLabel('演示异常状态').selectOption('source_unavailable');
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.getByRole('tab', { name: '原文阅读' }).click();
    await page.getByRole('button', { name: '下一页' }).click();
    await page.waitForSelector('.px-error-box');
    assert.match(await page.locator('.px-error-box').innerText(), /资料不可用/);

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    console.log('E2E_ALL_PASSED', {
      screenshots: 6,
      pageErrors: pageErrors.length,
      consoleErrors: consoleErrors.length,
    });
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
