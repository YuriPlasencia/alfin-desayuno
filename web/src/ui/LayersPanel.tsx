// Panel de capas: elegir en cuál se dibuja, ocultarlas, bloquearlas, ordenarlas.
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Lock, LockOpen, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Board } from '../model/board';
import type { Layer } from '../model/types';
import { layerId } from '../model/layers';
import { Panel, toast } from './kit';

export function LayersPanel({ board, onClose }: { board: Board; onClose: () => void }) {
  const layers = board.layers(), active = board.layer, els = board.doc.els;
  const [renaming, setRenaming] = useState<string | null>(null);
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const e of els) m.set(layerId(e), (m.get(layerId(e)) ?? 0) + 1); return m; }, [els]);
  const at = layers.findIndex((l) => l.id === active.id);
  const sel = board.selected();
  const stray = sel.filter((e) => layerId(e) !== active.id).length;

  const patch = (id: string, p: Partial<Layer>) => board.setLayers(layers.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const shift = (d: 1 | -1) => {
    const to = at + d; if (to < 0 || to >= layers.length) return;
    const next = [...layers]; [next[at], next[to]] = [next[to], next[at]];
    board.setLayers(next);
  };
  const remove = () => {
    const n = board.removeLayer(active.id);
    board.setUi({ layer: board.layer.id });
    toast(`Capa «${active.name}» eliminada${n ? ` con ${n === 1 ? 'su elemento' : `sus ${n} elementos`}` : ''}`, { label: 'Deshacer', run: () => board.undo() });
  };

  return (
    <Panel title="Capas" onClose={onClose}>
      {/* se listan como se ven: la de arriba primero */}
      <ol className="layers" aria-label="Capas, de arriba abajo">
        {[...layers].reverse().map((l) => (
          <li key={l.id} className={'layer' + (l.id === active.id ? ' is-on' : '') + (l.hidden ? ' is-hidden' : '')}>
            {renaming === l.id ? (
              <input className="layer-input" autoFocus defaultValue={l.name} maxLength={40} aria-label="Nombre de la capa"
                onFocus={(e) => e.target.select()}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(null); }}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.name && renaming === l.id) patch(l.id, { name: v }); setRenaming(null); }} />
            ) : (
              <button type="button" className="layer-name" aria-pressed={l.id === active.id} title={l.id === active.id ? 'Capa activa. Doble clic para cambiarle el nombre' : 'Dibujar en esta capa'}
                onClick={() => board.setUi({ layer: l.id })} onDoubleClick={() => setRenaming(l.id)}>
                <span>{l.name}</span><span className="num">{counts.get(l.id) ?? 0}</span>
              </button>
            )}
            <button type="button" className="icon-btn" aria-pressed={!!l.hidden} aria-label={`${l.hidden ? 'Mostrar' : 'Ocultar'} ${l.name}`} title={l.hidden ? 'Mostrar' : 'Ocultar'}
              onClick={() => patch(l.id, { hidden: l.hidden ? undefined : true })}>{l.hidden ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            <button type="button" className="icon-btn" aria-pressed={!!l.locked} aria-label={`${l.locked ? 'Desbloquear' : 'Bloquear'} ${l.name}`} title={l.locked ? 'Desbloquear' : 'Bloquear: se ve, pero no se puede tocar'}
              onClick={() => patch(l.id, { locked: l.locked ? undefined : true })}>{l.locked ? <Lock size={18} /> : <LockOpen size={18} />}</button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn is-primary" onClick={() => board.addLayer()}><Plus size={16} />Nueva capa</button>

      <fieldset className="layer-tools">
        <legend>Capa activa: {active.name}</legend>
        <div className="panel-actions">
          <button type="button" className="icon-btn" aria-label="Subir la capa" title="Subir: queda por encima" disabled={at === layers.length - 1} onClick={() => shift(1)}><ArrowUp size={18} /></button>
          <button type="button" className="icon-btn" aria-label="Bajar la capa" title="Bajar: queda por debajo" disabled={at === 0} onClick={() => shift(-1)}><ArrowDown size={18} /></button>
          <button type="button" className="btn" onClick={() => setRenaming(active.id)}><Pencil size={16} />Renombrar</button>
          <button type="button" className="btn is-danger" disabled={layers.length < 2} title={layers.length < 2 ? 'La pizarra necesita al menos una capa' : undefined} onClick={remove}><Trash2 size={16} />Eliminar</button>
        </div>
        {stray > 0 && <button type="button" className="btn is-block" onClick={() => board.moveToLayer(sel.map((e) => e.id), active.id)}>Pasar la selección a esta capa</button>}
      </fieldset>

      <p className="panel-foot muted">Lo que dibujes va a la capa activa. Las de arriba tapan a las de abajo y las ocultas no salen al exportar.</p>
    </Panel>
  );
}
