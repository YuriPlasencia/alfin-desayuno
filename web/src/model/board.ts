import { useSyncExternalStore } from 'react';
import type { BoardDoc, Brush, El, Layer, Mode, ShapeTool } from './types';
import { BASIC_SHAPES, INK, NOTE_COLOR, uid } from './types';
import { BASE_LAYER, layerId, layersOf, layerView } from './layers';
import { routeConnector } from '../engine/connect';
import { anchorEls } from '../engine/geom';

export type Tool = 'select' | 'pen' | 'highlighter' | 'eraser' | 'shape' | 'text' | 'laser' | 'pan';

export interface UiState {
  tool: Tool;
  brush: Brush;
  color: string;
  size: number;
  shape: ShapeTool;
  fill: boolean;
  /** conectores en ángulo recto */
  elbow: boolean;
  /** papel de la próxima nota adhesiva */
  noteColor: string;
  /** capa activa: ahí cae lo nuevo que se dibuja */
  layer: string;
  /** figuras con trazo discontinuo */
  dash: boolean;
  /** ajustar figuras y movimientos a la guía de 5 mm */
  grid: boolean;
  /** renglón magnético */
  magnet: boolean;
  /** al seleccionar, tocar la letra a mano toma el renglón entero y no un trazo suelto */
  pickLine: boolean;
  /** convertir trazo en figura al mantener quieto */
  snapShapes: boolean;
  /** con stylus presente, el dedo solo mueve la hoja */
  penOnly: boolean;
  fontSize: number;
  readOnly: boolean;
}

type Op =
  | { t: 'add'; els: El[] }
  | { t: 'del'; els: El[]; at: number[] }
  | { t: 'upd'; before: El[]; after: El[] }
  | { t: 'order'; before: string[]; after: string[] }
  | { t: 'doc'; before: Partial<BoardDoc>; after: Partial<BoardDoc> }
  | { t: 'batch'; ops: Op[] };

export const MODE_DEFAULTS: Record<Mode, Partial<UiState>> = {
  clase: { tool: 'pen', brush: 'marcador', size: 5, magnet: false, pickLine: true, snapShapes: true, grid: false, dash: false },
  mate: { tool: 'pen', brush: 'lapiz', size: 3.5, magnet: true, pickLine: true, snapShapes: true, grid: false, dash: false },
  arte: { tool: 'pen', brush: 'pincel', size: 10, magnet: false, pickLine: false, snapShapes: false, grid: false, dash: false },
  notas: { tool: 'select', brush: 'marcador', size: 3.5, magnet: false, pickLine: false, snapShapes: true, grid: true, dash: false },
  diseno: { tool: 'shape', brush: 'tinta', size: 2.5, magnet: false, pickLine: false, snapShapes: true, grid: true, dash: false },
};

export class Board {
  doc: BoardDoc;
  ui: UiState;
  selection = new Set<string>();
  /** cambia con cualquier cosa (para React) */
  version = 0;
  /** cambia solo con el contenido del documento (para guardar y redibujar) */
  contentVersion = 0;
  private undoStack: Op[] = [];
  private redoStack: Op[] = [];
  private listeners = new Set<() => void>();
  private index: Map<string, El> | null = null;
  /** al abrirla había contenido fuera del inicio de la hoja y hubo que traerlo dentro */
  anchored = false;

  constructor(doc: BoardDoc, readOnly = false) {
    this.doc = this.anchor(doc);
    this.ui = {
      tool: 'pen', brush: 'lapiz', color: INK.negro, size: 3.5, shape: 'rect', fill: false, dash: false, grid: false, elbow: false, noteColor: NOTE_COLOR, layer: BASE_LAYER,
      magnet: true, pickLine: true, snapShapes: true, penOnly: false, fontSize: 28, readOnly,
      ...MODE_DEFAULTS[doc.mode],
    };
    if (readOnly) this.ui.tool = 'pan';
    const top = layersOf(doc); this.ui.layer = top[top.length - 1].id;
    this.reflow();
  }

