import { nowIso } from './db.js'
import { pdb } from './platform.js'
import { notifyUser } from './realtime.js'
import { PLANS, activatePlan, budgetOf } from './usage.js'

/*
 * Cobro de los planes con Culqi (tarjeta o Yape), por periodo: la persona paga un mes o un año
 * por adelantado y el plan vence solo si no renueva. No hay cargos automáticos.
 *
 * 1) El navegador abre el checkout de Culqi con la llave pública y recibe un token (tkn_… o ype_…);
 *    los datos de la tarjeta nunca pasan por este servidor.
 * 2) POST /api/pagos/cargo crea el cargo en Culqi con la llave secreta. El monto lo decide el
 *    servidor según el plan y el periodo: lo que mande el navegador no cuenta.
 * 3) Si Culqi pide autenticar la tarjeta (3DS), responde { review: true }; el navegador hace la
 *    autenticación y repite el cargo con los parámetros 3DS.
 */

const PUBLIC_KEY = String(process.env.CULQI_PUBLIC_KEY || '').trim()
const SECRET_KEY = String(process.env.CULQI_SECRET_KEY || '').trim()
// Solo cambia en las pruebas, para apuntar a un servidor de mentira.
const API_URL = String(process.env.CULQI_API_URL || 'https://api.culqi.com').replace(/\/+$/, '')
// Los planes se anuncian en dólares y se cobran en soles (Yape solo acepta soles).
const USD_PEN = Number(process.env.USD_PEN) > 0 ? Number(process.env.USD_PEN) : 3.75

/** ¿Están las dos llaves de Culqi? Sin ellas los planes solo se asignan desde /admin. */
export const PAY_ENABLED = Boolean(PUBLIC_KEY && SECRET_KEY)

/** Periodos que se pueden pagar: cuántos meses dan y cuántos se cobran (cambia `charged` para dar descuento anual). */
const PERIODS = {
  mes: { label: '1 mes', months: 1, charged: 1 },
  anio: { label: '1 año', months: 12, charged: 12 },
}

pdb.exec(`
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_email TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL,
    period TEXT NOT NULL,
    months INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'PEN',
    method TEXT NOT NULL DEFAULT '',
    charge_id TEXT NOT NULL UNIQUE,
    plan_until TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS payments_user ON payments (user_id, id);
`)

/** Lo que se cobra por un plan y un periodo, en céntimos de sol. */
const amountOf = (plan, period) => Math.round(PLANS[plan].price * PERIODS[period].charged * USD_PEN * 100)

/** Los planes de pago con su precio en soles por periodo, para la pantalla de planes. */
const offers = () =>
  Object.entries(PLANS)
    .filter(([, plan]) => plan.price > 0)
    .map(([id, plan]) => ({
      id,
      label: plan.label,
      price: plan.price,
      cap: plan.cap,
      periods: Object.entries(PERIODS).map(([pid, period]) => ({ id: pid, label: period.label, months: period.months, amount_cents: amountOf(id, pid) })),
    }))

/** Crea el cargo en Culqi. Devuelve { charge }, { review: true } o { error } (mensaje para la persona). */
async function createCharge(body) {
  let response
  try {
    response = await fetch(`${API_URL}/v2/charges`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    })
  } catch (err) {
    console.error('[pagos] Culqi no respondió:', err?.message || err)
    // No se sabe si el cargo se hizo: la persona no debe reintentar a ciegas.
    return { error: 'No pudimos confirmar el pago con Culqi. Antes de intentarlo otra vez, revisa si se hizo el cobro; si se hizo, escríbenos y activamos tu plan.' }
  }
  const data = await response.json().catch(() => null)
  if (response.ok && data?.object === 'charge' && data.id) return { charge: data }
  if (response.ok && data?.action_code === 'REVIEW') return { review: true }
  console.error(`[pagos] Culqi rechazó el cargo (${response.status}):`, data?.merchant_message || data?.type || 'sin detalle')
  return { error: String(data?.user_message || 'No se pudo hacer el cobro. Prueba con otra tarjeta o con Yape.').slice(0, 240) }
}

