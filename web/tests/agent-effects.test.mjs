import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';

const scope = { kind: 'free' };
const doc = { resourceId: 'paper', revision: 'r1', pages: 9, title: '论文' };
const note = { id: 'note', author: 'agent', text: '小Z：核对图三', createdAt: 1 };

test('老师只收到当前可见的面板和页码，翻页、关并读、仅选段和换会话各自生效', async () => {
  const turns = [];
  const other = { ...doc, resourceId: 'second', revision: 'r2', title: '另一篇' };
  const store = createWorkbenchStore({
    async open(scope, conversationId) { return { conversationId, access: 'read', history: [] }; },
    async readPage() { return '不随界面状态传输的内容'; },
    async *run(turn) {
      turns.push(turn);
      yield { turnId: turn.turnId, seq: 1, type: 'end', status: 'completed' };
    },
  });
  const ui = store.getState();
  await ui.openConversation(scope, 'one');
  await ui.openKnownSource(doc, 2);
  await ui.openKnownSource(other, 5, 'secondary');
  await ui.goToPage(3);
  ui.setReaderSplitBoard(true);
  ui.setDraftText('尚未发出的草稿');
  assert.equal(turns.length, 0);
  await ui.submitTurn({ text: '对照左右两页的表头。' });
  const primary = { resourceId: 'paper', revision: 'r1', page: 3 };
  const secondary = { resourceId: 'second', revision: 'r2', page: 5 };
  assert.deepEqual(turns[0].workbench, { mode: '专注工作台', panel: '原文阅读', boardVisible: true, primary, secondary });
  assert.equal(turns[0].sources, undefined);
  ui.setDualReadEnabled(false);
  ui.setReaderSplitBoard(false);
  ui.setDisplayMode('research');
  await ui.submitTurn({ text: '只看这一页。' });
  assert.deepEqual(turns[1].workbench, { mode: '纯研究', panel: '原文阅读', boardVisible: false, primary });
  ui.setDisplayMode('immersive');
  ui.setImmersiveTab('board');
  await ui.submitTurn({ text: '说说板书。' });
  assert.deepEqual(turns[2].workbench, { mode: '沉浸课堂', panel: '板书', boardVisible: true });
  ui.setImmersiveTab('reader');
  ui.setDisableAutoRetrieval(true);
  ui.setSelectedAnchor({ ...primary, quote: '已选原文' });
  await ui.submitTurn({ text: '只看选段。' });
  assert.deepEqual(turns[3].workbench, { mode: '沉浸课堂', panel: '原文', boardVisible: false });
  assert.deepEqual(turns[3].sources, []);
  assert.equal(turns[3].selection.quote, '已选原文');
  ui.setDisplayMode('focus');
  await ui.openConversation(scope, 'two');
  await ui.submitTurn({ text: '从头开始。' });
  assert.deepEqual(turns[4].workbench, { mode: '专注工作台', panel: '对话', boardVisible: false });
  assert.equal(turns[4].selection, undefined);
  store.getState().disposeStore();
});

test('工作区操作失败时保留宿主给出的原因，不展示 Electron 方法名', async () => {
  const store = createWorkbenchStore({
    async agentWorkspace() { return {}; },
    async changeAgentWorkspace() {
      throw Error("Error invoking remote method 'changeAgentWorkspace': Error: 文件已被修改，无法撤销。");
    },
  });
  await store.getState().updateAgentWorkspace({ type: 'undo', id: 'entry' });
  assert.equal(store.getState().agentError, '文件已被修改，无法撤销。');
  store.getState().disposeStore();
});

test('只消费实时成功回执，跳过重复操作和历史，保留下一问的草稿与选段', async () => {
  const history = [];
  const saved = {};
  const calls = [];
  const selection = { ...doc, page: 4, quote: '待查' };
  const host = {
    async open() { return { conversationId: 'one', access: 'autonomous', history }; },
    async library() { return [doc]; },
    async readPage(id, revision, page) { calls.push(page); return '原文'; },
    async saveWorkspace(id, patch) { Object.assign(saved, patch); return { savedAt: 'now' }; },
    async loadWorkspace() { return saved; },
    async *run(turn) {
      const events = [];
      history.push({ turn, events });
      store.getState().setDraftText('下一问');
      store.getState().setSelectedAnchor(selection);
      const activity = (id, state, effect) => {
        const event = { turnId: turn.turnId, seq: events.length + 1, type: 'activity', activity: { id, state, effect } };
        events.push(event);
        return event;
      };
      yield activity('cancel', 'declined', { note: { ...note, id: 'other' } });
      yield activity('save', 'done', { note });
      yield activity('same-note', 'done', { note });
      const reader = { primary: { ...doc, page: 3 } };
      yield activity('open', 'done', { reader });
      yield activity('open', 'done', { reader });
      yield activity('back', 'done', { restored: { page: { ...doc, page: 5 }, scrollTop: 27, draft: '旧问题', activity: 'auto' } });
      yield { turnId: turn.turnId, seq: events.length + 1, type: 'end', status: 'completed' };
    },
  };
  const store = createWorkbenchStore(host);
  await store.getState().openConversation(scope);
  const record = await store.getState().submitTurn({ text: '打开原文，再回到之前的位置。' });
  assert.equal(record.status, 'completed');
  await store.getState().flushWorkspaceSave();
  assert.deepEqual(saved.localNotes, [note]);
  assert.deepEqual(calls, [3, 5]);
  assert.equal(saved.currentPage, 5);
  assert.equal(saved.draftText, '下一问');
  assert.deepEqual(saved.selectedAnchor, selection);
  await store.getState().openConversation(scope, 'one');
  assert.deepEqual(calls, [3, 5, 5]);
  assert.deepEqual(store.getState().localNotes, [note]);
  store.getState().disposeStore();
});

test('切换对话后，旧工具回执不能改变新对话内容或打开原文', async () => {
  const gate = Promise.withResolvers();
  const host = {
    async open(scope, conversationId) { return { conversationId, access: 'read', history: [] }; },
    async *run({ turnId }) {
      await gate.promise;
      yield { turnId, seq: 1, type: 'activity', activity: { id: 'n', state: 'done', effect: { note } } };
    },
  };
  const store = createWorkbenchStore(host);
  await store.getState().openConversation(scope, 'first');
  const oldTurn = store.getState().submitTurn({ text: '记下笔记。' });
  await store.getState().openConversation(scope, 'second');
  gate.resolve();
  await oldTurn;
  assert.deepEqual(store.getState().localNotes, []);
  assert.equal(store.getState().workspaceTab, 'reader');
  store.getState().disposeStore();
});
