// Biblioteca: une lo guardado en este dispositivo (IndexedDB) con la nube (servidor).
// Sin cuenta todo funciona en local; con cuenta, las pizarras nuevas van a la nube.
import { del, get, set } from 'idb-keyval';
import type { BoardDoc, BoardMeta, Folder, Mode, Paper, Ruling } from '../model/types';
import { newDoc, uid } from '../model/types';
import { buildTemplate } from '../model/plantillas';
import { api, ApiError, currentUser } from './api';

const K_INDEX = 'pz:index', K_FOLDERS = 'pz:folders', kDoc = (id: string) => 'pz:doc:' + id;

async function localIndex(): Promise<BoardMeta[]> { return (await get<BoardMeta[]>(K_INDEX)) ?? []; }
async function localFolders(): Promise<Folder[]> { return (await get<Folder[]>(K_FOLDERS)) ?? []; }
/** Carpeta por defecto de este dispositivo: ninguna pizarra queda suelta. Se crea la primera vez que hace falta. */
async function localGeneral(): Promise<Folder> {
  const fs = await localFolders();
  const f = fs.find((x) => x.general) ?? fs.find((x) => x.name.trim().toLowerCase() === 'general');
  if (f?.general) return f;
  const g: Folder = f ? { ...f, general: true } : { id: uid(), name: 'General', general: true, where: 'local', role: 'owner' };
  await set(K_FOLDERS, f ? fs.map((x) => (x.id === g.id ? g : x)) : [g, ...fs]);
  return g;
}
/** Pizarras de este dispositivo sin carpeta (o con una que ya no existe) → «General». */
async function homeLocal(index: BoardMeta[], folders: Folder[]): Promise<[BoardMeta[], Folder[]]> {
  const known = new Set(folders.map((f) => f.id));
  if (index.every((m) => m.folderId && known.has(m.folderId))) return [index, folders];
  const g = await localGeneral();
  const fixed = index.map((m) => (m.folderId && known.has(m.folderId) ? m : { ...m, folderId: g.id }));
  await set(K_INDEX, fixed);
  return [fixed, await localFolders()];
}

export interface Library { folders: Folder[]; boards: BoardMeta[]; cloud: 'ok' | 'offline' | 'signed-out' }

export async function listLibrary(): Promise<Library> {
  const [li, lf] = await homeLocal(...(await Promise.all([localIndex(), localFolders()])));
  let cloud: Library['cloud'] = 'signed-out';
  let cf: Folder[] = [], cb: BoardMeta[] = [];
  if (currentUser()) {
    try {
      const r = await api<{ folders: Omit<Folder, 'where'>[]; boards: Omit<BoardMeta, 'where'>[] }>('GET', '/library');
      cf = r.folders.map((f) => ({ ...f, where: 'cloud' as const }));
      cb = r.boards.map((b) => ({ ...b, where: 'cloud' as const }));
      cloud = 'ok';
      // con cuenta nada se queda solo en este dispositivo: lo que subió ya viene en la lista que se pide de nuevo
      if ((li.length || lf.some((f) => !f.general)) && await syncLocal(cf)) return listLibrary();
    } catch (e) {
      cloud = e instanceof ApiError && e.status === 401 ? 'signed-out' : 'offline';
    }
  }
  lf.sort((a, b) => Number(!!b.general) - Number(!!a.general));
  // con la cuenta al día, el «General» de este dispositivo solo se enseña si guarda algo (lo demás ya subió)
  const here = cloud === 'ok' ? lf.filter((f) => !f.general || li.some((m) => m.folderId === f.id)) : lf;
  return { folders: [...cf, ...here], boards: [...cb, ...li].sort((a, b) => b.updatedAt - a.updatedAt), cloud };
}

/** Sello pequeño de la biblioteca en la nube: si cambia, hay algo nuevo que traer (otra pizarra, otra edición). */
export const libraryRev = () => api<{ rev: string }>('GET', '/library/rev').then((r) => r.rev);

