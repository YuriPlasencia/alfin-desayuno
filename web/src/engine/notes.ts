// Notas que trabajan: listas que se marcan, votos y orden automático.
import type { El, NoteEl } from '../model/types';
import { intersects, noteParagraph, type Box } from './geom';

/** Marca o desmarca la casilla del párrafo `para`. */
export function toggleCheck(text: string, para: number): string {
  const ps = text.split('\n');
  const p = ps[para]; if (p === undefined) return text;
  ps[para] = p.replace(/^\[( |x|X)\]/, (_m, c: string) => (c === ' ' ? '[x]' : '[ ]'));
  return ps.join('\n');
}

export const isChecklist = (text: string) => text.split('\n').some((p) => { const k = noteParagraph(p).kind; return k === 'todo' || k === 'done'; });

/** Convierte cada renglón en casilla, o la lista de vuelta en texto. Los títulos («# …») se quedan como están. */
export function toggleList(text: string): string {
  const ps = text.split('\n');
  if (isChecklist(text)) return ps.map((p) => p.replace(/^\[( |x|X)\]\s?/, '')).join('\n');
  const out = ps.map((p) => (!p.trim() || noteParagraph(p).kind === 'head' ? p : '[ ] ' + p));
  return out.some((p) => p.startsWith('[ ] ')) ? out.join('\n') : (text ? text + '\n' : '') + '[ ] ';
}

export function checkCount(text: string): { done: number; total: number } {
  let done = 0, total = 0;
  for (const p of text.split('\n')) { const k = noteParagraph(p).kind; if (k === 'todo' || k === 'done') { total++; if (k === 'done') done++; } }
  return { done, total };
}

/**
 * Ordena notas sueltas en columnas, una por color, empezando donde estaba la de más arriba a la izquierda.
 * Dentro de cada columna van primero las más votadas. Si el bloque taparía algo de `around`,
 * baja hasta encontrar sitio libre. Devuelve las notas en su nuevo sitio.
 */
export function tidyNotes(notes: NoteEl[], around: Box[] = [], gap = 24): NoteEl[] {
  if (!notes.length) return [];
  const x0 = Math.min(...notes.map((n) => n.x)), y0 = Math.min(...notes.map((n) => n.y));
  const cols = new Map<string, NoteEl[]>();
  for (const n of notes) { const k = n.color.toUpperCase(); const c = cols.get(k); if (c) c.push(n); else cols.set(k, [n]); }
  // la columna con más votos va primero; a igualdad, la más poblada
  const score = (c: NoteEl[]) => c.reduce((s, n) => s + (n.votes ?? 0), 0) * 1000 + c.length;
  const ordered = [...cols.values()].sort((a, b) => score(b) - score(a));
  const out: NoteEl[] = [];
  let x = x0;
  for (const col of ordered) {
    col.sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0) || a.y - b.y || a.x - b.x);
    let y = y0;
    for (const n of col) { out.push({ ...n, x, y }); y += n.h + gap; }
    x += Math.max(...col.map((n) => n.w)) + gap;
  }
  for (let i = 0; i < 400 && out.some((n) => around.some((b) => intersects(n, { x: b.x - gap / 2, y: b.y - gap / 2, w: b.w + gap, h: b.h + gap }))); i++)
    for (const n of out) n.y += 20;
  return out;
}

