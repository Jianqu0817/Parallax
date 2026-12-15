import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoHost } from '../src/host/demoHost.ts';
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

test('RC2 restart sequence restores all 5 required items in a brand new store instance', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const convId = 'rc2-restart-seq';

  // Store 1 (before close)
  const store1 = createWorkbenchStore(host, {
    initialScope: { kind: 'free' },
    initialConversationId: convId,
  });
  const unsub1 = host.onBeforeClose(() =>
    store1.getState().flushWorkspaceSave(undefined, { throwOnError: true }),
  );
  await store1.getState().openConversation({ kind: 'free' }, convId);

  // 1. Open doc -> go to page 3 -> pick sentence containing 排队等待 -> excerpt to note
  await store1.getState().pickAndOpenSource(1);
  await store1.getState().goToPage(3, 'primary');
  const p3Text = store1.getState().pageText;
  assert.ok(p3Text.includes('排队等待'), 'expected page 3 to contain 排队等待');
  store1.getState().setSelectedAnchor({
    resourceId: 'demo-paper',
    revision: 'r1',
    page: 3,
    quote: '等待进入队列的时间与服务时间需要区分',
  });
  store1.getState().addLocalNote('第3页摘录：排队等待与服务时间需要严格区分', store1.getState().selectedAnchor);

  // 2. Ask & update board
  await store1.getState().submitTurn({ text: '把第 3 页表 3 的指标口径写到白板' });

  // 3. Create Dialectica claim containing 总耗时, revise to 只在排队时间不变时成立 with reason 队列可能变长
  const diaId = store1.getState().createDialectica('只要计算耗时降低，端到端总耗时就一定下降');
  await store1.getState().runDialecticaCompare(diaId);
  store1.getState().addDialecticaRevision(diaId, '只在排队时间不变时成立', '队列可能变长');

  // 4. Return to reader -> enter immersive & exit -> set helpCeiling = 3 -> type draft
  store1.getState().setWorkspaceTab('reader');
  store1.getState().setDisplayMode('immersive');
  store1.getState().setDisplayMode('focus');
  store1.getState().setHelpCeiling(3);
  store1.getState().setDraftText('明天先核对排队时间');

  // Flush on close and unmount Store 1
  await host.demo.triggerBeforeClose();
  unsub1();
  store1.getState().disposeStore();

  // Verify persisted payload in host never wrote workspace into localStorage
  const saved = host.demo.getSavedWorkspace(convId);
  assert.equal(saved.currentPage, 3);
  assert.equal(saved.draftText, '明天先核对排队时间');
  assert.equal(saved.helpCeiling, 3);
  assert.equal(globalThis.localStorage.getItem('rc2-restart-seq'), null);

  // Store 2 (fresh restart simulation, zero shared Zustand RAM)
  const store2 = createWorkbenchStore(host, {
    initialScope: { kind: 'free' },
    initialConversationId: convId,
  });
  await store2.getState().openConversation({ kind: 'free' }, convId);
  // Allow background silent page hydration promise to settle
  await new Promise((r) => setTimeout(r, 20));

  const s2 = store2.getState();
  assert.equal(s2.currentPage, 3);
  assert.equal(s2.draftText, '明天先核对排队时间');
  assert.equal(s2.helpCeiling, 3);
  assert.equal(s2.localNotes.length, 1);
  assert.equal(s2.localNotes[0].page, 3);
  assert.ok(s2.localNotes[0].quote?.includes('等待') || s2.localNotes[0].text.includes('排队等待'));
  assert.equal(s2.dialecticaItems.length, 1);
  assert.ok(s2.dialecticaItems[0].originalClaim.includes('总耗时'));
  assert.equal(s2.dialecticaItems[0].revisions[0].text, '只在排队时间不变时成立');
  assert.equal(s2.dialecticaItems[0].revisions[0].note, '队列可能变长');
  store2.getState().disposeStore();
});

