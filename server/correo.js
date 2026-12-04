import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import PostalMime from 'postal-mime'
import { AI_ENABLED } from './ai.js'
import { nowIso } from './db.js'
import { saveInboxPhoto } from './fotos.js'
import { GMAIL_CLIENT_ID, GMAIL_DAYS, buildAppsQuery, gmailCatalogAndPaymentIds, gmailNoticeIds, gmailRaw, gmailRevoke, gmailTokenOk } from './gmail.js'
import { pdb } from './platform.js'
import { notifyUser } from './realtime.js'

/*
 * Correos por revisar y sincronización con Gmail:
 * 1) Reenvío 24/7 (<clave>@INBOUND_DOMAIN con Resend): lo que llega se lee y se anota solo en vivo.
 * 2) Sincronización con Gmail (gmail.js): con permiso gmail.readonly, busca avisos de pago recientes,
 *    descarga solo los que aún no vio y los anota al instante en Mis finanzas.
 */

const DOMAIN = String(process.env.INBOUND_DOMAIN || '').trim().toLowerCase().replace(/^@/, '')
const WEBHOOK_SECRET = String(process.env.RESEND_WEBHOOK_SECRET || '').trim()
const API_KEY = String(process.env.RESEND_API_KEY || '').trim()
// Solo cambia en las pruebas, para apuntar a un servidor de mentira.
const API_URL = String(process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/+$/, '')

/** ¿Está configurada la recepción de correos por reenvío (Resend)? */
export const MAIL_INBOX = Boolean(DOMAIN && WEBHOOK_SECRET && API_KEY)
/** ¿Se ofrece conectar Gmail para sincronizar avisos de pago? */
export const GMAIL_READ = Boolean(GMAIL_CLIENT_ID)
/** ¿Está activa alguna vía de correos de pagos? */
export const MAIL_ENABLED = MAIL_INBOX || GMAIL_READ

const MAX_MAILS = 60 // por persona, para que la lista no crezca sin fin
const MAX_AUTO_DAY = 60 // correos que se leen solos por persona en un día; el resto espera en la lista
// Lotes: varios avisos reenviados juntos como adjuntos (la importación de los últimos 2 meses) o traídos de Gmail.
const MAX_RAW_BYTES = 30_000_000 // un reenvío de Gmail llega hasta 25 MB
const MAX_BUNDLE = 800 // avisos que se toman de un lote
const MAX_BUNDLE_DAY = 3000 // lecturas con IA por persona en un día (los lectores locales no consumen tope)
const BUNDLE_DAYS = 70 // solo los últimos 2 meses (con margen): lo más antiguo no se lee
const BUNDLE_WORKERS = 4 // lecturas a la vez
const GMAIL_WORKERS = 6 // avisos de Gmail que se bajan a la vez
const MAX_GMAIL_DAY = 40 // sincronizaciones con correos nuevos por persona en un día
const STALLED_MS = 15 * 60_000 // un lote que no avanza en este tiempo se interrumpió (p. ej. el servidor se reinició)
const MAX_BODY = 45_000 // caracteres del texto que se guardan
const MAX_MAIL_PHOTOS = 3 // imágenes adjuntas que pasan a Mis fotos
const MAX_PHOTO_BYTES = 2_900_000 // lo que acepta la bandeja de fotos
const MIN_INLINE_BYTES = 25_000 // una imagen incrustada más chica suele ser un logo
const MAX_PDF_BYTES = 8_000_000
const TOLERANCE_S = 5 * 60 // antigüedad máxima de un aviso firmado

