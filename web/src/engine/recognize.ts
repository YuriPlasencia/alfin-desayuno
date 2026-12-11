// Reconoce una figura en un trazo a mano: recta, elipse, rectángulo o triángulo.
import type { Pt, ShapeKind } from '../model/types';
import { distSeg, pathLength } from './geom';

export interface Recognized { shape: ShapeKind; x: number; y: number; w: number; h: number }

function resample(p: Pt[], n: number): [number, number][] {
  const total = pathLength(p);
  if (total === 0) return [[p[0][0], p[0][1]]];
  const step = total / (n - 1);
  const out: [number, number][] = [[p[0][0], p[0][1]]];
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    let ax = p[i - 1][0], ay = p[i - 1][1];
    const bx = p[i][0], by = p[i][1];
    let seg = Math.hypot(bx - ax, by - ay);
    while (acc + seg >= step && seg > 0) {
      const t = (step - acc) / seg;
      ax += (bx - ax) * t; ay += (by - ay) * t;
      out.push([ax, ay]);
      seg = Math.hypot(bx - ax, by - ay);
      acc = 0;
    }
    acc += seg;
  }
  while (out.length < n) out.push([p[p.length - 1][0], p[p.length - 1][1]]);
  return out;
}

export function recognizeShape(points: Pt[]): Recognized | null {
  if (points.length < 4) return null;
  const len = pathLength(points);
  if (len < 30) return null;
  const a = points[0], b = points[points.length - 1];
  const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);

  // recta: el trazo apenas se separa de la cuerda
  if (chord > len * 0.88) {
    let dev = 0;
    for (const p of points) dev = Math.max(dev, distSeg(p[0], p[1], a[0], a[1], b[0], b[1]));
    if (dev < Math.max(6, chord * 0.07)) {
      let w = b[0] - a[0], h = b[1] - a[1];
      // casi horizontal o vertical: se deja exacta
      if (Math.abs(h) < Math.abs(w) * 0.06) h = 0;
      if (Math.abs(w) < Math.abs(h) * 0.06) w = 0;
      return { shape: 'line', x: a[0], y: a[1], w, h };
    }
    return null;
  }

  // figura cerrada
  if (chord > len * 0.22) return null;
  const pts = resample(points, 64);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  const w = x1 - x0, h = y1 - y0;
  if (w < 12 || h < 12) return null;
  const cx = x0 + w / 2, cy = y0 + h / 2, rx = w / 2, ry = h / 2;
  const tol = Math.min(w, h);

  let errEllipse = 0, errRect = 0;
  for (const p of pts) {
    const d = Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry);
    errEllipse += Math.abs(d - 1) * Math.min(rx, ry);
    errRect += Math.min(Math.abs(p[0] - x0), Math.abs(p[0] - x1), Math.abs(p[1] - y0), Math.abs(p[1] - y1));
  }
  errEllipse /= pts.length * tol; errRect /= pts.length * tol;

  const tri: [number, number][] = [[cx, y0], [x1, y1], [x0, y1]];
  let errTri = 0;
  for (const p of pts) errTri += Math.min(
    distSeg(p[0], p[1], tri[0][0], tri[0][1], tri[1][0], tri[1][1]),
    distSeg(p[0], p[1], tri[1][0], tri[1][1], tri[2][0], tri[2][1]),
    distSeg(p[0], p[1], tri[2][0], tri[2][1], tri[0][0], tri[0][1]));
  errTri /= pts.length * tol;

  const best = Math.min(errEllipse, errRect, errTri);
  if (best > 0.085) return null;
  const shape: ShapeKind = best === errRect ? 'rect' : best === errEllipse ? 'ellipse' : 'triangle';
  let W = w, H = h;
  // casi cuadrado / círculo: se iguala
  if (shape !== 'triangle' && Math.abs(w - h) < Math.max(w, h) * 0.1) W = H = (w + h) / 2;
  return { shape, x: cx - W / 2, y: cy - H / 2, w: W, h: H };
}
