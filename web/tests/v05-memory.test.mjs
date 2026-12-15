import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHost } from '../src/host/demoHost.ts';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';
import { idea, isolate } from '../../contracts/v05.examples.ts';

test('v0.5 MemoryHost & Aufheben lifecycle: supersedes, withdraw + rebuild, isolated range, diffs, and revokeSource', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');
  await store.getState().refreshMemory();

  // Default current range includes demo-01 seeded items and external file diff, excluding proj-sched-01
  let snap = store.getState().memorySnapshot;
  assert.ok(snap);
  assert.equal(snap.range.mode, 'current');
  assert.ok(snap.items.some((i) => i.id === 'mem-idea-1' && i.status === 'superseded'));
  assert.ok(snap.items.some((i) => i.id === 'mem-idea-2' && i.status === 'current'));
  assert.ok(!snap.items.some((i) => i.id === 'mem-proj-other'));
  assert.equal(snap.changes?.length, 1);

  // Global range reveals cross-conversation memory item
  await store.getState().dispatchMemoryAction({ type: 'setRange', range: { mode: 'global' } });
  snap = store.getState().memorySnapshot;
  assert.equal(snap?.range.mode, 'global');
  assert.ok(snap?.items.some((i) => i.id === 'mem-proj-other'));

  // Isolated mode (using contracts/v05.examples.ts) hides cross-conversation items AND external diffs
  await store.getState().dispatchMemoryAction(isolate);
  snap = store.getState().memorySnapshot;
  assert.equal(snap?.range.mode, 'isolated');
  assert.ok(!snap?.items.some((i) => i.id === 'mem-proj-other'));
  assert.equal(snap?.changes?.length ?? 0, 0);

  // Switch back to current and accept external edit diff
  await store.getState().dispatchMemoryAction({ type: 'setRange', range: { mode: 'current' } });
  await store.getState().dispatchMemoryAction({ type: 'acceptEdit', id: 'mem-idea-2' });
  snap = store.getState().memorySnapshot;
  const accepted = snap?.items.find((i) => i.id === 'mem-idea-2');
  assert.ok(accepted?.text.includes('调度排序、准入或抢占决策'));
  assert.equal(snap?.changes?.length ?? 0, 0);

  // Save contracts example + Aufheben revision superseding mem-idea-2
  await store.getState().dispatchMemoryAction(idea);
  await store.getState().dispatchMemoryAction({
    type: 'save',
    item: {
      kind: 'idea',
      text: '只有在影响调度排序或抢占决策时，长度预测误差缩小才改善交付率。',
      conditions: '多批次并发与启发式抢占窗口下有效',
      supersedes: 'mem-idea-2',
    },
  });
  snap = store.getState().memorySnapshot;
  assert.equal(snap?.items.find((i) => i.id === 'mem-idea-2')?.status, 'superseded');
  assert.ok(
    snap?.items.some(
      (i) =>
        i.status === 'current' &&
        i.supersedes === 'mem-idea-2' &&
        i.conditions?.includes('多批次并发'),
    ),
  );
  assert.ok(snap?.items.some((i) => i.text === idea.item.text));

  // Withdraw an item -> stays hidden even after rebuild
  await store.getState().dispatchMemoryAction({ type: 'withdraw', id: 'mem-op-1' });
  assert.ok(!store.getState().memorySnapshot?.items.some((i) => i.id === 'mem-op-1'));
  await store.getState().dispatchMemoryAction({ type: 'rebuild' });
  assert.ok(!store.getState().memorySnapshot?.items.some((i) => i.id === 'mem-op-1'));

  // Revoke source -> marks anchored literature claims unsupported
  await store.getState().dispatchMemoryAction({ type: 'revokeSource', sourceId: 'a' });
  const claim = store.getState().memorySnapshot?.items.find((i) => i.id === 'mem-claim-1');
  assert.equal(claim?.status, 'unsupported');

  // Query filtering in host.memory
  const filtered = await host.memory?.('demo-01', 'GPU A');
  assert.ok(filtered);
  assert.equal(filtered.items.length, 1);
  assert.equal(filtered.items[0].id, 'mem-claim-1');

  // Explicit save of completed research observation (taskId + questionId) & optional questionId on manual idea
  await store.getState().dispatchMemoryAction({
    type: 'save',
    item: {
      kind: 'observation',
      text: '排序完全相同的两个预测器在相同到达序列下按时交付数不变。',
      taskId: 'task-seed-1',
      questionId: 'q-1',
    },
  });
  await store.getState().dispatchMemoryAction({
    type: 'save',
    item: {
      kind: 'idea',
      text: '未绑定问题的个人灵光一现记录',
    },
  });
  const afterSaves = store.getState().memorySnapshot?.items ?? [];
  const savedObs = afterSaves.find((i) => i.kind === 'observation' && i.taskId === 'task-seed-1');
  assert.equal(savedObs?.author, '实验');
  assert.equal(savedObs?.questionId, 'q-1');
  const unlinkedIdea = afterSaves.find((i) => i.text === '未绑定问题的个人灵光一现记录');
  assert.equal(unlinkedIdea?.questionId, undefined);

  // Stripped v0.2 host compatibility + unbiased recall (history-only without auto-selecting questions[0])
  const recordedTurns = [];
  const v02Host = {
    open: host.open.bind(host),
    setAccess: host.setAccess.bind(host),
    cancel: host.cancel.bind(host),
    decide: host.decide.bind(host),
    pickSource: host.pickSource.bind(host),
    readPage: host.readPage.bind(host),
    library: host.library?.bind(host),
    async *run(turn) {
      recordedTurns.push(turn);
      yield* host.run(turn);
    },
  };
  const v02Store = createWorkbenchStore(v02Host, { isDemoMode: false, initialConversationId: 'demo-01' });
  await v02Store.getState().openConversation({ kind: 'free' }, 'demo-01');
  assert.equal(v02Store.getState().routeSnapshot, null);
  assert.equal(v02Store.getState().researchSnapshot, null);
  assert.equal(v02Store.getState().memorySnapshot, null);

  await v02Store.getState().submitTurn({ text: '/回顾 之前结论为什么被修改了？', recall: { history: true } });
  assert.deepEqual(recordedTurns[0]?.recall, { history: true });
  assert.equal(recordedTurns[0]?.recall?.questionId, undefined);
});
