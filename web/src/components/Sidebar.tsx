import { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  Check,
  Compass,
  FlaskConical,
  FolderKanban,
  History,
  Layers,
  MessageSquare,
  NotebookPen,
  Pencil,
  Plus,
  Route as RouteIcon,
  Scale,
  X,
} from 'lucide-react';
import type { Scope } from '../../../contracts/v0.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';
import type { XiaoZResolvedForm } from './XiaoZCompanion.tsx';

function scopeKey(scope: Scope): string {
  return scope.kind === 'free' ? 'free' : `${scope.kind}:${scope.id}`;
}

function scopeTag(scope: Scope): string {
  switch (scope.kind) {
    case 'free':
      return '自由';
    case 'domain':
      return '领域';
    case 'project':
      return '项目';
    case 'course':
      return '课程';
  }
}

export interface SidebarProps {
  xiaoZForm?: XiaoZResolvedForm;
  isReadingDense?: boolean;
}

export function Sidebar({ xiaoZForm = 'full', isReadingDense = false }: SidebarProps = {}) {
  const host = useWorkbenchStore((s) => s.host);
  const isDemoMode = useWorkbenchStore((s) => s.isDemoMode);
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const activeScope = useWorkbenchStore((s) => s.scope);
  const spaces = useWorkbenchStore((s) => s.spaces);
  const spacesLoaded = useWorkbenchStore((s) => s.spacesLoaded);
  const spacesError = useWorkbenchStore((s) => s.spacesError);
  const activeSpaceName =
    activeScope.kind === 'free'
      ? '自由对话'
      : spaces.find((s) => s.kind === activeScope.kind && s.id === activeScope.id)?.name ??
        activeScope.id;
  const conversationId = useWorkbenchStore((s) => s.conversationId);
  const conversations = useWorkbenchStore((s) => s.conversations);
  const customSpaces = useWorkbenchStore((s) => s.customSpaces);
  const boundSources = useWorkbenchStore((s) => s.boundSources);
  const openTabs = useWorkbenchStore((s) => s.openTabs);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const source = useWorkbenchStore((s) => s.source);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const xiaoZMode = useWorkbenchStore((s) => s.xiaoZMode);

  const openConversation = useWorkbenchStore((s) => s.openConversation);
  const startNewConversation = useWorkbenchStore((s) => s.startNewConversation);
  const openKnownSource = useWorkbenchStore((s) => s.openKnownSource);
  const pickAndOpenSource = useWorkbenchStore((s) => s.pickAndOpenSource);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const addCustomSpace = useWorkbenchStore((s) => s.addCustomSpace);
  const mutateSpace = useWorkbenchStore((s) => s.mutateSpace);
  const refreshSpaces = useWorkbenchStore((s) => s.refreshSpaces);
  const setXiaoZMode = useWorkbenchStore((s) => s.setXiaoZMode);
  const readingCompanionForm = useWorkbenchStore((s) => s.readingCompanionForm);
  const setReadingCompanionForm = useWorkbenchStore((s) => s.setReadingCompanionForm);

  const [creatingSpace, setCreatingSpace] = useState(false);
  const [newSpaceKind, setNewSpaceKind] = useState<'domain' | 'project' | 'course'>('project');
  const [newSpaceName, setNewSpaceName] = useState('');
  const [renamingSpaceId, setRenamingSpaceId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [showArchivedSpaces, setShowArchivedSpaces] = useState(false);

  const useHostSpaces = Boolean(host.listSpaces) && spacesLoaded;

  const activeHostSpaces = useMemo(
    () => spaces.filter((s) => !s.archived),
    [spaces],
  );
  const archivedHostSpaces = useMemo(
    () => spaces.filter((s) => s.archived),
    [spaces],
  );

  // Fallback derived spaces when host.listSpaces is absent (pure v0 mock)
  const fallbackScopes = useMemo(() => {
    const map = new Map<string, Scope>();
    map.set('free', { kind: 'free' });
    if (activeScope.kind !== 'free') {
      map.set(scopeKey(activeScope), activeScope);
    }
    for (const c of conversations) {
      if (c.scope.kind !== 'free') {
        map.set(scopeKey(c.scope), c.scope);
      }
    }
    for (const s of customSpaces) {
      map.set(scopeKey(s), s);
    }
    return Array.from(map.values());
  }, [activeScope, conversations, customSpaces]);

  const knownDocs = useMemo(() => {
    const map = new Map<string, { resourceId: string; revision: string; title: string; pages: number }>();
    for (const t of openTabs) map.set(`${t.resourceId}@${t.revision}`, t);
    for (const b of boundSources) map.set(`${b.resourceId}@${b.revision}`, b);
    return Array.from(map.values());
  }, [boundSources, openTabs]);

  return (
    <aside className="px-sidebar" aria-label="工作区导航">
      <div className="px-brand">
        <div className="px-brand__identity">
          <img
            src="./brand/B-horizontal.svg"
            alt="Parallax · 视差"
            className="px-brand__logo px-brand__logo--horizontal"
            data-brand-dock="sidebar"
          />
        </div>
        {isDemoMode && (
          <span className="px-demo-pill" title="当前为示范交互模式">
            示范
          </span>
        )}
      </div>

      <button
        type="button"
        className="px-sidebar__new"
        title={`在「${activeSpaceName}」新建对话`}
        onClick={() => void startNewConversation()}
      >
        <Plus size={14} />
        <span>新对话</span>
      </button>

      <div className="px-sidebar__scroll">
        <div className="px-nav-section">
          <div className="px-nav-label-row">
            <span className="px-nav-label">思考空间</span>
            <button
              type="button"
              className="px-nav-add-btn"
              onClick={() => setCreatingSpace((v) => !v)}
              title="新建领域、项目或课程空间"
            >
              <Plus size={11} />
              <span>新建</span>
            </button>
          </div>

          {creatingSpace && (
            <form
              className="px-space-creator"
              onSubmit={(e) => {
                e.preventDefault();
                const id = newSpaceName.trim();
                if (!id) return;
                void addCustomSpace({ kind: newSpaceKind, id });
                setNewSpaceName('');
                setCreatingSpace(false);
              }}
            >
              <div className="px-space-creator__row">
                <select
                  aria-label="空间类型"
                  className="px-select"
                  value={newSpaceKind}
                  onChange={(e) => setNewSpaceKind(e.target.value as typeof newSpaceKind)}
                >
                  <option value="project">项目</option>
                  <option value="domain">领域</option>
                  <option value="course">课程</option>
                </select>
                <input
                  type="text"
                  className="px-custom-instr"
                  aria-label="空间名称"
                  placeholder="输入空间名称…"
                  value={newSpaceName}
                  onChange={(e) => setNewSpaceName(e.target.value)}
                />
              </div>
              <div className="px-space-creator__row">
                <button type="submit" className="px-btn px-btn--primary" style={{ flex: 1 }} disabled={!newSpaceName.trim()}>
                  创建并进入
                </button>
                <button type="button" className="px-btn" onClick={() => setCreatingSpace(false)}>
                  取消
                </button>
              </div>
            </form>
          )}

          {spacesError && (
            <div className="px-notice px-notice--error" style={{ fontSize: 11.5, marginBottom: 4 }}>
              <span>{spacesError}</span>
              <button type="button" className="px-btn" onClick={() => void refreshSpaces()}>
                重试
              </button>
            </div>
          )}

          {useHostSpaces ? (
            <>
              <div key="free" className="px-nav-row" style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  type="button"
                  className="px-nav-item"
                  style={{ flex: 1, minWidth: 0 }}
                  aria-current={activeScope.kind === 'free' ? 'page' : undefined}
                  onClick={() => {
                    const matched = conversations.find((c) => c.scope.kind === 'free');
                    void openConversation({ kind: 'free' }, matched?.conversationId, '自由对话');
                  }}
                >
                  <MessageSquare size={14} />
                  <span className="px-nav-item__text">自由对话</span>
                </button>
                <div className="px-nav-row__actions" style={{ display: 'inline-flex', gap: 1 }}>
                  <button
                    type="button"
                    className="px-icon-btn"
                    title="新建自由对话"
                    aria-label="新建自由对话"
                    style={{ padding: 3 }}
                    onClick={() => void startNewConversation({ kind: 'free' })}
                  >
                    <Plus size={11} />
                  </button>
                </div>
              </div>

              {activeHostSpaces.map((sp) => {
                const sc: Scope = { kind: sp.kind, id: sp.id };
                const key = scopeKey(sc);
                const active = scopeKey(activeScope) === key;
                const isRenaming = renamingSpaceId === sp.id;
                if (isRenaming) {
                  return (
                    <form
                      key={key}
                      className="px-space-rename"
                      style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '2px 4px' }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = renameText.trim();
                        if (!trimmed) return;
                        void mutateSpace({ type: 'rename', id: sp.id, name: trimmed });
                        setRenamingSpaceId(null);
                      }}
                    >
                      <input
                        type="text"
                        className="px-custom-instr"
                        aria-label="重命名空间"
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        autoFocus
                        style={{ flex: 1, minWidth: 0 }}
                      />
                      <button type="submit" className="px-icon-btn" title="保存名称" aria-label="保存名称">
                        <Check size={12} />
                      </button>
                      <button
                        type="button"
                        className="px-icon-btn"
                        title="取消"
                        aria-label="取消重命名"
                        onClick={() => setRenamingSpaceId(null)}
                      >
                        <X size={12} />
                      </button>
                    </form>
                  );
                }
                return (
                  <div key={key} className="px-nav-row" style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <button
                      type="button"
                      className="px-nav-item"
                      style={{ flex: 1, minWidth: 0 }}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        const matched = conversations.find((c) => scopeKey(c.scope) === key);
                        void openConversation(sc, matched?.conversationId, sp.name);
                      }}
                    >
                      {sp.kind === 'domain' && <Compass size={14} />}
                      {sp.kind === 'project' && <FolderKanban size={14} />}
                      {sp.kind === 'course' && <BookOpen size={14} />}
                      <span className="px-nav-item__text">{sp.name}</span>
                      <span className="px-nav-item__meta">{scopeTag(sc)}</span>
                    </button>
                    <div className="px-nav-row__actions" style={{ display: 'inline-flex', gap: 1 }}>
                      <button
                        type="button"
                        className="px-icon-btn"
                        title={`在「${sp.name}」新建对话`}
                        aria-label={`在 ${sp.name} 新建对话`}
                        style={{ padding: 3 }}
                        onClick={() => void startNewConversation({ kind: sp.kind, id: sp.id })}
                      >
                        <Plus size={11} />
                      </button>
                      {host.changeSpace && (
                        <>
                          <button
                            type="button"
                            className="px-icon-btn"
                            title={`重命名 ${sp.name}`}
                            aria-label={`重命名 ${sp.name}`}
                            style={{ padding: 3 }}
                            onClick={() => {
                              setRenamingSpaceId(sp.id);
                              setRenameText(sp.name);
                            }}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            className="px-icon-btn"
                            title={`归档 ${sp.name}`}
                            aria-label={`归档 ${sp.name}`}
                            style={{ padding: 3 }}
                            onClick={() => void mutateSpace({ type: 'archive', id: sp.id })}
                          >
                            <Archive size={11} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {archivedHostSpaces.length > 0 && (
                <div style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="px-nav-add-btn"
                    style={{ width: '100%', justifyContent: 'space-between', padding: '3px 8px' }}
                    onClick={() => setShowArchivedSpaces((v) => !v)}
                  >
                    <span>已归档空间（{archivedHostSpaces.length}）</span>
                    <span>{showArchivedSpaces ? '收起' : '展开'}</span>
                  </button>
                  {showArchivedSpaces &&
                    archivedHostSpaces.map((sp) => (
                      <div
                        key={`arch-${sp.kind}:${sp.id}`}
                        className="px-nav-row"
                        style={{ display: 'flex', alignItems: 'center', gap: 4, opacity: 0.78 }}
                      >
                        <span className="px-nav-item" style={{ flex: 1, cursor: 'default' }}>
                          <span className="px-nav-item__text">{sp.name}</span>
                          <span className="px-nav-item__meta">{scopeTag({ kind: sp.kind, id: sp.id })}</span>
                        </span>
                        {host.changeSpace && (
                          <button
                            type="button"
                            className="px-icon-btn"
                            title={`恢复 ${sp.name}`}
                            aria-label={`恢复 ${sp.name}`}
                            style={{ padding: 3 }}
                            onClick={() => void mutateSpace({ type: 'restore', id: sp.id })}
                          >
                            <ArchiveRestore size={12} />
                          </button>
                        )}
                      </div>
                    ))}
                </div>
              )}
            </>
          ) : (
            fallbackScopes.map((sc) => {
              const key = scopeKey(sc);
              const active = scopeKey(activeScope) === key;
              const label = sc.kind === 'free' ? '自由对话' : sc.id;
              return (
                <div key={key} className="px-nav-row" style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    className="px-nav-item"
                    style={{ flex: 1, minWidth: 0 }}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      const matched = conversations.find((c) => scopeKey(c.scope) === key);
                      void openConversation(sc, matched?.conversationId, label);
                    }}
                  >
                    {sc.kind === 'free' && <MessageSquare size={14} />}
                    {sc.kind === 'domain' && <Compass size={14} />}
                    {sc.kind === 'project' && <FolderKanban size={14} />}
                    {sc.kind === 'course' && <BookOpen size={14} />}
                    <span className="px-nav-item__text">{label}</span>
                    {sc.kind !== 'free' && <span className="px-nav-item__meta">{scopeTag(sc)}</span>}
                  </button>
                  <div className="px-nav-row__actions" style={{ display: 'inline-flex', gap: 1 }}>
                    <button
                      type="button"
                      className="px-icon-btn"
                      title={sc.kind === 'free' ? '新建自由对话' : `在「${label}」新建对话`}
                      aria-label={sc.kind === 'free' ? '新建自由对话' : `在 ${label} 新建对话`}
                      style={{ padding: 3 }}
                      onClick={() => void startNewConversation(sc)}
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-nav-section">
          <div className="px-nav-label">研究工具</div>
          {host.library && (
            <button
              type="button"
              className="px-nav-item"
              aria-current={workspaceTab === 'library' ? 'page' : undefined}
              onClick={() => setWorkspaceTab('library')}
            >
              <Layers size={14} />
              <span className="px-nav-item__text">资料库与跨论文检索</span>
              <span className="px-nav-item__meta">{libraryDocs.length || ''}</span>
            </button>
          )}
          {host.route && (
            <button
              type="button"
              className="px-nav-item"
              aria-current={workspaceTab === 'roadmap' ? 'page' : undefined}
              onClick={() => setWorkspaceTab('roadmap')}
            >
              <RouteIcon size={14} />
              <span className="px-nav-item__text">学习路线与认知证据</span>
            </button>
          )}
          {host.research && (
            <button
              type="button"
              className="px-nav-item"
              aria-current={workspaceTab === 'research' ? 'page' : undefined}
              onClick={() => setWorkspaceTab('research')}
            >
              <FlaskConical size={14} />
              <span className="px-nav-item__text">问题与受托研究</span>
            </button>
          )}
          {host.memory && (
            <button
              type="button"
              className="px-nav-item"
              aria-current={workspaceTab === 'memory' ? 'page' : undefined}
              onClick={() => setWorkspaceTab('memory')}
            >
              <History size={14} />
              <span className="px-nav-item__text">记忆中心</span>
            </button>
          )}
          <button
            type="button"
            className="px-nav-item"
            aria-current={workspaceTab === 'dialectica' ? 'page' : undefined}
            onClick={() => setWorkspaceTab('dialectica')}
          >
            <Scale size={14} />
            <span className="px-nav-item__text">辨析 · Dialectica</span>
          </button>
          <button
            type="button"
            className="px-nav-item"
            aria-current={workspaceTab === 'notes' ? 'page' : undefined}
            onClick={() => setWorkspaceTab('notes')}
          >
            <NotebookPen size={14} />
            <span className="px-nav-item__text">视差手稿 · 笔记</span>
          </button>
        </div>

        <div className="px-nav-section">
          <div className="px-nav-label">当前资料</div>
          {knownDocs.map((res) => {
            const active =
              source?.resourceId === res.resourceId && source?.revision === res.revision;
            return (
              <button
                key={`${res.resourceId}@${res.revision}`}
                type="button"
                className="px-nav-item"
                aria-current={active ? 'page' : undefined}
                onClick={() => void openKnownSource(res)}
              >
                <BookOpen size={14} />
                <span className="px-nav-item__text">{res.title}</span>
                <span className="px-nav-item__meta">{res.pages}页</span>
              </button>
            );
          })}
          <button
            type="button"
            className="px-nav-item"
            onClick={() => void pickAndOpenSource(1)}
          >
            <Plus size={14} />
            <span className="px-nav-item__text">打开本地资料…</span>
          </button>
        </div>

        <div className="px-nav-section">
          <div className="px-nav-label">最近对话</div>
          {conversations.length === 0 ? (
            <div style={{ padding: '4px 8px', fontSize: 12, color: 'var(--color-ink-muted)' }}>
              暂无历史记录
            </div>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.conversationId}
                type="button"
                className="px-conv-item"
                aria-current={conv.conversationId === conversationId ? 'true' : undefined}
                onClick={() => void openConversation(conv.scope, conv.conversationId, conv.title)}
              >
                <span className="px-conv-item__title">{conv.title}</span>
                <span className="px-conv-item__sub">
                  <span className="px-conv-item__preview">{conv.preview}</span>
                  <span>{conv.updatedAt}</span>
                </span>
              </button>
            ))
          )}
        </div>
      </div>

      {displayMode !== 'research' ? (
        xiaoZMode === 'hidden' ? (
          <div className="px-sidebar__footer">
            <div className="px-sidebar__partner">
              <strong>小Z 已隐藏</strong>
              <span>仅保留安静文字协作</span>
            </div>
            <button
              type="button"
              className="px-btn"
              onClick={() => setXiaoZMode('floating')}
            >
              显示
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="px-sidebar__footer"
            onClick={() => {
              if (isReadingDense) {
                setReadingCompanionForm(readingCompanionForm === 'half' ? 'avatar' : 'half');
              } else {
                setXiaoZMode(xiaoZMode === 'docked' ? 'floating' : 'docked');
              }
            }}
            title={
              isReadingDense
                ? readingCompanionForm === 'half'
                  ? '收起小Z 至静读头像'
                  : '在宽屏下展开小Z 紧凑半身'
                : xiaoZMode === 'docked'
                  ? '展开小Z 动态伴读'
                  : '收起小Z 至侧栏头像'
            }
            style={{ textAlign: 'left', width: '100%' }}
          >
            <div className="px-sidebar__avatar">
              <XiaoZAvatar framing="avatar" emotion="neutral" />
            </div>
            <div className="px-sidebar__partner">
              <strong>小Z</strong>
              <span>
                {xiaoZForm === 'half'
                  ? '紧凑半身 · 点击收起'
                  : xiaoZForm === 'avatar'
                    ? isReadingDense
                      ? '静读头像 · 阅读优先'
                      : xiaoZMode === 'docked'
                        ? '头像模式 · 点击展开'
                        : '窄窗头像 · 自适应'
                    : '全身伴读中 · 点击收起'}
              </span>
            </div>
          </button>
        )
      ) : (
        <div className="px-sidebar__footer">
          <div className="px-sidebar__partner">
            <strong>纯研究视图</strong>
            <span>人物视觉已收起</span>
          </div>
        </div>
      )}
    </aside>
  );
}
