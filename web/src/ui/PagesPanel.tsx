// Panel de páginas: dónde estás, las páginas en miniatura y un salto directo a la que quieras.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import type { Board } from '../model/board';
import { renderRegion } from '../engine/render';
import { Panel } from './kit';

const THUMB_W = 150;

/** Miniatura de una página. Se dibuja cuando asoma en la lista y se repinta, con calma, al cambiar la pizarra. */
function PageThumb({ board, n }: { board: Board; n: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(false);
  const [seen, setSeen] = useState(false);
  const { page } = board.doc, version = board.contentVersion;
  useEffect(() => {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setSeen(true); }, { rootMargin: '240px' });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    const t = setTimeout(() => {
      const c = ref.current; if (!c) return;
      // sin rayado: a este tamaño solo emborrona lo escrito
      const src = renderRegion({ ...board.doc, ruling: 'liso' }, { x: 0, y: n * page.h, w: page.w, h: page.h }, (THUMB_W * Math.min(2, window.devicePixelRatio || 1)) / page.w);
      c.width = src.width; c.height = src.height; c.getContext('2d')!.drawImage(src, 0, 0);
      drawn.current = true;
    }, drawn.current ? 350 : 0);
    return () => clearTimeout(t);
  }, [seen, version, n, board, page.w, page.h]);
  return <canvas ref={ref} width={THUMB_W} height={Math.round((THUMB_W * page.h) / page.w)} style={{ aspectRatio: `${page.w} / ${page.h}` }} aria-hidden="true" />;
}

export function PagesPanel({ board, page, pageCount, fills, onGo, onClose }: {
  board: Board; page: number; pageCount: number; fills: number[]; onGo: (n: number) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  // la página en la que estás siempre queda a la vista en la lista
  useEffect(() => { list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }); }, [page]);

  const wanted = draft === null ? null : Number.parseInt(draft, 10);
  const valid = wanted !== null && Number.isFinite(wanted) && wanted >= 1;
  const jump = () => {
    if (!valid) { setDraft(null); return; }
    // más allá de la última solo hay una página nueva, en blanco
    onGo(Math.min(wanted, pageCount + 1) - 1); setDraft(null);
  };

  return (
    <Panel title="Páginas" onClose={onClose}>
      <form className="page-jump" onSubmit={(e) => { e.preventDefault(); jump(); (document.activeElement as HTMLElement | null)?.blur(); }}>
        <label htmlFor="page-jump">Ir a la página</label>
        <input id="page-jump" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" className="mono" maxLength={4}
          value={draft ?? String(page + 1)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); } }} />
        <span className="muted">de {pageCount}</span>
        {/* el botón no le quita el foco al campo: así el número escrito sigue ahí al pulsarlo */}
        <button type="submit" className="btn is-primary" disabled={draft !== null && !valid} onMouseDown={(e) => e.preventDefault()}>Ir</button>
        <span className="page-steps">
          <button type="button" className="icon-btn" aria-label="Página anterior" title="Página anterior" disabled={page === 0} onClick={() => onGo(page - 1)}><ChevronUp size={18} /></button>
          <button type="button" className="icon-btn" aria-label="Página siguiente" title="Página siguiente" onClick={() => onGo(page + 1)}><ChevronDown size={18} /></button>
        </span>
      </form>

      <ol className="page-grid" ref={list} aria-label="Páginas de la pizarra">
        {Array.from({ length: pageCount }, (_, n) => {
          const fill = Math.round((fills[n] ?? 0) * 100);
          return (
            <li key={n}>
              <button type="button" className="page-tile" aria-current={n === page ? 'page' : undefined} aria-label={`Ir a la página ${n + 1}${n === page ? ' (estás aquí)' : ''}`} onClick={() => onGo(n)}>
                <PageThumb board={board} n={n} />
                <span className="page-cap"><b className="mono">{n + 1}</b><span>{n === page ? 'Estás aquí' : fill ? `${fill} % ocupada` : 'En blanco'}</span></span>
              </button>
            </li>
          );
        })}
        <li>
          <button type="button" className="page-tile is-new" aria-label={`Ir a una página nueva, la ${pageCount + 1}`} onClick={() => onGo(pageCount)}>
            <span className="page-blank" style={{ aspectRatio: `${board.doc.page.w} / ${board.doc.page.h}` }}><Plus size={18} /></span>
            <span className="page-cap"><b className="mono">{pageCount + 1}</b><span>Página nueva</span></span>
          </button>
        </li>
      </ol>
    </Panel>
  );
}