test('RC2 workspace hydration never gets overwritten before loadWorkspace resolves & flushes under original conversationId', async () => {
  setupMockStorage();
  const baseHost = createDemoHost({ chunkDelayMs: 0 });
  const saveCalls = [];
  let releaseLoad = null;
  const wrappedHost = {
    ...baseHost,
    async loadWorkspace(id) {
      if (id === 'conv-a') {
        await new Promise((resolve) => {
          releaseLoad = resolve;
        });
      }
      return baseHost.loadWorkspace(id);
    },
    async saveWorkspace(id, patch) {
      saveCalls.push({ id, patch });
      return baseHost.saveWorkspace(id, patch);
    },
  };

  await baseHost.saveWorkspace('conv-a', {
    draftText: '来自服务端磁盘的真实草稿',
    helpCeiling: 2,
    currentPage: 4,
  });

  const store = createWorkbenchStore(wrappedHost);
  const openPromise = store.getState().openConversation({ kind: 'free' }, 'conv-a');
  await new Promise((r) => setTimeout(r, 15));
  // Before loadWorkspace settles, edits should not overwrite conv-a with blank defaults
  assert.equal(saveCalls.length, 0);

  releaseLoad?.();
  await openPromise;
  assert.equal(store.getState().draftText, '来自服务端磁盘的真实草稿');
  assert.equal(store.getState().helpCeiling, 2);

  // Edit conv-a draft, then switch immediately to conv-b before debounce fires
  store.getState().setDraftText('切换前尚未防抖落盘的新草稿');
  await store.getState().openConversation({ kind: 'free' }, 'conv-b');

  // Verify conv-a was flushed under conv-a (never written under conv-b)
  const flushForA = saveCalls.filter((c) => c.id === 'conv-a' && c.patch.draftText === '切换前尚未防抖落盘的新草稿');
  const leakToB = saveCalls.filter((c) => c.id === 'conv-b' && c.patch.draftText === '切换前尚未防抖落盘的新草稿');
  assert.equal(flushForA.length, 1);
  assert.equal(leakToB.length, 0);
  store.getState().disposeStore();
});

test('RC2 failed workspace save stays visible as error, retains dirty keys, and succeeds on retry', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host);
  await store.getState().openConversation({ kind: 'free' }, 'conv-err');

  host.demo.setWorkspaceSaveFail(true);
  store.getState().setDraftText('待重试保存的关键思路');
  await store.getState().flushWorkspaceSave();

  assert.equal(store.getState().workspaceSaveStatus, 'error');
  assert.ok(store.getState().workspaceSaveError?.includes('失败'));

  host.demo.setWorkspaceSaveFail(false);
  await store.getState().flushWorkspaceSave();

  assert.equal(store.getState().workspaceSaveStatus, 'saved');
  assert.equal(host.demo.getSavedWorkspace('conv-err').draftText, '待重试保存的关键思路');
  store.getState().disposeStore();
});

test('RC2 spaces CRUD uses stable IDs across create, rename, archive, and restore', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host);
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  const created = await store.getState().mutateSpace({
    type: 'create',
    kind: 'project',
    name: '系统调优研究',
  });
  assert.ok(created?.id);
  const stableId = created.id;

  const renamed = await store.getState().mutateSpace({
    type: 'rename',
    id: stableId,
    name: '系统调优阶段二',
  });
  assert.equal(renamed?.id, stableId);
  assert.equal(renamed?.name, '系统调优阶段二');

  await store.getState().mutateSpace({ type: 'archive', id: stableId });
  assert.equal(store.getState().spaces.find((s) => s.id === stableId)?.archived, true);

  await store.getState().mutateSpace({ type: 'restore', id: stableId });
  assert.equal(store.getState().spaces.find((s) => s.id === stableId)?.archived, false);
  store.getState().disposeStore();
});

test('RC2 project library grant isolation, verify stage transition, and revokeSource state cleanup', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host);

  await store.getState().openConversation({ kind: 'project', id: '多路调度' }, 'proj-conv-1');
  await store.getState().importLibrarySources('files', 'project');
  const docsInProj1 = store.getState().libraryDocs;
  const sharedDoc = docsInProj1.find((d) => d.resourceId === 'c');
  assert.equal(sharedDoc?.grant, 'project');

  // Verify second conversation in same project sees shared project doc
  await store.getState().openConversation({ kind: 'project', id: '多路调度' }, 'proj-conv-2');
  await store.getState().refreshLibrary();
  assert.ok(store.getState().libraryDocs.some((d) => d.resourceId === 'c' && d.grant === 'project'));

  // Different project must NOT see first project's doc
  await store.getState().openConversation({ kind: 'project', id: '其他项目' }, 'other-proj-1');
  await store.getState().refreshLibrary();
  assert.equal(store.getState().libraryDocs.some((d) => d.resourceId === 'c'), false);

  // Switch back to proj-conv-1, verify deep -> verified distinction, and revoke active doc
  await store.getState().openConversation({ kind: 'project', id: '多路调度' }, 'proj-conv-1');
  await store.getState().performPaperCardAction({ resourceId: 'b', revision: 'r1' }, 'deep');
  assert.equal(
    store.getState().libraryDocs.find((d) => d.resourceId === 'b')?.stage,
    'deep',
  );
  await store.getState().performPaperCardAction({ resourceId: 'b', revision: 'r1' }, 'verify');
  assert.equal(
    store.getState().libraryDocs.find((d) => d.resourceId === 'b')?.stage,
    'verified',
  );

  await store.getState().openKnownSource(
    { resourceId: 'demo-paper', revision: 'r1', title: '多路调度样例', pages: 5 },
    3,
  );
  store.getState().setSelectedAnchor({
    resourceId: 'demo-paper',
    revision: 'r1',
    page: 3,
    quote: '服务时间',
  });
  await store.getState().revokeLibrarySource('demo-paper');
  assert.equal(store.getState().libraryDocs.some((d) => d.resourceId === 'demo-paper'), false);
  assert.equal(store.getState().source, null);
  assert.equal(store.getState().selectedAnchor, null);
  store.getState().disposeStore();
});

