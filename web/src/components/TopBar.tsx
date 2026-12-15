import { useState } from 'react';
import {
  ArrowLeft,
  Columns2,
  Eye,
  EyeOff,
  FlaskConical,
  LayoutGrid,
  PanelLeft,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { Access, Scope } from '../../../contracts/v0.ts';
import { accessLabels } from '../../../contracts/rc2.ts';
import type { Space } from '../../../contracts/rc2.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type {
  DisplayMode,
  LayoutPreset,
} from '../state/workbenchStore.ts';
import { SelectionPill } from '../theme/MotionShell.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';
import type { XiaoZResolvedForm } from './XiaoZCompanion.tsx';

function formatScope(scope: Scope, spaces: Space[]): string {
  if (scope.kind === 'free') return '自由对话';
  const matched = spaces.find((sp) => sp.kind === scope.kind && sp.id === scope.id);
  const name = matched?.name ?? scope.id;
  switch (scope.kind) {
    case 'domain':
      return `领域 · ${name}`;
    case 'project':
      return `项目 · ${name}`;
    case 'course':
      return `课程 · ${name}`;
  }
}

const ACCESS_META: Record<Access, { label: string; desc: string }> = {
  read: { label: '仅阅读', desc: accessLabels.read },
  autonomous: { label: '自主权限', desc: accessLabels.autonomous },
  full: { label: '完全访问', desc: accessLabels.full },
};

const LAYOUT_PRESETS: { id: LayoutPreset; label: string }[] = [
  { id: 'balanced', label: '均衡' },
  { id: 'reading', label: '专注阅读' },
  { id: 'discussion', label: '侧重讨论' },
];

export interface TopBarProps {
  xiaoZForm?: XiaoZResolvedForm;
  isReadingDense?: boolean;
}