pdb.exec(`
  CREATE TABLE IF NOT EXISTS mail_boxes (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS inbox_mails (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    resend_id TEXT NOT NULL UNIQUE,
    sender TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    doc_name TEXT NOT NULL DEFAULT '',
    doc_data TEXT NOT NULL DEFAULT '',
    photos INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    finanzas_at TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS inbox_mails_user ON inbox_mails (user_id, id);
`)
function addColumns(table, columns) {
  for (const [column, definition] of columns) {
    if (!pdb.prepare(`PRAGMA table_info(${table})`).all().some((col) => col.name === column)) pdb.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`)
  }
}
addColumns('inbox_mails', [
  ['auto', "TEXT NOT NULL DEFAULT ''"],
  ['entry_id', 'INTEGER'],
  ['message_key', "TEXT NOT NULL DEFAULT ''"],
  ['bundle', "TEXT NOT NULL DEFAULT ''"],
  ['mail_date', "TEXT NOT NULL DEFAULT ''"],
])
addColumns('mail_boxes', [
  ['welcomed_at', "TEXT NOT NULL DEFAULT ''"],
  ['welcome_answer', "TEXT NOT NULL DEFAULT ''"],
  ['gmail_sync_at', "TEXT NOT NULL DEFAULT ''"],
  ['apps_rescanned_at', "TEXT NOT NULL DEFAULT ''"],
  ['catalog_v2_at', "TEXT NOT NULL DEFAULT ''"],
  ['catalog_v3_at', "TEXT NOT NULL DEFAULT ''"],
  ['catalog_v4_at', "TEXT NOT NULL DEFAULT ''"],
])
pdb.exec(`
  -- Avisos ya leídos, por su Message-ID (id:...) o ID de Gmail (g:...): no se anotan dos veces.
  CREATE TABLE IF NOT EXISTS mail_seen (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_key TEXT NOT NULL,
    via TEXT NOT NULL DEFAULT 'correo',
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, message_key)
  );
`)
addColumns('mail_seen', [['result', "TEXT NOT NULL DEFAULT ''"]])

// ---------- la dirección de cada persona ----------

// Sin 0, 1, i, l ni o: la dirección se puede dictar o copiar a mano sin confundirse.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const newToken = () => Array.from(crypto.randomBytes(14), (byte) => ALPHABET[byte % ALPHABET.length]).join('')
const addressOf = (token) => (DOMAIN ? `${token}@${DOMAIN}` : '')

/** La casilla de la persona; la crea la primera vez. */
function boxOf(userId) {
  const row = pdb.prepare('SELECT token FROM mail_boxes WHERE user_id = ?').get(userId)
  if (row) return row.token
  const token = newToken()
  pdb.prepare('INSERT INTO mail_boxes (user_id, token, created_at) VALUES (?, ?, ?)').run(userId, token, nowIso())
  return token
}

/** La clave de una dirección de este dominio ('' si es de otro). Acepta «Nombre <clave@dominio>». */
function tokenOf(recipient) {
  if (!DOMAIN) return ''
  const address = (/<([^>]+)>/.exec(String(recipient || ''))?.[1] || String(recipient || '')).trim().toLowerCase()
  const at = address.lastIndexOf('@')
  if (at < 1 || address.slice(at + 1) !== DOMAIN) return ''
  return address.slice(0, at).split('+')[0]
}

// ---------- firma del aviso (Svix) ----------

/**
 * Comprueba la firma del aviso: HMAC-SHA256 de «id.fecha.cuerpo» con la clave que va después
 * de «whsec_» (en base64). La cabecera trae una o más firmas «v1,<base64>» separadas por espacios.
 */
export function validSignature({ id, timestamp, signature, body, secret = WEBHOOK_SECRET, now = Date.now() }) {
  if (!id || !timestamp || !signature || !secret || !body) return false
  const seconds = Number(timestamp)
  if (!Number.isFinite(seconds) || Math.abs(now / 1000 - seconds) > TOLERANCE_S) return false
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  const expected = crypto.createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest()
  return String(signature)
    .split(' ')
    .some((part) => {
      const [version, value] = part.split(',')
      if (version !== 'v1' || !value) return false
      const given = Buffer.from(value, 'base64')
      return given.length === expected.length && crypto.timingSafeEqual(given, expected)
    })
}

// ---------- del HTML al texto ----------

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', iexcl: '¡', iquest: '¿',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
}
const fromCode = (code, fallback) => {
  try {
    return String.fromCodePoint(code)
  } catch {
    return fallback
  }
}

/** El texto de un correo en HTML: sin etiquetas ni estilos/vectores y sin ruido de URLs de seguimiento. */
export function htmlToText(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head|title|svg|xml)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*["']?(https?:[^"'\s>]+)[^>]*>([\s\S]*?)<\/a>/gi, (_all, href, label) => {
      const text = label.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      if (text) return text
      return href.length <= 120 ? href : ' '
    })
    .replace(/<(?:br|\/p|\/div|\/tr|\/h[1-6]|\/li|\/table|\/section|\/article)\b[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (all, code) => fromCode(Number(code), all))
    .replace(/&#x([0-9a-f]+);/gi, (all, code) => fromCode(parseInt(code, 16), all))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? all)
    .replace(/[ \t\u00a0\u200b\u200c\ufeff]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------- Resend ----------

async function resend(path) {
  const response = await fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${API_KEY}` }, signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`Resend respondió ${response.status}`)
  return response.json()
}

const DOWNLOADABLE = API_URL.startsWith('https://') ? /^https:\/\//i : /^https?:\/\//i

/** El contenido de un adjunto, o null si no se pudo bajar o pesa más de lo permitido. */
async function download(url, maxBytes) {
  if (!DOWNLOADABLE.test(String(url || ''))) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok || Number(response.headers.get('content-length') || 0) > maxBytes) return null
    const bytes = Buffer.from(await response.arrayBuffer())
    return bytes.length && bytes.length <= maxBytes ? bytes : null
  } catch {
    return null
  }
}

// ---------- lotes: varios avisos reenviados juntos como adjuntos ----------

/** La clave de un aviso: su Message-ID o, si no trae, una huella de remitente, asunto, fecha y texto. */
export function messageKey({ messageId, sender, subject, date, body }) {
  const id = String(messageId || '').trim().toLowerCase().replace(/^<|>$/g, '')
  if (id) return `id:${id.slice(0, 300)}`
  return `h:${crypto.createHash('sha256').update(`${sender}\n${subject}\n${date}\n${String(body).slice(0, 500)}`).digest('hex')}`
}

