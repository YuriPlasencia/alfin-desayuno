/*
 * Lectura del Gmail de una persona con su permiso: en la app toca «Conectar mi Gmail», Google le
 * pide autorizar la lectura (gmail.readonly) y entrega al navegador una llave temporal (~1 hora).
 * Con esa llave el servidor busca avisos de pago recientes, descarga solo los nuevos y los anota
 * en Mis finanzas. El servidor nunca guarda la llave ni el texto de los correos leídos en lote.
 * No se revoca el permiso al terminar cada lectura para que las siguientes sincronizaciones sean
 * de un toque (o silenciosas mientras dure la llave), salvo cuando la persona elige desconectar.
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
/** Cuántos días hacia atrás se buscan avisos en la lectura completa (2 meses completos). */
export const GMAIL_DAYS = 62
const MAX_RAW_BYTES = 5_000_000 // un aviso de pago pesa poco; uno más grande no se baja completo
const TIMEOUT_MS = 20_000

// Incluye bancos peruanos, billeteras (Yape/Plin), movilidad/delivery (Uber, Cabify, DiDi, Rappi, PedidosYa),
// pasarelas (Izipay, Niubiz, Culqi, Mercado Pago) y comprobantes/recibos digitales.
const PAYMENT_TERMS = [
  'yape',
  'yapeaste',
  'plin',
  'consumo',
  'transferencia',
  'recibo',
  'receipt',
  '"constancia de pago"',
  '"constancia de operación"',
  '"constancia de transferencia"',
  '"aviso de operación"',
  '"notificación de operación"',
  '"pago realizado"',
  '"pago exitoso"',
  '"pago confirmado"',
  '"operación realizada"',
  '"operación exitosa"',
  '"compra aprobada"',
  '"cargo realizado"',
  '"cargo en cuenta"',
  '"comprobante de pago"',
  '"boleta de venta"',
  '"boleta electrónica"',
  '"factura electrónica"',
  '"confirmación de compra"',
  '"confirmación de pedido"',
  '"resumen de tu pedido"',
  '"enviaste un"',
  '"recibiste un"',
  '(from:uber.com (viaje OR pedido OR recibo OR total OR trip OR order OR receipt))',
  '"viaje con Uber"',
  '"con Uber Eats"',
  'from:cabify.com',
  'from:rappi.com',
  'from:pedidosya.com',
  'culqi',
  'niubiz',
  'izipay',
].join(' OR ')

export function buildGmailQuery(days = GMAIL_DAYS) {
  const safeDays = Math.max(1, Math.min(62, Math.round(Number(days) || GMAIL_DAYS)))
  // -(in:sent -to:me) excluye copias de correos que la persona reenvió hacia afuera (p. ej. a Juntay),
  // evitando leer dos veces el original recibido y el Fwd enviado, sin ocultar pruebas enviadas a uno mismo.
  return `newer_than:${safeDays}d -in:drafts -in:chats -in:trash -in:spam -(in:sent -to:me) (${PAYMENT_TERMS})`
}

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
    return info.aud === CLIENT_ID && String(info.scope || '').split(/\s+/).includes(SCOPE) && Number(info.expires_in) > 30
  } catch {
    return false
  }
}

async function gmail(token, path) {
  const response = await fetch(`${API_URL}/gmail/v1/users/me${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Gmail respondió ${response.status}`)
  return response.json()
}

/** Los avisos de pago recientes en ese Gmail: sus identificadores, del más nuevo al más antiguo. */
export async function gmailNoticeIds(token, max, days = GMAIL_DAYS) {
  const ids = []
  let page = ''
  const q = buildGmailQuery(days)
  do {
    const query = new URLSearchParams({ q, maxResults: String(Math.min(100, max - ids.length)) })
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

/** Suelta el permiso cuando la persona decide desconectar su Gmail de Juntay. */
export async function gmailRevoke(token) {
  if (!token) return
  await fetch(`${OAUTH_URL}/revoke`, form({ token })).catch(() => {})
}
