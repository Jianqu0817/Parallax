import { useEffect, useState, type CSSProperties } from 'react';
import {
  BookOpen,
  FileText,
  FlaskConical,
  History,
  Layers,
  NotebookPen,
  Presentation,
  Route as RouteIcon,
  Scale,
  X,
} from 'lucide-react';
import { BlackboardPanel } from './components/BlackboardPanel.tsx';
import { BrandSplash } from './components/BrandSplash.tsx';
import { Composer } from './components/Composer.tsx';
import { ConversationPanel } from './components/ConversationPanel.tsx';
import { DialecticaPanel } from './components/DialecticaPanel.tsx';
import { ImmersiveStage } from './components/ImmersiveStage.tsx';
import { LibraryPanel } from './components/LibraryPanel.tsx';
import { MemoryPanel } from './components/MemoryPanel.tsx';
import { SettingsCenter } from './components/SettingsCenter.tsx';
import { NotesPanel } from './components/NotesPanel.tsx';
import { PaperReader } from './components/PaperReader.tsx';
import { ResearchPanel } from './components/ResearchPanel.tsx';
import { RoadmapPanel } from './components/RoadmapPanel.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { XiaoZCompanion, type XiaoZResolvedForm } from './components/XiaoZCompanion.tsx';
import { useWorkbenchStore } from './state/WorkbenchContext.tsx';
import type { WorkspaceTab } from './state/workbenchStore.ts';
import { VoiceProvider } from './voice/VoiceControls.tsx';
import { MotionShell } from './theme/MotionShell.tsx';
import './theme/tokens.css';
import './theme/stage-palette.css';
import './theme/workbench.css';
import './theme/immersive.css';
import './theme/lens.css';

