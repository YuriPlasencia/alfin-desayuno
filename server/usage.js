import { nowIso } from './util.js'
import { AI_ENABLED } from './latex.js'
import { pdb } from './platform.js'

/*
 * Registro de lecturas de letra a mano (→ LaTeX): quién la pidió, si Claude la leyó, cuántos
 * tokens consumió y cuánto costó. De aquí salen el consumo del panel /admin y el tope de cada persona.
 *
 * El nombre y el correo se copian en cada fila: así el registro sigue completo aunque la
 * cuenta cambie de nombre o se borre.
 */

/** Lecturas con Claude que cada persona tiene gratis, en total (no por mes). */
export const FREE_READS = 500

/**
 * Planes: cuánto cuesta cada uno al mes, cuánto puede consumir en lecturas con IA (dólares por mes) y
 * cuántas páginas puede leer con la IA de Juntay al mes.
 * Al llegar a un tope se deja de leer la letra a mano con la IA de Juntay hasta el mes siguiente o hasta
 * mejorar el plan; con «Mi IA» se sigue leyendo, y todo lo demás de la pizarra sigue igual.
 */
export const PLANS = {
  // Con Haiku 5.5 una página cuesta como mucho ~0,004 USD: el tope en dólares es solo un seguro.
  gratis: { label: 'Gratis', price: 0, cap: 0.2, pages: 10 },
  basico: { label: 'Básico', price: 3, cap: 3, pages: 100 },
  pro: { label: 'Pro', price: 7, cap: 7, pages: 300 },
  ultra: { label: 'Ultra', price: 20, cap: 20, pages: 1000 },
}
export const planList = () => Object.entries(PLANS).map(([id, plan]) => ({ id, ...plan }))

/** Inicio del mes en curso (hora del Perú), en ISO. */
const monthStart = () => `${new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 7)}-01T05:00:00.000Z`

/** El plan vigente de una persona y cuánto lleva consumido este mes: { plan, label, price, cap, spent, left, until }. */
export function budgetOf(userId) {
  const row = pdb.prepare('SELECT plan, plan_until FROM users WHERE id = ?').get(userId)
  // Un plan pagado que ya venció vuelve a ser el gratis.
  const expired = Boolean(row?.plan_until) && row.plan_until < nowIso()
  const plan = PLANS[row?.plan] && !expired ? row.plan : 'gratis'
  const until = plan === 'gratis' ? '' : row.plan_until || ''
  const spent = pdb.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS c FROM ai_reads WHERE user_id = ? AND at >= ?').get(userId, monthStart()).c
  const { label, price, cap, pages } = PLANS[plan]
  const used = pagesUsed(userId)
  return { plan, label, price, cap, spent, left: Math.max(0, cap - spent), until, pages: { used, cap: pages, left: pages === null ? null : Math.max(0, pages - used) } }
}

// ---------- páginas leídas con la IA de Juntay ----------
// Una página es una hoja de una pizarra (las páginas van hacia abajo). Cuenta una vez por mes: volver a
// leer o descargar la misma página ese mes no gasta otra.

/** Mes en curso (hora del Perú), p. ej. '2026-12'. */
const monthKey = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 7)

/** Cuántas páginas distintas leyó una persona este mes con la IA de Juntay. */
export function pagesUsed(userId) {
  return pdb.prepare('SELECT COUNT(*) AS n FROM latex_pages WHERE user_id = ? AND month = ?').get(userId, monthKey()).n
}

/**
 * Reserva una página antes de leerla. Devuelve { ok, fresh }: ok=false si ya no le quedan páginas;
 * fresh=true si esta página es nueva este mes (para soltarla si la lectura falla).
 */
export function takePage(userId, board, page, cap) {
  const month = monthKey()
  const had = pdb.prepare('SELECT 1 FROM latex_pages WHERE user_id = ? AND month = ? AND board = ? AND page = ?').get(userId, month, board, page)
  if (had) return { ok: true, fresh: false }
  if (cap !== null && pagesUsed(userId) >= cap) return { ok: false, fresh: false }
  pdb.prepare('INSERT OR IGNORE INTO latex_pages (user_id, month, board, page, at) VALUES (?, ?, ?, ?, ?)').run(userId, month, board, page, nowIso())
  return { ok: true, fresh: true }
}

