import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  closeAllEventDbs,
  db,
  getBootstrap,
  getSettings,
  linkReceiptsToPhotos,
  listBudget,
  listMembers,
  listTasks,
  logActivity,
  nowIso,
  plain,
  runInEvent,
  currentSlug,
  SLUG_PATTERN,
} from './db.js'
import {
  addMemberFor,
  claimedMembers,
  clearMemberLink,
  closePlatformDb,
  createEvent,
  eventSummary,
  countAdminEvents,
  createNameUser,
  isVerified,
  recordHistory,
  signInVerified,
  EVENT_CATEGORIES,
  EVENT_TYPES,
  getEvent,
  getUser,
  joinEvent,
  listUserEvents,
  membership,
  migrateLegacy,
  permissionsOf,
  sessionSecret,
  setCommercial,
  setEventCode,
  setMemberLink,
  upsertGoogleUser,
  verifyCode,
} from './platform.js'
import { scrapeQuoteImage } from './ocr.js'
import { recordRead } from './usage.js'
import { mountAdmin } from './admin.js'
import { linkVisitor, mountVisits } from './visits.js'
import { GMAIL_READ, mountCorreo } from './correo.js'
import { mountFinanzas, registerMail } from './finanzas.js'
import { mountFotos } from './fotos.js'
import { mountPagos } from './pagos.js'
import { EMAIL_VERIFY, checkLoginCode, sendLoginCode } from './mail.js'
import { closeAllUserStreams, mountRealtime, notifyUser } from './realtime.js'
import { mountSecreto,secretBeforeMemberDelete, secretGameExists, secretSummary } from './secreto.js'


const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'
const DIST = path.join(here, '..', 'dist')

const legacy = migrateLegacy()
if (legacy) {
  console.log(`[juntay] Al Fin Desayuno pasó a ser el evento "${legacy.slug}".`)
  if (legacy.generated) console.log(`[juntay] Código del evento (cámbialo en Ajustes): ${legacy.code}`)
}

const app = express()
app.disable('x-powered-by')
// Detrás del proxy de Railway o Render, para saber si la conexión es https.
app.set('trust proxy', 1)

// Cabeceras de seguridad en todas las respuestas.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=()')
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  next()
})

// Dominio propio (PUBLIC_URL, p. ej. https://juntay.pe): quien entra por la dirección
// vieja de Render pasa al dominio nuevo en la misma página. Las llamadas a la API desde
// una app instalada (que abre su copia guardada) reciben 421 con la dirección nueva y la
// app salta sola. /api/health queda libre para el chequeo de Render.
const PUBLIC_URL = String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '')
const PUBLIC_HOST = PUBLIC_URL ? new URL(PUBLIC_URL).host.toLowerCase() : ''
// Quien abrió la dirección vieja antes de la mudanza tiene ahí una copia guardada de la app (su
// service worker), que se abre sin pasar por el servidor y nunca ve la redirección; tampoco se
// actualiza, porque el navegador no acepta un sw.js que redirige. Por eso en la dirección vieja
// sw.js se entrega tal cual, con uno que borra esa copia, se da de baja y recarga la página: la
// recarga ya llega al servidor y pasa al dominio nuevo.
const RETIRED_SW = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key)
      await self.registration.unregister()
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
    })(),
  )
})
`
app.use((req, res, next) => {
  const host = String(req.get('host') || '').toLowerCase()
  if (!PUBLIC_HOST || host === PUBLIC_HOST || !host.endsWith('.onrender.com') || req.path === '/api/health') return next()
  if (req.path === '/sw.js') return res.set('Cache-Control', 'no-store').type('text/javascript').send(RETIRED_SW)
  if (req.path.startsWith('/api/')) return res.status(421).json({ error: 'La app se mudó a otra dirección', moved: PUBLIC_URL })
  res.redirect(req.method === 'GET' || req.method === 'HEAD' ? 301 : 308, PUBLIC_URL + req.originalUrl)
})

// Quien llega con la cookie de sesión de nombre anterior (juntada_session) la recibe con el
// nombre nuevo y el mismo vencimiento: sigue con su sesión abierta.
app.use((req, res, next) => {
  const old = readCookie(req, OLD_SESSION_COOKIE)
  if (old && !readCookie(req, SESSION_COOKIE)) {
    const [id, exp, mac] = old.split('.')
    const left = Math.floor((Number(exp) - Date.now()) / 1000)
    if (id && mac && left > 0 && sameSecret(mac, sign(`${id}.${exp}`))) setSessionCookie(req, res, old, left)
  }
  next()
})

// El aviso de un correo entrante se firma sobre el cuerpo tal como llegó: se guarda sin tocar (ver correo.js).
app.use(
  express.json({
    limit: '15mb',
    verify: (req, _res, buf) => {
      if (req.originalUrl === '/api/correo/entrante') req.rawBody = buf
    },
  }),
)

// Protección CSRF para escrituras con cookie de sesión: comprueba que la petición salga del mismo sitio.
// El webhook firmado de Resend (/api/correo/entrante) no usa sesión y valida su firma Svix aparte.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
  if (req.path === '/correo/entrante') return next()
  const origin = req.get('origin')
  const host = String(req.get('host') || '').toLowerCase()
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase()
      // En desarrollo Vite (:5173) reenvía a :8787 con changeOrigin o localhost.
      const localDev = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(originHost) && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
      if (originHost !== host && !localDev) return res.status(403).json({ error: 'Origen no permitido' })
    } catch {
      return res.status(403).json({ error: 'Origen no válido' })
    }
  } else if (req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Petición entre sitios no permitida' })
  }
  next()
})

// ---------- sesiones y cuentas (Juntay) ----------
// Se entra con Google (GOOGLE_CLIENT_ID) o, si no está configurado, con el nombre.
// La sesión es una cookie firmada; cada evento además pide su código una vez.

const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim()
const NAME_LOGIN = !GOOGLE_CLIENT_ID || process.env.NAME_LOGIN === '1'
const SESSION_COOKIE = 'juntay_session'
// Nombre anterior (Juntada): se sigue aceptando y, al llegar, se cambia por el nuevo (ver más abajo).
const OLD_SESSION_COOKIE = 'juntada_session'
const SESSION_DAYS = 120
const MAX_ATTEMPTS = 10
const MAX_EVENT_ATTEMPTS = 60 // fallos sumados de todas las direcciones y cuentas contra un mismo evento
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000
const MIN_CODE = 6
const MAX_CODE = 128
const MAX_EVENTS_PER_ACCOUNT = 20
const attempts = new Map()
// Limpia registros vencidos para que el mapa no crezca sin fin.
setInterval(() => {
  const now = Date.now()
  for (const [key, record] of attempts) if (now - record.first >= ATTEMPT_WINDOW_MS) attempts.delete(key)
}, ATTEMPT_WINDOW_MS).unref()

function readCookie(req, name) {
  const raw = req.get('cookie') || ''
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return ''
}

const sign = (value) => crypto.createHmac('sha256', sessionSecret()).update(value).digest('hex')

function sameSecret(a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

function startSession(req, res, userId, how = '') {
  recordHistory(userId, 'ingreso', '', how ? `Inició sesión con ${how}` : 'Inició sesión')
  linkVisitor(req, userId, readCookie)
  const exp = Date.now() + SESSION_DAYS * 86400000
  const value = `${userId}.${exp}`
  setSessionCookie(req, res, `${value}.${sign(value)}`, SESSION_DAYS * 86400)
}

function setSessionCookie(req, res, token, maxAge) {
  const secure = req.secure ? '; Secure' : ''
  res.append('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`)
  clearOldSessionCookie(req, res)
}

function clearOldSessionCookie(req, res) {
  if (readCookie(req, OLD_SESSION_COOKIE)) res.append('Set-Cookie', `${OLD_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`)
}

const sessionToken = (req) => readCookie(req, SESSION_COOKIE) || readCookie(req, OLD_SESSION_COOKIE)

