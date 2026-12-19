import type { Asset, BoardDoc, ConnectorEl, El, NoteEl, Paper, RulingInk, ShapeEl } from '../model/types';
import { CM, INK, MM } from '../model/types';
import { layerView } from '../model/layers';
import { bbox, CHECK_INDENT, connectorPath, intersects, isLineShape, LINE_H, NOTE_PAD, noteLayout, polyPts, shapeMeasure, TEXT_FONT, type Box } from './geom';

const MONO = '"Atkinson Hyperlegible Mono", ui-monospace, monospace';
import { BRUSHES, strokePath } from './stroke';
import { latexImage } from './latex';
import { get3D } from './three3d';

export interface Camera { x: number; y: number; z: number }

export const PAPER: Record<Paper, { bg: string; desk: string; dark: boolean; ink: string; label: string }> = {
  blanco: { bg: '#FBFCFE', desk: '#EDF0F5', dark: false, ink: INK.negro, label: 'Hoja blanca' },
  negra: { bg: '#16181D', desk: '#0E1013', dark: true, ink: INK.tiza, label: 'Pizarra negra' },
  verde: { bg: '#1E4636', desk: '#163428', dark: true, ink: INK.tiza, label: 'Pizarra verde' },
};
export const RULING_INK: Record<RulingInk, { light: string; dark: string; label: string }> = {
  naranja: { light: '240,100,42', dark: '255,160,110', label: 'Naranja' },
  azul: { light: '47,111,222', dark: '140,180,255', label: 'Azul' },
  verde: { light: '34,150,100', dark: '130,220,170', label: 'Verde' },
  gris: { light: '110,120,140', dark: '190,196,208', label: 'Gris' },
};

/** Separación del renglón de escritura para cada rayado, en unidades de mundo. */
export function lineSpacing(doc: BoardDoc): number { return doc.ruling === 'renglones' ? 8 * MM : CM; }

/** En pizarras oscuras la tinta negra se dibuja como tiza (y al revés). */
export function inkFor(color: string, dark: boolean): string {
  if (dark && color.toUpperCase() === INK.negro) return INK.tiza;
  if (!dark && color.toUpperCase() === INK.tiza) return INK.negro;
  return color;
}

function vlines(ctx: CanvasRenderingContext2D, cam: Camera, vw: number, vh: number, step: number, style: string, skip = 0) {
  ctx.fillStyle = style;
  const first = Math.floor(cam.x / step) * step;
  for (let x = first; (x - cam.x) * cam.z < vw; x += step) {
    if (skip && Math.round(x / step) % skip === 0) continue;
    ctx.fillRect(Math.round((x - cam.x) * cam.z), 0, 1, vh);
  }
}
function hlines(ctx: CanvasRenderingContext2D, cam: Camera, vw: number, vh: number, step: number, style: string, skip = 0) {
  ctx.fillStyle = style;
  const first = Math.floor(cam.y / step) * step;
  for (let y = first; (y - cam.y) * cam.z < vh; y += step) {
    if (skip && Math.round(y / step) % skip === 0) continue;
    ctx.fillRect(0, Math.round((y - cam.y) * cam.z), vw, 1);
  }
}