/** Suelta una página reservada cuya lectura falló, para que no cuente. */
export function releasePage(userId, board, page) {
  pdb.prepare('DELETE FROM latex_pages WHERE user_id = ? AND month = ? AND board = ? AND page = ?').run(userId, monthKey(), board, page)
}

/** Primer día del mes siguiente, para decir cuándo vuelven las páginas («1 de enero»). */
export function nextMonthLabel() {
  const d = new Date(Date.now() - 5 * 3600000)
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  return `1 de ${next.toLocaleDateString('es-PE', { month: 'long', timeZone: 'UTC' }).toLowerCase()}`
}

/**
 * Activa un plan pagado por `months` meses. Si ya tenía ese mismo plan vigente, los meses se suman al
 * final; si no, cuentan desde hoy. Devuelve la fecha de vencimiento (ISO).
 */
export function activatePlan(userId, plan, months) {
  const current = budgetOf(userId)
  const from = current.plan === plan && current.until ? new Date(current.until) : new Date()
  const until = new Date(from)
  until.setUTCMonth(until.getUTCMonth() + months)
  pdb.prepare('UPDATE users SET plan = ?, plan_until = ? WHERE id = ?').run(plan, until.toISOString(), userId)
  return until.toISOString()
}

/** Cambia el plan de una persona a mano, desde /admin (sin vencimiento). false si el plan o la persona no existen. */
export function setPlan(userId, plan) {
  if (!PLANS[plan]) return false
  return pdb.prepare("UPDATE users SET plan = ?, plan_until = '' WHERE id = ?").run(plan, userId).changes > 0
}

pdb.exec(`
  CREATE TABLE IF NOT EXISTS ai_reads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_name TEXT NOT NULL DEFAULT '',
    user_email TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT '',
    slug TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    ms INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS ai_reads_at ON ai_reads (at);
  CREATE INDEX IF NOT EXISTS ai_reads_user ON ai_reads (user_id, source);
  CREATE TABLE IF NOT EXISTS latex_pages (
    user_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    board TEXT NOT NULL,
    page INTEGER NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (user_id, month, board, page)
  );
`)

/**
 * Guarda una lectura.
 * - kind: 'latex' (letra a mano de una pizarra). Las filas de la app anterior traen 'evento', 'gasto', 'ingreso' o 'correo'.
 * - slug: la pizarra de donde salió.
 * - source: 'ia' (leyó Claude) o 'sin lectura' (no se pudo).
 * - usage: el consumo de la llamada a Claude; null si no se llamó.
 */