function sessionUser(req) {
  const [id, exp, mac] = sessionToken(req).split('.')
  if (!id || !exp || !mac || Number(exp) < Date.now() || !sameSecret(mac, sign(`${id}.${exp}`))) return null
  // Con la comprobación de correo activa, una cuenta sin correo comprobado debe volver a entrar con su código.
  if (EMAIL_VERIFY && !isVerified(Number(id))) return null
  return getUser(Number(id)) || null
}

// La sesión se renueva sola con el uso: quien abre Juntay al menos una vez cada 120 días
// no vuelve a pasar por el ingreso. Se renueva como mucho una vez al día.
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/')) return next()
  const [id, exp, mac] = readCookie(req, SESSION_COOKIE).split('.')
  const left = Number(exp) - Date.now()
  if (id && mac && left > 0 && left < (SESSION_DAYS - 1) * 86400000 && sameSecret(mac, sign(`${id}.${exp}`))) {
    const value = `${id}.${Date.now() + SESSION_DAYS * 86400000}`
    setSessionCookie(req, res, `${value}.${sign(value)}`, SESSION_DAYS * 86400)
  }
  next()
})

/** Límite de intentos fallidos del código de un evento, por ventana de 15 minutos. */
function tooManyAttempts(key, max = MAX_ATTEMPTS) {
  const now = Date.now()
  const record = attempts.get(key)
  const recent = record && now - record.first < ATTEMPT_WINDOW_MS ? record : { first: now, count: 0 }
  attempts.set(key, recent)
  return recent.count >= max
}
const failAttempt = (key) => {
  const record = attempts.get(key)
  if (record) record.count += 1
}

const VERSION = (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || 'local'
app.get('/api/health', (_req, res) => res.json({ ok: true, version: VERSION }))

app.get('/api/config', (_req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID, nameLogin: NAME_LOGIN, emailVerify: EMAIL_VERIFY, gmailRead: GMAIL_READ }))

app.get('/api/me', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const user = sessionUser(req)
  res.json({ user, events: user ? listUserEvents(user.id) : [] })
})

app.post('/api/auth/google', async (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(400).json({ error: 'El ingreso con Google no está configurado' })
  const rateKey = `authgoogle:${req.ip}`
  if (tooManyAttempts(rateKey, 25)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' })
  const credential = String(req.body?.credential || '')
  if (!credential || credential.length > 8192) {
    failAttempt(rateKey)
    return res.status(400).json({ error: 'Credencial no válida' })
  }
  try {
    const response = await fetch('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id_token: credential }).toString(),
      signal: AbortSignal.timeout(12_000),
    })
    const info = await response.json()
    const validIssuer = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com'
    if (!response.ok || info.aud !== GOOGLE_CLIENT_ID || !validIssuer || Number(info.exp) * 1000 < Date.now()) {
      failAttempt(rateKey)
      return res.status(401).json({ error: 'No se pudo verificar tu cuenta de Google' })
    }
    const userId = upsertGoogleUser({
      sub: info.sub,
      email: info.email || '',
      name: info.name || info.email || 'Integrante',
      picture: info.picture || '',
      emailVerified: info.email_verified === true || info.email_verified === 'true',
    })
    // La casilla de uso comercial, si la marcó antes de tocar el botón de Google.
    if (req.body?.commercial === true) setCommercial(userId, true)
    startSession(req, res, userId, 'Google')
    res.json({ user: getUser(userId) })
  } catch {
    res.status(502).json({ error: 'No se pudo hablar con Google. Intenta de nuevo.' })
  }
})

// Sin Google configurado: entrar con nombre y correo (la cuenta queda en este dispositivo).
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
app.post('/api/auth/name', (req, res) => {
  if (!NAME_LOGIN) return res.status(400).json({ error: 'Entra con tu cuenta de Google' })
  // Con la comprobación activa, nadie entra sin el código que llega al correo.
  if (EMAIL_VERIFY) return res.status(403).json({ error: 'Te enviaremos un código a tu correo para entrar' })
  const rateKey = `authname:${req.ip}`
  if (tooManyAttempts(rateKey, 12)) return res.status(429).json({ error: 'Demasiados registros seguidos. Espera unos minutos.' })
  const name = text(req.body?.name).slice(0, 60)
  const email = String(req.body?.email || '').trim().toLowerCase()
  if (!name) return res.status(400).json({ error: 'Escribe tu nombre' })
  if (email.length > 254 || !EMAIL.test(email)) return res.status(400).json({ error: 'Escribe un correo válido' })
  failAttempt(rateKey)
  const userId = createNameUser({ name, email, newsOptIn: req.body?.news === true, commercial: req.body?.commercial === true })
  startSession(req, res, userId, 'nombre y correo')
  res.json({ user: getUser(userId) })
})

const safeNext = (value) => (typeof value === 'string' && /^\/e\/[a-z0-9-]+\/?$/.test(value) ? value : '')

// Paso 1: nombre y correo → llega un código y un enlace al correo.
app.post('/api/auth/email/start', async (req, res) => {
  if (!EMAIL_VERIFY) return res.status(404).json({ error: 'No disponible' })
  const name = text(req.body?.name).slice(0, 60)
  const email = String(req.body?.email || '').trim().toLowerCase()
  if (!name) return res.status(400).json({ error: 'Escribe tu nombre' })
  if (email.length > 254 || !EMAIL.test(email)) return res.status(400).json({ error: 'Escribe un correo válido' })
  // Tope de envíos: por correo y por dirección, para no usar Juntay para llenar bandejas ajenas.
  const keys = [`mail:${email}`, `mailip:${req.ip}`]
  if (tooManyAttempts(keys[0], 4) || tooManyAttempts(keys[1], 12)) {
    return res.status(429).json({ error: 'Ya enviamos varios códigos. Revisa tu correo o espera unos minutos.' })
  }
  keys.forEach(failAttempt)
  try {
    await sendLoginCode({ name, email, news: req.body?.news === true, commercial: req.body?.commercial === true, next: safeNext(req.body?.next) })
    res.json({ ok: true })
  } catch (err) {
    console.error('[correo]', err)
    res.status(502).json({ error: 'No pudimos enviar el correo. Intenta de nuevo en un momento.' })
  }
})

