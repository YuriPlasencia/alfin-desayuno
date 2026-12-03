import crypto from 'node:crypto'
import { AI_ENABLED } from './ai.js'
import { nowIso } from './db.js'
import { saveInboxPhoto } from './fotos.js'
import { pdb } from './platform.js'

/*
 * Correos por revisar: cada persona tiene una dirección privada (<clave>@INBOUND_DOMAIN). Lo que
 * reenvía ahí (el aviso de su banco, la constancia de Yape o Plin, el recibo de un delivery)
 * queda en su lista; después lo lleva a Mis finanzas, donde se lee y se revisa antes de guardar.
 * Juntay no entra al buzón de nadie: solo ve lo que la persona le reenvía.
 *
 * Recepción con Resend: el dominio recibe el correo y avisa a POST /api/correo/entrante (evento
 * email.received, firmado). El aviso no trae el contenido: se pide a la API de Resend.
 * Variables: INBOUND_DOMAIN, RESEND_WEBHOOK_SECRET y RESEND_API_KEY. Si falta alguna, todo esto
 * queda apagado y la app no muestra la dirección.
 */

const DOMAIN = String(process.env.INBOUND_DOMAIN || '').trim().toLowerCase().replace(/^@/, '')
const WEBHOOK_SECRET = String(process.env.RESEND_WEBHOOK_SECRET || '').trim()
const API_KEY = String(process.env.RESEND_API_KEY || '').trim()
// Solo cambia en las pruebas, para apuntar a un servidor de mentira.
const API_URL = String(process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/+$/, '')

/** ¿Está configurada la recepción de correos? */
export const MAIL_INBOX = Boolean(DOMAIN && WEBHOOK_SECRET && API_KEY)

const MAX_MAILS = 60 // por persona, para que la lista no crezca sin fin
const MAX_AUTO_DAY = 40 // correos que se leen solos por persona en un día; el resto espera en la lista
const MAX_BODY = 20_000 // caracteres del texto que se guardan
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
for (const [column, definition] of [
  // auto: qué pasó al leerlo solo: 'anotado', 'unido' (ese pago ya estaba), 'sin pago' o '' (espera a la persona).
  ['auto', "TEXT NOT NULL DEFAULT ''"],
  // entry_id: el movimiento de Mis finanzas en que quedó.
  ['entry_id', 'INTEGER'],
]) {
  if (!pdb.prepare('PRAGMA table_info(inbox_mails)').all().some((col) => col.name === column)) pdb.exec(`ALTER TABLE inbox_mails ADD COLUMN ${column} ${definition};`)
}

// ---------- la dirección de cada persona ----------

// Sin 0, 1, i, l ni o: la dirección se puede dictar o copiar a mano sin confundirse.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const newToken = () => Array.from(crypto.randomBytes(14), (byte) => ALPHABET[byte % ALPHABET.length]).join('')
const addressOf = (token) => `${token}@${DOMAIN}`

/** La dirección de la persona; la crea la primera vez. */
function boxOf(userId) {
  const row = pdb.prepare('SELECT token FROM mail_boxes WHERE user_id = ?').get(userId)
  if (row) return row.token
  const token = newToken()
  pdb.prepare('INSERT INTO mail_boxes (user_id, token, created_at) VALUES (?, ?, ?)').run(userId, token, nowIso())
  return token
}

