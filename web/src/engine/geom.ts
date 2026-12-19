import type { ConnectorEl, El, NoteEl, Pt, ShapeEl, ShapeKind, ShapeTool, StrokeEl, Vec } from '../model/types';
import { CM, uid } from '../model/types';
import { latexSize } from './latex';

export interface Box { x: number; y: number; w: number; h: number }

const boxCache = new WeakMap<El, Box>();
let measureCtx: CanvasRenderingContext2D | null = null;
export const TEXT_FONT = '"Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", system-ui, sans-serif';

export function textMetrics(text: string, fontSize: number): { w: number; h: number; lines: string[] } {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')!;
  measureCtx.font = `500 ${fontSize}px ${TEXT_FONT}`;
  const lines = text.split('\n');
  let w = 0;
  for (const l of lines) w = Math.max(w, measureCtx.measureText(l || ' ').width);
  return { w, h: lines.length * fontSize * 1.3, lines };
}

export function bbox(el: El): Box {
  const c = boxCache.get(el);
  if (c) return c;
  let b: Box;
  switch (el.type) {
    case 'stroke': {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of el.points) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      const r = el.size / 2;
      b = { x: x0 - r, y: y0 - r, w: x1 - x0 + el.size, h: y1 - y0 + el.size };
      break;
    }
    case 'shape': {
      const x = Math.min(el.x, el.x + el.w), y = Math.min(el.y, el.y + el.h);
      b = { x, y, w: Math.abs(el.w), h: Math.abs(el.h) };
      break;
    }
    case 'text': { const m = textMetrics(el.text, el.fontSize); b = { x: el.x, y: el.y, w: m.w, h: m.h }; break; }
    case 'latex': {
      const s = latexSize(el.tex, el.fontSize);
      // el tamaño real llega al renderizar: no se cachea hasta entonces
      if (!s) return { x: el.x, y: el.y, w: Math.max(40, el.tex.length * el.fontSize * 0.4), h: el.fontSize * 1.8 };
      b = { x: el.x, y: el.y, w: s.w, h: s.h };
      break;
    }
    case 'connector': {
      const p = connectorPath(el);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const q of p) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
      b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      break;
    }
    default: b = { x: el.x, y: el.y, w: el.w, h: el.h };
  }
  boxCache.set(el, b);
  return b;
}

