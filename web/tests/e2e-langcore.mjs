import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const ROUND2_DIR = path.join(WEB_DIR, 'evidence', 'clair', 'round2');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'http://127.0.0.1:5174/';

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
  throw new Error(`Vite server on 5174 did not respond within ${timeoutMs}ms`);
}

async function dismissSplash(page) {
  await page.waitForSelector('.px-brand-splash', { timeout: 5000 });
  await page.mouse.click(120, 88);
  await page.waitForSelector('.px-brand-splash', { state: 'detached', timeout: 4000 });
  await page.waitForSelector('.px-shell', { timeout: 5000 });
}

async function assertVisibleLangCoreCanvas(scopeLocator, label) {
  const avatar = scopeLocator.locator('[data-persona="zhipu_xiaoz"]');
  await avatar.waitFor({ state: 'attached', timeout: 15000 });
  await scopeLocator
    .locator('[data-persona="zhipu_xiaoz"][data-rig="langcore"]')
    .waitFor({ state: 'attached', timeout: 15000 });

  assert.equal(
    await avatar.getAttribute('data-rig'),
    'langcore',
    `${label}: expected data-rig="langcore"`,
  );

  const canvas = scopeLocator.locator('canvas.lesson-avatar__inochi');
  assert.equal(await canvas.count(), 1, `${label}: expected single canvas.lesson-avatar__inochi`);

  const visibility = await canvas.evaluate((el) => getComputedStyle(el).visibility);
  assert.notEqual(visibility, 'hidden', `${label}: canvas visibility must not be hidden`);

  const box = await canvas.boundingBox();
  assert.ok(
    box && box.width > 40 && box.height > 40,
    `${label}: canvas boundingBox too small: ${JSON.stringify(box)}`,
  );

  const fallbackImgCount = await scopeLocator.locator('.lesson-avatar__image').count();
  assert.equal(
    fallbackImgCount,
    0,
    `${label}: expected 0 .lesson-avatar__image nodes when LangCore is active`,
  );

  return { avatar, canvas };
}

async function assertNonBlankPng(page, buffer, label) {
  assert.ok(buffer.length > 2000, `${label}: PNG buffer too small (${buffer.length} bytes)`);
  const b64 = buffer.toString('base64');
  const stats = await page.evaluate(async (base64) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = `data:image/png;base64,${base64}`;
    });
    const offscreen = document.createElement('canvas');
    offscreen.width = img.naturalWidth;
    offscreen.height = img.naturalHeight;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return { width: 0, height: 0, nonTransparent: 0, variance: 0 };
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
    let nonTransparent = 0;
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      const a = data[i + 3];
      if (a > 10) nonTransparent++;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      count++;
    }
    const mean = count ? sum / count : 0;
    const variance = count ? sumSq / count - mean * mean : 0;
    return {
      width: offscreen.width,
      height: offscreen.height,
      nonTransparent,
      variance,
    };
  }, b64);

  assert.ok(
    stats.width > 40 && stats.height > 40,
    `${label}: PNG dimensions too small (${stats.width}x${stats.height})`,
  );
  assert.ok(
    stats.nonTransparent > 20,
    `${label}: PNG has too few non-transparent pixels (${stats.nonTransparent})`,
  );
  assert.ok(
    stats.variance > 5,
    `${label}: PNG pixel variance too low (${stats.variance.toFixed(2)})`,
  );
}

