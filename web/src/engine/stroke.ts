import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { Brush, Pt, StrokeEl } from '../model/types';

interface BrushDef { opts: (size: number) => StrokeOptions; alpha: number; label: string }

export const BRUSHES: Record<Brush, BrushDef> = {
  lapiz: { label: 'Lápiz', alpha: 1, opts: (size) => ({ size, thinning: 0.5, smoothing: 0.55, streamline: 0.5 }) },
  tinta: { label: 'Lapicero', alpha: 1, opts: (size) => ({ size, thinning: 0.12, smoothing: 0.6, streamline: 0.55 }) },
  marcador: { label: 'Marcador', alpha: 1, opts: (size) => ({ size, thinning: 0, smoothing: 0.6, streamline: 0.5 }) },
  pincel: {
    label: 'Pincel', alpha: 1,
    opts: (size) => ({ size, thinning: 0.82, smoothing: 0.7, streamline: 0.45, start: { taper: size * 2.5 }, end: { taper: size * 3.5 } }),
  },
  resaltador: { label: 'Resaltador', alpha: 0.34, opts: (size) => ({ size, thinning: 0, smoothing: 0.5, streamline: 0.4, start: { cap: false }, end: { cap: false } }) },
};

/** Sin presión real (ratón o dedo) todos los puntos valen 0,5 y se simula con la velocidad. */
function hasRealPressure(points: Pt[]): boolean {
  for (const p of points) if (p[2] !== 0.5) return true;
  return false;
}

export function outline(points: Pt[], brush: Brush, size: number, last = true): number[][] {
  return getStroke(points, { ...BRUSHES[brush].opts(size), simulatePressure: !hasRealPressure(points), last });
}

export function toPath(o: number[][]): Path2D {
  const path = new Path2D();
  if (o.length < 2) return path;
  path.moveTo(o[0][0], o[0][1]);
  for (let i = 0; i < o.length; i++) {
    const a = o[i], b = o[(i + 1) % o.length];
    path.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  path.closePath();
  return path;
}

const cache = new WeakMap<StrokeEl, Path2D>();
export function strokePath(el: StrokeEl): Path2D {
  let p = cache.get(el);
  if (!p) { p = toPath(outline(el.points, el.brush, el.size)); cache.set(el, p); }
  return p;
}

/** Reduce puntos casi colineales para aligerar el documento sin cambiar la forma. */
export function simplify(points: Pt[], minDist = 0.6): Pt[] {
  if (points.length < 3) return points;
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(points[i][0] - l[0], points[i][1] - l[1]) >= minDist) out.push(points[i]);
  }
  out.push(points[points.length - 1]);
  return out.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100, Math.round(p[2] * 100) / 100] as Pt);
}