// Paso 2: el código de 6 dígitos o el enlace del correo → entra (o se crea la cuenta).
app.post('/api/auth/email/verify', (req, res) => {
  if (!EMAIL_VERIFY) return res.status(404).json({ error: 'No disponible' })
  const key = `verify:${req.ip}`
  if (tooManyAttempts(key, 20)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' })
  const email = String(req.body?.email || '').trim().toLowerCase()
  const token = typeof req.body?.token === 'string' ? req.body.token.slice(0, 100) : ''
  if (!token && !EMAIL.test(email)) return res.status(400).json({ error: 'Escribe un correo válido' })
  const result = checkLoginCode({ email, code: req.body?.code, token })
  if (result.error) {
    failAttempt(key)
    return res.status(401).json({ error: result.error })
  }
  const userId = signInVerified({ name: result.name, email: result.email, newsOptIn: result.news, commercial: result.commercial })
  startSession(req, res, userId, req.body?.token ? 'enlace del correo' : 'código del correo')
  res.json({ user: getUser(userId), next: result.next })
})

app.post('/api/auth/logout', (req, res) => {
  const secure = req.secure ? '; Secure' : ''
  res.append('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`)
  clearOldSessionCookie(req, res)
  res.json({ ok: true })
})

function requireUser(req, res, next) {
  const user = sessionUser(req)
  if (!user) return res.status(401).json({ error: 'Inicia sesión para continuar', reason: 'login' })
  req.user = user
  next()
}

// Uso comercial de los datos: la persona lo autoriza o lo retira cuando quiere (ver /privacidad#uso-comercial).
app.get('/api/me/permisos', requireUser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.json(permissionsOf(req.user.id))
})
app.patch('/api/me/permisos', requireUser, (req, res) => {
  if (typeof req.body?.commercial !== 'boolean') return res.status(400).json({ error: 'Indica si lo autorizas o no' })
  setCommercial(req.user.id, req.body.commercial)
  res.json(permissionsOf(req.user.id))
})

app.post('/api/events', requireUser, (req, res) => {
  const body = req.body || {}
  const name = text(body.name).slice(0, 80)
  const code = String(body.code || '').trim()
  if (!name) return res.status(400).json({ error: 'Ponle un nombre al evento' })
  if (code.length < MIN_CODE || code.length > MAX_CODE) {
    return res.status(400).json({ error: `El código debe tener entre ${MIN_CODE} y ${MAX_CODE} caracteres` })
  }
  // Cada evento es un archivo abierto en el mismo servidor: sin tope, una cuenta podría llenarlo.
  if (countAdminEvents(req.user.id) >= MAX_EVENTS_PER_ACCOUNT) {
    return res.status(429).json({ error: `Ya organizas ${MAX_EVENTS_PER_ACCOUNT} eventos, el máximo por cuenta` })
  }
  const slug = createEvent({
    name,
    date: dateOrNull(body.date) ?? '',
    time: text(body.time).slice(0, 10),
    location: text(body.location).slice(0, 120),
    guests: num(body.guests, 20),
    code,
    type: oneOf(body.type, EVENT_TYPES, ''),
    category: oneOf(body.category, EVENT_CATEGORIES, ''),
    user: req.user,
  })
  notifyUser(req.user.id, 'eventos')
  res.status(201).json({ slug })
})

// Datos públicos para la pantalla "Unirme" (sin entrar al evento).
app.get('/api/events/:slug/public', (req, res) => {
  const { slug } = req.params
  if (!SLUG_PATTERN.test(slug) || !getEvent(slug)) return res.status(404).json({ error: 'Ese evento no existe' })
  const { name, date, time, location } = eventSummary(slug)
  res.json({ slug, name, date, time, location })
})

app.post('/api/events/:slug/join', requireUser, (req, res) => {
  const { slug } = req.params
  const event = SLUG_PATTERN.test(slug) ? getEvent(slug) : null
  if (!event) return res.status(404).json({ error: 'Ese evento no existe' })
  if (membership(slug, req.user.id)) return res.json({ ok: true })
  // Tres contadores: por dirección, por cuenta y por evento. Cambiar de IP o de cuenta ya no da intentos nuevos.
  const keys = [`ip:${req.ip}:${slug}`, `user:${req.user.id}:${slug}`]
  const eventKey = `event:${slug}`
  if (keys.some((key) => tooManyAttempts(key)) ||tooManyAttempts(eventKey, MAX_EVENT_ATTEMPTS)) {
    return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' })
  }
  const code = String(req.body?.code ?? '')
  if (code.length > MAX_CODE || !verifyCode(code, event.code_hash)) {
    ;[...keys, eventKey].forEach(failAttempt)
    return res.status(401).json({ error: 'Ese código no es el del evento' })
  }
  keys.forEach((key) => attempts.delete(key))
  joinEvent(slug, req.user)
  notifyUser(req.user.id, 'eventos')
  res.json({ ok: true })
})

// Todo lo de un evento va bajo /api/e/<slug>/… y corre sobre la base de ese evento.
const ev = express.Router({ mergeParams: true })

function eventGate(req, res, next) {
  const { slug } = req.params
  if (!SLUG_PATTERN.test(slug) || !getEvent(slug)) return res.status(404).json({ error: 'Ese evento no existe', reason: 'no-event' })
  const user = sessionUser(req)
  if (!user) return res.status(401).json({ error: 'Inicia sesión para continuar', reason: 'login' })
  const member = membership(slug, user.id)
  if (!member) return res.status(403).json({ error: 'Necesitas el código del evento', reason: 'join' })
  req.user = user
  req.membership = member
  runInEvent(slug, () => next())
}

app.use('/api/e/:slug', eventGate, ev)

// ---------- helpers ----------

// Conexiones en vivo y contador de cambios, por evento. El contador viaja en cada
// aviso y en el latido: un dispositivo que se perdió un aviso lo nota y recarga.
const sseClients = new Map()
const changeSeqs = new Map()
const seqOf = (slug) => {
  if (!changeSeqs.has(slug)) changeSeqs.set(slug, Date.now())
  return changeSeqs.get(slug)
}
const clientsOf = (slug) => {
  if (!sseClients.has(slug)) sseClients.set(slug, new Set())
  return sseClients.get(slug)
}

function broadcast() {
  const slug = currentSlug()
  if (!slug) return
  changeSeqs.set(slug, seqOf(slug) + 1)
  const payload = `data: ${JSON.stringify({ type: 'change', seq: seqOf(slug), at: nowIso() })}\n\n`
  const clients = clientsOf(slug)
  for (const client of clients) {
    try {
      client.write(payload)
    } catch {
      clients.delete(client)
    }
  }
}

function detectDevice(ua = '') {
  if (/android/i.test(ua)) return 'Android'
  if (/iphone|ipad|ipod/i.test(ua)) return 'iPhone'
  if (/windows/i.test(ua)) return 'Windows PC'
  if (/macintosh|mac os x/i.test(ua)) return 'Mac'
  if (/linux/i.test(ua)) return 'Linux'
  return 'Web'
}

function touchPresence(memberId, memberName, userAgent = '', viewName = '') {
  if (!memberId) return
  const device = detectDevice(userAgent)
  const existing = db.prepare('SELECT total_visits FROM member_presence WHERE member_id = ?').get(memberId)
  if (existing) {
    db.prepare(
      'UPDATE member_presence SET last_seen_at = ?, device = ?, user_agent = ?, total_visits = total_visits + 1, last_view = ? WHERE member_id = ?',
    ).run(nowIso(), device, userAgent, viewName || 'app', memberId)
  } else {
    db.prepare(
      'INSERT INTO member_presence (member_id, last_seen_at, device, user_agent, total_visits, last_view) VALUES (?, ?, ?, ?, 1, ?)',
    ).run(memberId, nowIso(), device, userAgent, viewName || 'app')
  }

  if (viewName) {
    try {
      db.prepare(
        'INSERT INTO page_views (member_id, member_name, view_name, device, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(memberId, memberName, viewName, device, nowIso())
      db.prepare('DELETE FROM page_views WHERE id NOT IN (SELECT id FROM page_views ORDER BY id DESC LIMIT 100)').run()
    } catch {
      /* ignore */
    }
  }
}

function actor(req) {
  const id = Number(req.membership?.member_id)
  if (!id) return { id: null, name: 'Alguien', is_lead: 0 }
  const member = db.prepare('SELECT id, name, is_lead FROM members WHERE id = ?').get(id)
  if (member) {
    touchPresence(member.id, member.name, req.get('user-agent'), '')
    return { id: member.id, name: member.name, is_lead: member.is_lead }
  }
  return { id: null, name: 'Alguien', is_lead: 0 }
}

function note(req, entity, entityId, action, detail) {
  const who = actor(req)
  logActivity({ actorId: who.id, actorName: who.name, entity, entityId, action, detail })
  // Lo mismo en el historial de la persona (ligado a su cuenta, sobrevive a una importación).
  if (req.user) recordHistory(req.user.id, 'actividad', currentSlug(), `${entity}: ${detail}`)
}

function text(value, fallback = '') {
  if (value === undefined || value === null) return fallback
  return String(value).trim().slice(0, 2000)
}

// Fotos como data URL (ya comprimidas en el celular). `text()` las cortaría a 2000 caracteres.
const MAX_IMAGE_CHARS = 4_000_000
function imageData(value, fallback = '') {
  if (value === undefined || value === null) return fallback
  const clean = String(value).trim()
  if (clean === '') return ''
  if (!/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(clean) || clean.length > MAX_IMAGE_CHARS) return fallback
  return clean
}

function oneOf(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback
}

function num(value, fallback = 0) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function dateOrNull(value) {
  const clean = text(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : null
}

function memberOrNull(value) {
  const id = Number(value)
  if (!id) return null
  const found = db.prepare('SELECT id FROM members WHERE id = ?').get(id)
  return found ? found.id : null
}

const TASK_STATUS = ['pendiente', 'en_curso', 'bloqueada', 'hecha']
const PRIORITY = ['alta', 'media', 'baja']
const AGREEMENT_STATUS = ['propuesto', 'acordado', 'cumplido']
const BUDGET_STATUS = ['pendiente', 'hecho']
const BUDGET_CATEGORY = ['', 'cuota']
const BUDGET_STAGE = ['plan', 'real']

// Un ingreso real cuyo concepto dice "cuota" es una cuota, aunque se haya cargado con "Movimiento".
function categoryFor(body, fallback = '') {
  const category = body.category === undefined ? fallback : oneOf(body.category, BUDGET_CATEGORY, '')
  const kind = body.kind ?? 'gasto'
  if (kind === 'ingreso' && body.stage !== 'plan' && /\bcuota/i.test(String(body.concept || ''))) return 'cuota'
  return category
}

function optionOrNull(value) {
  const id = Number(value)
  if (!id) return null
  const found = db.prepare('SELECT id FROM task_options WHERE id = ?').get(id)
  return found ? found.id : null
}

function planOrNull(value) {
  const id = Number(value)
  if (!id) return null
  const found = db.prepare("SELECT id FROM budget_items WHERE id = ? AND stage = 'plan'").get(id)
  return found ? found.id : null
}
const AREAS = ['Coordinación', 'Finanzas', 'Compras', 'Cocina', 'Logística', 'Ambientación', 'Servicio', 'Comunicación', 'Regalos', 'Dinámicas']

function taskDetail(id) {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)
  if (!task) return null
  const optionsRaw = db.prepare('SELECT * FROM task_options WHERE task_id = ? ORDER BY id ASC').all(id).map(plain)
  const votesRaw = db
    .prepare('SELECT * FROM task_option_votes WHERE option_id IN (SELECT id FROM task_options WHERE task_id = ?)')
    .all(id)
    .map(plain)
  const votesByOption = new Map()
  for (const v of votesRaw) {
    if (!votesByOption.has(v.option_id)) votesByOption.set(v.option_id, [])
    votesByOption.get(v.option_id).push(v.member_id)
  }
  const options = optionsRaw.map((opt) => ({
    ...opt,
    votes: votesByOption.get(opt.id) || [],
    vote_count: (votesByOption.get(opt.id) || []).length,
  }))

  return {
    ...plain(task),
    assignees: db.prepare('SELECT member_id FROM task_assignees WHERE task_id = ?').all(id).map((r) => r.member_id),
    checklist: db.prepare('SELECT * FROM checklist_items WHERE task_id = ? ORDER BY position, id').all(id).map(plain),
    options,
  }
}

function setAssignees(taskId, memberIds) {
  db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(taskId)
  const insert = db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, member_id) VALUES (?, ?)')
  for (const raw of Array.isArray(memberIds) ? memberIds : []) {
    const id = memberOrNull(raw)
    if (id) insert.run(taskId, id)
  }
}

// ---------- bootstrap ----------

ev.get('/bootstrap', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const slug = currentSlug()
  res.json({
    ...getBootstrap(),
    seq: seqOf(slug),
    slug,
    me: { user: req.user, role: req.membership.role, member_id: req.membership.member_id, claimed: claimedMembers(slug) },
    // Amigo secreto: solo el resumen; las parejas se piden aparte y cada quien ve la suya.
    secreto: secretSummary(req),
  })
})

