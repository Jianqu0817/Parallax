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

test('RC2 reverify (1a): project-scoped startNewConversation inherits renamed Scope, isolates drafts/notes/private sources, shares project docs, and revoke hides immediately', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host);

  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  // Create and rename a project space
  const created = await store.getState().mutateSpace({
    type: 'create',
    kind: 'project',
    name: '项目空间初名',
  });
  assert.ok(created?.id, 'expected created project space id');
  const projectId = created.id;

  const renamed = await store.getState().mutateSpace({
    type: 'rename',
    id: projectId,
    name: '多路调度复验项目',
  });
  assert.equal(renamed?.id, projectId);
  assert.equal(renamed?.name, '多路调度复验项目');

  // Enter the renamed project conversation and populate private + project-shared state
  await store.getState().openConversation({ kind: 'project', id: projectId });
  const conv1 = store.getState().conversationId;
  assert.deepEqual(store.getState().scope, { kind: 'project', id: projectId });

  store.getState().setDraftText('项目会话一的未发送草稿');
  store.getState().addLocalNote('项目会话一的私有笔记');
  await store.getState().pickAndOpenSource(1);
  assert.equal(store.getState().source?.resourceId, 'demo-paper');
  assert.equal(store.getState().openTabs.length, 1);

  await store.getState().importLibrarySources('files', 'project');
  assert.ok(
    store.getState().libraryDocs.some((d) => d.resourceId === 'c' && d.grant === 'project'),
    'expected project-shared doc c in conv1',
  );

  // Call startNewConversation() without args -> inherits renamed project's stable Scope
  await store.getState().startNewConversation();
  const sAfterNew = store.getState();
  const conv2 = sAfterNew.conversationId;

  assert.deepEqual(sAfterNew.scope, { kind: 'project', id: projectId });
  assert.notEqual(conv2, conv1, 'expected distinct conversationId for new project conversation');
  assert.equal(sAfterNew.draftText, '', 'new project conversation must start with empty draft');
  assert.equal(sAfterNew.localNotes.length, 0, 'new project conversation must start with empty notes');
  assert.equal(sAfterNew.source, null, 'new project conversation must start with no active private source');
  assert.equal(sAfterNew.openTabs.length, 0, 'new project conversation must start with empty openTabs');
  assert.ok(
    sAfterNew.libraryDocs.some((d) => d.resourceId === 'c' && d.grant === 'project'),
    'new project conversation must automatically see host project-shared doc',
  );
  const conv2Meta = sAfterNew.conversations.find((c) => c.conversationId === conv2);
  assert.ok(
    conv2Meta?.title.includes('多路调度复验项目'),
    `expected conversation title to reflect renamed project, got: ${conv2Meta?.title}`,
  );

  // Call startNewConversation({ kind: 'free' }) -> isolated from project-shared docs
  await store.getState().startNewConversation({ kind: 'free' });
  assert.deepEqual(store.getState().scope, { kind: 'free' });
  assert.notEqual(store.getState().conversationId, conv2);
  assert.equal(
    store.getState().libraryDocs.some((d) => d.resourceId === 'c'),
    false,
    'free conversation must not see project-shared doc',
  );

  // Switch to another isolated project -> must not see first project's shared docs
  const otherProj = await store.getState().mutateSpace({
    type: 'create',
    kind: 'project',
    name: '隔离对照组项目',
  });
  assert.ok(otherProj?.id);
  await store.getState().openConversation({ kind: 'project', id: otherProj.id });
  assert.deepEqual(store.getState().scope, { kind: 'project', id: otherProj.id });
  assert.equal(
    store.getState().libraryDocs.some((d) => d.resourceId === 'c'),
    false,
    'other isolated project must not see first project shared doc',
  );

  // Switch back to conv1 and verify its state is restored
  await store.getState().openConversation({ kind: 'project', id: projectId }, conv1);
  const restored = store.getState();
  assert.equal(restored.conversationId, conv1);
  assert.equal(restored.draftText, '项目会话一的未发送草稿');
  assert.equal(restored.localNotes.length, 1);
  assert.equal(restored.localNotes[0].text, '项目会话一的私有笔记');
  assert.equal(restored.source?.resourceId, 'demo-paper');
  assert.equal(restored.openTabs.length, 1);
  assert.ok(restored.libraryDocs.some((d) => d.resourceId === 'c' && d.grant === 'project'));

  // Revoke shared doc -> hides immediately in project conversations
  await store.getState().revokeLibrarySource('c');
  assert.equal(
    store.getState().libraryDocs.some((d) => d.resourceId === 'c'),
    false,
    'revoked shared doc must hide immediately in conv1',
  );

  await store.getState().openConversation({ kind: 'project', id: projectId }, conv2);
  assert.equal(
    store.getState().libraryDocs.some((d) => d.resourceId === 'c'),
    false,
    'revoked shared doc must also be hidden in conv2',
  );

  store.getState().disposeStore();
});

