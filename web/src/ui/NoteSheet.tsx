// Editor de nota para el celular: sube desde abajo con letra grande, por encima del teclado.
// En una lista cada casilla es un renglón propio: Enter agrega otro y borrar en uno vacío lo quita.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { noteParagraph, type NoteLine } from '../engine/geom';
import { isChecklist, toggleList } from '../engine/notes';
import { Segmented } from './kit';

type Kind = NoteLine['kind'];
const PREFIX: Record<Kind, string> = { todo: '[ ] ', done: '[x] ', head: '# ', text: '' };
interface Row { kind: Kind; t: string }
const rowsOf = (v: string): Row[] => v.split('\n').map((p) => noteParagraph(p));
const join = (rows: Row[]) => rows.map((r) => PREFIX[r.kind] + r.t).join('\n');

/** Teclado en pantalla: `inset` es lo que tapa por abajo y `height` el alto que queda a la vista. */
function useKeyboard(): { inset: number; height: number } {
  const [v, setV] = useState({ inset: 0, height: window.innerHeight });
  useEffect(() => {
    const vv = window.visualViewport; if (!vv) return;
    const f = () => setV({ inset: Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)), height: Math.round(vv.height) });
    f(); vv.addEventListener('resize', f); vv.addEventListener('scroll', f);
    return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); };
  }, []);
  return v;
}

