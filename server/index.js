import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  closePlatformDb,
  createNameUser,
  getUser,
  isVerified,
  permissionsOf,
  recordHistory,
  sessionSecret,
  setCommercial,
  signInVerified,
  upsertGoogleUser,
} from './platform.js'
import { boardCard, mountBoards } from './boards.js'
import { mountAdmin } from './admin.js'
import { linkVisitor, mountVisits } from './visits.js'
import { EMAIL_VERIFY, checkLoginCode, sendLoginCode } from './mail.js'
import { AI_ENABLED } from './latex.js'
import { budgetOf, planList } from './usage.js'
import { PAY_ENABLED, mountPagos } from './pagos.js'

/*
 * Juntay: la pizarra para dar clase, tomar apuntes y compartirlos.
 * Este servidor guarda las cuentas (Google o correo con código), las carpetas y pizarras de cada
 * cuenta, los permisos para compartir y lee la letra a mano con Claude. También sirve la web.
 * La app anterior (eventos y finanzas) quedó archivada en la rama juntay-eventos-finanzas;
 * sus datos siguen en el disco sin tocarse.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'
const DIST = path.join(here, '..', 'dist')

const app = express()
app.disable('x-powered-by')
// Detrás del proxy de Render, para saber si la conexión es https.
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

// Dominio propio (PUBLIC_URL, p. ej. https://juntay.pe): quien entra por la dirección de Render
// pasa al dominio en la misma página. /api/health queda libre para el chequeo de Render.
const PUBLIC_URL = String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '')
const PUBLIC_HOST = PUBLIC_URL ? new URL(PUBLIC_URL).host.toLowerCase() : ''
app.use((req, res, next) => {
  const host = String(req.get('host') || '').toLowerCase()
  if (!PUBLIC_HOST || host === PUBLIC_HOST || !host.endsWith('.onrender.com') || req.path === '/api/health') return next()
  if (req.path.startsWith('/api/')) return res.status(421).json({ error: 'La app se mudó a otra dirección', moved: PUBLIC_URL })
  res.redirect(req.method === 'GET' || req.method === 'HEAD' ? 301 : 308, PUBLIC_URL + req.originalUrl)
})

// La app de Android (Capacitor) abre su copia desde https://localhost y llama a la API de este dominio
// con su sesión en la cabecera Authorization (no con cookie). Solo esos orígenes pasan CORS.
const NATIVE_ORIGINS = new Set(
  String(process.env.NATIVE_ORIGINS || 'https://localhost,capacitor://localhost')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
)
app.use('/api', (req, res, next) => {
  const origin = req.get('origin')
  if (origin && NATIVE_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    res.setHeader('Access-Control-Max-Age', '600')
  }
  if (req.method === 'OPTIONS') return res.status(204).end()
  next()
})

// Una pizarra con fotos y modelos 3D puede pesar bastante: hasta 40 MB por petición.
app.use(express.json({ limit: '40mb' }))

const bearer = (req) => {
  const h = String(req.get('authorization') || '')
  return h.startsWith('Bearer ') ? h.slice(7).trim() : ''
}

// Protección CSRF para escrituras con cookie de sesión: comprueba que la petición salga del mismo sitio.
// Con la sesión en la cabecera Authorization (app de Android) no hay riesgo: otro sitio no puede ponerla.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
  if (bearer(req)) return next()
  const origin = req.get('origin')
  const host = String(req.get('host') || '').toLowerCase()
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase()
      // En desarrollo Vite (:5173) reenvía a :8787.
      const localDev = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(originHost) && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
      if (originHost !== host && !localDev && !NATIVE_ORIGINS.has(origin)) return res.status(403).json({ error: 'Origen no permitido' })
    } catch {
      return res.status(403).json({ error: 'Origen no válido' })
    }
  } else if (req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Petición entre sitios no permitida' })
  }
  next()
})

// ---------- sesiones y cuentas ----------
// Se entra con Google (GOOGLE_CLIENT_ID) o con un código que llega al correo (Resend).
// Sin ninguno configurado (en local), con nombre y correo.
// La sesión es un valor firmado: en la web va en una cookie HttpOnly; en la app de Android, en Authorization.

const GOOGLE_CLIENT_ID = String(process.env.GOOGLE_CLIENT_ID || '').trim()
// Solo cuando no hay otra forma de entrar (en local). Con Google o correo nunca: cada cuenta sin
// verificar trae saldo de lectura con Claude, y crear muchas sería gastar a costa de Juntay.
const NAME_LOGIN = !GOOGLE_CLIENT_ID && !EMAIL_VERIFY
const SESSION_COOKIE = 'juntay_session'
const SESSION_DAYS = 120
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000
const attempts = new Map()
setInterval(() => {
  const now = Date.now()
  for (const [key, record] of attempts) if (now - record.first >= ATTEMPT_WINDOW_MS) attempts.delete(key)
}, ATTEMPT_WINDOW_MS).unref()

/** Límite de intentos por ventana de 15 minutos. */
function tooManyAttempts(key, max = 10) {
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

function setSessionCookie(req, res, token, maxAge) {
  const secure = req.secure ? '; Secure' : ''
  res.append('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`)
}

/** Abre la sesión y devuelve el valor firmado (la app de Android lo guarda; la web usa la cookie). */
function startSession(req, res, userId, how = '') {
  recordHistory(userId, 'ingreso', '', how ? `Inició sesión con ${how}` : 'Inició sesión')
  linkVisitor(req, userId, readCookie)
  const exp = Date.now() + SESSION_DAYS * 86400000
  const value = `${userId}.${exp}`
  const token = `${value}.${sign(value)}`
  setSessionCookie(req, res, token, SESSION_DAYS * 86400)
  return token
}

const sessionToken = (req) => bearer(req) || readCookie(req, SESSION_COOKIE)

function sessionUser(req) {
  const [id, exp, mac] = sessionToken(req).split('.')
  if (!id || !exp || !mac || Number(exp) < Date.now() || !sameSecret(mac, sign(`${id}.${exp}`))) return null
  // Con la comprobación de correo activa, una cuenta sin correo comprobado debe volver a entrar con su código.
  if (EMAIL_VERIFY && !isVerified(Number(id))) return null
  return getUser(Number(id)) || null
}

// La cookie se renueva sola con el uso: quien abre Juntay al menos una vez cada 120 días no vuelve a entrar.
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth/') || bearer(req)) return next()
  const [id, exp, mac] = readCookie(req, SESSION_COOKIE).split('.')
  const left = Number(exp) - Date.now()
  if (id && mac && left > 0 && left < (SESSION_DAYS - 1) * 86400000 && sameSecret(mac, sign(`${id}.${exp}`))) {
    const value = `${id}.${Date.now() + SESSION_DAYS * 86400000}`
    setSessionCookie(req, res, `${value}.${sign(value)}`, SESSION_DAYS * 86400)
  }
  next()
})

