import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoHost } from '../src/host/demoHost.ts';
import { createWorkbenchStore } from '../src/state/workbenchStore.ts';

const free = { kind: 'free' };
const project = { kind: 'project', id: 'project-x' };
const domain = { kind: 'domain', id: 'domain-a' };
const paper = { resourceId: 'shared', revision: '1', title: '领域论文', pages: 3 };

function navigationHost() {
  const host = createDemoHost();
  const spaces = [
    { ...project, name: '研究计划', domainIds: [domain.id], archived: false },
    { ...domain, name: '系统', archived: false },
  ];
  const items = ['draft', 'other'].map((conversationId) => ({
    conversationId, scope: free, preview: conversationId, documents: [], notes: [],
  }));
  const opened = [];
  let isolated = false;
  return {
    ...host,
    opened,
    async open(scope, id) {
      opened.push(id);
      return host.open(scope, id);
    },
    async listSpaces() { return structuredClone(spaces); },
    async listConversations() { return structuredClone(items); },
    async changeSpace(edit) {
      const space = spaces.find((item) => item.id === edit.id);
      if (edit.type === 'domains') space.domainIds = edit.domainIds;
      else space.deleted = edit.type === 'trash';
      return structuredClone(space);
    },
    async changeConversation(edit) {
      const item = items.find((entry) => entry.conversationId === edit.conversationId);
      if (edit.type === 'move') item.scope = edit.scope;
      else item.deleted = edit.type === 'trash';
    },
    async library(id) {
      if (!isolated && items.find(item => item.conversationId === id)?.scope.kind === 'project'
          && spaces[0].domainIds.includes(domain.id)) {
        return [{ ...paper, grant: 'domain', current: true }];
      }
      return [];
    },
    async listSources(id) { return this.library(id); },
    async updateMemory(id, action) {
      isolated = action.range.mode === 'isolated';
      return host.updateMemory(id, action);
    },
    async pageView(id, ref) { return { ...ref, status: 'text', text: '授权内容', spans: [] }; },
  };
}

test('移动、删除和恢复按会话 ID 保留原稿，重启不误开回收站中的对话', async (t) => {
  const host = navigationHost();
  const store = createWorkbenchStore(host);
  t.after(() => store.getState().disposeStore());
  const get = store.getState;
  await get().openConversation(free, 'draft');
  get().setDraftText('尚未发送的推导');
  get().addLocalNote('保留原话');
  const noteId = get().localNotes[0].id;
  await get().mutateConversation({ type: 'move', conversationId: 'draft', scope: project });
  assert.deepEqual(get().scope, project);
  assert.equal(host.demo.getSavedWorkspace('draft').draftText, '尚未发送的推导');
  await get().mutateSpace({ type: 'trash', id: project.id });
  assert.equal(get().conversationId, 'other');
  assert.equal(get().draftText, '');
  assert.deepEqual(get().conversations.map((c) => c.conversationId), ['other']);
  await get().mutateSpace({ type: 'recover', id: project.id });
  await get().openSpace(project, 'notes', 'draft', undefined, noteId);
  assert.equal(get().focusedNoteId, noteId);
  assert.equal(get().localNotes[0].text, '保留原话');
  await get().mutateConversation({ type: 'trash', conversationId: 'draft' });
  assert.equal(get().conversationId, 'other');
  const restarted = createWorkbenchStore(host);
  t.after(() => restarted.getState().disposeStore());
  await restarted.getState().openConversation(project, 'draft');
  assert.equal(host.opened.at(-1), 'other');
  await restarted.getState().mutateConversation({ type: 'recover', conversationId: 'draft' });
  await restarted.getState().openSpace(project, 'research');
  assert.equal(restarted.getState().draftText, '尚未发送的推导');
  assert.equal(restarted.getState().workspaceTab, 'research');
});

test('先等待正在保存的草稿；写入失败时留在原对话，重试后才能切换', async (t) => {
  const host = navigationHost();
  const store = createWorkbenchStore(host);
  t.after(() => store.getState().disposeStore());
  const get = store.getState;
  await get().openConversation(free, 'draft');
  const gate = Promise.withResolvers();
  const save = host.saveWorkspace;
  host.saveWorkspace = async (...args) => { await gate.promise; return save(...args); };
  get().setDraftText('第一版');
  const writing = get().flushWorkspaceSave();
  get().setDraftText('第二版');
  const switching = get().openConversation(free, 'other');
  await Promise.resolve();
  assert.deepEqual(host.opened, ['draft']);
  gate.resolve();
  await Promise.all([writing, switching]);
  assert.equal(host.demo.getSavedWorkspace('draft').draftText, '第二版');
  host.demo.setWorkspaceSaveFail(true);
  get().setDraftText('还未保存');
  await get().openConversation(free, 'draft');
  assert.equal(get().conversationId, 'other');
  assert.equal(get().workspaceSaveStatus, 'error');
  assert.equal(await get().mutateConversation({ type: 'trash', conversationId: 'other' }), false);
  host.demo.setWorkspaceSaveFail(false);
  await get().openConversation(free, 'draft');
  assert.equal(host.demo.getSavedWorkspace('other').draftText, '还未保存');
});

test('隔离、解绑及旧工作区重开会过滤失效资料与选区，保留学生草稿', async (t) => {
  const host = navigationHost();
  await host.changeConversation({ type: 'move', conversationId: 'draft', scope: project });
  const store = createWorkbenchStore(host);
  t.after(() => store.getState().disposeStore());
  const get = store.getState;
  await get().openConversation(project, 'draft');
  await get().openSpace(project, 'reader', 'draft', paper);
  get().setSelectedAnchor({ ...paper, quote: '授权内容', page: 1 });
  get().toggleCompareSource(paper);
  get().setDraftText('我的原话');
  await get().dispatchMemoryAction({ type: 'setRange', range: { mode: 'isolated' } });
  assert.equal(get().source, null);
  assert.equal(get().selectedAnchor, null);
  assert.equal(get().pageText, '');
  assert.equal(get().selectedCompareSources.length, 0);
  assert.equal(get().boundSources.length, 0);
  await get().dispatchMemoryAction({ type: 'setRange', range: { mode: 'current' } });
  assert.equal(get().libraryDocs.length, 1);
  await get().openKnownSource(paper);
  await get().mutateSpace({ type: 'domains', id: project.id, domainIds: [] });
  assert.equal(get().source, null);
  await get().openSpace(free);
  await host.saveWorkspace('draft', { source: paper, openTabs: [paper], selectedCompareSources: [paper] });
  await get().openSpace(project, 'memory');
  assert.equal(get().source, null);
  assert.equal(get().openTabs.length, 0);
  assert.equal(get().selectedCompareSources.length, 0);
  assert.equal(get().draftText, '我的原话');
});
