import { SettingsButton } from './SettingsButton.tsx';
import { ReadAloud, useClassroomVoice } from '../voice/VoiceControls.tsx';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { accessLabels } from '../../../contracts/rc2.ts';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FlaskConical,
  History,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Presentation,
  Route as RouteIcon,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import type { ImmersiveTab } from '../state/workbenchStore.ts';
import { BlackboardPanel } from './BlackboardPanel.tsx';
import { BrandSpinner } from './BrandSpinner.tsx';
import { ClassroomHistory } from './ClassroomHistory.tsx';
import { dialogueBeats } from './dialogueBeats.ts';
import { ConversationPanel } from './ConversationPanel.tsx';
import { DiscussionButton } from './DiscussionButton.tsx';
import { DialecticaPanel } from './DialecticaPanel.tsx';
import { LibraryPanel } from './LibraryPanel.tsx';
import { MarkdownText } from './MarkdownText.tsx';
import { MemoryPanel } from './MemoryPanel.tsx';
import { PaperReader } from './PaperReader.tsx';
import { ResearchPanel } from './ResearchPanel.tsx';
import { RoadmapPanel } from './RoadmapPanel.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';
import { useXiaoZCue } from './useXiaoZCue.ts';
import { submitTextarea } from './shortcuts.ts';