/** Papel, rayado y límites de página. Coordenadas de pantalla (px CSS). */
export function drawPaper(ctx: CanvasRenderingContext2D, cam: Camera, vw: number, vh: number, doc: BoardDoc, opts: { pages?: boolean } = {}) {
  const paper = PAPER[doc.paper];
  const showPages = opts.pages !== false;
  ctx.fillStyle = showPages ? paper.desk : paper.bg;
  ctx.fillRect(0, 0, vw, vh);
  // la hoja: una columna del ancho de página; fuera de ella, el tablero
  const sx0 = Math.round((0 - cam.x) * cam.z), sx1 = Math.round((doc.page.w - cam.x) * cam.z);
  if (showPages) {
    ctx.fillStyle = paper.bg;
    ctx.fillRect(sx0, 0, sx1 - sx0, vh);
  }
  const rgb = RULING_INK[doc.rulingInk][paper.dark ? 'dark' : 'light'];
  const a = (v: number) => `rgba(${rgb},${paper.dark ? v * 0.8 : v})`;
  const z = cam.z;
  switch (doc.ruling) {
    case 'milimetrado':
      if (MM * z >= 5) { vlines(ctx, cam, vw, vh, MM, a(0.13), 5); hlines(ctx, cam, vw, vh, MM, a(0.13), 5); }
      if (5 * MM * z >= 7) { vlines(ctx, cam, vw, vh, 5 * MM, a(0.26), 2); hlines(ctx, cam, vw, vh, 5 * MM, a(0.26), 2); }
      if (CM * z >= 5) { vlines(ctx, cam, vw, vh, CM, a(0.5)); hlines(ctx, cam, vw, vh, CM, a(0.5)); }
      else { vlines(ctx, cam, vw, vh, 5 * CM, a(0.4)); hlines(ctx, cam, vw, vh, 5 * CM, a(0.4)); }
      break;
    case 'cuadricula':
      if (5 * MM * z >= 5) { vlines(ctx, cam, vw, vh, 5 * MM, a(0.3)); hlines(ctx, cam, vw, vh, 5 * MM, a(0.3)); }
      else { vlines(ctx, cam, vw, vh, 5 * CM, a(0.3)); hlines(ctx, cam, vw, vh, 5 * CM, a(0.3)); }
      break;
    case 'renglones':
      if (8 * MM * z >= 5) hlines(ctx, cam, vw, vh, 8 * MM, a(0.42));
      break;
    case 'puntos': {
      const step = CM / 2;
      if (step * z >= 7) {
        ctx.fillStyle = a(0.6);
        const fx = Math.floor(cam.x / step) * step, fy = Math.floor(cam.y / step) * step;
        for (let y = fy; (y - cam.y) * z < vh; y += step) for (let x = fx; (x - cam.x) * z < vw; x += step) ctx.fillRect(Math.round((x - cam.x) * z) - 1, Math.round((y - cam.y) * z) - 1, 2, 2);
      }
      break;
    }
  }
  if (showPages) {
    // el tablero tapa el rayado fuera de la hoja
    ctx.fillStyle = paper.desk;
    if (sx0 > 0) ctx.fillRect(0, 0, sx0, vh);
    if (sx1 < vw) ctx.fillRect(sx1, 0, vw - sx1, vh);
    // la hoja empieza arriba: por encima de la página 1 solo hay tablero
    const top = Math.max(0, Math.round((0 - cam.y) * z));
    if (top > 0) ctx.fillRect(0, 0, vw, top);
    const seam = paper.dark ? 'rgba(255,255,255,.22)' : 'rgba(24,50,126,.28)';
    ctx.fillStyle = seam;
    ctx.fillRect(sx0 - 1, top, 1, vh - top); ctx.fillRect(sx1, top, 1, vh - top);
    if (top > 0) ctx.fillRect(sx0 - 1, top - 1, sx1 - sx0 + 2, 1);
    // saltos de página: costura discontinua
    const first = Math.max(1, Math.floor(cam.y / doc.page.h)) * doc.page.h;
    for (let y = first; (y - cam.y) * z < vh; y += doc.page.h) {
      const sy = Math.round((y - cam.y) * z);
      for (let x = Math.max(0, sx0); x < Math.min(vw, sx1); x += 10) ctx.fillRect(x, sy, 5, 1);
    }
  }
}

const imgCache = new Map<string, HTMLImageElement>();
let onImage: () => void = () => {};
export function onImageReady(fn: () => void) { onImage = fn; }
export function assetImage(id: string, assets: Record<string, Asset>): HTMLImageElement | null {
  let img = imgCache.get(id);
  if (!img) {
    const a = assets[id]; if (!a) return null;
    img = new Image(); img.onload = () => onImage(); img.src = a.data; imgCache.set(id, img);
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function shapePath(ctx: CanvasRenderingContext2D, el: ShapeEl) {
  const b = bbox(el);
  ctx.beginPath();
  switch (el.shape) {
    case 'rect': ctx.rect(b.x, b.y, b.w, b.h); break;
    case 'ellipse': ctx.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2); break;
    case 'round': {
      const r = Math.min(Math.min(b.w, b.h) / 2, 4 * MM);
      if (ctx.roundRect) ctx.roundRect(b.x, b.y, b.w, b.h, r); else ctx.rect(b.x, b.y, b.w, b.h);
      break;
    }
    default: {
      const p = polyPts(el);
      if (p) { ctx.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]); ctx.closePath(); }
      else { ctx.moveTo(el.x, el.y); ctx.lineTo(el.x + el.w, el.y + el.h); }
    }
  }
}

