// Contenido con el que nacen las pizarras de notas. Hoja A4 apaisada: 1188 × 840 unidades.
import type { ConnectorEl, El, Layer, NoteEl, ShapeEl, TextEl } from './types';
import { INK, uid } from './types';

export const PAPELES = { amarillo: '#F2B705', celeste: '#2D9CDB', rosa: '#E0569B', verde: '#1B8A5A', naranja: '#E8590C', violeta: '#7B2CBF', gris: '#7A8394' };

const note = (x: number, y: number, w: number, h: number, color: string, text: string): NoteEl => ({ id: uid(), type: 'note', x, y, w, h, color, text });
const text = (x: number, y: number, t: string, fontSize = 22, color: string = INK.negro): TextEl => ({ id: uid(), type: 'text', x, y, text: t, fontSize, color });
/** Columna de un tablero: un fondo gris suave con su título. */
const column = (x: number, y: number, w: number, h: number, title: string): El[] => [
  { id: uid(), type: 'shape', shape: 'round', x, y, w, h, color: PAPELES.gris, size: 1.5, fill: PAPELES.gris, layer: FONDO } satisfies ShapeEl,
  { ...text(x + 16, y + 14, title, 24), layer: FONDO },
];
// marca provisional de lo que va en la capa de fondo; build() la resuelve
const FONDO = '__fondo';
const link = (a: NoteEl, b: NoteEl): ConnectorEl => ({ id: uid(), type: 'connector', from: a.id, to: b.id, x: 0, y: 0, w: 0, h: 0, color: PAPELES.gris, size: 2, heads: 'none' });

/** Lluvia de ideas: una pregunta al centro y cuatro empujones para pensar distinto. */
function ideas(): El[] {
  const c = note(474, 330, 240, 180, PAPELES.celeste, '# ¿Qué queremos resolver?\nEscríbelo en una frase.');
  const around = [
    note(150, 160, 200, 160, PAPELES.amarillo, '¿Y si lo hiciéramos al revés?'),
    note(838, 160, 200, 160, PAPELES.amarillo, 'La idea más loca que se nos ocurra'),
    note(150, 560, 200, 160, PAPELES.rosa, 'La solución más barata posible'),
    note(838, 560, 200, 160, PAPELES.verde, '¿Cómo lo resolvería un niño de 8 años?'),
  ];
  return [
    text(60, 40, 'Lluvia de ideas', 36),
    text(60, 92, 'Una idea por nota (tecla N) · Votar: selecciona y pulsa +1 · «Ordenar» agrupa por color y sube las más votadas', 17, PAPELES.gris),
    ...around.map((n) => link(c, n)), c, ...around,
  ];
}

/** Lista del mercado: casillas que se marcan con un toque y se ordenan por pasillo. */
function mercado(): El[] {
  return [
    text(60, 40, 'Lista del mercado', 36),
    text(60, 92, 'Toca el cuadrito para marcar · «Por pasillo» ordena la lista como se recorre el mercado', 17, PAPELES.gris),
    note(60, 140, 320, 620, PAPELES.amarillo, '# Mercado\n[ ] Pan\n[ ] Leche\n[ ] Huevos\n[ ] Plátanos\n[ ] Arroz\n[ ] Pollo\n[ ] Detergente\n[ ] Papel higiénico'),
    note(420, 140, 280, 300, PAPELES.celeste, '# Farmacia\n[ ] Paracetamol\n[ ] Alcohol'),
    note(420, 470, 280, 290, PAPELES.rosa, '# Presupuesto\nS/ 150\nPagar con Yape'),
  ];
}