export function ImmersiveStage() {
  const host = useWorkbenchStore((s) => s.host);
  const source = useWorkbenchStore((s) => s.source);
  const currentPage = useWorkbenchStore((s) => s.currentPage);
  const turns = useWorkbenchStore((s) => s.turns);
  const activeTurnId = useWorkbenchStore((s) => s.activeTurnId);
  const disableAutoRetrieval = useWorkbenchStore((s) => s.disableAutoRetrieval);
  const setDisableAutoRetrieval = useWorkbenchStore((s) => s.setDisableAutoRetrieval);
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);
  const immersiveTab = useWorkbenchStore((s) => s.immersiveTab);
  const scene = useWorkbenchStore((s) => s.scene);
  const access = useWorkbenchStore((s) => s.access);
  const immersiveFraming = useWorkbenchStore((s) => s.immersiveFraming);
  const setImmersiveFraming = useWorkbenchStore((s) => s.setImmersiveFraming);
  const xiaoZMode = useWorkbenchStore((s) => s.xiaoZMode);
  const setXiaoZMode = useWorkbenchStore((s) => s.setXiaoZMode);
  const soloCleanView = useWorkbenchStore((s) => s.soloCleanView);
  const draftText = useWorkbenchStore((s) => s.draftText);
  const selectedAnchor = useWorkbenchStore((s) => s.selectedAnchor);
  const plainEnterSubmit = useWorkbenchStore((s) => s.plainEnterSubmit);

  const setDisplayMode = useWorkbenchStore((s) => s.setDisplayMode);
  const setImmersiveTab = useWorkbenchStore((s) => s.setImmersiveTab);
  const setSoloCleanView = useWorkbenchStore((s) => s.setSoloCleanView);
  const setDraftText = useWorkbenchStore((s) => s.setDraftText);
  const submitTurn = useWorkbenchStore((s) => s.submitTurn);
  const cancelActiveTurn = useWorkbenchStore((s) => s.cancelActiveTurn);
  const jumpToCitation = useWorkbenchStore((s) => s.jumpToCitation);
  const requestAccess = useWorkbenchStore((s) => s.requestAccess);

  const [deskWidthPct, setDeskWidthPct] = useState(64);
  const [history, setHistory] = useState<{ detail?: string; current?: string } | null>(null);
  const [hintSeen, setHintSeen] = useState(false);
  const [cursor, setCursor] = useState({ turnId: '', index: 0 });
  const [compactViewport, setCompactViewport] = useState(() =>
    typeof window !== 'undefined'
      ? window.innerWidth <= 960 || window.innerHeight <= 660
      : false,
  );

  const userHidden = xiaoZMode === 'hidden';
  const showCast = !userHidden && !compactViewport;
  const latestTurn = turns[turns.length - 1] ?? null;
  const cue = useXiaoZCue(latestTurn ?? undefined, activeTurnId);
  const compacting = latestTurn?.compacting && activeTurnId === latestTurn.turn.turnId;
  const waiting = latestTurn?.status === 'awaiting_approval' && activeTurnId === latestTurn.turn.turnId;
  const currentOperation = activeTurnId ? latestTurn?.activities.find((item) => item.state === 'running') : null;

  const turnId = latestTurn?.turn.turnId;
  const beats = useMemo(() => dialogueBeats(latestTurn?.text ?? '', !activeTurnId),
    [latestTurn?.text, activeTurnId]);
  const index = cursor.turnId === turnId ? Math.min(cursor.index, Math.max(0, beats.length - 1)) : 0;
  const beat = beats[index];
  const showText = !!beat && !waiting && !compacting && !currentOperation;
  const canAdvance = showText && index + 1 < beats.length;
  const line = showText && beat.complete && !beat.detail ? beat.text : undefined;
  const endedEarly = latestTurn?.status === 'failed' || latestTurn?.status === 'cancelled';
  useClassroomVoice(turnId, index, line, !!history || soloCleanView || endedEarly);
  const move = (step: number) => {
    if (turnId && showText && index + step >= 0 && index + step < beats.length) {
      setHintSeen(true);
      setCursor({ turnId, index: index + step });
    }
  };

  useEffect(() => {
    if (waiting) {
      setHistory(null);
      setSoloCleanView(false);
    }
  }, [waiting, setSoloCleanView]);

  useEffect(() => {
    const syncViewport = () => {
      setCompactViewport(window.innerWidth <= 960 || window.innerHeight <= 660);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (history || document.querySelector('.px-modal-scrim, dialog[open]')) return;
      const inInput =
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'INPUT' ||
        target?.tagName === 'SELECT';
      if (!inInput && !soloCleanView && !e.altKey && !e.ctrlKey && !e.metaKey &&
          !target?.closest('button, a, [contenteditable], [role="tab"], [role="slider"]') &&
          [' ', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
        e.preventDefault();
        if (!e.repeat) move(e.key === 'ArrowLeft' ? -1 : 1);
      } else if (e.key === 'Escape') {
        if (soloCleanView) {
          setSoloCleanView(false);
        }
      } else if (!inInput && (e.key === 'h' || e.key === 'H')) {
        setSoloCleanView(!soloCleanView);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [soloCleanView, setSoloCleanView, history, index, turnId, showText, beats.length]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startPct = deskWidthPct;
    const width = window.innerWidth || 1280;
    const onMove = (moveEvent: PointerEvent) => {
      const deltaPct = ((moveEvent.clientX - startX) / width) * 100;
      setDeskWidthPct(Math.max(42, Math.min(78, startPct + deltaPct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const tabs: { id: ImmersiveTab; label: string; icon: typeof Presentation }[] = [
    { id: 'board', label: '板书', icon: Presentation },
    { id: 'reader', label: '原文', icon: BookOpen },
    ...(host.library ? [{ id: 'library' as const, label: '资料库', icon: Layers }] : []),
    ...(host.route ? [{ id: 'roadmap' as const, label: '路线', icon: RouteIcon }] : []),
    ...(host.research ? [{ id: 'research' as const, label: '研究', icon: FlaskConical }] : []),
    ...(host.memory ? [{ id: 'memory' as const, label: '记忆', icon: History }] : []),
    { id: 'dialectica', label: '辨析', icon: Scale },
    { id: 'transcript', label: '对话', icon: LayoutGrid },
  ];

  const effectiveImmersiveTab: ImmersiveTab = tabs.some((t) => t.id === immersiveTab)
    ? immersiveTab
    : 'board';

  const avatarPointing =
    cue.emotion !== 'thinking' && boardOrder.length > 0 && effectiveImmersiveTab === 'board';

  const backdropUrl =
    scene === 'seminar_day'
      ? './assets/scenes/seminar_day.webp'
      : scene === 'study_warm'
        ? './assets/scenes/study_warm.webp'
        : undefined;

  return (
    <section
      className="galgame-stage vn-stage"
      data-scene={scene}
      data-scene-tone={scene === 'study_warm' ? 'evening' : 'daylight'}
      data-setting={scene === 'clean_white' ? 'clean' : 'illustrated'}
      data-cast={showCast ? 'true' : 'false'}
      data-framing={showCast ? immersiveFraming : userHidden ? 'hidden' : 'avatar'}
      data-solo={soloCleanView ? 'true' : undefined}
      style={{ '--vn-user-width': `${deskWidthPct}vw` } as CSSProperties}
      aria-label="沉浸式课堂"
      onClick={event => {
        if (!canAdvance || history || soloCleanView || !window.getSelection()?.isCollapsed) return;
        const target = event.target as Element;
        if (target.closest('button, input, textarea, a, select, form, nav, header, [role="separator"], .px-chalk-block')) return;
        if (target.closest('.stage-desk__panel') && !target.closest('.px-board-wrap') &&
            !target.matches('.stage-desk__panel')) return;
        move(1);
      }}
    >
      {!backdropUrl && <span className="lens-reflection" aria-hidden="true" />}
      {backdropUrl && (
        <div
          className="vn-stage__backdrop"
          style={{ backgroundImage: `url(${backdropUrl})` }}
          aria-hidden="true"
        />
      )}

      {soloCleanView && (
        <button
          type="button"
          className="vn-stage__solo-restore"
          aria-label="退出纯享视图"
          onClick={() => setSoloCleanView(false)}
        />
      )}

      {/* Top HUD */}
      {!soloCleanView && (
        <header className="vn-hud">
          <div className="vn-hud__group">
            <img
              src="./brand/B.svg"
              alt="Parallax"
              style={{ width: 20, height: 20, marginLeft: 4, marginRight: 4, flex: 'none' }}
            />
            <button
              type="button"
              className="vn-hud__button"
              onClick={() => setDisplayMode('focus')}
            >
              <LayoutGrid size={14} />
              <span>专注工作台</span>
            </button>

            <button
              type="button"
              className="vn-hud__button"
              onClick={() => setDisplayMode('research')}
            >
              <FlaskConical size={14} />
              <span>纯研究</span>
            </button>

            <div className="vn-hud__course">
              <span>{source ? `${source.title} · 第 ${currentPage} 页` : '沉浸课堂'}</span>
            </div>
          </div>

          <div className="vn-hud__group vn-hud__group--right">
            <button type="button" className="vn-hud__button vn-history-trigger" onClick={() => setHistory(beat?.detail ? { detail: beat.text } : { current: beat?.text })}>
              <History size={15} />全局浏览
            </button>
            <button
              type="button"
              className="vn-hud__button"
              aria-label={access === 'read' ? '仅阅读' : access === 'full' ? '完全访问 · 收回' : '自主权限'}
              data-access={access}
              onClick={() => void requestAccess(access === 'full' ? 'autonomous' : access)}
              title={accessLabels[access]}
            >
              {access === 'full' ? (
                <ShieldAlert size={14} />
              ) : access === 'read' ? (
                <Eye size={14} />
              ) : (
                <ShieldCheck size={14} />
              )}
              <span>
                {access === 'read' ? '仅阅读' : access === 'full' ? '完全访问 · 收回' : '自主权限'}
              </span>
            </button>

            {showCast && (
              <div className="vn-hud__segmented" role="group" aria-label="小Z 形象视角">
                <button
                  type="button"
                  className="vn-hud__button"
                  aria-pressed={immersiveFraming === 'half'}
                  onClick={() => setImmersiveFraming('half')}
                  title="半身动态立绘（默认，突出表情与上半身手势）"
                >
                  <ZoomIn size={13} />
                  <span>半身</span>
                </button>
                <button
                  type="button"
                  className="vn-hud__button"
                  aria-pressed={immersiveFraming === 'full'}
                  onClick={() => setImmersiveFraming('full')}
                  title="全身动态立绘"
                >
                  <ZoomOut size={13} />
                  <span>全身</span>
                </button>
              </div>
            )}

            <button
              type="button"
              className="vn-hud__button"
              aria-pressed={userHidden}
              onClick={() => setXiaoZMode(userHidden ? 'floating' : 'hidden')}
              title={userHidden ? '显示小Z' : '隐藏小Z'}
            >
              {userHidden ? <Eye size={14} /> : <EyeOff size={14} />}
              <span>{userHidden ? '显示小Z' : '隐藏小Z'}</span>
            </button>

            <button
              type="button"
              className="vn-hud__button"
              onClick={() => setSoloCleanView(true)}
              title="纯享画面（快捷键 H）"
            >
              <Maximize2 size={14} />
            </button>

          </div>
        </header>
      )}

      {/* Central Reading Desk */}
      {!soloCleanView && (
        <div className="stage-reading-desk">
          <nav className="stage-desk__toolbar" aria-label="课堂书桌视图切换">
            <div className="stage-desk__tabs" role="tablist">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = effectiveImmersiveTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setImmersiveTab(tab.id)}
                  >
                    <Icon size={16} />
                    <span>{tab.label}</span>
                    {tab.id === 'board' && boardOrder.length > 0 && (
                      <small style={{ fontSize: 10 }}>{boardOrder.length}</small>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="stage-desk__actions">
              <button
                type="button"
                onClick={() => setDeskWidthPct((w) => (w > 70 ? 64 : 74))}
                title="调整书桌宽度"
              >
                {deskWidthPct > 70 ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            </div>
          </nav>

          <div className="stage-desk__panel" role="tabpanel">
            {effectiveImmersiveTab === 'board' && <BlackboardPanel />}
            {effectiveImmersiveTab === 'reader' && <PaperReader />}
            {effectiveImmersiveTab === 'library' && host.library && <LibraryPanel />}
            {effectiveImmersiveTab === 'roadmap' && host.route && <RoadmapPanel />}
            {effectiveImmersiveTab === 'research' && host.research && <ResearchPanel />}
            {effectiveImmersiveTab === 'memory' && host.memory && <MemoryPanel />}
            {effectiveImmersiveTab === 'dialectica' && <DialecticaPanel />}
            {effectiveImmersiveTab === 'transcript' && <ConversationPanel />}
          </div>

          {showCast && (
            <div
              className="stage-desk__resize"
              role="separator"
              aria-orientation="vertical"
              title="左右拖动调整阅读区与小Z 比例"
              onPointerDown={startResize}
            />
          )}
        </div>
      )}

      {/* Right Standing Xiao Z */}
      {showCast && (
        <div className="vn-stage__cast" data-framing={immersiveFraming}>
          <XiaoZAvatar
            framing={immersiveFraming}
            {...cue}
            pose={avatarPointing ? 'point' : 'idle'}
            pointing={avatarPointing}
            closeup={immersiveFraming === 'half'}
          />
        </div>
      )}

      {/* Bottom Dialogue & Ask Dock */}
      {!soloCleanView && (
        <div className="vn-stage__dock" data-advance={canAdvance || undefined}>
          <div className="vn-dock__line-row" data-hint={canAdvance && !hintSeen || undefined}>
            <div className="vn-dock__meta">
              {!showCast && !userHidden && (
                <div className="vn-dock__avatar">
                  <XiaoZAvatar framing="avatar" emotion={cue.emotion} />
                </div>
              )}
              <span className="vn-dock__speaker">◆ 小Z</span>
              <span className="vn-dock__emotion">
                {waiting
                  ? '等待确认'
                  : activeTurnId
                    ? compacting ? '整理中' : currentOperation ? '操作中' : cue.speaking ? '讲解中' : '思考中'
                    : latestTurn?.status === 'cancelled'
                      ? '已中断'
                      : latestTurn?.status === 'failed'
                        ? '异常'
                        : source
                          ? `静读 · 第 ${currentPage} 页`
                          : '伴读'}
              </span>
            </div>

            <div className="vn-dock__speech" key={turnId + ':' + index}>
              {waiting && effectiveImmersiveTab === 'transcript' ? (
                <span>请在上方核对操作内容，选择允许或拒绝。</span>
              ) : waiting ? (
                <button type="button" className="px-btn px-btn--primary"
                  onClick={() => setImmersiveTab('transcript')}>查看并确认操作</button>
              ) : currentOperation && effectiveImmersiveTab === 'transcript' ? (
                <span>{currentOperation.label}</span>
              ) : currentOperation ? (
                <button type="button" className="px-cite-btn"
                  onClick={() => setImmersiveTab('transcript')}>{currentOperation.label} · 查看进度</button>
              ) : compacting ? (
                <BrandSpinner size={15} label="正在整理前文，原对话仍可回看" />
              ) : latestTurn ? (
                latestTurn.text ? (
                  beat?.detail ? (
                    <button type="button" className="px-cite-btn" onClick={() => setHistory({ detail: beat.text })}>
                      <BookOpen size={16} />在全局浏览中查看{beat.detail}
                    </button>
                  ) : <MarkdownText source={beat?.text ?? ''} inline />
                ) : activeTurnId ? (
                  <BrandSpinner size={15} label="正在梳理回答…" />
                ) : latestTurn.endReason
              ) : (
                <span>
                  {source
                    ? `正在安静阅读《${source.title}》第 ${currentPage} 页。划选段落或在下方提问时我才会开口。`
                    : '从手头的资料或一个想法开始。'}
                </span>
              )}
            </div>

            <div className="vn-dock__actions">
              {latestTurn && <ReadAloud record={latestTurn} line={line ?? ''} />}
              {effectiveImmersiveTab !== 'transcript' && latestTurn?.activities.some(item => item.links?.length) && (
                <button type="button" className="px-cite-btn"
                  onClick={() => setImmersiveTab('transcript')}>查看来源</button>
              )}
              <DiscussionButton />
              {latestTurn?.sources[0] && (
                <button
                  type="button"
                  className="px-cite-btn"
                  onClick={() => void jumpToCitation(latestTurn.sources[0])}
                >
                  <BookOpen size={12} />
                  <span>第 {latestTurn.sources[0].page} 页</span>
                </button>
              )}
              <button
                type="button"
                className="px-btn"
                onClick={() => setImmersiveTab('dialectica')}
              >
                <Scale size={13} />
                <span>辨析</span>
              </button>
            </div>
            {showText && beats.length > 1 && (
              <div className="vn-pager">
                <button type="button" aria-label="上一段" disabled={!index} onClick={() => move(-1)}>
                  <ChevronLeft size={17} />
                </button>
                <span>{index + 1} / {beats.length}{activeTurnId ? '+' : ''}</span>
                <button type="button" aria-label="下一段" title="点击空白处或按空格继续" disabled={!canAdvance}
                  onClick={() => move(1)}>
                  {canAdvance ? (hintSeen ? '继续' : '点空白继续') : activeTurnId ? '等待' : '读完'}<ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>

          <form
            className="vn-dock__composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draftText.trim() || activeTurnId) return;
              void submitTurn();
            }}
          >
            <SettingsButton />
            {disableAutoRetrieval && (
              <button type="button" className="px-chip" aria-label="恢复自动检索资料"
                onClick={() => setDisableAutoRetrieval(false)}>
                {selectedAnchor ? '仅用选段' : '不检索资料'} <X size={11} />
              </button>
            )}
            {selectedAnchor && (
              <span className="px-chip" style={{ flex: 'none' }}>
                第 {selectedAnchor.page} 页选段
              </span>
            )}
            <textarea
              aria-label="沉浸课堂提问输入"
              placeholder="向小Z 提问…"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => submitTextarea(e, !!draftText.trim() && !activeTurnId, plainEnterSubmit)}
            />
            {activeTurnId ? (
              <button
                type="button"
                className="px-btn px-btn--danger"
                onClick={() => void cancelActiveTurn()}
              >
                <Square size={12} />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="submit"
                className="px-btn px-btn--primary"
                disabled={!draftText.trim()}
              >
                <Send size={13} />
                <span>提问</span>
              </button>
            )}
          </form>
        </div>
      )}
      {history && <ClassroomHistory turns={turns} {...history} close={() => setHistory(null)} />}
    </section>
  );
}
