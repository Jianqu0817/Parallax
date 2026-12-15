import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHost } from '../src/host/demoHost.ts';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';

test('v0.2 library search returns bilingual direct evidence in any order and exposes incomparability + gaps', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  assert.ok(store.getState().libraryDocs.some((d) => d.resourceId === 'a' && d.revision === 'r1'));
  assert.ok(store.getState().libraryDocs.some((d) => d.resourceId === 'b' && d.revision === 'r1'));

  // Reversed order [b, a] must still hit both pages without falling back to first doc
  await store.getState().runLibrarySearch('哪些方法真正降低了端到端延迟？', [
    { resourceId: 'b', revision: 'r1' },
    { resourceId: 'a', revision: 'r1' },
  ]);
  const res = store.getState().searchResult;
  assert.ok(res);
  assert.equal(res.evidence.length, 2);
  assert.ok(res.limitations.some((l) => l.includes('不可直接')));

  // Restricted source triggers honest gaps instead of fake success
  host.demo.setFaultMode('source_unavailable');
  await store.getState().runLibrarySearch('哪些方法真正降低了端到端延迟？', [
    { resourceId: 'a', revision: 'r1' },
    { resourceId: 'b', revision: 'r1' },
  ]);
  const restricted = store.getState().searchResult;
  assert.ok(restricted);
  assert.equal(restricted.gaps.length, 1);
  assert.equal(restricted.gaps[0].resourceId, 'b');
  host.demo.setFaultMode('none');
});

test('v0.2 dual read, image_only region selection, paperCard correction, and per-conversation isolation work with 0 quiet runs', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const store = createWorkbenchStore(host, { isDemoMode: true, initialConversationId: 'demo-01' });
  await store.getState().openConversation({ kind: 'free' }, 'demo-01');

  const alpha = store.getState().libraryDocs.find((d) => d.resourceId === 'a' && d.revision === 'r1');
  const beta = store.getState().libraryDocs.find((d) => d.resourceId === 'b' && d.revision === 'r1');
  const scan = store.getState().libraryDocs.find((d) => d.resourceId === 'scan-err');
  assert.ok(alpha && beta && scan);

  await store.getState().openKnownSource(alpha, 3, 'primary');
  await store.getState().openKnownSource(beta, 5, 'secondary');
  assert.equal(store.getState().dualReadEnabled, true);
  assert.ok(store.getState().pageText.includes('excludes queueing'));
  assert.ok(store.getState().secondaryPageView?.text.includes('includes queueing'));

  // Select region on Alpha p.3 -> returns text quote + region
  const anchorText = await store.getState().selectRegionOnPage(
    { resourceId: 'a', revision: 'r1', page: 3 },
    { x: 0.4, y: 0.2, width: 0.4, height: 0.2 },
  );
  assert.ok(anchorText?.quote.includes('excludes queueing'));

  // Image-only scanned PDF returns empty quote with region
  await store.getState().openKnownSource(scan, 1, 'primary');
  const anchorImg = await store.getState().selectRegionOnPage(
    { resourceId: 'scan-err', revision: 'r1', page: 1 },
    { x: 0.1, y: 0.2, width: 0.5, height: 0.4 },
  );
  assert.equal(anchorImg?.quote, '');
  assert.ok(anchorImg?.region);

  // Paper card correction
  await store.getState().performPaperCardAction({ resourceId: 'a', revision: 'r1' }, 'correct', '仅测 GPU A 内核服务时间');
  assert.equal(store.getState().activePaperCard?.correction, '仅测 GPU A 内核服务时间');

  // Quiet reading & library actions must trigger 0 host.run calls
  assert.equal(host.demo.getRunCount(), 0);

  // Per-conversation state isolation
  store.getState().setDraftText('草稿仅属于 demo-01');
  await store.getState().openConversation({ kind: 'project', id: '多路调度' }, 'proj-sched-01');
  assert.equal(store.getState().draftText, '');
  assert.equal(store.getState().selectedAnchor, null);

  await store.getState().openConversation({ kind: 'free' }, 'demo-01');
  assert.equal(store.getState().draftText, '草稿仅属于 demo-01');
});

test('v0.2 empty library completes loading cleanly without looping and keeps import enabled', async () => {
  const baseHost = createDemoHost({ chunkDelayMs: 0 });
  let libraryCalls = 0;
  let imported = false;
  const emptyHost = {
    ...baseHost,
    async library() {
      libraryCalls += 1;
      return imported
        ? [
            {
              resourceId: '550e8400-e29b-41d4-a716-446655440000',
              revision: 'rev123456789',
              title: 'NewPaper.pdf',
              pages: 6,
              indexedPages: 6,
              format: 'pdf',
              stage: 'indexed',
              current: true,
            },
          ]
        : [];
    },
    async importSources() {
      imported = true;
      return emptyHost.library('empty-01');
    },
  };
  const store = createWorkbenchStore(emptyHost, { isDemoMode: false, initialConversationId: 'empty-01' });
  await store.getState().openConversation({ kind: 'free' }, 'empty-01');

  assert.equal(libraryCalls, 1);
  assert.equal(store.getState().libraryLoaded, true);
  assert.equal(store.getState().libraryLoading, false);
  assert.equal(store.getState().libraryDocs.length, 0);

  await store.getState().importLibrarySources('files');
  assert.equal(store.getState().libraryDocs.length, 1);
  assert.equal(store.getState().libraryLoading, false);
});
