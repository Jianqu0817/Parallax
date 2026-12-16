import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTurnEvent,
  createTurnRecord,
  failTurnRecord,
  markApprovalDecision,
} from '../src/host/eventReducer.ts';

const baseTurn = {
  turnId: 't-100',
  conversationId: 'demo-01',
  scope: { kind: 'free' },
  text: '表 3 包含排队吗？',
  activity: 'read',
  action: 'ask',
};

test('同页原图与不同局部各保留一次，重复放大同一框不增加引用', () => {
  const page = { resourceId: 'a', revision: 'v1', page: 2, quote: '' };
  const left = { ...page, region: { x: 0, y: 0, width: .5, height: .5 } };
  const right = { ...left, region: { ...left.region, x: .5 } };
  let record = createTurnRecord(baseTurn);
  for (const anchor of [page, left, right, structuredClone(left), page]) {
    record = applyTurnEvent(record, {
      turnId: baseTurn.turnId, seq: record.lastSeq + 1, type: 'source', anchor,
    }).record;
  }
  assert.deepEqual(record.sources, [page, left, right]);
});

test('applies monotonic seq events and ignores duplicates / out-of-order seq', () => {
  let record = createTurnRecord(baseTurn);

  const r1 = applyTurnEvent(record, { turnId: 't-100', seq: 1, type: 'delta', text: '不含。' });
  assert.equal(r1.ignored, false);
  record = r1.record;

  // Duplicate seq 1 must not replay delta
  const dup = applyTurnEvent(record, { turnId: 't-100', seq: 1, type: 'delta', text: '不含。' });
  assert.equal(dup.ignored, true);
  assert.equal(dup.record.text, '不含。');

  // Wrong turnId must be ignored
  const wrongTurn = applyTurnEvent(record, { turnId: 't-other', seq: 2, type: 'delta', text: '错误' });
  assert.equal(wrongTurn.ignored, true);

  const r2 = applyTurnEvent(record, {
    turnId: 't-100',
    seq: 2,
    type: 'board',
    blockId: 'latency',
    markdown: '总耗时 = 排队 + 服务',
  });
  assert.equal(r2.ignored, false);
  assert.equal(r2.boardPatch?.blockId, 'latency');
  assert.deepEqual(r2.record.boardIds, ['latency']);
  record = r2.record;

  const r3 = applyTurnEvent(record, {
    turnId: 't-100',
    seq: 3,
    type: 'end',
    status: 'completed',
  });
  assert.equal(r3.record.status, 'completed');
});

test('approval waits, transitions on decision, and cancelled/failed preserve partial output', () => {
  let record = createTurnRecord(baseTurn);
  record = applyTurnEvent(record, { turnId: 't-100', seq: 1, type: 'delta', text: '部分草稿' }).record;
  record = applyTurnEvent(record, {
    turnId: 't-100',
    seq: 2,
    type: 'approval',
    requestId: 'req-1',
    operation: 'write',
    target: 'notes.md',
  }).record;

  assert.equal(record.status, 'awaiting_approval');
  assert.equal(record.approvals[0].status, 'pending');

  record = markApprovalDecision(record, 'req-1', 'denied');
  assert.equal(record.approvals[0].status, 'denied');

  const cancelled = applyTurnEvent(record, {
    turnId: 't-100',
    seq: 3,
    type: 'end',
    status: 'cancelled',
    reason: '用户中断',
  }).record;
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.text, '部分草稿');

  let r2 = createTurnRecord({ ...baseTurn, turnId: 't-101' });
  r2 = applyTurnEvent(r2, { turnId: 't-101', seq: 1, type: 'delta', text: '已有分析' }).record;
  r2 = failTurnRecord(r2, '工具超时');
  assert.equal(r2.status, 'failed');
  assert.equal(r2.text, '已有分析');
  assert.equal(r2.error, '工具超时');
});
