import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(WEB_DIR, 'evidence', 'clair', 'rc2-reverify');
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
  await page.waitForSelector('.px-brand-splash', { timeout: 6000 });
  await page.mouse.click(120, 88);
  await page.waitForSelector('.px-brand-splash', { state: 'detached', timeout: 4000 });
  await page.waitForSelector('.px-shell', { timeout: 6000 });
}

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

async function findRightmostLocator(locator) {
  const count = await locator.count();
  assert.ok(count > 0, 'Expected at least 1 matching locator for findRightmostLocator');
  let bestIdx = 0;
  let bestRight = -Infinity;
  for (let i = 0; i < count; i++) {
    const box = await locator.nth(i).boundingBox();
    if (!box) continue;
    const right = box.x + box.width;
    if (right > bestRight) {
      bestRight = right;
      bestIdx = i;
    }
  }
  return locator.nth(bestIdx);
}

async function run() {
  await mkdir(OUT_DIR, { recursive: true });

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
  const personaHttpErrors = [];

  try {
    await waitForServer(URL);

    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
      args: ['--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader'],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      const url = res.url();
      if (
        (url.includes('/assets/personas/') || url.includes('zhipu_xiaoz')) &&
        res.status() >= 400
      ) {
        personaHttpErrors.push(`${res.status()} ${url}`);
      }
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await dismissSplash(page);
    await page.waitForTimeout(300);

    // ------------------------------------------------------------------
    // 2a. Project-scoped New Conversation after Rename & Free/Per-Space +
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '新建', exact: true }).click();
    await page.getByLabel('空间类型').selectOption('project');
    await page.getByLabel('空间名称').fill('复验初建项目');
    await page.getByRole('button', { name: '创建并进入' }).click();
    await page.waitForFunction(
      () => document.querySelector('.px-scope-crumb__tag')?.textContent?.includes('项目 · 复验初建项目'),
      { timeout: 6000 },
    );

    // Rename the project
    await page.getByLabel('重命名 复验初建项目').click();
    await page.getByLabel('重命名空间').fill('核心调度重命名项目');
    await page.getByLabel('保存名称').click();
    await page.waitForFunction(
      () => document.querySelector('.px-scope-crumb__tag')?.textContent?.includes('项目 · 核心调度重命名项目'),
      { timeout: 6000 },
    );

    // Import a project-shared PDF/source & type a non-empty draft in conv1
    await page.getByRole('button', { name: /资料库与跨论文检索/ }).click();
    await page.waitForSelector('.px-lib-item');
    await page.getByRole('button', { name: '授权给本项目' }).click();
    await page.getByRole('button', { name: '导入文件' }).click();
    await page.waitForSelector('[data-grant="project"]', { timeout: 6000 });
    await page.getByLabel('输入问题或自己的判断').fill('项目一旧草稿，不应带入新对话');

    const convCountBeforeNew = await page.locator('.px-conv-item').count();

    // Click top sidebar .px-sidebar__new ("新对话") -> stays in renamed project
    await page.locator('.px-sidebar__new').click();
    await page.waitForFunction(
      (prevCount) => document.querySelectorAll('.px-conv-item').length > prevCount,
      convCountBeforeNew,
      { timeout: 6000 },
    );
    const activeScopeText = await page.locator('.px-scope-crumb__tag').innerText();
    assert.ok(
      activeScopeText.includes('项目 · 核心调度重命名项目'),
      `Expected active scope to remain in renamed project, got: ${activeScopeText}`,
    );
    const newDraftVal = await page.getByLabel('输入问题或自己的判断').inputValue();
    assert.equal(newDraftVal, '', 'New project conversation must start with empty draft');

    // Open Library tab in new project conversation -> shared doc visible
    await page.getByRole('button', { name: /资料库与跨论文检索/ }).click();
    await page.waitForSelector('[data-grant="project"]', { timeout: 6000 });
    assert.ok(
      (await page.locator('[data-grant="project"]').count()) >= 1,
      'Project-shared doc must be visible in new project conversation',
    );
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT_DIR, '01-project-new-conv-after-rename.png') });

    // Click [aria-label="新建自由对话"] -> free chat with zero project docs
    const convCountBeforeFree = await page.locator('.px-conv-item').count();
    await page.locator('[aria-label="新建自由对话"]').click();
    await page.waitForFunction(
      (prevCount) =>
        document.querySelectorAll('.px-conv-item').length > prevCount &&
        document.querySelector('.px-scope-crumb__tag')?.textContent?.trim() === '自由对话',
      convCountBeforeFree,
      { timeout: 6000 },
    );
    await page.getByRole('button', { name: /资料库与跨论文检索/ }).click();
    await page.waitForSelector('.px-lib-item');
    assert.equal(
      await page.locator('[data-grant="project"]').count(),
      0,
      'Free chat must have zero project-shared docs',
    );

    // Click per-space "+" icon on the renamed project
    const convCountBeforePerSpace = await page.locator('.px-conv-item').count();
    await page.locator('[aria-label="在 核心调度重命名项目 新建对话"]').click();
    await page.waitForFunction(
      (prevCount) =>
        document.querySelectorAll('.px-conv-item').length > prevCount &&
        document.querySelector('.px-scope-crumb__tag')?.textContent?.includes('项目 · 核心调度重命名项目'),
      convCountBeforePerSpace,
      { timeout: 6000 },
    );
    await page.getByRole('button', { name: /资料库与跨论文检索/ }).click();
    await page.waitForSelector('[data-grant="project"]', { timeout: 6000 });

    // ------------------------------------------------------------------
    // 2b. 1280x820 Collapsed Sidebar + Citations + Composer Unoccluded
    // ------------------------------------------------------------------
    await page.locator('[aria-label="新建自由对话"]').click();
    await page.waitForFunction(
      () => document.querySelector('.px-scope-crumb__tag')?.textContent?.trim() === '自由对话',
      { timeout: 6000 },
    );

    await page.setViewportSize({ width: 1280, height: 820 });
    const collapseBtn = page.locator('[aria-label="收起导航栏"]');
    if (await collapseBtn.count()) {
      await collapseBtn.click();
    }
    await page.waitForSelector('.px-shell[data-sidebar-collapsed="true"]', { timeout: 5000 });

    // Open paper/workspace
    await page.locator('.px-composer button[title="打开资料"]').click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]', { timeout: 6000 });

    // Submit questions that produce replies with multiple 回到原文 citation chips
    const composerInput = page.getByLabel('输入问题或自己的判断');
    await composerInput.fill('表 3 的服务时间包含排队吗？');
    await page.getByRole('button', { name: '发送' }).click();
    await page.waitForSelector('.px-msg-ai[data-turn-status="completed"]', { timeout: 10000 });

    await composerInput.fill('为什么需要区分排队等待时间与服务时间？');
    await page.getByRole('button', { name: '发送' }).click();
    await page.waitForFunction(
      () => document.querySelectorAll('.px-msg-ai[data-turn-status="completed"]').length >= 2,
      { timeout: 10000 },
    );

    await page.evaluate(() => {
      const sc = document.querySelector('.px-chat-scroll');
      if (sc) sc.scrollTop = sc.scrollHeight;
    });
    await page.waitForTimeout(300);

    // Assert .px-xiaoz-float auto-docked
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      '1280x820 split workbench with collapsed sidebar and replies must auto-dock .px-xiaoz-float',
    );

    const citeBackBtns = page.locator('.px-msg-chips .px-cite-btn', { hasText: '回到原文' });
    assert.ok((await citeBackBtns.count()) >= 2, 'Expected multiple 回到原文 citation chips');

    const rightmostCite1280 = await findRightmostLocator(citeBackBtns);
    await assertElementHit(page, rightmostCite1280, '1280x820 rightmost 回到原文 .px-cite-btn');

    const rightmostAnyChip1280 = await findRightmostLocator(page.locator('.px-msg-chips .px-cite-btn'));
    await assertElementHit(page, rightmostAnyChip1280, '1280x820 rightmost .px-msg-chips .px-cite-btn');

    // Click rightmost 回到原文 chip -> verify page jump (to page 3) + citation highlight
    await rightmostCite1280.click();
    await page.waitForFunction(
      () => document.querySelector('.px-pager__input')?.value === '3',
      { timeout: 6000 },
    );
    await page.waitForSelector('[data-testid="citation-highlight"]', { timeout: 6000 });

    // Verify composer unoccluded
    await assertElementHit(page, page.locator('.px-composer textarea'), '1280x820 composer textarea');
    await assertElementHit(page, page.locator('.px-composer button[type="submit"]'), '1280x820 composer submit');

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT_DIR, '02-1280x820-collapsed-citations-clear.png') });

    // ------------------------------------------------------------------
    // 2c. 1920x1080 Floating Gutter Clear + LangCore Canvas Active
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForSelector('.px-shell[data-xiaoz-form="avatar"]', { timeout: 8000 });
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      'RC4 reader mode at 1920x1080 must default to quiet avatar form without auto-floating XiaoZ',
    );
    const topBarAvatarBtn = page.locator('.px-topbar').getByRole('button', { name: /静读头像/ });
    await topBarAvatarBtn.waitFor({ state: 'visible', timeout: 6000 });
    await topBarAvatarBtn.click();

    await page.waitForSelector('.px-xiaoz-float[data-xiaoz-form="half"]', { timeout: 8000 });
    await page.waitForSelector('.px-xiaoz-float [data-persona="zhipu_xiaoz"][data-rig="langcore"]', {
      timeout: 15000,
    });
    const floatCanvas = page.locator('.px-xiaoz-float canvas.lesson-avatar__inochi');
    assert.equal(await floatCanvas.count(), 1, 'Expected single LangCore canvas in .px-xiaoz-float at 1920x1080');
    assert.notEqual(
      await floatCanvas.evaluate((el) => getComputedStyle(el).visibility),
      'hidden',
      'Floating XiaoZ LangCore canvas must be visible at 1920x1080',
    );
    const canvasBox = await floatCanvas.boundingBox();
    assert.ok(
      canvasBox && canvasBox.width > 40 && canvasBox.height > 40,
      `Floating XiaoZ LangCore canvas too small: ${JSON.stringify(canvasBox)}`,
    );

    await page.evaluate(() => {
      const sc = document.querySelector('.px-chat-scroll');
      if (sc) sc.scrollTop = sc.scrollHeight;
    });
    await page.waitForTimeout(300);

    const rightmostCite1920 = await findRightmostLocator(
      page.locator('.px-msg-chips .px-cite-btn', { hasText: '回到原文' }),
    );
    await assertElementHit(page, rightmostCite1920, '1920x1080 rightmost 回到原文 .px-cite-btn');
    const rightmostAnyChip1920 = await findRightmostLocator(page.locator('.px-msg-chips .px-cite-btn'));
    await assertElementHit(page, rightmostAnyChip1920, '1920x1080 rightmost .px-msg-chips .px-cite-btn');
    await assertElementHit(page, page.locator('.px-composer textarea'), '1920x1080 composer textarea');

    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT_DIR, '03-1920x1080-floating-gutter-clear.png') });

    // ------------------------------------------------------------------
    // 2d. Student Agency Popover + Dialectica + Assessment [核对失败]
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '讨论方式' }).click();
    await page.waitForSelector('.px-mode-popover');

    const popover = page.locator('.px-mode-popover');
    const contextBar = page.locator('.px-composer__context');

    await popover.getByRole('button', { name: '只给线索', exact: true }).click();
    await assert.doesNotReject(async () => {
      const t = await contextBar.innerText();
      assert.ok(t.includes('活动：苏格拉底追问') && t.includes('介入：只给线索') && t.includes('偏好：只给线索'), `hints_only context mismatch: ${t}`);
    });

    await popover.getByRole('button', { name: '直接讲', exact: true }).click();
    {
      const t = await contextBar.innerText();
      assert.ok(t.includes('活动：系统梳理') && !t.includes('委托交付') && t.includes('偏好：直接讲'), `direct context mismatch: ${t}`);
    }

    await popover.getByRole('button', { name: '听我说完再评', exact: true }).click();
    {
      const t = await contextBar.innerText();
      assert.ok(t.includes('活动：观点诊断') && t.includes('介入：只做澄清') && t.includes('偏好：听我说完再评'), `listen_first context mismatch: ${t}`);
    }

    await popover.getByRole('button', { name: '质疑我的观点', exact: true }).click();
    {
      const t = await contextBar.innerText();
      assert.ok(t.includes('方式：辨析') && t.includes('活动：严格辨析') && t.includes('偏好：质疑我的观点'), `review_my_view context mismatch: ${t}`);
    }

    await popover.getByRole('button', { name: '自动', exact: true }).click();
    assert.equal(await contextBar.count(), 0, 'Quick stance 自动 should clear locked agency context chips');
    await page.getByRole('button', { name: '收起讨论方式' }).click();

    // Open Dialectica panel and verify 保留异议 / 暂存分歧 and agency note
    await page.getByRole('tab', { name: /辨析/ }).click();
    await page.getByLabel('输入我的判断').fill('若调度仅按排序，预测更准也未必减少超时');
    await page.getByRole('button', { name: '仅保存我的原话' }).click();
    await page.waitForSelector('[data-testid="dialectica-original-claim"]');

    const suspendBtn = page.getByRole('button', { name: '保留异议 / 暂存分歧' });
    await suspendBtn.waitFor({ state: 'visible' });
    const diaAiText = await page.locator('.px-dia-card--ai').innerText();
    assert.ok(
      diaAiText.includes('小Z 的独立判断仅供参考，不自动改写你的原话'),
      `Expected Dialectica agency note, got: ${diaAiText}`,
    );
    await suspendBtn.click();
    await page.getByRole('button', { name: '已保留异议（暂存分歧）' }).waitFor({ state: 'visible' });

    // Trigger assessment with [核对失败] in goal
    await page.locator('.px-msg-user__foot').last().getByRole('button', { name: /正式评估|重新评估/ }).click();
    await page.waitForSelector('[aria-label="发起正式评估"]');
    await page.getByLabel('评估目标').fill('核对表 3 服务时间口径 [核对失败]');
    await page.getByRole('button', { name: '开始独立评估' }).click();

    // Handle approval banner if host emits one
    const allowBtn = page.getByRole('button', { name: '允许本次操作' });
    if (await allowBtn.count()) {
      await allowBtn.click();
    }
    await page.waitForSelector('.px-assess-report[data-assess-status="pending"]', { timeout: 10000 });

    const pending = page.locator('.px-assess-report').last();
    assert.match(await pending.innerText(), /评估待核/);
    assert.doesNotMatch(await pending.innerText(), /能力判定：/);
    // Switch to 路线·认知 tab and assert [data-verification="failed"] semantics
    await page.getByRole('tab', { name: '路线·认知' }).click();
    const evidenceCardSection = page.locator('[aria-label="证据式认知卡"]');
    await evidenceCardSection.waitFor({ state: 'visible' });

    const failedArticle = evidenceCardSection.locator('article[data-verification="failed"]').first();
    await failedArticle.waitFor({ state: 'visible', timeout: 6000 });

    const statusChipText = await failedArticle.locator('.px-status-chip').innerText();
    assert.equal(statusChipText.trim(), '评估待核', 'Failed verification badge must read 评估待核');
    assert.notEqual(statusChipText.trim(), '证据不足', 'Failed verification badge must NOT read 证据不足');

    const failedArticleText = await failedArticle.innerText();
    assert.ok(
      failedArticleText.includes('学生原答：「为什么需要区分排队等待时间与服务时间？」'),
      `Expected preserved original answer (学生原答) in failed verification card, got: ${failedArticleText}`,
    );

    const reAssessBtn = failedArticle.getByRole('button', { name: '重新评估' });
    await reAssessBtn.waitFor({ state: 'visible' });
    await failedArticle.scrollIntoViewIfNeeded();

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT_DIR, '04-student-agency-and-verify-failed.png') });

    // Verify 重新评估 button actually triggers host.assess
    const assessBefore = await page.evaluate(() => window.__PARALLAX_DEMO__?.getAssessCount() ?? 0);
    await reAssessBtn.click();
    await page.waitForFunction(
      (prev) => (window.__PARALLAX_DEMO__?.getAssessCount() ?? 0) > prev,
      assessBefore,
      { timeout: 10000 },
    );

    assert.equal(
      personaHttpErrors.length,
      0,
      `Unexpected persona HTTP >= 400 responses: ${personaHttpErrors.join('; ')}`,
    );
    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join('; ')}`);

    console.log('E2E_RC2_REVERIFY_PASSED', {
      screenshots: [
        path.join(OUT_DIR, '01-project-new-conv-after-rename.png'),
        path.join(OUT_DIR, '02-1280x820-collapsed-citations-clear.png'),
        path.join(OUT_DIR, '03-1920x1080-floating-gutter-clear.png'),
        path.join(OUT_DIR, '04-student-agency-and-verify-failed.png'),
      ],
      personaHttpErrors: personaHttpErrors.length,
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
