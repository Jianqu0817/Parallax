import { useEffect, useRef } from 'react';
import { drawBrandMark } from '../brand/motionMark.ts';
import { useWorkbenchStore } from '../state/WorkbenchContext.tsx';

export interface BrandSpinnerProps {
  size?: number;
  label?: string;
  className?: string;
}

export function BrandSpinner({ size = 18, label, className }: BrandSpinnerProps) {
  const theme = useWorkbenchStore((s) => s.theme);
  const reducedMotion = useWorkbenchStore((s) => s.reducedMotion);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(size * dpr);
    canvas.width = px;
    canvas.height = px;

    let raf = 0;
    const start = performance.now();
    const dark = theme === 'dark';

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, px, px);
      ctx.save();
      ctx.scale(px / 120, px / 120);
      drawBrandMark(ctx, t, dark, true);
      ctx.restore();
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size, theme, reducedMotion]);

  return (
    <span className={['px-brand-spinner', className].filter(Boolean).join(' ')} role="status" aria-live="polite">
      {reducedMotion ? (
        <img
          src="./brand/B.svg"
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          style={{ width: size, height: size, display: 'block', flexShrink: 0 }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{ width: size, height: size, display: 'block', flexShrink: 0 }}
        />
      )}
      {label && <span className="px-brand-spinner__label">{label}</span>}
    </span>
  );
}
