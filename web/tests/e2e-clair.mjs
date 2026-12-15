import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const CLAIR_DIR = path.join(WEB_DIR, 'evidence', 'clair');
const ROUND2_DIR = path.join(CLAIR_DIR, 'round2');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'http://127.0.0.1:5174/';

async function assertElementHit(page, locator, label) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0, `Element missing or zero-size for ${label}`);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const hitResult = await page.evaluate(
    ([x, y, selDesc]) => {
      const target = document.elementFromPoint(x, y);
      return {
        x,
        y,
        selDesc,
        tag: target?.tagName ?? null,
        cls: target?.className ?? null,
        text: target?.textContent?.trim()?.slice(0, 40) ?? null,
        insideFloat: Boolean(target?.closest('.px-xiaoz-float')),
      };
    },
    [cx, cy, label],
  );
  assert.equal(
    hitResult.insideFloat,
    false,
    `Floating XiaoZ occluded ${label} at (${cx.toFixed(1)}, ${cy.toFixed(1)}): hit ${hitResult.tag}.${hitResult.cls}`,
  );
  const matched = await locator.evaluate((el, [x, y]) => {
    const hit = document.elementFromPoint(x, y);
    return Boolean(hit && (el === hit || el.contains(hit) || hit.contains(el)));
  }, [cx, cy]);
  assert.ok(
    matched,
    `Hit test failed for ${label} at (${cx.toFixed(1)}, ${cy.toFixed(1)}): hit=${hitResult.tag}.${hitResult.cls} "${hitResult.text}"`,
  );
}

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

async function assertNoHorizontalOverflow(page, label) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert.ok(
    scrollWidth <= clientWidth + 1,
    `Horizontal overflow at ${label}: scrollWidth=${scrollWidth} > clientWidth=${clientWidth}`,
  );
}

async function assertTopBarNoOverlap(page, label) {
  const boxes = await page.evaluate(() => {
    const l = document.querySelector('.px-topbar__left')?.getBoundingClientRect();
    const c = document.querySelector('.px-topbar__center')?.getBoundingClientRect();
    const r = document.querySelector('.px-topbar__right')?.getBoundingClientRect();
    return l && c && r ? { l, c, r } : null;
  });
  if (!boxes) return;
  assert.ok(
    boxes.l.right <= boxes.c.left + 1,
    `TopBar left overlaps center at ${label}: left.right=${boxes.l.right} > center.left=${boxes.c.left}`,
  );
  assert.ok(
    boxes.c.right <= boxes.r.left + 1,
    `TopBar center overlaps right at ${label}: center.right=${boxes.c.right} > right.left=${boxes.r.left}`,
  );
}

