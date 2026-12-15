import { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, Maximize2, Minimize2, PanelBottomClose, RotateCcw } from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';

export type XiaoZResolvedForm = 'full' | 'half' | 'avatar' | 'hidden';

const FULL_WIDTH = 148;
const FULL_HEIGHT = 208;
const HALF_WIDTH = 136;
const HALF_HEIGHT = 172;
const MARGIN = 14;

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  vw: number,
  vh: number,
): { x: number; y: number } {
  const maxX = Math.max(MARGIN, vw - width - MARGIN);
  const maxY = Math.max(54, vh - height - MARGIN);
  return {
    x: Math.round(Math.max(MARGIN, Math.min(maxX, x))),
    y: Math.round(Math.max(54, Math.min(maxY, y))),
  };
}

function defaultPosition(
  width: number,
  height: number,
  vw: number,
  vh: number,
): { x: number; y: number } {
  return clampPosition(vw - width - 22, vh - height - 156, width, height, vw, vh);
}

interface XiaoZCompanionProps {
  showWorkspacePane?: boolean;
  isReadingDense?: boolean;
  onFloatingChange?: (floating: boolean) => void;
  onFormChange?: (form: XiaoZResolvedForm) => void;
}

export function XiaoZCompanion({
  showWorkspacePane = false,
  isReadingDense = false,
  onFloatingChange,
  onFormChange,
}: XiaoZCompanionProps) {
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const xiaoZMode = useWorkbenchStore((s) => s.xiaoZMode);
  const xiaoZPos = useWorkbenchStore((s) => s.xiaoZPos);
  const xiaoZScale = useWorkbenchStore((s) => s.xiaoZScale);
  const readingCompanionForm = useWorkbenchStore((s) => s.readingCompanionForm);
  const turns = useWorkbenchStore((s) => s.turns);
  const activeTurnId = useWorkbenchStore((s) => s.activeTurnId);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);

  const setXiaoZMode = useWorkbenchStore((s) => s.setXiaoZMode);
  const setXiaoZPos = useWorkbenchStore((s) => s.setXiaoZPos);
  const setXiaoZScale = useWorkbenchStore((s) => s.setXiaoZScale);
  const setReadingCompanionForm = useWorkbenchStore((s) => s.setReadingCompanionForm);
  const resetXiaoZLayout = useWorkbenchStore((s) => s.resetXiaoZLayout);

  const [dragging, setDragging] = useState(false);
  const [manualFullOverride, setManualFullOverride] = useState(false);
  const [viewport, setViewport] = useState(() =>
    typeof window !== 'undefined'
      ? { vw: window.innerWidth, vh: window.innerHeight }
      : { vw: 1280, vh: 768 },
  );
  const [tightSpace, setTightSpace] = useState(() =>
    typeof window !== 'undefined'
      ? window.innerWidth <= 1080 || window.innerHeight <= 660
      : false,
  );
  const dragOriginRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const resizeOriginRef = useRef<{
    startX: number;
    origScale: number;
  } | null>(null);

  const resolvedForm: XiaoZResolvedForm =
    displayMode === 'research' || xiaoZMode === 'hidden'
      ? 'hidden'
      : tightSpace || xiaoZMode === 'docked'
        ? 'avatar'
        : isReadingDense
          ? readingCompanionForm
          : manualFullOverride
            ? 'half'
            : 'full';

  const baseW = resolvedForm === 'half' ? HALF_WIDTH : FULL_WIDTH;
  const baseH = resolvedForm === 'half' ? HALF_HEIGHT : FULL_HEIGHT;
  const width = Math.round(baseW * xiaoZScale);
  const height = Math.round(baseH * xiaoZScale);
  const pos = xiaoZPos
    ? clampPosition(xiaoZPos.x, xiaoZPos.y, width, height, viewport.vw, viewport.vh)
    : defaultPosition(width, height, viewport.vw, viewport.vh);

  useEffect(() => {
    const computeTightSpace = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw <= 1080 || vh <= 660) {
        setTightSpace(true);
        return;
      }
      if (showWorkspacePane) {
        const chatEl = document.querySelector('.px-chat-pane');
        const chatW = chatEl ? chatEl.getBoundingClientRect().width : vw;
        const minChatWidth = turns.length > 0 ? 720 : 500;
        if (chatW > 0 && chatW < minChatWidth) {
          setTightSpace(true);
          return;
        }
      }
      setTightSpace(false);
    };

    const onResize = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport((prev) => (prev.vw === vw && prev.vh === vh ? prev : { vw, vh }));
      computeTightSpace();
      if (xiaoZPos) {
        const clamped = clampPosition(xiaoZPos.x, xiaoZPos.y, width, height, vw, vh);
        if (clamped.x !== xiaoZPos.x || clamped.y !== xiaoZPos.y) {
          setXiaoZPos(clamped);
        }
      }
    };

    computeTightSpace();
    window.addEventListener('resize', onResize);

    const chatEl = document.querySelector('.px-chat-pane');
    const ro =
      typeof ResizeObserver !== 'undefined' && chatEl
        ? new ResizeObserver(() => computeTightSpace())
        : null;
    if (ro && chatEl) {
      ro.observe(chatEl);
    }

    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [height, setXiaoZPos, showWorkspacePane, turns.length, width, xiaoZPos]);

  const actuallyFloating = resolvedForm === 'full' || resolvedForm === 'half';

  useEffect(() => {
    onFloatingChange?.(actuallyFloating);
    onFormChange?.(resolvedForm);
    return () => {
      onFloatingChange?.(false);
    };
  }, [actuallyFloating, onFloatingChange, onFormChange, resolvedForm]);

  const startDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragging(true);
      dragOriginRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pos.x,
        origY: pos.y,
      };
    },
    [pos.x, pos.y],
  );

  const onDragMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragOriginRef.current) return;
      const dx = e.clientX - dragOriginRef.current.startX;
      const dy = e.clientY - dragOriginRef.current.startY;
      setXiaoZPos(
        clampPosition(
          dragOriginRef.current.origX + dx,
          dragOriginRef.current.origY + dy,
          width,
          height,
          viewport.vw,
          viewport.vh,
        ),
      );
    },
    [height, setXiaoZPos, viewport.vh, viewport.vw, width],
  );

  const endDrag = useCallback(() => {
    dragOriginRef.current = null;
    setDragging(false);
  }, []);

  const startResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      resizeOriginRef.current = { startX: e.clientX, origScale: xiaoZScale };
      const onMove = (ev: PointerEvent) => {
        if (!resizeOriginRef.current) return;
        const delta = (ev.clientX - resizeOriginRef.current.startX) / 140;
        setXiaoZScale(resizeOriginRef.current.origScale + delta);
      };
      const onUp = () => {
        resizeOriginRef.current = null;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [setXiaoZScale, xiaoZScale],
  );

  if (!actuallyFloating) {
    return null;
  }

  const latestTurn = turns[turns.length - 1] ?? null;
  const quietReading = isReadingDense && !activeTurnId;
  const emotion = quietReading
    ? 'neutral'
    : latestTurn?.status === 'failed' || latestTurn?.status === 'cancelled'
      ? 'empathetic'
      : latestTurn?.status === 'awaiting_approval'
        ? 'focused'
        : latestTurn?.turn.action === 'compare'
          ? 'curious'
          : latestTurn?.status === 'streaming'
            ? 'explaining'
            : 'neutral';
  const isHalf = resolvedForm === 'half';
  const pointing = !quietReading && boardOrder.length > 0 && workspaceTab === 'board';

  return (
    <aside
      className="px-xiaoz-float"
      data-dragging={dragging ? 'true' : undefined}
      data-xiaoz-form={resolvedForm}
      style={{ left: pos.x, top: pos.y, width, height }}
      aria-label={isHalf ? '小Z 紧凑半身伴读' : '小Z 全身伴读伙伴'}
    >
      <div className="px-xiaoz-float__toolbar">
        {!isReadingDense && (
          <button
            type="button"
            className="px-xiaoz-float__tool"
            title={isHalf ? '切换全身立绘' : '切换半身立绘'}
            aria-label={isHalf ? '切换全身立绘' : '切换半身立绘'}
            onClick={() => setManualFullOverride((v) => !v)}
          >
            {isHalf ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
          </button>
        )}
        <button
          type="button"
          className="px-xiaoz-float__tool"
          title="收起为头像（专注阅读）"
          aria-label="收起到侧栏"
          onClick={() => {
            if (isReadingDense) {
              setReadingCompanionForm('avatar');
            } else {
              setXiaoZMode('docked');
            }
          }}
        >
          <PanelBottomClose size={13} />
        </button>
        <button
          type="button"
          className="px-xiaoz-float__tool"
          title="复位位置与大小"
          aria-label="复位小Z 位置"
          onClick={() => resetXiaoZLayout()}
        >
          <RotateCcw size={13} />
        </button>
        <button
          type="button"
          className="px-xiaoz-float__tool"
          title="隐藏小Z"
          aria-label="隐藏小Z"
          onClick={() => setXiaoZMode('hidden')}
        >
          <EyeOff size={13} />
        </button>
      </div>

      <div
        className="px-xiaoz-float__stage"
        onPointerDown={startDrag}
        onPointerMove={onDragMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        title="拖动调整小Z 位置"
      >
        <XiaoZAvatar
          framing={isHalf ? 'half' : 'full'}
          closeup={isHalf}
          emotion={emotion}
          pose={pointing ? 'point' : 'idle'}
          pointing={pointing}
          speaking={!quietReading && !!activeTurnId}
          question={!quietReading && latestTurn?.turn.action === 'compare'}
        />
      </div>

      <div
        className="px-xiaoz-float__resize"
        role="separator"
        aria-label="缩放小Z 大小"
        title="拖动缩放小Z"
        onPointerDown={startResize}
      />
    </aside>
  );
}
