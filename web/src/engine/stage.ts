// Stage: une el documento con la pantalla. Gestiona cámara, punteros (stylus, dedo,
// ratón), herramientas, el renglón magnético, las reglas del margen y el redibujado.
import type { Board } from '../model/board';
import type { ConnectorEl, El, Model3DEl, Pt, ShapeEl, StrokeEl, Vec } from '../model/types';
import { CM, MM, uid } from '../model/types';
import { bbox, boxOf, contains, hit, intersects, isLineShape, noteCheckAt, noteLayout, pathLength, scaleEl, shapeMeasure, translate, writingLine, type Box } from './geom';
import { drawEl, drawEls, drawPaper, inkFor, lineSpacing, onImageReady, PAPER, renderRegion, RULING_INK, type Camera } from './render';
import { BRUSHES, outline, simplify, toPath } from './stroke';
import { lerpStrokes, straighten } from './magnet';
import { recognizeShape } from './recognize';
import { routeConnector } from './connect';
import { toggleCheck } from './notes';
import { onLatexReady } from './latex';
import { on3DReady } from './three3d';

export const RULER = 24;
const MONO = '"Atkinson Hyperlegible Mono", ui-monospace, monospace';

export interface StageEvents {
  toast(msg: string, action?: { label: string; run: () => void }): void;
  editText(req: { id?: string; x: number; y: number }): void;
  editLatex(id: string): void;
  view(): void;
}

type Drag =
  | { k: 'draw'; pts: Pt[]; hold: number | null; snapped: ShapeEl | null; lastMove: Vec }
  | { k: 'erase'; ids: Set<string> }
  | { k: 'pan'; sx: number; sy: number; cam: Camera }
  | { k: 'move'; start: Vec; before: El[]; moved: boolean; /** nota que ya estaba seleccionada sola: un toque sin mover la abre para escribir */ edit?: string; /** nota recién seleccionada con este toque */ tapped?: string }
  | { k: 'resize'; before: El[]; ox: number; oy: number; hx: number; hy: number; free: boolean }
  | { k: 'marquee'; a: Vec; b: Vec; add: boolean }
  | { k: 'shape'; a: Vec; el: ShapeEl | null }
  /** Trazar un conector nuevo (before = null) o volver a colocar un extremo de uno que ya existe. */
  | { k: 'link'; el: ConnectorEl; which: 'from' | 'to'; before: ConnectorEl | null; target: string | null }
  | { k: 'orbit'; sx: number; sy: number; before: Model3DEl }
  | { k: 'laser' };

interface MagnetGroup { ids: string[]; centers: number[]; left: number; right: number }

export class Stage {
  private _cam: Camera = { x: -60, y: -40, z: 1 };
  get cam(): Camera { return this._cam; }
  /**
   * La hoja tiene un inicio: no hay lienzo por encima ni a la izquierda de la página 1.
   * Arriba queda un respiro fijo; a la izquierda, el mismo o el que deja la hoja al centrarse.
   */
  set cam(c: Camera) {
    const top = (RULER + 20) / c.z;
    const left = Math.max(RULER + 24, (this.vw + RULER - this.board.doc.page.w * c.z) / 2) / c.z;
    this._cam = c.x >= -left && c.y >= -top ? c : { z: c.z, x: Math.max(-left, c.x), y: Math.max(-top, c.y) };
  }
  orbitId: string | null = null;
  vw = 0; vh = 0;
  private scene: HTMLCanvasElement; private over: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D; private octx: CanvasRenderingContext2D;
  private dpr = 1;
  private needScene = true; private needOver = true; private raf = 0;
  private drag: Drag | null = null; private dragPointer = -1;
  /** hay un gesto en marcha (dibujar, mover, estirar): no es momento de cambiar el documento por debajo */
  get dragging(): boolean { return this.drag !== null; }
  private touches = new Map<number, Vec>();
  private pinch: { d: number; cx: number; cy: number; cam: Camera } | null = null;
  private pointer: Vec | null = null; // posición del puntero en pantalla
  private spaceDown = false;
  private lasers: { pts: { x: number; y: number; t: number }[] }[] = [];
  private magnet: MagnetGroup | null = null; private magnetTimer: number | null = null;
  private activeLine: number | null = null; private flashUntil = 0;
  private magnetToasts = 0; private penToastShown = false;
  private lastUp = { t: 0, x: 0, y: 0 };
  private ro: ResizeObserver; private unsub: () => void; private lastContent = -1;
  /** posición vertical del lienzo en la ventana, para notar cuándo lo desplaza la barra de opciones */
  private top = 0;
  private disposed = false;

  constructor(private root: HTMLElement, public board: Board, private ev: StageEvents) {
    this.scene = document.createElement('canvas'); this.over = document.createElement('canvas');
    this.scene.className = 'stage-layer'; this.over.className = 'stage-layer stage-input';
    this.over.setAttribute('role', 'img'); this.over.setAttribute('aria-label', 'Lienzo de la pizarra');
    root.append(this.scene, this.over);
    this.sctx = this.scene.getContext('2d')!; this.octx = this.over.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(root);
    this.resize();
    const o = this.over;
    o.addEventListener('pointerdown', this.down); o.addEventListener('pointermove', this.move);
    o.addEventListener('pointerup', this.up); o.addEventListener('pointercancel', this.up);
    o.addEventListener('pointerleave', () => { this.pointer = null; this.invalidate(false); });
    o.addEventListener('wheel', this.wheel, { passive: false });
    o.addEventListener('contextmenu', (e) => e.preventDefault());
    this.unsub = board.subscribe(() => {
      if (board.contentVersion !== this.lastContent) { this.lastContent = board.contentVersion; this.needScene = true; }
      if (this.orbitId && !board.get(this.orbitId)) this.orbitId = null;
      this.updateCursor(); this.invalidate(false);
    });
    const redraw = () => this.invalidate(true);
    // una ecuación recién dibujada estrena tamaño: los conectores pegados a ella se vuelven a trazar
    onLatexReady(() => { board.relink(); redraw(); }); on3DReady(redraw); onImageReady(redraw);
    void document.fonts?.ready.then(redraw);
    this.updateCursor();
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.unsub();
    if (this.magnetTimer) clearTimeout(this.magnetTimer);
    this.scene.remove(); this.over.remove();
  }