function requireUser(req, res, next) {
  const user = sessionUser(req)
  if (!user) return res.status(401).json({ error: 'Inicia sesión para continuar.', reason: 'login' })
  req.user = user
  next()
}
function optionalUser(req, _res, next) {
  req.user = sessionUser(req)
  next()
}

const text = (value, max = 2000) => String(value ?? '').trim().slice(0, max)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
// Adónde volver después de entrar con el enlace del correo: solo una pizarra o una carpeta de Juntay.
const safeNext = (value) => (typeof value === 'string' && /^\/#\/(b|c)\/[\w-]{1,40}$/.test(value) ? value : '')

const VERSION = (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || 'local'
app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'juntay', version: VERSION, ai: AI_ENABLED }))

app.get('/api/config', (_req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID, nameLogin: NAME_LOGIN, emailVerify: EMAIL_VERIFY, ai: AI_ENABLED, pay: PAY_ENABLED, plans: planList() }))

app.get('/api/me', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const user = sessionUser(req)
  if (!user) return res.status(401).json({ error: 'Inicia sesión para continuar.', reason: 'login' })
  const budget = budgetOf(user.id)
  res.json({ user, plan: { id: budget.plan, label: budget.label, left: budget.left, cap: budget.cap, pages: budget.pages, until: budget.until } })
})

