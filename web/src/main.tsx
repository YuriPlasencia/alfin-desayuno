import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import '@fontsource/atkinson-hyperlegible-mono/400.css';
import '@fontsource/atkinson-hyperlegible-mono/500.css';
import './styles.css';
import { useRoute } from './router';
import { Library } from './ui/Library';
import { Editor } from './ui/Editor';
import { Toasts, toast } from './ui/kit';
import { checkSession, verifyLink } from './data/api';
import { trackVisit } from './lib/visit';
import { finishOpenRouter } from './ai/openrouter';

function App() {
  const route = useRoute();
  return (
    <>
      {route.name === 'board' ? <Editor key={route.id} id={route.id} /> : <Library scope={route.scope} />}
      <Toasts />
    </>
  );
}

// En la app instalada los archivos ya vienen dentro: una caché encima enseñaría la versión anterior la primera
// vez que se abre tras actualizar. En la web sí hace falta, para abrir la pizarra sin conexión.
const native = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;
if (native) {
  void import('@capacitor/core')
    .then(({ SystemBars, SystemBarsStyle, SystemBarType }) => SystemBars.setStyle({ style: SystemBarsStyle.Dark, bar: SystemBarType.StatusBar }))
    .catch(() => {});
  void navigator.serviceWorker?.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister()));
  void window.caches?.keys().then((ks) => ks.forEach((k) => void caches.delete(k)));
} else if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js', { scope: './' }));
}

// El enlace del correo (/?verificar=<token>) abre la sesión y vuelve a la pizarra o carpeta de donde se pidió.
const verify = new URLSearchParams(location.search).get('verificar');
if (verify) {
  history.replaceState(null, '', location.pathname + location.hash);
  void verifyLink(verify)
    .then((r) => { toast('Sesión iniciada'); if (r.next) location.hash = r.next.replace(/^\/#/, ''); })
    .catch((e) => toast(e instanceof Error ? e.message : 'No se pudo entrar con ese enlace.', undefined, true));
} else {
  void checkSession();
}

// Vuelta de openrouter.ai después de autorizar «Mi IA».
void finishOpenRouter().then((r) => {
  if (r === 'ok') toast('OpenRouter conectado: tu letra se leerá con tu cuenta');
  else if (r === 'error') toast('No se pudo conectar OpenRouter. Inténtalo de nuevo desde «Mi IA».', undefined, true);
});

trackVisit();
addEventListener('hashchange', trackVisit);

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