// ---- pasillos del mercado ----------------------------------------------------
// Un recorrido típico de mercado o supermercado peruano. Las palabras van sin tildes.
const AISLES: [string, string[]][] = [
  ['Frutas y verduras', ['fruta', 'verdura', 'platano', 'manzana', 'papaya', 'papa', 'camote', 'yuca', 'tomate', 'cebolla', 'ajo', 'limon', 'palta', 'zanahoria', 'lechuga', 'choclo', 'culantro', 'perejil', 'naranja', 'mandarina', 'pina', 'uva', 'fresa', 'mango', 'zapallo', 'brocoli', 'coliflor', 'pepino', 'pimiento', 'aji', 'rocoto', 'kion', 'jengibre', 'apio', 'espinaca', 'beterraga', 'betarraga', 'vainita', 'arveja', 'haba', 'maracuya', 'granadilla', 'chirimoya', 'lucuma', 'sandia', 'melon', 'pera', 'durazno', 'olluco', 'oca', 'hierba', 'menta', 'albahaca', 'huacatay', 'champinon', 'poro', 'nabo', 'rabanito', 'tuna', 'aguaymanto', 'arandano', 'kiwi']],
  ['Carnes, pollo y pescado', ['pollo', 'carne', 'res', 'lomo', 'bistec', 'cerdo', 'chancho', 'chuleta', 'costilla', 'molida', 'pescado', 'bonito', 'jurel', 'perico', 'tilapia', 'trucha', 'salmon', 'langostino', 'mariscos', 'pota', 'calamar', 'conchas', 'pavo', 'higado', 'mondongo', 'pechuga', 'alitas', 'pierna', 'cordero', 'chorizo', 'menudencia', 'corazon', 'anticucho']],
  ['Lácteos, huevos y embutidos', ['leche', 'yogur', 'yogurt', 'queso', 'mantequilla', 'margarina', 'huevo', 'jamon', 'jamonada', 'salchicha', 'hot dog', 'crema de leche', 'manjar', 'quesillo', 'tocino', 'mortadela', 'salame']],
  ['Panadería', ['pan', 'panes', 'tostada', 'keke', 'queque', 'torta', 'empanada', 'bizcocho', 'tortilla', 'pionono', 'croissant', 'cachito', 'chancay', 'baguette']],
  ['Abarrotes', ['arroz', 'azucar', 'sal', 'aceite', 'fideo', 'tallarin', 'spaghetti', 'menestra', 'lenteja', 'frejol', 'garbanzo', 'pallar', 'avena', 'harina', 'atun', 'conserva', 'sardina', 'cafe', 'te', 'cocoa', 'chocolate', 'mayonesa', 'ketchup', 'mostaza', 'vinagre', 'sillao', 'salsa', 'galleta', 'cereal', 'mermelada', 'miel', 'quinua', 'maiz', 'cancha', 'sazonador', 'comino', 'oregano', 'pimienta', 'canela', 'caldo', 'gelatina', 'leche evaporada', 'pure', 'polvo de hornear', 'maicena', 'mani', 'pasas', 'snack', 'papitas', 'chifles']],
  ['Bebidas', ['agua', 'gaseosa', 'jugo', 'nectar', 'cerveza', 'vino', 'pisco', 'refresco', 'chicha', 'inca kola', 'coca cola', 'energizante', 'rehidratante', 'soda']],
  ['Congelados', ['helado', 'congelado', 'nuggets', 'hamburguesa', 'hielo', 'pizza']],
  ['Limpieza', ['detergente', 'lejia', 'lavavajilla', 'esponja', 'trapeador', 'escoba', 'recogedor', 'bolsa', 'ayudin', 'sapolio', 'desinfectante', 'limpiador', 'suavizante', 'papel toalla', 'servilleta', 'quitagrasa', 'ambientador', 'insecticida', 'virutilla', 'guantes', 'trapo', 'jabon de ropa', 'cera']],
  ['Aseo personal', ['papel higienico', 'shampoo', 'champu', 'acondicionador', 'pasta dental', 'crema dental', 'cepillo', 'jabon', 'desodorante', 'toalla higienica', 'panal', 'toallitas', 'hilo dental', 'enjuague', 'afeitar', 'gillette', 'protector solar', 'bloqueador', 'algodon', 'hisopo', 'colonia', 'crema']],
  ['Farmacia', ['paracetamol', 'ibuprofeno', 'panadol', 'aspirina', 'alcohol', 'curita', 'vitamina', 'pastilla', 'jarabe', 'gasa', 'termometro', 'mascarilla', 'suero', 'antibiotico', 'omeprazol', 'antigripal', 'venda', 'agua oxigenada', 'medicina', 'receta']],
  ['Mascotas', ['mascota', 'perro', 'gato', 'arena', 'croqueta', 'ricocan', 'mimaskot']],
];
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// las claves largas primero: «papel higiénico» gana a «papel», «papaya» a «papa», «pañal» a «pan»
const KEYS = AISLES.flatMap(([name, ks], order) => ks.map((k) => ({ k, name, order }))).sort((a, b) => b.k.length - a.k.length);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RX = new Map(KEYS.map(({ k }) => [k, new RegExp(`(^|[^a-z])${esc(k)}${k.length <= 3 ? '(s|es)?($|[^a-z])' : ''}`)]));

/** Lo que más se compra, para ofrecerlo con un toque al armar la lista. */
const STAPLES = ['Pan', 'Leche', 'Huevos', 'Arroz', 'Azúcar', 'Aceite', 'Pollo', 'Papa', 'Cebolla', 'Tomate', 'Limón', 'Plátanos', 'Fideos', 'Atún', 'Queso', 'Mantequilla', 'Yogur', 'Café', 'Avena', 'Lentejas', 'Zanahoria', 'Ajo', 'Palta', 'Manzanas', 'Carne', 'Pescado', 'Sal', 'Galletas', 'Agua', 'Gaseosa', 'Jamón', 'Camote', 'Choclo', 'Culantro', 'Papel higiénico', 'Detergente', 'Jabón', 'Champú', 'Pasta dental', 'Lejía', 'Pañales', 'Mermelada', 'Menestras', 'Frutas', 'Verduras'];
/**
 * Productos para sugerir: los que empiezan como lo que se está escribiendo (`typed`) y aún no están en la lista.
 */
export function suggestItems(typed: string, have: string[], max = 12): string[] {
  const t = fold(typed.trim()); const got = new Set(have.map((h) => fold(h.trim())));
  return STAPLES.filter((s) => { const f = fold(s); return !got.has(f) && f !== t && (!t || f.startsWith(t) || f.split(' ').some((w) => w.startsWith(t))); }).slice(0, max);
}
/** ¿Parece una lista de compras? (por su título o porque trae productos conocidos) */
export function isShopping(text: string): boolean {
  const ps = text.split('\n').map(noteParagraph);
  if (ps.some((p) => p.kind === 'head' && /mercado|compra|super|bodega|feria|canasta/.test(fold(p.t)))) return true;
  return ps.some((p) => (p.kind === 'todo' || p.kind === 'done') && !!aisleOf(p.t));
}

