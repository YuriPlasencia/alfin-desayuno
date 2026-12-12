import crypto from 'node:crypto'
import fs from 'node:fs'
import { pdb } from './platform.js'
import { budgetOf, readRows, setPlan, usageSummary } from './usage.js'
import { paymentRows } from './pagos.js'
import { boardsByUser, boardsSummary } from './boards.js'
import { activeSummary, loginSummary, retention } from './insights.js'
import { firstSourceByUser, visitRows, visitsSummary } from './visits.js'

/*
 * Panel /admin de Juntay: visitas, personas, historial, pizarras y consumo de la lectura de letra.
 * Solo con la clave ADMIN_KEY (variable de entorno). Sin ella, /admin no existe.
 */

const ADMIN_KEY = process.env.ADMIN_KEY || ''

const KIND = {
  registro: 'Se registró',
  ingreso: 'Inició sesión',
  'creó pizarra': 'Creó una pizarra',
  compartió: 'Compartió',
  permiso: 'Permiso de uso de datos',
  // De la app anterior (eventos y finanzas), archivada el 11-dic-2026.
  'creó evento': 'Creó un evento (app anterior)',
  'se unió': 'Se unió a un evento (app anterior)',
  actividad: 'Actividad en un evento (app anterior)',
}

/** Historial completo de la tabla history, con el nombre y el correo actuales de cada persona. */
export function buildHistory() {
  const users = new Map(pdb.prepare('SELECT id, name, email FROM users').all().map((u) => [u.id, u]))
  return pdb
    .prepare('SELECT at, user_id, kind, detail FROM history ORDER BY at ASC')
    .all()
    .map((h) => {
      const user = users.get(h.user_id)
      return { at: h.at, userId: user ? user.id : null, name: user?.name || '', email: user?.email || '', kind: KIND[h.kind] || h.kind, detail: h.detail }
    })
}

/** Una fila por persona: nombre, correo, primera vez, última vez, pizarras y plan. */
export function buildPeople() {
  const users = pdb.prepare('SELECT id, name, email, news_opt_in, commercial_at, created_at, last_login_at FROM users ORDER BY created_at ASC').all()
  const sourceOf = firstSourceByUser()
  const boards = boardsByUser()
  const byUser = new Map()
  for (const row of pdb.prepare('SELECT user_id, COUNT(*) n, MAX(at) last FROM history WHERE user_id IS NOT NULL GROUP BY user_id').all()) {
    byUser.set(row.user_id, { count: row.n, last: row.last })
  }
  return users.map((u) => {
    const stats = byUser.get(u.id) || { count: 0, last: '' }
    const budget = budgetOf(u.id)
    return {
      id: u.id,
      // Plan de lectura de letra con IA y lo consumido este mes (dólares).
      plan: budget.plan,
      plan_until: budget.until,
      plan_until: budget.until,
      month_cost: budget.spent,
      cap: budget.cap,
      name: u.name,
      email: u.email,
      news: u.news_opt_in ? 'sí' : 'no',
      commercial: u.commercial_at || '',
      first: u.created_at,
      last_login: u.last_login_at,
      last_activity: stats.last || u.last_login_at,
      actions: stats.count,
      boards: boards.get(u.id) || 0,
      source: sourceOf.get(u.id) || '',
    }
  })
}