export function App() {
  const host = useWorkbenchStore((s) => s.host);
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const theme = useWorkbenchStore((s) => s.theme);
  const palette = useWorkbenchStore((s) => s.palette);
  const fontScale = useWorkbenchStore((s) => s.fontScale);
  const reducedMotion = useWorkbenchStore((s) => s.reducedMotion);
  const splashActive = useWorkbenchStore((s) => s.splashActive);
  const splashMode = useWorkbenchStore((s) => s.splashMode);
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);
  const splitRatio = useWorkbenchStore((s) => s.splitRatio);
  const layoutPreset = useWorkbenchStore((s) => s.layoutPreset);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const source = useWorkbenchStore((s) => s.source);
  const secondarySource = useWorkbenchStore((s) => s.secondarySource);
  const turns = useWorkbenchStore((s) => s.turns);
  const boundSources = useWorkbenchStore((s) => s.boundSources);
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);
  const dialecticaItems = useWorkbenchStore((s) => s.dialecticaItems);
  const localNotes = useWorkbenchStore((s) => s.localNotes);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const searchResult = useWorkbenchStore((s) => s.searchResult);
  const accessNotice = useWorkbenchStore((s) => s.accessNotice);
  const openError = useWorkbenchStore((s) => s.openError);

  const dismissSplash = useWorkbenchStore((s) => s.dismissSplash);
  const setSplitRatio = useWorkbenchStore((s) => s.setSplitRatio);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const setSidebarCollapsed = useWorkbenchStore((s) => s.setSidebarCollapsed);
  const clearAccessNotice = useWorkbenchStore((s) => s.clearAccessNotice);
  const pickAndOpenSource = useWorkbenchStore((s) => s.pickAndOpenSource);
  const openKnownSource = useWorkbenchStore((s) => s.openKnownSource);

  const [xiaoZFloating, setXiaoZFloating] = useState(false);
  const [xiaoZForm, setXiaoZForm] = useState<XiaoZResolvedForm>('full');

  // Auto-collapse sidebar on narrow viewports (<= 960px, including 1366x768 @ 125% scaling)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 960px)');
    const sync = () => {
      if (mq.matches) {
        setSidebarCollapsed(true);
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [setSidebarCollapsed]);

  // Sync theme, palette, font scale, desktop host Mica flag, and reduced motion onto <html>
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.palette = palette;
    root.dataset.fontScale = fontScale;
    if (typeof window !== 'undefined' && 'parallax' in window) {
      root.dataset.desktopHost = 'true';
    } else {
      delete root.dataset.desktopHost;
    }
    if (reducedMotion) {
      root.dataset.reducedMotion = 'true';
    } else {
      delete root.dataset.reducedMotion;
    }
  }, [theme, palette, fontScale, reducedMotion]);

  const tabs: { id: WorkspaceTab; label: string; icon: typeof BookOpen; count?: number }[] = [
    ...(host.library
      ? [{ id: 'library' as const, label: '资料库', icon: Layers, count: libraryDocs.length || undefined }]
      : []),
    { id: 'reader', label: '原文阅读', icon: BookOpen },
    ...(host.route ? [{ id: 'roadmap' as const, label: '路线·认知', icon: RouteIcon }] : []),
    ...(host.research ? [{ id: 'research' as const, label: '问题·研究', icon: FlaskConical }] : []),
    ...(host.memory ? [{ id: 'memory' as const, label: '记忆中心', icon: History }] : []),
    { id: 'board', label: '白板', icon: Presentation, count: boardOrder.length || undefined },
    { id: 'dialectica', label: '辨析', icon: Scale, count: dialecticaItems.length || undefined },
    { id: 'notes', label: '手稿笔记', icon: NotebookPen, count: localNotes.length || undefined },
  ];

  const effectiveWorkspaceTab: WorkspaceTab = tabs.some((t) => t.id === workspaceTab)
    ? workspaceTab
    : 'reader';

  const showWorkspacePane =
    !!source ||
    boardOrder.length > 0 ||
    dialecticaItems.length > 0 ||
    localNotes.length > 0 ||
    !!searchResult ||
    effectiveWorkspaceTab !== 'reader';

  const isReadingDense =
    effectiveWorkspaceTab === 'notes' ||
    layoutPreset === 'reading' ||
    (effectiveWorkspaceTab === 'reader' && (!!source || !!secondarySource));

  const isCenteredHome = turns.length === 0 && !showWorkspacePane;
  const resumeDoc = boundSources[0] ?? libraryDocs.find((d) => d.stage !== 'failed') ?? null;

  const startSplitResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = e.currentTarget.parentElement;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const isStacked = window.innerWidth <= 960;
    const onMove = (moveEvent: PointerEvent) => {
      if (isStacked) return;
      if (rect.width <= 0) return;
      const ratio = (moveEvent.clientX - rect.left) / rect.width;
      setSplitRatio(ratio);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <VoiceProvider><MotionShell reducedMotion={reducedMotion}>
      {splashActive && splashMode && (
        <BrandSplash mode={splashMode} onComplete={dismissSplash} />
      )}

      {displayMode === 'immersive' ? (
        <ImmersiveStage />
      ) : (
        <div
          className="px-shell"
          data-display-mode={displayMode}
          data-xiaoz-form={displayMode === 'research' ? 'hidden' : xiaoZForm}
          data-sidebar-collapsed={sidebarCollapsed ? 'true' : undefined}
        >
          <Sidebar xiaoZForm={xiaoZForm} isReadingDense={isReadingDense} />
          {!sidebarCollapsed && (
            <div
              className="px-sidebar-scrim"
              aria-hidden="true"
              onClick={() => setSidebarCollapsed(true)}
            />
          )}
          <TopBar xiaoZForm={xiaoZForm} isReadingDense={isReadingDense} />

          <main className="px-main-island">
            {(accessNotice || openError) && (
              <div className="px-banner" role="status">
                <span>{openError || accessNotice}</span>
                {accessNotice && !openError && (
                  <button
                    type="button"
                    aria-label="关闭提示"
                    onClick={clearAccessNotice}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}

            <div
              className="px-workbench-body"
              data-has-source={showWorkspacePane ? 'true' : 'false'}
              style={{ '--split-left': `${Math.round(splitRatio * 100)}%` } as CSSProperties}
            >
              {showWorkspacePane && (
                <>
                  <section className="px-workspace-pane" aria-label="阅读与研究工作区">
                    <div className="px-workspace-tabs">
                      <div className="px-workspace-tabs__list" role="tablist">
                        {tabs.map((tab) => {
                          const Icon = tab.icon;
                          const active = effectiveWorkspaceTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              className="px-tab-btn"
                              onClick={() => setWorkspaceTab(tab.id)}
                            >
                              <Icon size={14} />
                              <span>{tab.label}</span>
                              {tab.count ? <span className="px-tab-badge">{tab.count}</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {effectiveWorkspaceTab === 'library' && host.library && <LibraryPanel />}
                    {effectiveWorkspaceTab === 'reader' && <PaperReader />}
                    {effectiveWorkspaceTab === 'roadmap' && host.route && <RoadmapPanel />}
                    {effectiveWorkspaceTab === 'research' && host.research && <ResearchPanel />}
                    {effectiveWorkspaceTab === 'memory' && host.memory && <MemoryPanel />}
                    {effectiveWorkspaceTab === 'board' && <BlackboardPanel />}
                    {effectiveWorkspaceTab === 'dialectica' && <DialecticaPanel />}
                    {effectiveWorkspaceTab === 'notes' && <NotesPanel />}
                  </section>

                  <div
                    className="px-resizer"
                    role="separator"
                    aria-orientation="vertical"
                    title="拖动调整工作区与对话分栏比例"
                    onPointerDown={startSplitResize}
                  />
                </>
              )}

              <section
                className={`px-chat-pane ${isCenteredHome ? 'px-chat-pane--home' : ''}`}
                data-xiaoz-floating={xiaoZFloating ? 'true' : undefined}
                aria-label="对话与思考"
              >
                {isCenteredHome && <span className="lens-reflection" aria-hidden="true" />}
                <ConversationPanel />
                <Composer />
                {isCenteredHome && (
                  <div className="px-home-stage__actions">
                    <button
                      type="button"
                      className="px-btn"
                      onClick={() => void pickAndOpenSource(1)}
                    >
                      <FileText size={13} />
                      <span>打开学习资料</span>
                    </button>
                    {resumeDoc && (
                      <button
                        type="button"
                        className="px-btn"
                        onClick={() => void openKnownSource(resumeDoc)}
                      >
                        <BookOpen size={13} />
                        <span>继续阅读《{resumeDoc.title}》</span>
                      </button>
                    )}
                  </div>
                )}
              </section>
            </div>
          </main>

          <XiaoZCompanion
            showWorkspacePane={showWorkspacePane}
            isReadingDense={isReadingDense}
            onFloatingChange={setXiaoZFloating}
            onFormChange={setXiaoZForm}
          />
        </div>
      )}
      <SettingsCenter />
    </MotionShell></VoiceProvider>
  );
}