// La cuenta elige cuál imán es (o crea uno nuevo con su nombre de Google).
ev.post('/claim', (req, res) => {
  const slug = currentSlug()
  let memberId = Number(req.body?.member_id) || null
  if (memberId) {
    const exists = db.prepare('SELECT id FROM members WHERE id = ?').get(memberId)
    if (!exists) return res.status(404).json({ error: 'Ese integrante no existe' })
    if (claimedMembers(slug).includes(memberId) && req.membership.member_id !== memberId) {
      return res.status(409).json({ error: 'Ese imán ya es de otra cuenta' })
    }
  } else {
    memberId = addMemberFor(req.user)
  }
  setMemberLink(slug, req.user.id, memberId)
  req.membership = { ...req.membership, member_id: memberId }
  note(req, 'member', memberId, 'claim', `${req.user.name} entró al evento`)
  broadcast()
  res.json({ member_id: memberId })
})

// Solo quien organiza puede cambiar el código del evento.
ev.patch('/code', (req, res) => {
  if (req.membership.role !== 'admin') return res.status(403).json({ error: 'Solo quien organiza puede cambiar el código' })
  const code = String(req.body?.code || '').trim()
  if (code.length < MIN_CODE || code.length > MAX_CODE) {
    return res.status(400).json({ error: `El código debe tener entre ${MIN_CODE} y ${MAX_CODE} caracteres` })
  }
  setEventCode(currentSlug(), code)
  res.json({ ok: true })
})

ev.get('/stream', (req, res) => {
  const slug = currentSlug()
  const clients = clientsOf(slug)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  res.write('retry: 3000\n\n')
  res.write(`data: ${JSON.stringify({ type: 'hello', seq: seqOf(slug), at: nowIso() })}\n\n`)
  clients.add(res)
  // Latido con datos (no un comentario) para que la app sepa que la conexión vive.
  const heartbeat = setInterval(() => {
    try {
      res.write(`data: ${JSON.stringify({ type: 'ping', seq: seqOf(slug) })}\n\n`)
    } catch {
      /* se limpia al cerrar */
    }
  }, 25000)
  req.on('close', () => {
    clearInterval(heartbeat)
    clients.delete(res)
  })
})

// ---------- settings ----------

ev.patch('/settings', (req, res) => {
  const current = getSettings()
  const body = req.body || {}
  const next = {
    event_name: text(body.event_name, current.event_name) || current.event_name,
    event_date: dateOrNull(body.event_date) ?? current.event_date,
    event_time: text(body.event_time, current.event_time),
    location: text(body.location, current.location),
    guests: Math.max(1, Math.round(num(body.guests, current.guests))),
    team_size: Math.max(1, Math.round(num(body.team_size, current.team_size))),
    note: text(body.note, current.note),
    treasurer_id: body.treasurer_id === undefined ? current.treasurer_id : memberOrNull(body.treasurer_id),
  }
  db.prepare(
    `UPDATE settings SET event_name=?, event_date=?, event_time=?, location=?, guests=?, team_size=?, note=?, treasurer_id=?, updated_at=? WHERE id=1`,
  ).run(next.event_name, next.event_date, next.event_time, next.location, next.guests, next.team_size, next.note, next.treasurer_id, nowIso())
  note(req, 'settings', 1, 'update', 'Actualizó los datos del evento')
  broadcast()
  res.json({ settings: getSettings() })
})

// ---------- members ----------

ev.get('/members', (_req, res) => res.json(listMembers()))