// CSV con BOM para que Excel y Google Sheets muestren bien las tildes.
const cell = (value) => {
  const text = String(value ?? '')
  // Evita que una celda que empieza con = + - @ se ejecute como fórmula al abrirla.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}
const csv = (header, rows) => '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

export function peopleCsv() {
  return csv(
    ['id', 'nombre', 'correo', 'acepta_novedades', 'uso_comercial_desde', 'primera_vez', 'ultimo_ingreso', 'ultima_actividad', 'acciones', 'pizarras', 'plan', 'llego_desde'],
    buildPeople().map((p) => [p.id, p.name, p.email, p.news, p.commercial, p.first, p.last_login, p.last_activity, p.actions, p.boards, p.plan, p.source]),
  )
}

export function historyCsv() {
  return csv(
    ['fecha', 'nombre', 'correo', 'que_hizo', 'detalle'],
    buildHistory().map((h) => [h.at, h.name, h.email, h.kind, h.detail]),
  )
}

export function visitsCsv() {
  return csv(
    ['fecha', 'navegador', 'pagina', 'fuente', 'medio', 'campana', 'pagina_anterior', 'dispositivo', 'region', 'nombre', 'correo'],
    visitRows().map((v) => [v.at, v.visitor.slice(0, 8), v.path, v.source, v.medium, v.campaign, v.referrer, v.device, v.region, v.name || '', v.email || '']),
  )
}

export function readsCsv() {
  return csv(
    ['fecha', 'nombre', 'correo', 'tipo', 'pizarra', 'leyo', 'modelo', 'tokens_entrada', 'tokens_salida', 'costo_usd', 'milisegundos', 'falla_de_claude'],
    readRows().map((r) => [r.at, r.name || '', r.email || '', r.kind, r.slug, r.source, r.model, r.input_tokens, r.output_tokens, r.cost_usd.toFixed(5), r.ms, r.error]),
  )
}

function keyMatches(given) {
  if (!ADMIN_KEY || typeof given !== 'string') return false
  const a = crypto.createHash('sha256').update(given).digest()
  const b = crypto.createHash('sha256').update(ADMIN_KEY).digest()
  return crypto.timingSafeEqual(a, b)
}

const PAGE = fs.readFileSync(new URL('./admin.html', import.meta.url), 'utf8')

/** /admin y sus descargas. Sin ADMIN_KEY configurada responden 404, como si no existieran. */
export function mountAdmin(app, { tooManyAttempts, failAttempt }) {
  app.get('/admin', (_req, res) => {
    if (!ADMIN_KEY) return res.status(404).end()
    res.setHeader('Cache-Control', 'no-store')
    res.type('html').send(PAGE)
  })
  const guard = (req, res, next) => {
    if (!ADMIN_KEY) return res.status(404).end()
    const key = `admin:${req.ip}`
    if (tooManyAttempts(key)) return res.status(429).json({ error: 'Demasiados intentos' })
    if (!keyMatches(req.get('x-admin-key'))) {
      failAttempt(key)
      return res.status(401).json({ error: 'Clave incorrecta' })
    }
    res.setHeader('Cache-Control', 'no-store')
    next()
  }
  app.get('/api/admin/personas.csv', guard, (_req, res) => res.type('text/csv; charset=utf-8').send(peopleCsv()))
  app.get('/api/admin/historial.csv', guard, (_req, res) => res.type('text/csv; charset=utf-8').send(historyCsv()))
  app.get('/api/admin/visitas.csv', guard, (_req, res) => res.type('text/csv; charset=utf-8').send(visitsCsv()))
  app.get('/api/admin/lecturas.csv', guard, (_req, res) => res.type('text/csv; charset=utf-8').send(readsCsv()))
  // Cambia el plan de una persona (no hay cobro: los planes se asignan aquí).
  app.post('/api/admin/plan', guard, (req, res) => {
    if (!setPlan(Number(req.body?.user_id), String(req.body?.plan || ''))) return res.status(400).json({ error: 'Plan o persona no válidos' })
    res.json({ ok: true })
  })
  // Todo lo que muestra el panel, en una sola llamada.
  app.get('/api/admin/resumen', guard, (req, res) => {
    const days = [7, 30, 90, 365].includes(Number(req.query.dias)) ? Number(req.query.dias) : 30
    res.json({
      ...visitsSummary(days),
      people: buildPeople(),
      recent: buildHistory().slice(-80).reverse(),
      ai: usageSummary(days),
      payments: paymentRows(50),
      login: loginSummary(days),
      active: activeSummary(days),
      retention: retention(8),
      boards: boardsSummary(days),
    })
  })
}
