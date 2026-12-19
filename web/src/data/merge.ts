// Unir dos versiones de una pizarra que cambiaron por separado (laptop y celular a la vez).
import type { BoardDoc, El } from '../model/types';

/**
 * `base` es la última versión que este dispositivo tenía en común con el servidor, `local` lo que hay
 * ahora aquí y `remote` lo que hay en el servidor. Se parte de lo remoto y se le aplica lo hecho aquí:
 * lo agregado se suma, lo borrado se quita y lo modificado aquí gana (elemento por elemento).
 * Los elementos son inmutables, así que «cambió aquí» es que ya no es el mismo objeto que en `base`.
 */
export function mergeDocs(base: BoardDoc, local: BoardDoc, remote: BoardDoc): BoardDoc {
  const baseEls = new Map(base.els.map((e) => [e.id, e]));
  const localEls = new Map(local.els.map((e) => [e.id, e]));
  const remoteIds = new Set(remote.els.map((e) => e.id));
  const els: El[] = [];
  for (const r of remote.els) {
    const b = baseEls.get(r.id), l = localEls.get(r.id);
    if (b && !l) continue; // borrado aquí
    els.push(l && l !== b ? l : r); // cambiado aquí, o lo que diga el servidor
  }
  // lo nuevo de aquí; y lo que aquí se modificó aunque en el otro lado se haya borrado
  for (const l of local.els) if (!remoteIds.has(l.id) && l !== baseEls.get(l.id)) els.push(l);

  const out: BoardDoc = { ...remote, els, assets: { ...remote.assets, ...local.assets } };
  for (const k of Object.keys(local) as (keyof BoardDoc)[]) {
    if (k === 'els' || k === 'assets' || k === 'id' || k === 'v') continue;
    if (local[k] !== base[k]) (out as unknown as Record<string, unknown>)[k] = local[k];
  }
  return out;
}
