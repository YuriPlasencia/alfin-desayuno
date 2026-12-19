// Salidas del apunte: PDF, LaTeX, PNG y archivo .pizarra.
import type { BoardDoc, El } from '../model/types';
import { bbox, boxOf, type Box } from '../engine/geom';
import { layerView } from '../model/layers';
import { PAPER, renderRegion, assetImage, inkFor } from '../engine/render';
import { latexImageAsync, renderLatex } from '../engine/latex';
import { ensure3D } from '../engine/three3d';

/** Espera a que ecuaciones, imágenes y objetos 3D estén listos para dibujarse. */
export async function prepare(doc: BoardDoc): Promise<void> {
  const paper = PAPER[doc.paper];
  const jobs: Promise<unknown>[] = [];
  for (const el of doc.els) {
    if (el.type === 'latex') jobs.push(renderLatex(el.tex).then(() => latexImageAsync(el.tex, inkFor(el.color, paper.dark))));
    if (el.type === 'model3d') jobs.push(ensure3D(el, doc.assets, paper.ink));
    if (el.type === 'image') jobs.push(new Promise<void>((res) => { const tryIt = (n: number) => (assetImage(el.asset, doc.assets) || n > 60 ? res() : setTimeout(() => tryIt(n + 1), 50)); tryIt(0); }));
  }
  await Promise.all(jobs);
  await document.fonts?.ready;
}

function contentBox(doc: BoardDoc): Box {
  return boxOf(layerView(doc).visible) ?? { x: 0, y: 0, w: doc.page.w, h: doc.page.h };
}

/** Regiones de página que contienen algo, al ancho que abarque el contenido. */
export function pageRegions(doc: BoardDoc): Box[] {
  const c = contentBox(doc);
  const x0 = Math.min(0, Math.floor(c.x - 8)), x1 = Math.max(doc.page.w, Math.ceil(c.x + c.w + 8));
  const w = x1 - x0, h = w * (doc.page.h / doc.page.w);
  // si el contenido no se sale de la hoja, las páginas coinciden con las de la pizarra
  const y0 = Math.floor(Math.min(0, c.y) / h) * h;
  const out: Box[] = [];
  for (let y = y0; y < c.y + c.h || !out.length; y += h) {
    const region = { x: x0, y, w, h };
    const els = layerView(doc).visible;
    if (!els.length || els.some((el) => { const b = bbox(el); return b.y < y + h && b.y + b.h > y; })) out.push(region);
    if (out.length >= 120) break;
  }
  return out;
}

export async function toPDF(doc: BoardDoc): Promise<Blob> {
  await prepare(doc);
  const { jsPDF } = await import('jspdf');
  const regions = pageRegions(doc);
  const wMm = 297, hMm = (297 * regions[0].h) / regions[0].w;
  const pdf = new jsPDF({ orientation: wMm >= hMm ? 'landscape' : 'portrait', unit: 'mm', format: [wMm, hMm], compress: true });
  pdf.setProperties({ title: doc.title, creator: 'Juntay' });
  regions.forEach((r, i) => {
    if (i) pdf.addPage([wMm, hMm], wMm >= hMm ? 'landscape' : 'portrait');
    const canvas = renderRegion(doc, r, Math.min(3, 2400 / r.w));
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, wMm, hMm, undefined, 'FAST');
  });
  return pdf.output('blob');
}

export async function toPNG(doc: BoardDoc): Promise<Blob> {
  await prepare(doc);
  const c = contentBox(doc); const pad = 32;
  const region = { x: c.x - pad, y: c.y - pad, w: c.w + pad * 2, h: c.h + pad * 2 };
  const scale = Math.min(2, 8000 / Math.max(region.w, region.h));
  const canvas = renderRegion(doc, region, scale);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo generar la imagen'))), 'image/png'));
}

export async function thumbnail(doc: BoardDoc): Promise<string | null> {
  try {
    await Promise.race([prepare(doc), new Promise((r) => setTimeout(r, 1500))]);
    const c = boxOf(layerView(doc).visible);
    const page = c ? Math.max(0, Math.floor(c.y / doc.page.h)) : 0;
    return renderRegion(doc, { x: 0, y: page * doc.page.h, w: doc.page.w, h: doc.page.h }, 360 / doc.page.w).toDataURL('image/jpeg', 0.72);
  } catch { return null; }
}

/**
 * Imagen para la vista previa del enlace (1200 × 630): lo primero que hay escrito en la pizarra, a buen
 * tamaño para leerse en el chat, con el logo pequeño en una esquina.
 */