export function recordRead({ user, kind, slug = '', source, usage = null }) {
  try {
    pdb
      .prepare(
        `INSERT INTO ai_reads (at, user_id, user_name, user_email, kind, slug, source, model, input_tokens, output_tokens, cost_usd, ms, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        nowIso(),
        user?.id ?? null,
        String(user?.name || '').slice(0, 120),
        String(user?.email || '').slice(0, 254),
        kind,
        slug,
        source,
        usage?.model || '',
        usage?.input || 0,
        usage?.output || 0,
        usage?.cost || 0,
        usage?.ms || 0,
        String(usage?.error || '').slice(0, 120),
      )
  } catch (err) {
    // Que falle el registro nunca debe impedir la lectura.
    console.error('[consumo] no se pudo guardar la lectura:', err)
  }
}

/** Cuántas lecturas con Claude lleva una persona, en total. */
export function readsUsed(userId) {
  return pdb.prepare("SELECT COUNT(*) AS n FROM ai_reads WHERE user_id = ? AND source = 'ia'").get(userId).n
}

const DAY = "substr(datetime(at, '-5 hours'), 1, 10)"
const dayOfIso = (iso) => new Date(new Date(iso).getTime() - 5 * 3600000).toISOString().slice(0, 10)
const KIND = { latex: 'Letra a mano → LaTeX', evento: 'Constancias (app anterior)', gasto: 'Boletas (app anterior)', ingreso: 'Boletas de pago (app anterior)', correo: 'Correos (app anterior)' }

/** Todo lo que muestra el panel sobre lecturas y consumo, para los últimos `days` días. */
export function usageSummary(days) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const one = (sql, ...args) => pdb.prepare(sql).get(...args)
  const all = (sql, ...args) => pdb.prepare(sql).all(...args)
  const SUMS = `COUNT(*) reads,
    COALESCE(SUM(source = 'ia'), 0) ia,
    COALESCE(SUM(source = 'ocr'), 0) ocr,
    COALESCE(SUM(source NOT IN ('ia', 'ocr')), 0) failed,
    COALESCE(SUM(input_tokens), 0) input,
    COALESCE(SUM(output_tokens), 0) output,
    COALESCE(SUM(cost_usd), 0) cost`

  const totals = one(`SELECT ${SUMS}, COALESCE(AVG(CASE WHEN source = 'ia' THEN ms END), 0) avgMs FROM ai_reads WHERE at >= ?`, since)
  const lifetime = one(`SELECT ${SUMS}, MIN(at) since FROM ai_reads`)
  // Llamadas a Claude que no sirvieron (caída, rechazo, sin saldo) y por eso leyó el OCR.
  const claudeErrors = all(
    `SELECT error label, COUNT(*) n FROM ai_reads WHERE at >= ? AND error <> '' GROUP BY error ORDER BY n DESC LIMIT 8`,
    since,
  )

  const byDay = new Map(all(`SELECT ${DAY} d, ${SUMS} FROM ai_reads WHERE at >= ? GROUP BY d`, since).map((r) => [r.d, r]))
  const daily = []
  for (let i = days - 1; i >= 0; i--) {
    const d = dayOfIso(new Date(Date.now() - i * 86400000).toISOString())
    const r = byDay.get(d)
    daily.push({ day: d, ia: r?.ia || 0, ocr: (r?.ocr || 0) + (r?.failed || 0), tokens: (r?.input || 0) + (r?.output || 0), cost: r?.cost || 0 })
  }

  const kinds = all(`SELECT kind, ${SUMS} FROM ai_reads WHERE at >= ? GROUP BY kind ORDER BY reads DESC`, since).map((r) => ({
    label: KIND[r.kind] || r.kind,
    reads: r.reads,
    ia: r.ia,
    cost: r.cost,
  }))

  // Por persona: el nombre y el correo actuales de la cuenta; si se borró, los copiados en la lectura.
  const users = all(
    `SELECT r.user_id id,
            COALESCE(NULLIF(u.name, ''), MAX(r.user_name)) name,
            COALESCE(NULLIF(u.email, ''), MAX(r.user_email)) email,
            COUNT(*) reads,
            COALESCE(SUM(r.kind = 'latex'), 0) latex,
            COALESCE(SUM(r.source = 'ia'), 0) ia,
            COALESCE(SUM(CASE WHEN r.at >= ? THEN 1 ELSE 0 END), 0) recent,
            COALESCE(SUM(r.input_tokens + r.output_tokens), 0) tokens,
            COALESCE(SUM(r.cost_usd), 0) cost,
            COALESCE(SUM(CASE WHEN r.at >= ? THEN r.cost_usd ELSE 0 END), 0) month_cost,
            COALESCE(MAX(u.plan), 'gratis') plan,
            MAX(r.at) last
       FROM ai_reads r LEFT JOIN users u ON u.id = r.user_id
      GROUP BY COALESCE(r.user_id, -r.id)
      ORDER BY reads DESC, ia DESC LIMIT 200`,
    since,
    monthStart(),
  ).map((u) => ({ ...u, plan: PLANS[u.plan] ? u.plan : 'gratis', cap: (PLANS[u.plan] || PLANS.gratis).cap, left: Math.max(0, FREE_READS - u.ia), over: Math.max(0, u.ia - FREE_READS) }))

  return {
    enabled: AI_ENABLED,
    free: FREE_READS,
    plans: planList(),
    totals,
    lifetime,
    claudeErrors,
    daily,
    kinds,
    users,
    overLimit: users.filter((u) => u.over > 0).length,
  }
}

/** Todas las lecturas, para descargar. */
export function readRows() {
  return pdb
    .prepare(
      `SELECT r.at, COALESCE(NULLIF(u.name, ''), r.user_name) name, COALESCE(NULLIF(u.email, ''), r.user_email) email,
              r.kind, r.slug, r.source, r.model, r.input_tokens, r.output_tokens, r.cost_usd, r.ms, r.error
         FROM ai_reads r LEFT JOIN users u ON u.id = r.user_id ORDER BY r.id ASC`,
    )
    .all()
}