export function mountPagos(app, { requireUser, tooManyAttempts, failAttempt }) {
  // Lo que necesita la pantalla de planes: si se puede pagar, con qué llave y a qué precio.
  app.get('/api/pagos', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      enabled: PAY_ENABLED,
      public_key: PAY_ENABLED ? PUBLIC_KEY : '',
      email: req.user.email || '',
      current: budgetOf(req.user.id),
      offers: offers(),
    })
  })

  const busy = new Set()
  app.post('/api/pagos/cargo', requireUser, async (req, res) => {
    if (!PAY_ENABLED) return res.status(404).json({ error: 'El pago en línea todavía no está activo' })
    const plan = String(req.body?.plan || '')
    const period = String(req.body?.period || '')
    const token = String(req.body?.token || '')
    if (!PLANS[plan]?.price || !PERIODS[period]) return res.status(400).json({ error: 'Elige un plan y un periodo' })
    if (!/^(tkn|ype)_(test|live)_[A-Za-z0-9]{8,40}$/.test(token)) return res.status(400).json({ error: 'El pago no llegó completo. Vuelve a intentarlo.' })
    const email = String(req.user.email || '').trim()
    if (!email) return res.status(400).json({ error: 'Para pagar necesitas una cuenta con correo. Entra con tu correo o con Google.' })
    const key = `pago:${req.user.id}`
    if (tooManyAttempts(key, 12)) return res.status(429).json({ error: 'Demasiados intentos de pago. Espera unos minutos.' })
    if (busy.has(req.user.id)) return res.status(409).json({ error: 'Ya se está procesando un pago. Espera unos segundos.' })
    busy.add(req.user.id)
    try {
      const amount = amountOf(plan, period)
      const [first = 'Cliente', ...rest] = String(req.user.name || '').trim().split(/\s+/).filter(Boolean)
      const device = String(req.body?.device_id || '').slice(0, 64)
      const auth = req.body?.auth_3ds
      const result = await createCharge({
        amount,
        currency_code: 'PEN',
        email: email.slice(0, 50),
        source_id: token,
        description: `Juntay plan ${PLANS[plan].label} (${PERIODS[period].label})`.slice(0, 80),
        metadata: { user_id: String(req.user.id), plan, period },
        antifraud_details: { first_name: first.slice(0, 50), last_name: (rest.join(' ') || first).slice(0, 50), ...(device ? { device_finger_print_id: device } : {}) },
        ...(auth && typeof auth === 'object' ? { authentication_3DS: auth } : {}),
      })
      if (result.review) return res.json({ review: true, amount_cents: amount })
      if (result.error) {
        failAttempt(key)
        return res.status(402).json({ error: result.error })
      }
      const charge = result.charge
      // Cobrado: desde aquí nada debe impedir que el plan quede activo y el pago registrado.
      const until = activatePlan(req.user.id, plan, PERIODS[period].months)
      try {
        pdb
          .prepare(
            `INSERT INTO payments (user_id, user_email, plan, period, months, amount_cents, currency, method, charge_id, plan_until, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'PEN', ?, ?, ?, ?)`,
          )
          .run(req.user.id, email, plan, period, PERIODS[period].months, amount, token.startsWith('ype_') ? 'yape' : 'tarjeta', String(charge.id), until, nowIso())
      } catch (err) {
        console.error(`[pagos] cargo ${charge.id} cobrado pero no se pudo registrar:`, err?.message || err)
      }
      console.log(`[pagos] ${charge.id}: usuario ${req.user.id}, plan ${plan} hasta ${until}`)
      notifyUser(req.user.id, 'correo')
      res.json({ ok: true, current: budgetOf(req.user.id) })
    } finally {
      busy.delete(req.user.id)
    }
  })
}

/** Los pagos recibidos, para /admin. */
export function paymentRows(limit = 200) {
  return pdb.prepare('SELECT id, user_id, user_email, plan, period, amount_cents, currency, method, charge_id, plan_until, created_at FROM payments ORDER BY id DESC LIMIT ?').all(limit)
}
