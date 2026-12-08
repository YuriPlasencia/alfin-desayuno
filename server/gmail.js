import { buildDomainQueryChunks } from './peru-catalog.js'

/*
 * Lectura del Gmail de una persona con su permiso: en la app toca «Conectar mi Gmail», Google le
 * pide autorizar la lectura (gmail.readonly) y entrega al navegador una llave temporal (~1 hora).
 * Con esa llave el servidor busca avisos de pago recientes en dos frentes complementarios:
 * 1) Por remitente/dominio de todos los bancos, billeteras, pasarelas, apps (Uber, Rappi, Cabify…) y comercios del Perú.
 * 2) Por señales universales de moneda y comprobantes ("PEN", "S/", "US$", boletas, facturas, recibos, Yape, Plin),
 *    para captar también cualquier negocio local cuyo dominio aún no esté en el catálogo.
 */

const CLIENT_ID = String(process.env.GMAIL_CLIENT_ID || '').trim()
// Solo cambian en las pruebas, para apuntar a un servidor de mentira.
const API_URL = String(process.env.GMAIL_API_URL || 'https://gmail.googleapis.com').replace(/\/+$/, '')
const OAUTH_URL = String(process.env.GOOGLE_OAUTH_URL || 'https://oauth2.googleapis.com').replace(/\/+$/, '')

/** El cliente de Google para leer Gmail ('' si no está configurado: la app no ofrece conectarlo). */
export const GMAIL_CLIENT_ID = CLIENT_ID
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
/** Cuántos días hacia atrás se buscan avisos en cada sincronización: solo la última semana. */
export const GMAIL_DAYS = 7
const MAX_RAW_BYTES = 5_000_000 // un aviso de pago pesa poco; uno más grande no se baja completo
const TIMEOUT_MS = 20_000

const PAYMENT_TERMS = [
  '"PEN "',
  '"S/"',
  '"S/."',
  '"US$"',
  'yape',
  'yapeaste',
  'plin',
  'uber',
  'cabify',
  'rappi',
  'pedidosya',
  'culqi',
  'niubiz',
  'izipay',
  '"constancia de pago"',
  '"constancia de operación"',
  '"constancia de transferencia"',
  '"aviso de operación"',
  '"notificación de operación"',
  '"pago realizado"',
  '"pago exitoso"',
  '"pago confirmado"',
  '"operación realizada"',
  '"compra aprobada"',
  '"cargo realizado"',
  '"comprobante de pago"',
  '"boleta de venta"',
  '"boleta electrónica"',
  '"factura electrónica"',
  '"confirmación de compra"',
  '"confirmación de pedido"',
  '"Servicio de Notificaciones BCP"',
  '"Realizaste un consumo"',
  '"pedido de Google Play"',
  '"Google Play order"',
  '"Your receipt from"',
  '"Your invoice from"',
  '"Receipt from Anthropic"',
  '"Amazon.com order"',
  'vultr',
  'vercel',
  '"Render invoice"',
  '"enviaste un"',
  '"recibiste un"',
].join(' OR ')

export function buildGmailQuery(days = GMAIL_DAYS) {
  const safeDays = Math.max(1, Math.min(62, Math.round(Number(days) || GMAIL_DAYS)))
  return `newer_than:${safeDays}d -in:drafts -in:chats -in:trash -in:spam -in:sent -category:social -category:forums (${PAYMENT_TERMS})`
}

export function buildMerchantDomainQueries(days = GMAIL_DAYS) {
  const safeDays = Math.max(1, Math.min(62, Math.round(Number(days) || GMAIL_DAYS)))
  const base = `newer_than:${safeDays}d -in:drafts -in:chats -in:trash -in:spam -in:sent`
  return buildDomainQueryChunks(1350).map((chunk) => `${base} ${chunk}`)
}

export function buildAppsQuery(days = GMAIL_DAYS) {
  const safeDays = Math.max(1, Math.min(62, Math.round(Number(days) || GMAIL_DAYS)))
  return `newer_than:${safeDays}d -in:drafts -in:chats -in:trash -in:spam -in:sent (from:uber.com OR from:cabify.com OR from:didiglobal.com OR from:didi-rider.com OR from:rappi.com OR from:rappiglobal.com OR from:pedidosya.com OR "viaje con Uber" OR "pedido con Uber")`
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

/** Los avisos de pago recientes en ese Gmail para una consulta dada. */
export async function gmailNoticeIds(token, max, days = GMAIL_DAYS, customQuery = '') {
  const ids = []
  let page = ''
  const q = customQuery || buildGmailQuery(days)
  do {
    const query = new URLSearchParams({ q, maxResults: String(Math.min(100, max - ids.length)) })
    if (page) query.set('pageToken', page)
    const data = await gmail(token, `/messages?${query}`)
    for (const message of data.messages || []) ids.push(String(message.id))
    page = String(data.nextPageToken || '')
  } while (page && ids.length < max)
  return ids.slice(0, max)
}

/**
 * Combina la búsqueda directa por todos los bancos/billeteras/comercios peruanos conocidos
 * con la búsqueda universal de comprobantes y monedas (`PEN`, `S/`, `US$`), priorizando los
 * remitentes conocidos para que ningún boletín o publicidad los desplace del tope.
 */
export async function gmailCatalogAndPaymentIds(token, max = 800, days = GMAIL_DAYS) {
  const domainQueries = buildMerchantDomainQueries(days)
  const perDomainLimit = Math.min(400, max)
  const [domainLists, broadIds] = await Promise.all([
    Promise.all(domainQueries.map((q) => gmailNoticeIds(token, perDomainLimit, days, q))),
    gmailNoticeIds(token, max, days, buildGmailQuery(days)),
  ])
  const merged = new Set()
  for (const list of domainLists) {
    for (const id of list) {
      merged.add(id)
      if (merged.size >= max) return [...merged]
    }
  }
  for (const id of broadIds) {
    merged.add(id)
    if (merged.size >= max) break
  }
  return [...merged]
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