ev.post('/members', (req, res) => {
  const body = req.body || {}
  const name = text(body.name)
  if (!name) return res.status(400).json({ error: 'El nombre es obligatorio' })
  const position = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM members').get().p
  const result = db
    .prepare(
      `INSERT INTO members (name, role, area, phone, email, color, is_lead, photo_url, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      name,
      text(body.role),
      text(body.area),
      text(body.phone),
      text(body.email),
      text(body.color) || '#E4572E',
      body.is_lead ? 1 : 0,
      imageData(body.photo_url),
      position,
      nowIso(),
    )
  const id = Number(result.lastInsertRowid)
  note(req, 'member', id, 'create', `Agregó a ${name} al equipo`)
  broadcast()
  res.status(201).json({ member: plain(db.prepare('SELECT * FROM members WHERE id = ?').get(id)) })
})

ev.patch('/members/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM members WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Integrante no encontrado' })
  const body = req.body || {}
  const next = {
    name: text(body.name, current.name) || current.name,
    role: text(body.role, current.role),
    area: text(body.area, current.area),
    phone: text(body.phone, current.phone),
    email: text(body.email, current.email),
    color: text(body.color, current.color),
    is_lead: body.is_lead === undefined ? current.is_lead : body.is_lead ? 1 : 0,
    photo_url: imageData(body.photo_url, current.photo_url || ''),
  }
  db.prepare('UPDATE members SET name=?, role=?, area=?, phone=?, email=?, color=?, is_lead=?, photo_url=? WHERE id=?').run(
    next.name,
    next.role,
    next.area,
    next.phone,
    next.email,
    next.color,
    next.is_lead,
    next.photo_url,
    id,
  )
  const onlyPhoto = Object.keys(body).length === 1 && body.photo_url !== undefined
  note(req, 'member', id, 'update', onlyPhoto ? `${next.name} actualizó su foto` : `Actualizó el perfil de ${next.name}`)
  broadcast()
  res.json({ member: plain(db.prepare('SELECT * FROM members WHERE id = ?').get(id)) })
})

ev.delete('/members/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM members WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Integrante no encontrado' })
  // Si era quien recibe los pagos, se quita la designación (si no, el borrado se rechaza).
  db.prepare('UPDATE settings SET treasurer_id = NULL WHERE treasurer_id = ?').run(id)
  secretBeforeMemberDelete(id)
  db.prepare('DELETE FROM members WHERE id = ?').run(id)
  clearMemberLink(currentSlug(), id)
  note(req, 'member', id, 'delete', `Retiró a ${current.name} del equipo`)
  broadcast()
  res.json({ ok: true })
})

// ---------- tasks ----------

ev.get('/tasks', (_req, res) => res.json(listTasks()))

ev.post('/tasks', (req, res) => {
  const body = req.body || {}
  const title = text(body.title)
  if (!title) return res.status(400).json({ error: 'El título es obligatorio' })
  const position = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM tasks').get().p
  const result = db
    .prepare(
      `INSERT INTO tasks (title, detail, area, status, priority, due_date, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      title,
      text(body.detail),
      text(body.area) || AREAS[0],
      oneOf(body.status, TASK_STATUS, 'pendiente'),
      oneOf(body.priority, PRIORITY, 'media'),
      dateOrNull(body.due_date),
      position,
      nowIso(),
      nowIso(),
    )
  const id = Number(result.lastInsertRowid)
  setAssignees(id, body.member_ids)

  const insertCheck = db.prepare(
    'INSERT INTO checklist_items (task_id, title, done, position, done_by, done_at) VALUES (?, ?, 0, ?, NULL, NULL)',
  )
  ;(Array.isArray(body.checklist) ? body.checklist : []).forEach((item, index) => {
    const titleText = text(typeof item === 'string' ? item : item?.title)
    if (titleText) insertCheck.run(id, titleText, index)
  })

  note(req, 'task', id, 'create', `Creó la actividad “${title}”`)
  broadcast()
  res.status(201).json({ task: taskDetail(id) })
})

ev.patch('/tasks/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Actividad no encontrada' })
  const body = req.body || {}
  const next = {
    title: text(body.title, current.title) || current.title,
    detail: body.detail === undefined ? current.detail : text(body.detail),
    area: text(body.area, current.area),
    status: oneOf(body.status, TASK_STATUS, current.status),
    priority: oneOf(body.priority, PRIORITY, current.priority),
    due_date: body.due_date === undefined ? current.due_date : dateOrNull(body.due_date),
  }
  db.prepare(
    'UPDATE tasks SET title=?, detail=?, area=?, status=?, priority=?, due_date=?, updated_at=? WHERE id=?',
  ).run(next.title, next.detail, next.area, next.status, next.priority, next.due_date, nowIso(), id)

  if (body.member_ids !== undefined) setAssignees(id, body.member_ids)

  if (next.status !== current.status) {
    const labels = { pendiente: 'pendiente', en_curso: 'en curso', bloqueada: 'bloqueada', hecha: 'terminada' }
    note(req, 'task', id, 'status', `Marcó “${next.title}” como ${labels[next.status]}`)
  } else {
    note(req, 'task', id, 'update', `Actualizó la actividad “${next.title}”`)
  }
  broadcast()
  res.json({ task: taskDetail(id) })
})

ev.delete('/tasks/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Actividad no encontrada' })
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id)
  note(req, 'task', id, 'delete', `Eliminó la actividad “${current.title}”`)
  broadcast()
  res.json({ ok: true })
})

ev.post('/tasks/:id/checklist', (req, res) => {
  const id = Number(req.params.id)
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id)
  if (!task) return res.status(404).json({ error: 'Actividad no encontrada' })
  const title = text(req.body?.title)
  if (!title) return res.status(400).json({ error: 'Escribe el nombre del paso' })
  const position = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM checklist_items WHERE task_id = ?').get(id).p
  const result = db
    .prepare('INSERT INTO checklist_items (task_id, title, done, position) VALUES (?, ?, 0, ?)')
    .run(id, title, position)
  broadcast()
  res.status(201).json({ item: plain(db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(Number(result.lastInsertRowid))) })
})

ev.patch('/checklist/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Paso no encontrado' })
  const body = req.body || {}
  const done = body.done === undefined ? current.done : body.done ? 1 : 0
  const title = text(body.title, current.title) || current.title
  const who = actor(req)
  db.prepare('UPDATE checklist_items SET title=?, done=?, done_by=?, done_at=? WHERE id=?').run(
    title,
    done,
    done ? who.id : null,
    done ? nowIso() : null,
    id,
  )
  const task = db.prepare('SELECT title FROM tasks WHERE id = ?').get(current.task_id)
  note(
    req,
    'task',
    current.task_id,
    'checklist',
    `${done ? 'Completó' : 'Reabrió'} el paso “${title}” de “${task?.title || ''}”`,
  )
  broadcast()
  res.json({ item: plain(db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(id)) })
})

ev.delete('/checklist/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM checklist_items WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Paso no encontrado' })
  db.prepare('DELETE FROM checklist_items WHERE id = ?').run(id)
  broadcast()
  res.json({ ok: true })
})

// ---------- task options & photo scouting & voting ----------

function optionDetail(id) {
  const opt = db.prepare('SELECT * FROM task_options WHERE id = ?').get(id)
  if (!opt) return null
  const votes = db
    .prepare('SELECT member_id FROM task_option_votes WHERE option_id = ? ORDER BY created_at ASC')
    .all(id)
    .map((r) => r.member_id)
  return {
    ...plain(opt),
    votes,
    vote_count: votes.length,
  }
}