app.post('/api/auth/google', async (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(400).json({ error: 'El ingreso con Google no está configurado.' })
  const rateKey = `authgoogle:${req.ip}`
  if (tooManyAttempts(rateKey, 25)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' })
  const credential = String(req.body?.credential || '')
  if (!credential || credential.length > 8192) {
    failAttempt(rateKey)
    return res.status(400).json({ error: 'Credencial no válida.' })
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
      return res.status(401).json({ error: 'No se pudo verificar tu cuenta de Google.' })
    }
    const userId = upsertGoogleUser({
      sub: info.sub,
      email: info.email || '',
      name: info.name || info.email || 'Profe',
      picture: info.picture || '',
      emailVerified: info.email_verified === true || info.email_verified === 'true',
    })
    if (req.body?.commercial === true) setCommercial(userId, true)
    const token = startSession(req, res, userId, 'Google')
    res.json({ user: getUser(userId), token })
  } catch {
    res.status(502).json({ error: 'No se pudo hablar con Google. Intenta de nuevo.' })
  }
})

// Solo en local (sin Google ni correo configurados): entrar con nombre y correo, sin comprobarlo.
app.post('/api/auth/name', (req, res) => {
  if (!NAME_LOGIN) return res.status(403).json({ error: 'Te enviaremos un código a tu correo para entrar.' })
  const rateKey = `authname:${req.ip}`
  if (tooManyAttempts(rateKey, 12)) return res.status(429).json({ error: 'Demasiados registros seguidos. Espera unos minutos.' })
  const name = text(req.body?.name, 60)
  const email = String(req.body?.email || '').trim().toLowerCase()
  if (!name) return res.status(400).json({ error: 'Escribe tu nombre.' })
  if (email.length > 254 || !EMAIL.test(email)) return res.status(400).json({ error: 'Escribe un correo válido.' })
  failAttempt(rateKey)
  const userId = createNameUser({ name, email, newsOptIn: req.body?.news === true, commercial: req.body?.commercial === true })
  const token = startSession(req, res, userId, 'nombre y correo')
  res.json({ user: getUser(userId), token })
})