export function TopBar({ xiaoZForm = 'full', isReadingDense = false }: TopBarProps = {}) {
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useWorkbenchStore((s) => s.toggleSidebar);
  const scope = useWorkbenchStore((s) => s.scope);
  const spaces = useWorkbenchStore((s) => s.spaces);
  const workspaceSaveStatus = useWorkbenchStore((s) => s.workspaceSaveStatus);
  const workspaceSaveError = useWorkbenchStore((s) => s.workspaceSaveError);
  const flushWorkspaceSave = useWorkbenchStore((s) => s.flushWorkspaceSave);
  const source = useWorkbenchStore((s) => s.source);
  const currentPage = useWorkbenchStore((s) => s.currentPage);
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const setDisplayMode = useWorkbenchStore((s) => s.setDisplayMode);
  const access = useWorkbenchStore((s) => s.access);
  const requestAccess = useWorkbenchStore((s) => s.requestAccess);
  const layoutPreset = useWorkbenchStore((s) => s.layoutPreset);
  const applyLayoutPreset = useWorkbenchStore((s) => s.applyLayoutPreset);
  const xiaoZMode = useWorkbenchStore((s) => s.xiaoZMode);
  const setXiaoZMode = useWorkbenchStore((s) => s.setXiaoZMode);
  const readingCompanionForm = useWorkbenchStore((s) => s.readingCompanionForm);
  const setReadingCompanionForm = useWorkbenchStore((s) => s.setReadingCompanionForm);
  const returnBookmark = useWorkbenchStore((s) => s.returnBookmark);
  const returnToBookmark = useWorkbenchStore((s) => s.returnToBookmark);
  const host = useWorkbenchStore((s) => s.host);
  const researchSnapshot = useWorkbenchStore((s) => s.researchSnapshot);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);
  const dialecticaItems = useWorkbenchStore((s) => s.dialecticaItems);
  const localNotes = useWorkbenchStore((s) => s.localNotes);
  const searchResult = useWorkbenchStore((s) => s.searchResult);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);

  const [accessOpen, setAccessOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const hasWorkspacePane =
    !!source ||
    boardOrder.length > 0 ||
    dialecticaItems.length > 0 ||
    localNotes.length > 0 ||
    !!searchResult ||
    workspaceTab !== 'reader';

  const modes: { id: DisplayMode; label: string; icon: typeof LayoutGrid }[] = [
    { id: 'focus', label: '专注工作台', icon: LayoutGrid },
    { id: 'immersive', label: '沉浸课堂', icon: Sparkles },
    { id: 'research', label: '纯研究', icon: FlaskConical },
  ];

  const cycleXiaoZ = () => {
    if (xiaoZMode === 'hidden') {
      setXiaoZMode('floating');
      return;
    }
    if (isReadingDense) {
      if (xiaoZForm === 'half') {
        setReadingCompanionForm('avatar');
      } else {
        const canFloatHalf =
          typeof window !== 'undefined' && window.innerWidth > 1080 && window.innerHeight > 660;
        if (canFloatHalf && readingCompanionForm === 'avatar') {
          if (xiaoZMode === 'docked') setXiaoZMode('floating');
          setReadingCompanionForm('half');
        } else {
          setXiaoZMode('hidden');
        }
      }
      return;
    }
    if (xiaoZMode === 'floating') setXiaoZMode('docked');
    else if (xiaoZMode === 'docked') setXiaoZMode('hidden');
    else setXiaoZMode('floating');
  };

  return (
    <header className="px-topbar">
      <div className="px-topbar__left">
        {!sidebarCollapsed && (
          <button type="button" className="px-icon-btn" aria-label="收起导航栏" title="收起导航栏" onClick={toggleSidebar}>
            <PanelLeft size={16} />
          </button>
        )}
        {sidebarCollapsed && (
          <img
            src="./brand/B.svg"
            alt="Parallax · 视差"
            data-brand-dock="topbar"
            style={{ width: 22, height: 22, flex: 'none' }}
          />
        )}

        <div className="px-scope-crumb">
          <span className="px-scope-crumb__tag">{formatScope(scope, spaces)}</span>
          {source && (
            <span className="px-scope-crumb__title">
              {source.title} · 第 {currentPage} 页
            </span>
          )}
          {workspaceSaveStatus === 'error' && (
            <button
              type="button"
              className="px-btn px-btn--danger"
              style={{ fontSize: 11, padding: '2px 8px' }}
              title={workspaceSaveError ?? '工作区状态保存失败，点击重试'}
              onClick={() => void flushWorkspaceSave()}
            >
              保存失败 · 重试
            </button>
          )}
          {workspaceSaveStatus === 'saving' && (
            <span style={{ fontSize: 11, color: 'var(--color-ink-muted)' }}>同步中…</span>
          )}
        </div>

        {returnBookmark && (
          <button
            type="button"
            className="px-icon-btn px-icon-btn--accent"
            onClick={() => void returnToBookmark()}
          >
            <ArrowLeft size={14} />
            <span>回到第 {returnBookmark.page} 页</span>
          </button>
        )}
      </div>

      <div className="px-topbar__center">
        <div className="px-segmented" role="group" aria-label="显示形态">
          {modes.map((m) => {
            const Icon = m.icon;
            const active = displayMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className="px-segmented__btn"
                aria-pressed={active}
                onClick={() => setDisplayMode(m.id)}
              >
                {active && <SelectionPill layoutId="px-display-mode-pill" />}
                <Icon size={13} />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-topbar__right">
        {hasWorkspacePane && (
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="px-icon-btn"
              aria-label="分栏布局预设"
              aria-expanded={layoutOpen}
              onClick={() => {
                setLayoutOpen((v) => !v);
                setAccessOpen(false);
              }}
              title="调整工作区与讨论分栏比例"
            >
              <Columns2 size={14} />
              <span className="px-topbar__btn-label">
                {LAYOUT_PRESETS.find((p) => p.id === layoutPreset)?.label ?? '布局'}
              </span>
            </button>

            {layoutOpen && (
              <div className="px-popover" style={{ width: 200 }} aria-label="布局预设列表">
                <div className="px-popover__title">工作区与讨论比例</div>
                {LAYOUT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="px-access-option"
                    aria-checked={layoutPreset === p.id}
                    onClick={() => {
                      applyLayoutPreset(p.id);
                      setLayoutOpen(false);
                    }}
                  >
                    <strong>
                      {p.label} {layoutPreset === p.id ? '· 当前' : ''}
                    </strong>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {displayMode === 'focus' && (
          <button
            type="button"
            className="px-icon-btn"
            aria-pressed={xiaoZForm === 'full' || xiaoZForm === 'half'}
            aria-label={
              xiaoZMode === 'hidden'
                ? '小Z 已隐'
                : xiaoZForm === 'half'
                  ? '小Z 半身'
                  : xiaoZForm === 'avatar'
                    ? isReadingDense
                      ? '静读头像'
                      : '头像模式'
                    : '小Z'
            }
            onClick={cycleXiaoZ}
            title={
              xiaoZMode === 'hidden'
                ? '小Z 已隐藏（点击恢复）'
                : xiaoZForm === 'half'
                  ? '小Z 紧凑半身伴读中（点击收起为头像）'
                  : xiaoZForm === 'avatar'
                    ? isReadingDense
                      ? '阅读场景已优先收起为头像（宽屏下可点击展开紧凑半身）'
                      : '小Z 头像模式（点击切换形态或隐藏）'
                    : '小Z 全身伴读中（点击收起至侧栏头像）'
            }
          >
            {xiaoZMode === 'hidden' ? (
              <EyeOff size={14} />
            ) : (
              <span className="px-topbar__avatar">
                <XiaoZAvatar framing="avatar" emotion="neutral" />
              </span>
            )}
            <span className="px-topbar__btn-label">
              {xiaoZMode === 'hidden'
                ? '小Z 已隐'
                : xiaoZForm === 'half'
                  ? '小Z 半身'
                  : xiaoZForm === 'avatar'
                    ? isReadingDense
                      ? '静读头像'
                      : '头像模式'
                    : '小Z'}
            </span>
          </button>
        )}

        {host.research &&
          researchSnapshot?.tasks.some((t) => t.status === 'waiting' || t.status === 'running') && (
            <button
              type="button"
              className="px-icon-btn px-icon-btn--accent"
              onClick={() => setWorkspaceTab('research')}
              title="有研究任务等待确认或正在进行"
            >
              <ShieldAlert size={14} />
              <span>
                {researchSnapshot.tasks.some((t) => t.status === 'waiting') ? '待批准操作' : '研究运行中'}
              </span>
            </button>
          )}

        <div className="px-access-wrap">
          <button
            type="button"
            className="px-access-btn"
            data-access={access}
            aria-expanded={accessOpen}
            aria-haspopup="menu"
            onClick={() => {
              setAccessOpen((v) => !v);
              setLayoutOpen(false);
            }}
            title={ACCESS_META[access].desc}
          >
            {access === 'read' && <Eye size={13} />}
            {access === 'autonomous' && <ShieldCheck size={13} />}
            {access === 'full' && <ShieldAlert size={13} />}
            <span>{ACCESS_META[access].label}</span>
          </button>

          {access === 'full' && (
            <button
              type="button"
              className="px-access-revoke"
              onClick={() => void requestAccess('autonomous')}
              title="一键收回完全访问权限"
            >
              收回权限
            </button>
          )}

          {accessOpen && (
            <div className="px-popover" role="menu" aria-label="权限设置">
              <div className="px-popover__title">当前授权范围</div>
              {(['read', 'autonomous', 'full'] as Access[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  role="menuitemradio"
                  aria-checked={access === level}
                  className="px-access-option"
                  onClick={() => {
                    void requestAccess(level);
                    setAccessOpen(false);
                  }}
                >
                  <strong>
                    {ACCESS_META[level].label} {access === level ? '· 当前' : ''}
                  </strong>
                  <span>{ACCESS_META[level].desc}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
