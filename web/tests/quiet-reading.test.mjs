import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoHost } from '../src/host/demoHost.ts';
import { pageText as expectedPage3Fragment, turn as canonicalTurn } from '../../contracts/examples.ts';

test('quiet reading triggers zero model runs and explicit ask yields canonical events', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  const opened = await host.open({ kind: 'free' }, 'demo-01');
  assert.equal(opened.conversationId, 'demo-01');

  const source = await host.pickSource(opened.conversationId);
  assert.ok(source);
  assert.equal(source.resourceId, 'demo-paper');

  for (let p = 1; p <= source.pages; p++) {
    const content = await host.readPage(source.resourceId, source.revision, p);
    assert.ok(content.length > 0);
    if (p === 3) {
      assert.ok(content.includes(expectedPage3Fragment));
    }
  }

  // Quiet reading must NOT invoke host.run
  assert.equal(host.demo.getRunCount(), 0);

  // Explicit user question triggers run
  const collected = [];
  for await (const ev of host.run(canonicalTurn)) {
    collected.push(ev);
  }
  assert.equal(host.demo.getRunCount(), 1);
  assert.equal(collected.at(-1)?.type, 'end');
  assert.equal(collected.at(-1)?.status, 'completed');
  assert.ok(collected.some((e) => e.type === 'source' && e.anchor.page === 3));
  assert.ok(collected.some((e) => e.type === 'board' && e.blockId === 'latency'));
});

test('host denies elevation cleanly when simulateDenyElevation is active and handles unavailable source', async () => {
  const host = createDemoHost({ chunkDelayMs: 0 });
  host.demo.setFaultMode('deny_elevation');
  const actual = await host.setAccess('demo-01', 'full');
  assert.equal(actual, 'autonomous');

  host.demo.setFaultMode('source_unavailable');
  await assert.rejects(() => host.readPage('demo-paper', 'r1', 3), /资料不可用/);
});
