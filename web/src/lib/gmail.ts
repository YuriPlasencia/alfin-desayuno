/*
 * Permiso y sincronización con Gmail:
 * - La primera vez abre la ventana de Google y recibe una llave temporal (~1 hora).
 * - La llave solo vive en la sesión del navegador (sessionStorage, nunca en la base del servidor):
 *   así, mientras la persona tiene la app abierta o vuelve a entrar dentro de esa hora, sincroniza
 *   en silencio sin abrir ventanas emergentes.
 * - Cuando la llave vence, como el permiso sigue activo en Google, volver a sincronizar usa prompt:''
 *   para renovarla de un toque sin repetir la advertencia de app en piloto.
 */

const SCRIPT = 'https://accounts.google.com/gsi/client'
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
const TOKEN_STORAGE_KEY = 'juntay.gmailSessionToken'

/** La persona cerró la ventana de Google sin responder: no es un error que haya que mostrar. */
export const GMAIL_CANCELLED = 'gmail-cancelado'

let loading: Promise<void> | null = null

export function cachedGmailToken(): string {
  try {
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY)
    if (!raw) return ''
    const parsed = JSON.parse(raw) as { token?: string; expiresAt?: number }
    if (!parsed.token || !parsed.expiresAt || Date.now() >= parsed.expiresAt) {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY)
      return ''
    }
    return parsed.token
  } catch {
    return ''
  }
}

function saveGmailToken(token: string, expiresInSeconds = 3500) {
  try {
    const ttlMs = Math.max(60, Math.min(3500, Number(expiresInSeconds) || 3500) - 90) * 1000
    sessionStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ token, expiresAt: Date.now() + ttlMs }))
  } catch {
    /* sin sessionStorage */
  }
}

export function clearCachedGmailToken(): string {
  const prev = cachedGmailToken()
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    /* ignorar */
  }
  return prev
}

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
 * Deja lista la ventana de permiso. Devuelve una función `ask(silent?)`:
 * - Si ya hay una llave vigente en esta sesión, la devuelve al instante sin abrir ventana.
 * - Si no, abre el flujo de Google dentro del toque del botón (`prompt: ''` cuando ya había conectado antes).
 */
export async function prepareGmail(clientId: string): Promise<(alreadyConnected?: boolean) => Promise<string>> {
  await loadGoogle()
  let settle: { resolve: (token: string) => void; reject: (error: Error) => void } | null = null
  const client = window.google!.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPE,
    callback: (response: { access_token?: string; scope?: string; expires_in?: number }) => {
      const granted = String(response.scope || '').split(/\s+/).includes(SCOPE)
      if (response.access_token && granted) {
        saveGmailToken(response.access_token, response.expires_in)
        settle?.resolve(response.access_token)
      } else if (response.access_token) {
        settle?.reject(new Error('Falta el permiso para ver tus correos: en la ventana de Google, marca esa casilla y continúa.'))
      } else {
        settle?.reject(new Error('No diste el permiso: no se leyó nada de tu correo.'))
      }
      settle = null
    },
    error_callback: (error) => {
      settle?.reject(
        new Error(error.type === 'popup_failed_to_open' ? 'Tu navegador bloqueó la ventana de Google. Permite las ventanas emergentes de Juntay y vuelve a intentarlo.' : GMAIL_CANCELLED),
      )
      settle = null
    },
  })
  return (alreadyConnected = false) => {
    const cached = cachedGmailToken()
    if (cached) return Promise.resolve(cached)
    return new Promise<string>((resolve, reject) => {
      settle = { resolve, reject }
      client.requestAccessToken(alreadyConnected ? { prompt: '' } : undefined)
    })
  }
}