  private anchor(doc: BoardDoc): BoardDoc {
    const els = anchorEls(doc.els, doc.page.h);
    if (!els) return doc;
    this.anchored = true;
    return { ...doc, els };
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit(content: boolean) {
    this.version++;
    if (content) {
      this.contentVersion++; this.index = null; this.reflow();
      // lo que queda en una capa oculta o bloqueada deja de estar seleccionado
      if (this.selection.size && this.doc.layers) { const ok = new Set(this.editable().map((e) => e.id)); for (const id of this.selection) if (!ok.has(id)) this.selection.delete(id); }
    }
    this.listeners.forEach((fn) => fn());
  }

  // ---- capas ---------------------------------------------------------------
  layers(): Layer[] { return layersOf(this.doc); }
  /** Capa activa; si la que estaba elegida ya no existe, la de más arriba. */
  get layer(): Layer { const ls = this.layers(); return ls.find((l) => l.id === this.ui.layer) ?? ls[ls.length - 1]; }
  /** Elementos en orden de dibujo, sin las capas ocultas. */
  visible(): El[] { return layerView(this.doc).visible; }
  /** Los que se pueden tocar: ni en capa oculta ni en capa bloqueada. */
  editable(): El[] { return layerView(this.doc).editable; }
  /** Pone un elemento nuevo en la capa activa. */
  onLayer<T extends El>(el: T): T { const id = this.layer.id; return layerId(el) === id ? el : { ...el, layer: id === BASE_LAYER ? undefined : id }; }
  /** Por qué no se puede dibujar ahora mismo, o null si se puede. */
  drawBlock(): string | null {
    const l = this.layer;
    return l.hidden ? `La capa «${l.name}» está oculta: muéstrala para dibujar en ella` : l.locked ? `La capa «${l.name}» está bloqueada: desbloquéala para dibujar en ella` : null;
  }
  setLayers(layers: Layer[]) { this.setDoc({ layers }); }
  addLayer(): Layer {
    const ls = this.layers();
    const n = Math.max(ls.length, ...ls.map((l) => Number(/^Capa (\d+)$/.exec(l.name)?.[1] ?? 0))) + 1;
    const layer: Layer = { id: uid(), name: `Capa ${n}` };
    this.setLayers([...ls, layer]); this.setUi({ layer: layer.id });
    return layer;
  }
  /** Quita una capa con todo lo que contiene (un solo paso de deshacer). Devuelve cuántos elementos se fueron con ella. */
  removeLayer(id: string): number {
    const ls = this.layers(); if (ls.length < 2) return 0;
    const ids = this.doc.els.filter((e) => layerId(e) === id).map((e) => e.id);
    this.transact(() => { this.remove(ids); this.setLayers(ls.filter((l) => l.id !== id)); });
    return ids.length;
  }
  moveToLayer(ids: Iterable<string>, layer: string) {
    const set = new Set(ids);
    const moved = this.doc.els.filter((e) => set.has(e.id) && layerId(e) !== layer).map((e) => ({ ...e, layer: layer === BASE_LAYER ? undefined : layer }));
    if (moved.length) this.replace(moved);
  }

  // ---- grupos --------------------------------------------------------------
  /** Amplía una lista de ids con el resto de cada grupo tocado. */
  withGroups(ids: Iterable<string>): string[] {
    const set = new Set(ids); const groups = new Set<string>();
    for (const id of set) { const g = this.get(id)?.group; if (g) groups.add(g); }
    if (groups.size) for (const e of this.editable()) if (e.group && groups.has(e.group)) set.add(e.id);
    return [...set];
  }
  group(ids: Iterable<string>) {
    const set = new Set(ids); const g = uid();
    const els = this.doc.els.filter((e) => set.has(e.id));
    if (els.length > 1) this.replace(els.map((e) => ({ ...e, group: g })));
  }
  ungroup(ids: Iterable<string>) {
    const set = new Set(ids);
    const els = this.doc.els.filter((e) => set.has(e.id) && e.group);
    if (els.length) this.replace(els.map((e) => ({ ...e, group: undefined })));
  }

  /** Los conectores siguen a los elementos a los que están pegados. Es estado derivado: no entra en el historial. */
  private reflow(): boolean {
    if (!this.doc.els.some((e) => e.type === 'connector')) return false;
    const get = (id: string) => this.get(id);
    let changed = false;
    const els = this.doc.els.map((e) => { if (e.type !== 'connector') return e; const r = routeConnector(e, get); if (r !== e) changed = true; return r; });
    if (changed) { this.doc.els = els; this.index = null; }
    return changed;
  }
  /** Vuelve a trazar los conectores cuando un elemento cambia de tamaño sin editarse (una ecuación que termina de dibujarse). */
  relink() { if (this.reflow()) { this.version++; this.contentVersion++; this.listeners.forEach((fn) => fn()); } }

  get(id: string): El | undefined {
    if (!this.index) this.index = new Map(this.doc.els.map((e) => [e.id, e]));
    return this.index.get(id);
  }
  selected(): El[] { return this.doc.els.filter((e) => this.selection.has(e.id)); }

  setUi(p: Partial<UiState>) { this.ui = { ...this.ui, ...p }; this.emit(false); }
  setMode(mode: Mode) {
    this.setDoc({ mode });
    this.ui = { ...this.ui, ...MODE_DEFAULTS[mode] };
    if (mode !== 'diseno' && this.ui.shape !== 'connector' && !BASIC_SHAPES.includes(this.ui.shape)) this.ui.shape = 'rect';
    this.select([]);
  }
  select(ids: Iterable<string>) { this.selection = new Set(ids); this.emit(false); }

  // ---- mutaciones registradas -------------------------------------------
  private batch: Op[] | null = null;
  /** Agrupa varias mutaciones en un solo paso de deshacer. */
  transact(fn: () => void) {
    if (this.batch) { fn(); return; }
    this.batch = [];
    try { fn(); } finally {
      const ops = this.batch; this.batch = null;
      if (ops.length === 1) this.push(ops[0]); else if (ops.length) this.push({ t: 'batch', ops });
      this.emit(true);
    }
  }
  /** Pone el documento que llega de otro dispositivo sin perder la selección ni el historial de deshacer. */
  sync(doc: BoardDoc) {
    this.doc = this.anchor(doc);
    const ids = new Set(this.doc.els.map((e) => e.id));
    for (const id of this.selection) if (!ids.has(id)) this.selection.delete(id);
    this.emit(true);
  }
  /** Sustituye el documento entero (seguir en vivo una pizarra compartida). */
  reset(doc: BoardDoc) { this.doc = this.anchor(doc); this.undoStack = []; this.redoStack = []; this.selection = new Set(); this.emit(true); }

  private push(op: Op) { if (this.batch) { this.batch.push(op); return; } this.undoStack.push(op); if (this.undoStack.length > 300) this.undoStack.shift(); this.redoStack = []; }

  add(els: El[], record = true) {
    if (!els.length) return;
    this.doc.els = [...this.doc.els, ...els];
    if (record) this.push({ t: 'add', els });
    this.emit(true);
  }
  remove(ids: Iterable<string>, record = true) {
    const set = new Set(ids);
    const els: El[] = []; const at: number[] = [];
    this.doc.els.forEach((e, i) => { if (set.has(e.id)) { els.push(e); at.push(i); } });
    if (!els.length) return;
    this.doc.els = this.doc.els.filter((e) => !set.has(e.id));
    set.forEach((id) => this.selection.delete(id));
    if (record) this.push({ t: 'del', els, at });
    this.emit(true);
  }
  /** Sustituye elementos por id. Con record=false es una vista previa (arrastre). */
  replace(after: El[], record = true) {
    const map = new Map(after.map((e) => [e.id, e]));
    const before: El[] = [];
    this.doc.els = this.doc.els.map((e) => { const n = map.get(e.id); if (n) { before.push(e); return n; } return e; });
    if (record && before.length) this.push({ t: 'upd', before, after: after.filter((e) => before.some((b) => b.id === e.id)) });
    this.emit(true);
  }
  /** Registra un cambio ya aplicado con replace(…, false). */
  commit(before: El[], after: El[]) { if (before.length) this.push({ t: 'upd', before, after }); this.emit(true); }

  setDoc(p: Partial<BoardDoc>, record = true) {
    const before: Partial<BoardDoc> = {};
    for (const k of Object.keys(p) as (keyof BoardDoc)[]) (before as Record<string, unknown>)[k] = this.doc[k];
    this.doc = { ...this.doc, ...p };
    if (record && !('title' in p)) this.push({ t: 'doc', before, after: p });
    this.emit(true);
  }
  addAsset(id: string, a: BoardDoc['assets'][string]) { this.doc.assets = { ...this.doc.assets, [id]: a }; }

  reorder(ids: Iterable<string>, where: 'front' | 'back') {
    const set = new Set(ids);
    const before = this.doc.els.map((e) => e.id);
    const picked = this.doc.els.filter((e) => set.has(e.id));
    const rest = this.doc.els.filter((e) => !set.has(e.id));
    this.doc.els = where === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    this.push({ t: 'order', before, after: this.doc.els.map((e) => e.id) });
    this.emit(true);
  }

  private applyOrder(ids: string[]) {
    const m = new Map(this.doc.els.map((e) => [e.id, e]));
    this.doc.els = ids.map((id) => m.get(id)).filter(Boolean) as El[];
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  undo() {
    const op = this.undoStack.pop(); if (!op) return;
    this.apply(op, true); this.redoStack.push(op); this.emit(true);
  }
  redo() {
    const op = this.redoStack.pop(); if (!op) return;
    this.apply(op, false); this.undoStack.push(op); this.emit(true);
  }
  private apply(op: Op, inverse: boolean) {
    switch (op.t) {
      case 'add':
      case 'del': {
        const adding = (op.t === 'add') !== inverse;
        if (adding) {
          if (op.t === 'del') { const els = [...this.doc.els]; op.els.forEach((e, i) => els.splice(Math.min(op.at[i], els.length), 0, e)); this.doc.els = els; }
          else this.doc.els = [...this.doc.els, ...op.els];
        } else {
          const set = new Set(op.els.map((e) => e.id));
          this.doc.els = this.doc.els.filter((e) => !set.has(e.id));
          set.forEach((id) => this.selection.delete(id));
        }
        break;
      }
      case 'upd': {
        const map = new Map((inverse ? op.before : op.after).map((e) => [e.id, e]));
        this.doc.els = this.doc.els.map((e) => map.get(e.id) ?? e);
        break;
      }
      case 'order': this.applyOrder(inverse ? op.before : op.after); break;
      case 'doc': this.doc = { ...this.doc, ...(inverse ? op.before : op.after) }; break;
      case 'batch': (inverse ? [...op.ops].reverse() : op.ops).forEach((o) => this.apply(o, inverse)); break;
    }
  }
}

export function useBoard(board: Board): number {
  return useSyncExternalStore(board.subscribe, () => board.version);
}
