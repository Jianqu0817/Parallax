import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  Columns2,
  Eye,
  EyeOff,
  FlaskConical,
  Info,
  LayoutGrid,
  Monitor,
  Moon,
  Palette,
  PanelLeft,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Access, Scope } from '../../../contracts/v0.ts';
import { accessLabels } from '../../../contracts/rc2.ts';
import type { Space } from '../../../contracts/rc2.ts';
import { BRAND_MOTTO } from '../brand/brandData.ts';
import type { DemoFaultMode } from '../host/demoHost.ts';
import { useDemoController, useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type {
  DisplayMode,
  FontScaleId,
  LayoutPreset,
  PaletteId,
} from '../state/workbenchStore.ts';
import { SelectionPill } from '../theme/MotionShell.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';
import { ResetLearningDialog } from './ResetLearningDialog.tsx';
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

const PALETTES: { id: PaletteId; label: string }[] = [
  { id: 'clair', label: '澄明' },
  { id: 'ether', label: '以太' },
  { id: 'celadon', label: '月白' },
  { id: 'twilight', label: '暮星' },
];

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
  const setModelSettingsOpen = useWorkbenchStore((s) => s.setModelSettingsOpen);
  const source = useWorkbenchStore((s) => s.source);
  const currentPage = useWorkbenchStore((s) => s.currentPage);
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const setDisplayMode = useWorkbenchStore((s) => s.setDisplayMode);
  const access = useWorkbenchStore((s) => s.access);
  const requestAccess = useWorkbenchStore((s) => s.requestAccess);
  const theme = useWorkbenchStore((s) => s.theme);
  const setTheme = useWorkbenchStore((s) => s.setTheme);
  const palette = useWorkbenchStore((s) => s.palette);
  const setPalette = useWorkbenchStore((s) => s.setPalette);
  const fontScale = useWorkbenchStore((s) => s.fontScale);
  const setFontScale = useWorkbenchStore((s) => s.setFontScale);
  const reducedMotion = useWorkbenchStore((s) => s.reducedMotion);
  const setReducedMotion = useWorkbenchStore((s) => s.setReducedMotion);
  const soundEnabled = useWorkbenchStore((s) => s.soundEnabled);
  const setSoundEnabled = useWorkbenchStore((s) => s.setSoundEnabled);
  const splashEnabled = useWorkbenchStore((s) => s.splashEnabled);
  const setSplashEnabled = useWorkbenchStore((s) => s.setSplashEnabled);
  const replaySplash = useWorkbenchStore((s) => s.replaySplash);
  const aboutOpen = useWorkbenchStore((s) => s.aboutOpen);
  const setAboutOpen = useWorkbenchStore((s) => s.setAboutOpen);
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
  const isDemoMode = useWorkbenchStore((s) => s.isDemoMode);
  const modelInfo = useWorkbenchStore((s) => s.modelInfo);
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);
  const dialecticaItems = useWorkbenchStore((s) => s.dialecticaItems);
  const localNotes = useWorkbenchStore((s) => s.localNotes);
  const searchResult = useWorkbenchStore((s) => s.searchResult);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const demo = useDemoController();

  const [accessOpen, setAccessOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [faultMode, setFaultMode] = useState<DemoFaultMode>(() => demo?.getFaultMode() ?? 'none');
  const [pickMode, setPickMode] = useState<'demo-paper' | 'queue-notes' | 'broken-paper' | 'cancel'>(
    () => demo?.getPickMode() ?? 'demo-paper',
  );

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
        <button
          type="button"
          className="px-icon-btn"
          aria-label={sidebarCollapsed ? '展开导航栏' : '收起导航栏'}
          title={sidebarCollapsed ? '展开导航栏' : '收起导航栏'}
          onClick={toggleSidebar}
        >
          <PanelLeft size={16} />
        </button>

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
                setSettingsOpen(false);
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
              setSettingsOpen(false);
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

        {(modelInfo?.displayName || isDemoMode || host.getModelSettings || host.saveModelSettings) && (
          <button
            type="button"
            className="px-model-badge"
            title={
              host.getModelSettings || host.saveModelSettings
                ? '点击配置模型与密钥'
                : '当前对话模型'
            }
            onClick={() => {
              if (host.getModelSettings || host.saveModelSettings) {
                setModelSettingsOpen(true);
              }
            }}
            style={{
              cursor: host.getModelSettings || host.saveModelSettings ? 'pointer' : 'default',
            }}
          >
            <Monitor size={13} />
            <span>
              {isDemoMode && modelInfo?.displayName?.includes('演示宿主')
                ? '示范模型'
                : modelInfo?.displayName || '配置模型'}
            </span>
          </button>
        )}

        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="px-icon-btn"
            aria-label="外观与偏好"
            title="外观与偏好"
            aria-expanded={settingsOpen}
            onClick={() => {
              setSettingsOpen((v) => !v);
              setAccessOpen(false);
              setLayoutOpen(false);
            }}
          >
            <Palette size={15} />
          </button>

          {settingsOpen && (
            <div className="px-popover" aria-label="外观设置面板"
              style={{ maxHeight: 'calc(100dvh - 78px)', overflowY: 'auto' }}>
              <div className="px-popover__title">明暗模式</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`px-btn ${theme === 'light' ? 'px-btn--primary' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setTheme('light')}
                >
                  <Sun size={13} />
                  <span>澄明浅色</span>
                </button>
                <button
                  type="button"
                  className={`px-btn ${theme === 'dark' ? 'px-btn--primary' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setTheme('dark')}
                >
                  <Moon size={13} />
                  <span>深海夜色</span>
                </button>
              </div>

              <div className="px-popover__title">主题色板</div>
              <div className="stage-palettes" style={{ flexWrap: 'wrap' }}>
                {PALETTES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-palette={p.id}
                    aria-pressed={palette === p.id}
                    onClick={() => setPalette(p.id)}
                  >
                    <i>{palette === p.id && <Check size={10} />}</i>
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>

              <div className="px-popover__title">字号</div>
              <div style={{ display: 'flex', gap: 6 }}>
                {(
                  [
                    { id: 'sm', label: '紧凑' },
                    { id: 'md', label: '标准' },
                    { id: 'lg', label: '舒展' },
                  ] as { id: FontScaleId; label: string }[]
                ).map((fs) => (
                  <button
                    key={fs.id}
                    type="button"
                    className={`px-btn ${fontScale === fs.id ? 'px-btn--primary' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setFontScale(fs.id)}
                  >
                    {fs.label}
                  </button>
                ))}
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                <span>减少动态效果</span>
                <input
                  type="checkbox"
                  checked={reducedMotion}
                  onChange={(e) => setReducedMotion(e.target.checked)}
                />
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  {soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
                  <span>启动与任务完成音</span>
                </span>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                />
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                <span>启动品牌动画</span>
                <input
                  type="checkbox"
                  checked={splashEnabled}
                  onChange={(e) => setSplashEnabled(e.target.checked)}
                />
              </label>

              <div style={{ display: 'flex', gap: 6 }}>
                {(host.getModelSettings || host.saveModelSettings) && (
                  <button
                    type="button"
                    className="px-btn"
                    style={{ flex: 1 }}
                    onClick={() => {
                      setSettingsOpen(false);
                      setModelSettingsOpen(true);
                    }}
                  >
                    <Monitor size={13} />
                    <span>模型配置</span>
                  </button>
                )}
                <button
                  type="button"
                  className="px-btn"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setSettingsOpen(false);
                    setAboutOpen(true);
                  }}
                >
                  <Info size={13} />
                  <span>关于 Parallax</span>
                </button>
              </div>

              {host.resetLearningData && (
                <button type="button" className="px-btn" aria-haspopup="dialog"
                  style={{ color: 'var(--color-danger)' }}
                  onClick={() => {
                    setSettingsOpen(false);
                    setResetOpen(true);
                  }}>
                  清空学习记录
                </button>
              )}

              {isDemoMode && demo && (
                <>
                  <div className="px-popover__title" style={{ marginTop: 4 }}>
                    <Shield size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                    演示场景模拟
                  </div>
                  <select
                    aria-label="演示异常状态"
                    className="px-select"
                    value={faultMode}
                    onChange={(e) => {
                      const next = e.target.value as DemoFaultMode;
                      setFaultMode(next);
                      demo.setFaultMode(next);
                    }}
                  >
                    <option value="none">正常流程</option>
                    <option value="approval">下次提问触发授权审批</option>
                    <option value="tool_failure">下次提问模拟工具执行失败</option>
                    <option value="source_unavailable">模拟资料不可用</option>
                    <option value="deny_elevation">模拟拒绝提权为完全访问</option>
                  </select>

                  <select
                    aria-label="演示资料选择"
                    className="px-select"
                    value={pickMode}
                    onChange={(e) => {
                      const next = e.target.value as typeof pickMode;
                      setPickMode(next);
                      demo.setPickMode(next);
                    }}
                  >
                    <option value="demo-paper">打开示例论文（5页）</option>
                    <option value="queue-notes">打开排队论短记（2页）</option>
                    <option value="broken-paper">打开损坏不可读资料</option>
                    <option value="cancel">取消选择资料</option>
                  </select>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {resetOpen && host.resetLearningData && createPortal(
        <ResetLearningDialog reset={() => host.resetLearningData!()} close={() => setResetOpen(false)} />,
        document.body,
      )}

      {aboutOpen && (
        <div
          className="px-modal-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="关于 Parallax"
          onClick={() => setAboutOpen(false)}
        >
          <div className="px-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src="./brand/B.svg" alt="Parallax" width={36} height={36} />
                <div>
                  <strong style={{ fontSize: 16 }}>Parallax · 视差</strong>
                  <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                    私人知识与思考工作室 · Clair
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="px-icon-btn"
                aria-label="关闭关于弹窗"
                onClick={() => setAboutOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <blockquote
              style={{
                margin: 0,
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--clair-chrome)',
                borderLeft: '3px solid var(--color-accent-ink)',
                fontFamily: 'var(--font-reading)',
                fontSize: 14.5,
                lineHeight: 1.75,
              }}
            >
              {BRAND_MOTTO.split('——')[0]}——
              <br />
              {BRAND_MOTTO.split('——')[1]}
            </blockquote>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="px-btn"
                onClick={() => {
                  setAboutOpen(false);
                  replaySplash('full');
                }}
              >
                重温开场动画
              </button>
              <button
                type="button"
                className="px-btn px-btn--primary"
                onClick={() => setAboutOpen(false)}
              >
                返回工作台
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
