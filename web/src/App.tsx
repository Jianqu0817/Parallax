import { useEffect, useMemo, useState, type CSSProperties } from 'react';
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
import { DraftPanels } from './components/DraftPanels.tsx';
import { FirstLaunchGuide } from './components/FirstLaunchGuide.tsx';
import { ImmersiveStage } from './components/ImmersiveStage.tsx';
import { SettingsCenter } from './components/SettingsCenter.tsx';
import { PaperReader } from './components/PaperReader.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { XiaoZCompanion, type XiaoZResolvedForm } from './components/XiaoZCompanion.tsx';
import { useWorkbenchStore } from './state/WorkbenchContext.tsx';
import type { WorkspaceTab } from './state/workbenchStore.ts';
import { loadPreferences } from './state/preferences.ts';
import { documentCount, tabAvailable, workspaceLabels, workspacePanel } from './state/workbenchView.ts';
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
  const effectiveWorkspaceTab = useWorkbenchStore(workspacePanel);
  const source = useWorkbenchStore((s) => s.source);
  const secondarySource = useWorkbenchStore((s) => s.secondarySource);
  const turns = useWorkbenchStore((s) => s.turns);
  const boundSources = useWorkbenchStore((s) => s.boundSources);
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);
  const dialecticaItems = useWorkbenchStore((s) => s.dialecticaItems);
  const localNotes = useWorkbenchStore((s) => s.localNotes);
  const libraryDocs = useWorkbenchStore((s) => s.libraryDocs);
  const accessNotice = useWorkbenchStore((s) => s.accessNotice);
  const openError = useWorkbenchStore((s) => s.openError);

  const dismissSplash = useWorkbenchStore((s) => s.dismissSplash);
  const setSplitRatio = useWorkbenchStore((s) => s.setSplitRatio);
  const setWorkspaceTab = useWorkbenchStore((s) => s.setWorkspaceTab);
  const setSidebarCollapsed = useWorkbenchStore((s) => s.setSidebarCollapsed);
  const clearAccessNotice = useWorkbenchStore((s) => s.clearAccessNotice);
  const pickAndOpenSource = useWorkbenchStore((s) => s.pickAndOpenSource);
  const openKnownSource = useWorkbenchStore((s) => s.openKnownSource);

  // Capture this before dismissSplash records first launch. Replaying the
  // brand animation, changing conversations or switching modes cannot reset it.
  const [showGuide, setShowGuide] = useState(() => !loadPreferences().hasSeenFirstLaunch);
  const librarySize = useMemo(() => documentCount(libraryDocs), [libraryDocs]);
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

  const tabs: { id: WorkspaceTab; icon: typeof BookOpen; count?: number }[] = [
    { id: 'library', icon: Layers, count: librarySize },
    { id: 'reader', icon: BookOpen },
    { id: 'roadmap', icon: RouteIcon },
    { id: 'research', icon: FlaskConical },
    { id: 'memory', icon: History },
    { id: 'board', icon: Presentation, count: boardOrder.length },
    { id: 'dialectica', icon: Scale, count: dialecticaItems.length },
    { id: 'notes', icon: NotebookPen, count: localNotes.length },
  ];

  const showWorkspacePane = effectiveWorkspaceTab !== null;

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
                        {tabs.filter(tab => tabAvailable(host, tab.id)).map((tab) => {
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
                              <span>{workspaceLabels[tab.id]}</span>
                              {tab.count ? <span className="px-tab-badge">{tab.count}</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <DraftPanels tab={effectiveWorkspaceTab} />
                    {effectiveWorkspaceTab === 'reader' && <PaperReader />}
                    {effectiveWorkspaceTab === 'board' && <BlackboardPanel />}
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
      {!splashActive && showGuide && <FirstLaunchGuide onDismiss={() => setShowGuide(false)} />}
      <SettingsCenter />
    </MotionShell></VoiceProvider>
  );
}
