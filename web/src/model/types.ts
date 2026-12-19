// Modelo del documento. Unidades de mundo: 1 mm = 4 unidades (1 cm = 40).
export const MM = 4;
export const CM = 40;

export type Vec = [number, number];
/** x, y, presión (0..1) */
export type Pt = [number, number, number];

export type Brush = 'lapiz' | 'tinta' | 'marcador' | 'pincel' | 'resaltador';

export interface Base {
  id: string;
  /** rotación reservada; hoy los elementos son ortogonales */
  locked?: boolean;
  /** capa a la que pertenece; sin valor, la capa base */
  layer?: string;
  /** los elementos con el mismo grupo se seleccionan y se mueven juntos */
  group?: string;
}

export interface Layer { id: string; name: string; hidden?: boolean; locked?: boolean }

export interface StrokeEl extends Base {
  type: 'stroke';
  brush: Brush;
  color: string;
  size: number;
  points: Pt[];
}

export type ShapeKind = 'line' | 'arrow' | 'arrow2' | 'dim' | 'rect' | 'round' | 'ellipse' | 'triangle' | 'diamond' | 'hexagon' | 'star';
/** Figuras disponibles en todos los modos; el resto son del modo Diseño. */
export const BASIC_SHAPES: ShapeKind[] = ['line', 'arrow', 'rect', 'ellipse', 'triangle'];
/** Lo que traza la herramienta Formas: una figura o un conector entre elementos. */
export type ShapeTool = ShapeKind | 'connector';

export interface ShapeEl extends Base {
  type: 'shape';
  shape: ShapeKind;
  x: number; y: number; w: number; h: number; // w/h pueden ser negativos en líneas
  color: string;
  size: number;
  fill?: string;
  /** trazo discontinuo */
  dash?: boolean;
}

export interface TextEl extends Base {
  type: 'text';
  x: number; y: number;
  text: string;
  color: string;
  fontSize: number;
}

export interface LatexEl extends Base {
  type: 'latex';
  x: number; y: number;
  tex: string;
  color: string;
  fontSize: number;
}

export interface ImageEl extends Base {
  type: 'image';
  x: number; y: number; w: number; h: number;
  asset: string;
}

export type Solid = 'cubo' | 'esfera' | 'cilindro' | 'cono' | 'toro' | 'tetraedro' | 'octaedro' | 'prisma';

export type Model3DSource =
  | { kind: 'solid'; solid: Solid }
  | { kind: 'surface'; expr: string; range: number }
  | { kind: 'file'; asset: string; format: 'glb' | 'gltf' | 'obj' | 'stl'; name: string };

export interface Model3DEl extends Base {
  type: 'model3d';
  x: number; y: number; w: number; h: number;
  source: Model3DSource;
  /** órbita: azimut, elevación (radianes) y distancia relativa */
  theta: number; phi: number; dist: number;
  color: string;
  wire: boolean;
  axes: boolean;
}

/** Nota adhesiva: un papel de color con texto que se ajusta a su tamaño. */
export interface NoteEl extends Base {
  type: 'note';
  x: number; y: number; w: number; h: number;
  text: string;
  /** color del papel */
  color: string;
  /** votos de una lluvia de ideas */
  votes?: number;
}

export type Heads = 'none' | 'end' | 'both';

/** Conector: une dos elementos y los sigue cuando se mueven. */
export interface ConnectorEl extends Base {
  type: 'connector';
  /** elemento al que está pegado cada extremo; null si el extremo está suelto */
  from: string | null; to: string | null;
  /** extremos ya resueltos: sale de (x, y) y llega a (x + w, y + h). La pizarra los recalcula. */
  x: number; y: number; w: number; h: number;
  color: string;
  size: number;
  dash?: boolean;
  heads: Heads;
  /** recorrido en ángulo recto; `axis` es el sentido en que sale (lo calcula la pizarra) */
  elbow?: boolean;
  axis?: 'h' | 'v';
}

export type El = StrokeEl | ShapeEl | TextEl | LatexEl | ImageEl | Model3DEl | NoteEl | ConnectorEl;

export type Paper = 'blanco' | 'negra' | 'verde';
export type Ruling = 'milimetrado' | 'cuadricula' | 'renglones' | 'puntos' | 'liso';
export type RulingInk = 'naranja' | 'azul' | 'verde' | 'gris';
export type Mode = 'clase' | 'mate' | 'arte' | 'diseno' | 'notas';

export interface Asset { name: string; mime: string; data: string /* dataURL */ }

export interface BoardDoc {
  v: 1;
  id: string;
  title: string;
  mode: Mode;
  paper: Paper;
  ruling: Ruling;
  rulingInk: RulingInk;
  /** tamaño de página en unidades de mundo (A4 apaisado por defecto) */
  page: { w: number; h: number };
  els: El[];
  /** capas de abajo arriba; sin valor, la pizarra tiene una sola */
  layers?: Layer[];
  assets: Record<string, Asset>;
}

export interface BoardMeta {
  id: string;
  title: string;
  folderId: string | null;
  updatedAt: number;
  thumb?: string;
  /** origen: este dispositivo o la nube */
  where: 'local' | 'cloud';
  role?: 'owner' | 'editor' | 'viewer';
  ownerName?: string;
  sharedCount?: number;
}

export interface Folder {
  id: string;
  name: string;
  /** carpeta por defecto: ahí van las pizarras a las que no se les eligió carpeta */
  general?: boolean;
  where: 'local' | 'cloud';
  role?: 'owner' | 'editor' | 'viewer';
  ownerName?: string;
}

export const PAGE_A4_LANDSCAPE = { w: 297 * MM, h: 210 * MM };

export function uid(): string {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

export function newDoc(title = 'Pizarra sin título', mode: Mode = 'mate'): BoardDoc {
  return {
    v: 1, id: uid(), title, mode,
    paper: 'blanco', ruling: 'milimetrado', rulingInk: 'naranja',
    page: { ...PAGE_A4_LANDSCAPE }, els: [], assets: {},
  };
}

export const INK = {
  negro: '#10131A',
  azul: '#1F3FBF',
  rojo: '#D7263D',
  verde: '#1B8A5A',
  naranja: '#E8590C',
  violeta: '#7B2CBF',
  tiza: '#F4F5F7',
};
/** Papel con el que nace una nota adhesiva. */
export const NOTE_COLOR = '#F2B705';
export const NOTE_SIDE = 4 * CM;
