// Rutas por hash (#/, #/compartido, #/c/<carpeta> y #/b/<id>): funcionan igual en la web, como PWA y dentro de Android.
import { useSyncExternalStore } from 'react';

// En la web, una pizarra abierta se ve en la barra como /b/<id>: así el enlace que alguien copie de ahí
// lleva su vista previa (WhatsApp no lee lo que va tras el #). Dentro de Android todo sigue por hash.
const native = () => (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;
const BOARD = /^\/b\/([\w-]+)\/?$/;
const read = () => {
  const h = location.hash.replace(/^#/, ''), onBoard = BOARD.exec(location.pathname);
  if (h.startsWith('/')) { // una ruta por hash manda: se deja la dirección en su forma limpia
    if (!native() && BOARD.test(h)) history.replaceState(null, '', h.replace(/\/$/, ''));
    else if (onBoard) history.replaceState(null, '', '/#' + h);
    return h;
  }
  return onBoard ? '/b/' + onBoard[1] : '/';
};
/** Ruta actual (/, /c/<id>, /b/<id>…), venga de la dirección o del hash. */
export const currentPath = read;
export function go(path: string) { location.hash = path; }
export type LibraryScope = { k: 'all' } | { k: 'shared' } | { k: 'folder'; id: string };
export const scopePath = (s: LibraryScope) => (s.k === 'folder' ? '/c/' + s.id : s.k === 'shared' ? '/compartido' : '/');
export function useRoute(): { name: 'library'; scope: LibraryScope } | { name: 'board'; id: string } {
  const path = useSyncExternalStore((f) => { addEventListener('hashchange', f); addEventListener('popstate', f); return () => { removeEventListener('hashchange', f); removeEventListener('popstate', f); }; }, read);
  const m = /^\/b\/([\w-]+)/.exec(path);
  if (m) return { name: 'board', id: m[1] };
  const f = /^\/c\/([\w-]+)/.exec(path);
  return { name: 'library', scope: f ? { k: 'folder', id: f[1] } : path.startsWith('/compartido') ? { k: 'shared' } : { k: 'all' } };
}