export async function sharePreview(doc: BoardDoc): Promise<string | null> {
  try {
    await Promise.race([prepare(doc), new Promise((r) => setTimeout(r, 1500))]);
    const W = 1200, H = 630, pad = 40;
    const boxes = layerView(doc).visible.map(bbox);
    const all = boxOf(layerView(doc).visible);
    const top = all ? Math.max(0, Math.floor(all.y / doc.page.h)) * doc.page.h : 0;
    const inPage = boxes.filter((b) => b.y < top + doc.page.h && b.y + b.h > top);
    let x0 = 0, x1 = doc.page.w, y0 = top;
    if (inPage.length) { x0 = Math.min(...inPage.map((b) => b.x)); x1 = Math.max(...inPage.map((b) => b.x + b.w)); y0 = Math.min(...inPage.map((b) => b.y)); }
    const w = Math.min(doc.page.w, Math.max(560, x1 - x0 + pad * 2)), h = w * H / W;
    const x = Math.max(0, Math.min(doc.page.w - w, (x0 + x1) / 2 - w / 2)), y = Math.max(top, y0 - pad);
    const cv = renderRegion(doc, { x, y, w, h }, W / w);
    const g = cv.getContext('2d');
    if (g) {
      const logo = await new Promise<HTMLImageElement | null>((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = '/icons/icon-192.png'; setTimeout(() => res(null), 1500); });
      if (logo) { const s = 72, m = 24; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.shadowColor = 'rgba(16,19,26,.3)'; g.shadowBlur = 10; g.drawImage(logo, cv.width - s - m, cv.height - s - m, s, s); g.restore(); }
    }
    return cv.toDataURL('image/jpeg', 0.82);
  } catch { return null; }
}

const texEscape = (s: string) => s.replace(/\\/g, '\\textbackslash{}').replace(/([#$%&_{}])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}');

/**
 * Documento LaTeX con las ecuaciones, el texto y la letra a mano ya leída, en orden de lectura.
 * `hand.read` son los bloques manuscritos convertidos; `hand.unread`, los trazos que quedaron sin convertir.
 */
export function toLatexDoc(doc: BoardDoc, hand?: { read: { x: number; y: number; tex: string }[]; unread: number }): { tex: string; items: number; equations: number; handwritten: number } {
  const shown = layerView(doc).visible; // las capas ocultas no se exportan
  const typed = shown.filter((e): e is Extract<El, { type: 'latex' | 'text' | 'note' }> => e.type === 'latex' || e.type === 'text' || (e.type === 'note' && !!e.text.trim()));
  const math = (tex: string) => `\\[\n${tex}\n\\]`;
  const items = [
    ...typed.map((e) => ({ x: e.x, y: e.y, body: e.type === 'latex' ? math(e.tex) : texEscape(e.text).replace(/\n/g, '\\\\\n') })),
    ...(hand?.read ?? []).map((r) => ({ x: r.x, y: r.y, body: math(r.tex) })),
  ];
  // orden de lectura: por renglones (bandas de 1 cm), de izquierda a derecha
  items.sort((a, b) => { const ya = Math.round(a.y / 40), yb = Math.round(b.y / 40); return ya - yb || a.x - b.x; });
  const handwritten = hand ? hand.unread : shown.filter((e) => e.type === 'stroke').length;
  const body = items.map((e) => e.body).join('\n\n');
  const tex = `% Exportado desde Juntay (juntay.pe)
\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[spanish]{babel}
\\usepackage{amsmath, amssymb, cancel}
\\usepackage[margin=2.5cm]{geometry}

\\title{${texEscape(doc.title)}}
\\date{}

\\begin{document}
\\maketitle

${body || '% Esta pizarra aún no tiene ecuaciones ni texto convertidos.'}
${handwritten ? `\n% ${handwritten === 1 ? 'Queda 1 trazo' : `Quedan ${handwritten} trazos`} a mano sin convertir.\n` : ''}
\\end{document}
`;
  return { tex, items: items.length, equations: typed.filter((e) => e.type === 'latex').length + (hand?.read.length ?? 0), handwritten };
}

export function toFile(doc: BoardDoc): Blob {
  return new Blob([JSON.stringify({ format: 'pizarra', ...doc })], { type: 'application/json' });
}
export async function fromFile(file: File): Promise<BoardDoc> {
  let data: unknown;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('Ese archivo no es una pizarra: no se pudo leer.'); }
  const d = data as Partial<BoardDoc> & { format?: string };
  if (d?.format !== 'pizarra' || d.v !== 1 || !Array.isArray(d.els)) throw new Error('Ese archivo no es una pizarra o es de una versión que esta app no conoce.');
  const { format: _f, ...doc } = d;
  return { assets: {}, ...doc } as BoardDoc;
}

const safeName = (s: string) => (s.trim() || 'pizarra').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80);

/** Guarda un archivo: descarga en la web; en Android, lo escribe y abre «Compartir». */
export async function saveBlob(blob: Blob, title: string, ext: string): Promise<void> {
  const name = `${safeName(title)}.${ext}`;
  const { Capacitor } = await import('@capacitor/core');
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
    const f = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: name, files: [f.uri] });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