/** La clave de una dirección de este dominio ('' si es de otro). Acepta «Nombre <clave@dominio>». */
function tokenOf(recipient) {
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

/** El texto de un correo en HTML: sin etiquetas, con saltos de línea y con la dirección de cada enlace. */
export function htmlToText(html) {
  return String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*["']?(https?:[^"'\s>]+)[^>]*>([\s\S]*?)<\/a>/gi, (_all, href, label) => {
      const text = label.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      // Los enlaces de seguimiento son larguísimos y no dicen nada: solo queda su texto.
      if (href.length > 300) return text
      return text && text !== href ? `${text} (${href})` : href
    })
    .replace(/<(?:br|\/p|\/div|\/tr|\/h[1-6]|\/li|\/table)\b[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (all, code) => fromCode(Number(code), all))
    .replace(/&#x([0-9a-f]+);/gi, (all, code) => fromCode(parseInt(code, 16), all))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? all)
    .replace(/[ \t ​‌﻿]+/g, ' ')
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

// Los adjuntos se bajan de una dirección que entrega Resend: solo por https (salvo en las pruebas).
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

const IMAGE = /^image\/(?:jpeg|png|webp)$/
const mimeOf = (file) => String(file?.content_type || '').toLowerCase().split(';')[0].trim().replace('image/jpg', 'image/jpeg')

/**
 * Recibe un correo: busca de quién es la dirección, pide el contenido a Resend y lo guarda.
 * Las imágenes adjuntas pasan a Mis fotos (ahí se llevan a un evento o a las finanzas); el
 * primer PDF adjunto se guarda con el correo. Devuelve qué hizo, para el registro.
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
  const body = (String(mail.text || '').trim() || htmlToText(mail.html)).slice(0, MAX_BODY)
  const sender = String(mail.headers?.from || mail.from || data.from || '').replace(/\s+/g, ' ').trim().slice(0, 200)
  const subject = String(mail.subject || data.subject || '').replace(/\s+/g, ' ').trim().slice(0, 200)

  // Todo lo que hay que bajar se baja antes de escribir en la base.
  const listed = (mail.attachments || data.attachments || []).length
    ? (await resend(`/emails/receiving/${encodeURIComponent(resendId)}/attachments?limit=20`)).data || []
    : []
  const images = []
  let pdf = null
  for (const file of listed) {
    const mime = mimeOf(file)
    if (IMAGE.test(mime) && images.length < MAX_MAIL_PHOTOS) {
      if (file.content_disposition === 'inline' && Number(file.size || 0) < MIN_INLINE_BYTES) continue
      const bytes = await download(file.download_url, MAX_PHOTO_BYTES)
      if (bytes) images.push(`data:${mime};base64,${bytes.toString('base64')}`)
    } else if (mime === 'application/pdf' && !pdf) {
      const bytes = await download(file.download_url, MAX_PDF_BYTES)
      if (bytes) pdf = { name: String(file.filename || 'adjunto.pdf').slice(0, 120), data: `data:application/pdf;base64,${bytes.toString('base64')}` }
    }
  }

  // Si el mismo aviso llegó dos veces a la vez, el segundo choca con resend_id y no guarda nada.
  let id
  try {
    id = Number(
      pdb
        .prepare('INSERT INTO inbox_mails (user_id, resend_id, sender, subject, body, doc_name, doc_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(userId, resendId, sender, subject, body, pdf?.name || '', pdf?.data || '', nowIso()).lastInsertRowid,
    )
  } catch {
    return { note: 'repetido' }
  }
  const photos = images.filter((image) => saveInboxPhoto(userId, image).id).length
  if (photos) pdb.prepare('UPDATE inbox_mails SET photos = ? WHERE id = ?').run(photos, id)
  return { note: `guardado (${photos} fotos${pdf ? ', 1 PDF' : ''})`, id }
}

/**
 * Hace sitio para un correo nuevo. Con las reglas de reenvío la lista se llena sola: al llegar al
 * tope se va el más antiguo que ya está en Mis finanzas (o que no era un pago). Los que la persona
 * todavía no revisó no se tocan: si todos están así, el correo nuevo no entra.
 */
function makeRoom(userId) {
  if (pdb.prepare('SELECT COUNT(*) AS n FROM inbox_mails WHERE user_id = ?').get(userId).n < MAX_MAILS) return true
  const old = pdb.prepare("SELECT id FROM inbox_mails WHERE user_id = ? AND (finanzas_at != '' OR auto = 'sin pago') ORDER BY id LIMIT 1").get(userId)
  if (!old) return false
  pdb.prepare('DELETE FROM inbox_mails WHERE id = ?').run(old.id)
  return true
}

/**
 * Lee solo un correo recién guardado y lo anota en Mis finanzas (onMail es registerMail, de
 * finanzas.js). No se intenta con la confirmación de Gmail ni con un correo que trae PDF (ese
 * archivo se lee al llevarlo a mano), ni pasado el tope del día. Si no se puede, el correo
 * queda en la lista como antes, a la espera de la persona.
 */
async function annotate(id, onMail) {
  const row = pdb.prepare('SELECT * FROM inbox_mails WHERE id = ?').get(id)
  if (!row || row.doc_name || gmailConfirm(row)) return 'espera a la persona'
  const since = new Date(Date.now() - 86_400_000).toISOString()
  if (pdb.prepare('SELECT COUNT(*) AS n FROM inbox_mails WHERE user_id = ? AND created_at >= ?').get(row.user_id, since).n > MAX_AUTO_DAY) return 'tope del día'
  const user = pdb.prepare('SELECT id, name, email FROM users WHERE id = ?').get(row.user_id)
  if (!user) return 'sin cuenta'
  const { state, entryId } = await onMail(user, { id: row.id, sender: row.sender, subject: row.subject, body: row.body, created_at: row.created_at })
  if (!state) return 'sin lectura'
  const inFinanzas = state === 'anotado' || state === 'unido'
  pdb
    .prepare('UPDATE inbox_mails SET auto = ?, entry_id = ?, finanzas_at = CASE WHEN ? THEN ? ELSE finanzas_at END WHERE id = ?')
    .run(state, entryId, inFinanzas ? 1 : 0, nowIso(), row.id)
  return state
}

// ---------- API ----------

// Lo que el programa de correo agrega al reenviar: no dice nada del pago.
const FORWARD_NOISE = /^(?:-{2,}\s*(?:forwarded message|mensaje reenviado)\s*-{2,}|(?:de|from|date|fecha|subject|asunto|to|para|enviado el|sent)\s*:.*)$/gim

/**
 * ¿Es el correo con el que Gmail pide confirmar una dirección de reenvío? Llega cuando la persona
 * agrega su dirección de Juntay en Gmail, y trae un código que hay que escribir allá: se devuelve
 * ese código (y la cuenta de Gmail que lo pidió) para mostrarlo destacado. null si es otro correo.
 * Solo se saca el código, nunca el enlace: confirmar se hace en el Gmail de la persona.
 */
export function gmailConfirm({ sender, subject, body }) {
  if (!/forwarding-noreply@google\.com/i.test(String(sender || ''))) return null
  // Asunto: «(#123456789) Confirmación de reenvío de Gmail: recibir correo de persona@gmail.com».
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
  // Lo que pasó al leerlo solo y, si quedó en Mis finanzas, el movimiento (null si ya se borró).
  auto: row.auto,
  entry: row.entry_kind ? { id: row.entry_id, kind: row.entry_kind, date: row.entry_date, amount: row.entry_amount, merchant: row.entry_merchant, account: row.entry_account } : null,
  preview: row.body.replace(FORWARD_NOISE, ' ').replace(/\s+/g, ' ').trim().slice(0, 140),
  created_at: row.created_at,
  finanzas_at: row.finanzas_at,
  has_doc: Boolean(row.doc_name),
  photos: row.photos,
})

// Cada correo con el movimiento en que quedó (la tabla fin_entries es de finanzas.js).
const ENTRY = `e.kind AS entry_kind, e.date AS entry_date, e.amount AS entry_amount, e.merchant AS entry_merchant, e.account AS entry_account
  FROM inbox_mails m LEFT JOIN fin_entries e ON e.id = m.entry_id AND e.user_id = m.user_id`
const LIST = `SELECT m.id, m.sender, m.subject, substr(m.body, 1, 400) AS body, m.doc_name, m.photos, m.created_at, m.finanzas_at, m.auto, m.entry_id, ${ENTRY}`
const ownMail = (userId, id) => pdb.prepare(`SELECT m.*, ${ENTRY} WHERE m.id = ? AND m.user_id = ?`).get(Number(id), userId)

/** Un correo de la persona, para leerlo en Mis finanzas (null si no es suyo). */
export function mailFor(userId, id) {
  const row = ownMail(userId, id)
  return row ? { sender: row.sender, subject: row.subject, body: row.body, created_at: row.created_at } : null
}

export function mountCorreo(app, { requireUser, onMail }) {
  // El aviso de Resend. Llega sin sesión: lo único que lo autoriza es la firma.
  app.post('/api/correo/entrante', async (req, res) => {
    if (!MAIL_INBOX) return res.status(404).end()
    const signed = validSignature({ id: req.get('svix-id'), timestamp: req.get('svix-timestamp'), signature: req.get('svix-signature'), body: req.rawBody })
    if (!signed) return res.status(401).json({ error: 'Firma no válida' })
    const event = req.body
    if (event?.type !== 'email.received' || !event.data?.email_id) return res.json({ ok: true })
    try {
      const { note, id } = await receive(event.data)
      console.log(`[correo] ${note}`)
      res.json({ ok: true })
      // Ya guardado y con el aviso respondido, se lee solo: si esto falla, el correo sigue en la lista.
      if (id && onMail) {
        annotate(id, onMail)
          .then((result) => console.log(`[correo] ${id}: ${result}`))
          .catch((err) => console.error('[correo] no se pudo anotar solo:', err?.message || err))
      }
    } catch (err) {
      // Con un error, Resend vuelve a avisar más tarde.
      console.error('[correo] no se pudo recibir:', err?.message || err)
      res.status(500).json({ error: 'No se pudo recibir el correo' })
    }
  })

  app.get('/api/correo', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (!MAIL_INBOX) return res.json({ enabled: false, auto: false, address: '', mails: [], max: MAX_MAILS })
    const rows = pdb.prepare(`${LIST} WHERE m.user_id = ? ORDER BY m.id DESC`).all(req.user.id)
    // auto: los correos se leen y se anotan solos al llegar (hace falta la lectura con Claude).
    res.json({ enabled: true, auto: Boolean(onMail) && AI_ENABLED, address: addressOf(boxOf(req.user.id)), mails: rows.map(publicRow), max: MAX_MAILS })
  })

  // Dirección nueva: la anterior deja de recibir (por si llegó a manos de alguien más).
  app.post('/api/correo/direccion', requireUser, (req, res) => {
    if (!MAIL_INBOX) return res.status(404).json({ error: 'La recepción de correos no está activa' })
    const token = newToken()
    pdb
      .prepare('INSERT INTO mail_boxes (user_id, token, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET token = excluded.token, created_at = excluded.created_at')
      .run(req.user.id, token, nowIso())
    res.json({ address: addressOf(token) })
  })

  app.get('/api/correo/:id', requireUser, (req, res) => {
    const row = ownMail(req.user.id, req.params.id)
    if (!row) return res.status(404).json({ error: 'Ese correo ya no está' })
    res.setHeader('Cache-Control', 'private, no-store')
    res.json({ mail: { ...publicRow(row), body: row.body, doc_name: row.doc_name } })
  })

  // El PDF adjunto, solo para su dueño.
  app.get('/api/correo/:id/documento', requireUser, (req, res) => {
    const row = ownMail(req.user.id, req.params.id)
    if (!row?.doc_data) return res.status(404).end()
    res.setHeader('Cache-Control', 'private, no-store')
    res.type('application/pdf').send(Buffer.from(row.doc_data.slice(row.doc_data.indexOf(',') + 1), 'base64'))
  })

  app.patch('/api/correo/:id', requireUser, (req, res) => {
    const row = ownMail(req.user.id, req.params.id)
    if (!row) return res.status(404).json({ error: 'Ese correo ya no está' })
    if (req.body?.finanzas === true) {
      // entry_id: el movimiento en que quedó, para mostrarlo junto al correo.
      const entry = pdb.prepare('SELECT id FROM fin_entries WHERE id = ? AND user_id = ?').get(Number(req.body?.entry_id) || 0, req.user.id)
      pdb.prepare('UPDATE inbox_mails SET finanzas_at = ?, entry_id = COALESCE(?, entry_id) WHERE id = ?').run(nowIso(), entry?.id ?? null, row.id)
    }
    res.json({ mail: publicRow(ownMail(req.user.id, row.id)) })
  })

  app.delete('/api/correo/:id', requireUser, (req, res) => {
    pdb.prepare('DELETE FROM inbox_mails WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id)
    res.json({ ok: true })
  })
}