export function union(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export const boxOf = (els: El[]) => union(els.map(bbox));
/**
 * Renglón de escritura de un trazo: los trazos vecinos que forman con él una misma línea
 * (letras, signos, subíndices, la raya de una fracción). Sirve para tomar una ecuación de un toque.
 */
export function writingLine(seed: StrokeEl, strokes: StrokeEl[]): StrokeEl[] {
  if (seed.brush === 'resaltador') return [seed];
  const near = (a: Box, b: Box) => {
    const tall = Math.max(a.h, b.h), short = Math.min(a.h, b.h);
    // huecos entre las cajas; en negativo, lo que se solapan
    const hGap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
    const vGap = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
    // uno a la altura del otro: letras y signos del mismo renglón, con el hueco de una palabra
    if (hGap <= Math.max(1.2 * CM, tall) && -vGap >= 0.4 * short) return true;
    // algo pequeño pegado a algo grande: exponente, tilde, raya de fracción. Dos letras altas que
    // solo se rozan son de renglones distintos y no cuentan.
    const tight = Math.max(0.2 * CM, 0.2 * tall);
    return short <= 0.5 * tall && hGap <= tight && vGap <= tight;
  };
  const rest = new Map<StrokeEl, Box>();
  for (const s of strokes) if (s !== seed && s.brush !== 'resaltador') rest.set(s, bbox(s));
  const line = [seed], queue = [bbox(seed)];
  while (queue.length) {
    const a = queue.pop()!;
    for (const [s, b] of rest) if (near(a, b)) { rest.delete(s); line.push(s); queue.push(b); }
  }
  // el resaltado que cubre el renglón se va con él
  const box = union(line.map(bbox))!;
  for (const s of strokes) {
    if (s.brush !== 'resaltador') continue;
    const b = bbox(s);
    const w = Math.min(box.x + box.w, b.x + b.w) - Math.max(box.x, b.x), h = Math.min(box.y + box.h, b.y + b.h) - Math.max(box.y, b.y);
    if (w > 0 && h > 0 && w * h >= 0.5 * b.w * b.h) line.push(s);
  }
  return line;
}

export const intersects = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const contains = (b: Box, x: number, y: number, pad = 0) => x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;

export function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function hitStroke(el: StrokeEl, x: number, y: number, tol: number): boolean {
  const r = el.size / 2 + tol;
  const p = el.points;
  if (p.length === 1) return Math.hypot(x - p[0][0], y - p[0][1]) <= r;
  for (let i = 1; i < p.length; i++) if (distSeg(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) <= r) return true;
  return false;
}

function hitShape(el: ShapeEl, x: number, y: number, tol: number): boolean {
  const r = el.size / 2 + tol;
  if (isLineShape(el.shape)) return distSeg(x, y, el.x, el.y, el.x + el.w, el.y + el.h) <= r;
  const b = bbox(el);
  if (!contains(b, x, y, r)) return false;
  if (el.fill) return true;
  if (el.shape === 'rect' || el.shape === 'round') return !contains({ x: b.x + r, y: b.y + r, w: b.w - 2 * r, h: b.h - 2 * r }, x, y) || b.w < 2 * r || b.h < 2 * r;
  if (el.shape === 'ellipse') {
    const rx = b.w / 2, ry = b.h / 2; if (rx < 1 || ry < 1) return true;
    const nx = (x - (b.x + rx)) / rx, ny = (y - (b.y + ry)) / ry;
    const d = Math.hypot(nx, ny);
    return Math.abs(d - 1) * Math.min(rx, ry) <= r;
  }
  const p = polyPts(el);
  if (!p) return true;
  return p.some((a, i) => { const c = p[(i + 1) % p.length]; return distSeg(x, y, a[0], a[1], c[0], c[1]) <= r; });
}

/** Figuras que son un segmento entre dos puntos (w y h pueden ser negativos). */
export const isLineShape = (s: ShapeTool) => s === 'line' || s === 'arrow' || s === 'arrow2' || s === 'dim' || s === 'connector';

/** Recorrido de un conector: recto, o en codo con el tramo central a medio camino. */
export function connectorPath(el: ConnectorEl): Vec[] {
  const a: Vec = [el.x, el.y], b: Vec = [el.x + el.w, el.y + el.h];
  if (!el.elbow || Math.abs(el.w) < 0.5 || Math.abs(el.h) < 0.5) return [a, b];
  if (el.axis === 'v') { const my = el.y + el.h / 2; return [a, [a[0], my], [b[0], my], b]; }
  const mx = el.x + el.w / 2; return [a, [mx, a[1]], [mx, b[1]], b];
}

// Polígonos en coordenadas 0..1 de su caja. La estrella de cinco puntas se normaliza para llenarla.
const STAR: [number, number][] = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.4 : 1;
  return [(r * Math.cos(a) + 0.951) / 1.902, (r * Math.sin(a) + 1) / 1.809];
});
const POLY: Partial<Record<ShapeKind, [number, number][]>> = {
  triangle: [[0.5, 0], [1, 1], [0, 1]],
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  star: STAR,
};
export function polyPts(el: ShapeEl): [number, number][] | null {
  const p = POLY[el.shape]; if (!p) return null;
  const b = bbox(el);
  return p.map(([u, v]) => [b.x + u * b.w, b.y + v * b.h]);
}