/** Pasillo de un producto, o null si no se reconoce. */
export function aisleOf(item: string): { name: string; order: number } | null {
  const t = fold(item);
  for (const key of KEYS) if (RX.get(key.k)!.test(t)) return key;
  return null;
}

const AISLE_NAMES = new Set(AISLES.map(([n]) => fold(n)).concat(['otros', 'ya en la canasta']));

/**
 * Ordena una lista de compras como se recorre el mercado, con un título por pasillo.
 * Lo ya marcado baja al final, a «Ya en la canasta». Un título propio en el primer renglón se conserva.
 */
export function sortByAisle(text: string): string {
  const ps = text.split('\n');
  let title: string | null = null;
  const first = noteParagraph(ps[0] ?? '');
  if (first.kind === 'head' && !AISLE_NAMES.has(fold(first.t.trim()))) { title = ps[0]; ps.shift(); }
  const groups = new Map<number, string[]>(); const done: string[] = [];
  for (const raw of ps) {
    const p = noteParagraph(raw);
    if (p.kind === 'head' || !p.t.trim()) continue;
    if (p.kind === 'done') { done.push('[x] ' + p.t.trim()); continue; }
    const a = aisleOf(p.t); const k = a ? a.order : AISLES.length;
    const list = groups.get(k) ?? []; list.push('[ ] ' + p.t.trim()); groups.set(k, list);
  }
  const out: string[] = title ? [title] : [];
  for (const k of [...groups.keys()].sort((a, b) => a - b)) out.push('# ' + (AISLES[k]?.[0] ?? 'Otros'), ...groups.get(k)!);
  if (done.length) out.push('# Ya en la canasta', ...done);
  return out.join('\n');
}

// ---- enviar como texto --------------------------------------------------------
/** Una nota como mensaje de texto: títulos en negrita de WhatsApp y casillas con su marca. */
export function noteToText(text: string): string {
  return text.split('\n').map((raw) => {
    const p = noteParagraph(raw);
    if (p.kind === 'head') return p.t.trim() ? `*${p.t.trim()}*` : '';
    if (p.kind === 'todo') return '▢ ' + p.t;
    if (p.kind === 'done') return '✅ ' + p.t;
    return p.t;
  }).join('\n').trim();
}

/** Rótulo de columna que queda justo encima de una nota («Pendientes», «Mercado»), si lo hay. */
function labelOver(n: NoteEl, els: El[]): string | null {
  const labels = els.filter((e): e is Extract<El, { type: 'text' }> => e.type === 'text' && e.fontSize >= 20 && e.fontSize < 32);
  return labels.filter((t) => t.x >= n.x - 40 && t.x <= n.x + n.w && t.y < n.y && n.y - t.y < 400).sort((a, b) => b.y - a.y)[0]?.text ?? null;
}
/**
 * Las listas de un tablero, para saltar de una a otra en el celular: cada nota con nombre
 * (su propio título o el rótulo de su columna), de izquierda a derecha.
 */
export function noteSections(els: El[]): { id: string; name: string; left: number; total: number }[] {
  const notes = els.filter((e): e is NoteEl => e.type === 'note').sort((a, b) => (Math.abs(a.x - b.x) > 60 ? a.x - b.x : a.y - b.y));
  const out: { id: string; name: string; left: number; total: number }[] = []; const seen = new Set<string>();
  for (const n of notes) {
    const first = noteParagraph(n.text.split('\n')[0]);
    const name = (first.kind === 'head' && first.t.trim()) || labelOver(n, els);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const c = checkCount(n.text);
    out.push({ id: n.id, name, left: c.total - c.done, total: c.total });
  }
  return out;
}

/**
 * Toda la pizarra de notas como un mensaje: cada nota con su título. Si la nota no trae título propio
 * y está bajo el rótulo de una columna («Pendientes», «Mercado»), se usa ese rótulo.
 */
export function boardToText(title: string, els: El[]): string {
  const notes = els.filter((e): e is NoteEl => e.type === 'note' && !!e.text.trim());
  const labels = els.filter((e): e is Extract<El, { type: 'text' }> => e.type === 'text' && e.fontSize >= 20 && e.fontSize < 32);
  // por columnas: de izquierda a derecha y, en cada una, de arriba abajo
  notes.sort((a, b) => (Math.abs(a.x - b.x) > 60 ? a.x - b.x : a.y - b.y));
  const parts: string[] = [];
  let last = '';
  for (const n of notes) {
    const own = noteParagraph(n.text.split('\n')[0]).kind === 'head';
    const label = own ? null : labels.filter((t) => t.x >= n.x - 40 && t.x <= n.x + n.w && t.y < n.y && n.y - t.y < 400).sort((a, b) => b.y - a.y)[0];
    const head = label && label.text !== last ? `*${label.text}*\n` : '';
    if (label) last = label.text;
    parts.push(head + noteToText(n.text));
  }
  return [`*${title}*`, ...parts].join('\n\n');
}
