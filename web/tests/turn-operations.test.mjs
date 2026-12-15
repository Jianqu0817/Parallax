import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTurnEvent, createTurnRecord, markApprovalDecision } from '../src/host/eventReducer.ts';

test('操作回执按 id 更新原行，保留检索来源和独立失败信息', () => {
  const record = createTurnRecord({ turnId: 't' });
  const links = [{ title: '论文原文', url: 'https://arxiv.org/abs/2309.06180' }];
  const activities = [
    { id: 'a', label: '检索论文', state: 'running' },
    { id: 'b', label: '读取网页', state: 'failed', detail: 'HTTP 404' },
    { id: 'a', label: '检索论文', state: 'done', links },
  ];
  const result = activities.reduce((previous, activity, i) =>
    applyTurnEvent(previous, { turnId: 't', seq: i + 1, type: 'activity', activity }).record, record);
  assert.deepEqual(result.activities, [activities[2], activities[1]]);
  assert.deepEqual(record.activities, []);
});

test('拒绝保存后继续讨论；延迟到达的授权回执不会重启已结束的回合', () => {
  const waiting = applyTurnEvent(createTurnRecord({ turnId: 't' }), {
    turnId: 't', seq: 1, type: 'approval', requestId: 'save', operation: '保存手稿', target: '草稿/推导.md',
  }).record;
  const resumed = markApprovalDecision(waiting, 'save', 'denied');
  assert.equal(resumed.status, 'streaming');
  assert.equal(resumed.approvals[0].status, 'denied');
  const ended = applyTurnEvent(waiting, { turnId: 't', seq: 2, type: 'end', status: 'completed' }).record;
  assert.equal(markApprovalDecision(ended, 'save', 'allowed').status, 'completed');
});
