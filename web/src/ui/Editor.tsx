import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderClosed, Users,
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround,
  ArrowRight, Grid3x3, Group, Layers, MoveHorizontal, Spline, Ungroup,
  ArrowUpRight, Box, BringToFront, ChevronLeft, Circle, Cloud, CloudOff, Copy, Download, Eraser, Eye, Diamond, FileCode2, FileImage, FileText, Hand, HardDrive, Hexagon, LoaderCircle, MoveDiagonal, Ruler, Squircle, Star,
  Highlighter, ImagePlus, Magnet, Maximize, Minus, MousePointer2, Pencil, Plus, Redo2, Rotate3d, Save, SendToBack, Share2, Shapes,
  Sigma, Square, StickyNote, Laser, Trash2, Triangle, Type, Undo2, WandSparkles, Files,
  ListChecks, ShoppingBasket, ThumbsUp, LayoutGrid, Send,
} from 'lucide-react';
import { Board, useBoard, type Tool } from '../model/board';
import type { Brush, El, Heads, ImageEl, LatexEl, Mode, Model3DEl, Model3DSource, NoteEl, Paper, Ruling, RulingInk, ShapeTool, StrokeEl, TextEl } from '../model/types';
import { CM, INK, NOTE_SIDE, uid } from '../model/types';
import { pageFill, RULER, Stage } from '../engine/stage';
import { alignable, alignEls, bbox, boxOf, cloneEls, isLineShape, NOTE_FONT, NOTE_PAD, shapeMeasure, TEXT_FONT, type AlignOp, type Box as Rect } from '../engine/geom';
import { inkFor, noteColors, PAPER, RULING_INK } from '../engine/render';
import { BRUSHES } from '../engine/stroke';
import { latexSize, renderLatex } from '../engine/latex';
import { ApiError, useUser } from '../data/api';
import { mergeDocs } from '../data/merge';
import { canReadLatex, NeedAI, pagesLeftText, readLatex } from '../ai/read';
import { useMyAI } from '../ai/myai';
import { MyAIDialog } from './MyAI';
import { PlansDialog } from './Plans';
import { boardFolder, boardRev, duplicateBoard, loadBoard, saveBoard, savePreview, uploadToCloud, type Loaded } from '../data/repo';
import { saveBlob, sharePreview, thumbnail, toFile, toLatexDoc, toPDF, toPNG } from '../export';
import { handwritingBlocks, readHandwriting, type Reading } from '../export/handwriting';
import { initials, Menu, Segmented, Switch, toast, toastError } from './kit';
import { AuthDialog, EquationPanel, Model3DPanel, ShareDialog } from './panels';
import { PagesPanel } from './PagesPanel';
import { LayersPanel } from './LayersPanel';
import { NoteSheet } from './NoteSheet';
import { go } from '../router';
import { saveBeforeReload } from '../lib/update';
import { boardToText, checkCount, isChecklist, noteSections, noteToText, sortByAisle, tidyNotes, toggleList } from '../engine/notes';

const MODES: { value: Mode; label: string }[] = [
  { value: 'clase', label: 'Clase' }, { value: 'mate', label: 'Matemáticas' }, { value: 'arte', label: 'Arte' }, { value: 'diseno', label: 'Diseño' }, { value: 'notas', label: 'Notas' },
];
const BASE_INKS = [INK.negro, INK.azul, INK.rojo, INK.verde];
const MORE_INKS = [INK.naranja, INK.violeta, '#F2B705', '#2D9CDB', '#E0569B', '#8B5E3C', '#7A8394', INK.tiza];
const INK_NAMES: Record<string, string> = {
  [INK.negro]: 'Negro', [INK.azul]: 'Azul', [INK.rojo]: 'Rojo', [INK.verde]: 'Verde', [INK.naranja]: 'Naranja', [INK.violeta]: 'Violeta',
  '#F2B705': 'Amarillo', '#2D9CDB': 'Celeste', '#E0569B': 'Rosa', '#8B5E3C': 'Marrón', '#7A8394': 'Gris', [INK.tiza]: 'Blanco',
};
/** Papeles de nota que se ofrecen al escribir. */
const NOTE_PAPERS = ['#F2B705', '#2D9CDB', '#E0569B', INK.verde, INK.naranja, INK.violeta];
const SIZES = [2, 3.5, 6, 10];
const CONNECTOR = { value: 'connector' as ShapeTool, label: <Spline size={18} />, title: 'Conector: une dos elementos y los sigue al moverlos' };
const HEADS: { value: Heads; label: React.ReactNode; title: string }[] = [
  { value: 'none', label: <Minus size={18} />, title: 'Sin punta' }, { value: 'end', label: <ArrowRight size={18} />, title: 'Una punta' }, { value: 'both', label: <MoveHorizontal size={18} />, title: 'Dos puntas' },
];
const ALIGN: { op: AlignOp; label: string; icon: React.ReactNode }[] = [
  { op: 'left', label: 'Alinear a la izquierda', icon: <AlignStartVertical size={18} /> }, { op: 'hcenter', label: 'Centrar en horizontal', icon: <AlignCenterVertical size={18} /> },
  { op: 'right', label: 'Alinear a la derecha', icon: <AlignEndVertical size={18} /> }, { op: 'top', label: 'Alinear arriba', icon: <AlignStartHorizontal size={18} /> },
  { op: 'vcenter', label: 'Centrar en vertical', icon: <AlignCenterHorizontal size={18} /> }, { op: 'bottom', label: 'Alinear abajo', icon: <AlignEndHorizontal size={18} /> },
];
const SPREAD: typeof ALIGN = [
  { op: 'hspace', label: 'Repartir en horizontal', icon: <AlignHorizontalSpaceAround size={18} /> }, { op: 'vspace', label: 'Repartir en vertical', icon: <AlignVerticalSpaceAround size={18} /> },
];
const SHAPES: { value: ShapeTool; label: React.ReactNode; title: string }[] = [
  { value: 'line', label: <Minus size={18} />, title: 'Recta' }, { value: 'arrow', label: <ArrowUpRight size={18} />, title: 'Flecha' },
  { value: 'rect', label: <Square size={18} />, title: 'Rectángulo' }, { value: 'ellipse', label: <Circle size={18} />, title: 'Elipse' },
  { value: 'triangle', label: <Triangle size={18} />, title: 'Triángulo' },
  CONNECTOR,
];
// El modo Diseño suma figuras de diagrama y dibujo técnico.
const DESIGN_SHAPES: typeof SHAPES = [
  SHAPES[0], SHAPES[1],
  { value: 'arrow2', label: <MoveDiagonal size={18} />, title: 'Flecha doble' },
  { value: 'dim', label: <Ruler size={18} />, title: 'Cota: línea que escribe su medida' },
  SHAPES[2],
  { value: 'round', label: <Squircle size={18} />, title: 'Rectángulo redondeado' },
  SHAPES[3], SHAPES[4],
  { value: 'diamond', label: <Diamond size={18} />, title: 'Rombo' },
  { value: 'hexagon', label: <Hexagon size={18} />, title: 'Hexágono' },
  { value: 'star', label: <Star size={18} />, title: 'Estrella' },
  CONNECTOR,
];
const TOOLS: { tool: Tool; label: string; key: string; icon: React.ReactNode }[] = [
  { tool: 'select', label: 'Seleccionar', key: 'V', icon: <MousePointer2 /> },
  { tool: 'pen', label: 'Lápiz', key: 'P', icon: <Pencil /> },
  { tool: 'highlighter', label: 'Resaltador', key: 'H', icon: <Highlighter /> },
  { tool: 'eraser', label: 'Borrador', key: 'E', icon: <Eraser /> },
  { tool: 'shape', label: 'Formas', key: 'S', icon: <Shapes /> },
  { tool: 'text', label: 'Texto', key: 'T', icon: <Type /> },
];

type PanelState = null | { k: 'equation'; tex: string; editId?: string; replaceIds?: string[] } | { k: 'model3d' } | { k: 'layers' } | { k: 'pages' };
let clipboard: El[] = [];

/**
 * Las notas se escriben siempre en el editor completo (casillas por renglón, «Agregar», sugerencias,
 * colores, «Otra nota», «Enviar»): en el celular llena la pantalla y en la computadora es un panel abajo.
 */
const bigNoteEditor = (_zoom: number) => true;

/** Texto de una nota tal como se guarda: sin espacios ni casillas vacías al final. */
const tidyNoteText = (v: string) => v.replace(/(\n\[ \] ?)+\s*$/, '').replace(/\s+$/, '');