export interface Template { key: string; title: string; hint: string; mode: Mode; paper: Paper; ruling: Ruling; /** nace con contenido (ver model/plantillas) y con este título */ named?: boolean }
export const TEMPLATES: Template[] = [
  { key: 'mate', title: 'Clase de matemáticas', hint: 'Hoja milimetrada y renglón magnético', mode: 'mate', paper: 'blanco', ruling: 'milimetrado' },
  { key: 'clase', title: 'Pizarra de aula', hint: 'Pizarra verde, marcador grueso y láser', mode: 'clase', paper: 'verde', ruling: 'liso' },
  { key: 'arte', title: 'Lienzo de dibujo', hint: 'Hoja lisa y pinceles sensibles a la presión', mode: 'arte', paper: 'blanco', ruling: 'liso' },
  { key: 'diseno', title: 'Mesa de diseño', hint: 'Puntos de guía, figuras y objetos 3D', mode: 'diseno', paper: 'blanco', ruling: 'puntos' },
  { key: 'ideas', title: 'Lluvia de ideas', hint: 'Notas adhesivas, votos y orden por color', mode: 'notas', paper: 'blanco', ruling: 'puntos', named: true },
  { key: 'mercado', title: 'Lista del mercado', hint: 'Casillas que se marcan y orden por pasillo', mode: 'notas', paper: 'blanco', ruling: 'liso', named: true },
  { key: 'casa', title: 'Tablero de la casa', hint: 'Pendientes, mercado, comidas y recados', mode: 'notas', paper: 'blanco', ruling: 'liso', named: true },
  { key: 'tareas', title: 'Tablero de tareas', hint: 'Por hacer, haciendo y hecho', mode: 'notas', paper: 'blanco', ruling: 'puntos', named: true },
  { key: 'hospital', title: 'Pizarra de hospital', hint: 'Equipo, plan del día, exámenes y preguntas', mode: 'notas', paper: 'blanco', ruling: 'liso', named: true },
];

export async function createBoard(t: Template, folder: Folder | null): Promise<{ id: string; where: 'local' | 'cloud' }> {
  const doc = { ...newDoc(t.named ? t.title : 'Pizarra sin título', t.mode), paper: t.paper, ruling: t.ruling, ...buildTemplate(t.key) };
  const where: 'local' | 'cloud' = folder ? folder.where : currentUser() ? 'cloud' : 'local';
  if (where === 'cloud') {
    try { await api('PUT', '/boards/' + doc.id, { doc, folderId: folder?.id ?? null }); return { id: doc.id, where }; }
    catch (e) { if (!(e instanceof ApiError && e.offline)) throw e; /* sin conexión: se crea en local */ }
  }
  await saveLocal(doc, null, folder?.where === 'local' ? folder.id : null);
  return { id: doc.id, where: 'local' };
}

async function saveLocal(doc: BoardDoc, thumb: string | null, folderId?: string | null) {
  const index = await localIndex();
  const prev = index.find((m) => m.id === doc.id);
  const home = (folderId !== undefined ? folderId : prev?.folderId) || (await localGeneral()).id;
  const meta: BoardMeta = { id: doc.id, title: doc.title, folderId: home, updatedAt: Date.now(), thumb: thumb ?? prev?.thumb, where: 'local', role: 'owner' };
  await set(kDoc(doc.id), doc);
  await set(K_INDEX, [meta, ...index.filter((m) => m.id !== doc.id)]);
}

/** Carpeta de una pizarra tal como se enseña junto al título; null si es una pizarra suelta que te compartieron. */
export type FolderRef = { id: string; name: string } | null;
export interface Loaded { /** cualquiera con el enlace puede verla */ link?: boolean; doc: BoardDoc; where: 'local' | 'cloud'; role: 'owner' | 'editor' | 'viewer'; rev: number; ownerName?: string; folder: FolderRef }