test('RC2 findInSource, modelSettings key handling, Turn.sources omission/[], and episode/revisionReason', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const recordedTurns = [];
  const instrumentedHost = {
    ...host,
    async *run(turn) {
      recordedTurns.push(turn);
      yield* host.run(turn);
    },
  };

  // findInSource hits and unavailablePages
  const found = await host.findInSource(
    'demo-01',
    { resourceId: 'demo-paper', revision: 'r1' },
    '排队',
  );
  assert.ok(found.hits.some((h) => h.page === 3));
  assert.deepEqual(found.unavailablePages, []);

  const brokenFound = await host.findInSource(
    'demo-01',
    { resourceId: 'broken-paper', revision: 'r1' },
    '任何词',
  );
  assert.equal(brokenFound.hits.length, 0);
  assert.deepEqual(brokenFound.unavailablePages, [1, 2, 3]);

  // modelSettings key behavior: no plaintext key exposed, keep on same baseUrl, drop on changed baseUrl
  const initSettings = await host.getModelSettings();
  assert.equal(initSettings.hasKey, true);
  assert.equal('apiKey' in initSettings, false);

  const sameUrlSave = await host.saveModelSettings({
    api: 'openai-completions',
    baseUrl: initSettings.baseUrl,
    model: 'gpt-4o-mini',
  });
  assert.equal(sameUrlSave.hasKey, true);

  const changedUrlSave = await host.saveModelSettings({
    api: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-5',
  });
  assert.equal(changedUrlSave.hasKey, false);

  // Turn.sources omission vs explicit [] when disableAutoRetrieval=true
  const store = createWorkbenchStore(instrumentedHost);
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');
  await store.getState().submitTurn({ text: '默认问题应省略 sources 字段' });
  assert.equal('sources' in recordedTurns[0], false);

  store.getState().setDisableAutoRetrieval(true);
  await store.getState().submitTurn({ text: '明确关闭检索才传空数组' });
  assert.deepEqual(recordedTurns[1].sources, []);
  const source = { resourceId: 'demo-paper', revision: 'r1' };
  const selection = { ...source, page: 3, quote: '排队' };
  store.getState().toggleCompareSource(source);
  await store.getState().submitTurn({ text: '只读这几个字', selection });
  assert.deepEqual(recordedTurns[2].sources, []);
  assert.deepEqual(recordedTurns[2].selection, selection);
  await store.getState().openConversation({ kind: 'free' });
  assert.equal(store.getState().disableAutoRetrieval, false);
  assert.equal((await host.loadWorkspace('demo-01')).disableAutoRetrieval, true);
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');
  assert.equal(store.getState().disableAutoRetrieval, true);
  store.getState().setDisableAutoRetrieval(false);
  await store.getState().submitTurn({ text: '可以查选中的资料' });
  assert.deepEqual(recordedTurns[3].sources, [source]);

  // Memory kind='episode' without taskId + revisionReason on superseding save
  await store.getState().dispatchMemoryAction({
    type: 'save',
    item: { kind: 'episode', text: '第3页阅读后意识到吞吐与尾延迟边界不同' },
  });
  const savedEp = store.getState().memorySnapshot?.items.find((m) => m.kind === 'episode');
  assert.ok(savedEp);
  assert.equal(savedEp.taskId, undefined);

  await store.getState().dispatchMemoryAction({
    type: 'save',
    item: {
      kind: 'idea',
      text: '只在到达率稳定时成立',
      supersedes: 'mem-idea-2',
      revisionReason: '新增第 4 页边界反例',
    },
  });
  const revisedMem = store
    .getState()
    .memorySnapshot?.items.find((m) => m.revisionReason === '新增第 4 页边界反例');
  assert.ok(revisedMem);
  store.getState().disposeStore();
});
