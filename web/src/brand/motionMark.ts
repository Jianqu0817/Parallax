import type { BrandQuote } from './brandData.ts';

// Parallax B · deterministic Canvas 2D projection. t in seconds.
const GLYPHS: Record<string, [number, string]> = {
  P: [39, 'M5 49V5H21A13 13 0 0 1 21 31H5'],
  a: [39, 'M32 19V49M32 34A14.7 15.1 0 1 1 2.6 34A14.7 15.1 0 1 1 32 34'],
  r: [24, 'M5 19V49M5 33Q6 19 19 19'],
  l: [15, 'M6 4V49'],
  x: [32, 'M3 19L26 49M26 19L3 49'],
  A: [43, 'M2 49L20 5H22L40 49M9 34H33'],
  R: [39, 'M5 49V5H21A12.5 12.5 0 0 1 21 30H5M19 30L35 49'],
  L: [33, 'M5 5V49H30'],
  X: [41, 'M3 5L37 49M37 5L3 49'],
};

let cachedGlyphPaths: Record<string, Path2D> | null = null;
function getGlyphPaths(): Record<string, Path2D> {
  if (!cachedGlyphPaths) {
    cachedGlyphPaths = Object.fromEntries(
      Object.entries(GLYPHS).map(([letter, [, d]]) => [letter, new Path2D(d)]),
    );
  }
  return cachedGlyphPaths;
}

