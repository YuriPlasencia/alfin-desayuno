/*
 * Lectura del Gmail de una persona, una sola vez y con su permiso: en la app toca «Conectar mi
 * Gmail», Google le pide autorizar la lectura y le da al navegador una llave que dura una hora.
 * Con esa llave se buscan los avisos de pago del último mes, se lee cada uno y se anota en Mis
 * finanzas; al terminar la llave se revoca. No se guarda la llave ni el texto de los correos, y no
 * se pide permiso para leer más adelante: para los avisos que lleguen después está el reenvío.
 *
 * Variable: GMAIL_CLIENT_ID, el cliente de Google (de tipo «aplicación web») que pide el permiso
 * gmail.readonly. Va en un proyecto de Google Cloud aparte del que se usa para entrar: mientras
 * Google no verifique la app, ese permiso solo lo pueden dar 100 personas en total.
 */

const CLIENT_ID = String(process.env.GMAIL_CLIENT_ID || '').trim()
// Solo cambian en las pruebas, para apuntar a un servidor de mentira.
const API_URL = String(process.env.GMAIL_API_URL || 'https://gmail.googleapis.com').replace(/\/+$/, '')
const OAUTH_URL = String(process.env.GOOGLE_OAUTH_URL || 'https://oauth2.googleapis.com').replace(/\/+$/, '')

/** El cliente de Google para leer Gmail ('' si no está configurado: la app no ofrece conectarlo). */
export const GMAIL_CLIENT_ID = CLIENT_ID
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
/** Cuántos días hacia atrás se buscan avisos. */
export const GMAIL_DAYS = 31
const MAX_RAW_BYTES = 5_000_000 // un aviso de pago pesa poco; uno más grande no se baja completo
const TIMEOUT_MS = 20_000

// Lo mismo que se le pide buscar a mano a quien reenvía sus avisos, sin lo que la persona envió.
const QUERY = `newer_than:${GMAIL_DAYS}d -category:promotions -in:sent -in:drafts -in:chats (yape OR plin OR consumo OR "constancia de pago" OR "pago realizado" OR "pago exitoso" OR transferencia OR "operación realizada" OR "operación exitosa")`

const form = (fields) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
  signal: AbortSignal.timeout(TIMEOUT_MS),
})

/**
 * ¿La llave la emitió Google para Juntay y deja leer Gmail? Se le pregunta a Google: una llave
 * pedida por otra app, vencida o sin ese permiso no sirve.
 */
export async function gmailTokenOk(token) {
  if (!CLIENT_ID || !/^[\w.~+/-]{20,4096}$/.test(String(token || ''))) return false
  try {
    const response = await fetch(`${OAUTH_URL}/tokeninfo`, form({ access_token: token }))
    if (!response.ok) return false
    const info = await response.json()
    return info.aud === CLIENT_ID && String(info.scope || '').split(/\s+/).includes(SCOPE) && Number(info.expires_in) > 120
  } catch {
    return false
  }
}

async function gmail(token, path) {
  const response = await fetch(`${API_URL}/gmail/v1/users/me${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Gmail respondió ${response.status}`)
  return response.json()
}

/** Los avisos de pago del último mes en ese Gmail: sus identificadores, del más nuevo al más antiguo. */
export async function gmailNoticeIds(token, max) {
  const ids = []
  let page = ''
  do {
    const query = new URLSearchParams({ q: QUERY, maxResults: String(Math.min(100, max - ids.length)) })
    if (page) query.set('pageToken', page)
    const data = await gmail(token, `/messages?${query}`)
    for (const message of data.messages || []) ids.push(String(message.id))
    page = String(data.nextPageToken || '')
  } while (page && ids.length < max)
  return ids.slice(0, max)
}

/** Un aviso completo, como lo guarda Gmail (null si pesa demasiado). */
export async function gmailRaw(token, id) {
  const data = await gmail(token, `/messages/${encodeURIComponent(id)}?format=raw`)
  if (!data.raw || Number(data.sizeEstimate) > MAX_RAW_BYTES) return null
  return Buffer.from(String(data.raw), 'base64url')
}

/** Suelta el permiso: la llave deja de servir y Juntay sale de las apps con acceso a esa cuenta. */
export async function gmailRevoke(token) {
  await fetch(`${OAUTH_URL}/revoke`, form({ token })).catch(() => {})
}
