import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { chromium } from 'playwright-core';

const WEB_DIR = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(WEB_DIR, 'evidence', 'clair', 'rc4');
const BRAND_DIR = path.join(WEB_DIR, 'public', 'brand');
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'http://127.0.0.1:5174/';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXPECTED_ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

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
  const splash = page.locator('.px-brand-splash');
  try {
    await splash.waitFor({ state: 'visible', timeout: 4000 });
    await page.mouse.click(120, 88);
    await splash.waitFor({ state: 'detached', timeout: 4000 });
  } catch {
    // Already dismissed or skipped under reduced motion
  }
  await page.waitForSelector('.px-shell', { timeout: 6000 });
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

async function assertVisibleLangCoreCanvas(scopeLocator, label, expectedFraming) {
  const avatar = scopeLocator.locator('[data-persona="zhipu_xiaoz"]');
  await avatar.waitFor({ state: 'attached', timeout: 15000 });
  await scopeLocator
    .locator(`[data-persona="zhipu_xiaoz"][data-framing="${expectedFraming}"][data-rig="langcore"]`)
    .waitFor({ state: 'attached', timeout: 15000 });

  assert.equal(
    await avatar.getAttribute('data-framing'),
    expectedFraming,
    `${label}: expected data-framing="${expectedFraming}"`,
  );
  assert.equal(
    await avatar.getAttribute('data-rig'),
    'langcore',
    `${label}: expected data-rig="langcore"`,
  );

  const canvas = scopeLocator.locator('canvas.lesson-avatar__inochi');
  assert.equal(await canvas.count(), 1, `${label}: expected single canvas.lesson-avatar__inochi`);
  assert.notEqual(
    await canvas.evaluate((el) => getComputedStyle(el).visibility),
    'hidden',
    `${label}: canvas visibility must not be hidden`,
  );
  const box = await canvas.boundingBox();
  assert.ok(
    box && box.width > 40 && box.height > 40,
    `${label}: canvas boundingBox too small: ${JSON.stringify(box)}`,
  );
  const vp = scopeLocator.page().viewportSize();
  if (vp) {
    assert.ok(
      box.x >= -2 && box.y >= -2 && box.x + box.width <= vp.width + 2 && box.y + box.height <= vp.height + 80,
      `${label}: canvas must stay inside visible viewport ${vp.width}x${vp.height}, got ${JSON.stringify(box)}`,
    );
  }
  return { avatar, canvas };
}

