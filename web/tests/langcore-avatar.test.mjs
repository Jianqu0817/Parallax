import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// langcore-upstream/engine/physics.ts uses extensionless TS imports; resolve them for Node ESM.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('.') &&
      !specifier.endsWith('.ts') &&
      !specifier.endsWith('.js') &&
      !specifier.endsWith('.mjs')
    ) {
      try {
        const candidate = new URL(`${specifier}.ts`, context.parentURL);
        if (fs.existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, shortCircuit: true };
        }
      } catch {
        // Fall through to Node's default resolver.
      }
    }
    return nextResolve(specifier, context);
  },
});

const { resolveModelAsset } = await import('../src/theme/live2dBridge.ts');
const {
  LANGCORE_PHYSICS,
  LANGCORE_VIEW,
  LangCoreClassroomDriver,
  closeupView,
} = await import('../src/theme/langcoreAvatar.ts');
const { Live2DPhysicsEngine } = await import(
  '../src/theme/langcore-upstream/engine/physics.ts'
);

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(TESTS_DIR, '..');
const PUBLIC_DIR = path.join(WEB_ROOT, 'public');

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

function makeIdleInput(overrides = {}) {
  return {
    expression: 'neutral',
    pointing: false,
    x: 0,
    y: 0,
    mouth: 0,
    speaking: false,
    ...overrides,
  };
}

test('1. resolveModelAsset avoids double prefix and resolves rig, pack, and part URLs across origins', () => {
  const origins = [
    'http://127.0.0.1:5174/',
    'http://127.0.0.1:5174/sub/index.html',
    'parallax://app/index.html',
  ];

  for (const originHref of origins) {
    const dir = './assets/personas/zhipu_xiaoz/';
    const rigUrl = resolveModelAsset(dir, 'langcore/rig.json', undefined, originHref);
    const packUrl = resolveModelAsset(dir, 'langcore/pack.json', undefined, originHref);

    assert.equal(countOccurrences(rigUrl, 'assets/personas/zhipu_xiaoz/'), 1);
    assert.equal(countOccurrences(packUrl, 'assets/personas/zhipu_xiaoz/'), 1);
    assert.ok(rigUrl.endsWith('/assets/personas/zhipu_xiaoz/langcore/rig.json'));
    assert.ok(packUrl.endsWith('/assets/personas/zhipu_xiaoz/langcore/pack.json'));

    const partUrl = resolveModelAsset(
      dir,
      './characters/nemuri/parts/face_base.png',
      rigUrl,
      originHref,
    );
    assert.equal(countOccurrences(partUrl, 'assets/personas/zhipu_xiaoz/'), 1);
    assert.ok(
      partUrl.endsWith('/assets/personas/zhipu_xiaoz/langcore/characters/nemuri/parts/face_base.png'),
    );
  }

  // Leading slash directory resolves from origin root even when origin has a sub-path
  const rootRigUrl = resolveModelAsset(
    '/assets/personas/zhipu_xiaoz/',
    'langcore/rig.json',
    undefined,
    'http://127.0.0.1:5174/sub/index.html',
  );
  assert.equal(
    rootRigUrl,
    'http://127.0.0.1:5174/assets/personas/zhipu_xiaoz/langcore/rig.json',
  );
  const rootPartUrl = resolveModelAsset(
    '/assets/personas/zhipu_xiaoz/',
    './characters/nemuri/parts/face_base.png',
    rootRigUrl,
    'http://127.0.0.1:5174/sub/index.html',
  );
  assert.equal(
    rootPartUrl,
    'http://127.0.0.1:5174/assets/personas/zhipu_xiaoz/langcore/characters/nemuri/parts/face_base.png',
  );

  // Directory without trailing slash still normalizes to a directory package URL
  const noSlashRigUrl = resolveModelAsset(
    './assets/personas/zhipu_xiaoz',
    'langcore/rig.json',
    undefined,
    'http://127.0.0.1:5174/',
  );
  assert.equal(
    noSlashRigUrl,
    'http://127.0.0.1:5174/assets/personas/zhipu_xiaoz/langcore/rig.json',
  );
  const noSlashPartUrl = resolveModelAsset(
    './assets/personas/zhipu_xiaoz',
    './characters/nemuri/parts/face_base.png',
    noSlashRigUrl,
    'http://127.0.0.1:5174/',
  );
  assert.equal(
    noSlashPartUrl,
    'http://127.0.0.1:5174/assets/personas/zhipu_xiaoz/langcore/characters/nemuri/parts/face_base.png',
  );
});