ev.post('/tasks/:id/options', (req, res) => {
  const taskId = Number(req.params.id)
  const task = db.prepare('SELECT id, title FROM tasks WHERE id = ?').get(taskId)
  if (!task) return res.status(404).json({ error: 'Actividad no encontrada' })
  const body = req.body || {}
  const title = text(body.title)
  if (!title) return res.status(400).json({ error: 'Escribe el nombre del proveedor u opción' })
  const who = actor(req)
  const price = Math.max(0, num(body.price, 0))
  const detail = text(body.detail)
  // Igual que las constancias: solo foto en data URL, nunca un enlace externo.
  const imageUrl = imageData(body.image_url)

  const result = db
    .prepare(
      `INSERT INTO task_options (task_id, title, detail, price, image_url, created_by, created_by_name, is_winner, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    )
    .run(taskId, title, detail, price, imageUrl, who.id, who.name, nowIso())

  const optId = Number(result.lastInsertRowid)
  note(req, 'task', taskId, 'option', `Subió la opción “${title}” ${imageUrl ? 'con foto ' : ''}para “${task.title}”`)
  linkReceiptsToPhotos()
  broadcast()
  res.status(201).json({ option: optionDetail(optId) })
})

ev.post('/options/:id/vote', (req, res) => {
  const optionId = Number(req.params.id)
  const opt = db
    .prepare('SELECT o.*, t.title AS task_title FROM task_options o JOIN tasks t ON t.id = o.task_id WHERE o.id = ?')
    .get(optionId)
  if (!opt) return res.status(404).json({ error: 'Opción no encontrada' })
  const who = actor(req)
  if (!who.id) return res.status(400).json({ error: 'Elige quién eres arriba para poder votar' })

  const existing = db
    .prepare('SELECT 1 FROM task_option_votes WHERE option_id = ? AND member_id = ?')
    .get(optionId, who.id)
  let voted = false
  if (existing) {
    db.prepare('DELETE FROM task_option_votes WHERE option_id = ? AND member_id = ?').run(optionId, who.id)
    voted = false
  } else {
    db.prepare('INSERT INTO task_option_votes (option_id, member_id, created_at) VALUES (?, ?, ?)').run(
      optionId,
      who.id,
      nowIso(),
    )
    voted = true
  }

  note(
    req,
    'task',
    opt.task_id,
    'vote',
    `${voted ? 'Votó por' : 'Quitó su voto de'} la opción “${opt.title}” de “${opt.task_title}”`,
  )
  broadcast()
  res.json({ ok: true, option: optionDetail(optionId) })
})

ev.patch('/options/:id/winner', (req, res) => {
  const optionId = Number(req.params.id)
  const opt = db
    .prepare('SELECT o.*, t.title AS task_title FROM task_options o JOIN tasks t ON t.id = o.task_id WHERE o.id = ?')
    .get(optionId)
  if (!opt) return res.status(404).json({ error: 'Opción no encontrada' })
  const isWinner = req.body?.is_winner ? 1 : 0

  if (isWinner) {
    db.prepare('UPDATE task_options SET is_winner = 0 WHERE task_id = ?').run(opt.task_id)
  }
  db.prepare('UPDATE task_options SET is_winner = ? WHERE id = ?').run(isWinner, optionId)

  note(
    req,
    'task',
    opt.task_id,
    'option_winner',
    isWinner
      ? `Eligió la opción “${opt.title}” como ganadora para “${opt.task_title}”`
      : `Quitó a “${opt.title}” como opción ganadora`,
  )
  broadcast()
  res.json({ ok: true, option: optionDetail(optionId) })
})

ev.delete('/options/:id', (req, res) => {
  const optionId = Number(req.params.id)
  const opt = db
    .prepare('SELECT o.*, t.title AS task_title FROM task_options o JOIN tasks t ON t.id = o.task_id WHERE o.id = ?')
    .get(optionId)
  if (!opt) return res.status(404).json({ error: 'Opción no encontrada' })
  db.prepare('DELETE FROM task_options WHERE id = ?').run(optionId)
  note(req, 'task', opt.task_id, 'option_delete', `Eliminó la opción “${opt.title}” de “${opt.task_title}”`)
  broadcast()
  res.json({ ok: true })
})

// ---------- agreements ----------

ev.get('/agreements', (_req, res) => res.json(db.prepare('SELECT * FROM agreements ORDER BY id').all().map(plain)))

ev.post('/agreements', (req, res) => {
  const body = req.body || {}
  const title = text(body.title)
  if (!title) return res.status(400).json({ error: 'El acuerdo necesita un título' })
  const result = db
    .prepare(
      `INSERT INTO agreements (title, detail, status, owner_id, due_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      title,
      text(body.detail),
      oneOf(body.status, AGREEMENT_STATUS, 'propuesto'),
      memberOrNull(body.owner_id),
      dateOrNull(body.due_date),
      nowIso(),
      nowIso(),
    )
  const id = Number(result.lastInsertRowid)
  note(req, 'agreement', id, 'create', `Registró el acuerdo “${title}”`)
  broadcast()
  res.status(201).json({ agreement: plain(db.prepare('SELECT * FROM agreements WHERE id = ?').get(id)) })
})

ev.patch('/agreements/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM agreements WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Acuerdo no encontrado' })
  const body = req.body || {}
  const next = {
    title: text(body.title, current.title) || current.title,
    detail: body.detail === undefined ? current.detail : text(body.detail),
    status: oneOf(body.status, AGREEMENT_STATUS, current.status),
    owner_id: body.owner_id === undefined ? current.owner_id : memberOrNull(body.owner_id),
    due_date: body.due_date === undefined ? current.due_date : dateOrNull(body.due_date),
  }
  db.prepare('UPDATE agreements SET title=?, detail=?, status=?, owner_id=?, due_date=?, updated_at=? WHERE id=?').run(
    next.title,
    next.detail,
    next.status,
    next.owner_id,
    next.due_date,
    nowIso(),
    id,
  )
  const labels = { propuesto: 'propuesto', acordado: 'acordado', cumplido: 'cumplido' }
  note(
    req,
    'agreement',
    id,
    next.status !== current.status ? 'status' : 'update',
    next.status !== current.status
      ? `Marcó el acuerdo “${next.title}” como ${labels[next.status]}`
      : `Actualizó el acuerdo “${next.title}”`,
  )
  broadcast()
  res.json({ agreement: plain(db.prepare('SELECT * FROM agreements WHERE id = ?').get(id)) })
})

ev.delete('/agreements/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM agreements WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Acuerdo no encontrado' })
  db.prepare('DELETE FROM agreements WHERE id = ?').run(id)
  note(req, 'agreement', id, 'delete', `Eliminó el acuerdo “${current.title}”`)
  broadcast()
  res.json({ ok: true })
})

// ---------- budget ----------

ev.get('/budget', (_req, res) => res.json(db.prepare('SELECT * FROM budget_items ORDER BY id').all().map(plain)))

