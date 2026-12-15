import { useCallback, useEffect, useRef, useState } from 'react';
import { EyeOff, PanelBottomClose, RotateCcw } from 'lucide-react';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';
import { XiaoZAvatar } from './XiaoZAvatar.tsx';

const BASE_WIDTH = 148;
const BASE_HEIGHT = 208;
const MARGIN = 14;

function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const maxX = Math.max(MARGIN, vw - width - MARGIN);
  const maxY = Math.max(54, vh - height - MARGIN);
  return {
    x: Math.round(Math.max(MARGIN, Math.min(maxX, x))),
    y: Math.round(Math.max(54, Math.min(maxY, y))),
  };
}

function defaultPosition(width: number, height: number): { x: number; y: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  return clampPosition(vw - width - 22, vh - height - 156, width, height);
}

interface XiaoZCompanionProps {
  showWorkspacePane?: boolean;
  onFloatingChange?: (floating: boolean) => void;
}

export function XiaoZCompanion({
  showWorkspacePane = false,
  onFloatingChange,
}: XiaoZCompanionProps) {
  const displayMode = useWorkbenchStore((s) => s.displayMode);
  const xiaoZMode = useWorkbenchStore((s) => s.xiaoZMode);
  const xiaoZPos = useWorkbenchStore((s) => s.xiaoZPos);
  const xiaoZScale = useWorkbenchStore((s) => s.xiaoZScale);
  const turns = useWorkbenchStore((s) => s.turns);
  const activeTurnId = useWorkbenchStore((s) => s.activeTurnId);
  const workspaceTab = useWorkbenchStore((s) => s.workspaceTab);
  const boardOrder = useWorkbenchStore((s) => s.boardOrder);

  const setXiaoZMode = useWorkbenchStore((s) => s.setXiaoZMode);
  const setXiaoZPos = useWorkbenchStore((s) => s.setXiaoZPos);
  const setXiaoZScale = useWorkbenchStore((s) => s.setXiaoZScale);
  const resetXiaoZLayout = useWorkbenchStore((s) => s.resetXiaoZLayout);

  const [dragging, setDragging] = useState(false);
  const [tightSpace, setTightSpace] = useState(() =>
    typeof window !== 'undefined'
      ? window.innerWidth <= 1180 || window.innerHeight <= 680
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

  const width = Math.round(BASE_WIDTH * xiaoZScale);
  const height = Math.round(BASE_HEIGHT * xiaoZScale);
  const pos = xiaoZPos
    ? clampPosition(xiaoZPos.x, xiaoZPos.y, width, height)
    : defaultPosition(width, height);

  useEffect(() => {
    const computeTightSpace = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw <= 1180 || vh <= 680) {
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
      computeTightSpace();
      if (xiaoZPos) {
        const clamped = clampPosition(xiaoZPos.x, xiaoZPos.y, width, height);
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

  const actuallyFloating = displayMode === 'focus' && xiaoZMode === 'floating' && !tightSpace;

  useEffect(() => {
    onFloatingChange?.(actuallyFloating);
    return () => {
      onFloatingChange?.(false);
    };
  }, [actuallyFloating, onFloatingChange]);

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
        ),
      );
    },
    [height, setXiaoZPos, width],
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
  const emotion =
    latestTurn?.status === 'failed' || latestTurn?.status === 'cancelled'
      ? 'empathetic'
      : latestTurn?.status === 'awaiting_approval'
        ? 'focused'
        : latestTurn?.turn.action === 'compare'
          ? 'curious'
          : latestTurn?.status === 'streaming'
            ? 'explaining'
            : 'neutral';

  return (
    <aside
      className="px-xiaoz-float"
      data-dragging={dragging ? 'true' : undefined}
      style={{ left: pos.x, top: pos.y, width, height }}
      aria-label="小Z 伴读伙伴"
    >
      <div className="px-xiaoz-float__toolbar">
        <button
          type="button"
          className="px-xiaoz-float__tool"
          title="收起到侧栏头像（专注阅读）"
          aria-label="收起到侧栏"
          onClick={() => setXiaoZMode('docked')}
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
          emotion={emotion}
          pose={boardOrder.length > 0 && workspaceTab === 'board' ? 'point' : 'idle'}
          pointing={boardOrder.length > 0 && workspaceTab === 'board'}
          speaking={!!activeTurnId}
          question={latestTurn?.turn.action === 'compare'}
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