const cmFmt = new Intl.NumberFormat('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Medida real de una figura: largo de un segmento o ancho × alto, en centímetros. */
export function shapeMeasure(el: ShapeEl): string {
  const cm = (u: number) => cmFmt.format(Math.abs(u) / CM);
  return isLineShape(el.shape) ? `${cm(Math.hypot(el.w, el.h))} cm` : `${cm(el.w)} × ${cm(el.h)} cm`;
}

export function hit(el: El, x: number, y: number, tol: number): boolean {
  const b = bbox(el);
  if (!contains(b, x, y, tol + (el.type === 'connector' ? el.size / 2 : 0))) return false;
  if (el.type === 'stroke') return hitStroke(el, x, y, tol);
  if (el.type === 'shape') return hitShape(el, x, y, tol);
  if (el.type === 'connector') {
    const p = connectorPath(el), r = el.size / 2 + tol;
    for (let i = 1; i < p.length; i++) if (distSeg(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) <= r) return true;
    return false;
  }
  return true;
}

export function translate<T extends El>(el: T, dx: number, dy: number): T {
  if (el.type === 'stroke') return { ...el, points: el.points.map((p) => [p[0] + dx, p[1] + dy, p[2]] as Pt) };
  return { ...el, x: (el as ShapeEl).x + dx, y: (el as ShapeEl).y + dy };
}

/**
 * La hoja empieza en (0, 0). Lo que haya quedado por encima baja páginas enteras, para no mover
 * los saltos de página, y lo que haya a la izquierda entra en centímetros enteros, para no
 * descuadrarlo del rayado. Devuelve null si no hay nada que mover.
 */
export function anchorEls(els: El[], pageH: number): El[] | null {
  const b = boxOf(els); if (!b) return null;
  const dx = b.x < -CM ? Math.ceil(-b.x / CM) * CM : 0;
  const dy = b.y < -CM ? Math.ceil(-b.y / pageH) * pageH : 0;
  return dx || dy ? els.map((e) => translate(e, dx, dy)) : null;
}

/** Escala respecto a un origen (ox, oy). */
export function scaleEl<T extends El>(el: T, ox: number, oy: number, sx: number, sy: number): T {
  const fx = (x: number) => ox + (x - ox) * sx, fy = (y: number) => oy + (y - oy) * sy;
  const s = Math.sqrt(Math.abs(sx * sy)) || 1;
  switch (el.type) {
    case 'stroke': return { ...el, size: Math.max(0.5, el.size * s), points: el.points.map((p) => [fx(p[0]), fy(p[1]), p[2]] as Pt) };
    case 'shape':
    case 'connector': return { ...el, x: fx(el.x), y: fy(el.y), w: el.w * sx, h: el.h * sy };
    case 'text':
    case 'latex': return { ...el, x: fx(el.x), y: fy(el.y), fontSize: Math.max(6, el.fontSize * s) };
    default: {
      const e = el as Extract<El, { w: number }>;
      const x = fx(e.x), y = fy(e.y), w = e.w * sx, h = e.h * sy;
      return { ...el, x: Math.min(x, x + w), y: Math.min(y, y + h), w: Math.abs(w), h: Math.abs(h) } as T;
    }
  }
}

export function pathLength(p: Pt[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return l;
}

/** Copias con identidad nueva. Los conectores copiados se pegan a las copias; si su elemento no viaja, ese extremo queda suelto. */
export function cloneEls(els: El[], dx: number, dy: number): El[] {
  const ids = new Map(els.map((e) => [e.id, uid()]));
  const groups = new Map<string, string>(); // cada grupo copiado es un grupo nuevo
  for (const e of els) if (e.group && !groups.has(e.group)) groups.set(e.group, uid());
  return els.map((e) => {
    const c = { ...translate(e, dx, dy), id: ids.get(e.id)!, group: e.group ? groups.get(e.group) : undefined };
    return c.type === 'connector' ? { ...c, from: (c.from && ids.get(c.from)) ?? null, to: (c.to && ids.get(c.to)) ?? null } : c;
  });
}

// ---- notas adhesivas --------------------------------------------------------
export const NOTE_PAD = 12;
export const NOTE_FONT = 22;
/** Renglón ya partido de una nota. `todo`/`done` son casillas de una lista; `head`, un título en negrita. */
export interface NoteLine { t: string; kind: 'text' | 'todo' | 'done' | 'head'; /** primer renglón de su párrafo (ahí va la casilla) */ first: boolean; /** párrafo del texto al que pertenece */ para: number }
export interface NoteLayout { fs: number; lines: NoteLine[] }
let noteCache = new WeakMap<NoteEl, NoteLayout>();
if (typeof document !== 'undefined') void document.fonts?.ready.then(() => { noteCache = new WeakMap(); });

const CHECK_RE = /^\[( |x|X)\]\s?/;
/** Qué es un párrafo de nota: «[ ] algo» es una casilla por marcar, «[x] algo» una marcada y «# algo» un título. */
export function noteParagraph(p: string): { kind: NoteLine['kind']; t: string } {
  const m = CHECK_RE.exec(p);
  if (m) return { kind: m[1] === ' ' ? 'todo' : 'done', t: p.slice(m[0].length) };
  if (/^#\s+/.test(p)) return { kind: 'head', t: p.replace(/^#\s+/, '') };
  return { kind: 'text', t: p };
}
/** Sangría del texto de una casilla, en veces el tamaño de letra. */
export const CHECK_INDENT = 1.25;
export const LINE_H = 1.3;

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (ctx.measureText(next).width <= maxW) { line = next; continue; }
    if (line) out.push(line);
    // una palabra más ancha que la nota se parte por letras
    let rest = word;
    while (rest.length > 1 && ctx.measureText(rest).width > maxW) {
      let n = rest.length - 1;
      while (n > 1 && ctx.measureText(rest.slice(0, n)).width > maxW) n--;
      out.push(rest.slice(0, n)); rest = rest.slice(n);
    }
    line = rest;
  }
  out.push(line);
  return out;
}

/** Texto de la nota: se parte en renglones y baja de tamaño hasta caber en el papel. */
export function noteLayout(el: NoteEl): NoteLayout {
  const c = noteCache.get(el);
  if (c) return c;
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')!;
  const maxW = Math.max(8, el.w - NOTE_PAD * 2), maxH = Math.max(8, el.h - NOTE_PAD * 2);
  let fs = NOTE_FONT, lines: NoteLine[] = [];
  for (;;) {
    lines = [];
    el.text.split('\n').forEach((raw, para) => {
      const p = noteParagraph(raw);
      const box = p.kind === 'todo' || p.kind === 'done';
      measureCtx!.font = `${p.kind === 'head' ? 700 : 500} ${fs}px ${TEXT_FONT}`;
      wrap(measureCtx!, p.t, Math.max(8, maxW - (box ? fs * CHECK_INDENT : 0))).forEach((t, i) => lines.push({ t, kind: p.kind, first: i === 0, para }));
    });
    if (lines.length * fs * LINE_H <= maxH || fs <= 9) break;
    fs = Math.max(9, fs * 0.92);
  }
  const r = { fs, lines };
  noteCache.set(el, r);
  return r;
}

/** Párrafo cuya casilla cae en (x, y), o null. La zona de toque es más ancha que la casilla para el dedo. */
export function noteCheckAt(el: NoteEl, x: number, y: number): number | null {
  const { fs, lines } = noteLayout(el);
  const lx = x - el.x - NOTE_PAD;
  if (lx < -NOTE_PAD || lx > fs * CHECK_INDENT + 6) return null;
  const i = Math.floor((y - el.y - NOTE_PAD) / (fs * LINE_H));
  const l = lines[i];
  return l && l.first && (l.kind === 'todo' || l.kind === 'done') ? l.para : null;
}

// ---- alinear y repartir -----------------------------------------------------
export type AlignOp = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hspace' | 'vspace';

/** Elementos que se pueden alinear: un conector pegado a algo no se mueve por su cuenta. */
export const alignable = (els: El[]) => els.filter((e) => !(e.type === 'connector' && (e.from || e.to)));

interface Unit { els: El[]; b: Box }
/** Piezas que se alinean: cada elemento suelto y cada grupo entero como una sola. */
export function alignUnits(els: El[]): Unit[] {
  const by = new Map<string, El[]>();
  for (const el of alignable(els)) { const k = el.group ?? el.id; const list = by.get(k); if (list) list.push(el); else by.set(k, [el]); }
  return [...by.values()].map((list) => ({ els: list, b: union(list.map(bbox))! }));
}

/**
 * Alinea los elementos contra una caja de referencia (la de todos ellos, salvo que se dé otra)
 * o reparte el espacio entre ellos. Devuelve solo los que cambian de sitio.
 */
export function alignEls(els: El[], op: AlignOp, ref?: Box): El[] {
  const units = alignUnits(els);
  const all = ref ?? union(units.map((u) => u.b));
  if (!all || !units.length) return [];
  const out: El[] = [];
  const move = (u: Unit, dx: number, dy: number) => { if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) for (const el of u.els) out.push(translate(el, dx, dy)); };
  if (op === 'hspace' || op === 'vspace') {
    if (units.length < 3) return [];
    const h = op === 'hspace';
    const pos = (b: Box) => (h ? b.x : b.y), len = (b: Box) => (h ? b.w : b.h);
    units.sort((a, c) => pos(a.b) + len(a.b) / 2 - (pos(c.b) + len(c.b) / 2));
    const first = units[0].b, last = units[units.length - 1].b;
    const gap = (pos(last) + len(last) - pos(first) - units.reduce((s, u) => s + len(u.b), 0)) / (units.length - 1);
    let at = pos(first);
    for (const u of units) { const d = at - pos(u.b); move(u, h ? d : 0, h ? 0 : d); at += len(u.b) + gap; }
    return out;
  }
  for (const u of units) {
    const { b } = u;
    switch (op) {
      case 'left': move(u, all.x - b.x, 0); break;
      case 'hcenter': move(u, all.x + all.w / 2 - (b.x + b.w / 2), 0); break;
      case 'right': move(u, all.x + all.w - (b.x + b.w), 0); break;
      case 'top': move(u, 0, all.y - b.y); break;
      case 'vcenter': move(u, 0, all.y + all.h / 2 - (b.y + b.h / 2)); break;
      case 'bottom': move(u, 0, all.y + all.h - (b.y + b.h)); break;
    }
  }
  return out;
}
