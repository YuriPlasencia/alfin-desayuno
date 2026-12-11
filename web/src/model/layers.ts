// Capas: el documento se apila de abajo arriba. Una pizarra sin `layers` tiene una sola
// capa implícita; los elementos sin `layer` pertenecen a ella.
import type { BoardDoc, El, Layer } from './types';

export const BASE_LAYER = 'base';
const DEFAULT: Layer[] = [{ id: BASE_LAYER, name: 'Capa 1' }];

export const layersOf = (doc: BoardDoc): Layer[] => (doc.layers?.length ? doc.layers : DEFAULT);
export const layerId = (el: El): string => el.layer ?? BASE_LAYER;

interface View { layers: Layer[] | undefined; visible: El[]; editable: El[] }
const cache = new WeakMap<El[], View>();

/**
 * Elementos en orden de dibujo (capa de abajo primero): `visible` sin las capas ocultas,
 * `editable` sin las ocultas ni las bloqueadas.
 */
export function layerView(doc: BoardDoc): View {
  const hit = cache.get(doc.els);
  if (hit && hit.layers === doc.layers) return hit;
  const layers = layersOf(doc);
  let visible = doc.els, editable = doc.els;
  if (layers.length > 1 || layers[0].hidden || layers[0].locked) {
    const at = new Map(layers.map((l, i) => [l.id, i]));
    // un elemento de una capa que ya no existe cae en la de abajo
    const sorted = doc.els.map((el, i) => ({ el, l: at.get(layerId(el)) ?? 0, i })).sort((a, b) => a.l - b.l || a.i - b.i);
    visible = sorted.filter((s) => !layers[s.l].hidden).map((s) => s.el);
    editable = sorted.filter((s) => !layers[s.l].hidden && !layers[s.l].locked).map((s) => s.el);
  }
  const view = { layers: doc.layers, visible, editable };
  cache.set(doc.els, view);
  return view;
}