/** Tablero de la casa: lo que hay que hacer, lo que hay que comprar, qué se come y los recados. */
function casa(): El[] {
  const W = 262, G = 20, X = 50, Y = 120, H = 680;
  const col = (i: number) => X + i * (W + G);
  return [
    text(50, 40, 'Nuestra casa', 36),
    ...column(col(0), Y, W, H, 'Pendientes'),
    note(col(0) + 16, Y + 64, W - 32, 240, PAPELES.amarillo, '[ ] Pagar la luz\n[ ] Llamar al gasfitero\n[ ] Recoger a los chicos'),
    ...column(col(1), Y, W, H, 'Mercado'),
    note(col(1) + 16, Y + 64, W - 32, 300, PAPELES.verde, '[ ] Pan\n[ ] Leche\n[ ] Frutas\n[ ] Arroz'),
    ...column(col(2), Y, W, H, 'Comidas'),
    note(col(2) + 16, Y + 64, W - 32, 330, PAPELES.naranja, 'Lun: \nMar: \nMié: \nJue: \nVie: \nSáb: \nDom: '),
    ...column(col(3), Y, W, H, 'Recados'),
    note(col(3) + 16, Y + 64, W - 32, 170, PAPELES.rosa, 'Reunión del colegio: jueves 6 p. m.'),
  ];
}

/**
 * Pizarra de cama de hospital. Lo que los pacientes más valoran ver: su equipo, la fecha,
 * las pruebas del día y la meta de cuidado (Goyal et al., Michigan); y un sitio para preguntar.
 */
function hospital(): El[] {
  const W = 340, H = 300, G = 24, X = 60, Y = 130;
  const at = (c: number, r: number): [number, number] => [X + c * (W + G), Y + r * (H + G)];
  const n = (c: number, r: number, color: string, t: string) => { const [x, y] = at(c, r); return note(x, y, W, H, color, t); };
  return [
    text(60, 36, 'Cama ___  ·  Hoy es ________', 34),
    text(60, 88, 'Por privacidad, usa el número de cama y no el nombre. Esta pizarra no reemplaza la historia clínica.', 17, PAPELES.gris),
    n(0, 0, PAPELES.celeste, '# Tu equipo hoy\nMédico: \nEnfermera/o: \nTécnico/a: '),
    n(1, 0, PAPELES.amarillo, '# Plan de hoy\n[ ] Medicinas de la mañana\n[ ] Visita del médico\n[ ] Caminar por el pasillo'),
    n(2, 0, PAPELES.violeta, '# Exámenes y pruebas\n[ ] Análisis de sangre\n[ ] Radiografía'),
    n(0, 1, PAPELES.verde, '# Meta y alta\nMeta de hoy: \nAlta probable: '),
    n(1, 1, PAPELES.naranja, '# Dolor (0 a 10)\n8:00 · \n14:00 · \n20:00 · '),
    n(2, 1, PAPELES.rosa, '# Preguntas del paciente y la familia\n¿…?'),
  ];
}

/** Tablero de tareas en tres columnas: se arrastra cada nota a la de al lado. */
function tareas(): El[] {
  const W = 352, G = 24, X = 60, Y = 120, H = 680;
  const col = (i: number) => X + i * (W + G);
  const card = (i: number, k: number, color: string, t: string) => note(col(i) + 16, Y + 64 + k * 150, W - 32, 130, color, t);
  return [
    text(60, 40, 'Tareas', 36),
    ...column(col(0), Y, W, H, 'Por hacer'),
    card(0, 0, PAPELES.amarillo, 'Arrastra cada nota a la columna de al lado cuando avance'),
    card(0, 1, PAPELES.amarillo, 'Nueva tarea: tecla N'),
    ...column(col(1), Y, W, H, 'Haciendo'),
    card(1, 0, PAPELES.celeste, 'Lo que está en marcha'),
    ...column(col(2), Y, W, H, 'Hecho'),
    card(2, 0, PAPELES.verde, '[x] Abrir el tablero'),
  ];
}

const PLANTILLAS: Record<string, () => El[]> = { ideas, mercado, casa, hospital, tareas };

/**
 * Contenido de una plantilla. Si trae columnas, quedan en una capa «Fondo» bloqueada para que
 * tocar entre notas no agarre la columna; las notas y lo nuevo caen en la capa «Notas».
 */
export function buildTemplate(key: string): { els: El[]; layers?: Layer[] } | null {
  const make = PLANTILLAS[key]; if (!make) return null;
  const els = make();
  if (!els.some((e) => e.layer === FONDO)) return { els };
  return {
    els: els.map((e) => (e.layer === FONDO ? { ...e, layer: undefined } : { ...e, layer: 'notas' })),
    layers: [{ id: 'base', name: 'Fondo', locked: true }, { id: 'notas', name: 'Notas' }],
  };
}
