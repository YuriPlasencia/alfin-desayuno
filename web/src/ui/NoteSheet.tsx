// Editor de nota para el celular: ocupa la pantalla visible (por encima del teclado), con letra grande.
// En una lista cada casilla es un renglón propio: Enter agrega otro y borrar al inicio lo une al de arriba.
// Abajo, una barra actúa sobre el renglón donde está el cursor: subir, bajar, título, borrar, agregar.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Check, Heading, ListX, Plus, Send, ShoppingBasket, Trash2, X } from 'lucide-react';
import { noteParagraph, type NoteLine } from '../engine/geom';
import { checkCount, isChecklist, isShopping, sortByAisle, suggestItems, toggleList } from '../engine/notes';
import { Segmented } from './kit';

type Kind = NoteLine['kind'];
const PREFIX: Record<Kind, string> = { todo: '[ ] ', done: '[x] ', head: '# ', text: '' };
interface Row { kind: Kind; t: string }
const rowsOf = (v: string): Row[] => v.split('\n').map((p) => noteParagraph(p));
const join = (rows: Row[]) => rows.map((r) => PREFIX[r.kind] + r.t).join('\n');

/** Parte de la ventana que se ve de verdad: con el teclado abierto es más baja y puede estar desplazada. */
function useVisibleViewport(): { top: number; height: number; width: number } {
  const read = () => { const vv = window.visualViewport; return vv ? { top: Math.round(vv.offsetTop), height: Math.round(vv.height), width: Math.round(vv.width) } : { top: 0, height: window.innerHeight, width: window.innerWidth }; };
  const [v, setV] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport; const f = () => setV(read());
    window.addEventListener('resize', f); vv?.addEventListener('resize', f); vv?.addEventListener('scroll', f);
    return () => { window.removeEventListener('resize', f); vv?.removeEventListener('resize', f); vv?.removeEventListener('scroll', f); };
  }, []);
  return v;
}