test('RC2 reverify (1b): student agency applyQuickStance and submitTurn intent/ownReasoning propagation', async () => {
  setupMockStorage();
  const baseHost = createDemoHost({ chunkDelayMs: 0 });
  const recordedTurns = [];
  const instrumentedHost = {
    ...baseHost,
    async *run(turn) {
      recordedTurns.push(turn);
      yield* baseHost.run(turn);
    },
  };

  const store = createWorkbenchStore(instrumentedHost);
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  // 1. applyQuickStance('hints_only')
  store.getState().applyQuickStance('hints_only');
  assert.equal(store.getState().helpCeiling, 3);
  assert.equal(store.getState().activity, 'socratic');
  assert.equal(store.getState().composerAction, 'ask');

  await store.getState().submitTurn({ text: '请只给线索让我自己推导' });
  assert.equal(recordedTurns[0].intent, 'direct');
  assert.equal(recordedTurns[0].ownReasoning, undefined);
  assert.equal(recordedTurns[0].helpCeiling, 3);

  await store.getState().flushWorkspaceSave();
  const reopened = createWorkbenchStore(instrumentedHost);
  await reopened.getState().openConversation({kind:'free'}, 'demo-01');
  assert.equal(reopened.getState().helpCeiling, 3);
  await reopened.getState().submitTurn({ text:'怎么继续？' });
  assert.equal(recordedTurns.pop().intent, 'direct');
  reopened.getState().setHelpCeiling(undefined);
  await reopened.getState().submitTurn({ text:'换回追问' });
  assert.equal(recordedTurns.pop().intent, undefined);
  reopened.getState().disposeStore();

  // 2. applyQuickStance('direct')
  store.getState().applyQuickStance('direct');
  assert.equal(store.getState().helpCeiling, 4);
  assert.equal(store.getState().activity, 'lesson');
  assert.equal(store.getState().composerAction, 'ask');

  await store.getState().submitTurn({ text: '直接讲一下排队延迟公式' });
  assert.equal(recordedTurns[1].intent, 'direct');
  assert.equal(recordedTurns[1].helpCeiling, 4);

  // 3. applyQuickStance('listen_first')
  store.getState().applyQuickStance('listen_first');
  assert.equal(store.getState().helpCeiling, 1);
  assert.equal(store.getState().activity, 'diagnose');

  await store.getState().submitTurn({ text: '先听我把思路说完' });
  assert.equal(recordedTurns[2].intent, 'explore');
  assert.equal(recordedTurns[2].ownReasoning, undefined);
  assert.equal(recordedTurns[2].helpCeiling, 1);

  // 4. applyQuickStance('review_my_view')
  store.getState().applyQuickStance('review_my_view');
  assert.equal(store.getState().helpCeiling, undefined);
  assert.equal(store.getState().activity, 'debate');
  assert.equal(store.getState().composerAction, 'compare');

  // 5. applyQuickStance('auto') resets all agency overrides
  store.getState().applyQuickStance('auto');
  assert.equal(store.getState().helpCeiling, undefined);
  assert.equal(store.getState().activity, 'auto');
  assert.equal(store.getState().composerAction, 'ask');

  // 6. ask mode with dual selected docs -> defaults intent: 'direct'
  store.getState().toggleCompareSource({ resourceId: 'a', revision: 'r1' });
  store.getState().toggleCompareSource({ resourceId: 'b', revision: 'r1' });
  await store.getState().submitTurn({ text: '对比 Alpha 与 Beta 的计时口径' });
  const dualAskTurn = recordedTurns[3];
  assert.equal(dualAskTurn.action, 'ask');
  assert.equal(dualAskTurn.sources?.length, 2);
  assert.equal(dualAskTurn.intent, 'direct');

  // 7. Let the host distinguish document comparison from reviewing a claim.
  store.getState().setComposerAction('compare');
  await store.getState().submitTurn({ text: '我认为服务时间不含排队等待' });
  const compareTurn = recordedTurns[4];
  assert.equal(compareTurn.action, 'compare');
  assert.equal(compareTurn.intent, undefined);
  assert.equal(compareTurn.ownReasoning, undefined);

  // 8. runDialecticaCompare -> intent: 'review', ownReasoning: 'shared'
  store.getState().applyQuickStance('auto');
  const diaId = store.getState().createDialectica('只要预测更准，按时交付率就一定上升');
  await store.getState().runDialecticaCompare(diaId);
  const diaTurn = recordedTurns[5];
  assert.equal(diaTurn.action, 'compare');
  assert.equal(diaTurn.intent, 'review');
  assert.equal(diaTurn.ownReasoning, 'shared');

  store.getState().addDialecticaRevision(diaId, '排序改变时才可能有收益', '首个反例');
  store.getState().addDialecticaRevision(diaId, '仅按排序调度时，改进预测不保证按时交付率上升', '前后顺序完全相同');
  await store.getState().runDialecticaCompare(diaId);
  const revised = recordedTurns.at(-1);
  assert.equal(revised.text, '仅按排序调度时，改进预测不保证按时交付率上升\n\n改判依据：前后顺序完全相同');
  assert.equal(revised.ownReasoning, 'shared');
  assert.equal(revised.materialPrompt, undefined);
  assert.equal(store.getState().dialecticaItems[0].originalClaim, diaTurn.text);
  assert.equal(store.getState().dialecticaItems[0].revisions.length, 2);

  store.getState().disposeStore();
});

