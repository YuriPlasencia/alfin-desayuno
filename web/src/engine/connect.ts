// Conectores: líneas pegadas a otros elementos. Aquí se calcula dónde toca cada
// extremo el contorno del elemento y por dónde sale el recorrido.
import type { ConnectorEl, El, Vec } from '../model/types';
import { bbox, isLineShape, polyPts, type Box } from './geom';

const center = (b: Box): Vec => [b.x + b.w / 2, b.y + b.h / 2];

/** Por dónde sale del contorno de `el` un rayo que parte de `o` (dentro de su caja) con dirección unitaria (ux, uy), más `pad`. */
function rayOut(el: El, o: Vec, ux: number, uy: number, pad: number): Vec {
  const b = bbox(el), [cx, cy] = center(b);
  const hw = Math.max(b.w / 2, 0.01), hh = Math.max(b.h / 2, 0.01);
  // salida de la caja
  let t = Math.min(ux ? ((ux > 0 ? b.x + b.w : b.x) - o[0]) / ux : Infinity, uy ? ((uy > 0 ? b.y + b.h : b.y) - o[1]) / uy : Infinity);
  if (el.type === 'shape' && !isLineShape(el.shape)) {
    if (el.shape === 'ellipse') {
      const px = (o[0] - cx) / hw, py = (o[1] - cy) / hh, qx = ux / hw, qy = uy / hh;
      const A = qx * qx + qy * qy, B = 2 * (px * qx + py * qy), C = px * px + py * py - 1, disc = B * B - 4 * A * C;
      if (disc >= 0) t = (-B + Math.sqrt(disc)) / (2 * A);
    }
    const poly = polyPts(el);
    if (poly) {
      let best = -Infinity;
      for (let i = 0; i < poly.length; i++) {
        const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
        const ex = x2 - x1, ey = y2 - y1, den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const s = ((x1 - o[0]) * ey - (y1 - o[1]) * ex) / den, k = ((x1 - o[0]) * uy - (y1 - o[1]) * ux) / den;
        if (s > 0 && k >= -1e-6 && k <= 1 + 1e-6) best = Math.max(best, s);
      }
      if (best > -Infinity) t = best;
    }
  }
  if (!Number.isFinite(t) || t < 0) t = 0;
  return [o[0] + ux * (t + pad), o[1] + uy * (t + pad)];
}

/** Punto del contorno de `el` mirando desde su centro hacia `toward`, separado `pad` hacia fuera. */
export function edgePoint(el: El, toward: Vec, pad: number): Vec {
  const c = center(bbox(el));
  const dx = toward[0] - c[0], dy = toward[1] - c[1], len = Math.hypot(dx, dy);
  return len < 0.01 ? c : rayOut(el, c, dx / len, dy / len, pad);
}

type Lookup = (id: string) => El | undefined;
const target = (id: string | null, get: Lookup): El | null => { const el = id ? get(id) : undefined; return el && el.type !== 'connector' ? el : null; };

/**
 * Recalcula los extremos de un conector a partir de los elementos a los que está pegado.
 * Devuelve el mismo objeto si nada cambia. Un extremo cuyo elemento ya no existe se queda donde estaba.
 */
export function routeConnector(c: ConnectorEl, get: Lookup): ConnectorEl {
  const A = target(c.from, get), B = target(c.to, get);
  let a: Vec = [c.x, c.y], b: Vec = [c.x + c.w, c.y + c.h];
  const ba = A ? bbox(A) : null, bb = B ? bbox(B) : null;
  const ca = ba ? center(ba) : a, cb = bb ? center(bb) : b;
  const pad = 3 + c.size / 2;
  let axis = c.axis;
  if (c.elbow) {
    const dx = cb[0] - ca[0], dy = cb[1] - ca[1];
    // sale por el lado donde hay hueco de verdad entre los dos elementos
    const gapX = Math.abs(dx) - ((ba?.w ?? 0) + (bb?.w ?? 0)) / 2, gapY = Math.abs(dy) - ((ba?.h ?? 0) + (bb?.h ?? 0)) / 2;
    axis = gapX >= gapY ? 'h' : 'v';
    const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
    // si los dos extremos se solapan de frente, sale recto por el centro de ese solape; si no, del centro de cada lado
    const boxA = ba ?? { x: a[0], y: a[1], w: 0, h: 0 }, boxB = bb ?? { x: b[0], y: b[1], w: 0, h: 0 };
    if (axis === 'h') {
      const lo = Math.max(boxA.y, boxB.y), hi = Math.min(boxA.y + boxA.h, boxB.y + boxB.h), y = hi >= lo ? (lo + hi) / 2 : null;
      if (A) a = rayOut(A, [ca[0], y ?? ca[1]], sx, 0, pad); else if (y !== null) a = [a[0], y];
      if (B) b = rayOut(B, [cb[0], y ?? cb[1]], -sx, 0, pad); else if (y !== null) b = [b[0], y];
    } else {
      const lo = Math.max(boxA.x, boxB.x), hi = Math.min(boxA.x + boxA.w, boxB.x + boxB.w), x = hi >= lo ? (lo + hi) / 2 : null;
      if (A) a = rayOut(A, [x ?? ca[0], ca[1]], 0, sy, pad); else if (x !== null) a = [x, a[1]];
      if (B) b = rayOut(B, [x ?? cb[0], cb[1]], 0, -sy, pad); else if (x !== null) b = [x, b[1]];
    }
  } else {
    if (A) a = edgePoint(A, cb, pad);
    if (B) b = edgePoint(B, ca, pad);
  }
  const w = b[0] - a[0], h = b[1] - a[1];
  const same = (p: number, q: number) => Math.abs(p - q) < 0.01;
  if (same(a[0], c.x) && same(a[1], c.y) && same(w, c.w) && same(h, c.h) && axis === c.axis) return c;
  return { ...c, x: a[0], y: a[1], w, h, axis };
}
