import { nowIso } from './db.js'

/*
 * Tiempo real para la cuenta de cada persona (GET /api/me/stream): avisa al instante cuando llega
 * un correo de pago, termina de anotarse en Mis finanzas, avanza una importación de Gmail o cambia
 * una foto o un movimiento en otro dispositivo. Igual que en los eventos, lleva un contador por
 * persona (seq) y un latido cada 25 s para que el celular detecte si perdió algún aviso.
 */

const MAX_CLIENTS_PER_USER = 6
const HEARTBEAT_MS = 25_000

const clientsByUser = new Map()
const seqByUser = new Map()

export function userSeq(userId) {
  const key = Number(userId)
  if (!seqByUser.has(key)) seqByUser.set(key, Date.now())
  return seqByUser.get(key)
}

/** Avisa en vivo a todas las pantallas abiertas de esta persona. */
export function notifyUser(userId, topic = 'finanzas', extra = {}) {
  const key = Number(userId)
  if (!key) return
  const nextSeq = userSeq(key) + 1
  seqByUser.set(key, nextSeq)
  const clients = clientsByUser.get(key)
  if (!clients?.size) return
  const payload = `data: ${JSON.stringify({ type: 'change', topic, seq: nextSeq, at: nowIso(), ...extra })}\n\n`
  for (const res of clients) {
    try {
      res.write(payload)
    } catch {
      clients.delete(res)
    }
  }
  if (!clients.size) clientsByUser.delete(key)
}

/** Cierra todas las conexiones en vivo al apagar el servidor (despliegue limpio). */
export function closeAllUserStreams() {
  for (const clients of clientsByUser.values()) {
    for (const res of clients) {
      try {
        res.end()
      } catch {
        /* ya cerrada */
      }
    }
  }
  clientsByUser.clear()
}

export function mountRealtime(app, { requireUser }) {
  app.get('/api/me/stream', requireUser, (req, res) => {
    const userId = Number(req.user.id)
    let clients = clientsByUser.get(userId)
    if (!clients) {
      clients = new Set()
      clientsByUser.set(userId, clients)
    }
    // Evita acumular conexiones colgadas de pestañas viejas de una misma cuenta.
    while (clients.size >= MAX_CLIENTS_PER_USER) {
      const oldest = clients.values().next().value
      clients.delete(oldest)
      try {
        oldest.end()
      } catch {
        /* ignorar */
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write('retry: 3000\n\n')
    res.write(`data: ${JSON.stringify({ type: 'hello', seq: userSeq(userId), at: nowIso() })}\n\n`)
    clients.add(res)

    const heartbeat = setInterval(() => {
      try {
        res.write(`data: ${JSON.stringify({ type: 'ping', seq: userSeq(userId) })}\n\n`)
      } catch {
        /* se limpia en close */
      }
    }, HEARTBEAT_MS)
    heartbeat.unref?.()

    req.on('close', () => {
      clearInterval(heartbeat)
      clients.delete(res)
      if (!clients.size) clientsByUser.delete(userId)
    })
  })
}