export function NoteSheet({ value, fill, ink, onChange, onDone, onCancel, onTop, papers, paper, onPaper, onAnother, onSend }: {
  /** manda lo escrito como texto por WhatsApp u otra app */
  onSend?: (text: string) => void;
  value: string; fill: string; ink: string;
  /** papeles para elegir: `color` es el de la nota y `fill` cómo se ve sobre esta hoja */
  papers?: { color: string; fill: string; name: string }[]; paper?: string; onPaper?: (color: string) => void;
  /** guarda esta nota y abre otra en blanco, para anotar ideas seguidas */
  onAnother?: () => void;
  /** cuando el editor no ocupa toda la pantalla, avisa dónde queda su borde de arriba (px de la ventana) */
  onTop?: (top: number) => void;
  onChange: (v: string) => void; onDone: () => void; onCancel: () => void;
}) {
  const list = isChecklist(value);
  const rows = rowsOf(value);
  const count = checkCount(value);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const area = useRef<HTMLTextAreaElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // a qué renglón (y en qué posición) llevar el cursor después de redibujar
  const [focus, setFocus] = useState<{ i: number; at: number | 'end' } | null>(() => (list ? { i: rows.length - 1, at: 'end' } : null));
  /** renglón donde está el cursor: sobre él actúa la barra de abajo */
  const [cur, setCur] = useState(-1);
  const vp = useVisibleViewport();
  // en un celular (o con el teclado abierto) el editor llena lo visible; en pantallas grandes es un panel abajo
  const full = vp.width < 700 || vp.height < 560;

  const lastTop = useRef(-1);
  useLayoutEffect(() => {
    if (full || !sheet.current) return;
    const top = Math.round(vp.top + vp.height - sheet.current.offsetHeight);
    if (top !== lastTop.current) { lastTop.current = top; onTop?.(top); }
  });

  useLayoutEffect(() => {
    if (!focus) return;
    const el = inputs.current[focus.i]; if (!el) return;
    el.focus({ preventScroll: true });
    setCur(focus.i);
    const at = focus.at === 'end' ? el.value.length : focus.at;
    el.setSelectionRange(at, at);
    el.scrollIntoView({ block: 'nearest' });
    setFocus(null);
  }, [focus]);
  useEffect(() => { if (!list) area.current?.focus(); }, [list]);
  // si algo se llevó el foco al abrir, se devuelve al último renglón (o al texto)
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      if (sheet.current?.contains(document.activeElement)) return;
      const last = inputs.current.filter(Boolean).pop();
      (area.current ?? last)?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  // al abrirse o cerrarse el teclado, el renglón donde se escribe sigue a la vista
  useEffect(() => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && body.current?.contains(el)) el.scrollIntoView({ block: 'nearest' });
  }, [vp.height]);

  const set = (next: Row[], f?: { i: number; at: number | 'end' }) => { onChange(join(next)); if (f) setFocus(f); };
  const edit = (i: number, t: string) => set(rows.map((r, k) => (k === i ? { ...r, t } : r)));
  const toggle = (i: number) => set(rows.map((r, k) => (k === i ? { ...r, kind: r.kind === 'done' ? 'todo' : 'done' } : r)));
  /** Renglón nuevo después de `i`: una casilla, salvo detrás de un texto suelto. */
  const insertAfter = (i: number) => {
    const kind: Kind = rows[i]?.kind === 'text' ? 'text' : 'todo';
    set([...rows.slice(0, i + 1), { kind, t: '' }, ...rows.slice(i + 1)], { i: i + 1, at: 0 });
  };
  /** Enter: parte el renglón en el cursor; en la última casilla vacía, termina. */
  const splitRow = (i: number, at: number) => {
    if (!rows[i].t && i === rows.length - 1 && rows.length > 1) { set(rows.slice(0, -1)); onDone(); return; }
    const kind: Kind = rows[i].kind === 'text' ? 'text' : 'todo';
    set([...rows.slice(0, i), { ...rows[i], t: rows[i].t.slice(0, at) }, { kind, t: rows[i].t.slice(at) }, ...rows.slice(i + 1)], { i: i + 1, at: 0 });
  };
  /** Retroceso al inicio: une el renglón con el de arriba. */
  const mergeUp = (i: number) => {
    const prev = rows[i - 1];
    set([...rows.slice(0, i - 1), { ...prev, t: prev.t + rows[i].t }, ...rows.slice(i + 1)], { i: i - 1, at: prev.t.length });
  };
  const removeRow = (i: number) => {
    if (rows.length === 1) { set([{ kind: 'todo', t: '' }], { i: 0, at: 0 }); return; }
    set(rows.filter((_, k) => k !== i), { i: Math.min(i, rows.length - 2), at: 'end' });
  };
  const moveRow = (i: number, d: -1 | 1) => {
    const j = i + d; if (j < 0 || j >= rows.length) return;
    const next = [...rows]; [next[i], next[j]] = [next[j], next[i]];
    set(next, { i: j, at: 'end' });
  };
  /** Pone un producto sugerido: completa el renglón donde se escribe (o agrega uno) y deja otro listo debajo. */
  const pick = (name: string) => {
    const c = cur >= 0 && cur < rows.length ? cur : -1;
    const fill = c >= 0 && rows[c].kind === 'todo' && (!rows[c].t.trim() || suggestItems(rows[c].t, []).includes(name));
    const i = fill ? c : rows.length;
    const next = fill ? rows.map((r, k) => (k === c ? { ...r, t: name } : r)) : [...rows, { kind: 'todo' as Kind, t: name }];
    const blank = next[i + 1] && next[i + 1].kind === 'todo' && !next[i + 1].t;
    set(blank ? next : [...next.slice(0, i + 1), { kind: 'todo', t: '' }, ...next.slice(i + 1)], { i: i + 1, at: 0 });
  };
  /** «Listo»: las casillas vacías que quedaron al final no se guardan. */
  const finish = () => {
    let n = rows.length;
    while (list && n > 1 && rows[n - 1].kind === 'todo' && !rows[n - 1].t.trim()) n--;
    if (n < rows.length) set(rows.slice(0, n));
    onDone();
  };
  const toggleHead = (i: number) => set(rows.map((r, k) => (k === i ? { ...r, kind: r.kind === 'head' ? 'todo' : 'head' } : r)), { i, at: 'end' });

  const keyDown = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const el = e.currentTarget;
    if (e.key === 'Escape') { onCancel(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) onDone(); else splitRow(i, el.selectionStart ?? el.value.length);
      return;
    }
    if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0 && i > 0) { e.preventDefault(); mergeUp(i); return; }
    // flechas arriba y abajo pasan de renglón, como en un texto corrido
    if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); setFocus({ i: i - 1, at: Math.min(el.selectionStart ?? 0, rows[i - 1].t.length) }); }
    if (e.key === 'ArrowDown' && i < rows.length - 1) { e.preventDefault(); setFocus({ i: i + 1, at: Math.min(el.selectionStart ?? 0, rows[i + 1].t.length) }); }
  };
  // Los teclados de Android no siempre mandan la tecla (llega «Unidentified»): Enter y retroceso
  // se atienden también por el evento de entrada, que sí dice qué se quiso hacer.
  const live = useRef({ splitRow, mergeUp }); live.current = { splitRow, mergeUp };
  useEffect(() => {
    const host = body.current; if (!host) return;
    const f = (e: InputEvent) => {
      const el = e.target as HTMLInputElement; const i = Number(el.dataset?.row ?? -1); if (i < 0) return;
      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); live.current.splitRow(i, el.selectionStart ?? el.value.length); }
      else if (e.inputType === 'deleteContentBackward' && el.selectionStart === 0 && el.selectionEnd === 0 && i > 0) { e.preventDefault(); live.current.mergeUp(i); }
    };
    host.addEventListener('beforeinput', f as EventListener);
    return () => host.removeEventListener('beforeinput', f as EventListener);
  }, [list]);
  // pegar varias líneas hace varias casillas
  const paste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const txt = e.clipboardData.getData('text'); if (!txt.includes('\n')) return;
    e.preventDefault();
    const parts = txt.split(/\r?\n/).map((s) => s.trim()).filter(Boolean); if (!parts.length) return;
    const add: Row[] = parts.slice(1).map((t) => { const p = noteParagraph(t); return { kind: p.kind === 'text' ? 'todo' : p.kind, t: p.t }; });
    set([...rows.slice(0, i), { ...rows[i], t: rows[i].t + parts[0] }, ...add, ...rows.slice(i + 1)], { i: i + add.length, at: 'end' });
  };

  // los botones no deben quitarle el cursor al renglón: así el teclado no se cierra al tocarlos
  const keep = { onPointerDown: (e: React.PointerEvent) => e.preventDefault(), onMouseDown: (e: React.MouseEvent) => e.preventDefault() };
  const at = cur >= 0 && cur < rows.length ? cur : -1;
  const shop = list && isShopping(value);
  // lo que coincide con lo que se escribe; si el renglón ya está completo, las sugerencias generales
  const have = rows.map((r) => r.t);
  const typed = at >= 0 && rows[at].kind === 'todo' ? suggestItems(rows[at].t, have) : [];
  const tips = !shop ? [] : typed.length ? typed : suggestItems('', have);
  const extras = (<>
    {papers && onPaper && (
      <div className="note-papers" role="radiogroup" aria-label="Color de la nota">
        {papers.map((p) => <button key={p.color} type="button" role="radio" aria-checked={p.color === paper} aria-label={p.name} title={p.name} className={'note-paper' + (p.color === paper ? ' is-on' : '')} style={{ ['--c' as string]: p.fill }} {...keep} onClick={() => onPaper(p.color)} />)}
      </div>
    )}
    {onSend && <button type="button" className="btn is-quiet" title="Enviar lo escrito por WhatsApp u otra app" disabled={!value.trim()} {...keep} onClick={() => onSend(value)}><Send size={18} />Enviar</button>}
    {onAnother && <button type="button" className="btn is-quiet" title="Guarda esta nota y abre otra en blanco" disabled={!value.trim()} {...keep} onClick={onAnother}><Plus size={18} />Otra nota</button>}
  </>);

  return createPortal(
    // la capa sigue a la parte visible de la ventana: su borde de abajo es el del teclado
    <div className={'note-sheet-layer' + (full ? ' is-full' : '')} style={{ height: vp.height, transform: `translateY(${vp.top}px)` }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) e.preventDefault(); }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onDone(); } }}>
      <section ref={sheet} className="note-sheet" role="dialog" aria-label="Editar nota" style={{ ['--fill' as string]: fill, ['--ink' as string]: ink }}
        // el editor aparece bajo el dedo: el clic simulado que sigue al toque no debe quitarle el foco al renglón
        onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('input, textarea')) e.preventDefault(); }}>
        <header className="note-sheet-head">
          <button type="button" className="icon-btn" aria-label="Cancelar sin guardar" title="Cancelar sin guardar" {...keep} onClick={onCancel}><X size={22} /></button>
          <Segmented label="Tipo de nota" value={list ? 'lista' : 'texto'} options={[{ value: 'texto', label: 'Texto' }, { value: 'lista', label: 'Lista' }]}
            onChange={(v) => { if ((v === 'lista') !== list) { const t = toggleList(value); onChange(t); if (v === 'lista') setFocus({ i: t.split('\n').length - 1, at: 'end' }); } }} />
          {list && <span className="note-sheet-count">{count.done} de {count.total}</span>}
          <button type="button" className="btn is-primary" {...keep} onClick={finish}><Check size={18} />Listo</button>
        </header>
        {list ? (<>
          <div className="note-sheet-rows" ref={body}>
            {rows.map((r, i) => (
              <div key={i} className={'note-row is-' + r.kind + (i === at ? ' is-cur' : '')}>
                {(r.kind === 'todo' || r.kind === 'done') ? (
                  <button type="button" className="note-check" role="checkbox" aria-checked={r.kind === 'done'} aria-label={r.kind === 'done' ? 'Desmarcar' : 'Marcar'} {...keep} onClick={() => toggle(i)}>{r.kind === 'done' && <Check size={20} strokeWidth={3} />}</button>
                ) : <span className="note-check is-none" aria-hidden="true" />}
                <input ref={(el) => { inputs.current[i] = el; }} data-row={i} value={r.t} enterKeyHint="next" autoCapitalize="sentences" autoComplete="off"
                  placeholder={r.kind === 'head' ? 'Título' : 'Escribe aquí'} aria-label={r.kind === 'head' ? 'Título' : `Renglón ${i + 1}`}
                  onFocus={() => setCur(i)} onChange={(e) => edit(i, e.target.value)} onKeyDown={(e) => keyDown(i, e)} onPaste={(e) => paste(i, e)} />
              </div>
            ))}
            <button type="button" className="note-add" {...keep} onClick={() => insertAfter(rows.length - 1)}><Plus size={20} />Agregar</button>
          </div>
          {shop && tips.length > 0 && (
            <div className="note-tips" aria-label="Productos para agregar con un toque">
              {tips.map((t) => <button key={t} type="button" className="note-tip" {...keep} onClick={() => pick(t)}><Plus size={14} />{t}</button>)}
            </div>
          )}
          <footer className="note-sheet-bar" aria-label="Acciones del renglón">
            <button type="button" className="icon-btn" aria-label="Subir renglón" title="Subir renglón" disabled={at <= 0} {...keep} onClick={() => moveRow(at, -1)}><ArrowUp size={22} /></button>
            <button type="button" className="icon-btn" aria-label="Bajar renglón" title="Bajar renglón" disabled={at < 0 || at >= rows.length - 1} {...keep} onClick={() => moveRow(at, 1)}><ArrowDown size={22} /></button>
            <button type="button" className={'icon-btn' + (rows[at]?.kind === 'head' ? ' is-on' : '')} aria-pressed={rows[at]?.kind === 'head'} aria-label="Título" title="Convertir en título o en casilla" disabled={at < 0} {...keep} onClick={() => toggleHead(at)}><Heading size={22} /></button>
            <button type="button" className="icon-btn" aria-label="Borrar renglón" title="Borrar renglón" disabled={at < 0} {...keep} onClick={() => removeRow(at)}><Trash2 size={22} /></button>
            <span className="vr" />
            <button type="button" className="btn is-quiet" title="Ordena la lista como se recorre el mercado" {...keep} onClick={() => { onChange(sortByAisle(value)); setCur(-1); body.current?.scrollTo({ top: 0 }); }}><ShoppingBasket size={18} />Por pasillo</button>
            {count.done > 0 && <button type="button" className="btn is-quiet" title="Quita de la lista lo ya marcado" {...keep} onClick={() => { const left = rows.filter((r) => r.kind !== 'done'); set(left.some((r) => r.kind === 'todo') ? left : [...left, { kind: 'todo', t: '' }]); setCur(-1); }}><ListX size={18} />Quitar marcados</button>}
            <span className="vr" />
            {extras}
          </footer>
        </>) : (<>
          <textarea ref={area} className="note-sheet-text" value={value} placeholder="Escribe la nota…" aria-label="Texto de la nota" autoCapitalize="sentences"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onCancel(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onDone(); }} />
          <footer className="note-sheet-bar" aria-label="Color y nota nueva">{extras}</footer>
        </>)}
      </section>
    </div>,
    document.body,
  );
}