  // ---- cámara -------------------------------------------------------------
  private resize() {
    const r = this.root.getBoundingClientRect();
    const first = this.vw === 0;
    this.vw = Math.max(1, r.width); this.vh = Math.max(1, r.height);
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    for (const c of [this.scene, this.over]) { c.width = Math.round(this.vw * this.dpr); c.height = Math.round(this.vh * this.dpr); }
    // si la barra de opciones crece o encoge (al seleccionar, al cambiar de herramienta), lo escrito
    // no salta bajo el dedo: se queda en el mismo sitio de la pantalla
    if (!first && r.top !== this.top) this._cam = { ...this._cam, y: this._cam.y + (r.top - this.top) / this._cam.z };
    this.top = r.top;
    if (first && r.width > 1) this.fitWidth(); else this.cam = this._cam;
    this.invalidate(true); this.ev.view();
  }
  toWorld(sx: number, sy: number): Vec { return [sx / this.cam.z + this.cam.x, sy / this.cam.z + this.cam.y]; }
  /** Punto de la hoja bajo el puntero: fuera del inicio no hay papel, así que se queda en el borde. */
  private toSheet(sx: number, sy: number): Vec { const [x, y] = this.toWorld(sx, sy); return [Math.max(0, x), Math.max(0, y)]; }
  toScreen(x: number, y: number): Vec { return [(x - this.cam.x) * this.cam.z, (y - this.cam.y) * this.cam.z]; }
  private local(e: { clientX: number; clientY: number }): Vec { const r = this.over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  viewBox(): Box { return { x: this.cam.x, y: this.cam.y, w: this.vw / this.cam.z, h: this.vh / this.cam.z }; }

  zoomAt(sx: number, sy: number, factor: number) {
    const z = Math.max(0.1, Math.min(8, this.cam.z * factor));
    const [wx, wy] = this.toWorld(sx, sy);
    this.cam = { z, x: wx - sx / z, y: wy - sy / z };
    this.invalidate(true); this.ev.view();
  }
  zoomBy(f: number) { this.zoomAt((this.vw + RULER) / 2, (this.vh + RULER) / 2, f); }
  setZoom(z: number) { this.zoomBy(z / this.cam.z); }
  private camAnim = 0;
  /** Lleva la cámara a `to` con un movimiento corto; sin animación si el sistema pide menos movimiento. */
  private flyTo(to: Camera, ms = 280) {
    cancelAnimationFrame(this.camAnim);
    const from = { ...this.cam };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) ms = 0;
    const t0 = performance.now();
    const step = () => {
      if (this.disposed) return;
      const k = ms ? Math.min(1, (performance.now() - t0) / ms) : 1, e = 1 - (1 - k) ** 3;
      // el zoom se interpola en escala logarítmica para que el acercamiento se sienta parejo
      const z = from.z * (to.z / from.z) ** e;
      this.cam = { z, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      this.invalidate(true); this.ev.view();
      if (k < 1) this.camAnim = requestAnimationFrame(step);
    };
    step();
  }
  /**
   * Acerca la hoja hasta que la caja llene el ancho de la vista (una nota que se va a leer o escribir).
   * `bottom` son los px de abajo tapados por un panel. Si es más alta que el hueco, queda pegada arriba.
   */
  focusBox(b: Box, bottom = 0) {
    const availW = Math.max(80, this.vw - RULER - 24), availH = Math.max(60, this.vh - RULER - bottom - 24);
    const wFit = Math.min(2, availW / b.w);
    const z = Math.max(0.1, Math.min(wFit, Math.max(availH / b.h, wFit * 0.55)));
    const left = RULER + (this.vw - RULER - b.w * z) / 2;
    const top = RULER + Math.max(12, (availH + 24 - b.h * z) / 2);
    this.flyTo({ z, x: b.x - left / z, y: b.y - top / z });
  }
  fitWidth() {
    const pw = this.board.doc.page.w;
    const z = Math.max(0.1, Math.min(2, (this.vw - RULER - 48) / pw));
    const page = Math.max(0, Math.floor((this.cam.y + this.vh / 2 / this.cam.z) / this.board.doc.page.h));
    this.cam = { z, x: -((this.vw + RULER - pw * z) / 2) / z, y: (this.vw > 1 && this.lastContent >= 0 ? page * this.board.doc.page.h : 0) - (RULER + 20) / z };
    this.invalidate(true); this.ev.view();
  }
  goToPage(n: number) {
    this.cam = { ...this.cam, y: n * this.board.doc.page.h - (RULER + 20) / this.cam.z };
    this.invalidate(true); this.ev.view();
  }
  /** Página bajo la mirada: un punto a 40 % de la vista o, con la hoja muy alejada, a media página del borde superior. */
  currentPage(): number {
    const h = this.board.doc.page.h, probe = Math.min(this.vh * 0.4, RULER + h * this.cam.z * 0.5);
    return Math.max(0, Math.floor((this.cam.y + probe / this.cam.z) / h));
  }
  centerWorld(): Vec { return this.toWorld((this.vw + RULER) / 2, (this.vh + RULER) / 2); }

  invalidate(scene: boolean) {
    if (scene) this.needScene = true;
    this.needOver = true;
    if (!this.raf && !this.disposed) this.raf = requestAnimationFrame(this.tick);
  }

  // ---- punteros -----------------------------------------------------------
  private effectiveTool(e: PointerEvent) {
    const ui = this.board.ui;
    if (e.button === 1 || this.spaceDown || ui.tool === 'pan') return 'pan';
    if (e.pointerType === 'touch' && ui.penOnly && ui.tool !== 'laser') return 'pan';
    if (e.pointerType === 'pen' && e.button === 5 && !ui.readOnly) return 'eraser'; // goma del stylus
    if (ui.readOnly) return ui.tool === 'laser' ? 'laser' : 'pan';
    return ui.tool;
  }
  setSpace(v: boolean) { this.spaceDown = v; this.updateCursor(); }
  /** Con «Ajustar a la guía», los puntos caen cada 5 mm. */
  private snapPt(x: number, y: number): Vec { if (!this.board.ui.grid) return [x, y]; const g = CM / 2; return [Math.round(x / g) * g, Math.round(y / g) * g]; }

  private down = (e: PointerEvent) => {
    cancelAnimationFrame(this.camAnim); // tocar la hoja corta cualquier acercamiento en marcha
    try { this.over.setPointerCapture(e.pointerId); } catch { /* puntero ya liberado */ }
    const [sx, sy] = this.local(e);
    this.pointer = [sx, sy];
    if (e.pointerType === 'pen' && !this.board.ui.penOnly) {
      this.board.setUi({ penOnly: true });
      if (!this.penToastShown) { this.penToastShown = true; this.ev.toast('Stylus detectado: el dedo ahora solo mueve la hoja', { label: 'Dibujar también con el dedo', run: () => this.board.setUi({ penOnly: false }) }); }
    }
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, [sx, sy]);
      if (this.touches.size === 2) { this.cancelDrag(); this.startPinch(); return; }
      if (this.touches.size > 2) return;
    }
    if (this.drag) return;
    const tool = this.effectiveTool(e);
    if (tool === 'pen' || tool === 'highlighter' || tool === 'shape' || tool === 'text') {
      // no se dibuja en una capa oculta o bloqueada
      const why = this.board.drawBlock(); if (why) { this.ev.toast(why); return; }
    }
    const [x, y] = this.toSheet(sx, sy);
    const p: Pt = [x, y, e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 0.5];
    this.dragPointer = e.pointerId;
    if (this.magnetTimer) { clearTimeout(this.magnetTimer); this.magnetTimer = null; }