test('辨析摘录与个人判断分开，原答和逐条来源不由前端分类或配对', async () => {
  setupMockStorage();
  const quote = { resourceId: 'a', revision: 'r1', page: 3, quote: '计时从开始计算起算。' };
  const other = { resourceId: 'b', revision: 'r2', page: 9, quote: '总时间含等待。' };
  const answer = '### 证据\n- 不支持。\n- 未发现反例，也不说明两篇可比。';
  const host = {
    ...createDemoHost({ chunkDelayMs: 0 }),
    async *run({ turnId }) {
      yield { turnId, seq: 1, type: 'delta', text: answer };
      yield { turnId, seq: 2, type: 'source', anchor: other };
      yield { turnId, seq: 3, type: 'source', anchor: quote };
      yield { turnId, seq: 4, type: 'end', status: 'completed' };
    },
  };
  const store = createWorkbenchStore(host);
  await store.getState().openConversation({ kind: 'free' }, 'dialectica-excerpt');
  const id = store.getState().createDialectica(quote.quote, quote, 'excerpt');
  await store.getState().runDialecticaCompare(id);
  const entry = store.getState().dialecticaItems[0];
  const record = store.getState().turns.find(item => item.turn.turnId === entry.aiTurnId);
  assert.equal(record.turn.ownReasoning, 'not_shared');
  assert.equal(record.turn.materialPrompt, true);
  assert.match(record.turn.text, /待核原文/);
  assert.ok(!record.turn.text.includes(quote.quote));
  assert.deepEqual(record.turn.selection, quote);
  assert.equal(entry.aiJudgment, answer);
  assert.deepEqual(entry.supportingEvidence, []);
  assert.deepEqual(entry.opposingEvidence, []);
  assert.deepEqual(record.sources, [other, quote]);
  store.getState().createDialectica(record.turn.text, record.turn.selection);
  assert.equal(store.getState().dialecticaItems[0].origin, 'excerpt');
  assert.equal(store.getState().dialecticaItems[0].originalClaim, quote.quote);

  // 无来源字段的旧版摘录仍按资料处理，重跑不得覆盖既有分栏和自己的修订。
  const legacy = { ...entry, origin: undefined, disputedPremises: ['旧记录'] };
  store.setState({ dialecticaItems: [legacy] });
  await store.getState().runDialecticaCompare(id);
  assert.equal(store.getState().turns.at(-1).turn.ownReasoning, 'not_shared');
  store.getState().addDialecticaRevision(id, '我认为不能直接比较。', '两者计时范围不同');
  await store.getState().runDialecticaCompare(id);
  const updated = store.getState().turns.at(-1).turn;
  assert.equal(updated.ownReasoning, 'shared');
  assert.equal(updated.materialPrompt, true);
  assert.equal(updated.text, '我认为不能直接比较。\n\n判断依据：两者计时范围不同');
  assert.deepEqual(store.getState().dialecticaItems[0].disputedPremises, ['旧记录']);
  const own = store.getState().createDialectica(quote.quote, quote, 'student');
  await store.getState().runDialecticaCompare(own);
  assert.equal(store.getState().turns.at(-1).turn.ownReasoning, 'shared');
  store.getState().disposeStore();
});