async function run() {
  await mkdir(ROUND2_DIR, { recursive: true });

  const vite = spawn(
    process.platform === 'win32' ? 'cmd.exe' : 'npm',
    process.platform === 'win32'
      ? ['/c', 'npm', 'run', 'dev', '--', '--port', '5174', '--strictPort']
      : ['run', 'dev', '--', '--port', '5174', '--strictPort'],
    { cwd: WEB_DIR, stdio: 'pipe' },
  );

  let browser;
  const pageErrors = [];
  const consoleErrors = [];
  const xiaozResponses = [];
  const xiaozHttpErrors = [];

  try {
    await waitForServer(URL);

    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
      args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader'],
    });

    // ------------------------------------------------------------------
    // Normal run context (Tests 1 & 2)
    // ------------------------------------------------------------------
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      const url = res.url();
      if (url.includes('zhipu_xiaoz')) {
        xiaozResponses.push({ status: res.status(), url });
        if (res.status() >= 400) {
          xiaozHttpErrors.push(`${res.status()} ${url}`);
        }
      }
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await dismissSplash(page);
    await page.waitForTimeout(300);

    // ------------------------------------------------------------------
    // Test 1 — Workbench Companion (1920x1080, .px-xiaoz-float)
    // ------------------------------------------------------------------
    const floatScope = page.locator('.px-xiaoz-float');
    await floatScope.waitFor({ state: 'visible', timeout: 10000 });
    const { canvas: floatCanvas } = await assertVisibleLangCoreCanvas(
      floatScope,
      'Test 1 Workbench Companion',
    );

    const f0 = await floatCanvas.screenshot();
    await assertNonBlankPng(page, f0, 'Test 1 f0');

    await page.waitForTimeout(650);
    const f1 = await floatCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(f0, f1),
      0,
      'Test 1: expected breath/idle/blink motion between f0 and f1 (650ms)',
    );

    await page.mouse.move(200, 260);
    await page.waitForTimeout(250);
    await page.mouse.move(1750, 700);
    await page.waitForTimeout(250);
    const f2 = await floatCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(f1, f2),
      0,
      'Test 1: expected gaze response difference between f1 and f2',
    );

    const composerInput = page.getByLabel('输入问题或自己的判断');
    await composerInput.fill('请把第 3 页表 3 指标写到白板');
    await page.getByRole('button', { name: '发送' }).click();

    await page.waitForTimeout(220);
    const fSpeaking = await floatCanvas.screenshot();
    await assertNonBlankPng(page, fSpeaking, 'Test 1 speaking canvas');

    await page.waitForSelector('.px-msg-ai[data-turn-status="completed"]', { timeout: 12000 });
    await page.waitForTimeout(250);

    const workbenchShotPath = path.join(ROUND2_DIR, '06-langcore-workbench-live.png');
    const workbenchPng = await page.screenshot({ path: workbenchShotPath });
    await assertNonBlankPng(page, workbenchPng, '06-langcore-workbench-live.png');

    // ------------------------------------------------------------------
    // Test 2 — Immersive Classroom (1920x1080, .vn-stage__cast)
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '沉浸课堂' }).click();
    await page.waitForSelector('.vn-stage', { timeout: 8000 });

    const castScope = page.locator('.vn-stage__cast');
    await castScope.waitFor({ state: 'visible', timeout: 10000 });
    const { avatar: castAvatar, canvas: castCanvas } = await assertVisibleLangCoreCanvas(
      castScope,
      'Test 2 Immersive Classroom',
    );
    await page.waitForSelector(
      '.vn-stage__cast [data-framing="half"][data-closeup="true"][data-rig="langcore"]',
      { timeout: 10000 },
    );
    const framingGroup = page.getByRole('group', { name: '小Z 形象视角' });
    await framingGroup.waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(
      await framingGroup.getByRole('button', { name: '半身' }).getAttribute('aria-pressed'),
      'true',
      'Test 2: expected 半身 toggle pressed by default under RC4',
    );
    assert.equal(
      await framingGroup.getByRole('button', { name: '全身' }).getAttribute('aria-pressed'),
      'false',
      'Test 2: expected 全身 toggle unpressed by default under RC4',
    );

    // Ensure starting on 原文 (idle) then switch to 板书 (pointing) across ~3.6s sampling
    await page.getByRole('tab', { name: '原文' }).click();
    await page.waitForTimeout(250);
    assert.equal(
      await castAvatar.getAttribute('data-pose'),
      'idle',
      'Test 2: expected idle pose on 原文 tab',
    );

    const s0 = await castCanvas.screenshot();
    await assertNonBlankPng(page, s0, 'Test 2 s0');

    await page.waitForTimeout(700);
    const s1 = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(s0, s1),
      0,
      'Test 2: expected continuous animation between t=0 and t=700ms',
    );

    await page.waitForTimeout(700);
    const s2 = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(s1, s2),
      0,
      'Test 2: expected continuous animation between t=700ms and t=1400ms',
    );

    // Mouse gaze sweep
    await page.mouse.move(280, 260);
    await page.waitForTimeout(350);
    const sGazeLeft = await castCanvas.screenshot();
    await page.mouse.move(1760, 720);
    await page.waitForTimeout(350);
    const sGazeRight = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(sGazeLeft, sGazeRight),
      0,
      'Test 2: expected gaze sweep frame difference',
    );

    // Switch to 板书 (pointing)
    await page.getByRole('tab', { name: '板书' }).click();
    await page.waitForTimeout(700);
    assert.equal(
      await castAvatar.getAttribute('data-pose'),
      'point',
      'Test 2: expected point pose on 板书 tab when board has blocks',
    );
    const sPoint = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(sGazeRight, sPoint),
      0,
      'Test 2: expected frame difference when switching from idle gaze to pointing at 板书',
    );

    await page.waitForTimeout(450);
    const halfBodyCanvasBuf = await castCanvas.screenshot();
    await assertNonBlankPng(page, halfBodyCanvasBuf, 'Test 2 half-body canvas');
    const immersiveCloseupPath = path.join(ROUND2_DIR, '08-langcore-immersive-closeup.png');
    const immersiveCloseupPng = await page.screenshot({ path: immersiveCloseupPath });
    await assertNonBlankPng(page, immersiveCloseupPng, '08-langcore-immersive-closeup.png');

    // Switch to full-body (全身)
    await framingGroup.getByRole('button', { name: '全身' }).click();
    await page.waitForSelector('.vn-stage__cast [data-framing="full"][data-rig="langcore"]', {
      timeout: 5000,
    });
    await page.waitForSelector('.vn-stage__cast [data-closeup="true"]', {
      state: 'detached',
      timeout: 5000,
    });
    assert.equal(
      await castAvatar.getAttribute('data-closeup'),
      null,
      'Test 2: data-closeup attribute must be removed after clicking 全身',
    );
    await page.waitForTimeout(350);
    const fullBodyCanvasBuf = await castCanvas.screenshot();
    await assertNonBlankPng(page, fullBodyCanvasBuf, 'Test 2 full-body canvas');
    assert.notEqual(
      Buffer.compare(halfBodyCanvasBuf, fullBodyCanvasBuf),
      0,
      'Test 2: expected full-body canvas buffer to differ from half-body canvas buffer',
    );

    const immersiveFullPath = path.join(ROUND2_DIR, '07-langcore-immersive-full.png');
    const immersiveFullPng = await page.screenshot({ path: immersiveFullPath });
    await assertNonBlankPng(page, immersiveFullPng, '07-langcore-immersive-full.png');

    // Back to default half-body (半身)
    await framingGroup.getByRole('button', { name: '半身' }).click();
    await page.waitForSelector(
      '.vn-stage__cast [data-framing="half"][data-closeup="true"][data-rig="langcore"]',
      { timeout: 5000 },
    );
    assert.equal(
      await castAvatar.getAttribute('data-closeup'),
      'true',
      'Test 2: data-closeup="true" must restore after clicking 半身',
    );
    assert.equal(
      await castAvatar.getAttribute('data-rig'),
      'langcore',
      'Test 2: data-rig="langcore" must remain active after returning to 半身',
    );

    assert.equal(
      xiaozHttpErrors.length,
      0,
      `Expected ZERO HTTP >= 400 responses for zhipu_xiaoz, got: ${xiaozHttpErrors.join('; ')}`,
    );
    assert.ok(
      xiaozResponses.length > 0,
      'Expected zhipu_xiaoz network requests during normal run',
    );
    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.equal(
      consoleErrors.length,
      0,
      `Unexpected console errors: ${consoleErrors.join('; ')}`,
    );

    await context.close();

    // ------------------------------------------------------------------
    // Test 3 — Honest fallback only on true load failure
    // ------------------------------------------------------------------
    const fallbackCtx = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const fallbackPage = await fallbackCtx.newPage();
    const fallbackPageErrors = [];
    fallbackPage.on('pageerror', (err) => fallbackPageErrors.push(err.message));

    await fallbackPage.route('**/assets/personas/zhipu_xiaoz/langcore/rig.json', (route) =>
      route.abort(),
    );

    await fallbackPage.goto(URL, { waitUntil: 'domcontentloaded' });
    await dismissSplash(fallbackPage);

    const fallbackAvatar = fallbackPage.locator(
      '.px-xiaoz-float [data-persona="zhipu_xiaoz"][data-rig="sprite"]',
    );
    await fallbackAvatar.waitFor({ state: 'attached', timeout: 10000 });

    const fallbackImg = fallbackPage.locator('.px-xiaoz-float .lesson-avatar__image');
    await fallbackImg.waitFor({ state: 'visible', timeout: 10000 });
    const imgBox = await fallbackImg.boundingBox();
    assert.ok(
      imgBox && imgBox.width > 40 && imgBox.height > 40,
      `Test 3: fallback .lesson-avatar__image boundingBox invalid: ${JSON.stringify(imgBox)}`,
    );
    const imgLoaded = await fallbackImg.evaluate(
      (el) => el.complete && el.naturalWidth > 0,
    );
    assert.equal(imgLoaded, true, 'Test 3: fallback sprite image failed to load');
    assert.equal(
      fallbackPageErrors.length,
      0,
      `Test 3 unexpected page errors: ${fallbackPageErrors.join('; ')}`,
    );

    await fallbackCtx.close();

    console.log('E2E_LANGCORE_PASSED', {
      xiaozRequests: xiaozResponses.length,
      xiaozHttpErrors: xiaozHttpErrors.length,
      pageErrors: pageErrors.length,
      consoleErrors: consoleErrors.length,
      artifacts: [
        'evidence/clair/round2/06-langcore-workbench-live.png',
        'evidence/clair/round2/07-langcore-immersive-full.png',
        'evidence/clair/round2/08-langcore-immersive-closeup.png',
      ],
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