export function NoteSheet({ value, fill, ink, onChange, onDone, onCancel, onTop }: {
  value: string; fill: string; ink: string;
  /** avisa dónde queda el borde de arriba del editor (px de la ventana), para acomodar la nota encima */
  onTop?: (top: number) => void;
  onChange: (v: string) => void; onDone: () => void; onCancel: () => void;
}) {
  const list = isChecklist(value);
  const rows = rowsOf(value);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const area = useRef<HTMLTextAreaElement>(null);
  const sheet = useRef<HTMLElement>(null);
  // a qué renglón (y en qué posición) llevar el cursor después de redibujar
  const [focus, setFocus] = useState<{ i: number; at: number | 'end' } | null>(() => (list ? { i: rows.length - 1, at: 'end' } : null));
  const { inset, height } = useKeyboard();
  // con el teclado abierto queda poca pantalla: el editor ocupa lo justo y deja ver la nota arriba
  const maxHeight = Math.max(180, Math.min(520, Math.round(height * 0.62)));
  const lastTop = useRef(-1);
  useLayoutEffect(() => {
    const top = sheet.current ? Math.round(sheet.current.offsetTop) : -1; // offsetTop no cuenta la animación de entrada
    if (top >= 0 && top !== lastTop.current) { lastTop.current = top; onTop?.(top); }
  });

  useLayoutEffect(() => {
    if (!focus) return;
    const el = inputs.current[focus.i]; if (!el) return;
    el.focus();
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

  const set = (next: Row[], f?: { i: number; at: number | 'end' }) => { onChange(join(next)); if (f) setFocus(f); };
  const edit = (i: number, t: string) => set(rows.map((r, k) => (k === i ? { ...r, t } : r)));
  const toggle = (i: number) => set(rows.map((r, k) => (k === i ? { ...r, kind: r.kind === 'done' ? 'todo' : 'done' } : r)));
  /** Renglón nuevo después de `i`: una casilla, salvo detrás de un texto suelto. */
  const insertAfter = (i: number, t = '') => {
    const kind: Kind = rows[i]?.kind === 'text' ? 'text' : 'todo';
    set([...rows.slice(0, i + 1), { kind, t }, ...rows.slice(i + 1)], { i: i + 1, at: 0 });
  };
  const keyDown = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const el = e.currentTarget;
    if (e.key === 'Escape') { onCancel(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) { onDone(); return; }
      // Enter en una casilla vacía al final termina la lista, como en las apps de notas
      if (!rows[i].t && i === rows.length - 1 && rows.length > 1) { set(rows.slice(0, -1)); onDone(); return; }
      // Enter parte el renglón: lo de después del cursor baja a una casilla nueva
      const at = el.selectionStart ?? el.value.length;
      const kind: Kind = rows[i].kind === 'text' ? 'text' : 'todo';
      set([...rows.slice(0, i), { ...rows[i], t: rows[i].t.slice(0, at) }, { kind, t: rows[i].t.slice(at) }, ...rows.slice(i + 1)], { i: i + 1, at: 0 });
      return;
    }
    if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0 && i > 0) {
      e.preventDefault();
      // pega lo que queda al renglón de arriba
      const prev = rows[i - 1];
      set([...rows.slice(0, i - 1), { ...prev, t: prev.t + rows[i].t }, ...rows.slice(i + 1)], { i: i - 1, at: prev.t.length });
    }
  };
  // pegar varias líneas hace varias casillas
  const paste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const txt = e.clipboardData.getData('text'); if (!txt.includes('\n')) return;
    e.preventDefault();
    const parts = txt.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const add: Row[] = parts.slice(1).map((t) => { const p = noteParagraph(t); return { kind: p.kind === 'text' ? 'todo' : p.kind, t: p.t }; });
    set([...rows.slice(0, i), { ...rows[i], t: rows[i].t + parts[0] }, ...add, ...rows.slice(i + 1)], { i: i + add.length, at: 'end' });
  };

  return (
    <>
      {/* tocar la hoja fuera del editor guarda, como al terminar */}
      {/* tras el toque que abre el editor, el celular manda un clic de ratón simulado que cae aquí:
          sin preventDefault se llevaría el foco del renglón y el teclado se cerraría */}
      <div className="note-sheet-scrim" onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => { e.preventDefault(); onDone(); }} />
      <section ref={sheet} className="note-sheet" role="dialog"
        // el editor aparece bajo el dedo: el clic simulado que sigue no debe quitarle el foco al renglón
        onMouseDown={(e) => { const t = e.target as HTMLElement; if (!t.closest('input, textarea')) e.preventDefault(); }} aria-label="Editar nota" style={{ ['--fill' as string]: fill, ['--ink' as string]: ink, bottom: inset, maxHeight }}>
        <header className="note-sheet-head">
          <Segmented label="Tipo de nota" value={list ? 'lista' : 'texto'} options={[{ value: 'texto', label: 'Texto' }, { value: 'lista', label: 'Lista' }]}
            onChange={(v) => { if ((v === 'lista') !== list) { const t = toggleList(value); onChange(t); if (v === 'lista') setFocus({ i: t.split('\n').length - 1, at: 'end' }); } }} />
          <button type="button" className="btn is-primary" onPointerDown={(e) => e.preventDefault()} onClick={onDone}><Check size={18} />Listo</button>
        </header>
        {list ? (
          <div className="note-sheet-rows">
            {rows.map((r, i) => (
              <div key={i} className={'note-row is-' + r.kind}>
                {(r.kind === 'todo' || r.kind === 'done') ? (
                  <button type="button" className="note-check" role="checkbox" aria-checked={r.kind === 'done'} aria-label={r.kind === 'done' ? 'Desmarcar' : 'Marcar'}
                    onPointerDown={(e) => e.preventDefault()} onClick={() => toggle(i)}>{r.kind === 'done' && <Check size={20} strokeWidth={3} />}</button>
                ) : <span className="note-check is-none" aria-hidden="true" />}
                <input ref={(el) => { inputs.current[i] = el; }} value={r.t} enterKeyHint="next" autoCapitalize="sentences"
                  placeholder={r.kind === 'head' ? 'Título' : 'Escribe aquí'} aria-label={r.kind === 'head' ? 'Título' : `Renglón ${i + 1}`}
                  onChange={(e) => edit(i, e.target.value)} onKeyDown={(e) => keyDown(i, e)} onPaste={(e) => paste(i, e)} />
              </div>
            ))}
            <button type="button" className="note-add" onPointerDown={(e) => e.preventDefault()} onClick={() => insertAfter(rows.length - 1)}><Plus size={20} />Agregar</button>
          </div>
        ) : (
          <textarea ref={area} className="note-sheet-text" value={value} placeholder="Escribe la nota…" aria-label="Texto de la nota" autoCapitalize="sentences"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onCancel(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onDone(); }} />
        )}
      </section>
    </>
  );
}