/** Limpia enlaces de seguimiento en texto plano (como los de Uber/SendGrid, que comen miles de caracteres antes del monto). */
export function cleanPlainText(text) {
  return String(text || '')
    .replace(/\[\s*https?:\/\/\S{60,}\s*\]/gi, ' ')
    .replace(/\(\s*https?:\/\/\S{60,}\s*\)/gi, ' ')
    .replace(/\bhttps?:\/\/\S{90,}/gi, ' ')
    .replace(/[ \t\u00a0\u200b\u200c\ufeff]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Elige el mejor cuerpo entre texto plano y HTML: muchos recibos de apps (Uber, Rappi, Cabify)
 * traen un texto plano corto o sin moneda explícita (p. ej. solo calificación «4.95») mientras el
 * recibo real con «Total PEN 12.90» o «S/» va en HTML.
 */
export function bestMailBody(textPart, htmlPart) {
  const plain = cleanPlainText(textPart)
  const fromHtml = htmlPart ? htmlToText(htmlPart) : ''
  if (!plain) return fromHtml.slice(0, MAX_BODY)
  if (!fromHtml) return plain.slice(0, MAX_BODY)
  const hasExplicitMoney = (s) => /(?:S\/\.?|PEN|USD|US\$)\s*\d|\b(?:total|amount\s+paid|order\s+total)\b[\s\S]{0,45}\$?\s*\d+[.,]\d{2}/i.test(s)
  const hasTotalWithCurrency = (s) => /\b(?:total|amount\s+paid|order\s+total)\b[\s\S]{0,45}(?:S\/\.?|PEN|USD|US\$|\$)\s*\d/i.test(s)
  if (!hasExplicitMoney(plain) && hasExplicitMoney(fromHtml)) return fromHtml.slice(0, MAX_BODY)
  if (!hasTotalWithCurrency(plain) && hasTotalWithCurrency(fromHtml)) return fromHtml.slice(0, MAX_BODY)
  if (plain.length < 280 && fromHtml.length > plain.length * 1.6) return fromHtml.slice(0, MAX_BODY)
  return plain.slice(0, MAX_BODY)
}

const oneLine = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max)
const senderOf = (from) => (from?.address ? (from.name ? `${from.name} <${from.address}>` : from.address) : oneLine(from?.name, 200))

const here = path.dirname(fileURLToPath(import.meta.url))
const PDF_FONTS_URL = `${pathToFileURL(path.join(here, '..', 'node_modules', 'pdfjs-dist', 'standard_fonts')).href}/`
const PDF_CMAPS_URL = `${pathToFileURL(path.join(here, '..', 'node_modules', 'pdfjs-dist', 'cmaps')).href}/`
let pdfjsPromise = null
export async function extractPdfBufferText(bytes) {
  let loadingTask = null
  try {
    pdfjsPromise ??= import('pdfjs-dist/legacy/build/pdf.mjs')
    const pdfjs = await pdfjsPromise
    const raw = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(Buffer.from(bytes))
    if (!raw.length || raw.length > 4_500_000) return ''
    loadingTask = pdfjs.getDocument({
      data: raw,
      standardFontDataUrl: PDF_FONTS_URL,
      cMapUrl: PDF_CMAPS_URL,
      cMapPacked: true,
      useSystemFonts: true,
      isEvalSupported: false,
      verbosity: 0,
    })
    const doc = await loadingTask.promise
    const pages = Math.min(doc.numPages, 3)
    const lines = []
    for (let p = 1; p <= pages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      let lastY = null
      let line = ''
      for (const item of content.items) {
        if (!('str' in item) || !item.str) continue
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
          if (line.trim()) lines.push(line.trim())
          line = item.str
        } else {
          line += (line && !line.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str
        }
        if (y !== null) lastY = y
      }
      if (line.trim()) lines.push(line.trim())
    }
    try {
      await doc.cleanup?.()
      await loadingTask.destroy?.()
    } catch {
      /* ya tenemos el texto */
    }
    return lines.join('\n').slice(0, 12_000)
  } catch {
    try {
      await loadingTask?.destroy?.()
    } catch {}
    return ''
  }
}

function extractSunatXmlSummary(bytes) {
  try {
    const xml = Buffer.from(bytes).toString('utf8').slice(0, 250_000)
    if (!/<(?:Invoice|CreditNote|Boleta)/i.test(xml) && !/PayableAmount/i.test(xml)) return ''
    const payable = /<(?:\w+:)?PayableAmount[^>]*currencyID=["']([A-Z]{3})["'][^>]*>([\d.,]+)</i.exec(xml)
    if (!payable) return ''
    const supplier = /<(?:\w+:)?AccountingSupplierParty[\s\S]{0,1500}?<(?:\w+:)?RegistrationName[^>]*>(?:<!\[CDATA\[)?([^<\]]+)/i.exec(xml)?.[1]?.trim() || ''
    const issueDate = /<(?:\w+:)?IssueDate[^>]*>(\d{4}-\d{2}-\d{2})</i.exec(xml)?.[1] || ''
    const [yyyy, mm, dd] = issueDate ? issueDate.split('-') : []
    return [supplier ? `Comercio: ${supplier}` : '', dd ? `Fecha: ${dd}/${mm}/${yyyy}` : '', `Total: ${payable[1]} ${payable[2]}`].filter(Boolean).join('\n')
  } catch {
    return ''
  }
}

async function supplementAttachments(baseBody, attachments = []) {
  if (!Array.isArray(attachments) || !attachments.length) return baseBody
  const hasClearAmount = /(?:S\/\.?|PEN|USD|US\$|\$)\s*\d+[.,]\d{2}/i.test(baseBody)
  const extras = []
  for (const att of attachments.slice(0, 4)) {
    const name = String(att?.filename || '')
    const mime = String(att?.mimeType || '').toLowerCase()
    if (!att?.content) continue
    if (mime.includes('xml') || /\.xml$/i.test(name)) {
      const xmlSummary = extractSunatXmlSummary(att.content)
      if (xmlSummary) extras.push(xmlSummary)
    } else if ((!hasClearAmount || baseBody.length < 500) && (mime === 'application/pdf' || /\.pdf$/i.test(name))) {
      const pdfText = await extractPdfBufferText(att.content)
      if (pdfText) extras.push(pdfText)
    }
  }
  if (!extras.length) return baseBody
  return `${baseBody}\n\n${extras.join('\n\n')}`.trim().slice(0, MAX_BODY)
}

/** Un aviso completo (como va adjunto en un lote o como lo entrega Gmail): lo que se lee de él y su clave. */
async function noticeOf(raw) {
  const inner = await PostalMime.parse(raw, { maxRfc822NestingDepth: 0 })
  const date = Date.parse(inner.date || '')
  const initialBody = bestMailBody(inner.text, inner.html)
  const body = await supplementAttachments(initialBody, inner.attachments)
  const item = {
    sender: senderOf(inner.from),
    subject: oneLine(inner.subject, 200),
    date: Number.isFinite(date) ? new Date(date).toISOString() : '',
    body,
  }
  return { ...item, key: messageKey({ ...item, messageId: inner.messageId }) }
}

/**
 * Los avisos que trae un reenvío de varios correos a la vez (Gmail y Outlook los mandan como
 * adjuntos message/rfc822).
 */
export async function bundleOf(mail) {
  if (!mail?.raw?.download_url) return null
  const raw = await download(mail.raw.download_url, MAX_RAW_BYTES)
  if (!raw) return null
  let parsed
  try {
    parsed = await PostalMime.parse(raw, { forceRfc822Attachments: true, maxPartCount: 5000 })
  } catch {
    return null
  }
  const parts = parsed.attachments.filter((part) => part.mimeType === 'message/rfc822' || /\.eml$/i.test(String(part.filename || '')))
  if (!parts.length) return null
  const items = []
  for (const part of parts.slice(0, MAX_BUNDLE)) {
    try {
      items.push(await noticeOf(part.content))
    } catch {
      items.push(null)
    }
  }
  return { items, extra: Math.max(0, parts.length - MAX_BUNDLE) }
}

const IMAGE = /^image\/(?:jpeg|png|webp)$/
const mimeOf = (file) => String(file?.content_type || '').toLowerCase().split(';')[0].trim().replace('image/jpg', 'image/jpeg')

/**
 * Recibe un correo: busca de quién es la dirección, pide el contenido a Resend y lo guarda.
 */
async function receive(data) {
  const recipients = [data.received_for, data.to, data.cc, data.bcc].flat().filter(Boolean)
  const box = recipients
    .map(tokenOf)
    .filter(Boolean)
    .map((token) => pdb.prepare('SELECT user_id FROM mail_boxes WHERE token = ?').get(token))
    .find(Boolean)
  if (!box) return { note: 'sin destinatario conocido' }
  const userId = box.user_id
  const resendId = String(data.email_id)
  if (pdb.prepare('SELECT 1 FROM inbox_mails WHERE resend_id = ?').get(resendId)) return { note: 'repetido' }
  if (!makeRoom(userId)) return { note: 'lista llena' }

  const mail = await resend(`/emails/receiving/${encodeURIComponent(resendId)}`)
  const body = bestMailBody(mail.text, mail.html)
  const sender = String(mail.headers?.from || mail.from || data.from || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const subject = String(mail.subject || data.subject || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const rawDate = Date.parse(String(mail.headers?.date || mail.created_at || data.created_at || ''))
  const mailDate = Number.isFinite(rawDate) ? new Date(rawDate).toISOString() : nowIso()
  const key = messageKey({ messageId: mail.message_id, sender, subject, date: mail.created_at || '', body })

  const bundle = await bundleOf(mail).catch(() => null)
  if (bundle) {
    const stats = JSON.stringify({ ...emptyStats(bundle.items.length + bundle.extra), over: bundle.extra })
    try {
      const id = Number(
        pdb
          .prepare("INSERT INTO inbox_mails (user_id, resend_id, sender, subject, body, auto, bundle, created_at) VALUES (?, ?, ?, ?, ?, 'lote', ?, ?)")
          .run(userId, resendId, sender, subject, body, stats, nowIso()).lastInsertRowid,
      )
      notifyUser(userId, 'correo')
      return { note: `lote de ${bundle.items.length + bundle.extra} correos`, id, items: bundle.items, userId }
    } catch {
      return { note: 'repetido' }
    }
  }

  const listed = (mail.attachments || data.attachments || []).length
    ? (await resend(`/emails/receiving/${encodeURIComponent(resendId)}/attachments?limit=20`)).data || []
    : []
  const images = []
  let pdf = null
  let pdfBytes = null
  for (const file of listed) {
    const mime = mimeOf(file)
    if (IMAGE.test(mime) && images.length < MAX_MAIL_PHOTOS) {
      if (file.content_disposition === 'inline' && Number(file.size || 0) < MIN_INLINE_BYTES) continue
      const bytes = await download(file.download_url, MAX_PHOTO_BYTES)
      if (bytes) images.push(`data:${mime};base64,${bytes.toString('base64')}`)
    } else if (mime === 'application/pdf' && !pdf) {
      const bytes = await download(file.download_url, MAX_PDF_BYTES)
      if (bytes) {
        pdfBytes = bytes
        pdf = { name: String(file.filename || 'adjunto.pdf').slice(0, 120), data: `data:application/pdf;base64,${bytes.toString('base64')}` }
      }
    }
  }
  const finalBody = pdfBytes
    ? await supplementAttachments(body, [{ filename: pdf?.name || 'adjunto.pdf', mimeType: 'application/pdf', content: pdfBytes }])
    : body

  let id
  try {
    id = Number(
      pdb
        .prepare('INSERT INTO inbox_mails (user_id, resend_id, sender, subject, body, doc_name, doc_data, message_key, mail_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(userId, resendId, sender, subject, finalBody, pdf?.name || '', pdf?.data || '', key, mailDate, nowIso()).lastInsertRowid,
    )
  } catch {
    return { note: 'repetido' }
  }
  const photos = images.filter((image) => saveInboxPhoto(userId, image, mailDate).id).length
  if (photos) {
    pdb.prepare('UPDATE inbox_mails SET photos = ? WHERE id = ?').run(photos, id)
    notifyUser(userId, 'fotos')
  }
  notifyUser(userId, 'correo')
  return { note: `guardado (${photos} fotos${pdf ? ', 1 PDF' : ''})`, id, userId }
}

/**
 * Hace sitio para un correo nuevo.
 */
function makeRoom(userId) {
  if (pdb.prepare('SELECT COUNT(*) AS n FROM inbox_mails WHERE user_id = ?').get(userId).n < MAX_MAILS) return true
  const old = pdb.prepare("SELECT id FROM inbox_mails WHERE user_id = ? AND (finanzas_at != '' OR auto IN ('sin pago', 'propia')) ORDER BY id LIMIT 1").get(userId)
  if (!old) return false
  pdb.prepare('DELETE FROM inbox_mails WHERE id = ?').run(old.id)
  return true
}

/**
 * Lee solo un correo recién guardado y lo anota en Mis finanzas.
 */
async function annotate(id, onMail) {
  const row = pdb.prepare('SELECT * FROM inbox_mails WHERE id = ?').get(id)
  if (!row || row.doc_name || gmailConfirm(row)) return 'espera a la persona'
  const since = new Date(Date.now() - 86_400_000).toISOString()
  if (pdb.prepare('SELECT COUNT(*) AS n FROM inbox_mails WHERE user_id = ? AND created_at >= ?').get(row.user_id, since).n > MAX_AUTO_DAY) return 'tope del día'
  const user = pdb.prepare('SELECT id, name, email FROM users WHERE id = ?').get(row.user_id)
  if (!user) return 'sin cuenta'
  const { state, entryId } = await onMail(user, {
    id: row.id,
    sender: row.sender,
    subject: row.subject,
    body: row.body,
    created_at: row.mail_date || row.created_at,
  })
  if (!state) return 'sin lectura'
  const inFinanzas = state === 'anotado' || state === 'unido'
  pdb
    .prepare('UPDATE inbox_mails SET auto = ?, entry_id = ?, finanzas_at = CASE WHEN ? THEN ? ELSE finanzas_at END WHERE id = ?')
    .run(state, entryId, inFinanzas ? 1 : 0, nowIso(), row.id)
  if (row.message_key) pdb.prepare("INSERT OR IGNORE INTO mail_seen (user_id, message_key, via, created_at) VALUES (?, ?, 'correo', ?)").run(row.user_id, row.message_key, nowIso())
  notifyUser(row.user_id, 'correo')
  if (inFinanzas) notifyUser(row.user_id, 'finanzas')
  return state
}

// own: transferencias a una cuenta que la persona marcó como suya (no son gastos y no se anotan).
const emptyStats = (total) => ({ total, done: 0, added: 0, merged: 0, none: 0, own: 0, failed: 0, repeated: 0, old: 0, over: 0, finished: false, updated_at: nowIso() })

/**
 * Lee uno por uno los avisos de un lote y anota cada pago en Mis finanzas.
 */
async function processBundle(id, items, onMail) {
  const row = pdb.prepare('SELECT * FROM inbox_mails WHERE id = ?').get(id)
  const user = row && pdb.prepare('SELECT id, name, email FROM users WHERE id = ?').get(row.user_id)
  if (!user) return 'sin cuenta'
  const stats = { ...emptyStats(0), ...JSON.parse(row.bundle || '{}') }
  let lastPush = 0
  const save = (force = false) => {
    stats.updated_at = nowIso()
    pdb.prepare('UPDATE inbox_mails SET bundle = ? WHERE id = ?').run(JSON.stringify(stats), id)
    const now = Date.now()
    if (force || now - lastPush >= 1200) {
      lastPush = now
      notifyUser(user.id, 'correo')
    }
  }
  const since = new Date(Date.now() - 86_400_000).toISOString()
  let quota = MAX_BUNDLE_DAY - pdb.prepare("SELECT COUNT(*) AS n FROM mail_seen WHERE user_id = ? AND via = 'lote' AND result IN ('anotado', 'unido') AND created_at >= ?").get(user.id, since).n
  const cutoff = Date.now() - BUNDLE_DAYS * 86_400_000
  const taken = new Set()
  const queue = [...items]
  const markSeen = (key, result = '') => {
    if (!key) return
    pdb
      .prepare(
        `INSERT INTO mail_seen (user_id, message_key, via, result, created_at) VALUES (?, ?, 'lote', ?, ?)
         ON CONFLICT (user_id, message_key) DO UPDATE SET result = CASE WHEN excluded.result != '' THEN excluded.result ELSE mail_seen.result END`,
      )
      .run(user.id, key, result, nowIso())
  }

  const arrivedAlone = (item) => {
    const cleanSub = stripFwd(item.subject)
    const cleanBody = item.body.replace(FORWARD_NOISE, ' ').replace(/\s+/g, ' ').trim()
    if (!cleanBody) return false
    const snippet = cleanBody.slice(0, 140)
    const singles = pdb.prepare("SELECT subject, body FROM inbox_mails WHERE user_id = ? AND bundle = '' AND auto IN ('anotado', 'unido')").all(user.id)
    return singles.some((s) => stripFwd(s.subject) === cleanSub && s.body.replace(FORWARD_NOISE, ' ').replace(/\s+/g, ' ').includes(snippet))
  }
  const one = async (item) => {
    if (!item) return void (stats.failed += 1)
    const seenRow = pdb.prepare('SELECT result FROM mail_seen WHERE user_id = ? AND message_key = ?').get(user.id, item.key)
    const alreadyResolved = seenRow && (item.bypassSeen ? ['anotado', 'unido', 'propia'].includes(seenRow.result) : true)
    if (taken.has(item.key) || alreadyResolved || arrivedAlone(item)) {
      markSeen(item.gmailKey, seenRow?.result || '')
      return void (stats.repeated += 1)
    }
    taken.add(item.key)
    if (item.date && Date.parse(item.date) < cutoff) {
      markSeen(item.gmailKey, 'antiguo')
      return void (stats.old += 1)
    }
    if (quota <= 0) return void (stats.over += 1)
    const { state, usedAi } = await onMail(user, { id, fromBundle: true, sender: item.sender, subject: item.subject, body: item.body, created_at: item.date || row.created_at }).catch(() => ({
      state: '',
      usedAi: false,
    }))
    if (usedAi) quota -= 1
    if (state === 'anotado') stats.added += 1
    else if (state === 'unido') stats.merged += 1
    else if (state === 'sin pago') stats.none += 1
    else if (state === 'propia') stats.own += 1
    else stats.failed += 1
    // Solo lo que se pudo leer queda como visto: si falló, volver a sincronizar lo intenta de nuevo.
    if (state) {
      markSeen(item.key, state)
      markSeen(item.gmailKey, state)
    }
  }
  const worker = async () => {
    while (queue.length) {
      await one(queue.shift())
      stats.done += 1
      save()
    }
  }
  try {
    await Promise.all(Array.from({ length: BUNDLE_WORKERS }, worker))
  } finally {
    stats.done = stats.total
    stats.finished = true
    pdb.prepare('UPDATE inbox_mails SET finanzas_at = ? WHERE id = ?').run(nowIso(), id)
    save(true)
    if (stats.added || stats.merged) notifyUser(user.id, 'finanzas')
  }
  return `lote: ${stats.added} anotados, ${stats.merged} unidos, ${stats.none} sin pago, ${stats.repeated} repetidos, ${stats.old} antiguos, ${stats.failed} fallidos, ${stats.over} sobre el tope`
}

// ---------- lectura del Gmail con permiso ----------

/** ¿Hay una lectura de Gmail en curso para esta persona? */
const gmailRunning = (userId) =>
  pdb
    .prepare("SELECT bundle FROM inbox_mails WHERE user_id = ? AND resend_id LIKE 'gmail:%' ORDER BY id DESC LIMIT 5")
    .all(userId)
    .some((row) => {
      const state = bundleState(row.bundle)
      return state && !state.finished && !state.stalled
    })

/**
 * Baja solo los avisos de pago nuevos del Gmail de la persona y los anota como un lote.
 * El texto de cada aviso solo pasa por la memoria; la llave no se guarda en la base.
 */
async function readGmail(token, id, ids, onMail, bypassSet = new Set()) {
  const items = []
  const queue = [...ids]
  const worker = async () => {
    while (queue.length) {
      const messageId = queue.shift()
      try {
        const raw = await gmailRaw(token, messageId)
        const notice = raw ? await noticeOf(raw) : null
        items.push(notice ? { ...notice, gmailKey: `g:${messageId}`, bypassSeen: bypassSet.has(messageId) } : null)
      } catch {
        items.push(null)
      }
    }
  }
  await Promise.all(Array.from({ length: GMAIL_WORKERS }, worker))
  return processBundle(id, items, onMail)
}

// ---------- API ----------

const FORWARD_NOISE = /^(?:-{2,}\s*(?:forwarded message|mensaje reenviado)\s*-{2,}|(?:de|from|date|fecha|subject|asunto|to|para|enviado el|sent)\s*:.*)$/gim
const stripFwd = (s) => String(s || '').replace(/^(?:\s*(?:fwd?|rv|re|reenv)\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim().toLowerCase()

export function gmailConfirm({ sender, subject, body }) {
  if (!/forwarding-noreply@google\.com/i.test(String(sender || ''))) return null
  const code =
    /\(#\s*(\d{6,12})\s*\)/.exec(String(subject || ''))?.[1] ||
    /(?:confirmation code|c[oó]digo de confirmaci[oó]n)\s*:?\s*(\d{6,12})/i.exec(String(body || ''))?.[1]
  if (!code) return null
  const account = /([^\s<>()«»"':,]+@[^\s<>()«»"':,]+\.[a-z]{2,})\s*$/i.exec(String(subject || '').trim())?.[1] || ''
  return { code, account: account.toLowerCase().slice(0, 120) }
}

const publicRow = (row) => ({
  id: row.id,
  sender: row.sender,
  subject: row.subject,
  confirm: gmailConfirm(row),
  auto: row.auto,
  entry: row.entry_kind ? { id: row.entry_id, kind: row.entry_kind, date: row.entry_date, amount: row.entry_amount, merchant: row.entry_merchant, account: row.entry_account } : null,
  preview: row.body.replace(FORWARD_NOISE, ' ').replace(/\s+/g, ' ').trim().slice(0, 140),
  created_at: row.created_at,
  finanzas_at: row.finanzas_at,
  has_doc: Boolean(row.doc_name),
  photos: row.photos,
  bundle: bundleState(row.bundle),
})

function bundleState(json) {
  if (!json) return null
  try {
    const stats = JSON.parse(json)
    const stalled = !stats.finished && Date.now() - Date.parse(stats.updated_at || 0) > STALLED_MS
    return { ...stats, stalled }
  } catch {
    return null
  }
}

const ENTRY = `e.kind AS entry_kind, e.date AS entry_date, e.amount AS entry_amount, e.merchant AS entry_merchant, e.account AS entry_account
  FROM inbox_mails m LEFT JOIN fin_entries e ON e.id = m.entry_id AND e.user_id = m.user_id`
const LIST = `SELECT m.id, m.sender, m.subject, substr(m.body, 1, 400) AS body, m.doc_name, m.photos, m.created_at, m.finanzas_at, m.auto, m.entry_id, m.bundle, ${ENTRY}`
const ownMail = (userId, id) => pdb.prepare(`SELECT m.*, ${ENTRY} WHERE m.id = ? AND m.user_id = ?`).get(Number(id), userId)

/** Un correo de la persona, para leerlo en Mis finanzas (null si no es suyo). */
export function mailFor(userId, id) {
  const row = ownMail(userId, id)
  return row ? { sender: row.sender, subject: row.subject, body: row.body, created_at: row.mail_date || row.created_at } : null
}

const safeFilename = (name) => String(name || 'adjunto.pdf').replace(/[^\w.\- ]+/g, '_').slice(0, 80) || 'adjunto.pdf'

export function mountCorreo(app, { requireUser, onMail }) {
  // El aviso de Resend. Llega sin sesión: lo único que lo autoriza es la firma Svix.
  app.post('/api/correo/entrante', async (req, res) => {
    if (!MAIL_INBOX) return res.status(404).end()
    const signed = validSignature({ id: req.get('svix-id'), timestamp: req.get('svix-timestamp'), signature: req.get('svix-signature'), body: req.rawBody })
    if (!signed) return res.status(401).json({ error: 'Firma no válida' })
    const event = req.body
    if (event?.type !== 'email.received' || !event.data?.email_id) return res.json({ ok: true })
    try {
      const { note, id, items } = await receive(event.data)
      console.log(`[correo] ${note}`)
      res.json({ ok: true })
      if (id && onMail) {
        const reading = items ? processBundle(id, items, onMail) : annotate(id, onMail)
        reading
          .then((result) => console.log(`[correo] ${id}: ${result}`))
          .catch((err) => console.error('[correo] no se pudo anotar solo:', err?.message || err))
      }
    } catch (err) {
      console.error('[correo] no se pudo recibir:', err?.message || err)
      res.status(500).json({ error: 'No se pudo recibir el correo' })
    }
  })

  app.get('/api/correo', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (!MAIL_ENABLED) return res.json({ enabled: false, auto: false, forwarding: false, address: '', mails: [], max: MAX_MAILS })
    const rows = pdb.prepare(`${LIST} WHERE m.user_id = ? ORDER BY m.id DESC`).all(req.user.id)
    const auto = Boolean(onMail)
    const token = boxOf(req.user.id)
    const address = MAIL_INBOX ? addressOf(token) : ''
    const box = pdb
      .prepare('SELECT welcomed_at, welcome_answer, gmail_sync_at, apps_rescanned_at, catalog_v2_at, catalog_v3_at, catalog_v4_at FROM mail_boxes WHERE user_id = ?')
      .get(req.user.id)
    // ¿Ya llegó al menos un pago reenviado automáticamente (no el código de Gmail ni una lectura de Gmail)?
    const lastInbound = pdb
      .prepare("SELECT MAX(created_at) AS at FROM inbox_mails WHERE user_id = ? AND resend_id NOT LIKE 'gmail:%' AND sender NOT LIKE '%forwarding-noreply@google.com%'")
      .get(req.user.id)?.at || ''
    const gmail = auto && GMAIL_READ ? GMAIL_CLIENT_ID : ''
    res.json({
      enabled: true,
      auto,
      ai: AI_ENABLED,
      forwarding: MAIL_INBOX,
      forwarding_active: Boolean(lastInbound),
      last_inbound_at: lastInbound,
      address,
      mails: rows.map(publicRow),
      max: MAX_MAILS,
      welcome: auto && !box?.welcomed_at,
      welcome_answer: box?.welcome_answer || '',
      gmail,
      gmail_days: GMAIL_DAYS,
      gmail_sync_at: box?.gmail_sync_at || '',
      apps_rescanned: Boolean(box?.catalog_v4_at),
    })
  })

  // Sincroniza el Gmail de la persona (inicial de 62 días o incremental) usando el catálogo de comercios y bancos del Perú.
  app.post('/api/correo/gmail', requireUser, async (req, res) => {
    if (!GMAIL_READ || !onMail) return res.status(404).json({ error: 'La lectura de Gmail no está activa' })
    const token = String(req.body?.access_token || '')
    if (gmailRunning(req.user.id)) return res.status(409).json({ error: 'Ya se está sincronizando tu Gmail. Espera unos segundos.' })
    const since = new Date(Date.now() - 86_400_000).toISOString()
    if (pdb.prepare("SELECT COUNT(*) AS n FROM inbox_mails WHERE user_id = ? AND resend_id LIKE 'gmail:%' AND created_at >= ?").get(req.user.id, since).n >= MAX_GMAIL_DAY) {
      return res.status(429).json({ error: 'Ya sincronizaste muchos lotes de Gmail hoy. Vuelve a intentarlo más tarde.' })
    }
    if (!(await gmailTokenOk(token))) return res.status(401).json({ error: 'El permiso de Google venció o no es válido. Vuelve a conectar tu Gmail.' })

    boxOf(req.user.id)
    const box = pdb.prepare('SELECT catalog_v4_at FROM mail_boxes WHERE user_id = ?').get(req.user.id)
    const needRecovery = !box?.catalog_v4_at || req.body?.force === true
    const days = Math.max(1, Math.min(62, Math.round(Number(req.body?.days) || GMAIL_DAYS)))

    let combined
    let appIds = []
    try {
      const [catalogIds, extraApps] = await Promise.all([
        gmailCatalogAndPaymentIds(token, MAX_BUNDLE, needRecovery ? GMAIL_DAYS : days),
        needRecovery ? gmailNoticeIds(token, 250, GMAIL_DAYS, buildAppsQuery(GMAIL_DAYS)) : Promise.resolve([]),
      ])
      appIds = extraApps
      combined = [...new Set([...appIds, ...catalogIds])]
    } catch (err) {
      console.error('[correo] no se pudo buscar en Gmail:', err?.message || err)
      return res.status(502).json({ error: 'No se pudo leer tu Gmail. Vuelve a intentarlo en un momento.' })
    }

    const seenStmt = pdb.prepare('SELECT result FROM mail_seen WHERE user_id = ? AND message_key = ?')
    const bypassSet = new Set()
    const ids = combined.filter((gid) => {
      const seen = seenStmt.get(req.user.id, `g:${gid}`)
      if (!seen) return true
      if (needRecovery && !['anotado', 'unido', 'propia'].includes(seen.result)) {
        bypassSet.add(gid)
        return true
      }
      return false
    })
    const syncedAt = nowIso()
    pdb.prepare('UPDATE mail_boxes SET gmail_sync_at = ? WHERE user_id = ?').run(syncedAt, req.user.id)
    notifyUser(req.user.id, 'correo')

    if (!ids.length) {
      if (needRecovery) {
        pdb.prepare('UPDATE mail_boxes SET catalog_v4_at = ?, catalog_v3_at = ?, catalog_v2_at = ?, apps_rescanned_at = ? WHERE user_id = ?').run(syncedAt, syncedAt, syncedAt, syncedAt, req.user.id)
      }
      return res.json({ id: null, total: 0, checked: combined.length, up_to_date: true, gmail_sync_at: syncedAt })
    }
    if (!makeRoom(req.user.id)) {
      return res.status(409).json({ error: 'Tu lista de correos está llena. Quita algunos y vuelve a intentarlo.' })
    }
    const label = days < GMAIL_DAYS && !needRecovery ? `Sincronización de Gmail (${ids.length === 1 ? '1 aviso nuevo' : `${ids.length} avisos nuevos`})` : `Avisos de pago de los últimos ${GMAIL_DAYS} días`
    const stats = JSON.stringify({ ...emptyStats(ids.length), source: 'gmail' })
    const id = Number(
      pdb
        .prepare("INSERT INTO inbox_mails (user_id, resend_id, sender, subject, body, auto, bundle, created_at) VALUES (?, ?, 'Tu Gmail', ?, '', 'lote', ?, ?)")
        .run(req.user.id, `gmail:${crypto.randomUUID()}`, label, stats, syncedAt).lastInsertRowid,
    )
    notifyUser(req.user.id, 'correo')
    res.status(202).json({ id, total: ids.length, checked: combined.length, up_to_date: false, gmail_sync_at: syncedAt })
    const userId = req.user.id
    readGmail(token, id, ids, onMail, bypassSet)
      .then((result) => {
        console.log(`[correo] Gmail ${id}: ${result}`)
        if (needRecovery) {
          const finishedBundle = bundleState(pdb.prepare('SELECT bundle FROM inbox_mails WHERE id = ?').get(id)?.bundle)
          if (finishedBundle && !finishedBundle.over && !finishedBundle.failed) {
            const doneAt = nowIso()
            pdb.prepare('UPDATE mail_boxes SET catalog_v4_at = ?, catalog_v3_at = ?, catalog_v2_at = ?, apps_rescanned_at = ? WHERE user_id = ?').run(doneAt, doneAt, doneAt, doneAt, userId)
            notifyUser(userId, 'correo')
          }
        }
      })
      .catch((err) => console.error('[correo] no se pudo leer el Gmail:', err?.message || err))
  })

  // Desconecta el Gmail de la persona: revoca la llave en Google (si la envía) y borra la marca de conexión.
  app.post('/api/correo/gmail/desconectar', requireUser, async (req, res) => {
    const token = String(req.body?.access_token || '')
    if (token) await gmailRevoke(token)
    boxOf(req.user.id)
    pdb.prepare("UPDATE mail_boxes SET gmail_sync_at = '' WHERE user_id = ?").run(req.user.id)
    notifyUser(req.user.id, 'correo')
    res.json({ ok: true })
  })

  app.post('/api/correo/bienvenida', requireUser, (req, res) => {
    if (!MAIL_ENABLED) return res.status(404).json({ error: 'La recepción de correos no está activa' })
    const answer = req.body?.answer === 'si' ? 'si' : 'no'
    boxOf(req.user.id)
    pdb.prepare('UPDATE mail_boxes SET welcomed_at = ?, welcome_answer = ? WHERE user_id = ?').run(nowIso(), answer, req.user.id)
    notifyUser(req.user.id, 'correo')
    res.json({ ok: true, answer })
  })

  app.post('/api/correo/direccion', requireUser, (req, res) => {
    if (!MAIL_INBOX) return res.status(404).json({ error: 'La recepción de correos no está activa' })
    const token = newToken()
    pdb
      .prepare('INSERT INTO mail_boxes (user_id, token, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET token = excluded.token, created_at = excluded.created_at')
      .run(req.user.id, token, nowIso())
    notifyUser(req.user.id, 'correo')
    res.json({ address: addressOf(token) })
  })

  app.get('/api/correo/:id', requireUser, (req, res) => {
    const row = ownMail(req.user.id, req.params.id)
    if (!row) return res.status(404).json({ error: 'Ese correo ya no está' })
    res.setHeader('Cache-Control', 'private, no-store')
    res.json({ mail: { ...publicRow(row), body: row.body, doc_name: row.doc_name } })
  })

  // El PDF adjunto, solo para su dueño y aislado con cabeceras de seguridad.
  app.get('/api/correo/:id/documento', requireUser, (req, res) => {
    const row = ownMail(req.user.id, req.params.id)
    if (!row?.doc_data) return res.status(404).end()
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', 'sandbox')
    res.setHeader('Content-Disposition', `inline; filename="${safeFilename(row.doc_name)}"`)
    res.type('application/pdf').send(Buffer.from(row.doc_data.slice(row.doc_data.indexOf(',') + 1), 'base64'))
  })

  app.patch('/api/correo/:id', requireUser, (req, res) => {
    const row = ownMail(req.user.id, req.params.id)
    if (!row) return res.status(404).json({ error: 'Ese correo ya no está' })
    if (req.body?.finanzas === true) {
      const entry = pdb.prepare('SELECT id FROM fin_entries WHERE id = ? AND user_id = ?').get(Number(req.body?.entry_id) || 0, req.user.id)
      pdb.prepare('UPDATE inbox_mails SET finanzas_at = ?, entry_id = COALESCE(?, entry_id) WHERE id = ?').run(nowIso(), entry?.id ?? null, row.id)
    }
    notifyUser(req.user.id, 'correo')
    res.json({ mail: publicRow(ownMail(req.user.id, row.id)) })
  })

  app.delete('/api/correo/:id', requireUser, (req, res) => {
    pdb.prepare('DELETE FROM inbox_mails WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id)
    notifyUser(req.user.id, 'correo')
    res.json({ ok: true })
  })
}