test('RC2 reverify (1c): verification=failed records pending without quote while keeping prior supported evidence intact', async () => {
  setupMockStorage();
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host);

  await store.getState().openConversation({ kind: 'free' }, 'demo-01');
  const priorSupported = store
    .getState()
    .routeSnapshot?.evidence.find((ev) => ev.id === 'ev-init-1');
  assert.equal(priorSupported?.status, 'supported');
  assert.equal(priorSupported?.quote, '表 3 的服务时间不含排队等待。');

  const turnRec = await store.getState().submitTurn({
    text: '我认为服务时间只算进入计算批次后的耗时，不包含等待。',
  });
  assert.ok(turnRec?.turn.turnId);

  await store.getState().requestAssessment({
    conversationId: 'demo-01',
    turnId: turnRec.turn.turnId,
    goal: '核对表 3 服务时间口径 [核对失败]',
    ability: 'explain',
  });

  const snap = store.getState().routeSnapshot;
  assert.ok(snap);
  const failedEv = snap.evidence.find((ev) => ev.turnId === turnRec.turn.turnId);
  assert.ok(failedEv, 'expected AbilityRecord for the assessed turn');
  assert.equal(failedEv.verification, 'failed');
  assert.equal(failedEv.quote, '');
  assert.equal(failedEv.status, 'pending');

  // Prior supported evidence must remain completely intact
  const keptSupported = snap.evidence.find((ev) => ev.id === 'ev-init-1');
  assert.equal(keptSupported?.status, 'supported');
  assert.equal(keptSupported?.quote, '表 3 的服务时间不含排队等待。');
  assert.equal(keptSupported?.verification, undefined);

  // filteredAbilities also reflects both records
  const inFiltered = store
    .getState()
    .filteredAbilities.find((ev) => ev.id === failedEv.id);
  assert.equal(inFiltered?.verification, 'failed');

  store.getState().disposeStore();
});