const ease = (a: number, b: number, t: number): number => {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * x * (10 + x * (-15 + x * 6));
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function wash(c: CanvasRenderingContext2D, w: number, h: number, t: number, dark: boolean) {
  const paper = c.createLinearGradient(0, h * 0.05, w, h);
  (dark ? ['#0C2436', '#0D2032', '#112D40'] : ['#DFF8F7', '#FBFEFC', '#E6F3FF']).forEach(
    (x, i) => paper.addColorStop(i / 2, x),
  );
  c.fillStyle = paper;
  c.fillRect(0, 0, w, h);

  const drift = ease(0, 2.5, t);
  const ray = c.createLinearGradient(0, 0, w, h * 0.85);
  const f = 0.085 * drift;
  const items: [number, number][] = [
    [0, 0],
    [0.095 + f, 0.13],
    [0.17 + f, 0.3],
    [0.171 + f, 0.04],
    [0.25 + f, 0.11],
    [0.39 + f, 0],
    [0.557 - f * 0.35, 0],
    [0.681 - f * 0.35, 0.27],
    [0.682 - f * 0.35, 0.06],
    [0.87 - f * 0.35, 0.23],
    [1, 0],
  ];
  for (const [k, a] of items) {
    ray.addColorStop(
      k,
      dark ? `rgba(117,215,229,${a * 0.084})` : `rgba(255,255,255,${a})`,
    );
  }
  c.fillStyle = ray;
  c.fillRect(0, 0, w, h);
}

function plate(front: boolean, p: number, t: number, z = 0): Path2D {
  const dir = front ? -1 : 1;
  const travel = ease(front ? 0.015 : 0.085, 1.25, t);
  const flatten = ease(0.88, 1.94, t);
  const yaw = dir * (1.1 * (1 - travel) + 0.13 * (1 - flatten));
  const pitch = -0.5 * (1 - ease(0.12, 1.55, t));
  const roll = dir * 0.18 * (1 - ease(0.06, 1.52, t));
  const cx = dir * (2 + 65 * (1 - travel) + 12 * p);
  const cy = -dir * (1 + 23 * (1 - travel) + 13 * p);

  function point(x: number, y: number): [number, number] {
    const a = x * Math.cos(roll) - y * Math.sin(roll);
    const b = y * Math.cos(roll) + x * Math.sin(roll);
    const u = a * Math.cos(yaw) + z * Math.sin(yaw);
    const k = -a * Math.sin(yaw) + z * Math.cos(yaw);
    const v = b * Math.cos(pitch) - k * Math.sin(pitch);
    const dist = (b * Math.sin(pitch) + k * Math.cos(pitch) - dir * 39) * (1 - flatten);
    const s = 450 / (450 - dist);
    return [60 + (u + cx) * s, 60 + (v + cy) * s];
  }

  const path = new Path2D();
  const R = 9;
  path.moveTo(...point(-38 + R, -38));
  path.lineTo(...point(29, -38));
  if (front) path.lineTo(...point(38, -38));
  else path.quadraticCurveTo(...point(38, -38), ...point(38, -29));
  path.lineTo(...point(38, 29));
  path.quadraticCurveTo(...point(38, 38), ...point(29, 38));
  path.lineTo(...point(-38, 38));
  path.lineTo(...point(-38, -29));
  path.quadraticCurveTo(...point(-38, -38), ...point(-29, -38));
  path.closePath();
  return path;
}

export function drawBrandMark(
  c: CanvasRenderingContext2D,
  t: number,
  dark: boolean,
  looping = false,
) {
  const offset = looping ? 1 + 0.22 * Math.sin(t * 3.6) : ease(1.13, 1.97, t);
  const tt = looping ? 3 : t;
  const planeA = plate(false, offset, tt);
  const planeB = plate(true, offset, tt);
  const light = 1 - ease(0.95, 1.98, tt);
  const al = ease(0, 0.28, tt);
  const fills = dark ? ['#61E7D8', '#47B3EB', '#2365A0'] : ['#47D6C8', '#1987CF', '#084E84'];
  const ring = ease(1.22, 1.87, tt);

  c.save();
  c.globalAlpha = al;

  if (light > 0.001) {
    for (let i = 0; i < 2; i++) {
      c.save();
      c.globalAlpha = al * light * 0.15;
      const dx = 60 + (i === 0 ? 1 : -1) * 56 * (1 - ease(0, 1.25, tt));
      const g = c.createRadialGradient(dx, 83, 0, dx, 83, 68);
      g.addColorStop(0, dark ? '#002133' : '#337EAD');
      g.addColorStop(1, dark ? 'rgba(0,33,51,0)' : 'rgba(51,126,173,0)');
      c.fillStyle = g;
      c.fillRect(dx - 68, 15, 136, 136);
      c.restore();
    }
  }

  if (ring > 0.0001) {
    const aperture = new Path2D();
    aperture.rect(-200, -200, 520, 520);
    const r = 12 * ring;
    aperture.moveTo(60 - r, 60 - r);
    aperture.lineTo(60, 60 - r);
    aperture.arc(60, 60, r, -Math.PI / 2, Math.PI / 2);
    aperture.lineTo(60 - r, 60 + r);
    aperture.closePath();
    c.clip(aperture, 'evenodd');
  }

  for (let i = 0; i < 2; i++) {
    const isFront = i === 1;
    const path = isFront ? planeB : planeA;
    if (light > 0.001) {
      c.fillStyle = isFront ? '#2D86B7' : '#249B9D';
      for (let j = 3; j > 0; j--) {
        c.fill(plate(isFront, offset, tt, -j * light));
      }
    }
    c.fillStyle = fills[i];
    c.fill(path);
    if (light > 0.001) {
      const g = c.createLinearGradient(0, 3, 96, 134);
      g.addColorStop(0, `rgba(255,255,255,${light * 0.66})`);
      g.addColorStop(0.67, 'rgba(255,255,255,0)');
      g.addColorStop(1, `rgba(12,64,117,${light * 0.22})`);
      c.fillStyle = g;
      c.fill(path);
      c.lineWidth = 0.85 * light;
      c.strokeStyle = `rgba(255,255,255,${0.88 * light})`;
      c.stroke(path);
    }
  }

  c.save();
  c.clip(planeA);
  c.fillStyle = fills[2];
  c.fill(planeB);
  if (light > 0.0001) {
    const g = c.createLinearGradient(40, 20, 87, 105);
    g.addColorStop(0, `rgba(26,182,200,${0.84 * light})`);
    g.addColorStop(1, `rgba(28,94,182,${0.2 * light})`);
    c.fillStyle = g;
    c.fill(planeB);
    c.strokeStyle = `rgba(255,255,255,${0.67 * light})`;
    c.lineWidth = 0.7;
    c.stroke(planeB);
  }
  c.restore();

  if (tt > 0.45 && tt < 1.97) {
    c.save();
    const union = new Path2D(planeA);
    union.addPath(planeB);
    c.clip(union);
    const x = lerp(-82, 167, ease(0.45, 1.97, tt));
    const g = c.createLinearGradient(x, 0, x + 39, 21);
    for (const [d, a] of [
      [0, 0],
      [0.6, 0.15],
      [0.81, 0.28],
      [0.84, 0.06],
      [1, 0],
    ] as const) {
      g.addColorStop(d, `rgba(255,255,255,${a * light})`);
    }
    c.fillStyle = g;
    c.fillRect(-120, -120, 360, 360);
    c.restore();
  }

  c.restore();
}

function drawLetters(
  c: CanvasRenderingContext2D,
  progress: number,
  color: string,
  x: number,
  y: number,
  w: number,
) {
  const glyphPaths = getGlyphPaths();
  c.save();
  c.translate(x, y);
  c.scale(w / 475, w / 475);
  c.lineJoin = 'round';
  c.lineCap = 'square';
  c.lineWidth = 4.7;
  c.strokeStyle = color;
  let cursor = -237.5;
  for (const [i, ch] of [...'PARALLAX'].entries()) {
    const a = ease(0.035 * i, 0.74 + 0.035 * i, progress);
    c.save();
    c.globalAlpha = a;
    c.translate(cursor + (i - 3.5) * 7 * (1 - a), 12 * (1 - a));
    c.stroke(glyphPaths[ch]);
    c.restore();
    cursor += GLYPHS[ch][0] + 23;
  }
  c.restore();
}

export interface SplashMarkMetrics {
  cx: number;
  cy: number;
  iconSize: number;
}

export function getSplashMarkMetrics(w: number, h: number, seconds: number, mode: 'full' | 'short'): SplashMarkMetrics {
  const daily = mode === 'short';
  const t = daily ? seconds * 2.6 : seconds;
  const u = Math.min(w / 990, h / 610);
  const iconSize = 148 * u * (1 + 0.48 * (1 - ease(0.56, 1.8, t)));
  const cy = h * 0.5 - (daily ? 32 : 94) * u + 34 * u * (1 - ease(0.45, 1.88, t));
  return { cx: w / 2, cy, iconSize };
}

export function drawSplashFrame(
  canvas: HTMLCanvasElement,
  seconds: number,
  mode: 'full' | 'short' | 'load',
  dark: boolean,
  motto: string,
  quote: BrandQuote | null = null,
) {
  const c = canvas.getContext('2d');
  if (!c) return;
  const w = canvas.width;
  const h = canvas.height;
  c.save();

  const daily = mode === 'short';
  const mini = mode === 'load';
  const t = daily ? seconds * 2.6 : seconds;
  wash(c, w, h, t, dark);
  const u = Math.min(w / 990, h / 610);
  const fontScale = Math.max(u, Math.min(w / 485, h / 720) * 0.86);
  const color = dark ? '#E0F8FF' : '#143957';

  if (mini) {
    const size = 42 * u;
    c.translate(w / 2, h * 0.46);
    c.scale(size / 120, size / 120);
    c.translate(-60, -60);
    drawBrandMark(c, t, dark, true);
    c.restore();
    return;
  }

  const iconSize = 148 * u * (1 + 0.48 * (1 - ease(0.56, 1.8, t)));
  const cy = h * 0.5 - (daily ? 32 : 94) * u + 34 * u * (1 - ease(0.45, 1.88, t));

  c.save();
  c.translate(w / 2, cy);
  c.scale(iconSize / 120, iconSize / 120);
  c.translate(-60, -60);
  drawBrandMark(c, t, dark);
  c.restore();

  drawLetters(c, (t - 1.27) / 0.96, color, w / 2, cy + 96 * u, 247 * u);

  if (!daily) {
    const one = ease(1.58, 2.22, t);
    const two = ease(1.91, 2.58, t);
    const size = 18.5 * fontScale;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.font = `400 ${size}px "Noto Serif SC","Songti SC","STSong",SimSun,serif`;
    if ('letterSpacing' in c) {
      (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${size * 0.055}px`;
    }
    const y = cy + 128 * u + 44 * fontScale;
    if (!quote) {
      const lines = motto.split('——');
      c.globalAlpha = one;
      c.fillText(`${lines[0]}——`, w / 2, y + 5 * (1 - one) * u, w * 0.88);
      c.globalAlpha = two;
      c.fillText(lines[1] ?? '', w / 2, y + size * 1.92 + 5 * (1 - two) * u, w * 0.88);
    } else {
      let rows = [quote.text];
      if (c.measureText(quote.text).width > w * 0.83) {
        const mid = quote.text.length / 2;
        const breaks = [...quote.text.matchAll(/[，。；：]/g)]
          .map((m) => (m.index ?? 0) + 1)
          .filter((i) => i < quote.text.length);
        const j = breaks.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] || Math.ceil(mid);
        rows = [quote.text.slice(0, j), quote.text.slice(j)];
      }
      c.globalAlpha = one;
      rows.forEach((r, i) =>
        c.fillText(r, w / 2, y + (i - 0.5 * (rows.length - 1)) * 1.63 * size, w * 0.89),
      );
      c.globalAlpha = two * 0.79;
      c.font = `400 ${size * 0.68}px "Microsoft YaHei",sans-serif`;
      if ('letterSpacing' in c) {
        (c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
      }
      c.fillText(`— ${quote.source}`, w / 2, y + (rows.length === 1 ? 2 : 2.55) * size, w * 0.9);
    }
  }

  c.restore();
}