test('2. resolveModelAsset rejects path traversal, sibling prefix bypass, external origins, queries, hashes, and escaping base', () => {
  const dir = './assets/personas/zhipu_xiaoz/';
  const originHref = 'http://127.0.0.1:5174/';

  const maliciousPaths = [
    '../secret.png',
    '../zhipu_xiaoz_evil/a.png',
    'https://evil.com/a.png',
    '//evil.com/a.png',
    'a\\b.png',
    'a.png?x=1',
    'a.png#hash',
    'langcore/%2f..%2fsecret',
  ];

  for (const badPath of maliciousPaths) {
    assert.throws(
      () => resolveModelAsset(dir, badPath, undefined, originHref),
      /Invalid Live2D asset path|escapes its character package/,
      `Expected resolveModelAsset to reject path: ${badPath}`,
    );
  }

  const escapingBases = [
    '../other/rig.json',
    '../zhipu_xiaoz_evil/rig.json',
    'https://evil.com/rig.json',
    '//evil.com/rig.json',
    'http://127.0.0.1:5174/assets/personas/other/rig.json',
    'langcore\\rig.json',
  ];

  for (const badBase of escapingBases) {
    assert.throws(
      () => resolveModelAsset(dir, 'part.png', badBase, originHref),
      /Invalid Live2D asset path|escapes its character package/,
      `Expected resolveModelAsset to reject escaping base: ${badBase}`,
    );
  }
});

test('3. real disk assets in zhipu_xiaoz character.json and all 48 rig parts exist under web/public', () => {
  const charPath = path.join(PUBLIC_DIR, 'assets/personas/zhipu_xiaoz/character.json');
  const rigDiskPath = path.join(PUBLIC_DIR, 'assets/personas/zhipu_xiaoz/langcore/rig.json');

  const character = JSON.parse(fs.readFileSync(charPath, 'utf8'));
  const rig = JSON.parse(fs.readFileSync(rigDiskPath, 'utf8'));

  assert.equal(rig.parts.length, 48);

  const dir = './assets/personas/zhipu_xiaoz/';
  const originHref = 'parallax://app/index.html';

  const rigUrl = resolveModelAsset(dir, character.langcore.rig, undefined, originHref);
  const packUrl = resolveModelAsset(dir, character.langcore.pack, undefined, originHref);

  const urlsToVerify = [rigUrl, packUrl];
  for (const part of rig.parts) {
    urlsToVerify.push(resolveModelAsset(dir, part.src, rigUrl, originHref));
  }

  assert.equal(urlsToVerify.length, 50);

  for (const assetUrl of urlsToVerify) {
    const parsed = new URL(assetUrl);
    const relativePath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
    const diskPath = path.join(PUBLIC_DIR, relativePath);
    assert.equal(
      fs.existsSync(diskPath),
      true,
      `Missing asset on disk for ${assetUrl} -> ${diskPath}`,
    );
  }
});

