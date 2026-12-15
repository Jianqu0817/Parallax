import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHost } from '../src/host/demoHost.ts';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';
import { decline } from '../../contracts/v03.examples.ts';

test('v0.3 branching short lesson preserves page, selection, draft, and helpCeiling and restores cleanly on return', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  const alpha = store.getState().libraryDocs.find((d) => d.resourceId === 'a' && d.revision === 'r1');
  assert.ok(alpha);
  await store.getState().openKnownSource(alpha, 3, 'primary');
  store.getState().setSelectedAnchor({
    resourceId: 'a',
    revision: 'r1',
    page: 3,
    quote: 'On GPU A, service time excludes queueing.',
  });
  store.getState().setDraftText('我的判断');
  store.getState().setActivity('research');
  store.getState().setHelpCeiling(2);
  store.getState().savePageScroll(3, 80);

  // Branch to short lesson
  await store.getState().branchToShortLesson('补排队论');
  assert.ok(store.getState().routeSnapshot?.returnPoint);
  assert.equal(store.getState().routeSnapshot?.returnPoint?.page?.page, 3);

  // Modify draft/page during short lesson
  store.getState().setDraftText('补课中的草稿');
  store.getState().setHelpCeiling(4);

  // Return to main line -> restores exact ReturnPoint!
  await store.getState().dispatchRouteAction({ type: 'return' });
  assert.equal(store.getState().currentPage, 3);
  assert.equal(store.getState().draftText, '我的判断');
  assert.equal(store.getState().activity, 'research');
  assert.equal(store.getState().helpCeiling, 2);
  assert.equal(store.getState().scrollByPage[3], 80);
  assert.equal(store.getState().selectedAnchor?.quote, 'On GPU A, service time excludes queueing.');
});

test('v0.3 skip does not mark mastery, reject preserves main route, and correct withdraws cognitive evidence', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  const initialNodes = store.getState().routeSnapshot?.nodes ?? [];
  const beforeCount = initialNodes.length;
  const beforeEvidenceCount = store.getState().routeSnapshot?.evidence.length ?? 0;

  // Reject proposal -> main nodes remain unchanged
  await store.getState().dispatchRouteAction(decline);
  assert.equal(store.getState().routeSnapshot?.proposal, undefined);
  assert.equal(store.getState().routeSnapshot?.nodes.length, beforeCount);

  // Skip node -> status becomes skipped, no mastery evidence added
  await store.getState().dispatchRouteAction({ type: 'skip', nodeId: 'n-queue' });
  const skippedNode = store.getState().routeSnapshot?.nodes.find((n) => n.id === 'n-queue');
  assert.equal(skippedNode?.status, 'skipped');
  assert.equal(store.getState().routeSnapshot?.evidence.length, beforeEvidenceCount);

  // Correct cognitive evidence
  const evId = store.getState().routeSnapshot?.evidence[0]?.id;
  assert.ok(evId);
  await store.getState().dispatchRouteAction({ type: 'correct', evidenceId: evId, reason: '需要再复算验证' });
  const corrected = store.getState().routeSnapshot?.evidence.find((e) => e.id === evId);
  assert.equal(corrected?.status, 'withdrawn');

  // Quiet operations trigger 0 model runs
  assert.equal(host.demo.getRunCount(), 0);
});