/** Remates de un segmento: puntas de flecha o los topes de una cota. Siempre en trazo continuo. */
function shapeEnds(ctx: CanvasRenderingContext2D, el: ShapeEl) {
  const x1 = el.x + el.w, y1 = el.y + el.h, ang = Math.atan2(el.h, el.w);
  ctx.beginPath();
  if (el.shape === 'dim') {
    const t = Math.max(7, el.size * 2.8), nx = -Math.sin(ang) * t, ny = Math.cos(ang) * t;
    ctx.moveTo(el.x - nx, el.y - ny); ctx.lineTo(el.x + nx, el.y + ny);
    ctx.moveTo(x1 - nx, y1 - ny); ctx.lineTo(x1 + nx, y1 + ny);
    return;
  }
  const l = Math.max(10, el.size * 4);
  const head = (x: number, y: number, a: number) => {
    ctx.moveTo(x - l * Math.cos(a - 0.42), y - l * Math.sin(a - 0.42)); ctx.lineTo(x, y);
    ctx.lineTo(x - l * Math.cos(a + 0.42), y - l * Math.sin(a + 0.42));
  };
  head(x1, y1, ang);
  if (el.shape === 'arrow2') head(el.x, el.y, ang + Math.PI);
}

/** La cota escribe su largo real sobre la línea, siempre legible de izquierda a derecha. */
function dimLabel(ctx: CanvasRenderingContext2D, el: ShapeEl, color: string) {
  if (Math.hypot(el.w, el.h) < 12) return;
  let ang = Math.atan2(el.h, el.w); if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;
  const fs = Math.max(12, el.size * 4.4);
  ctx.save();
  ctx.translate(el.x + el.w / 2, el.y + el.h / 2); ctx.rotate(ang);
  ctx.font = `500 ${fs}px ${MONO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = color;
  ctx.fillText(shapeMeasure(el), 0, -(el.size / 2 + fs * 0.4));
  ctx.restore();
}

const rgbOf = (hex: string): [number, number, number] => { const m = /^#?([0-9a-f]{6})$/i.exec(hex); const n = m ? parseInt(m[1], 16) : 0x808080; return [n >> 16, (n >> 8) & 255, n & 255]; };
/** Papel de una nota: su color rebajado con el de la hoja, opaco para tapar el rayado; y la tinta que mejor se lee encima. */
export function noteColors(color: string, dark: boolean): { fill: string; ink: string; edge: string } {
  const edge = inkFor(color, dark);
  const c = rgbOf(edge), p = rgbOf(dark ? '#16181D' : '#FFFFFF'), k = dark ? 0.5 : 0.36;
  const m = c.map((v, i) => Math.round(v * k + p[i] * (1 - k)));
  const lin = m.map((v) => { const u = v / 255; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; });
  const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return { fill: `rgb(${m.join(',')})`, ink: lum > 0.2 ? INK.negro : INK.tiza, edge };
}

function drawNote(ctx: CanvasRenderingContext2D, el: NoteEl, dark: boolean) {
  const c = noteColors(el.color, dark);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(el.x, el.y, el.w, el.h, 4); else ctx.rect(el.x, el.y, el.w, el.h);
  ctx.fillStyle = c.fill; ctx.fill();
  ctx.strokeStyle = c.edge; ctx.lineWidth = 1.25; ctx.stroke();
  if (el.text) {
    const { fs, lines } = noteLayout(el);
    ctx.save();
    ctx.beginPath(); ctx.rect(el.x, el.y, el.w, el.h); ctx.clip();
    ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    lines.forEach((l, i) => {
      const top = el.y + NOTE_PAD + i * fs * LINE_H;
      const box = l.kind === 'todo' || l.kind === 'done';
      const tx = el.x + NOTE_PAD + (box ? fs * CHECK_INDENT : 0);
      ctx.fillStyle = c.ink; ctx.globalAlpha = l.kind === 'done' ? 0.55 : 1;
      ctx.font = `${l.kind === 'head' ? 700 : 500} ${fs}px ${TEXT_FONT}`;
      ctx.fillText(l.t, tx, top + fs * 0.12);
      if (box && l.first) {
        // la casilla: un cuadrito con esquinas suaves; marcada, lleva un visto
        const s = fs * 0.82, bx = el.x + NOTE_PAD, by = top + fs * 0.24;
        ctx.globalAlpha = 1; ctx.strokeStyle = c.ink; ctx.lineWidth = Math.max(1.2, fs * 0.08);
        ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(bx, by, s, s, s * 0.2); else ctx.rect(bx, by, s, s); ctx.stroke();
        if (l.kind === 'done') {
          ctx.lineWidth = Math.max(1.6, fs * 0.12); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(bx + s * 0.2, by + s * 0.52); ctx.lineTo(bx + s * 0.42, by + s * 0.74); ctx.lineTo(bx + s * 0.82, by + s * 0.26); ctx.stroke();
        }
      }
      if (l.kind === 'done' && l.t) {
        // lo hecho se tacha, como en papel
        const w = ctx.measureText(l.t).width;
        ctx.globalAlpha = 0.55; ctx.strokeStyle = c.ink; ctx.lineWidth = Math.max(1, fs * 0.07);
        ctx.beginPath(); ctx.moveTo(tx, top + fs * 0.66); ctx.lineTo(tx + w, top + fs * 0.66); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
    ctx.restore();
  }
  if (el.votes) {
    // votos: una ficha redonda en la esquina, como los puntos adhesivos de un taller
    const r = 13, cx = el.x + el.w - r - 5, cy = el.y + el.h - r - 5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = dark ? '#C9D3F2' : '#18327E'; ctx.fill();
    ctx.fillStyle = dark ? '#10131A' : '#FFFFFF'; ctx.font = `700 15px ${TEXT_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(el.votes), cx, cy + 1); ctx.textAlign = 'left';
  }
}