test('4a. continuous idle breathing/micro-sway changes params and auto-blink dips ParamEyeLOpen < 0.5 within 4.5s', () => {
  const driver = new LangCoreClassroomDriver();
  const physics = new Live2DPhysicsEngine();
  const dt = 1 / 60;
  const totalSteps = Math.ceil(4.5 / dt);

  const breathValues = [];
  const angleXValues = [];
  const hairFrontValues = [];
  let minEyeLOpen = Infinity;

  for (let i = 0; i < totalSteps; i++) {
    const driven = driver.step(dt, makeIdleInput(), false);
    const simulated = physics.update(dt, driven, LANGCORE_PHYSICS, true);
    breathValues.push(simulated.ParamBreath);
    angleXValues.push(simulated.ParamAngleX);
    hairFrontValues.push(simulated.ParamHairFront);
    if (simulated.ParamEyeLOpen < minEyeLOpen) {
      minEyeLOpen = simulated.ParamEyeLOpen;
    }
  }

  assert.ok(
    Math.max(...breathValues) - Math.min(...breathValues) > 0.2,
    'Expected ParamBreath to oscillate continuously during idle',
  );
  assert.ok(
    Math.max(...angleXValues) - Math.min(...angleXValues) > 0.5,
    'Expected ParamAngleX micro-sway to vary continuously during idle',
  );
  assert.ok(
    Math.max(...hairFrontValues) - Math.min(...hairFrontValues) > 0.005,
    'Expected ParamHairFront physics pendulum to vary continuously during idle',
  );
  assert.ok(
    minEyeLOpen < 0.5,
    `Expected auto-blink to drop ParamEyeLOpen below 0.5 within 4.5s, got min=${minEyeLOpen}`,
  );
});

test('4b. gaze inputs update ParamEyeBallX, ParamEyeBallY, and ParamAngleX', () => {
  const dt = 1 / 60;
  const steps = 60;

  const leftDriver = new LangCoreClassroomDriver();
  const rightDriver = new LangCoreClassroomDriver();
  const upDriver = new LangCoreClassroomDriver();
  const downDriver = new LangCoreClassroomDriver();

  let leftOut;
  let rightOut;
  let upOut;
  let downOut;

  for (let i = 0; i < steps; i++) {
    leftOut = leftDriver.step(dt, makeIdleInput({ x: -0.6, y: 0.4 }), false);
    rightOut = rightDriver.step(dt, makeIdleInput({ x: 0.6, y: 0.4 }), false);
    upOut = upDriver.step(dt, makeIdleInput({ x: 0, y: 0.4 }), false);
    downOut = downDriver.step(dt, makeIdleInput({ x: 0, y: -0.4 }), false);
  }

  assert.ok(leftOut.ParamEyeBallX < -0.2, `Expected negative ParamEyeBallX for x=-0.6, got ${leftOut.ParamEyeBallX}`);
  assert.ok(rightOut.ParamEyeBallX > 0.2, `Expected positive ParamEyeBallX for x=+0.6, got ${rightOut.ParamEyeBallX}`);
  assert.ok(rightOut.ParamEyeBallX - leftOut.ParamEyeBallX > 0.5);

  assert.ok(
    rightOut.ParamAngleX > leftOut.ParamAngleX + 5,
    `Expected ParamAngleX to follow gaze X (${leftOut.ParamAngleX} vs ${rightOut.ParamAngleX})`,
  );

  assert.ok(upOut.ParamEyeBallY > 0.2, `Expected positive ParamEyeBallY for y=0.4, got ${upOut.ParamEyeBallY}`);
  assert.ok(upOut.ParamEyeBallY > downOut.ParamEyeBallY + 0.4);
});

test('4c. teaching expressions produce distinct ParamBrowLY / ParamMouthForm / ParamEyeLSmile values', () => {
  const names = ['explaining', 'curious', 'encouraging', 'empathetic', 'focused'];
  const dt = 1 / 60;
  const steps = 90; // 1.5s so expression blend settles

  const results = {};
  for (const expression of names) {
    const driver = new LangCoreClassroomDriver();
    let out;
    for (let i = 0; i < steps; i++) {
      out = driver.step(dt, makeIdleInput({ expression }), false);
    }
    results[expression] = {
      ParamBrowLY: out.ParamBrowLY,
      ParamMouthForm: out.ParamMouthForm,
      ParamEyeLSmile: out.ParamEyeLSmile,
    };
  }

  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = results[names[i]];
      const b = results[names[j]];
      const diff =
        Math.abs(a.ParamBrowLY - b.ParamBrowLY) +
        Math.abs(a.ParamMouthForm - b.ParamMouthForm) +
        Math.abs(a.ParamEyeLSmile - b.ParamEyeLSmile);
      assert.ok(
        diff > 0.15,
        `Expected ${names[i]} and ${names[j]} to have distinct expression params (diff=${diff})`,
      );
    }
  }

  assert.ok(results.curious.ParamBrowLY > results.focused.ParamBrowLY);
  assert.ok(results.encouraging.ParamMouthForm > results.explaining.ParamMouthForm);
  assert.ok(results.encouraging.ParamEyeLSmile > results.empathetic.ParamEyeLSmile);
  assert.ok(results.empathetic.ParamEyeLSmile > results.focused.ParamEyeLSmile);
});

