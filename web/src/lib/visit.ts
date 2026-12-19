/**
 * Avisa al servidor que se abrió una pantalla (para el panel /admin).
 * Manda la ruta (#/b/<id> se agrupa en el servidor), la página de donde vino y los parámetros utm.
 * Solo en la web: la app de Android no cuenta visitas. Si falla, no pasa nada.
 */
let referrer = document.referrer
export function trackVisit() {
  try {
    if ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) return
    const params = new URLSearchParams(window.location.search)
    const route = window.location.hash.replace(/^#/, '') || (/^\/b\//.test(window.location.pathname) ? window.location.pathname : '/')
    const body = JSON.stringify({
      path: route.startsWith('/') ? route : '/',
      referrer,
      utm_source: params.get('utm_source') || '',
      utm_medium: params.get('utm_medium') || '',
      utm_campaign: params.get('utm_campaign') || '',
    })
    referrer = ''
    void fetch('/api/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true, credentials: 'same-origin' }).catch(() => {})
  } catch {
    /* sin registro de visita */
  }
}