export async function loadBoard(id: string): Promise<Loaded> {
  const local = await get<BoardDoc>(kDoc(id));
  if (local) return { doc: local, where: 'local', role: 'owner', rev: 0, folder: await localFolderOf(id) };
  const r = await api<{ doc: BoardDoc; role: Loaded['role']; rev: number; ownerName: string; folder?: FolderRef; link?: boolean }>('GET', '/boards/' + id);
  return { link: r.link, doc: r.doc, where: 'cloud', role: r.role, rev: r.rev, ownerName: r.ownerName, folder: r.folder ?? null };
}
async function localFolderOf(id: string): Promise<FolderRef> {
  const [index, folders] = await homeLocal(await localIndex(), await localFolders());
  const f = folders.find((x) => x.id === index.find((m) => m.id === id)?.folderId) ?? await localGeneral();
  return { id: f.id, name: f.name };
}
/** Carpeta actual de una pizarra (cambia, por ejemplo, al subirla a la cuenta). */
export const boardFolder = (id: string) => loadBoard(id).then((l) => l.folder);

/** `baseRev` es la versión del servidor sobre la que se editó: si allá ya hay otra, responde 409 y no pisa nada. */
export async function saveBoard(doc: BoardDoc, where: 'local' | 'cloud', thumb: string | null, baseRev?: number): Promise<number> {
  if (where === 'local') { await saveLocal(doc, thumb); return 0; }
  const r = await api<{ rev: number }>('PUT', '/boards/' + doc.id, { doc, thumb, ...(baseRev ? { baseRev } : {}) });
  return r.rev;
}
/** Imagen que acompaña al enlace de la pizarra cuando se manda por WhatsApp u otra app. */
export const savePreview = (id: string, image: string) => api('PUT', `/boards/${id}/preview`, { image });
export const boardRev = (id: string) => api<{ rev: number }>('GET', `/boards/${id}/rev`).then((r) => r.rev);

export async function deleteBoard(m: BoardMeta) {
  if (m.where === 'cloud') { await api('DELETE', '/boards/' + m.id); return; }
  await del(kDoc(m.id)); await set(K_INDEX, (await localIndex()).filter((x) => x.id !== m.id));
}
export async function renameBoard(m: BoardMeta, title: string) {
  if (m.where === 'cloud') { await api('PATCH', '/boards/' + m.id, { title }); return; }
  const doc = await get<BoardDoc>(kDoc(m.id)); if (!doc) return;
  await set(kDoc(m.id), { ...doc, title });
  await set(K_INDEX, (await localIndex()).map((x) => (x.id === m.id ? { ...x, title } : x)));
}
export async function moveBoard(m: BoardMeta, folderId: string | null) {
  if (m.where === 'cloud') { await api('PATCH', '/boards/' + m.id, { folderId }); return; }
  const home = folderId ?? (await localGeneral()).id;
  await set(K_INDEX, (await localIndex()).map((x) => (x.id === m.id ? { ...x, folderId: home } : x)));
}
/** Copia una pizarra (propia, compartida o local) como pizarra nueva del usuario. */
export async function duplicateBoard(doc: BoardDoc, title?: string): Promise<{ id: string }> {
  const copy: BoardDoc = { ...doc, id: uid(), title: title ?? `${doc.title} (copia)` };
  if (currentUser()) { try { await api('PUT', '/boards/' + copy.id, { doc: copy }); return { id: copy.id }; } catch (e) { if (!(e instanceof ApiError && e.offline)) throw e; } }
  await saveLocal(copy, null, null);
  return { id: copy.id };
}
/**
 * Sube a la cuenta una pizarra de este dispositivo. Si aquí estaba en una carpeta, va a la carpeta de la
 * cuenta con ese mismo nombre (se crea si falta); la carpeta de aquí se quita cuando queda vacía.
 * `cloudFolders`: las carpetas de la cuenta, si ya se tienen a mano.
 */
