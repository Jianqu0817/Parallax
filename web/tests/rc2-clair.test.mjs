import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoHost } from '../src/host/demoHost.ts';
import {
  defaultPreferences,
  loadPreferences,
  mapLegacyPalette,
  PREFS_STORAGE_KEY,
} from '../src/state/preferences.ts';
import { createWorkbenchStore, resetSplashGuardForTests } from '../src/state/workbenchStore.ts';

test('RC2 preferences map legacy palettes cleanly without resetting theme or reducedMotion', () => {
  assert.equal(mapLegacyPalette('classic'), 'clair');
  assert.equal(mapLegacyPalette('jade'), 'celadon');
  assert.equal(mapLegacyPalette('iris'), 'ether');
  assert.equal(mapLegacyPalette('twilight'), 'twilight');

  const storeMap = new Map();
  globalThis.localStorage = {
    getItem: (k) => storeMap.get(k) ?? null,
    setItem: (k, v) => storeMap.set(k, v),
    removeItem: (k) => storeMap.delete(k),
    clear: () => storeMap.clear(),
    key: () => null,
    length: 0,
  };

  try {
    storeMap.set(
      'parallax.ui.prefs.v1',
      JSON.stringify({
        theme: 'dark',
        palette: 'jade',
        reducedMotion: true,
        fontScale: 'lg',
      }),
    );
    const loaded = loadPreferences();
    assert.equal(loaded.theme, 'dark');
    assert.equal(loaded.palette, 'celadon');
    assert.equal(loaded.reducedMotion, true);
    assert.equal(loaded.fontScale, 'lg');

    // Clean state
    storeMap.delete('parallax.ui.prefs.v1');
    storeMap.delete(PREFS_STORAGE_KEY);
    const def = defaultPreferences();
    assert.equal(def.palette, 'clair');
    assert.equal(def.soundEnabled, true);
  } finally {
    delete globalThis.localStorage;
  }
});

test('RC2 multi-doc tabs preserve independent page & scroll and secondary read switches to reader', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: false });
  await store.getState().openConversation({ kind: 'free' });

  const docs = await host.library(store.getState().conversationId);
  assert.ok(docs.length >= 2);

  await store.getState().openKnownSource(docs[0], 3, 'primary');
  store.getState().savePageScroll(3, 240);

  await store.getState().openKnownSource(docs[1], 2, 'primary');
  assert.equal(store.getState().openTabs.length, 2);
  assert.equal(store.getState().currentPage, 2);

  // Switch back without passing explicit page -> restores saved page 3 & scroll 240
  await store.getState().openKnownSource(docs[0]);
  assert.equal(store.getState().currentPage, 3);
  assert.equal(store.getState().scrollByPage[3], 240);

  // Opening secondary from library forces reader tab in both focus and immersive
  store.getState().setWorkspaceTab('library');
  store.getState().setImmersiveTab('board');
  await store.getState().openKnownSource(docs[1], 1, 'secondary');
  assert.equal(store.getState().workspaceTab, 'reader');
  assert.equal(store.getState().immersiveTab, 'reader');
  assert.equal(store.getState().dualReadEnabled, true);
});

test('RC2 layout presets, custom spaces, and XiaoZ preferences persist cleanly', async () => {
  resetSplashGuardForTests();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: false });
  await store.getState().openConversation({ kind: 'free' });

  store.getState().applyLayoutPreset('reading');
  assert.equal(store.getState().layoutPreset, 'reading');
  assert.equal(store.getState().splitRatio, 0.68);

  store.getState().setXiaoZMode('hidden');
  assert.equal(store.getState().xiaoZMode, 'hidden');

  await store.getState().addCustomSpace({ kind: 'project', id: '信号采样专题' });
  assert.equal(store.getState().scope.kind, 'project');
  assert.ok(store.getState().spaces.some((s) => s.kind === 'project' && s.name === '信号采样专题'));
});
