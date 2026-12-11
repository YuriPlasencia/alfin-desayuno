// Renglón magnético: endereza un renglón de escritura que se desvía y lo asienta
// sobre la raya más cercana. Corrige la deriva con un cizallamiento vertical
// (y' = y − m·(x − x0)): las letras conservan su forma, solo baja o sube la línea base.
import type { Pt, StrokeEl } from '../model/types';
import { bbox } from './geom';

export interface Straightened {
  before: StrokeEl[];
  after: StrokeEl[];
  /** grados corregidos (positivo: el renglón subía hacia la derecha) */
  angle: number;
  /** y de la raya sobre la que quedó */
  lineY: number | null;
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Pendiente robusta (Theil–Sen): mediana de las pendientes entre pares de centros.
 *  Ignora exponentes, subíndices y fracciones, que una regresión normal arrastraría. */
function robustSlope(pts: [number, number][], minDx: number): number | null {
  const slopes: number[] = [];
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[j][0] - pts[i][0];
      if (Math.abs(dx) >= minDx) slopes.push((pts[j][1] - pts[i][1]) / dx);
    }
  return slopes.length >= 3 ? median(slopes) : null;
}

export function straighten(strokes: StrokeEl[], spacing: number, snap: boolean): Straightened | null {
  if (strokes.length < 2) return null;
  const boxes = strokes.map(bbox);
  const x0 = Math.min(...boxes.map((b) => b.x));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const width = x1 - x0;
  const heights = boxes.map((b) => b.h);
  const typical = Math.max(8, median(heights));

  // 1. deriva: solo si el renglón es lo bastante largo para medirla
  let m = 0;
  if (width > typical * 2.5 && strokes.length >= 4) {
    const centers = boxes.map((b) => [b.x + b.w / 2, b.y + b.h / 2] as [number, number]);
    const s = robustSlope(centers, typical * 0.8);
    if (s !== null && Math.abs(s) <= Math.tan((18 * Math.PI) / 180)) m = s;
  }
  if (Math.abs(m) < 0.006) m = 0; // menos de ~0,35°: no se toca

  // 2. línea base tras corregir la deriva: mediana de los pies de los trazos "altos"
  const xm = (x0 + x1) / 2;
  const feet: number[] = [];
  boxes.forEach((b) => {
    if (b.h >= typical * 0.55) feet.push(b.y + b.h - m * (b.x + b.w / 2 - xm));
  });
  const base = feet.length ? median(feet) : median(boxes.map((b) => b.y + b.h));

  let dy = 0;
  let lineY: number | null = null;
  if (snap && spacing > 0) {
    lineY = Math.round(base / spacing) * spacing;
    dy = lineY - base;
  }
  if (m === 0 && Math.abs(dy) < 0.75) return null;

  const after = strokes.map((s) => ({
    ...s,
    points: s.points.map((p) => [p[0], p[1] - m * (p[0] - xm) + dy, p[2]] as Pt),
  }));
  return { before: strokes, after, angle: (-Math.atan(m) * 180) / Math.PI, lineY };
}

/** Interpolación para animar el asentamiento. */
export function lerpStrokes(a: StrokeEl[], b: StrokeEl[], t: number): StrokeEl[] {
  return a.map((s, i) => ({
    ...s,
    points: s.points.map((p, k) => [p[0] + (b[i].points[k][0] - p[0]) * t, p[1] + (b[i].points[k][1] - p[1]) * t, p[2]] as Pt),
  }));
}