// Paso 1: nombre y correo → llega un código y un enlace al correo.
app.post('/api/auth/email/start', async (req, res) => {
  if (!EMAIL_VERIFY) return res.status(404).json({ error: 'No disponible.' })
  const name = text(req.body?.name, 60)
  const email = String(req.body?.email || '').trim().toLowerCase()
  if (!name) return res.status(400).json({ error: 'Escribe tu nombre.' })
  if (email.length > 254 || !EMAIL.test(email)) return res.status(400).json({ error: 'Escribe un correo válido.' })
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
  if (!EMAIL_VERIFY) return res.status(404).json({ error: 'No disponible.' })
  const key = `verify:${req.ip}`
  if (tooManyAttempts(key, 20)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' })
  const email = String(req.body?.email || '').trim().toLowerCase()
  const token = typeof req.body?.token === 'string' ? req.body.token.slice(0, 100) : ''
  if (!token && !EMAIL.test(email)) return res.status(400).json({ error: 'Escribe un correo válido.' })
  const result = checkLoginCode({ email, code: req.body?.code, token })
  if (result.error) {
    failAttempt(key)
    return res.status(401).json({ error: result.error })
  }
  const userId = signInVerified({ name: result.name, email: result.email, newsOptIn: result.news, commercial: result.commercial })
  const session = startSession(req, res, userId, token ? 'enlace del correo' : 'código del correo')
  res.json({ user: getUser(userId), token: session, next: result.next })
})

app.post('/api/auth/logout', (req, res) => {
  const secure = req.secure ? '; Secure' : ''
  res.append('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`)
  res.json({ ok: true })
})

// Uso comercial de los datos: la persona lo autoriza o lo retira cuando quiere (ver /privacidad#uso-comercial).
app.get('/api/me/permisos', requireUser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.json(permissionsOf(req.user.id))
})
app.patch('/api/me/permisos', requireUser, (req, res) => {
  if (typeof req.body?.commercial !== 'boolean') return res.status(400).json({ error: 'Indica si lo autorizas o no.' })
  setCommercial(req.user.id, req.body.commercial)
  res.json(permissionsOf(req.user.id))
})

// Carpetas, pizarras, compartir y letra a mano → LaTeX.
mountBoards(app, { optionalUser, requireUser, tooManyAttempts, failAttempt })

// Visitas de cada página, con o sin sesión (para el panel /admin).
mountVisits(app, { sessionUser, readCookie })

// Panel de administración (solo con ADMIN_KEY).
mountAdmin(app, { tooManyAttempts, failAttempt })

// Pago de los planes con Culqi (tarjeta o Yape).
mountPagos(app, { requireUser, tooManyAttempts, failAttempt })

app.use('/api', (_req, res) => res.status(404).json({ error: 'Esa ruta no existe.' }))

// ---------- la web ----------

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false }))
  app.get('/privacidad', (_req, res) => res.sendFile(path.join(DIST, 'privacidad.html')))
  app.get('/terminos', (_req, res) => res.sendFile(path.join(DIST, 'terminos.html')))
  // Enlace de una pizarra (/b/<id>): la misma web, pero con el título y la imagen de esa pizarra en la
  // vista previa que arman WhatsApp y otras apps al pegar el enlace. La web luego pasa a su ruta #/b/<id>.
  const INDEX_HTML = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
  const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  app.get('/b/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    let card = null
    try { card = boardCard(req.params.id) } catch (e) { console.error('[vista previa]', e) }
    if (!card) return res.type('html').send(INDEX_HTML)
    const url = `https://juntay.pe/b/${req.params.id}`
    const meta = (prop, value) => (html) => html.replace(new RegExp(`(<meta property="${prop}" content=")[^"]*(")`), (_m, a, z) => a + attr(value) + z)
    let html = [meta('og:url', url), meta('og:title', card.title), meta('og:description', card.description)].reduce((h, f) => f(h), INDEX_HTML)
    if (card.image) {
      html = meta('og:image', `https://juntay.pe/api/boards/${req.params.id}/preview.jpg?v=${card.version}`)(html)
        .replace('<meta property="og:locale"', '<meta property="og:image:width" content="1200" />\n    <meta property="og:image:height" content="630" />\n    <meta name="twitter:card" content="summary_large_image" />\n    <meta property="og:locale"')
    }
    res.type('html').send(html)
  })
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next()
    res.sendFile(path.join(DIST, 'index.html'))
  })
}

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo es demasiado grande (máximo 40 MB).' })
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'El cuerpo de la petición no es JSON válido.' })
  console.error(err)
  res.status(500).json({ error: 'Algo falló en el servidor. Vuelve a intentarlo.' })
})

const server = app.listen(PORT, HOST, () => {
  console.log(`[juntay] API y web en http://localhost:${PORT}`)
  console.log(GOOGLE_CLIENT_ID ? '[juntay] Ingreso con Google activo' : '[juntay] Sin GOOGLE_CLIENT_ID')
  console.log(EMAIL_VERIFY ? '[juntay] Ingreso con código por correo activo' : '[juntay] Sin correo: se entra con nombre y correo')
  console.log(AI_ENABLED ? '[juntay] Lectura de letra con Claude activa' : '[juntay] Sin ANTHROPIC_API_KEY: la lectura de letra está apagada')
})

let shuttingDown = false
function shutdownServer(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[juntay] Recibido ${signal}, cerrando…`)
  server.close(() => {
    closePlatformDb()
    process.exit(0)
  })
  setTimeout(() => {
    closePlatformDb()
    process.exit(0)
  }, 5000).unref()
}

process.on('SIGTERM', () => shutdownServer('SIGTERM'))
process.on('SIGINT', () => shutdownServer('SIGINT'))