/** «Nota», o cuántas casillas lleva marcadas si es una lista. */
function noteCountText(text: string): string { const c = checkCount(text); return c.total ? `Lista · ${c.done} de ${c.total}` : 'Nota'; }

export function Editor({ id }: { id: string }) {
  const [state, setState] = useState<{ s: 'loading' } | { s: 'error'; message: string; needLogin: boolean } | { s: 'ready'; loaded: Loaded; board: Board }>({ s: 'loading' });
  const user = useUser();
  const [auth, setAuth] = useState(false);
  useEffect(() => {
    let alive = true; setState({ s: 'loading' });
    loadBoard(id).then((loaded) => { if (alive) setState({ s: 'ready', loaded, board: new Board(loaded.doc, loaded.role === 'viewer') }); })
      .catch((e) => { if (alive) setState({ s: 'error', message: e instanceof Error ? e.message : 'No se pudo abrir la pizarra.', needLogin: e instanceof ApiError && !e.offline }); });
    return () => { alive = false; };
  }, [id, user?.id]);
  if (state.s === 'loading') return <div className="center-note"><p>Abriendo la pizarra…</p></div>;
  if (state.s === 'error') return (
    <div className="center-note">
      <h1>No se pudo abrir</h1>
      <p>{state.message}</p>
      {state.needLogin && <p className="muted">Si te mandaron este enlace, puede que esa persona haya dejado de compartir la pizarra o que la tenga guardada solo en su dispositivo. Pídele que la envíe otra vez con el botón «Compartir».</p>}
      <div className="row">
        {state.needLogin && !user && <button className="btn is-primary" onClick={() => setAuth(true)}>Iniciar sesión</button>}
        <button className="btn" onClick={() => go('/')}>Ir a mis pizarras</button>
      </div>
      {auth && <AuthDialog onClose={() => setAuth(false)} />}
    </div>
  );
  return <EditorReady key={state.loaded.doc.id + state.loaded.role} loaded={state.loaded} board={state.board} />;
}

