import { useCallback, useEffect, useRef, useState } from 'react';
import { BRAND_MOTTO, pickStaticQuote, type BrandQuote } from '../brand/brandData.ts';
import { drawBrandMark, drawSplashFrame, getSplashMarkMetrics } from '../brand/motionMark.ts';
import { playBrandSound } from '../brand/soundEngine.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

export interface BrandSplashProps {
  mode: 'full' | 'short';
  onComplete: () => void;
}

interface DockFlight {
  fromX: number;
  fromY: number;
  fromSize: number;
  toX: number;
  toY: number;
  toSize: number;
  startAt: number;
}

const DOCK_DURATION_MS = 380;

export function BrandSplash({ mode, onComplete }: BrandSplashProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const reducedMotion = useWorkbenchStore((s) => s.reducedMotion);
  const soundEnabled = useWorkbenchStore((s) => s.soundEnabled);
  const sidebarCollapsed = useWorkbenchStore((s) => s.sidebarCollapsed);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dockCanvasRef = useRef<HTMLCanvasElement>(null);
  const completedRef = useRef(false);
  const dockFlightRef = useRef<DockFlight | null>(null);
  const [docking, setDocking] = useState(false);
  const [quote] = useState<BrandQuote | null>(() => (mode === 'full' ? null : pickStaticQuote()));

  const durationSec = mode === 'full' ? 2.6 : 0.96;

  const finishImmediately = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  }, [onComplete]);

  const startDocking = useCallback(
    (elapsedSec: number) => {
      if (completedRef.current || dockFlightRef.current) return;
      if (reducedMotion) {
        finishImmediately();
        return;
      }

      const dockSelector = sidebarCollapsed
        ? '[data-brand-dock="topbar"]'
        : '[data-brand-dock="sidebar"]';
      const targetEl =
        document.querySelector<HTMLElement>(dockSelector) ??
        document.querySelector<HTMLElement>('[data-brand-dock]');

      if (!targetEl) {
        finishImmediately();
        return;
      }

      const targetRect = targetEl.getBoundingClientRect();
      if (targetRect.width <= 0 || targetRect.height <= 0) {
        finishImmediately();
        return;
      }

      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const clampedSec = Math.max(0.2, Math.min(durationSec, elapsedSec));
      const metrics = getSplashMarkMetrics(vw, vh, clampedSec, mode);

      dockFlightRef.current = {
        fromX: metrics.cx,
        fromY: metrics.cy,
        fromSize: metrics.iconSize,
        toX: targetRect.left + Math.min(targetRect.height, targetRect.width) / 2,
        toY: targetRect.top + targetRect.height / 2,
        toSize: Math.min(26, Math.max(18, targetRect.height * 0.78)),
        startAt: performance.now(),
      };
      setDocking(true);
    },
    [durationSec, finishImmediately, mode, reducedMotion, sidebarCollapsed],
  );

  useEffect(() => {
    const stopSound = reducedMotion ? () => {} : playBrandSound(mode, soundEnabled);
    return () => {
      stopSound();
    };
  }, [mode, reducedMotion, soundEnabled]);

  useEffect(() => {
    if (reducedMotion) {
      const timer = window.setTimeout(finishImmediately, mode === 'full' ? 650 : 280);
      return () => window.clearTimeout(timer);
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    const start = performance.now();
    const dark = theme === 'dark';

    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.round((window.innerWidth || 1280) * dpr));
      const h = Math.max(240, Math.round((window.innerHeight || 720) * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    syncSize();

    const tick = (now: number) => {
      if (completedRef.current) return;
      syncSize();
      const elapsedSec = (now - start) / 1000;

      if (dockFlightRef.current) {
        const flight = dockFlightRef.current;
        const p = Math.min(1, (now - flight.startAt) / DOCK_DURATION_MS);
        const eased = 1 - Math.pow(1 - p, 3);

        const dockCanvas = dockCanvasRef.current;
        if (dockCanvas) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const vw = window.innerWidth || 1280;
          const vh = window.innerHeight || 720;
          const cw = Math.round(vw * dpr);
          const ch = Math.round(vh * dpr);
          if (dockCanvas.width !== cw || dockCanvas.height !== ch) {
            dockCanvas.width = cw;
            dockCanvas.height = ch;
          }
          const dctx = dockCanvas.getContext('2d');
          if (dctx) {
            dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            dctx.clearRect(0, 0, vw, vh);
            const curX = flight.fromX + (flight.toX - flight.fromX) * eased;
            const curY = flight.fromY + (flight.toY - flight.fromY) * eased;
            const curSize = flight.fromSize + (flight.toSize - flight.fromSize) * eased;
            dctx.save();
            dctx.translate(curX, curY);
            dctx.scale(curSize / 120, curSize / 120);
            dctx.translate(-60, -60);
            drawBrandMark(dctx, 3, dark, false);
            dctx.restore();
          }
        }

        if (p >= 1) {
          finishImmediately();
          return;
        }
        raf = requestAnimationFrame(tick);
        return;
      }

      drawSplashFrame(canvas, Math.min(elapsedSec, durationSec), mode, dark, BRAND_MOTTO, quote);

      if (elapsedSec >= durationSec) {
        startDocking(durationSec);
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [durationSec, finishImmediately, mode, quote, reducedMotion, startDocking, theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        finishImmediately();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [finishImmediately]);

  return (
    <div
      className="px-brand-splash"
      data-docking={docking ? 'true' : undefined}
      role="presentation"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        finishImmediately();
      }}
    >
      {reducedMotion ? (
        <div className="px-brand-splash__static">
          <img
            src={mode === 'full' ? './brand/B-signature.svg' : './brand/B-horizontal.svg'}
            alt="Parallax · 视差"
            className="px-brand-splash__svg"
          />
          {mode === 'full' && (
            <p className="px-brand-splash__motto">
              {BRAND_MOTTO.split('——')[0]}——
              <br />
              {BRAND_MOTTO.split('——')[1]}
            </p>
          )}
        </div>
      ) : (
        <>
          <canvas
            ref={canvasRef}
            className="px-brand-splash__canvas"
            style={{ opacity: docking ? 0 : 1 }}
            aria-hidden="true"
          />
          <canvas
            ref={dockCanvasRef}
            className="px-brand-splash__dock-canvas"
            style={{ opacity: docking ? 1 : 0 }}
            aria-hidden="true"
          />
        </>
      )}
      <span className="px-brand-splash__skip">轻触或按任意键跳过</span>
    </div>
  );
}
