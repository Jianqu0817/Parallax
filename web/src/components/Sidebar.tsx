import { useMemo } from 'react';
import {
  BookOpen,
  FlaskConical,
  History,
  Layers,
  NotebookPen,
  PanelLeft,
  Plus,
  Route as RouteIcon,
  Scale,
} from 'lucide-react';
import { SettingsButton } from './SettingsButton.tsx';
import { SidebarDirectory } from './SidebarDirectory.tsx';
import { documentCount } from '../state/workbenchView.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';
import type { XiaoZResolvedForm } from './XiaoZCompanion.tsx';

export interface SidebarProps {
  xiaoZForm?: XiaoZResolvedForm;
  isReadingDense?: boolean;
}

export function Sidebar({ xiaoZForm = 'full', isReadingDense = false }: SidebarProps = {}) {
  const host = useWorkbenchStore((s) => s.host);
  const expand = useWorkbenchStore(s => s.toggleSidebar);
  const collapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const isDemoMode = useWorkbenchStore((s) => s.isDemoMode);
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const activeScope = useWorkbenchStore((s) => s.scope);
  const spaces = useWorkbenchStore((s) => s.spaces);
  const activeSpaceName =
    activeScope.kind === 'free'
      ? '自由对话'
      : spaces.find((s) => s.kind === activeScope.kind && s.id === activeScope.id)?.name ??
        activeScope.id;
  const boundSources = useWorkbenchStore((s) => s.boundSources);
  const openTabs = useWorkbenchStore((s) => s.openTabs);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const librarySize = useMemo(() => documentCount(libraryDocs), [libraryDocs]);
  const source = useWorkbenchStore((s) => s.source);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const xiaoZMode = useWorkbenchStore((s) => s.xiaoZMode);

  const startNewConversation = useWorkbenchStore((s) => s.startNewConversation);
  const openKnownSource = useWorkbenchStore((s) => s.openKnownSource);
  const pickAndOpenSource = useWorkbenchStore((s) => s.pickAndOpenSource);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const setXiaoZMode = useWorkbenchStore((s) => s.setXiaoZMode);
  const readingCompanionForm = useWorkbenchStore((s) => s.readingCompanionForm);
  const setReadingCompanionForm = useWorkbenchStore((s) => s.setReadingCompanionForm);

  const knownDocs = useMemo(() => {
    const map = new Map<string, { resourceId: string; revision: string; title: string; pages: number }>();
    for (const t of openTabs) map.set(`${t.resourceId}@${t.revision}`, t);
    for (const b of boundSources) map.set(`${b.resourceId}@${b.revision}`, b);
    return Array.from(map.values());
  }, [boundSources, openTabs]);

  if (collapsed) {
    return <aside className="px-side-rail" aria-label="工作区导航">
      <button type="button" className="px-icon-btn" aria-label="展开导航栏" title="展开导航栏" onClick={expand}>
        <PanelLeft size={16}/>
      </button>
      <SettingsButton />
    </aside>;
  }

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

      <SidebarDirectory>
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
              <span className="px-nav-item__meta">{librarySize || ''}</span>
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

      </SidebarDirectory>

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
      <SettingsButton expanded />
    </aside>
  );
}
