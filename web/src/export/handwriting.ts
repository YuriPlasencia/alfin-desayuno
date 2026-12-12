// Letra a mano → LaTeX al exportar: junta los trazos en bloques de escritura y pide
// al servidor la lectura de cada uno. No cambia la pizarra.
import type { BoardDoc, StrokeEl } from '../model/types';
import { CM } from '../model/types';
import { layerView } from '../model/layers';
import { bbox, union, type Box } from '../engine/geom';
import { renderRegion } from '../engine/render';
import { ApiError, type PagesLeft } from '../data/api';
import { readLatex } from '../ai/read';

export interface Block { strokes: StrokeEl[]; box: Box }
export interface Reading {
  /** bloques leídos, con su sitio en la hoja para ordenarlos con el resto */
  read: { x: number; y: number; tex: string }[];
  /** trazos que se quedaron sin convertir */
  unread: number;
  blocks: number;
  /** bloques que el modelo no supo leer (un dibujo, un garabato) */
  failed: number;
  /** páginas que quedan este mes con la IA de Juntay (la respuesta más reciente) */
  pages?: PagesLeft;
  /** lo que detuvo la lectura: sin credenciales, sin conexión, límite de uso… */
  error?: Error;
}

/**
 * Bloques de escritura: los trazos cercanos se leen juntos. La holgura horizontal une las
 * palabras de un renglón; la vertical une renglones seguidos (un desarrollo) pero no párrafos.
 */
export function handwritingBlocks(doc: BoardDoc): Block[] {
  const strokes = layerView(doc).visible.filter((e): e is StrokeEl => e.type === 'stroke' && e.brush !== 'resaltador');
  const boxes = strokes.map(bbox);
  const mx = 1.2 * CM, my = 0.35 * CM;
  const parent = strokes.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j];
      if (a.x - mx < b.x + b.w && a.x + a.w + mx > b.x && a.y - my < b.y + b.h && a.y + a.h + my > b.y) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, StrokeEl[]>();
  strokes.forEach((s, i) => { const r = find(i); const g = groups.get(r); if (g) g.push(s); else groups.set(r, [s]); });
  return [...groups.values()].map((g) => ({ strokes: g, box: union(g.map(bbox))! }))
    .sort((a, b) => Math.round(a.box.y / CM) - Math.round(b.box.y / CM) || a.box.x - b.box.x);
}

// Una lectura ya hecha no se vuelve a pedir mientras el bloque tenga los mismos trazos.
const cache = new Map<string, string>();
const keyOf = (b: Block) => b.strokes.map((s) => `${s.id}:${s.points.length}`).join('|');

function blockPNG(doc: BoardDoc, b: Block): string {
  const pad = 24, region = { x: b.box.x - pad, y: b.box.y - pad, w: b.box.w + pad * 2, h: b.box.h + pad * 2 };
  const scale = Math.min(3, 1600 / Math.max(region.w, region.h));
  return renderRegion(doc, region, scale, { paper: false, els: b.strokes, forceLight: true, bg: '#ffffff' }).toDataURL('image/png');
}

/** Lee los bloques de tres en tres. Un bloque ilegible se salta; cualquier otro fallo detiene la lectura. */
export async function readHandwriting(doc: BoardDoc, blocks: Block[], onProgress: (done: number, total: number) => void): Promise<Reading> {
  const out: Reading = { read: [], unread: 0, blocks: blocks.length, failed: 0 };
  let next = 0, done = 0;
  const worker = async () => {
    while (next < blocks.length && !out.error) {
      const b = blocks[next++], key = keyOf(b);
      try {
        let tex = cache.get(key);
        if (tex === undefined) {
          // la página de la hoja donde está el bloque: cuenta para el tope de páginas del plan
          const page = Math.max(0, Math.floor((b.box.y + b.box.h / 2) / doc.page.h));
          const r = await readLatex(blockPNG(doc, b), doc.id, page);
          tex = r.latex; cache.set(key, tex);
          if (r.pages && (!out.pages || r.pages.used >= out.pages.used)) out.pages = r.pages;
        }
        out.read.push({ x: b.box.x, y: b.box.y, tex });
      } catch (e) {
        out.unread += b.strokes.length;
        if (e instanceof ApiError && e.status === 422) out.failed++;
        else out.error ??= e instanceof Error ? e : new Error('No se pudo leer tu letra.');
      }
      onProgress(++done, blocks.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  // los bloques que no llegaron a pedirse también quedan sin convertir
  for (let i = next; i < blocks.length; i++) out.unread += blocks[i].strokes.length;
  return out;
}