function drawConnector(ctx: CanvasRenderingContext2D, el: ConnectorEl, dark: boolean) {
  const p = connectorPath(el);
  ctx.strokeStyle = inkFor(el.color, dark); ctx.lineWidth = el.size; ctx.lineJoin = 'round'; ctx.lineCap = el.dash ? 'butt' : 'round';
  ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
  // los codos se redondean un poco para que el recorrido se lea de un trazo
  for (let i = 1; i < p.length - 1; i++) {
    const r = Math.min(8, Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 2, Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / 2);
    ctx.arcTo(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], r);
  }
  ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
  if (el.dash) ctx.setLineDash([el.size * 3.2, el.size * 2.4]);
  ctx.stroke();
  if (el.dash) ctx.setLineDash([]);
  if (el.heads === 'none') return;
  const l = Math.max(10, el.size * 4);
  const head = (tip: number[], from: number[]) => {
    const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
    ctx.moveTo(tip[0] - l * Math.cos(a - 0.42), tip[1] - l * Math.sin(a - 0.42)); ctx.lineTo(tip[0], tip[1]);
    ctx.lineTo(tip[0] - l * Math.cos(a + 0.42), tip[1] - l * Math.sin(a + 0.42));
  };
  // la punta mira según el último tramo que tenga largo
  const prev = (tip: number[], pts: number[][]) => pts.find((q) => Math.hypot(q[0] - tip[0], q[1] - tip[1]) > 0.5) ?? tip;
  ctx.lineCap = 'round'; ctx.beginPath();
  const end = p[p.length - 1];
  head(end, prev(end, [...p].reverse()));
  if (el.heads === 'both') head(p[0], prev(p[0], p));
  ctx.stroke();
}

export interface Env { dark: boolean; assets: Record<string, Asset>; /** px de dispositivo por unidad de mundo */ scale: number; ink: string }