async function decodeBrandIcoAndPng() {
  const icoPath = path.join(BRAND_DIR, 'parallax.ico');
  const pngPath = path.join(BRAND_DIR, 'parallax.png');
  const [icoBuf, pngBuf] = await Promise.all([readFile(icoPath), readFile(pngPath)]);

  assert.ok(pngBuf.subarray(0, 8).equals(PNG_SIGNATURE), 'parallax.png must start with PNG signature');
  const pngImg = await loadImage(pngBuf);
  assert.equal(pngImg.width, 256, 'parallax.png width must be 256');
  assert.equal(pngImg.height, 256, 'parallax.png height must be 256');

  const pngCanvas = createCanvas(256, 256);
  const pCtx = pngCanvas.getContext('2d');
  pCtx.drawImage(pngImg, 0, 0);
  const pngRgba = pCtx.getImageData(0, 0, 256, 256).data;
  assert.equal(pngRgba[3], 0, 'parallax.png top-left corner must be transparent');
  assert.equal(pngRgba[(128 * 256 + 128) * 4 + 3], 0, 'parallax.png center keyhole must be transparent');

  assert.equal(icoBuf.readUInt16LE(0), 0, 'ICONDIR idReserved must be 0');
  assert.equal(icoBuf.readUInt16LE(2), 1, 'ICONDIR idType must be 1');
  const count = icoBuf.readUInt16LE(4);
  assert.equal(count, EXPECTED_ICO_SIZES.length, 'ICONDIR idCount must be 7');

  const frames = [];
  for (let i = 0; i < count; i++) {
    const entryOffset = 6 + i * 16;
    const rawW = icoBuf.readUInt8(entryOffset);
    const rawH = icoBuf.readUInt8(entryOffset + 1);
    const size = rawW === 0 ? 256 : rawW;
    assert.equal(rawH === 0 ? 256 : rawH, size, `ICO frame ${i} width/height mismatch`);

    const bytesInRes = icoBuf.readUInt32LE(entryOffset + 8);
    const imageOffset = icoBuf.readUInt32LE(entryOffset + 12);
    assert.ok(imageOffset + bytesInRes <= icoBuf.length, `ICO frame ${size}px bounds invalid`);
    const slice = icoBuf.subarray(imageOffset, imageOffset + bytesInRes);

    const frameCanvas = createCanvas(size, size);
    const fCtx = frameCanvas.getContext('2d');

    if (slice.subarray(0, 8).equals(PNG_SIGNATURE)) {
      const img = await loadImage(slice);
      assert.equal(img.width, size);
      assert.equal(img.height, size);
      fCtx.drawImage(img, 0, 0);
    } else {
      assert.equal(slice.readUInt32LE(0), 40, `DIB ${size}px biSize must be 40`);
      assert.equal(slice.readInt32LE(4), size, `DIB ${size}px biWidth mismatch`);
      assert.equal(slice.readInt32LE(8), size * 2, `DIB ${size}px biHeight must be 2*size`);
      assert.equal(slice.readUInt16LE(14), 32, `DIB ${size}px biBitCount must be 32`);

      const andRowBytes = Math.ceil(size / 32) * 4;
      const xorOffset = 40;
      const andOffset = 40 + size * size * 4;
      assert.equal(
        bytesInRes,
        andOffset + andRowBytes * size,
        `DIB ${size}px bytesInRes mismatch`,
      );

      const imgData = fCtx.createImageData(size, size);
      const rgba = imgData.data;

      for (let row = 0; row < size; row++) {
        const dstY = size - 1 - row;
        for (let x = 0; x < size; x++) {
          const srcIdx = xorOffset + (row * size + x) * 4;
          const dstIdx = (dstY * size + x) * 4;
          const b = slice[srcIdx];
          const g = slice[srcIdx + 1];
          const r = slice[srcIdx + 2];
          const a = slice[srcIdx + 3];
          const andBit = (slice[andOffset + row * andRowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;

          rgba[dstIdx] = r;
          rgba[dstIdx + 1] = g;
          rgba[dstIdx + 2] = b;
          rgba[dstIdx + 3] = andBit === 1 && a === 0 ? 0 : a;
        }
      }
      fCtx.putImageData(imgData, 0, 0);
    }

    const decoded = fCtx.getImageData(0, 0, size, size).data;
    const alphaAt = (x, y) => decoded[(y * size + x) * 4 + 3];
    assert.equal(alphaAt(0, 0), 0, `${size}px ICO top-left corner must be transparent`);
    assert.equal(alphaAt(size - 1, 0), 0, `${size}px ICO top-right corner must be transparent`);
    assert.equal(alphaAt(0, size - 1), 0, `${size}px ICO bottom-left corner must be transparent`);
    assert.equal(alphaAt(size - 1, size - 1), 0, `${size}px ICO bottom-right corner must be transparent`);
    const center = Math.floor(size / 2);
    assert.equal(alphaAt(center, center), 0, `${size}px ICO center keyhole must be transparent`);

    frames.push({ size, kind: slice.subarray(0, 8).equals(PNG_SIGNATURE) ? 'PNG' : 'DIB', canvas: frameCanvas });
  }

  assert.deepEqual(
    frames.map((f) => f.size),
    EXPECTED_ICO_SIZES,
    'Decoded ICO sizes must match [16, 24, 32, 48, 64, 128, 256]',
  );

  return { frames, pngCanvas };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawCheckerboard(ctx, x, y, w, h, cell = 8) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let cy = 0; cy < h; cy += cell) {
    for (let cx = 0; cx < w; cx += cell) {
      const even = ((cx / cell) + (cy / cell)) % 2 === 0;
      ctx.fillStyle = even ? '#E7EEF3' : '#CBD8E2';
      ctx.fillRect(x + cx, y + cy, cell, cell);
    }
  }
  ctx.restore();
}

function drawTaskbarMockGlyph(ctx, x, y, size, kind, isDark) {
  ctx.save();
  if (kind === 'explorer') {
    ctx.fillStyle = '#E6B422';
    drawRoundedRect(ctx, x, y + 3, size, size - 5, 3);
    ctx.fill();
    ctx.fillStyle = '#F7D259';
    drawRoundedRect(ctx, x + 2, y + 7, size - 4, size - 11, 2);
    ctx.fill();
    ctx.fillStyle = '#1E70B8';
    ctx.fillRect(x + 6, y + size - 7, size - 12, 3);
  } else if (kind === 'terminal') {
    ctx.fillStyle = isDark ? '#2D3440' : '#26323D';
    drawRoundedRect(ctx, x, y + 2, size, size - 4, 4);
    ctx.fill();
    ctx.fillStyle = '#86E1D8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('>_', x + 5, y + size - 8);
  } else if (kind === 'notes') {
    ctx.fillStyle = isDark ? '#3A4B63' : '#4C7FB8';
    drawRoundedRect(ctx, x + 2, y + 1, size - 4, size - 2, 3);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x + 6, y + 7, size - 12, 2);
    ctx.fillRect(x + 6, y + 12, size - 14, 2);
    ctx.fillRect(x + 6, y + 17, size - 12, 2);
  }
  ctx.restore();
}

