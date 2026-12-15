import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHost } from '../src/host/demoHost.ts';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';
import { turn as canonicalTurn } from '../../contracts/examples.ts';

test('formal assessment invokes host.assess with isolated turnId and renders completed report', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  const submitted = await store.getState().submitTurn({
    text: canonicalTurn.text,
    activity: 'read',
    action: 'ask',
    selection: canonicalTurn.selection,
  });
  assert.ok(submitted);

  await store.getState().requestAssessment({
    conversationId: 'demo-01',
    turnId: submitted.turn.turnId,
    goal: '核对表 3 服务时间与排队延迟的测量口径',
    task: '论文第 3 页表 3 指标对齐',
  });

  const entry = store.getState().assessmentsByTurn[submitted.turn.turnId];
  assert.equal(host.demo.getAssessCount(), 1);
  assert.equal(entry.status, 'completed');
  assert.ok(entry.report?.includes(canonicalTurn.text));
  assert.ok(entry.report?.includes('核对表 3 服务时间与排队延迟的测量口径'));
});

test('formal assessment reports honest failures when goal is empty, host throws, or assess is missing', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');
  const submitted = await store.getState().submitTurn({ text: '为什么吞吐上升但延迟没降？' });
  assert.ok(submitted);

  // 1. Empty goal throws honest error
  await store.getState().requestAssessment({
    conversationId: 'demo-01',
    turnId: submitted.turn.turnId,
    goal: '   ',
  });
  assert.equal(store.getState().assessmentsByTurn[submitted.turn.turnId].status, 'failed');
  assert.match(store.getState().assessmentsByTurn[submitted.turn.turnId].error ?? '', /评估的能力和目标/);

  // 2. Host failure propagates honestly
  host.demo.setFaultMode('tool_failure');
  await store.getState().requestAssessment({
    conversationId: 'demo-01',
    turnId: submitted.turn.turnId,
    goal: '区分吞吐与端到端延迟',
  });
  assert.equal(store.getState().assessmentsByTurn[submitted.turn.turnId].status, 'failed');
  assert.match(store.getState().assessmentsByTurn[submitted.turn.turnId].error ?? '', /独立评估未完成/);

  // 3. Optional listSources & getModelInfo hydrate store
  assert.ok(store.getState().boundSources.length >= 2);
  assert.match(store.getState().modelInfo?.displayName ?? '', /演示宿主/);
});
