// Pasar a la versión nueva de Juntay sin esperar a que la persona recargue.
// La web guarda sus archivos para abrir sin conexión; por eso, tras publicar una versión, una página
// abierta (o la primera que se abre) sigue con la anterior. Dos equipos en versiones distintas no se
// entienden bien al sincronizar, así que en cuanto llega la nueva se recarga: en la lista de pizarras de
// inmediato, y con una pizarra abierta cuando la persona lo acepta o sale de ella, siempre después de guardar.
import { currentPath } from '../router';
import { toast } from '../ui/kit';

const onBoard = () => currentPath().startsWith('/b/');

/** Lo que falta guardar antes de recargar: lo pone la pizarra abierta y, al cerrarse, deja aquí su último guardado. */
let save: (() => Promise<unknown>) | null = null;
let settling: Promise<unknown> = Promise.resolve();
export function saveBeforeReload(f: () => Promise<unknown>): () => void {
  save = f;
  return () => { if (save === f) { save = null; settling = f().catch(() => {}); } };
}

let reloading = false;
async function reload() {
  if (reloading) return; reloading = true;
  try { await (save ? save() : settling); } catch { /* se recarga igual: lo guardado ya está en el servidor */ }
  location.reload();
}

export function watchUpdates() {
  const sw = navigator.serviceWorker;
  // sin controlador es la primera visita: ahí el cambio de controlador no es una versión nueva
  const had = !!sw.controller;
  let pending = false;
  sw.addEventListener('controllerchange', () => {
    if (!had || pending) return;
    pending = true;
    if (!onBoard()) { void reload(); return; }
    toast('Hay una versión nueva de Juntay. Se pondrá al salir de la pizarra.', { label: 'Actualizar ahora', run: () => void reload() });
  });
  const left = () => { if (pending && !onBoard()) void reload(); };
  addEventListener('hashchange', left); addEventListener('popstate', left);

  addEventListener('load', () => {
    void sw.register('/sw.js', { scope: '/' }).then((reg) => {
      // el navegador solo busca versión nueva al abrir la página: se le pide también al volver a ella y cada 10 min
      const look = () => { if (document.visibilityState === 'visible') void reg.update().catch(() => {}); };
      document.addEventListener('visibilitychange', look);
      setInterval(look, 10 * 60 * 1000);
    }).catch(() => {});
  });
}
