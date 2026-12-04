/*
 * El permiso para leer Gmail, una sola vez: Google abre su ventana, la persona acepta y el
 * navegador recibe una llave que dura una hora. Esa llave va al servidor, que busca los avisos de
 * pago y la revoca al terminar. Aquí no se guarda.
 */

const SCRIPT = 'https://accounts.google.com/gsi/client'
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'

/** La persona cerró la ventana de Google sin responder: no es un error que haya que mostrar. */
export const GMAIL_CANCELLED = 'gmail-cancelado'

let loading: Promise<void> | null = null

/** Carga la biblioteca de Google (la misma del ingreso), una sola vez. */
function loadGoogle(): Promise<void> {
  if (window.google?.accounts.oauth2) return Promise.resolve()
  loading ??= new Promise<void>((resolve, reject) => {
    const fail = () => {
      loading = null
      reject(new Error('No se pudo cargar Google'))
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`)
    const script = existing ?? document.createElement('script')
    script.addEventListener('load', () => (window.google?.accounts.oauth2 ? resolve() : fail()))
    script.addEventListener('error', fail)
    if (!existing) {
      script.src = SCRIPT
      script.async = true
      document.head.appendChild(script)
    }
  })
  return loading
}

/**
 * Deja lista la ventana de permiso. Devuelve la función que la abre: hay que llamarla dentro del
 * toque del botón (si no, el navegador bloquea la ventana) y entrega la llave cuando la persona acepta.
 */
export async function prepareGmail(clientId: string): Promise<() => Promise<string>> {
  await loadGoogle()
  let settle: { resolve: (token: string) => void; reject: (error: Error) => void } | null = null
  const client = window.google!.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPE,
    callback: (response) => {
      const granted = String(response.scope || '').split(/\s+/).includes(SCOPE)
      if (response.access_token && granted) settle?.resolve(response.access_token)
      else if (response.access_token) settle?.reject(new Error('Falta el permiso para ver tus correos: en la ventana de Google, marca esa casilla y continúa.'))
      else settle?.reject(new Error('No diste el permiso: no se leyó nada de tu correo.'))
      settle = null
    },
    error_callback: (error) => {
      settle?.reject(
        new Error(error.type === 'popup_failed_to_open' ? 'Tu navegador bloqueó la ventana de Google. Permite las ventanas emergentes de Juntay y vuelve a intentarlo.' : GMAIL_CANCELLED),
      )
      settle = null
    },
  })
  return () =>
    new Promise<string>((resolve, reject) => {
      settle = { resolve, reject }
      client.requestAccessToken()
    })
}
