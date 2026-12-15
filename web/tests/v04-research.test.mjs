import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHost } from '../src/host/demoHost.ts';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';
import { decline, rank } from '../../contracts/v04.examples.ts';

test('v0.4 saveQuestion links across conversations, startResearch enters waiting, narrow & deny preserve evidence', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  // Start rank-always research -> enters waiting approval without faking observation
  await store.getState().startResearchTask(rank);
  const created = store.getState().researchSnapshot?.tasks[0];
  assert.ok(created);
  assert.equal(created.status, 'waiting');
  assert.equal(created.observation, undefined);

  // Narrow scope mid-flight
  await store.getState().controlResearchTask(created.id, {
    type: 'narrow',
    scope: '仅比较排序，排除端侧场景',
    sources: [{ resourceId: 'a', revision: 'r1' }],
  });
  const narrowed = store.getState().researchSnapshot?.tasks.find((t) => t.id === created.id);
  assert.equal(narrowed?.scope, '仅比较排序，排除端侧场景');

  // Deny experiment -> preserves completed evidence without faking observation
  await store.getState().controlResearchTask(created.id, decline);
  const denied = store.getState().researchSnapshot?.tasks.find((t) => t.id === created.id);
  assert.equal(denied?.status, 'completed');
  assert.equal(denied?.observation, undefined);
  assert.ok(denied?.evidence?.evidence.length);
  assert.match(denied?.error ?? '', /拒绝/);

  // Approve another task -> produces real synthetic observation + artifact
  await store.getState().startResearchTask(rank);
  const second = store.getState().researchSnapshot?.tasks[0];
  assert.ok(second);
  await store.getState().controlResearchTask(second.id, { type: 'approve' });
  const approved = store.getState().researchSnapshot?.tasks.find((t) => t.id === second.id);
  assert.equal(approved?.status, 'completed');
  assert.ok(approved?.artifact);
  assert.ok(approved?.observation?.includes('1→1'));

  // Link question across conversations
  await store.getState().openConversation({ kind: 'domain', id: '流式推理' }, 'dom-vlm-01');
  const linked = await store.getState().saveResearchQuestion('', 'q-1');
  assert.ok(linked?.conversationIds.includes('dom-vlm-01'));

  // Host exit policy & Turn.recall propagation
  const exitPolicies = [];
  const seenTurns = [];
  const spyHost = {
    ...host,
    async setExitPolicy(policy) {
      exitPolicies.push(policy);
    },
    async *run(turn) {
      seenTurns.push(turn);
      yield* host.run(turn);
    },
  };
  const spyStore = createWorkbenchStore(spyHost, { isDemoMode: true, initialConversationId: 'demo-01' });
  await spyStore.getState().openConversation({ kind: 'free' }, 'demo-01');
  assert.equal(spyStore.getState().backgroundExitPolicy, 'ask');
  assert.deepEqual(exitPolicies, []);
  for (const policy of ['continue', 'pause_on_exit', 'ask']) {
    await spyStore.getState().setBackgroundExitPolicy(policy);
    assert.equal(spyStore.getState().backgroundExitPolicy, policy);
  }
  assert.deepEqual(exitPolicies, ['continue', 'pause_on_exit', 'ask']);

  await spyStore.getState().submitTurn({
    text: '/回顾 为什么之前改判了？',
    recall: { questionId: 'q-1', history: true },
  });
  assert.deepEqual(seenTurns[0]?.recall, { questionId: 'q-1', history: true });
});

test('a rejected exit policy does not replace the last confirmed choice', async () => {
  const host = {
    ...createDemoHost(),
    async setExitPolicy(policy) {
      if (policy === 'continue') throw new Error('后台运行设置失败');
    },
  };
  const store = createWorkbenchStore(host);
  await store.getState().setBackgroundExitPolicy('pause_on_exit');
  await store.getState().setBackgroundExitPolicy('continue');
  assert.equal(store.getState().backgroundExitPolicy, 'pause_on_exit');
  assert.equal(store.getState().researchError, '后台运行设置失败');
});