async function renderBrandIconPreviewBoard(outPath) {
  const { frames, pngCanvas } = await decodeBrandIcoAndPng();

  const W = 1520;
  const H = 1400;
  const board = createCanvas(W, H);
  const ctx = board.getContext('2d');

  ctx.fillStyle = '#F3F7FA';
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = '#0F2536';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('Parallax Brand Icon Multi-Size Preview (Actual Disk parallax.ico + parallax.png)', 36, 44);
  ctx.fillStyle = '#4B677B';
  ctx.font = '14px sans-serif';
  ctx.fillText(
    'Decoded 7 ICO frames [16, 24, 32, 48, 64, 128 DIB XOR/AND + 256 PNG] & 256x256 parallax.png — transparent outer corners & center keyhole verified',
    36,
    70,
  );

  const strips = [
    { label: 'Pure White', sub: '#FFFFFF', bg: '#FFFFFF', ink: '#14293A', border: '#D7E3EC', y: 92 },
    { label: 'Clair Light', sub: '#EDF7FA', bg: '#EDF7FA', ink: '#123346', border: '#C6E0EA', y: 396 },
    { label: 'Dark Deep', sub: '#0C1C27', bg: '#0C1C27', ink: '#EAF6FA', border: '#1E3C50', y: 700 },
  ];

  const items = [
    ...frames.map((f) => ({
      title: `${f.size}px`,
      subtitle: f.kind,
      drawSize: f.size,
      canvas: f.canvas,
    })),
    {
      title: 'parallax.png',
      subtitle: '256px PNG',
      drawSize: 256,
      canvas: pngCanvas,
    },
  ];

  for (const strip of strips) {
    const stripH = 290;
    ctx.fillStyle = strip.bg;
    drawRoundedRect(ctx, 32, strip.y, W - 64, stripH, 14);
    ctx.fill();
    ctx.strokeStyle = strip.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = strip.ink;
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(strip.label, 54, strip.y + 42);
    ctx.font = '13px monospace';
    ctx.globalAlpha = 0.72;
    ctx.fillText(strip.sub, 54, strip.y + 64);
    ctx.globalAlpha = 1;

    let curX = 210;
    const baselineY = strip.y + 244;
    for (const item of items) {
      const y = baselineY - item.drawSize - 24;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(item.canvas, curX, y, item.drawSize, item.drawSize);

      ctx.fillStyle = strip.ink;
      ctx.font = 'bold 12px sans-serif';
      const labelW = ctx.measureText(item.title).width;
      const cx = curX + item.drawSize / 2;
      ctx.fillText(item.title, Math.max(curX - 6, cx - labelW / 2), baselineY + 4);

      ctx.font = '11px monospace';
      ctx.globalAlpha = 0.7;
      const subW = ctx.measureText(item.subtitle).width;
      ctx.fillText(item.subtitle, Math.max(curX - 8, cx - subW / 2), baselineY + 20);
      ctx.globalAlpha = 1;

      curX += Math.max(item.drawSize, 42) + 36;
    }
  }

  // Taskbar Strips
  const frame16 = frames.find((f) => f.size === 16).canvas;
  const frame24 = frames.find((f) => f.size === 24).canvas;
  const frame32 = frames.find((f) => f.size === 32).canvas;

  const taskbars = [
    {
      title: 'Light Taskbar Strip (#EFF4F9)',
      bg: '#EFF4F9',
      border: '#D1DCE6',
      ink: '#1A2B3A',
      pillBg: 'rgba(255, 255, 255, 0.86)',
      pillBorder: '#C7D6E4',
      dark: false,
      y: 1010,
    },
    {
      title: 'Dark Taskbar Strip (#1C1F26)',
      bg: '#1C1F26',
      border: '#2E3440',
      ink: '#ECF2F8',
      pillBg: 'rgba(255, 255, 255, 0.10)',
      pillBorder: '#3B4252',
      dark: true,
      y: 1094,
    },
  ];

  for (const tb of taskbars) {
    ctx.fillStyle = tb.bg;
    drawRoundedRect(ctx, 32, tb.y, 760, 68, 12);
    ctx.fill();
    ctx.strokeStyle = tb.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = tb.ink;
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(tb.title, 50, tb.y + 24);
    ctx.font = '12px sans-serif';
    ctx.globalAlpha = 0.72;
    ctx.fillText('Pinned Apps Context:', 50, tb.y + 46);
    ctx.globalAlpha = 1;

    // Pinned app icons: Explorer, Terminal, Notes
    drawTaskbarMockGlyph(ctx, 210, tb.y + 21, 26, 'explorer', tb.dark);
    ctx.fillStyle = tb.ink;
    ctx.font = '11px sans-serif';
    ctx.fillText('Explorer', 202, tb.y + 59);

    drawTaskbarMockGlyph(ctx, 274, tb.y + 21, 26, 'terminal', tb.dark);
    ctx.fillText('Terminal', 265, tb.y + 59);

    drawTaskbarMockGlyph(ctx, 338, tb.y + 21, 26, 'notes', tb.dark);
    ctx.fillText('Notes', 336, tb.y + 59);

    // Active Parallax pill with 24px + 16px + 32px comparison
    ctx.fillStyle = tb.pillBg;
    drawRoundedRect(ctx, 404, tb.y + 12, 366, 44, 8);
    ctx.fill();
    ctx.strokeStyle = tb.pillBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame24, 420, tb.y + 22, 24, 24);
    ctx.fillStyle = tb.ink;
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('Parallax · 视差 (24px)', 454, tb.y + 39);

    ctx.drawImage(frame16, 616, tb.y + 26, 16, 16);
    ctx.font = '11px monospace';
    ctx.fillText('16px', 638, tb.y + 38);

    ctx.drawImage(frame32, 682, tb.y + 18, 32, 32);
    ctx.fillText('32px', 720, tb.y + 38);
  }

  // Zoomed 4x Inspection Swatches for 16px, 24px, 32px
  const zoomBoxX = 816;
  const zoomBoxY = 1010;
  const zoomBoxW = W - 32 - zoomBoxX;
  const zoomBoxH = 364;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, zoomBoxX, zoomBoxY, zoomBoxW, zoomBoxH, 12);
  ctx.fill();
  ctx.strokeStyle = '#D7E3EC';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#0F2536';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('4x Nearest-Neighbor Inspection Swatches (Keyhole & Crisp Edges)', zoomBoxX + 20, zoomBoxY + 30);

  const zoomSpecs = [
    { size: 16, canvas: frame16, x: zoomBoxX + 26 },
    { size: 24, canvas: frame24, x: zoomBoxX + 196 },
    { size: 32, canvas: frame32, x: zoomBoxX + 412 },
  ];

  for (const spec of zoomSpecs) {
    const zSize = spec.size * 4;
    ctx.fillStyle = '#14293A';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`${spec.size}px @ 4x (${zSize}x${zSize})`, spec.x, zoomBoxY + 58);

    // Checkerboard swatch (shows transparency + keyhole clearly)
    drawCheckerboard(ctx, spec.x, zoomBoxY + 72, zSize, zSize, 8);
    ctx.strokeStyle = '#B8CAD7';
    ctx.lineWidth = 1;
    ctx.strokeRect(spec.x, zoomBoxY + 72, zSize, zSize);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(spec.canvas, spec.x, zoomBoxY + 72, zSize, zSize);

    // Dark Deep swatch underneath
    const darkY = zoomBoxY + 72 + zSize + 14;
    ctx.fillStyle = '#0C1C27';
    ctx.fillRect(spec.x, darkY, zSize, zSize);
    ctx.drawImage(spec.canvas, spec.x, darkY, zSize, zSize);
  }

  // Bottom legend under taskbar strips
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, 32, 1180, 760, 194, 12);
  ctx.fill();
  ctx.strokeStyle = '#D7E3EC';
  ctx.stroke();

  ctx.fillStyle = '#0F2536';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('RC4 Brand Asset Verification Summary', 54, 1212);
  ctx.fillStyle = '#335266';
  ctx.font = '13px sans-serif';
  ctx.fillText('• Source ICO: public/brand/parallax.ico (7 sizes: 16, 24, 32, 48, 64, 128 DIB + 256 PNG)', 54, 1244);
  ctx.fillText('• Source PNG: public/brand/parallax.png (256x256 RGBA, transparent corners & center keyhole)', 54, 1270);
  ctx.fillText('• Small sizes (16/24/32px) snapped to integer pixel grid for crisp edges on light & dark taskbars', 54, 1296);
  ctx.fillText('• Center D-shaped parallax keyhole remains 100% alpha=0 across every decoded frame', 54, 1322);

  const outBuf = board.toBuffer('image/png');
  await writeFile(outPath, outBuf);
  assert.ok(outBuf.length > 10_000, 'Brand icon preview PNG buffer unexpectedly small');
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
  const xiaozHttpErrors = [];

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
    page.on('response', (res) => {
      const url = res.url();
      if (
        (url.includes('/assets/personas/') || url.includes('zhipu_xiaoz')) &&
        res.status() >= 400
      ) {
        xiaozHttpErrors.push(`${res.status()} ${url}`);
      }
    });

    // ------------------------------------------------------------------
    // 1. Ordinary Workbench Full-Body (1920x1080 & 1366x768)
    // ------------------------------------------------------------------
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await dismissSplash(page);
    await page.waitForTimeout(350);

    const floatScope = page.locator('.px-xiaoz-float');
    await floatScope.waitFor({ state: 'visible', timeout: 15000 });
    const { canvas: floatCanvas } = await assertVisibleLangCoreCanvas(
      floatScope,
      '1920x1080 workbench full-body',
      'full',
    );

    const f0 = await floatCanvas.screenshot();
    await page.waitForTimeout(600);
    const f1 = await floatCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(f0, f1),
      0,
      '1920x1080 workbench full-body XiaoZ must animate continuously across 600ms',
    );

    // Drag move (.px-xiaoz-float__stage)
    const origBox = await floatScope.boundingBox();
    assert.ok(origBox, 'Expected .px-xiaoz-float boundingBox');
    const stageBox = await page.locator('.px-xiaoz-float__stage').boundingBox();
    assert.ok(stageBox, 'Expected .px-xiaoz-float__stage boundingBox');
    const dragStartX = stageBox.x + stageBox.width / 2;
    const dragStartY = stageBox.y + stageBox.height / 2;
    await page.mouse.move(dragStartX, dragStartY);
    await page.mouse.down();
    await page.mouse.move(dragStartX - 140, dragStartY - 90, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(150);

    const afterDragBox = await floatScope.boundingBox();
    assert.ok(
      afterDragBox && afterDragBox.x < origBox.x - 40 && afterDragBox.y < origBox.y - 40,
      `Expected drag move to shift .px-xiaoz-float: orig=${JSON.stringify(origBox)} after=${JSON.stringify(afterDragBox)}`,
    );

    // Resize (.px-xiaoz-float__resize)
    await floatScope.hover();
    const resizeBox = await page.locator('.px-xiaoz-float__resize').boundingBox();
    assert.ok(resizeBox, 'Expected .px-xiaoz-float__resize boundingBox');
    const rx = resizeBox.x + resizeBox.width / 2;
    const ry = resizeBox.y + resizeBox.height / 2;
    await page.mouse.move(rx, ry);
    await page.mouse.down();
    await page.mouse.move(rx + 42, ry + 42, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);

    const afterResizeBox = await floatScope.boundingBox();
    assert.ok(
      afterResizeBox &&
        afterResizeBox.width > afterDragBox.width + 20 &&
        afterResizeBox.height > afterDragBox.height + 20,
      `Expected resize to grow .px-xiaoz-float: before=${JSON.stringify(afterDragBox)} after=${JSON.stringify(afterResizeBox)}`,
    );

    // Reset (复位小Z 位置)
    await floatScope.hover();
    await page.getByRole('button', { name: '复位小Z 位置' }).click();
    await page.mouse.move(400, 300);
    await page.waitForTimeout(250);
    const afterResetBox = await floatScope.boundingBox();
    assert.ok(
      afterResetBox &&
        Math.abs(afterResetBox.x - origBox.x) <= 2 &&
        Math.abs(afterResetBox.y - origBox.y) <= 2 &&
        Math.abs(afterResetBox.width - origBox.width) <= 2 &&
        Math.abs(afterResetBox.height - origBox.height) <= 2,
      `Expected 复位小Z 位置 to restore original bounds: orig=${JSON.stringify(origBox)} reset=${JSON.stringify(afterResetBox)}`,
    );

    // Verify composer hit-tests & screenshot
    await assertElementHit(page, page.locator('.px-composer textarea'), '1920x1080 composer textarea');
    await assertElementHit(page, page.locator('.px-composer button[type="submit"]'), '1920x1080 composer submit');
    await assertNoHorizontalOverflow(page, 'workbench-fullbody-1920');
    await page.screenshot({ path: path.join(OUT_DIR, '01-workbench-fullbody-1920.png') });

    // 1366x768 workbench full-body
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(350);
    await assertVisibleLangCoreCanvas(floatScope, '1366x768 workbench full-body', 'full');
    await assertNoHorizontalOverflow(page, 'workbench-fullbody-1366');
    await assertElementHit(page, page.locator('.px-composer textarea'), '1366x768 composer textarea');
    await assertElementHit(page, page.locator('.px-composer button[type="submit"]'), '1366x768 composer submit');
    await page.screenshot({ path: path.join(OUT_DIR, '02-workbench-fullbody-1366.png') });

    // ------------------------------------------------------------------
    // 2. Immersive Classroom Default Half-Body + Legacy Migration + Toggle
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.evaluate(() => {
      localStorage.setItem(
        'parallax.ui.prefs.v2',
        JSON.stringify({
          theme: 'light',
          palette: 'clair',
          closeup: false,
          xiaoZMode: 'floating',
        }),
      );
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissSplash(page);
    await page.waitForTimeout(300);

    // Open paper + populate whiteboard + jump to page 3 + write draft
    await page.locator('.px-composer button[title="打开资料"]').click();
    await page.waitForSelector('[data-testid="reader-page-indicator"]', { timeout: 6000 });

    await page.locator('.px-composer textarea').fill('表 3 的服务时间包含排队吗？');
    await page.locator('.px-composer button[type="submit"]').click();
    await page.waitForSelector('.px-msg-ai[data-turn-status="completed"]', { timeout: 12000 });

    await page.getByLabel('页码跳转').fill('3');
    await page.getByLabel('页码跳转').press('Enter');
    await page.waitForFunction(
      () => document.querySelector('.px-pager__input')?.value === '3',
      { timeout: 6000 },
    );

    const convTitleBefore = await page
      .locator('.px-conv-item[aria-current="true"] .px-conv-item__title')
      .innerText();
    const draftText = '第3页服务时间与排队时间拆分草稿';
    await page.locator('.px-composer textarea').fill(draftText);

    // Enter Immersive Classroom
    await page.getByRole('button', { name: '沉浸课堂' }).click();
    await page.waitForSelector('.vn-stage', { timeout: 8000 });

    const castScope = page.locator('.vn-stage__cast');
    await castScope.waitFor({ state: 'visible', timeout: 10000 });
    const { avatar: castAvatar, canvas: castCanvas } = await assertVisibleLangCoreCanvas(
      castScope,
      'Immersive Classroom default half-body',
      'half',
    );
    assert.equal(
      await castAvatar.getAttribute('data-closeup'),
      'true',
      'Default immersive classroom half-body must set data-closeup="true"',
    );
    assert.equal(
      await page.getByRole('button', { name: '半身', exact: true }).getAttribute('aria-pressed'),
      'true',
      'HUD 半身 button must have aria-pressed="true" by default',
    );
    assert.ok(
      (await page.locator('.vn-hud__course').innerText()).includes('第 3 页'),
      'Current page 3 must be preserved on entering Immersive Classroom',
    );
    assert.equal(
      await page.locator('.vn-dock__composer textarea').inputValue(),
      draftText,
      'Composer draft must be preserved on entering Immersive Classroom',
    );

    // Verify continuous animation, gaze difference, and pointing on 板书
    await page.getByRole('tab', { name: '原文' }).click();
    await page.waitForTimeout(250);
    assert.equal(
      await castAvatar.getAttribute('data-pose'),
      'idle',
      'Expected idle pose on 原文 tab',
    );

    const c0 = await castCanvas.screenshot();
    await page.waitForTimeout(650);
    const c1 = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(c0, c1),
      0,
      'Immersive half-body XiaoZ must animate continuously across 650ms',
    );

    await page.mouse.move(280, 260);
    await page.waitForTimeout(300);
    const cGazeLeft = await castCanvas.screenshot();
    await page.mouse.move(1760, 720);
    await page.waitForTimeout(300);
    const cGazeRight = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(cGazeLeft, cGazeRight),
      0,
      'Immersive half-body XiaoZ must show gaze response difference',
    );

    await page.getByRole('tab', { name: '板书' }).click();
    await page.waitForTimeout(650);
    assert.equal(
      await castAvatar.getAttribute('data-pose'),
      'point',
      'Expected point pose on 板书 tab',
    );
    const cPoint = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(cGazeRight, cPoint),
      0,
      'Expected visual change when switching from idle gaze to pointing at 板书',
    );

    // Framing geometry check
    const castBox1920 = await castScope.boundingBox();
    const dockBox1920 = await page.locator('.vn-stage__dock').boundingBox();
    assert.ok(castBox1920 && castBox1920.y >= 0, `Cast boundingBox y must be >= 0: ${JSON.stringify(castBox1920)}`);
    assert.ok(
      dockBox1920 && dockBox1920.y >= castBox1920.y + castBox1920.height * 0.55,
      `Dock must not cover upper-body face area: cast=${JSON.stringify(castBox1920)} dock=${JSON.stringify(dockBox1920)}`,
    );

    await assertNoHorizontalOverflow(page, 'immersive-halfbody-default-1920');
    await page.screenshot({ path: path.join(OUT_DIR, '03-immersive-halfbody-default-1920.png') });

    // 1366x768 half-body
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(350);
    await assertVisibleLangCoreCanvas(castScope, 'Immersive half-body 1366x768', 'half');
    await assertNoHorizontalOverflow(page, 'immersive-halfbody-1366');
    await page.screenshot({ path: path.join(OUT_DIR, '04-immersive-halfbody-1366.png') });

    // 1280x820 half-body
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.waitForTimeout(300);
    await assertVisibleLangCoreCanvas(castScope, 'Immersive half-body 1280x820', 'half');
    await assertNoHorizontalOverflow(page, 'immersive-halfbody-1280x820');

    // Back at 1920x1080 -> toggle 全身 -> verify -> toggle back to 半身
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(350);
    const halfCanvasBuf = await castCanvas.screenshot();

    await page.getByRole('button', { name: '全身', exact: true }).click();
    await page.waitForSelector('.vn-stage__cast [data-framing="full"][data-rig="langcore"]', {
      timeout: 8000,
    });
    assert.equal(
      await castAvatar.getAttribute('data-closeup'),
      null,
      'data-closeup must be detached after toggling 全身',
    );
    await page.waitForTimeout(450);
    const fullCanvasBuf = await castCanvas.screenshot();
    assert.notEqual(
      Buffer.compare(halfCanvasBuf, fullCanvasBuf),
      0,
      'Full-body toggle canvas pixels must differ from half-body',
    );
    assert.ok(
      (await page.locator('.vn-hud__course').innerText()).includes('第 3 页'),
      'Current page 3 must remain preserved after 全身 toggle',
    );
    assert.equal(
      await page.locator('.vn-dock__composer textarea').inputValue(),
      draftText,
      'Draft must remain preserved after 全身 toggle',
    );
    await page.screenshot({ path: path.join(OUT_DIR, '05-immersive-fullbody-toggle-1920.png') });

    await page.getByRole('button', { name: '半身', exact: true }).click();
    await page.waitForSelector('.vn-stage__cast [data-framing="half"][data-closeup="true"]', {
      timeout: 8000,
    });

    // ------------------------------------------------------------------
    // 3. Paper Reading / Notes High-Density Avatar Form (1280x820) + Msg Avatar
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '专注工作台' }).click();
    await page.waitForSelector('.px-shell', { timeout: 6000 });
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.waitForTimeout(300);

    assert.equal(
      await page.locator('.px-conv-item[aria-current="true"] .px-conv-item__title').innerText(),
      convTitleBefore,
      'Active conversationId/title must survive mode & framing switches',
    );
    assert.equal(
      await page.locator('.px-pager__input').inputValue(),
      '3',
      'Reader page 3 must survive mode & framing switches',
    );
    assert.equal(
      await page.locator('.px-composer textarea').inputValue(),
      draftText,
      'Composer draft must survive mode & framing switches',
    );

    await page.getByRole('tab', { name: '原文阅读' }).click();
    await page.waitForSelector('.px-shell[data-xiaoz-form="avatar"]', { timeout: 6000 });
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      'Paper reading high-density mode at 1280x820 must hide .px-xiaoz-float',
    );

    const prevCompleted = await page.locator('.px-msg-ai[data-turn-status="completed"]').count();
    await page.locator('.px-composer textarea').fill('表 3 的服务时间包含排队吗？');
    await page.locator('.px-composer button[type="submit"]').click();
    await page.waitForFunction(
      (n) => document.querySelectorAll('.px-msg-ai[data-turn-status="completed"]').length > n,
      prevCompleted,
      { timeout: 12000 },
    );
    await page.evaluate(() => {
      const sc = document.querySelector('.px-chat-scroll');
      if (sc) sc.scrollTop = sc.scrollHeight;
    });
    await page.waitForTimeout(250);

    const msgAvatarImg = page.locator('.px-msg-ai__avatar img').last();
    await msgAvatarImg.waitFor({ state: 'visible', timeout: 6000 });
    const msgAvatarCheck = await msgAvatarImg.evaluate((el) => {
      const wrap = el.closest('.px-msg-ai__avatar');
      const wrapStyle = wrap ? getComputedStyle(wrap) : null;
      const rect = (wrap ?? el).getBoundingClientRect();
      return {
        complete: el.complete,
        naturalWidth: el.naturalWidth,
        width: rect.width,
        height: rect.height,
        borderRadius: wrapStyle?.borderRadius ?? '',
      };
    });
    assert.equal(msgAvatarCheck.complete, true, 'Message avatar img must finish loading');
    assert.ok(msgAvatarCheck.naturalWidth > 0, 'Message avatar img naturalWidth must be > 0');
    assert.ok(
      msgAvatarCheck.width >= 24 && msgAvatarCheck.height >= 24,
      `Message avatar size must be >= 24px: ${JSON.stringify(msgAvatarCheck)}`,
    );

    const rightmostCite = await findRightmostLocator(
      page.locator('.px-msg-chips .px-cite-btn', { hasText: '回到原文' }),
    );
    await assertElementHit(page, rightmostCite, '1280x820 rightmost 回到原文 .px-cite-btn');
    await assertElementHit(page, page.locator('.px-composer textarea'), '1280x820 composer textarea');
    await assertNoHorizontalOverflow(page, 'paper-reading-avatar-1280x820');
    await page.screenshot({ path: path.join(OUT_DIR, '06-paper-reading-avatar-1280x820.png') });

    // ------------------------------------------------------------------
    // 4. Narrow 900x620 Adaptation & Manual Hide Persistence
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 900, height: 620 });
    await page.waitForTimeout(350);
    await page.waitForSelector('.px-shell[data-xiaoz-form="avatar"]', { timeout: 6000 });
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      '900x620 workbench must keep .px-xiaoz-float count === 0',
    );

    const topbarAvatarImg = page.locator('.px-topbar__avatar img');
    await topbarAvatarImg.waitFor({ state: 'visible', timeout: 6000 });
    const topbarAvatarOk = await topbarAvatarImg.evaluate(
      (el) => el.complete && el.naturalWidth > 0 && el.getBoundingClientRect().width > 0,
    );
    assert.equal(topbarAvatarOk, true, 'TopBar avatar img must be visible with naturalWidth > 0');

    await assertElementHit(page, page.locator('.px-composer textarea'), '900x620 composer textarea');
    await assertElementHit(page, page.locator('.px-composer button[type="submit"]'), '900x620 composer submit');
    await assertElementHit(page, page.getByLabel('上一页'), '900x620 pager 上一页');
    await assertElementHit(page, page.getByLabel('下一页'), '900x620 pager 下一页');
    const rightmostCite900 = await findRightmostLocator(
      page.locator('.px-msg-chips .px-cite-btn', { hasText: '回到原文' }),
    );
    await assertElementHit(page, rightmostCite900, '900x620 rightmost 回到原文');
    await assertNoHorizontalOverflow(page, 'narrow-900x620-workbench');
    const topBarOverlap = await page.evaluate(() => {
      const items = Array.from(
        document.querySelectorAll('.px-topbar button, .px-topbar .px-scope-crumb__tag'),
      )
        .map((el) => ({ label: el.textContent?.trim() || el.getAttribute('aria-label') || '', rect: el.getBoundingClientRect() }))
        .filter((x) => x.rect.width > 0 && x.rect.height > 0);
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i].rect;
          const b = items[j].rect;
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
            return `${items[i].label} overlaps ${items[j].label}`;
          }
        }
      }
      return null;
    });
    assert.equal(topBarOverlap, null, `TopBar controls overlapped at 900x620: ${topBarOverlap}`);
    await page.screenshot({ path: path.join(OUT_DIR, '07-narrow-900x620-workbench.png') });

    // Switch to 沉浸课堂 at 900x620
    await page.getByRole('button', { name: '沉浸课堂' }).click();
    await page.waitForSelector('.vn-stage', { timeout: 6000 });
    await page.waitForTimeout(300);
    assert.equal(
      await page.locator('.vn-stage__cast').count(),
      0,
      '900x620 immersive classroom must hide .vn-stage__cast (no crushed figure)',
    );
    const dockAvatarImg = page.locator('.vn-dock__avatar img');
    await dockAvatarImg.waitFor({ state: 'visible', timeout: 6000 });
    const dockAvatarOk = await dockAvatarImg.evaluate(
      (el) => el.complete && el.naturalWidth > 0 && el.getBoundingClientRect().width > 0,
    );
    assert.equal(dockAvatarOk, true, 'Immersive 900x620 dock avatar img must be visible');
    await assertElementHit(page, page.locator('.vn-dock__composer textarea'), '900x620 dock textarea');
    await assertElementHit(page, page.locator('.vn-dock__composer button[type="submit"]'), '900x620 dock submit');
    await assertNoHorizontalOverflow(page, 'narrow-900x620-immersive');
    await page.screenshot({ path: path.join(OUT_DIR, '08-narrow-900x620-immersive.png') });

    // Back to 专注工作台 -> hide XiaoZ via TopBar toggle until 小Z 已隐 -> resize UP to 1920x1080
    await page.getByRole('button', { name: '专注工作台' }).click();
    await page.waitForSelector('.px-shell', { timeout: 6000 });
    const xiaozTopBtn = page.locator('.px-topbar button').filter({
      hasText: /小Z|头像模式|静读头像/,
    }).first();
    for (let step = 0; step < 4; step++) {
      const labelText = ((await xiaozTopBtn.textContent()) ?? '').trim();
      if (labelText.includes('小Z 已隐')) break;
      await xiaozTopBtn.click();
      await page.waitForTimeout(120);
    }
    assert.ok(
      ((await xiaozTopBtn.textContent()) ?? '').includes('小Z 已隐'),
      'TopBar XiaoZ toggle must reach 小Z 已隐',
    );

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.waitForTimeout(350);
    assert.equal(
      await page.locator('.px-xiaoz-float').count(),
      0,
      'Resizing UP to 1920x1080 must respect xiaoZMode === hidden (.px-xiaoz-float stays 0)',
    );
    await page.waitForSelector('.px-shell[data-xiaoz-form="hidden"]', { timeout: 5000 });

    // ------------------------------------------------------------------
    // 5. Pure Research Hidden + Dark Theme + Reduced Motion + Reload Restore
    // ------------------------------------------------------------------
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await page.getByRole('button', { name: '深海夜色' }).click();
    await page.waitForSelector('html[data-theme="dark"]', { timeout: 5000 });
    await page.getByLabel('减少动态效果').check();
    await page.waitForSelector('html[data-reduced-motion="true"]', { timeout: 5000 });
    await page.getByRole('button', { name: '关闭设置', exact: true }).click();

    await page.getByRole('button', { name: '纯研究' }).click();
    await page.waitForSelector('.px-shell[data-display-mode="research"]', { timeout: 6000 });
    await page.waitForTimeout(300);

    assert.equal(
      await page.locator('[data-persona="zhipu_xiaoz"]').count(),
      0,
      'Pure Research mode must hide all [data-persona="zhipu_xiaoz"] nodes',
    );
    assert.equal(
      await page.locator('canvas.lesson-avatar__inochi').count(),
      0,
      'Pure Research mode must mount 0 LangCore canvases',
    );
    await assertNoHorizontalOverflow(page, 'research-hidden-dark-1366');
    await page.screenshot({ path: path.join(OUT_DIR, '09-research-hidden-dark-1366.png') });

    // Reload and verify dark + reducedMotion + 小Z 已隐 restored cleanly
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissSplash(page);
    await page.waitForTimeout(300);

    const restored = await page.evaluate(() => {
      const prefs = JSON.parse(localStorage.getItem('parallax.ui.prefs.v2') || '{}');
      return {
        theme: document.documentElement.dataset.theme ?? null,
        reducedMotion: document.documentElement.dataset.reducedMotion ?? null,
        xiaoZMode: prefs.xiaoZMode ?? null,
      };
    });
    assert.equal(restored.theme, 'dark', 'Reload must restore data-theme="dark"');
    assert.equal(restored.reducedMotion, 'true', 'Reload must restore data-reduced-motion="true"');
    assert.equal(restored.xiaoZMode, 'hidden', 'Reload must restore xiaoZMode="hidden"');
    assert.equal(await page.locator('.px-xiaoz-float').count(), 0, 'Reload must keep .px-xiaoz-float at 0');
    await page.waitForSelector('.px-shell[data-xiaoz-form="hidden"]', { timeout: 5000 });
    assert.ok(
      (await page.locator('.px-topbar').innerText()).includes('小Z 已隐'),
      'Reload must restore 小Z 已隐 in TopBar',
    );

    await context.close();

    // ------------------------------------------------------------------
    // 6. Brand Icon Multi-Size Visual Preview (10-brand-icon-preview.png)
    // ------------------------------------------------------------------
    const previewPath = path.join(OUT_DIR, '10-brand-icon-preview.png');
    await renderBrandIconPreviewBoard(previewPath);

    assert.equal(
      xiaozHttpErrors.length,
      0,
      `Unexpected HTTP >= 400 responses for XiaoZ assets: ${xiaozHttpErrors.join('; ')}`,
    );
    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join('; ')}`);

    console.log('E2E_RC4_PASSED', {
      outDir: OUT_DIR,
      screenshots: [
        '01-workbench-fullbody-1920.png',
        '02-workbench-fullbody-1366.png',
        '03-immersive-halfbody-default-1920.png',
        '04-immersive-halfbody-1366.png',
        '05-immersive-fullbody-toggle-1920.png',
        '06-paper-reading-avatar-1280x820.png',
        '07-narrow-900x620-workbench.png',
        '08-narrow-900x620-immersive.png',
        '09-research-hidden-dark-1366.png',
        '10-brand-icon-preview.png',
      ],
      xiaozHttpErrors: xiaozHttpErrors.length,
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