ev.post('/budget', (req, res) => {
  const body = req.body || {}
  const concept = text(body.concept)
  if (!concept) return res.status(400).json({ error: 'Escribe el concepto del movimiento' })
  const result = db
    .prepare(
      `INSERT INTO budget_items (kind, concept, amount, status, owner_id, due_date, note, receipt_url, category, stage, plan_id, option_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      oneOf(body.kind, ['ingreso', 'gasto'], 'gasto'),
      concept,
      Math.max(0, num(body.amount, 0)),
      oneOf(body.status, BUDGET_STATUS, 'pendiente'),
      memberOrNull(body.owner_id),
      dateOrNull(body.due_date),
      text(body.note),
      imageData(body.receipt_url),
      categoryFor(body),
      oneOf(body.stage, BUDGET_STAGE, 'real'),
      oneOf(body.stage, BUDGET_STAGE, 'real') === 'real' ? planOrNull(body.plan_id) : null,
      optionOrNull(body.option_id),
      nowIso(),
    )
  const id = Number(result.lastInsertRowid)
  const amountText = `S/ ${Math.max(0, num(body.amount, 0)).toFixed(2)}`
  note(
    req,
    'budget',
    id,
    'create',
    body.category === 'cuota'
      ? `Subió la constancia de “${concept}” (${amountText})`
      : `Registró “${concept}” en el presupuesto (${amountText})`,
  )
  broadcast()
  linkReceiptsToPhotos()
  res.status(201).json({ item: plain(db.prepare('SELECT * FROM budget_items WHERE id = ?').get(id)) })
})

ev.patch('/budget/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM budget_items WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Movimiento no encontrado' })
  const body = req.body || {}
  const next = {
    kind: oneOf(body.kind, ['ingreso', 'gasto'], current.kind),
    concept: text(body.concept, current.concept) || current.concept,
    amount: body.amount === undefined ? current.amount : Math.max(0, num(body.amount, current.amount)),
    status: oneOf(body.status, BUDGET_STATUS, current.status),
    owner_id: body.owner_id === undefined ? current.owner_id : memberOrNull(body.owner_id),
    due_date: body.due_date === undefined ? current.due_date : dateOrNull(body.due_date),
    note: body.note === undefined ? current.note : text(body.note),
    receipt_url: imageData(body.receipt_url, current.receipt_url || ''),
    category: categoryFor(
      { ...body, kind: body.kind ?? current.kind, concept: body.concept ?? current.concept, stage: body.stage ?? current.stage },
      current.category || '',
    ),
    stage: oneOf(body.stage, BUDGET_STAGE, current.stage || 'real'),
    plan_id: body.plan_id === undefined ? current.plan_id : planOrNull(body.plan_id),
  }
  if (next.stage === 'plan' || next.plan_id === id) next.plan_id = null
  // Si cambia el monto o la foto, la validación anterior ya no aplica.
  const revalidate = next.amount !== current.amount || next.receipt_url !== (current.receipt_url || '')
  db.prepare(
    'UPDATE budget_items SET kind=?, concept=?, amount=?, status=?, owner_id=?, due_date=?, note=?, receipt_url=?, category=?, stage=?, plan_id=? WHERE id=?',
  ).run(
    next.kind,
    next.concept,
    next.amount,
    next.status,
    next.owner_id,
    next.due_date,
    next.note,
    next.receipt_url,
    next.category,
    next.stage,
    next.plan_id,
    id,
  )
  if (revalidate) db.prepare('UPDATE budget_items SET validated_by=NULL, validated_at=NULL WHERE id=?').run(id)
  note(req, 'budget', id, 'update', `Actualizó “${next.concept}” en el presupuesto`)
  broadcast()
  linkReceiptsToPhotos()
  res.json({ item: plain(db.prepare('SELECT * FROM budget_items WHERE id = ?').get(id)) })
})

ev.get('/budget/:id/receipt', (req, res) => {
  const row = db.prepare('SELECT receipt_url FROM budget_items WHERE id = ?').get(Number(req.params.id))
  if (!row) return res.status(404).json({ error: 'Movimiento no encontrado' })
  res.setHeader('Cache-Control', 'private, max-age=300')
  res.json({ receipt_url: row.receipt_url || '' })
})

// Cualquier integrante puede validar una constancia después de verla.
ev.post('/budget/:id/validate', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM budget_items WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Movimiento no encontrado' })
  const who = actor(req)
  const undo = req.body?.validated === false
  if (!undo && !who.id) return res.status(400).json({ error: 'Elige tu imán para validar' })
  db.prepare('UPDATE budget_items SET validated_by=?, validated_at=? WHERE id=?').run(
    undo ? null : who.id,
    undo ? null : nowIso(),
    id,
  )
  note(
    req,
    'budget',
    id,
    'validate',
    undo ? `Quitó la validación de “${current.concept}”` : `Validó la constancia de “${current.concept}” (S/ ${Number(current.amount).toFixed(2)})`,
  )
  broadcast()
  res.json({ ok: true })
})

ev.delete('/budget/:id', (req, res) => {
  const id = Number(req.params.id)
  const current = db.prepare('SELECT * FROM budget_items WHERE id = ?').get(id)
  if (!current) return res.status(404).json({ error: 'Movimiento no encontrado' })
  db.prepare('DELETE FROM budget_items WHERE id = ?').run(id)
  note(req, 'budget', id, 'delete', `Eliminó “${current.concept}” del presupuesto`)
  broadcast()
  res.json({ ok: true })
})

// ---------- lectura de constancias y cotizaciones (Claude; el OCR de respaldo) ----------

const MAX_AI_READS = 60 // por persona, cada 15 minutos

ev.post('/ocr/scrape', async (req, res) => {
  // Solo fotos en data URL: una dirección o una ruta haría que el servidor descargue o lea archivos.
  const image = imageData(req.body?.image)
  if (!image) return res.status(400).json({ error: 'La imagen no tiene un formato válido' })
  // La lectura con Claude cuesta por imagen: pasado el tope por persona, sigue solo con el OCR.
  const key = `lectura:${req.user.id}`
  const ai = !tooManyAttempts(key, MAX_AI_READS)
  failAttempt(key)
  try {
    const { usage, ...result } = await scrapeQuoteImage(image, { ai })
    recordRead({ user: req.user, kind: 'evento', slug: req.params.slug, source: result.ok ? result.source : 'sin lectura', usage })
    res.json(result)
  } catch {
    res.status(500).json({ error: 'Error al escanear la imagen' })
  }
})


// ---------- activity log / live alerts & kudos ----------

ev.post('/activity', (req, res) => {
  const body = req.body || {}
  const detail = text(body.detail)
  if (!detail) return res.status(400).json({ error: 'Detalle requerido' })
  const entity = text(body.entity, 'general')
  const action = text(body.action, 'nota')
  const entityId = body.entityId ? Number(body.entityId) : null
  note(req, entity, entityId, action, detail)
  broadcast()
  res.json({ ok: true })
})

// ---------- presence & traffic tracking (solo coordinación) ----------

ev.post('/presence', (req, res) => {
  const who = actor(req)
  if (who.id) {
    const viewName = text(req.body?.view, 'Pizarra')
    touchPresence(who.id, who.name, req.get('user-agent'), viewName)
  }
  res.json({ ok: true })
})

ev.get('/presence/stats', (req, res) => {
  const members = listMembers()
  const presenceList = db.prepare('SELECT * FROM member_presence').all().map(plain)
  const presenceMap = new Map(presenceList.map((p) => [p.member_id, p]))

  const actionsList = db
    .prepare('SELECT actor_id, COUNT(*) as c FROM activity_log WHERE actor_id IS NOT NULL GROUP BY actor_id')
    .all()
  const actionsMap = new Map(actionsList.map((a) => [a.actor_id, a.c]))

  const now = Date.now()
  const ONLINE_THRESHOLD_MS = 2.5 * 60 * 1000 // 2.5 minutos
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayMs = todayStart.getTime()

  let onlineCount = 0
  let activeTodayCount = 0
  let neverCount = 0

  const memberStats = members.map((m) => {
    const p = presenceMap.get(m.id)
    const lastSeenMs = p ? new Date(p.last_seen_at).getTime() : 0
    const isOnline = lastSeenMs > 0 && now - lastSeenMs <= ONLINE_THRESHOLD_MS
    const isToday = lastSeenMs >= todayMs

    if (isOnline) onlineCount++
    if (isToday) activeTodayCount++
    if (!p) neverCount++

    return {
      id: m.id,
      name: m.name,
      color: m.color,
      role: m.role,
      is_lead: m.is_lead,
      is_online: isOnline,
      last_seen_at: p?.last_seen_at || null,
      device: p?.device || 'Desconocido',
      total_visits: p?.total_visits || 0,
      last_view: p?.last_view || '',
      actions_count: actionsMap.get(m.id) || 0,
    }
  })

  const recentViews = db.prepare('SELECT * FROM page_views ORDER BY id DESC LIMIT 20').all().map(plain)

  res.json({
    summary: {
      total: members.length,
      online: onlineCount,
      active_today: activeTodayCount,
      never: neverCount,
    },
    members: memberStats,
    recent_views: recentViews,
  })
})

// ---------- amigo secreto ----------

mountSecreto(ev, { note, broadcast, text, num, dateOrNull })

// ---------- import / export ----------

ev.get('/export', (_req, res) => {
  // El respaldo sí incluye las fotos de constancias.
  const payload = { ...getBootstrap(), budget: listBudget({ full: true }) }
  const name = currentSlug() || 'juntay-evento'
  res.setHeader('Content-Disposition', `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.json"`)
  res.json(payload)
})

const MAX_IMPORT_ROWS = 5000
const list = (value) => (Array.isArray(value) ? value : [])
/** Cuenta todas las filas que crearía la copia, anidadas incluidas. */
function importSize(data) {
  let rows = list(data.members).length + list(data.agreements).length + list(data.budget).length
  for (const task of list(data.tasks)) {
    rows += 1 + list(task?.assignees).length + list(task?.checklist).length
    for (const opt of list(task?.options)) rows += 1 + list(opt?.votes).length
  }
  return rows
}

ev.post('/import', (req, res) => {
  const data = req.body
  if (!data || !Array.isArray(data.members) || !Array.isArray(data.tasks)) {
    return res.status(400).json({ error: 'El archivo no tiene el formato esperado' })
  }
  // Importar reemplaza a todo el equipo y eso borraría en cascada el amigo secreto (que no viaja en la copia).
  if (secretGameExists()) {
    return res.status(409).json({ error: 'Hay un amigo secreto en este evento. Quien lo organiza debe cancelarlo antes de importar una copia.' })
  }
  // La importación corre de un tirón en el único proceso: una copia gigante lo dejaría bloqueado para todos.
  if (importSize(data) > MAX_IMPORT_ROWS) {
    return res.status(413).json({ error: 'La copia es demasiado grande para un evento' })
  }
  db.exec('BEGIN')
  try {
    db.exec(`
      DELETE FROM task_option_votes;
      DELETE FROM task_options;
      DELETE FROM task_assignees;
      DELETE FROM checklist_items;
      DELETE FROM tasks;
      DELETE FROM agreements;
      DELETE FROM budget_items;
      DELETE FROM activity_log;
      DELETE FROM members;
    `)
    const insertMember = db.prepare(
      `INSERT INTO members (id, name, role, area, phone, email, color, is_lead, photo_url, position, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    data.members.forEach((member, index) => {
      insertMember.run(
        Number(member.id) || index + 1,
        text(member.name, 'Integrante'),
        text(member.role),
        text(member.area),
        text(member.phone),
        text(member.email),
        text(member.color) || '#E4572E',
        member.is_lead ? 1 : 0,
        imageData(member.photo_url),
        index,
        nowIso(),
      )
    })
    const insertTask = db.prepare(
      `INSERT INTO tasks (id, title, detail, area, status, priority, due_date, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertAssignee = db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, member_id) VALUES (?, ?)')
    const insertCheck = db.prepare(
      'INSERT INTO checklist_items (task_id, title, done, position) VALUES (?, ?, ?, ?)',
    )
    const insertOption = db.prepare(
      `INSERT INTO task_options (id, task_id, title, detail, price, image_url, created_by, created_by_name, is_winner, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertVote = db.prepare('INSERT OR IGNORE INTO task_option_votes (option_id, member_id, created_at) VALUES (?, ?, ?)')

    data.tasks.forEach((task, index) => {
      const taskId = Number(task.id) || index + 1
      insertTask.run(
        taskId,
        text(task.title, 'Actividad'),
        text(task.detail),
        text(task.area) || AREAS[0],
        oneOf(task.status, TASK_STATUS, 'pendiente'),
        oneOf(task.priority, PRIORITY, 'media'),
        dateOrNull(task.due_date),
        index,
        nowIso(),
        nowIso(),
      )
      ;(task.assignees || []).forEach((memberId) => insertAssignee.run(taskId, Number(memberId)))
      ;(task.checklist || []).forEach((item, itemIndex) => {
        insertCheck.run(taskId, text(item.title), item.done ? 1 : 0, itemIndex)
      })
      ;(task.options || []).forEach((opt, optIndex) => {
        const optId = Number(opt.id) || Number(`${taskId}${optIndex + 1}`)
        insertOption.run(
          optId,
          taskId,
          text(opt.title, 'Opción'),
          text(opt.detail),
          Math.max(0, num(opt.price, 0)),
          imageData(opt.image_url),
          memberOrNull(opt.created_by),
          text(opt.created_by_name),
          opt.is_winner ? 1 : 0,
          opt.created_at || nowIso(),
        )
        ;(opt.votes || []).forEach((voterId) => {
          insertVote.run(optId, Number(voterId), nowIso())
        })
      })
    })
    const insertAgreement = db.prepare(
      `INSERT INTO agreements (id, title, detail, status, owner_id, due_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    ;(data.agreements || []).forEach((agreement, index) => {
      insertAgreement.run(
        Number(agreement.id) || index + 1,
        text(agreement.title, 'Acuerdo'),
        text(agreement.detail),
        oneOf(agreement.status, AGREEMENT_STATUS, 'propuesto'),
        agreement.owner_id ? Number(agreement.owner_id) : null,
        dateOrNull(agreement.due_date),
        nowIso(),
        nowIso(),
      )
    })
    const insertBudget = db.prepare(
      `INSERT INTO budget_items (id, kind, concept, amount, status, owner_id, due_date, note, receipt_url, category, validated_by, validated_at, stage, plan_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    ;(data.budget || []).forEach((item, index) => {
      insertBudget.run(
        Number(item.id) || index + 1,
        oneOf(item.kind, ['ingreso', 'gasto'], 'gasto'),
        text(item.concept, 'Movimiento'),
        Math.max(0, num(item.amount, 0)),
        oneOf(item.status, BUDGET_STATUS, 'pendiente'),
        item.owner_id ? Number(item.owner_id) : null,
        dateOrNull(item.due_date),
        text(item.note),
        imageData(item.receipt_url),
        oneOf(item.category, BUDGET_CATEGORY, ''),
        item.validated_by ? Number(item.validated_by) : null,
        item.validated_at ? text(item.validated_at) : null,
        // Respaldos antiguos sin etapa: lo pendiente y sin constancia es presupuesto inicial.
        oneOf(item.stage, BUDGET_STAGE, item.status !== 'hecho' && !item.receipt_url && !item.category ? 'plan' : 'real'),
        item.plan_id ? Number(item.plan_id) : null,
        item.created_at ? text(item.created_at) : nowIso(),
      )
    })
    if (data.settings) {
      db.prepare(
        `UPDATE settings SET event_name=?, event_date=?, event_time=?, location=?, guests=?, team_size=?, note=?, updated_at=? WHERE id=1`,
      ).run(
        text(data.settings.event_name, 'Al Fin Desayuno') || 'Al Fin Desayuno',
        dateOrNull(data.settings.event_date) ?? '',
        text(data.settings.event_time, '08:30'),
        text(data.settings.location),
        Math.max(1, Math.round(num(data.settings.guests, 80))),
        Math.max(1, Math.round(num(data.settings.team_size, 16))),
        text(data.settings.note),
        nowIso(),
      )
    }
    note(req, 'app', null, 'import', 'Importó una copia de seguridad')
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    return res.status(400).json({ error: `No se pudo importar: ${error.message}` })
  }
  broadcast()
  res.json(getBootstrap())
})

// Si el celular comparte antes de que la app quede instalada en caché, al menos abre la app.
app.post('/compartir', (_req, res) => res.redirect(303, '/?compartido=0'))

// Visitas de cada página, con o sin sesión (para el panel /admin).
mountVisits(app, { sessionUser, readCookie })

// Panel de administración: visitas, personas e historial (solo con ADMIN_KEY).
mountAdmin(app, { tooManyAttempts, failAttempt })

// Tiempo real de la cuenta personal (Mis finanzas, correos, fotos y lista de eventos).
mountRealtime(app, { requireUser })

// Finanzas personales de cada cuenta: ingresos, gastos e inversiones, con lectura de boletas.
mountFinanzas(app, { requireUser, tooManyAttempts, failAttempt })

// Fotos por ordenar: se toman con la cámara y después van a las finanzas o a un evento.
mountFotos(app, { requireUser })

// Correos por revisar: lo que cada persona reenvía a su dirección privada (banco, Yape, delivery) o sincroniza de Gmail.
// Al llegar, cada correo se lee y se anota solo en Mis finanzas (registerMail); la persona solo confirma.
mountCorreo(app, { requireUser, onMail: registerMail })

// Pago de los planes con Culqi (tarjeta o Yape).
mountPagos(app, { requireUser, tooManyAttempts, failAttempt })

// ---------- static ----------

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false }))
  // Política de privacidad: página aparte, pública (la pide Google para el ingreso con su cuenta).
  app.get('/privacidad', (_req, res) => res.sendFile(path.join(DIST, 'privacidad.html')))
  // Términos y condiciones de uso: también pública.
  app.get('/terminos', (_req, res) => res.sendFile(path.join(DIST, 'terminos.html')))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next()
    res.sendFile(path.join(DIST, 'index.html'))
  })
}

app.use((err, _req, res, _next) => {
  console.error(err)
  res.status(500).json({ error: err?.message || 'Error del servidor' })
})

const server = app.listen(PORT, HOST, () => {
  console.log(`[juntay] API y web en http://localhost:${PORT}`)
  console.log(GOOGLE_CLIENT_ID ? '[juntay] Ingreso con Google activo' : '[juntay] Sin GOOGLE_CLIENT_ID: se entra con el nombre')
})

let shuttingDown = false
function shutdownServer(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[juntay] Recibido ${signal}, cerrando conexiones…`)
  for (const clients of sseClients.values()) {
    for (const res of clients) {
      try {
        res.end()
      } catch {
        /* ya cerrada */
      }
    }
  }
  sseClients.clear()
  closeAllUserStreams()
  server.close(() => {
    closeAllEventDbs()
    closePlatformDb()
    process.exit(0)
  })
  setTimeout(() => {
    closeAllEventDbs()
    closePlatformDb()
    process.exit(0)
  }, 5000).unref()
}

process.on('SIGTERM', () => shutdownServer('SIGTERM'))
process.on('SIGINT', () => shutdownServer('SIGINT'))