export function drawEl(ctx: CanvasRenderingContext2D, el: El, env: Env) {
  switch (el.type) {
    case 'stroke': {
      const b = BRUSHES[el.brush];
      ctx.fillStyle = inkFor(el.color, env.dark);
      if (b.alpha < 1) { ctx.globalAlpha = b.alpha; ctx.globalCompositeOperation = env.dark ? 'screen' : 'multiply'; }
      ctx.fill(strokePath(el));
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      break;
    }
    case 'shape': {
      shapePath(ctx, el);
      const color = inkFor(el.color, env.dark);
      const segment = isLineShape(el.shape);
      if (el.fill && !segment) { ctx.fillStyle = el.fill; ctx.globalAlpha = 0.22; ctx.fill(); ctx.globalAlpha = 1; }
      ctx.strokeStyle = color; ctx.lineWidth = el.size; ctx.lineCap = el.dash ? 'butt' : 'round'; ctx.lineJoin = 'round';
      if (el.dash) ctx.setLineDash([el.size * 3.2, el.size * 2.4]);
      ctx.stroke();
      if (el.dash) ctx.setLineDash([]);
      if (segment && el.shape !== 'line') { ctx.lineCap = 'round'; shapeEnds(ctx, el); ctx.stroke(); }
      if (el.shape === 'dim') dimLabel(ctx, el, color);
      break;
    }
    case 'text': {
      ctx.fillStyle = inkFor(el.color, env.dark);
      ctx.font = `500 ${el.fontSize}px ${TEXT_FONT}`; ctx.textBaseline = 'top';
      el.text.split('\n').forEach((l, i) => ctx.fillText(l, el.x, el.y + i * el.fontSize * 1.3 + el.fontSize * 0.12));
      break;
    }
    case 'latex': {
      const img = latexImage(el.tex, inkFor(el.color, env.dark));
      const b = bbox(el);
      if (img) ctx.drawImage(img, b.x, b.y, b.w, b.h);
      else { ctx.fillStyle = env.dark ? 'rgba(255,255,255,.12)' : 'rgba(24,50,126,.08)'; ctx.fillRect(b.x, b.y, b.w, b.h); }
      break;
    }
    case 'note': drawNote(ctx, el, env.dark); break;
    case 'connector': drawConnector(ctx, el, env.dark); break;
    case 'image': {
      const img = assetImage(el.asset, env.assets);
      if (img) ctx.drawImage(img, el.x, el.y, el.w, el.h);
      else { ctx.fillStyle = 'rgba(128,128,128,.15)'; ctx.fillRect(el.x, el.y, el.w, el.h); }
      break;
    }
    case 'model3d': {
      const r = get3D(el, env.assets, el.w * env.scale, el.h * env.scale, env.ink);
      if (r.canvas) ctx.drawImage(r.canvas, el.x, el.y, el.w, el.h);
      if (r.status !== 'ok') {
        ctx.strokeStyle = env.dark ? 'rgba(255,255,255,.35)' : 'rgba(24,50,126,.35)'; ctx.lineWidth = 1 / env.scale * (window.devicePixelRatio || 1);
        ctx.setLineDash([6, 5]); ctx.strokeRect(el.x, el.y, el.w, el.h); ctx.setLineDash([]);
        ctx.fillStyle = env.ink; ctx.font = `500 14px ${TEXT_FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
        ctx.fillText(r.status === 'loading' ? 'Preparando el objeto 3D…' : (r.message ?? 'No se pudo mostrar'), el.x + el.w / 2, el.y + el.h / 2, el.w - 16);
        ctx.textAlign = 'left';
      }
      break;
    }
  }
}

export function drawEls(ctx: CanvasRenderingContext2D, els: El[], env: Env, view?: Box, hidden?: Set<string>) {
  for (const el of els) {
    if (hidden?.has(el.id)) continue;
    if (view && !intersects(bbox(el), view)) continue;
    drawEl(ctx, el, env);
  }
}

/** Dibuja una región del documento en un lienzo nuevo (exportar, miniaturas, IA). */
export function renderRegion(doc: BoardDoc, region: Box, scale: number, opts: { paper?: boolean; els?: El[]; bg?: string; forceLight?: boolean } = {}): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(region.w * scale)); canvas.height = Math.max(1, Math.round(region.h * scale));
  const ctx = canvas.getContext('2d')!;
  const paper = PAPER[opts.forceLight ? 'blanco' : doc.paper];
  if (opts.paper !== false) drawPaper(ctx, { x: region.x, y: region.y, z: scale }, canvas.width, canvas.height, opts.forceLight ? { ...doc, paper: 'blanco' } : doc, { pages: false });
  else { ctx.fillStyle = opts.bg ?? paper.bg; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.setTransform(scale, 0, 0, scale, -region.x * scale, -region.y * scale);
  drawEls(ctx, opts.els ?? layerView(doc).visible, { dark: paper.dark, assets: doc.assets, scale, ink: paper.ink }, region);
  return canvas;
}