export async function uploadToCloud(id: string, cloudFolders?: Folder[]) {
  const doc = await get<BoardDoc>(kDoc(id));
  const meta = (await localIndex()).find((m) => m.id === id);
  if (doc) {
    const from = (await localFolders()).find((f) => f.id === meta?.folderId && !f.general);
    let folderId: string | null = null;
    if (from) {
      const name = from.name.trim().toLowerCase();
      const mine = (cloudFolders ?? (await api<{ folders: Folder[] }>('GET', '/library')).folders).filter((f) => f.role === 'owner');
      let to = mine.find((f) => f.name.trim().toLowerCase() === name);
      if (!to) { to = { ...(await api<Omit<Folder, 'where'>>('POST', '/folders', { name: from.name })), where: 'cloud' }; cloudFolders?.push(to); }
      folderId = to.general ? null : to.id;
    }
    await api('PUT', '/boards/' + id, { doc, thumb: meta?.thumb ?? null, folderId });
    await del(kDoc(id));
    if (from && !(await localIndex()).some((m) => m.id !== id && m.folderId === from.id)) await set(K_FOLDERS, (await localFolders()).filter((f) => f.id !== from.id));
  }
  await set(K_INDEX, (await localIndex()).filter((m) => m.id !== id));
}

/**
 * Con cuenta, las pizarras que quedaron solo en este dispositivo (hechas sin sesión, o sin conexión) suben
 * solas: así están en todos los equipos de la persona. Devuelve si subió alguna.
 */
const stuck = new Set<string>(); // las que el servidor no aceptó: no se insiste hasta volver a abrir la app
let syncing: Promise<boolean> | null = null;
function syncLocal(cloudFolders: Folder[]): Promise<boolean> {
  return (syncing ??= (async () => {
    let moved = false;
    for (const m of await localIndex()) {
      if (stuck.has(m.id)) continue;
      try { await uploadToCloud(m.id, cloudFolders); moved = true; }
      catch (e) {
        if (e instanceof ApiError && (e.offline || e.status === 401)) break; // sin conexión o sin sesión: se intentará luego
        stuck.add(m.id);
      }
    }
    // las carpetas de aquí que quedaron vacías pasan también a la cuenta (con el mismo nombre, si no existe ya)
    const index = await localIndex();
    for (const f of await localFolders()) {
      if (f.general || stuck.has(f.id) || index.some((m) => m.folderId === f.id)) continue;
      try {
        const name = f.name.trim().toLowerCase();
        if (!cloudFolders.some((c) => c.role === 'owner' && c.name.trim().toLowerCase() === name)) {
          cloudFolders.push({ ...(await api<Omit<Folder, 'where'>>('POST', '/folders', { name: f.name })), where: 'cloud' });
        }
        await set(K_FOLDERS, (await localFolders()).filter((x) => x.id !== f.id)); moved = true;
      } catch (e) {
        if (e instanceof ApiError && (e.offline || e.status === 401)) break;
        stuck.add(f.id);
      }
    }
    return moved;
  })().finally(() => { syncing = null; }));
}

export async function createFolder(name: string): Promise<Folder> {
  if (currentUser()) {
    try { const f = await api<Omit<Folder, 'where'>>('POST', '/folders', { name }); return { ...f, where: 'cloud' }; }
    catch (e) { if (!(e instanceof ApiError && e.offline)) throw e; }
  }
  const f: Folder = { id: uid(), name, where: 'local', role: 'owner' };
  await set(K_FOLDERS, [...(await localFolders()), f]);
  return f;
}
export async function renameFolder(f: Folder, name: string) {
  if (f.where === 'cloud') { await api('PATCH', '/folders/' + f.id, { name }); return; }
  await set(K_FOLDERS, (await localFolders()).map((x) => (x.id === f.id ? { ...x, name } : x)));
}
export async function deleteFolder(f: Folder) {
  if (f.where === 'cloud') { await api('DELETE', '/folders/' + f.id); return; }
  if (f.general) throw new Error('En «General» se guardan las pizarras sin carpeta, por eso no se puede eliminar. Sí puedes cambiarle el nombre.');
  const folders = (await localFolders()).filter((x) => x.id !== f.id);
  await set(K_FOLDERS, folders);
  await homeLocal(await localIndex(), folders); // sus pizarras pasan a «General»
}
