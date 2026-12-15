import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoHost } from '../src/host/demoHost.ts';
import {
  IMMERSIVE_FRAMING_VERSION,
  PREFS_STORAGE_KEY,
  loadPreferences,
} from '../src/state/preferences.ts';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';

function setupMockStorage() {
  const storeMap = new Map();
  globalThis.localStorage = {
    getItem: (k) => storeMap.get(k) ?? null,
    setItem: (k, v) => storeMap.set(k, v),
    removeItem: (k) => storeMap.delete(k),
    clear: () => storeMap.clear(),
    key: () => null,
    length: 0,
  };
  return storeMap;
}

test('RC4 Test 1: legacy preferences migration defaults immersiveFraming to half while preserving existing prefs', () => {
  setupMockStorage();
  globalThis.localStorage.setItem(
    PREFS_STORAGE_KEY,
    JSON.stringify({
      theme: 'dark',
      palette: 'twilight',
      fontScale: 'lg',
      reducedMotion: true,
      xiaoZMode: 'hidden',
      closeup: false,
    }),
  );

  const prefs = loadPreferences();
  assert.equal(prefs.immersiveFraming, 'half');
  assert.equal(prefs.immersiveFramingVersion, IMMERSIVE_FRAMING_VERSION);
  assert.equal(prefs.immersiveFramingVersion, 4);
  assert.equal(prefs.theme, 'dark');
  assert.equal(prefs.palette, 'twilight');
  assert.equal(prefs.fontScale, 'lg');
  assert.equal(prefs.reducedMotion, true);
  assert.equal(prefs.xiaoZMode, 'hidden');

  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host);
  try {
    const state = store.getState();
    assert.equal(state.immersiveFraming, 'half');
    assert.equal(state.closeup, true);
    assert.equal(state.theme, 'dark');
    assert.equal(state.palette, 'twilight');
    assert.equal(state.fontScale, 'lg');
    assert.equal(state.reducedMotion, true);
    assert.equal(state.xiaoZMode, 'hidden');
  } finally {
    store.getState().disposeStore();
  }
});

test('RC4 Test 2: explicit immersive framing persists across store instances', () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });

  const store1 = createWorkbenchStore(host);
  try {
    assert.equal(store1.getState().immersiveFraming, 'half');
    assert.equal(store1.getState().closeup, true);

    store1.getState().setImmersiveFraming('full');
    assert.equal(store1.getState().immersiveFraming, 'full');
    assert.equal(store1.getState().closeup, false);

    const savedFull = JSON.parse(globalThis.localStorage.getItem(PREFS_STORAGE_KEY));
    assert.equal(savedFull.immersiveFramingVersion, 4);
    assert.equal(savedFull.immersiveFraming, 'full');
  } finally {
    store1.getState().disposeStore();
  }

  const store2 = createWorkbenchStore(host);
  try {
    assert.equal(store2.getState().immersiveFraming, 'full');
    assert.equal(store2.getState().closeup, false);

    store2.getState().setImmersiveFraming('half');
    assert.equal(store2.getState().immersiveFraming, 'half');
    assert.equal(store2.getState().closeup, true);

    const savedHalf = JSON.parse(globalThis.localStorage.getItem(PREFS_STORAGE_KEY));
    assert.equal(savedHalf.immersiveFramingVersion, 4);
    assert.equal(savedHalf.immersiveFraming, 'half');
  } finally {
    store2.getState().disposeStore();
  }

  const store3 = createWorkbenchStore(host);
  try {
    assert.equal(store3.getState().immersiveFraming, 'half');
    assert.equal(store3.getState().closeup, true);
  } finally {
    store3.getState().disposeStore();
  }
});

test('RC4 Test 3: scene and framing switches preserve session and learning state', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host);

  try {
    await store.getState().openConversation({ kind: 'free' }, 'demo-01');
    await store.getState().pickAndOpenSource(1);
    await store.getState().goToPage(3);
    await store.getState().requestAccess('read');

    const expectedDraft = '第 3 页表 3 排队时间与服务时间的边界草稿';
    store.getState().setDraftText(expectedDraft);
    store.getState().setHelpCeiling(2);
    store.getState().addLocalNote('第 3 页手稿笔记：服务时间不含排队');
    await store.getState().submitTurn({ text: '请帮我核对第 3 页表 3 服务时间口径' });

    const before = store.getState();
    const expectedConvId = before.conversationId;
    const expectedTurnsLen = before.turns.length;
    const expectedAccess = before.access;
    const expectedNotesLen = before.localNotes.length;

    assert.ok(expectedConvId, 'expected non-empty conversationId');
    assert.ok(expectedTurnsLen >= 1, 'expected at least 1 submitted turn');
    assert.equal(expectedAccess, 'read');
    assert.equal(before.currentPage, 3);
    assert.equal(before.draftText, expectedDraft);
    assert.equal(before.helpCeiling, 2);
    assert.equal(expectedNotesLen, 1);

    store.getState().setDisplayMode('immersive');
    store.getState().setImmersiveFraming('full');
    store.getState().setImmersiveFraming('half');
    store.getState().setDisplayMode('research');
    store.getState().setDisplayMode('focus');
    store.getState().setReadingCompanionForm('half');
    store.getState().setReadingCompanionForm('avatar');

    const after = store.getState();
    assert.equal(after.conversationId, expectedConvId);
    assert.equal(after.turns.length, expectedTurnsLen);
    assert.equal(after.access, expectedAccess);
    assert.equal(after.currentPage, 3);
    assert.equal(after.draftText, expectedDraft);
    assert.equal(after.helpCeiling, 2);
    assert.equal(after.localNotes.length, expectedNotesLen);
    assert.equal(after.displayMode, 'focus');
    assert.equal(after.immersiveFraming, 'half');
    assert.equal(after.readingCompanionForm, 'avatar');
  } finally {
    store.getState().disposeStore();
  }
});
