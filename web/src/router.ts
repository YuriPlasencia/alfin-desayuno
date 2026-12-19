// Rutas por hash (#/, #/compartido, #/c/<carpeta> y #/b/<id>): funcionan igual en la web, como PWA y dentro de Android.
import { useSyncExternalStore } from 'react';

// Un enlace compartido llega como /b/<id> (así WhatsApp puede armar su vista previa): aquí pasa a la ruta por hash.
{ const m = /^\/b\/([\w-]+)\/?$/.exec(location.pathname); if (m) history.replaceState(null, '', '/#/b/' + m[1]); }
const read = () => location.hash.replace(/^#/, '') || '/';
export function go(path: string) { location.hash = path; }
export type LibraryScope = { k: 'all' } | { k: 'shared' } | { k: 'folder'; id: string };
export const scopePath = (s: LibraryScope) => (s.k === 'folder' ? '/c/' + s.id : s.k === 'shared' ? '/compartido' : '/');
export function useRoute(): { name: 'library'; scope: LibraryScope } | { name: 'board'; id: string } {
  const path = useSyncExternalStore((f) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, read);
  const m = /^\/b\/([\w-]+)/.exec(path);
  if (m) return { name: 'board', id: m[1] };
  const f = /^\/c\/([\w-]+)/.exec(path);
  return { name: 'library', scope: f ? { k: 'folder', id: f[1] } : path.startsWith('/compartido') ? { k: 'shared' } : { k: 'all' } };
}