async function run() {
  await mkdir(CLAIR_DIR, { recursive: true });
  await mkdir(ROUND2_DIR, { recursive: true });
  const tempVideoDir = path.join(CLAIR_DIR, '_video_tmp');
  await mkdir(tempVideoDir, { recursive: true });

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
  const xiaozHttpErrors = [];
  const trackXiaoZResponse = (res) => {
    const url = res.url();
    if (url.includes('/assets/personas/zhipu_xiaoz/') && res.status() >= 400) {
      xiaozHttpErrors.push(`${res.status()} ${url}`);
    }
  };

  try {
    await waitForServer(URL);

    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
      args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader'],
    });

    // ------------------------------------------------------------------
    // Phase A: Record first-launch startup animation + docking + XiaoZ
    // ------------------------------------------------------------------
    const videoCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
      recordVideo: { dir: tempVideoDir, size: { width: 1280, height: 720 } },
    });
    const videoPage = await videoCtx.newPage();
    videoPage.on('pageerror', (err) => pageErrors.push(err.message));
    videoPage.on('response', trackXiaoZResponse);
    await videoPage.goto(URL, { waitUntil: 'domcontentloaded' });
    await videoPage.waitForSelector('.px-brand-splash', { timeout: 5000 });
    // Let the full ~2.6s animation + 0.4s docking play completely
    await videoPage.waitForSelector('.px-brand-splash', { state: 'detached', timeout: 8000 });
    await videoPage.waitForTimeout(800);
    // Verify floating XiaoZ is visible after splash docks
    assert.ok(
      (await videoPage.locator('.px-xiaoz-float').count()) > 0,
      'Floating XiaoZ should appear softly after startup splash docks',
    );
    const recordedVideo = videoPage.video();
    await videoCtx.close();
    if (recordedVideo) {
      const videoPath = await recordedVideo.path();
      await rename(videoPath, path.join(CLAIR_DIR, '00-startup-animation.webm'));
    }
    await rm(tempVideoDir, { recursive: true, force: true });

    // ------------------------------------------------------------------
    // Phase B: Click-to-skip safety + daily short launch check
    // ------------------------------------------------------------------
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', trackXiaoZResponse);
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.px-brand-splash', { timeout: 5000 });
    // Click directly over the area where "新对话" or buttons live -> must skip splash WITHOUT clicking underneath
    await page.mouse.click(120, 88);
    await page.waitForSelector('.px-brand-splash', { state: 'detached', timeout: 3000 });
    await page.waitForSelector('.px-shell');
    await page.waitForTimeout(400);

    // ------------------------------------------------------------------
    // 1. Blank New Conversation Home (1920x1080)
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '新对话' }).click();
    await page.waitForSelector('.px-home-stage__brand');
    await page.waitForTimeout(500);
    await assertNoHorizontalOverflow(page, 'home-1920');
    await page.screenshot({ path: path.join(CLAIR_DIR, '01-new-conversation-1920.png') });

    // Verify no internal engineering jargon in home/sidebar/composer
    const bodyText = await page.locator('body').innerText();
    for (const forbidden of ['L0', 'L5', '(ask)', '(compare)', '(delegate)', '从宿主打开', '零请求']) {
      assert.ok(!bodyText.includes(forbidden), `UI must not contain internal jargon: ${forbidden}`);
    }

    // Type and keep focus across first message submission (home -> bottom dock)
    const input = page.getByLabel('输入问题或自己的判断');
    await input.focus();
    await input.fill('为什么缩放点积注意力要除以 √d_k？');
    await page.getByRole('button', { name: '发送' }).click();
    await page.waitForSelector('.px-msg-ai[data-turn-status="completed"]', { timeout: 10000 });
    await page.waitForSelector('.px-xiaoz-float [data-persona="zhipu_xiaoz"][data-rig="langcore"]', {
      timeout: 15000,
    });

    // ------------------------------------------------------------------
    // 2. Restored / active workbench with paper + floating XiaoZ (1920x1080)
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '打开资料' }).first().click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]');
    await page.getByLabel('页码跳转').fill('3');
    await page.getByLabel('页码跳转').press('Enter');
    await page.waitForFunction(
      () => document.querySelector('.px-pager__input')?.value === '3',
      { timeout: 6000 },
    );
    await page.waitForSelector('.px-shell[data-xiaoz-form="avatar"]', { timeout: 8000 });
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      'RC4 reader mode must default to quiet avatar form before expanding',
    );
    const topBarQuietBtn = page.locator('.px-topbar').getByRole('button', { name: /静读头像/ });
    await topBarQuietBtn.waitFor({ state: 'visible', timeout: 6000 });
    await topBarQuietBtn.click();

    await page.waitForSelector('.px-xiaoz-float[data-xiaoz-form="half"]', { timeout: 8000 });
    await page.waitForSelector('.px-xiaoz-float [data-persona="zhipu_xiaoz"][data-rig="langcore"]', {
      timeout: 15000,
    });
    const floatCanvas = page.locator('.px-xiaoz-float canvas.lesson-avatar__inochi');
    assert.equal(await floatCanvas.count(), 1, 'Expected LangCore canvas in .px-xiaoz-float');
    assert.notEqual(
      await floatCanvas.evaluate((el) => getComputedStyle(el).visibility),
      'hidden',
      'Floating XiaoZ LangCore canvas must be visible',
    );
    const floatBox = await floatCanvas.boundingBox();
    assert.ok(
      floatBox && floatBox.width > 40 && floatBox.height > 40,
      `Floating XiaoZ LangCore canvas too small: ${JSON.stringify(floatBox)}`,
    );
    await page.waitForTimeout(500);
    await assertNoHorizontalOverflow(page, 'workbench-restored-1920');
    await page.screenshot({ path: path.join(CLAIR_DIR, '02-workbench-restored-1920.png') });
    await page.locator('.px-topbar').getByRole('button', { name: /小Z 半身/ }).click();
    await page.waitForSelector('.px-shell[data-xiaoz-form="avatar"]', { timeout: 5000 });

    // ------------------------------------------------------------------
    // 3. Same-window PDF reading, Ctrl+F honest search, selection, highlight & notes (1366x768)
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator('#px-sentence-picker').selectOption({ index: 1 });
    await page.waitForSelector('.px-selection-bar');
    await page.getByRole('button', { name: '摘录笔记' }).click();
    await page.getByRole('button', { name: '高亮' }).click();

    // Open Ctrl+F find bar and run findInSource
    await page.getByRole('button', { name: '查找' }).click();
    await page.getByLabel('查找关键词').fill('服务时间');
    await page.getByRole('button', { name: '搜索全文' }).click();
    await page.waitForFunction(
      () => {
        const text = document.querySelector('.px-find-bar')?.textContent ?? '';
        return text.includes('已检索 5/5 页') || text.includes('已扫描 5/5 页');
      },
      { timeout: 6000 },
    );

    await page.waitForTimeout(300);
    await assertNoHorizontalOverflow(page, 'reader-1366');
    await assertTopBarNoOverlap(page, 'reader-1366');
    await page.screenshot({ path: path.join(CLAIR_DIR, '03-reader-notes-1366.png') });

    // ------------------------------------------------------------------
    // 4. Same-window Reader + Whiteboard split & Dialectica (1920x1080)
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.getByRole('button', { name: '关闭查找' }).click();
    await page.getByRole('button', { name: '板书' }).click();
    await page.waitForSelector('.px-reader__board-aside .px-chalkboard');
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(CLAIR_DIR, '04-reader-whiteboard-dialectica-1920.png'),
    });

    await page.getByRole('button', { name: '板书' }).click();
    await page.getByRole('button', { name: '记入辨析' }).click();
    await page.waitForSelector('[data-testid="dialectica-original-claim"]');
    await page.getByRole('button', { name: '请求独立对照' }).click();
    await page.waitForSelector('.px-dia-card--ai .px-msg-ai__body', { timeout: 10000 });

    // ------------------------------------------------------------------
    // 5. Immersive Classroom + Library -> Reader cross-tab verification (1920x1080)
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '沉浸课堂' }).click();
    await page.waitForSelector('.vn-stage');
    // Verify switching from Library -> Open Reading in Immersive Classroom switches to Reader
    await page.getByRole('tab', { name: '资料库' }).click();
    await page.waitForSelector('.px-lib-item');
    await page.locator('.px-lib-item').first().getByRole('button', { name: '打开阅读' }).click();
    await page.waitForSelector('.stage-desk__panel .px-reader');
    // Switch to chalkboard for full classroom portrait shot
    await page.getByRole('tab', { name: '板书' }).click();
    await page.waitForSelector('.vn-stage__cast [data-persona="zhipu_xiaoz"][data-rig="langcore"]', {
      timeout: 15000,
    });
    await page.waitForSelector(
      '.vn-stage__cast [data-framing="half"][data-closeup="true"][data-rig="langcore"]',
      { timeout: 10000 },
    );
    const castCanvas = page.locator('.vn-stage__cast canvas.lesson-avatar__inochi');
    assert.equal(await castCanvas.count(), 1, 'Expected LangCore canvas in .vn-stage__cast');
    assert.notEqual(
      await castCanvas.evaluate((el) => getComputedStyle(el).visibility),
      'hidden',
      'Immersive XiaoZ LangCore canvas must be visible',
    );
    const castBox = await castCanvas.boundingBox();
    assert.ok(
      castBox && castBox.width > 40 && castBox.height > 40,
      `Immersive XiaoZ LangCore canvas too small: ${JSON.stringify(castBox)}`,
    );
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(CLAIR_DIR, '05-immersive-classroom-1920.png') });

    // ------------------------------------------------------------------
    // 6. Pure Research + Dark Theme + Memory Timeline (1366x768)
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: '纯研究' }).click();
    await page.waitForSelector('.px-shell[data-display-mode="research"]');
    assert.equal(
      await page.locator('[data-persona="zhipu_xiaoz"]').count(),
      0,
      'Pure Research mode must hide XiaoZ completely',
    );
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '深海夜色' }).click();
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.getByRole('tab', { name: '记忆中心' }).click();
    await page.waitForSelector('[data-testid="memory-range-badge"]');
    await page.waitForTimeout(300);
    await assertNoHorizontalOverflow(page, 'research-dark-1366');
    await assertTopBarNoOverlap(page, 'research-dark-1366');
    await page.screenshot({ path: path.join(CLAIR_DIR, '06-research-dark-1366.png') });

    // ------------------------------------------------------------------
    // 7. Narrow 820x720 Responsive Light Clair Mode
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '专注工作台' }).click();
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '澄明浅色' }).click();
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.setViewportSize({ width: 820, height: 720 });
    await page.getByRole('tab', { name: '原文阅读' }).click();
    await page.waitForTimeout(350);
    await assertNoHorizontalOverflow(page, 'narrow-820');
    await assertTopBarNoOverlap(page, 'narrow-820');
    await page.screenshot({ path: path.join(CLAIR_DIR, '07-narrow-820-responsive.png') });

    // ------------------------------------------------------------------
    // 8. Ether Palette + Composer Mode Popover (1366x768)
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.locator('dialog[open] button[data-palette="ether"]').click();
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();
    await page.getByRole('button', { name: '讨论方式' }).click();
    await page.waitForSelector('.px-mode-popover');
    await page.waitForTimeout(300);
    await assertNoHorizontalOverflow(page, 'ether-1366');
    await page.screenshot({ path: path.join(CLAIR_DIR, '08-palette-ether-1366.png') });
    await page.getByRole('button', { name: '收起讨论方式' }).click();
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.locator('dialog[open] button[data-palette="clair"]').click();
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();

    // ------------------------------------------------------------------
    // Phase C: Round 2 RC2 Occlusion Hit-Tests, Spaces, Grant, Verify, ModelSettings
    // ------------------------------------------------------------------

    // C1. 900x620 tight desktop viewport: XiaoZ must auto-dock, selection/高亮/composer/pager unoccluded
    await page.setViewportSize({ width: 900, height: 620 });
    await page.getByRole('tab', { name: '原文阅读' }).click();
    await page.getByLabel('页码跳转').fill('3');
    await page.getByLabel('页码跳转').press('Enter');
    await page.waitForFunction(
      () => document.querySelector('.px-pager__input')?.value === '3',
      { timeout: 6000 },
    );
    await page.locator('#px-sentence-picker').selectOption({ index: 1 });
    await page.waitForSelector('.px-selection-bar');
    await page.waitForTimeout(250);
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      '900x620 viewport must auto-dock floating XiaoZ',
    );
    await assertElementHit(page, page.locator('.px-selection-bar').getByRole('button', { name: '高亮', exact: true }), '900x620 高亮');
    await assertElementHit(page, page.locator('.px-selection-bar').getByRole('button', { name: '摘录笔记' }), '900x620 摘录笔记');
    await assertElementHit(page, page.getByLabel('上一页'), '900x620 上一页');
    await assertElementHit(page, page.getByLabel('下一页'), '900x620 下一页');
    await assertElementHit(page, page.locator('.px-composer textarea'), '900x620 composer textarea');
    await assertElementHit(page, page.locator('.px-composer button[type="submit"]'), '900x620 composer submit');
    await assertNoHorizontalOverflow(page, 'round2-900x620');
    await page.screenshot({ path: path.join(ROUND2_DIR, '01-900x620-selection-clear.png') });

    // C2. 1093x614 laptop viewport (125% scaling): XiaoZ auto-docked & selection/composer unoccluded
    await page.setViewportSize({ width: 1093, height: 614 });
    await page.waitForTimeout(250);
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      '1093x614 viewport must auto-dock floating XiaoZ',
    );
    await assertElementHit(page, page.locator('.px-selection-bar').getByRole('button', { name: '高亮', exact: true }), '1093x614 高亮');
    await assertElementHit(page, page.locator('.px-composer textarea'), '1093x614 composer textarea');
    await assertElementHit(page, page.locator('.px-composer button[type="submit"]'), '1093x614 composer submit');
    await assertNoHorizontalOverflow(page, 'round2-1093x614');
    await page.screenshot({ path: path.join(ROUND2_DIR, '02-1093x614-split-clear.png') });

    // C3. 1280x820 Project Spaces + Grant + PaperCard Verify + Revoke
    await page.setViewportSize({ width: 1280, height: 820 });
    const expandBtn = page.getByRole('button', { name: '展开导航栏' });
    if (await expandBtn.count()) {
      await expandBtn.click();
    }
    await page.getByRole('button', { name: /多路调度/ }).first().click();
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: /资料库与跨论文检索/ }).click();
    await page.waitForSelector('.px-lib-item');
    await page.getByRole('button', { name: '授权给本项目' }).click();
    await page.getByRole('button', { name: '导入文件' }).click();
    await page.waitForSelector('[data-grant="project"]');
    await page.getByRole('button', { name: '核验', exact: true }).first().click();
    await page.waitForFunction(() => !document.querySelector('[data-stage="deep"]'), { timeout: 6000 });
    await page.waitForTimeout(250);
    await assertNoHorizontalOverflow(page, 'round2-spaces-library-1280');
    await page.screenshot({ path: path.join(ROUND2_DIR, '03-spaces-library-verify.png') });

    // C4. Model settings (accessible via 设置 -> 模型配置 even at <= 1440px; hasKey shown, no plaintext key, changed URL warning)
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '模型配置' }).click();
    await page.getByRole('dialog', { name: '设置', exact: true }).getByRole('form', { name: '模型与 API 配置' }).waitFor();
    const keyVal = await page.getByLabel('API Key').inputValue();
    assert.equal(keyVal, '', 'Model settings must never echo saved apiKey');
    await page.getByLabel('接口地址').fill('https://api.anthropic.com/v1');
    await page.waitForSelector('[role="note"]');
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(ROUND2_DIR, '04-model-settings-modal.png') });
    await page.getByRole('button', { name: '关闭设置' }).click();

    // C5. 1280x820 Desktop Spacious View: Floating XiaoZ clear of bottom replies + 5-item UI controls
    await page.getByRole('button', { name: '新对话' }).click();
    await page.waitForTimeout(250);
    await page.locator('.px-composer button[title="打开资料"]').click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]');
    await page.getByLabel('页码跳转').fill('3');
    await page.getByLabel('页码跳转').press('Enter');
    await page.waitForFunction(
      () => document.querySelector('.px-pager__input')?.value === '3',
      { timeout: 6000 },
    );
    await page.locator('#px-sentence-picker').selectOption({ index: 1 });
    await page.getByRole('button', { name: '摘录笔记' }).click();
    await page.getByLabel('输入问题或自己的判断').fill('请把第 3 页表 3 指标写到白板');
    await page.getByRole('button', { name: '发送' }).click();
    await page.waitForSelector('.px-msg-ai[data-turn-status="completed"]', { timeout: 10000 });
    await page.getByRole('button', { name: '讨论方式' }).click();
    await page.getByLabel('帮助深度上限').selectOption('3');
    await page.getByRole('button', { name: '收起讨论方式' }).click();
    await page.getByLabel('输入问题或自己的判断').fill('明天先核对排队时间');
    await page.evaluate(() => {
      const sc = document.querySelector('.px-chat-scroll');
      if (sc) sc.scrollTop = sc.scrollHeight;
    });
    await page.waitForTimeout(300);
    const xiaoZBox = await page.locator('.px-xiaoz-float').boundingBox().catch(() => null);
    if (xiaoZBox) {
      const replyBox = await page.locator('.px-msg-ai').last().boundingBox();
      if (replyBox) {
        assert.ok(
          replyBox.y + replyBox.height <= xiaoZBox.y + 8 ||
            replyBox.x + replyBox.width <= xiaoZBox.x + 8,
          `Scrolled bottom AI reply overlapped floating XiaoZ: reply=(${replyBox.x + replyBox.width}, ${replyBox.y + replyBox.height}), xiaoZ=(${xiaoZBox.x}, ${xiaoZBox.y})`,
        );
      }
    }
    await assertNoHorizontalOverflow(page, 'round2-1280x820');
    await page.screenshot({ path: path.join(ROUND2_DIR, '05-restart-restored-1280x820.png') });

    assert.equal(
      xiaozHttpErrors.length,
      0,
      `Unexpected HTTP >= 400 responses for /assets/personas/zhipu_xiaoz/: ${xiaozHttpErrors.join('; ')}`,
    );
    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    console.log('E2E_CLAIR_PASSED', {
      video: '00-startup-animation.webm',
      screenshots: 8,
      round2Screenshots: 5,
      xiaozHttpErrors: xiaozHttpErrors.length,
      pageErrors: pageErrors.length,
      consoleErrors,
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