function EditorReady({ loaded, board }: { loaded: Loaded; board: Board }) {
  useBoard(board);
  const user = useUser();
  const host = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const [, setView] = useState(0);
  const [panel, setPanel] = useState<PanelState>(null);
  /** `from`: la nota tal como estaba al abrir el editor (para «Cancelar» y para un solo paso de deshacer) */
  const [textEdit, setTextEdit] = useState<{ id?: string; x: number; y: number; value: string; from?: NoteEl } | null>(null);
  const [dialog, setDialog] = useState<null | 'share' | 'auth' | 'ai' | 'plans'>(null);
  const myAI = useMyAI();
  const [where, setWhere] = useState(loaded.where);
  const [folder, setFolder] = useState(loaded.folder);
  const [save, setSave] = useState<'saved' | 'dirty' | 'saving' | 'offline'>('saved');
  const [busy, setBusy] = useState('');
  const savedVersion = useRef(board.contentVersion);
  const lastThumb = useRef(0);
  const rev = useRef(loaded.rev);
  const readOnly = board.ui.readOnly;
  const ui = board.ui, doc = board.doc;
  const stage = stageRef.current;

  // ---- stage --------------------------------------------------------------
  useEffect(() => {
    let raf = 0;
    const s = new Stage(host.current!, board, {
      toast: (m, a) => toast(m, a),
      editText: (req) => { const el = req.id ? board.get(req.id) : undefined; setTextEdit({ ...req, value: el?.type === 'text' || el?.type === 'note' ? el.text : '', from: el?.type === 'note' ? el : undefined }); },
      editLatex: (elId) => { const el = board.get(elId); if (el?.type === 'latex') setPanel({ k: 'equation', tex: el.tex, editId: elId }); },
      view: () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; setView((v) => v + 1); }); },
    });
    stageRef.current = s; setView((v) => v + 1);
    return () => { cancelAnimationFrame(raf); s.dispose(); stageRef.current = null; };
  }, [board]);

  // ---- guardado -----------------------------------------------------------
  const whereRef = useRef(where); whereRef.current = where;
  // Última versión en común con el servidor: contra ella se sabe qué cambió aquí al unir con otro dispositivo.
  // Con el enlace público encendido, se mantiene al día la imagen que WhatsApp enseña junto al enlace.
  const linkOn = useRef(!!loaded.link); const lastPreview = useRef(0);
  const pushPreview = useCallback(async () => {
    if (whereRef.current !== 'cloud') return;
    lastPreview.current = Date.now();
    try { const img = await sharePreview(board.doc); if (img) await savePreview(board.doc.id, img); } catch { /* la próxima vez */ }
  }, [board]);
  const base = useRef<typeof board.doc>({ ...board.doc });
  const saving = useRef(false);
  /**
   * Lo que se escribe en una nota pasa a la hoja mientras se escribe, no solo al tocar «Listo»: así se guarda
   * y llega a los otros equipos aunque el editor siga abierto. El paso de deshacer se registra al terminar.
   */
  const textRef = useRef(textEdit); textRef.current = textEdit;
  const writeNote = useCallback(() => {
    const t = textRef.current; if (!t?.id || !t.from) return;
    const el = board.get(t.id); const text = tidyNoteText(t.value);
    if (el?.type === 'note' && el.text !== text) board.replace([{ ...el, text }], false);
  }, [board]);
  useEffect(() => {
    if (!textEdit?.from) return;
    const t = setTimeout(writeNote, 300);
    return () => clearTimeout(t);
  }, [textEdit, writeNote]);
  /**
   * Trae lo que otro dispositivo guardó. Si aquí no hay nada pendiente, se muestra tal cual;
   * si lo hay, se une elemento por elemento y lo de aquí se guarda después encima.
   */
  const pull = useCallback(async () => {
    if (whereRef.current !== 'cloud' || stageRef.current?.dragging) return;
    const l = await loadBoard(board.doc.id);
    if (l.rev === rev.current || stageRef.current?.dragging) return;
    const dirty = !readOnly && board.contentVersion !== savedVersion.current;
    board.sync(dirty ? mergeDocs(base.current, board.doc, l.doc) : l.doc);
    rev.current = l.rev; base.current = { ...l.doc };
    if (!dirty) savedVersion.current = board.contentVersion;
  }, [board, readOnly]);
  const flush = useCallback(async (forceThumb = false): Promise<boolean> => {
    if (!readOnly) writeNote(); // lo último tecleado en una nota abierta
    if (readOnly || board.contentVersion === savedVersion.current) return true;
    if (saving.current) return false;
    const v = board.contentVersion; saving.current = true; setSave('saving');
    try {
      let thumb: string | null = null;
      if (forceThumb || Date.now() - lastThumb.current > 20000) { thumb = await thumbnail(board.doc); lastThumb.current = Date.now(); }
      const sent = { ...board.doc };
      rev.current = await saveBoard(board.doc, whereRef.current, thumb, rev.current);
      base.current = sent;
      savedVersion.current = v; setSave(board.contentVersion === v ? 'saved' : 'dirty');
      if (linkOn.current && (forceThumb || Date.now() - lastPreview.current > 20000)) void pushPreview();
      return true;
    } catch (e) {
      // otro dispositivo guardó antes: se une con lo suyo y se vuelve a guardar
      if (e instanceof ApiError && e.status === 409) { saving.current = false; try { await pull(); } catch { /* se reintenta luego */ } setSave('dirty'); return false; }
      setSave('offline'); if (!(e instanceof ApiError && e.offline)) toastError(e); return false;
    } finally { saving.current = false; }
  }, [board, readOnly, pull, pushPreview, writeNote]);
  useEffect(() => {
    if (readOnly || board.contentVersion === savedVersion.current) return;
    setSave((s) => (s === 'offline' ? s : 'dirty'));
    const t = setTimeout(() => { void flush(); }, 1200);
    return () => clearTimeout(t);
  }, [board.contentVersion, flush, readOnly]);
  useEffect(() => {
    const retry = setInterval(() => { if (board.contentVersion !== savedVersion.current) void flush(); }, 8000);
    const hide = () => { if (document.visibilityState === 'hidden') void flush(true); };
    document.addEventListener('visibilitychange', hide);
    // al salir se guarda lo pendiente; si hay versión nueva esperando, la recarga aguarda a ese guardado
    const saved = saveBeforeReload(() => flush(true));
    return () => { clearInterval(retry); document.removeEventListener('visibilitychange', hide); saved(); };
  }, [board, flush]);
  // una pizarra antigua con notas por encima del inicio: ya están dentro; se avisa y se guarda así
  useEffect(() => {
    if (!board.anchored) return;
    board.anchored = false;
    toast('Había notas fuera del inicio de la hoja. Las traje dentro: ahora empiezan en la página 1.');
    if (!readOnly) { savedVersion.current = -1; void flush(true); }
  }, [board, flush, readOnly]);
  // Con cuenta, una pizarra que quedó solo en este equipo (hecha sin sesión o sin conexión) sube sola a la cuenta:
  // al abrirla y, si no hay conexión, cada 15 s hasta lograrlo. Mientras sube no se guarda, para no cruzarse.
  useEffect(() => {
    if (where !== 'local' || !user?.id || readOnly) return;
    let alive = true;
    const up = async () => {
      if (saving.current || !(await flush()) || saving.current || !alive) return;
      saving.current = true;
      try {
        await uploadToCloud(board.doc.id);
        whereRef.current = 'cloud'; setWhere('cloud');
        void boardFolder(board.doc.id).then((f) => { if (alive) setFolder(f); }).catch(() => {});
      } catch { /* sin conexión: se intenta de nuevo */ } finally { saving.current = false; }
    };
    void up();
    const t = setInterval(() => void up(), 15000);
    return () => { alive = false; clearInterval(t); };
  }, [where, user?.id, readOnly, board, flush]);
  // Seguir los cambios hechos en otro dispositivo o por otra persona: cada 4 s y al volver a la pestaña.
  useEffect(() => {
    if (where !== 'cloud') return;
    const check = () => {
      if (document.visibilityState !== 'visible' || saving.current) return;
      void boardRev(board.doc.id).then((r) => { if (r !== rev.current && !saving.current) return pull(); }).catch(() => {});
    };
    const t = setInterval(check, 4000);
    document.addEventListener('visibilitychange', check); window.addEventListener('focus', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, [where, board, pull]);

  // ---- insertar -----------------------------------------------------------
  // Centro de la vista; si ya hay algo justo ahí, baja en diagonal para no taparlo.
  const place = (w: number, h: number): [number, number] => {
    const [cx, cy] = stageRef.current!.centerWorld();
    let x = Math.round(cx - w / 2), y = Math.round(cy - h / 2);
    for (let i = 0; i < 8 && board.doc.els.some((e) => { const b = bbox(e); return Math.abs(b.x + b.w / 2 - (x + w / 2)) < 24 && Math.abs(b.y + b.h / 2 - (y + h / 2)) < 24; }); i++) { x += 40; y += 40; }
    return [x, y];
  };
  const afterInsert = (el: El) => { board.setUi({ tool: 'select' }); board.select([el.id]); };
  /** Avisa y devuelve true si la capa activa no admite elementos nuevos (oculta o bloqueada). */
  const blocked = () => { const why = board.drawBlock(); if (why) toast(why); return !!why; };

  const insertLatex = async (tex: string, replaceIds?: string[]) => {
    await renderLatex(tex);
    const color = ui.color;
    if (replaceIds?.length) {
      const olds = replaceIds.map((i) => board.get(i)).filter(Boolean) as El[];
      const box = boxOf(olds);
      const unit = latexSize(tex, 1) ?? { w: 4, h: 2 };
      const fontSize = box ? Math.max(14, Math.min(140, (box.h * 0.82) / unit.h)) : ui.fontSize;
      const el: LatexEl = { id: uid(), type: 'latex', tex, color: (olds[0] as StrokeEl).color ?? color, fontSize, x: box?.x ?? 0, y: box ? box.y + (box.h - unit.h * fontSize) / 2 : 0, layer: olds[0]?.layer };
      board.transact(() => { board.remove(replaceIds); board.add([el]); });
      afterInsert(el);
    } else {
      if (blocked()) return;
      const s = latexSize(tex, ui.fontSize) ?? { w: 100, h: 40 };
      const sel = boxOf(board.selected());
      const [x, y] = sel ? [sel.x, sel.y + sel.h + 16] : place(s.w, s.h);
      const el: LatexEl = board.onLayer({ id: uid(), type: 'latex', tex, color, fontSize: ui.fontSize, x, y });
      board.add([el]); afterInsert(el);
    }
    setPanel(null);
  };
  const insert3D = (source: Model3DSource) => {
    if (blocked()) return;
    const w = 360, h = 300; const [x, y] = place(w, h);
    const el: Model3DEl = board.onLayer<Model3DEl>({ id: uid(), type: 'model3d', x, y, w, h, source, theta: 0.65, phi: 0.42, dist: 1, color: source.kind === 'surface' ? INK.naranja : '#3D6BE0', wire: false, axes: source.kind === 'surface' });
    board.add([el]); afterInsert(el); setPanel(null);
    toast('Doble clic sobre el objeto para girarlo');
  };
  /**
   * Sitio libre para una nota nueva: el más cercano al centro de la vista que no tape nada que se pueda tocar.
   * Las columnas de un tablero (capa bloqueada) no cuentan: sobre ellas sí se ponen notas.
   */
  const freeSpot = (w: number, h: number): [number, number] => {
    const [cx, cy] = stageRef.current!.centerWorld(); const pw = board.doc.page.w, gap = 16, step = 40;
    const boxes = board.editable().filter((e) => e.type !== 'connector').map(bbox);
    const x0 = Math.round((cx - w / 2) / step) * step, y0 = Math.round((cy - h / 2) / step) * step;
    const cands: [number, number, number][] = [];
    for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
      const x = x0 + i * step, y = y0 + j * step;
      if (x < gap || y < gap || x + w > pw - gap) continue;
      cands.push([x, y, i * i + j * j]);
    }
    cands.sort((a, b) => a[2] - b[2]);
    const hit = cands.find(([x, y]) => !boxes.some((b) => x < b.x + b.w + gap && x + w + gap > b.x && y < b.y + b.h + gap && y + h + gap > b.y));
    return hit ? [hit[0], hit[1]] : place(w, h);
  };
  const insertNote = () => {
    if (blocked()) return;
    // con la hoja muy alejada (un teléfono) la nota saldría ilegible: se acerca hasta poder escribir en ella
    const st = stageRef.current!; if (!bigNoteEditor(st.cam.z) && st.cam.z * NOTE_SIDE < 150) st.setZoom(220 / NOTE_SIDE);
    const [px, py] = freeSpot(NOTE_SIDE, NOTE_SIDE); const g = ui.grid ? CM / 2 : 1;
    const el: NoteEl = board.onLayer({ id: uid(), type: 'note', x: Math.round(px / g) * g, y: Math.round(py / g) * g, w: NOTE_SIDE, h: NOTE_SIDE, text: '', color: ui.noteColor });
    board.add([el]); afterInsert(el);
    setTextEdit({ id: el.id, x: el.x, y: el.y, value: '', from: el });
  };
  const readDataUrl = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('No se pudo leer el archivo.')); r.readAsDataURL(f); });
  const insertFile = async (f: File) => {
    if (readOnly || blocked()) return;
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    try {
      if (['glb', 'gltf', 'obj', 'stl'].includes(ext)) {
        if (f.size > 15e6) throw new Error('Ese modelo pesa más de 15 MB. Redúcelo o expórtalo con menos detalle.');
        const asset = uid(); board.addAsset(asset, { name: f.name, mime: f.type || 'model/' + ext, data: await readDataUrl(f) });
        insert3D({ kind: 'file', asset, format: ext as 'glb', name: f.name });
      } else if (f.type.startsWith('image/')) {
        if (f.size > 8e6) throw new Error('Esa imagen pesa más de 8 MB. Usa una versión más ligera.');
        const data = await readDataUrl(f);
        const img = new Image(); img.src = data; await img.decode();
        const k = Math.min(1, 640 / img.naturalWidth, 480 / img.naturalHeight);
        const w = img.naturalWidth * k, h = img.naturalHeight * k; const [x, y] = place(w, h);
        const asset = uid(); board.addAsset(asset, { name: f.name, mime: f.type, data });
        const el: ImageEl = board.onLayer({ id: uid(), type: 'image', x, y, w, h, asset });
        board.add([el]); afterInsert(el);
      } else throw new Error('Ese tipo de archivo no se puede poner en la pizarra. Sirven imágenes y modelos GLB, glTF, OBJ o STL.');
    } catch (e) { toastError(e); }
  };

  // Errores al leer la letra: sin IA ni cuenta, o con el tope de Juntay agotado, se ofrece conectar «Mi IA».
  const readError = (e: unknown) => {
    if (e instanceof NeedAI) { setDialog('ai'); return; }
    const msg = e instanceof Error ? e.message : 'No se pudo leer tu letra.';
    if (e instanceof ApiError && e.status === 402 && !myAI) toast(msg, { label: 'Ver planes', run: () => setDialog('plans') }, true);
    else if (!(e instanceof ApiError)) toast(msg, { label: 'Mi IA', run: () => setDialog('ai') }, true);
    else toastError(e);
  };

  const convertSelection = async () => {
    const ids = board.selected().filter((e) => e.type === 'stroke').map((e) => e.id);
    if (!ids.length) return;
    if (!canReadLatex()) { setDialog('ai'); return; }
    const png = stageRef.current!.selectionPNG();
    if (!png) return;
    setBusy('Leyendo tu letra…');
    const box = boxOf(board.selected().filter((e) => e.type === 'stroke'));
    const page = box ? Math.max(0, Math.floor((box.y + box.h / 2) / board.doc.page.h)) : 0;
    try {
      const r = await readLatex(png, loaded.doc.id, page);
      setPanel({ k: 'equation', tex: r.latex, replaceIds: ids });
      const left = pagesLeftText(r.pages);
      if (left) toast(left);
    }
    catch (e) { readError(e); }
    finally { setBusy(''); }
  };

  /** Deja la nota como estaba al abrir el editor; si era nueva y no tenía nada, se quita de la hoja. */
  const cancelNote = (note: NoteEl, from?: NoteEl) => {
    if (from && (note.text !== from.text || note.color !== from.color)) board.replace([{ ...note, text: from.text, color: from.color }], false);
    if (!from?.text) board.remove([note.id]);
  };

  const commitText = () => {
    const t = textEdit; if (!t) return;
    setTextEdit(null);
    const value = tidyNoteText(t.value);
    if (t.id) {
      const el = board.get(t.id);
      if (el?.type === 'note') { // una nota en blanco sigue siendo una nota
        // el texto ya está en la hoja (se fue poniendo al escribir): aquí queda como un solo paso de deshacer
        const from = t.from ?? el, after = { ...el, text: value };
        if (value !== el.text) board.replace([after], false);
        if (from.text !== value || from.color !== el.color) board.commit([{ ...el, text: from.text, color: from.color }], [after]);
      }
      else if (el?.type === 'text') { if (!value) board.remove([t.id]); else if (value !== el.text) board.replace([{ ...el, text: value }]); }
    } else if (value) {
      const el: TextEl = board.onLayer({ id: uid(), type: 'text', x: t.x, y: t.y - ui.fontSize * 0.6, text: value, color: ui.color, fontSize: ui.fontSize });
      board.add([el]);
    }
  };

  const duplicate = () => {
    const sel = board.selected(); if (!sel.length) return;
    const copies = cloneEls(sel, 24, 24);
    board.add(copies); board.select(copies.map((c) => c.id));
  };
  // Con varios elementos se alinean entre sí; con uno solo, contra los márgenes de su página.
  const align = (op: AlignOp) => {
    const cur = board.selected(); const units = alignable(cur);
    let ref: Rect | undefined;
    if (units.length === 1) { const b = bbox(units[0]); const n = Math.max(0, Math.floor((b.y + b.h / 2) / doc.page.h)); ref = { x: CM, y: n * doc.page.h + CM, w: doc.page.w - 2 * CM, h: doc.page.h - 2 * CM }; }
    const moved = alignEls(cur, op, ref);
    if (moved.length) board.replace(moved); else toast('Ya estaba en su sitio');
  };
  const clearPage = () => {
    const st = stageRef.current!; const n = st.currentPage(); const h = doc.page.h;
    const ids = board.editable().filter((e) => { const b = bbox(e); const c = b.y + b.h / 2; return c >= n * h && c < (n + 1) * h; }).map((e) => e.id);
    if (!ids.length) { toast('Esta página ya está vacía'); return; }
    board.remove(ids);
    toast(`Página ${n + 1} vaciada`, { label: 'Deshacer', run: () => board.undo() });
  };

  // ---- teclado, pegar y soltar -------------------------------------------
  useEffect(() => {
    const typing = (e: Event) => { const t = e.target as HTMLElement; return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || !!document.querySelector('dialog[open]'); };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const st = stageRef.current; if (!st) return;
      const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
      if (e.code === 'Space') { st.setSpace(true); e.preventDefault(); return; }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) board.redo(); else board.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); board.redo(); return; }
      if (mod && k === 's') { e.preventDefault(); void flush(true).then((ok) => ok && toast('Guardado')); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); st.zoomBy(1.25); return; }
      if (mod && k === '-') { e.preventDefault(); st.zoomBy(0.8); return; }
      if (mod && k === '0') { e.preventDefault(); st.fitWidth(); return; }
      if (readOnly) { if (k === 'l') board.setUi({ tool: ui.tool === 'laser' ? 'pan' : 'laser' }); return; }
      if (mod && k === 'a') { e.preventDefault(); board.setUi({ tool: 'select' }); board.select(board.editable().map((x) => x.id)); return; }
      if (mod && k === 'g') { e.preventDefault(); if (e.shiftKey) board.ungroup(board.selection); else board.group(board.selection); return; }
      if (mod && k === 'c') { clipboard = board.selected(); return; }
      if (mod && k === 'x') { clipboard = board.selected(); st.deleteSelection(); return; }
      if (mod && k === 'd') { e.preventDefault(); duplicate(); return; }
      if (mod) return;
      if (k === 'delete' || k === 'backspace') { st.deleteSelection(); e.preventDefault(); return; }
      if (k === 'escape') { if (st.orbitId) st.setOrbit(null); else board.select([]); return; }
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) board.setUi({ tool: t.tool });
      else if (k === 'l') board.setUi({ tool: 'laser' });
      else if (k === 'm') board.setUi({ tool: 'pan' });
      else if (k === 'n') { e.preventDefault(); insertNote(); }
    };
    const upKey = (e: KeyboardEvent) => { if (e.code === 'Space') stageRef.current?.setSpace(false); };
    const paste = (e: ClipboardEvent) => {
      if (typing(e) || readOnly) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); void insertFile(file); return; }
      if (clipboard.length && !blocked()) {
        const copies = cloneEls(clipboard, 24, 24).map((el) => board.onLayer(el)); // lo pegado cae en la capa activa
        clipboard = copies; board.add(copies); board.setUi({ tool: 'select' }); board.select(copies.map((c) => c.id));
      }
    };
    window.addEventListener('keydown', down); window.addEventListener('keyup', upKey); window.addEventListener('paste', paste);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', upKey); window.removeEventListener('paste', paste); };
  }); // se vuelve a enlazar en cada render para leer el estado actual

  // ---- acciones de barra --------------------------------------------------
  const back = async () => { await flush(true); go('/'); };
  const toFolder = async () => { await flush(true); go(folder ? '/c/' + folder.id : '/compartido'); };
  const exportAs = async (kind: 'pdf' | 'tex' | 'png' | 'pizarra') => {
    setBusy(kind === 'pdf' ? 'Preparando el PDF…' : 'Preparando el archivo…');
    try {
      if (kind === 'pdf') await saveBlob(await toPDF(doc), doc.title, 'pdf');
      else if (kind === 'png') await saveBlob(await toPNG(doc), doc.title, 'png');
      else if (kind === 'pizarra') await saveBlob(toFile(doc), doc.title, 'pizarra');
      else {
        // La letra a mano se lee al exportar: cada bloque de escritura pasa por el servidor.
        const blocks = handwritingBlocks(doc);
        let hand: Reading | null = null;
        if (blocks.length && canReadLatex()) {
          setBusy('Leyendo tu letra…');
          hand = await readHandwriting(doc, blocks, (done, total) => setBusy(`Leyendo tu letra… ${done} de ${total}`));
        }
        const r = toLatexDoc(doc, hand ?? undefined);
        if (!r.items) {
          // nada que escribir en el documento: mejor explicar por qué que entregar un .tex vacío
          if (blocks.length && !canReadLatex()) setDialog('ai');
          else if (hand?.error) readError(hand.error);
          else toast(blocks.length ? 'No se reconoció escritura en tus trazos: el .tex saldría vacío' : 'Esta pizarra no tiene ecuaciones ni texto que exportar a LaTeX');
          return;
        }
        await saveBlob(new Blob([r.tex], { type: 'application/x-tex' }), doc.title, 'tex');
        if (blocks.length && !canReadLatex()) toast('Exportado sin tu letra a mano: para convertirla conecta tu IA o inicia sesión', { label: 'Mi IA', run: () => setDialog('ai') });
        else if (hand?.error) toast(`Exportado sin parte de tu letra. ${hand.error.message}`, undefined, true);
        else if (hand) {
          const ok = hand.read.length;
          const left = pagesLeftText(hand.pages);
          toast(`LaTeX exportado con tu letra: ${ok === 1 ? '1 bloque leído' : `${ok} bloques leídos`}${hand.failed ? `, ${hand.failed} sin reconocer` : ''}. Revisa los símbolos dudosos.${left ? ' ' + left : ''}`,
            hand.pages?.left === 0 && !myAI ? { label: 'Ver planes', run: () => setDialog('plans') } : undefined);
        }
      }
    } catch (e) { toastError(e); }
    finally { setBusy(''); }
  };
  const share = async () => {
    if (!user) { setDialog('auth'); return; }
    if (where === 'local') {
      setBusy('Subiendo la pizarra a tu cuenta…');
      try { await flush(true); await uploadToCloud(doc.id); setWhere('cloud'); void boardFolder(doc.id).then(setFolder).catch(() => {}); }
      catch (e) { toastError(e); setBusy(''); return; }
      setBusy('');
    }
    setDialog('share');
  };
  const copyBoard = async () => {
    try { const r = await duplicateBoard(doc, `${doc.title} (mi copia)`); toast('Copia creada en tus pizarras'); go('/b/' + r.id); }
    catch (e) { toastError(e); }
  };

  // ---- derivados ----------------------------------------------------------
  const sel = board.selected();
  const single = sel.length === 1 ? sel[0] : null;
  const shown = board.visible();
  const fills = useMemo(() => pageFill(shown, doc.page.h), [shown, doc.page.h]);
  const layers = board.layers();
  const groups = new Set(sel.map((e) => e.group).filter(Boolean));
  const oneGroup = sel.length > 1 && groups.size === 1 && sel.every((e) => e.group);
  const page = stage?.currentPage() ?? 0;
  const pageCount = Math.max(fills.length, page + 1, 1);
  const zoom = stage?.cam.z ?? 1;
  const scaleBar = useMemo(() => { for (const mm of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]) if (mm * 4 * zoom >= 36) return { mm, px: mm * 4 * zoom }; return { mm: 1000, px: 4000 * zoom }; }, [zoom]);
  const inks = doc.mode === 'arte' || doc.mode === 'diseno' || doc.mode === 'notas' ? [...BASE_INKS, ...MORE_INKS] : [...BASE_INKS, INK.naranja, INK.violeta];
  const canShare = loaded.role === 'owner';
  const paper = PAPER[doc.paper];

  /** Manda un texto por la app que la persona elija (WhatsApp, correo…); sin esa opción, lo copia. */
  const sendText = async (text: string) => {
    if (!text.trim()) { toast('No hay nada escrito para enviar'); return; }
    if (navigator.share) {
      try { await navigator.share({ text }); } catch (e) { if ((e as Error).name !== 'AbortError') toastError(e); }
      return;
    }
    const wa = () => window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
    try { await navigator.clipboard.writeText(text); toast('Texto copiado: pégalo donde quieras', { label: 'Abrir WhatsApp', run: wa }); } catch { wa(); }
  };
  const movable = alignable(sel);
  // en un tablero con varias listas, un botón por lista para ir directo a ella
  const sections = doc.mode === 'notas' && (sel.length === 0 || (sel.length === 1 && sel[0].type === 'note')) ? noteSections(board.visible()) : [];
  const allNotes = doc.mode === 'notas' ? board.editable().filter((e): e is NoteEl => e.type === 'note') : [];
  // Con solo notas seleccionadas, la paleta habla del papel de la nota y no de la tinta del lápiz.
  const onlyNotes = ui.tool === 'select' && sel.length > 0 && sel.every((e) => e.type === 'note');
  const activeColor = onlyNotes ? (sel[0] as NoteEl).color : ui.color;
  const setColor = (c: string) => {
    board.setUi(onlyNotes ? { noteColor: c } : { color: c });
    const targets = sel.filter((e) => 'color' in e);
    if (ui.tool === 'select' && targets.length) board.replace(targets.map((e) => ({ ...e, color: c, ...(e.type === 'shape' && e.fill ? { fill: c } : {}) }) as El));
  };

  const swatches = (
    <div className="swatches" role="radiogroup" aria-label={onlyNotes ? 'Papel de la nota' : 'Tinta'}>
      {inks.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={activeColor === c} aria-label={INK_NAMES[c] ?? c} title={INK_NAMES[c] ?? c}
          className={'swatch' + (activeColor === c ? ' is-on' : '')} style={{ ['--c' as string]: inkFor(c, paper.dark) }} onClick={() => setColor(c)} />
      ))}
      <label className="swatch is-custom" title="Otro color">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(activeColor) ? activeColor : '#000000'} onChange={(e) => setColor(e.target.value.toUpperCase())} aria-label="Elegir otro color" />
      </label>
    </div>
  );
  const sizes = (
    <div className="sizes" role="radiogroup" aria-label="Grosor">
      {SIZES.map((s) => (
        <button key={s} type="button" role="radio" aria-checked={ui.size === s} aria-label={`Grosor ${s}`} title={`Grosor ${s}`} className={ui.size === s ? 'is-on' : ''} onClick={() => board.setUi({ size: s })}>
          <i style={{ width: Math.min(16, s * 1.4 + 2), height: Math.min(16, s * 1.4 + 2) }} />
        </button>
      ))}
      {doc.mode === 'arte' && <input type="range" min={1} max={48} step={0.5} value={ui.size} onChange={(e) => board.setUi({ size: Number(e.target.value) })} aria-label="Grosor del pincel" />}
    </div>
  );

  return (
    <div className={'editor' + (readOnly ? ' is-readonly' : '')}>
      <nav className="rail" aria-label="Herramientas">
        <button type="button" className="rail-logo" onClick={back} aria-label="Volver a mis pizarras" title="Mis pizarras"><img src="/favicon.svg" alt="" width="30" height="30" /></button>
        {!readOnly && TOOLS.map((t) => (
          <button key={t.tool} type="button" className={'rail-btn' + (ui.tool === t.tool ? ' is-on' : '')} aria-pressed={ui.tool === t.tool} aria-label={t.label} title={`${t.label} (${t.key})`} onClick={() => board.setUi({ tool: t.tool })}>{t.icon}</button>
        ))}
        {/* con las herramientas de siempre: en el móvil se ve sin deslizar la barra */}
        <button type="button" className={'rail-btn' + (ui.tool === 'laser' ? ' is-on' : '')} aria-pressed={ui.tool === 'laser'} aria-label="Puntero láser" title="Puntero láser (L)" onClick={() => board.setUi({ tool: 'laser' })}><Laser /></button>
        {!readOnly && <hr />}
        {!readOnly && <button type="button" className={'rail-btn' + (panel?.k === 'equation' ? ' is-open' : '')} aria-label="Ecuación" title="Ecuación en LaTeX" onClick={() => setPanel(panel?.k === 'equation' ? null : { k: 'equation', tex: '' })}><Sigma /></button>}
        {!readOnly && <button type="button" className={'rail-btn' + (panel?.k === 'model3d' ? ' is-open' : '')} aria-label="Objeto 3D" title="Objeto 3D" onClick={() => setPanel(panel?.k === 'model3d' ? null : { k: 'model3d' })}><Box /></button>}
        {!readOnly && <label className="rail-btn" title="Imagen" aria-label="Imagen"><ImagePlus /><input type="file" hidden accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void insertFile(f); e.target.value = ''; }} /></label>}
        {!readOnly && <button type="button" className="rail-btn" aria-label="Nota adhesiva" title="Nota adhesiva (N)" onClick={insertNote}><StickyNote /></button>}
        {!readOnly && <hr />}
        <button type="button" className={'rail-btn' + (ui.tool === 'pan' ? ' is-on' : '')} aria-pressed={ui.tool === 'pan'} aria-label="Mover la hoja" title="Mover la hoja (M o barra espaciadora)" onClick={() => board.setUi({ tool: 'pan' })}><Hand /></button>
      </nav>

      <header className="topbar">
        <button type="button" className="crumb" onClick={back}><ChevronLeft size={16} />Mis pizarras</button>
        <div className="title-block">
          {/* dónde está guardada: su carpeta, o «Compartida contigo» si es una pizarra suelta de otra persona */}
          <button type="button" className="crumb is-folder" onClick={toFolder} title={folder ? `Está en la carpeta «${folder.name}». Ver la carpeta` : 'No está en ninguna de tus carpetas: te la compartieron'}>
            {folder ? <FolderClosed size={14} aria-hidden="true" /> : <Users size={14} aria-hidden="true" />}
            <span className="clip">{folder ? folder.name : 'Compartida contigo'}</span>
          </button>
          <span className="crumb-sep" aria-hidden="true">/</span>
          <input className="title-input" value={doc.title} readOnly={readOnly} aria-label="Título de la pizarra" maxLength={120}
            onChange={(e) => board.setDoc({ title: e.target.value })} onBlur={(e) => { if (!e.target.value.trim()) board.setDoc({ title: 'Pizarra sin título' }); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </div>
        {!readOnly && <div className="modes"><Segmented label="Modo" value={doc.mode} options={MODES} onChange={(m) => board.setMode(m)} /></div>}
        {!readOnly && <select className="modes-select" aria-label="Modo" value={doc.mode} onChange={(e) => board.setMode(e.target.value as Mode)}>{MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>}
        <div className="top-right">
          {readOnly ? <span className="save-state"><Eye aria-hidden="true" /><span>Solo lectura{loaded.ownerName ? ` · de ${loaded.ownerName}` : ''}</span></span>
            : <span className={'save-state is-' + save} aria-live="polite">{save === 'offline' ? <CloudOff aria-hidden="true" /> : save !== 'saved' ? <LoaderCircle aria-hidden="true" /> : where === 'cloud' ? <Cloud aria-hidden="true" /> : <HardDrive aria-hidden="true" />}<span>{save === 'saved' ? (where === 'cloud' ? (loaded.role === 'owner' ? 'Guardado en tu cuenta' : `Guardado${loaded.ownerName ? ` · pizarra de ${loaded.ownerName}` : ''}`) : 'Guardado en este dispositivo') : save === 'offline' ? 'Sin conexión: se guardará al volver' : 'Guardando…'}</span></span>}
          {user && <span className="avatar" title={`${user.name} · ${user.email}`}>{initials(user.name)}</span>}
          {readOnly && <button type="button" className="btn" onClick={copyBoard}><Copy size={16} /><span>Hacer una copia</span></button>}
          <Menu align="right" button={({ toggle, open }) => <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><Download size={16} /><span>Exportar</span></button>}>
            {(close) => (<>
              <button role="menuitem" onClick={() => { close(); void exportAs('pdf'); }}><FileText size={16} /><span><b>PDF</b><small>El apunte tal como lo escribiste, por páginas</small></span></button>
              <button role="menuitem" onClick={() => { close(); void exportAs('tex'); }}><FileCode2 size={16} /><span><b>LaTeX (.tex)</b><small>Tu letra a mano, las ecuaciones y el texto en un documento editable</small></span></button>
              <button role="menuitem" onClick={() => { close(); void exportAs('png'); }}><FileImage size={16} /><span><b>Imagen PNG</b><small>Todo el contenido en una sola imagen</small></span></button>
              <button role="menuitem" onClick={() => { close(); void exportAs('pizarra'); }}><Save size={16} /><span><b>Archivo .pizarra</b><small>Copia completa para abrir en otro dispositivo</small></span></button>
            </>)}
          </Menu>
          {!readOnly && <button type="button" className="btn is-primary" onClick={share} disabled={!canShare} title={canShare ? undefined : 'Solo quien creó la pizarra puede compartirla'}><Share2 size={16} /><span>Compartir</span></button>}
        </div>
      </header>

      {!readOnly && (
        <div className="opts" role="toolbar" aria-label="Opciones de la herramienta">
          {(ui.tool === 'pen' || ui.tool === 'highlighter') && (<>
            {ui.tool === 'pen' && (
              <select className="opt-select" aria-label="Tipo de trazo" value={ui.brush} onChange={(e) => board.setUi({ brush: e.target.value as Brush })}>
                {(['lapiz', 'tinta', 'marcador', 'pincel'] as Brush[]).map((b) => <option key={b} value={b}>{BRUSHES[b].label}</option>)}
              </select>
            )}
            {swatches}<span className="vr" />{sizes}
            {ui.tool === 'pen' && (<>
              <span className="vr" />
              <Switch className="is-key" on={ui.magnet} label="Renglón magnético" onChange={(v) => board.setUi({ magnet: v })} />
              <Switch on={ui.snapShapes} label="Figuras al sostener" onChange={(v) => board.setUi({ snapShapes: v })} />
            </>)}
          </>)}
          {ui.tool === 'shape' && (<>
            <Segmented label="Figura" value={ui.shape} options={doc.mode === 'diseno' ? DESIGN_SHAPES : SHAPES} onChange={(s) => board.setUi({ shape: s })} />
            <span className="vr" />{swatches}<span className="vr" />{sizes}<span className="vr" />
            {!isLineShape(ui.shape) && <Switch on={ui.fill} label="Relleno" onChange={(v) => board.setUi({ fill: v })} />}
            {ui.shape === 'connector' && <Switch on={ui.elbow} label="En codo" onChange={(v) => board.setUi({ elbow: v })} />}
            {doc.mode === 'diseno' && (<>
              <Switch on={ui.dash} label="Discontinuo" onChange={(v) => board.setUi({ dash: v })} />
              <Switch className="is-key" on={ui.grid} label="Ajustar a la guía" onChange={(v) => board.setUi({ grid: v })} />
            </>)}
            {ui.shape === 'connector' && <span className="hint">Arrastra de un elemento a otro para unirlos</span>}
          </>)}
          {ui.tool === 'text' && (<>
            {swatches}<span className="vr" />
            <label className="opt-field">Tamaño
              <select value={ui.fontSize} onChange={(e) => board.setUi({ fontSize: Number(e.target.value) })}>{[18, 22, 28, 36, 48, 64, 96].map((s) => <option key={s} value={s}>{s}</option>)}</select>
            </label>
            <span className="hint">Toca la hoja donde quieras escribir</span>
          </>)}
          {ui.tool === 'eraser' && <span className="hint">Pasa sobre un trazo para borrarlo entero</span>}
          {ui.tool === 'laser' && <span className="hint">El láser no deja marca: la estela se apaga sola</span>}
          {ui.tool === 'pan' && <span className="hint">Arrastra para mover la hoja · Ctrl + rueda para acercar</span>}
          {ui.tool === 'select' && sections.length > 1 && sections.map((s) => (
            <button key={s.id} type="button" className="btn is-key chip-go" title={`Ir a «${s.name}»`} onClick={() => {
              const n = board.get(s.id); if (!n) return;
              if (!readOnly) board.select([s.id]);
              stageRef.current!.focusBox(bbox(n));
            }}>{s.name}{s.total > 0 && <span className="chip-n">{s.left}</span>}</button>
          ))}
          {ui.tool === 'select' && sel.length === 0 && doc.mode === 'notas' && !readOnly && allNotes.length > 1 && (
            <button type="button" className="btn" title="Pone todas las notas en columnas, una por color, con las más votadas arriba" onClick={() => {
              const moved = tidyNotes(allNotes, board.editable().filter((e) => e.type !== 'note' && e.type !== 'connector').map(bbox));
              board.replace(moved); const b = boxOf(moved); if (b) stageRef.current!.focusBox(b);
            }}><LayoutGrid size={16} />Ordenar notas</button>
          )}
          {ui.tool === 'select' && sel.length === 0 && doc.mode === 'notas' && allNotes.length > 0 && (
            <button type="button" className="btn" title="Enviar todas las notas como texto por WhatsApp u otra app" onClick={() => void sendText(boardToText(doc.title, board.visible()))}><Send size={16} />Enviar</button>
          )}
          {ui.tool === 'select' && sel.length === 0 && <span className="hint">{doc.mode === 'notas' ? 'Toca una nota para acercarla; tócala otra vez para escribir' : ui.pickLine ? 'Toca una ecuación para tomarla entera y arrástrala · Doble toque: un solo trazo' : 'Toca un elemento o arrastra un recuadro para seleccionar'}</span>}
          {ui.tool === 'select' && sel.length === 0 && doc.mode !== 'notas' && <Switch on={ui.pickLine} label="Tomar el renglón entero" onChange={(v) => board.setUi({ pickLine: v })} />}
          {ui.tool === 'select' && sel.length > 0 && (<>
            <span className="count">{single?.type === 'shape' ? shapeMeasure(single) : single?.type === 'connector' ? 'Conector' : single?.type === 'note' ? noteCountText(single.text) : onlyNotes ? `${sel.length} notas` : oneGroup ? `Grupo de ${sel.length}` : sel.length === 1 ? '1 elemento' : `${sel.length} elementos`}</span>
            {single?.type === 'connector' && (<>
              <Segmented label="Puntas" value={single.heads} options={HEADS} onChange={(h) => board.replace([{ ...single, heads: h }])} />
              <Switch on={!!single.elbow} label="En codo" onChange={(v) => board.replace([{ ...single, elbow: v || undefined }])} />
              <Switch on={!!single.dash} label="Discontinuo" onChange={(v) => board.replace([{ ...single, dash: v || undefined }])} />
            </>)}
            {single?.type === 'note' && (<>
              <button type="button" className="btn" onClick={() => setTextEdit({ id: single.id, x: single.x, y: single.y, value: single.text, from: single.type === 'note' ? single : undefined })}><Type size={16} />Editar texto</button>
              <button type="button" className={'btn' + (isChecklist(single.text) ? ' is-accent' : '')} aria-pressed={isChecklist(single.text)} title="Lista: cada renglón con su casilla, que se marca con un toque" onClick={() => board.replace([{ ...single, text: toggleList(single.text) }])}><ListChecks size={16} />Lista</button>
              <button type="button" className="btn" title="Enviar esta nota como texto por WhatsApp u otra app" onClick={() => void sendText(noteToText(single.text))}><Send size={16} />Enviar</button>
              {isChecklist(single.text) && <button type="button" className="btn" title="Ordena la lista como se recorre el mercado: frutas, carnes, abarrotes, limpieza…" onClick={() => { const t = sortByAisle(single.text); if (t !== single.text) board.replace([{ ...single, text: t }]); else toast('La lista ya está por pasillos'); }}><ShoppingBasket size={16} />Por pasillo</button>}
            </>)}
            {onlyNotes && (<>
              <button type="button" className="btn" title="Sumar un voto a cada nota seleccionada" onClick={() => board.replace((sel as NoteEl[]).map((n) => ({ ...n, votes: (n.votes ?? 0) + 1 })))}><ThumbsUp size={16} />+1</button>
              {(sel as NoteEl[]).some((n) => n.votes) && <button type="button" className="icon-btn" aria-label="Quitar un voto" title="Quitar un voto" onClick={() => board.replace((sel as NoteEl[]).filter((n) => n.votes).map((n) => ({ ...n, votes: n.votes! > 1 ? n.votes! - 1 : undefined })))}><Minus size={18} /></button>}
              {sel.length > 1 && <button type="button" className="btn" title="Pone las notas en columnas, una por color, con las más votadas arriba" onClick={() => board.replace(tidyNotes(sel as NoteEl[], board.visible().filter((e) => !board.selection.has(e.id) && e.type !== 'connector').map(bbox)))}><LayoutGrid size={16} />Ordenar</button>}
            </>)}
            {single?.type === 'shape' && (<>
              {!isLineShape(single.shape) && <Switch on={!!single.fill} label="Relleno" onChange={(v) => board.replace([{ ...single, fill: v ? single.color : undefined }])} />}
              <Switch on={!!single.dash} label="Discontinuo" onChange={(v) => board.replace([{ ...single, dash: v || undefined }])} />
            </>)}
            {sel.some((e) => e.type === 'stroke') && (<>
              <button type="button" className="btn is-accent" onClick={convertSelection}><WandSparkles size={16} />Pasar a LaTeX</button>
              <button type="button" className="btn" onClick={() => stageRef.current!.straightenEls(sel.filter((e): e is StrokeEl => e.type === 'stroke'), true)}><Magnet size={16} />Enderezar</button>
            </>)}
            {single?.type === 'latex' && <button type="button" className="btn" onClick={() => setPanel({ k: 'equation', tex: single.tex, editId: single.id })}><Sigma size={16} />Editar ecuación</button>}
            {single?.type === 'model3d' && (<>
              <button type="button" className={'btn' + (stage?.orbitId === single.id ? ' is-accent' : '')} aria-pressed={stage?.orbitId === single.id} onClick={() => stageRef.current!.setOrbit(stage?.orbitId === single.id ? null : single.id)}><Rotate3d size={16} />{stage?.orbitId === single.id ? 'Girando: arrastra' : 'Girar'}</button>
              <Switch on={single.axes} label="Ejes" onChange={(v) => board.replace([{ ...single, axes: v }])} />
              <Switch on={single.wire} label="Alambre" onChange={(v) => board.replace([{ ...single, wire: v }])} />
            </>)}
            {sel.some((e) => 'color' in e) && (<><span className="vr" />{swatches}</>)}
            <span className="vr" />
            <button type="button" className="icon-btn" aria-label="Duplicar" title="Duplicar (Ctrl+D)" onClick={duplicate}><Copy size={18} /></button>
            <button type="button" className="icon-btn" aria-label="Traer al frente" title="Traer al frente" onClick={() => board.reorder(board.selection, 'front')}><BringToFront size={18} /></button>
            <button type="button" className="icon-btn" aria-label="Enviar al fondo" title="Enviar al fondo" onClick={() => board.reorder(board.selection, 'back')}><SendToBack size={18} /></button>
            {sel.length > 1 && !oneGroup && <button type="button" className="icon-btn" aria-label="Agrupar" title="Agrupar (Ctrl+G)" onClick={() => board.group(board.selection)}><Group size={18} /></button>}
            {groups.size > 0 && <button type="button" className="icon-btn" aria-label="Desagrupar" title="Desagrupar (Ctrl+Mayús+G)" onClick={() => board.ungroup(board.selection)}><Ungroup size={18} /></button>}
            {movable.length > 0 && (
              <Menu button={({ toggle, open }) => <button type="button" className="btn" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><AlignStartVertical size={16} />Alinear</button>}>
                {() => (
                  <div className="sheet-menu">
                    <fieldset><legend>{movable.length > 1 ? 'Alinear entre sí' : 'Alinear con la hoja'}</legend>
                      <div className="icon-row">{ALIGN.map((a) => <button key={a.op} type="button" className="icon-btn" aria-label={a.label} title={a.label} onClick={() => align(a.op)}>{a.icon}</button>)}</div>
                    </fieldset>
                    <fieldset disabled={movable.length < 3}><legend>Repartir el espacio</legend>
                      <div className="icon-row">{SPREAD.map((a) => <button key={a.op} type="button" className="icon-btn" aria-label={a.label} title={a.label} onClick={() => align(a.op)}>{a.icon}</button>)}</div>
                      {movable.length < 3 && <small>Selecciona tres elementos o más</small>}
                    </fieldset>
                  </div>
                )}
              </Menu>
            )}
          </>)}
          {ui.tool === 'select' && doc.mode === 'diseno' && <Switch on={ui.grid} label="Ajustar a la guía" onChange={(v) => board.setUi({ grid: v })} />}
          <div className="opts-end">
            {ui.tool === 'select' && sel.length > 0 && <button type="button" className="btn is-danger" onClick={() => stageRef.current!.deleteSelection()}><Trash2 size={16} />Eliminar</button>}
            {ui.tool === 'eraser' && <button type="button" className="btn is-danger" onClick={clearPage}><Trash2 size={16} />Vaciar página</button>}
            <button type="button" className="btn is-quiet" aria-pressed={panel?.k === 'pages'} title="Páginas: ver todas e ir directo a una" onClick={() => setPanel(panel?.k === 'pages' ? null : { k: 'pages' })}><Files size={16} />Página {page + 1}</button>
            <button type="button" className="btn is-quiet" aria-pressed={panel?.k === 'layers'} title="Capas: la activa es donde cae lo que dibujas" onClick={() => setPanel(panel?.k === 'layers' ? null : { k: 'layers' })}><Layers size={16} />{layers.length > 1 ? board.layer.name : 'Capas'}</button>
            <Menu align="right" button={({ toggle, open }) => <button type="button" className="btn is-quiet" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><Grid3x3 size={16} />Hoja</button>}>
              {() => (
                <div className="sheet-menu">
                  <fieldset><legend>Fondo</legend>
                    <Segmented label="Fondo" value={doc.paper} onChange={(p: Paper) => board.setDoc({ paper: p })} options={(Object.keys(PAPER) as Paper[]).map((p) => ({ value: p, label: PAPER[p].label }))} />
                  </fieldset>
                  <fieldset><legend>Rayado</legend>
                    <Segmented label="Rayado" value={doc.ruling} onChange={(r: Ruling) => board.setDoc({ ruling: r })} options={[{ value: 'milimetrado', label: 'Milimetrado' }, { value: 'cuadricula', label: 'Cuadros' }, { value: 'renglones', label: 'Renglones' }, { value: 'puntos', label: 'Puntos' }, { value: 'liso', label: 'Liso' }]} />
                  </fieldset>
                  <fieldset disabled={doc.ruling === 'liso'}><legend>Tinta del rayado</legend>
                    <Segmented label="Tinta del rayado" value={doc.rulingInk} onChange={(r: RulingInk) => board.setDoc({ rulingInk: r })} options={(Object.keys(RULING_INK) as RulingInk[]).map((r) => ({ value: r, label: RULING_INK[r].label }))} />
                  </fieldset>
                </div>
              )}
            </Menu>
          </div>
        </div>
      )}

      <main className="stage" ref={host}
        onDragOver={(e) => { if (!readOnly) e.preventDefault(); }}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void insertFile(f); }}>
        {textEdit && stage && (() => {
          const note = textEdit.id ? board.get(textEdit.id) : undefined;
          if (note?.type === 'note') {
            const [nx, ny] = stage.toScreen(note.x, note.y); const z = stage.cam.z; const c = noteColors(note.color, paper.dark);
            // en el celular, o con la hoja tan alejada que la letra no se leería, se escribe en el editor grande
            if (bigNoteEditor(z)) return <NoteSheet value={textEdit.value} fill={c.fill} ink={c.ink} onChange={(v) => setTextEdit({ ...textEdit, value: v })} onDone={() => {
                // una nota nueva que se deja en blanco no se queda en la hoja
                if (!textEdit.value.trim() && !textEdit.from?.text) { setTextEdit(null); cancelNote(note, textEdit.from); return; }
                commitText(); const n = board.get(note.id); if (n) stage.focusBox(bbox(n));
              }} onCancel={() => { setTextEdit(null); cancelNote(note, textEdit.from); }}
              papers={NOTE_PAPERS.map((color) => ({ color, fill: noteColors(color, paper.dark).fill, name: INK_NAMES[color] ?? color }))} paper={note.color}
              onPaper={(color) => { board.replace([{ ...note, color }], false); board.setUi({ noteColor: color }); }}
              onAnother={() => { commitText(); insertNote(); }}
              onSend={(text) => void sendText(noteToText(text))}
              onTop={(top) => stage.focusBox(bbox(note), Math.max(0, host.current!.getBoundingClientRect().bottom - top))} />;
            return (
              <textarea className="text-edit is-note" autoFocus value={textEdit.value} placeholder="Escribe la nota… «[ ] » hace una casilla y «# » un título" aria-label="Texto de la nota"
                style={{ left: nx, top: ny, width: note.w * z, height: note.h * z, fontSize: NOTE_FONT * z, fontFamily: TEXT_FONT, color: c.ink, background: c.fill, ['--pad' as string]: `${NOTE_PAD * z}px` }}
                onChange={(e) => setTextEdit({ ...textEdit, value: e.target.value })} onBlur={commitText}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { setTextEdit(null); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitText(); }} />
            );
          }
          const fs = (textEdit.id ? (board.get(textEdit.id) as TextEl | undefined)?.fontSize ?? ui.fontSize : ui.fontSize);
          const [sx, sy] = stage.toScreen(textEdit.x, textEdit.id ? textEdit.y : textEdit.y - fs * 0.6);
          return (
            <textarea className="text-edit" autoFocus value={textEdit.value} placeholder="Escribe…" spellCheck={false}
              style={{ left: sx - 4, top: sy - 2, fontSize: fs * stage.cam.z, fontFamily: TEXT_FONT, color: paper.ink, background: paper.bg, minWidth: 160 * stage.cam.z, width: `${Math.max(8, ...textEdit.value.split('\n').map((l) => l.length)) + 2}ch`, height: `${Math.max(1, textEdit.value.split('\n').length) * 1.3 + 0.3}em` }}
              onChange={(e) => setTextEdit({ ...textEdit, value: e.target.value })} onBlur={commitText}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { setTextEdit(null); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitText(); }} />
          );
        })()}

        <div className="hud hud-left">
          <div className="pill pages" aria-label="Páginas">
            <div className="page-strip">
              {Array.from({ length: Math.min(pageCount, 10) }, (_, i) => {
                const n = pageCount > 10 ? Math.max(0, Math.min(pageCount - 10, page - 4)) + i : i;
                return <button key={n} type="button" className={'page-chip' + (n === page ? ' is-on' : '')} aria-label={`Ir a la página ${n + 1}`} aria-current={n === page ? 'page' : undefined} title={`Página ${n + 1}`} onClick={() => stage?.goToPage(n)}><i style={{ height: `${Math.round((fills[n] ?? 0) * 100)}%` }} /></button>;
              })}
            </div>
            <span><b><span className="page-word">Página </span>{page + 1}</b> de {pageCount}</span>
            <span className="muted mono fill-note">{Math.round((fills[page] ?? 0) * 100)} % ocupada</span>
          </div>
          {!readOnly && (
            <div className="pill">
              <button type="button" className="icon-btn" aria-label="Deshacer" title="Deshacer (Ctrl+Z)" disabled={!board.canUndo} onClick={() => board.undo()}><Undo2 size={18} /></button>
              <button type="button" className="icon-btn" aria-label="Rehacer" title="Rehacer (Ctrl+Y)" disabled={!board.canRedo} onClick={() => board.redo()}><Redo2 size={18} /></button>
            </div>
          )}
        </div>
        <div className="hud hud-right">
          {doc.mode === 'notas' && !readOnly && !textEdit && <button type="button" className="fab" title="Nota nueva (N)" onClick={insertNote}><Plus size={22} />Nota</button>}
          <div className="pill">
            <div className="scale" title="Escala de la hoja">
              <span className="mono">{scaleBar.mm < 10 ? `${scaleBar.mm} mm` : `${scaleBar.mm / 10} cm`}</span>
              <i style={{ width: scaleBar.px }} />
            </div>
            <span className="vr" />
            <button type="button" className="icon-btn" aria-label="Alejar" title="Alejar (Ctrl −)" onClick={() => stage?.zoomBy(0.8)}><Minus size={18} /></button>
            <button type="button" className="zoom-num mono" title="Volver a 100 %" onClick={() => stage?.setZoom(1)}>{Math.round(zoom * 100)} %</button>
            <button type="button" className="icon-btn" aria-label="Acercar" title="Acercar (Ctrl +)" onClick={() => stage?.zoomBy(1.25)}><Plus size={18} /></button>
            <button type="button" className="icon-btn" aria-label="Ajustar al ancho de la hoja" title="Ajustar al ancho (Ctrl 0)" onClick={() => stage?.fitWidth()}><Maximize size={18} /></button>
          </div>
        </div>

        {busy && <div className="busy" role="status"><span className="spinner" aria-hidden="true" />{busy}</div>}

        {panel?.k === 'equation' && (
          <EquationPanel key={(panel.editId ?? '') + (panel.replaceIds?.join() ?? '') + 'eq'} initial={panel.tex} converted={!!panel.replaceIds}
            onClose={() => setPanel(null)}
            onInsert={(tex) => { void insertLatex(tex); }}
            onReplace={panel.replaceIds ? (tex) => { void insertLatex(tex, panel.replaceIds); }
              : panel.editId ? (tex) => { const el = board.get(panel.editId!); if (el?.type === 'latex') board.replace([{ ...el, tex }]); setPanel(null); } : undefined} />
        )}
        {panel?.k === 'pages' && <PagesPanel board={board} page={page} pageCount={pageCount} fills={fills} onGo={(n) => stage?.goToPage(n)} onClose={() => setPanel(null)} />}
        {panel?.k === 'layers' && <LayersPanel board={board} onClose={() => setPanel(null)} />}
        {panel?.k === 'model3d' && <Model3DPanel onClose={() => setPanel(null)} onInsert={insert3D} onFile={(f) => { void insertFile(f); }} />}
      </main>

      {dialog === 'auth' && <AuthDialog reason="Compartir y leer tu letra con la IA de Juntay usan tu cuenta. Lo demás funciona sin ella." onClose={() => setDialog(null)} />}
      {dialog === 'ai' && <MyAIDialog onClose={() => setDialog(null)} onLogin={user ? undefined : () => setDialog('auth')} />}
      {dialog === 'plans' && <PlansDialog onClose={() => setDialog(null)} onLogin={user ? undefined : () => setDialog('auth')} onMyAI={() => setDialog('ai')} />}
      {dialog === 'share' && <ShareDialog kind="board" id={doc.id} title={doc.title} onClose={() => setDialog(null)} onLink={async (on) => { linkOn.current = on; if (on) { await flush(true); await pushPreview(); } }} />}
    </div>
  );
}

export { RULER };