test('4d. pointing=true drives ParamArmR differently from pointing=false (idle)', () => {
  const dt = 1 / 60;
  const steps = 45;

  const idleDriver = new LangCoreClassroomDriver();
  const pointDriver = new LangCoreClassroomDriver();
  let idleOut;
  let pointOut;

  for (let i = 0; i < steps; i++) {
    idleOut = idleDriver.step(dt, makeIdleInput({ pointing: false }), false);
    pointOut = pointDriver.step(dt, makeIdleInput({ pointing: true }), false);
  }

  assert.ok(
    pointOut.ParamArmR > 0.3 && idleOut.ParamArmR < -0.3,
    `Expected pointing ParamArmR (${pointOut.ParamArmR}) to differ sharply from idle (${idleOut.ParamArmR})`,
  );
  assert.ok(Math.abs(pointOut.ParamArmR - idleOut.ParamArmR) > 1.0);
});

test('4e. speaking=true produces ParamMouthOpenY > 0 vs 0 when idle', () => {
  const dt = 1 / 60;
  const steps = 30;

  const idleDriver = new LangCoreClassroomDriver();
  const speakingDriver = new LangCoreClassroomDriver();
  let maxSpeakingMouth = 0;
  let maxIdleMouth = 0;

  for (let i = 0; i < steps; i++) {
    const idleOut = idleDriver.step(dt, makeIdleInput({ speaking: false, mouth: 0 }), false);
    const speakOut = speakingDriver.step(dt, makeIdleInput({ speaking: true, mouth: 0 }), false);
    maxIdleMouth = Math.max(maxIdleMouth, idleOut.ParamMouthOpenY);
    maxSpeakingMouth = Math.max(maxSpeakingMouth, speakOut.ParamMouthOpenY);
  }

  assert.equal(maxIdleMouth, 0);
  assert.ok(maxSpeakingMouth > 0.1, `Expected ParamMouthOpenY > 0 when speaking, got ${maxSpeakingMouth}`);
});

test('text stops on the first silent frame, including a pause for thought', () => {
  const driver = new LangCoreClassroomDriver();
  for (const expression of ['thinking', 'neutral']) {
    const talking = driver.step(1 / 60, makeIdleInput({ speaking: true }), false);
    assert.ok(talking.ParamMouthOpenY > 0);
    for (let i = 0; i < 90; i++) {
      const silent = driver.step(1 / 60, makeIdleInput({ expression }), false);
      assert.equal(silent.ParamMouthOpenY, 0);
      assert.equal(Math.abs(silent.ParamMouthFunnel), 0);
    }
  }
});

test('4f. closeupView(800, 900, 760) vs LANGCORE_VIEW produces significantly higher zoom and distinct panY', () => {
  const closeup = closeupView(800, 900, 760);

  assert.ok(
    closeup.zoom > LANGCORE_VIEW.zoom * 1.8,
    `Expected closeup zoom (${closeup.zoom}) to be significantly higher than LANGCORE_VIEW (${LANGCORE_VIEW.zoom})`,
  );
  assert.ok(
    Math.abs(closeup.panY - LANGCORE_VIEW.panY) > 0.5,
    `Expected closeup panY (${closeup.panY}) to be distinct from LANGCORE_VIEW (${LANGCORE_VIEW.panY})`,
  );
});