    switch (tool) {
      case 'pan': this.drag = { k: 'pan', sx, sy, cam: { ...this.cam } }; this.over.style.cursor = 'grabbing'; break;
      case 'pen':
      case 'highlighter':
        if (this.orbitId) this.setOrbit(null);
        this.board.select([]);
        this.drag = { k: 'draw', pts: [p], hold: null, snapped: null, lastMove: [sx, sy] };
        this.armHold();
        break;
      case 'eraser': this.drag = { k: 'erase', ids: new Set() }; this.eraseAt(x, y); break;
      case 'shape': {
        this.board.select([]);
        const ui = this.board.ui;
        if (ui.shape !== 'connector') { this.drag = { k: 'shape', a: this.snapPt(x, y), el: null }; break; }
        const from = this.attachAt(x, y, null); const [fx, fy] = from ? [x, y] : this.snapPt(x, y);
        const el: ConnectorEl = { id: uid(), type: 'connector', from: from?.id ?? null, to: null, x: fx, y: fy, w: 0, h: 0, color: ui.color, size: ui.size, dash: ui.dash || undefined, heads: 'end', elbow: ui.elbow || undefined };
        this.drag = { k: 'link', el, which: 'to', before: null, target: null };
        break;
      }
      case 'laser': this.lasers.push({ pts: [{ x, y, t: performance.now() }] }); this.drag = { k: 'laser' }; break;
      case 'text': this.drag = { k: 'marquee', a: [x, y], b: [x, y], add: false }; break;
      case 'select': this.selectDown(x, y, e, sx, sy); break;
    }
    this.invalidate(false);
  };

  /**
   * Lo que se toma al tocar un elemento: su grupo entero y, si es letra a mano, todo su renglón,
   * para mover una ecuación de un gesto. Con Alt (o doble toque después) queda solo ese trazo.
   */
  private pick(target: El, alone: boolean): string[] {
    const b = this.board;
    if (target.type !== 'stroke' || target.group || alone || !b.ui.pickLine) return b.withGroups([target.id]);
    const loose = b.editable().filter((e): e is StrokeEl => e.type === 'stroke' && !e.group);
    return writingLine(target, loose).map((s) => s.id);
  }

  private selectDown(x: number, y: number, e: PointerEvent, sx: number, sy: number) {
    const b = this.board, shift = e.shiftKey, alt = e.altKey;
    if (this.orbitId) {
      const el = b.get(this.orbitId) as Model3DEl | undefined;
      if (el && contains(bbox(el), x, y)) { this.drag = { k: 'orbit', sx, sy, before: el }; return; }
      this.setOrbit(null);
    }
    const sel = b.selected();
    const sb = boxOf(sel);
    const tol = 8 / this.cam.z;
    const link = sel.length === 1 && sel[0].type === 'connector' ? sel[0] : null;
    if (link) {
      // un conector se edita por sus extremos, no por una caja
      const ends: ['from' | 'to', number, number][] = [['to', link.x + link.w, link.y + link.h], ['from', link.x, link.y]];
      for (const [which, ex, ey] of ends) if (Math.hypot(x - ex, y - ey) <= 12 / this.cam.z) { this.drag = { k: 'link', el: link, which, before: link, target: null }; return; }
    }
    if (sb && sel.length && !link) {
      const hs: Vec[] = [[sb.x, sb.y], [sb.x + sb.w, sb.y], [sb.x + sb.w, sb.y + sb.h], [sb.x, sb.y + sb.h]];
      for (let i = 0; i < 4; i++) if (Math.hypot(x - hs[i][0], y - hs[i][1]) <= 12 / this.cam.z) {
        const o = hs[(i + 2) % 4];
        const free = shift !== sel.every((e) => e.type === 'shape' || e.type === 'model3d' || e.type === 'note');
        this.drag = { k: 'resize', before: sel, ox: o[0], oy: o[1], hx: hs[i][0], hy: hs[i][1], free };
        return;
      }
    }
    let target: El | null = null;
    const els = b.editable();
    for (let i = els.length - 1; i >= 0; i--) if (hit(els[i], x, y, tol)) { target = els[i]; break; }
    if (target) {
      const ids = this.pick(target, alt);
      const again = target.type === 'note' && !shift && b.selection.size === 1 && b.selection.has(target.id);
      if (shift) { const s = new Set(b.selection); const drop = s.has(target.id); for (const id of ids) if (drop) s.delete(id); else s.add(id); b.select(s); }
      else if (!b.selection.has(target.id)) b.select(ids);
      this.drag = { k: 'move', start: [e.clientX, e.clientY], before: b.selected(), moved: false, edit: again ? target.id : undefined, tapped: !again && !shift && target.type === 'note' ? target.id : undefined };
    } else if (sb && contains(sb, x, y) && sel.length > 1) {
      this.drag = { k: 'move', start: [e.clientX, e.clientY], before: sel, moved: false };
    } else {
      if (!shift) b.select([]);
      this.drag = { k: 'marquee', a: [x, y], b: [x, y], add: shift };
    }
  }

  /** Elemento al que se puede pegar un conector en ese punto (el de más arriba). */
  private attachAt(x: number, y: number, exclude: string | null): El | null {
    const els = this.board.visible(), tol = 6 / this.cam.z;
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      if (el.type === 'connector' || el.id === exclude) continue;
      const thin = el.type === 'stroke' || (el.type === 'shape' && isLineShape(el.shape));
      if (thin ? hit(el, x, y, tol) : contains(bbox(el), x, y, tol)) return el;
    }
    return null;
  }
  private linkMove(d: Extract<Drag, { k: 'link' }>, x: number, y: number) {
    const e = d.el;
    const t = this.attachAt(x, y, d.which === 'to' ? e.from : e.to);
    const [fx, fy] = t ? [x, y] : this.snapPt(x, y);
    const moved: ConnectorEl = d.which === 'to'
      ? { ...e, to: t?.id ?? null, w: fx - e.x, h: fy - e.y }
      : { ...e, from: t?.id ?? null, x: fx, y: fy, w: e.x + e.w - fx, h: e.y + e.h - fy };
    d.el = routeConnector(moved, (id) => this.board.get(id));
    d.target = t?.id ?? null;
    if (d.before) this.board.replace([d.el], false);
  }

  private armHold() {
    const d = this.drag;
    if (!d || d.k !== 'draw') return;
    if (d.hold) clearTimeout(d.hold);
    const ui = this.board.ui;
    if (!ui.snapShapes || ui.tool !== 'pen') return;
    d.hold = window.setTimeout(() => {
      if (this.drag !== d || d.snapped) return;
      const r = recognizeShape(d.pts);
      if (!r) return;
      d.snapped = { id: uid(), type: 'shape', shape: r.shape, x: r.x, y: r.y, w: r.w, h: r.h, color: ui.color, size: Math.max(1.5, ui.size * 0.8) };
      this.invalidate(false);
    }, 520);
  }

  private move = (e: PointerEvent) => {
    const [sx, sy] = this.local(e);
    this.pointer = [sx, sy];
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, [sx, sy]);
      if (this.pinch) { this.doPinch(); return; }
    }
    const d = this.drag;
    if (!d || e.pointerId !== this.dragPointer) { this.hoverLine(sx, sy); this.invalidate(false); return; }
    const [x, y] = this.toSheet(sx, sy);
    switch (d.k) {
      case 'pan': this.cam = { ...d.cam, x: d.cam.x - (sx - d.sx) / d.cam.z, y: d.cam.y - (sy - d.sy) / d.cam.z }; this.invalidate(true); this.ev.view(); return;
      case 'draw': {
        if (d.snapped) return;
        const evs = e.getCoalescedEvents?.() ?? [e];
        for (const c of evs.length ? evs : [e]) {
          const [cx, cy] = this.local(c);
          const [wx, wy] = this.toSheet(cx, cy);
          d.pts.push([wx, wy, e.pointerType === 'pen' ? Math.max(0.05, c.pressure) : 0.5]);
        }
        if (Math.hypot(sx - d.lastMove[0], sy - d.lastMove[1]) > 4) { d.lastMove = [sx, sy]; this.armHold(); }
        break;
      }
      case 'erase': this.eraseAt(x, y); break;
      case 'laser': { const l = this.lasers[this.lasers.length - 1]; l.pts.push({ x, y, t: performance.now() }); break; }
      case 'shape': {
        const [gx, gy] = this.snapPt(x, y);
        let w = gx - d.a[0], h = gy - d.a[1];
        const ui = this.board.ui;
        if (ui.shape === 'connector') break;
        if (e.shiftKey) {
          if (isLineShape(ui.shape)) { const ang = Math.round(Math.atan2(h, w) / (Math.PI / 12)) * (Math.PI / 12), l = Math.hypot(w, h); w = l * Math.cos(ang); h = l * Math.sin(ang); }
          else { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
        }
        d.el = { id: d.el?.id ?? uid(), type: 'shape', shape: ui.shape, x: d.a[0], y: d.a[1], w, h, color: ui.color, size: ui.size, fill: ui.fill ? ui.color : undefined, dash: ui.dash || undefined };
        break;
      }
      case 'link': this.linkMove(d, x, y); break;
      case 'marquee': d.b = [x, y]; break;
      case 'move': {
        // se mide en la pantalla: al seleccionar, la barra de opciones puede crecer y desplazar el lienzo bajo el dedo
        let dx = (e.clientX - d.start[0]) / this.cam.z, dy = (e.clientY - d.start[1]) / this.cam.z;
        if (!d.moved && Math.hypot(dx, dy) * this.cam.z < 3) return;
        d.moved = true;
        const bb = boxOf(d.before);
        // la esquina de lo seleccionado cae sobre la guía
        if (bb && this.board.ui.grid) { [dx, dy] = this.snapPt(bb.x + dx, bb.y + dy); dx -= bb.x; dy -= bb.y; }
        // la escritura sobre renglones se corre de renglón en renglón: al llevarla a un lado no se tuerce
        else if (this.board.ui.magnet && this.board.doc.ruling !== 'liso' && d.before.every((el) => el.type === 'stroke')) { const sp = lineSpacing(this.board.doc); dy = Math.round(dy / sp) * sp; }
        // nada se arrastra más allá del inicio de la hoja
        if (bb) { dx = Math.max(dx, Math.min(0, -bb.x)); dy = Math.max(dy, Math.min(0, -bb.y)); }
        this.board.replace(d.before.map((el) => translate(el, dx, dy)), false);
        break;
      }
      case 'resize': {
        let sxk = (x - d.ox) / (d.hx - d.ox || 1), syk = (y - d.oy) / (d.hy - d.oy || 1);
        if (!d.free) { const s = Math.max(0.05, Math.max(sxk, syk)); sxk = syk = s; }
        else { sxk = Math.abs(sxk) < 0.02 ? 0.02 : sxk; syk = Math.abs(syk) < 0.02 ? 0.02 : syk; }
        this.board.replace(d.before.map((el) => scaleEl(el, d.ox, d.oy, sxk, syk)), false);
        break;
      }
      case 'orbit': {
        const el = d.before;
        const theta = el.theta - (sx - d.sx) * 0.01;
        const phi = Math.max(-1.5, Math.min(1.5, el.phi + (sy - d.sy) * 0.01));
        this.board.replace([{ ...el, theta, phi }], false);
        break;
      }
    }
    this.invalidate(false);
  };

  private up = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      if (this.pinch) { if (this.touches.size < 2) this.pinch = null; return; }
    }
    const d = this.drag;
    if (!d || e.pointerId !== this.dragPointer) return;
    this.drag = null; this.dragPointer = -1;
    const [sx, sy] = this.local(e);
    const [x, y] = this.toSheet(sx, sy);
    const now = performance.now();
    const dbl = now - this.lastUp.t < 380 && Math.hypot(sx - this.lastUp.x, sy - this.lastUp.y) < 14;
    this.lastUp = { t: dbl ? 0 : now, x: sx, y: sy };
    const b = this.board;
    switch (d.k) {
      case 'draw': {
        if (d.hold) clearTimeout(d.hold);
        if (d.snapped) { b.add([b.onLayer(d.snapped)]); break; }
        const ui = b.ui;
        const hl = ui.tool === 'highlighter';
        const stroke: StrokeEl = b.onLayer<StrokeEl>({ id: uid(), type: 'stroke', brush: hl ? 'resaltador' : ui.brush, color: ui.color, size: hl ? Math.max(14, ui.size * 4) : ui.size, points: simplify(d.pts, 0.35 / this.cam.z) });
        b.add([stroke]);
        if (!hl && ui.magnet) this.magnetAdd(stroke);
        break;
      }
      case 'erase': if (d.ids.size) b.remove(d.ids); break;
      case 'shape': if (d.el && Math.hypot(d.el.w, d.el.h) > 4) b.add([b.onLayer(d.el)]); break;
      case 'link': {
        if (d.before) { const after = b.get(d.el.id); if (after && after !== d.before) b.commit([d.before], [after]); }
        else if (Math.hypot(d.el.w, d.el.h) > 8) b.add([b.onLayer(d.el)]);
        break;
      }
      case 'pan': this.updateCursor(); break;
      case 'marquee': {
        if (b.ui.tool === 'text' && !b.ui.readOnly) { this.ev.editText({ x, y }); break; }
        const m: Box = { x: Math.min(d.a[0], d.b[0]), y: Math.min(d.a[1], d.b[1]), w: Math.abs(d.b[0] - d.a[0]), h: Math.abs(d.b[1] - d.a[1]) };
        if (m.w * this.cam.z > 4 || m.h * this.cam.z > 4) {
          const ids = b.withGroups(b.editable().filter((el) => intersects(bbox(el), m)).map((el) => el.id));
          b.select(d.add ? [...b.selection, ...ids] : ids);
        }
        break;
      }
      case 'move': {
        if (d.moved) {
          // un conector pegado por los dos extremos no se va con el arrastre: no deja paso que deshacer
          const stays = (o: El, n: El | undefined) => !n || (o.type === 'connector' && n.type === 'connector' && o.x === n.x && o.y === n.y && o.w === n.w && o.h === n.h);
          const before = d.before.filter((el) => !stays(el, b.get(el.id)));
          b.commit(before, before.map((el) => b.get(el.id)!));
        }
        else if (!this.tapCheck(x, y)) {
          const note = d.edit ? b.get(d.edit) : undefined;
          if (note?.type === 'note' && !b.ui.readOnly) this.ev.editText({ id: note.id, x: note.x, y: note.y });
          else if (dbl) this.doubleClick(x, y);
          else {
            // una nota que en pantalla no se alcanza a leer se acerca sola al tocarla
            const t = d.tapped ? b.get(d.tapped) : undefined;
            if (t?.type === 'note' && noteLayout(t).fs * this.cam.z < 13) this.focusBox(bbox(t));
          }
        }
        break;
      }
      case 'resize': b.commit(d.before, d.before.map((el) => b.get(el.id)!).filter(Boolean)); break;
      case 'orbit': { const after = b.get(d.before.id); if (after && after !== d.before) b.commit([d.before], [after]); break; }
    }
    this.invalidate(true);
  };

  /** Un toque sobre la casilla de una nota la marca o desmarca. Devuelve true si tocó una. */
  private tapCheck(x: number, y: number): boolean {
    const b = this.board;
    const els = b.editable();
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      if (!contains(bbox(el), x, y)) continue;
      if (el.type !== 'note') return false; // lo de más arriba tapa a la nota
      const para = noteCheckAt(el, x, y);
      if (para === null) return false;
      b.replace([{ ...el, text: toggleCheck(el.text, para) }]);
      return true;
    }
    return false;
  }

  private doubleClick(x: number, y: number) {
    const b = this.board;
    const els = b.editable();
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i];
      if (!hit(el, x, y, 8 / this.cam.z)) continue; // la misma holgura que al seleccionar
      if (el.type === 'text' || el.type === 'note') this.ev.editText({ id: el.id, x: el.x, y: el.y });
      else if (el.type === 'latex') this.ev.editLatex(el.id);
      else if (el.type === 'model3d') this.setOrbit(el.id);
      else if (el.type === 'stroke' && b.selection.size > 1 && !el.group) b.select([el.id]); // del renglón entero a un solo trazo
      return;
    }
  }

  setOrbit(id: string | null) {
    this.orbitId = id;
    if (id) this.board.select([id]);
    this.updateCursor(); this.invalidate(false); this.ev.view();
  }

  private cancelDrag() {
    const d = this.drag; if (!d) return;
    if (d.k === 'draw' && d.hold) clearTimeout(d.hold);
    if (d.k === 'move' || d.k === 'resize') this.board.replace(d.before, false);
    if (d.k === 'orbit') this.board.replace([d.before], false);
    if (d.k === 'link' && d.before) this.board.replace([d.before], false);
    this.drag = null; this.dragPointer = -1; this.invalidate(true);
  }
  private startPinch() {
    const [a, b] = [...this.touches.values()];
    this.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, cam: { ...this.cam } };
  }
  private doPinch() {
    const p = this.pinch!; const [a, b] = [...this.touches.values()];
    if (!a || !b) return;
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
    const z = Math.max(0.1, Math.min(8, p.cam.z * (d / p.d)));
    const wx = p.cx / p.cam.z + p.cam.x, wy = p.cy / p.cam.z + p.cam.y; // punto de mundo bajo el centro inicial
    this.cam = { z, x: wx - cx / z, y: wy - cy / z };
    this.invalidate(true); this.ev.view();
  }

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const [sx, sy] = this.local(e);
    if (this.orbitId) {
      const el = this.board.get(this.orbitId) as Model3DEl | undefined;
      const [x, y] = this.toWorld(sx, sy);
      if (el && contains(bbox(el), x, y)) {
        this.board.replace([{ ...el, dist: Math.max(0.35, Math.min(4, el.dist * Math.exp(e.deltaY * 0.0012))) }]);
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) this.zoomAt(sx, sy, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)));
    else {
      const k = e.deltaMode ? 32 : 1;
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
      this.cam = { ...this.cam, x: this.cam.x + (dx * k) / this.cam.z, y: this.cam.y + (dy * k) / this.cam.z };
      this.invalidate(true); this.ev.view();
    }
  };

  private eraseAt(x: number, y: number) {
    const d = this.drag; if (!d || d.k !== 'erase') return;
    const r = 10 / this.cam.z;
    for (const el of this.board.editable()) if (!d.ids.has(el.id) && hit(el, x, y, r)) { d.ids.add(el.id); this.needScene = true; }
  }

  private updateCursor() {
    const t = this.board.ui.tool;
    this.over.style.cursor = this.spaceDown || t === 'pan' ? 'grab' : this.orbitId ? 'move' : t === 'select' ? 'default' : t === 'text' ? 'text' : t === 'eraser' || t === 'laser' ? 'none' : 'crosshair';
  }

  // ---- renglón magnético --------------------------------------------------
  private magnetOn() { const u = this.board.ui; return u.magnet && u.tool === 'pen' && !u.readOnly; }
  private hoverLine(_sx: number, sy: number) {
    if (!this.magnetOn() || this.drag) return;
    if (this.magnet) return; // mientras se escribe un renglón, se queda en él
    const sp = lineSpacing(this.board.doc);
    const wy = sy / this.cam.z + this.cam.y;
    this.activeLine = Math.round((wy + sp * 0.3) / sp) * sp;
  }
  private magnetAdd(s: StrokeEl) {
    const sp = lineSpacing(this.board.doc);
    const bb = bbox(s); const cy = bb.y + bb.h / 2;
    const g = this.magnet;
    if (g) {
      const sorted = [...g.centers].sort((a, c) => a - c); const med = sorted[sorted.length >> 1];
      const same = Math.abs(cy - med) < sp * 0.85 && bb.x < g.right + sp * 5 && bb.x + bb.w > g.left - sp * 5;
      if (same) { g.ids.push(s.id); g.centers.push(cy); g.left = Math.min(g.left, bb.x); g.right = Math.max(g.right, bb.x + bb.w); }
      else { this.magnetFinish(); this.magnet = { ids: [s.id], centers: [cy], left: bb.x, right: bb.x + bb.w }; }
    } else this.magnet = { ids: [s.id], centers: [cy], left: bb.x, right: bb.x + bb.w };
    const cur = this.magnet!;
    const sorted = [...cur.centers].sort((a, c) => a - c);
    this.activeLine = Math.round((sorted[sorted.length >> 1] + sp * 0.3) / sp) * sp;
    if (this.magnetTimer) clearTimeout(this.magnetTimer);
    this.magnetTimer = window.setTimeout(() => { this.magnetTimer = null; this.magnetFinish(); }, 1100);
  }
  private magnetFinish() {
    const g = this.magnet; this.magnet = null;
    if (!g) return;
    const els = g.ids.map((id) => this.board.get(id)).filter((e): e is StrokeEl => !!e && e.type === 'stroke');
    this.straightenEls(els, false);
  }
  /** Endereza los trazos dados; devuelve false si no había nada que corregir. */
  straightenEls(els: StrokeEl[], announce: boolean): boolean {
    const doc = this.board.doc;
    const res = straighten(els, lineSpacing(doc), doc.ruling !== 'liso');
    if (!res) { if (announce) this.ev.toast('Ese renglón ya está recto'); return false; }
    if (res.lineY !== null) this.activeLine = res.lineY;
    this.flashUntil = performance.now() + 700;
    const t0 = performance.now(); const dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180;
    const step = () => {
      const t = dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
      const k = 1 - Math.pow(1 - t, 4);
      if (t < 1) { this.board.replace(lerpStrokes(res.before, res.after, k), false); requestAnimationFrame(step); }
      else {
        this.board.replace(res.before, false); // el estado previo real, para que deshacer vuelva a él
        this.board.replace(res.after, true);
        if (announce || this.magnetToasts < 2) {
          this.magnetToasts++;
          const deg = Math.abs(res.angle) >= 0.1 ? ` ${res.angle > 0 ? '−' : '+'}${Math.abs(res.angle).toFixed(1).replace('.', ',')}°` : '';
          this.ev.toast(`Renglón enderezado${deg}`, { label: 'Deshacer', run: () => this.board.undo() });
        }
      }
    };
    step();
    return true;
  }

  // ---- utilidades para la interfaz ---------------------------------------
  deleteSelection() { if (this.board.selection.size) this.board.remove([...this.board.selection]); }
  /** PNG de la selección sobre fondo blanco con tinta oscura (para leer la letra). */
  selectionPNG(maxSide = 1400): string | null {
    const sel = this.board.selected(); const box = boxOf(sel);
    if (!box) return null;
    const pad = 24; const region = { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 };
    const scale = Math.min(3, maxSide / Math.max(region.w, region.h));
    return renderRegion(this.board.doc, region, scale, { paper: false, els: sel, forceLight: true, bg: '#ffffff' }).toDataURL('image/png');
  }

  // ---- dibujado -----------------------------------------------------------
  private tick = () => {
    this.raf = 0;
    if (this.disposed) return;
    if (this.needScene) { this.needScene = false; this.drawScene(); }
    if (this.needOver) { this.needOver = false; this.drawOver(); }
    const now = performance.now();
    if (this.lasers.length || this.flashUntil > now) this.invalidate(false);
  };

  private worldTransform(ctx: CanvasRenderingContext2D) {
    const k = this.dpr * this.cam.z;
    ctx.setTransform(k, 0, 0, k, -this.cam.x * k, -this.cam.y * k);
  }

  private drawScene() {
    const ctx = this.sctx; const doc = this.board.doc; const paper = PAPER[doc.paper];
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    drawPaper(ctx, this.cam, this.vw, this.vh, doc);
    this.worldTransform(ctx);
    const hidden = this.drag?.k === 'erase' ? this.drag.ids : undefined;
    drawEls(ctx, this.board.visible(), { dark: paper.dark, assets: doc.assets, scale: this.dpr * this.cam.z, ink: paper.ink }, this.viewBox(), hidden);
  }

  private drawOver() {
    const ctx = this.octx; const b = this.board; const doc = b.doc; const paper = PAPER[doc.paper];
    const z = this.cam.z; const now = performance.now();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);
    const accent = paper.dark ? '#9DB4FF' : '#18327E';
    const rgb = RULING_INK[doc.rulingInk][paper.dark ? 'dark' : 'light'];
    const [px0] = this.toScreen(0, 0), [px1] = this.toScreen(doc.page.w, 0);

    // renglón activo
    if (this.magnetOn() && this.activeLine !== null) {
      const sy = Math.round((this.activeLine - this.cam.y) * z);
      const flash = this.flashUntil > now;
      ctx.fillStyle = `rgba(${rgb},${flash ? 1 : 0.85})`;
      ctx.fillRect(Math.max(RULER, px0), sy - (flash ? 1 : 0), Math.min(this.vw, px1) - Math.max(RULER, px0), flash ? 3 : 2);
    }

    this.worldTransform(ctx);
    const d = this.drag;
    if (d?.k === 'draw') {
      if (d.snapped) drawEl(ctx, d.snapped, { dark: paper.dark, assets: doc.assets, scale: this.dpr * z, ink: paper.ink });
      else {
        const hl = b.ui.tool === 'highlighter'; const brush = hl ? 'resaltador' : b.ui.brush;
        ctx.fillStyle = inkFor(b.ui.color, paper.dark); ctx.globalAlpha = BRUSHES[brush].alpha;
        ctx.fill(toPath(outline(d.pts, brush, hl ? Math.max(14, b.ui.size * 4) : b.ui.size, false)));
        ctx.globalAlpha = 1;
      }
    }
    if (d?.k === 'shape' && d.el) drawEl(ctx, d.el, { dark: paper.dark, assets: doc.assets, scale: this.dpr * z, ink: paper.ink });
    if (d?.k === 'link' && !d.before && Math.hypot(d.el.w, d.el.h) > 2) drawEl(ctx, d.el, { dark: paper.dark, assets: doc.assets, scale: this.dpr * z, ink: paper.ink });

    // láser: estela que se apaga
    if (this.lasers.length) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      this.lasers = this.lasers.filter((l) => (l.pts = l.pts.filter((p) => now - p.t < 1600)).length > 0 || (this.drag?.k === 'laser' && l === this.lasers[this.lasers.length - 1]));
      for (const l of this.lasers) for (let i = 1; i < l.pts.length; i++) {
        const a = 1 - (now - l.pts[i].t) / 1600;
        ctx.strokeStyle = `rgba(240,48,48,${a})`; ctx.lineWidth = (2 + 4 * a) / z;
        ctx.beginPath(); ctx.moveTo(l.pts[i - 1].x, l.pts[i - 1].y); ctx.lineTo(l.pts[i].x, l.pts[i].y); ctx.stroke();
      }
    }

    // selección
    const sel = b.selected(); const sb = boxOf(sel);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // elemento al que se va a pegar el conector
    const linking = b.ui.tool === 'shape' && b.ui.shape === 'connector' && !b.ui.readOnly;
    const hotId = d?.k === 'link' ? d.target : linking && !d && this.pointer ? this.attachAt(...this.toWorld(this.pointer[0], this.pointer[1]), null)?.id : null;
    const hot = hotId ? b.get(hotId) : null;
    if (hot) {
      const hb = bbox(hot); const [x, y] = this.toScreen(hb.x, hb.y);
      ctx.strokeStyle = accent; ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(x) - 4, Math.round(y) - 4, Math.round(hb.w * z) + 8, Math.round(hb.h * z) + 8);
    }
    const one = sel.length === 1 ? sel[0] : null;
    if (one?.type === 'connector' && b.ui.tool === 'select') {
      ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.fillStyle = '#fff';
      for (const [wx, wy] of [[one.x, one.y], [one.x + one.w, one.y + one.h]]) {
        const [x, y] = this.toScreen(wx, wy);
        ctx.beginPath(); ctx.arc(x, y, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    } else if (sb && b.ui.tool === 'select') {
      const [x, y] = this.toScreen(sb.x, sb.y); const w = sb.w * z, h = sb.h * z;
      const orbit = !!this.orbitId;
      ctx.strokeStyle = orbit ? `rgb(${rgb})` : accent; ctx.lineWidth = orbit ? 2 : 1.5;
      ctx.strokeRect(Math.round(x) - 4.5, Math.round(y) - 4.5, Math.round(w) + 9, Math.round(h) + 9);
      if (!orbit) for (const [hx, hy] of [[x - 4, y - 4], [x + w + 4, y - 4], [x + w + 4, y + h + 4], [x - 4, y + h + 4]]) {
        ctx.fillStyle = '#fff'; ctx.fillRect(hx - 4.5, hy - 4.5, 9, 9); ctx.strokeRect(Math.round(hx) - 4.5, Math.round(hy) - 4.5, 9, 9);
      }
    }
    if (d?.k === 'marquee' && b.ui.tool === 'select') {
      const [ax, ay] = this.toScreen(d.a[0], d.a[1]), [bx, by] = this.toScreen(d.b[0], d.b[1]);
      ctx.fillStyle = paper.dark ? 'rgba(157,180,255,.12)' : 'rgba(24,50,126,.07)'; ctx.strokeStyle = accent; ctx.lineWidth = 1;
      ctx.fillRect(ax, ay, bx - ax, by - ay); ctx.strokeRect(Math.round(ax) + 0.5, Math.round(ay) + 0.5, Math.round(bx - ax), Math.round(by - ay));
    }
    // medida en vivo mientras se traza una figura
    if (d?.k === 'shape' && d.el && this.pointer) {
      const txt = shapeMeasure(d.el); ctx.font = `500 11px ${MONO}`; ctx.textBaseline = 'middle';
      const tw = Math.ceil(ctx.measureText(txt).width) + 12;
      const lx = Math.round(Math.min(this.vw - tw - 6, this.pointer[0] + 14)), ly = Math.round(Math.min(this.vh - 26, this.pointer[1] + 16));
      ctx.fillStyle = '#FBFCFE'; ctx.fillRect(lx, ly, tw, 20); ctx.strokeStyle = '#18327E'; ctx.lineWidth = 1; ctx.strokeRect(lx + 0.5, ly + 0.5, tw - 1, 19);
      ctx.fillStyle = '#10131A'; ctx.fillText(txt, lx + 6, ly + 10.5); ctx.textBaseline = 'top';
    }
    // cursores dibujados
    if (this.pointer && !this.spaceDown) {
      const t = b.ui.tool; const [sx, sy] = this.pointer;
      if (t === 'eraser' && !b.ui.readOnly) { ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx, sy, 10, 0, 7); ctx.stroke(); }
      if (t === 'laser') { ctx.fillStyle = 'rgba(240,48,48,.95)'; ctx.beginPath(); ctx.arc(sx, sy, 5, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(240,48,48,.25)'; ctx.beginPath(); ctx.arc(sx, sy, 11, 0, 7); ctx.fill(); }
    }
    this.drawRulers(ctx, rgb);
  }

  /** Reglas del margen: graduación 1/5/10 mm, puntero, páginas y renglón activo. */
  private pagesAt = -1; private pagesUsed = 1;
  private drawRulers(ctx: CanvasRenderingContext2D, rgb: string) {
    const z = this.cam.z; const doc = this.board.doc;
    const bg = '#FBFCFE', seam = '#D9DEE8', mute = '#5B6478', blue = '#18327E', ink = '#10131A';
    ctx.fillStyle = bg; ctx.fillRect(0, 0, this.vw, RULER); ctx.fillRect(0, 0, RULER, this.vh);
    ctx.fillStyle = seam; ctx.fillRect(0, RULER - 1, this.vw, 1); ctx.fillRect(RULER - 1, 0, 1, this.vh);
    // paso de las etiquetas: 1, 2, 5, 10… cm según el zoom
    let labelCm = 1; for (const s of [1, 2, 5, 10, 20, 50, 100]) { labelCm = s; if (s * CM * z >= 34) break; }
    ctx.font = `500 10px ${MONO}`; ctx.textBaseline = 'top';
    const tick = (horizontal: boolean) => {
      const origin = horizontal ? this.cam.x : this.cam.y, len = horizontal ? this.vw : this.vh;
      const stepU = MM * z >= 5 ? MM : 5 * MM * z >= 5 ? 5 * MM : CM * z >= 5 ? CM : labelCm * CM;
      const first = Math.max(0, Math.floor(origin / stepU) * stepU); // la hoja empieza en 0
      for (let u = first; (u - origin) * z < len; u += stepU) {
        const s = Math.round((u - origin) * z); if (s < RULER) continue;
        const mm = Math.round(u / MM);
        const major = mm % 10 === 0, mid = mm % 5 === 0;
        const l = major ? 9 : mid ? 6 : 3;
        ctx.fillStyle = `rgba(${rgb},${major ? 1 : mid ? 0.75 : 0.5})`;
        if (horizontal) ctx.fillRect(s, RULER - 1 - l, 1, l); else ctx.fillRect(RULER - 1 - l, s, l, 1);
        if (major && (mm / 10) % labelCm === 0) {
          ctx.fillStyle = mute; const txt = String(mm / 10);
          if (horizontal) ctx.fillText(txt, s + 3, 3);
          else { ctx.save(); ctx.translate(3, s + 3); ctx.fillText(txt, 0, 0); ctx.restore(); }
        }
      }
    };
    tick(true); tick(false);
    // marcas de página en la regla izquierda
    ctx.font = `500 9px ${MONO}`;
    const firstPage = Math.max(0, Math.floor(this.cam.y / doc.page.h));
    // llenas las páginas que ya tienen contenido; solo el contorno en las que aún están en blanco
    if (this.pagesAt !== this.board.contentVersion) { this.pagesAt = this.board.contentVersion; this.pagesUsed = Math.max(1, pageFill(this.board.visible(), doc.page.h).length); }
    for (let n = firstPage; (n * doc.page.h - this.cam.y) * z < this.vh; n++) {
      const s = Math.round((n * doc.page.h - this.cam.y) * z); if (s < RULER) continue;
      if (n < this.pagesUsed) { ctx.fillStyle = blue; ctx.fillRect(0, s, RULER - 1, 13); ctx.fillStyle = '#fff'; }
      else { ctx.fillStyle = bg; ctx.fillRect(0, s, RULER - 1, 13); ctx.strokeStyle = blue; ctx.lineWidth = 1; ctx.strokeRect(0.5, s + 0.5, RULER - 2, 12); ctx.fillStyle = blue; }
      ctx.fillText('P' + (n + 1), 3, s + 2);
    }
    // renglón activo
    if (this.magnetOn() && this.activeLine !== null) {
      const s = Math.round((this.activeLine - this.cam.y) * z);
      if (s > RULER + 8 && s < this.vh) {
        const sp = lineSpacing(doc); const pageTop = Math.floor(this.activeLine / doc.page.h) * doc.page.h;
        const n = Math.round((this.activeLine - pageTop) / sp);
        ctx.fillStyle = `rgb(${rgb})`; ctx.fillRect(0, s - 7, RULER - 1, 14);
        // texto en tinta o en blanco según cuál contraste más con la tinta del rayado
        const [r, g, b] = rgb.split(',').map((v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        ctx.fillStyle = lum > 0.18 ? ink : '#fff'; ctx.font = `500 10px ${MONO}`; ctx.textBaseline = 'middle'; ctx.fillText('R' + n, 3, s + 0.5); ctx.textBaseline = 'top';
      }
    }
    // puntero
    if (this.pointer) {
      ctx.fillStyle = blue;
      if (this.pointer[0] > RULER) ctx.fillRect(Math.round(this.pointer[0]), 0, 1, RULER - 1);
      if (this.pointer[1] > RULER) ctx.fillRect(0, Math.round(this.pointer[1]), RULER - 1, 1);
    }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, RULER - 1, RULER - 1);
    ctx.fillStyle = mute; ctx.font = `500 9px ${MONO}`; ctx.fillText('cm', 5, 8);
  }
}

/** Ocupación de cada página (0..1) y total de páginas con contenido. */
export function pageFill(els: El[], pageH: number): number[] {
  const fill: number[] = [];
  for (const el of els) {
    const b = bbox(el);
    const first = Math.max(0, Math.floor(b.y / pageH)), last = Math.max(0, Math.floor((b.y + b.h - 0.01) / pageH));
    for (let n = first; n <= last && n < 200; n++) {
      const bottom = Math.min(b.y + b.h, (n + 1) * pageH) - n * pageH;
      fill[n] = Math.max(fill[n] ?? 0, Math.min(1, bottom / pageH));
    }
  }
  for (let i = 0; i < fill.length; i++) fill[i] = fill[i] ?? 0;
  return fill;
}
export { pathLength };
