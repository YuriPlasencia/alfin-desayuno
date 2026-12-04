import { useEffect, useState } from 'react'

/*
 * Canal en vivo de la cuenta personal (/api/me/stream): mantiene sincronizados Mis finanzas,
 * Correos de pagos, Mis fotos y la lista de eventos en todas las pestañas y celulares abiertos,
 * y vuelve a pedir datos al recuperar señal o volver a la app.
 */

export type LiveTopic = 'finanzas' | 'correo' | 'fotos' | 'eventos' | 'resync'
export const LIVE_EVENT = 'juntay:live'

export function emitLive(topic: LiveTopic) {
  window.dispatchEvent(new CustomEvent<{ topic: LiveTopic }>(LIVE_EVENT, { detail: { topic } }))
}

export function useLiveTopic(topics: LiveTopic[], onUpdate: () => void) {
  useEffect(() => {
    let timer: number | undefined
    const handler = (event: Event) => {
      const topic = (event as CustomEvent<{ topic?: LiveTopic }>).detail?.topic
      if (!topic || topic === 'resync' || topics.includes(topic)) {
        window.clearTimeout(timer)
        timer = window.setTimeout(onUpdate, 160)
      }
    }
    window.addEventListener(LIVE_EVENT, handler)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(LIVE_EVENT, handler)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onUpdate, topics.join('|')])
}

/** Abre y cuida la conexión SSE de la persona autenticada; devuelve si está en vivo ahora mismo. */
export function useUserStream(enabled: boolean): boolean {
  const [live, setLive] = useState(false)

  useEffect(() => {
    if (!enabled) {
      setLive(false)
      return
    }
    let source: EventSource | null = null
    let retry: number | undefined
    let attempt = 0
    let opened = false
    let disposed = false
    let seenSeq: number | null = null
    let lastMessage = Date.now()

    const connect = () => {
      if (disposed) return
      source?.close()
      const current = new EventSource('/api/me/stream')
      source = current
      current.addEventListener('open', () => {
        attempt = 0
        setLive(true)
        if (opened) emitLive('resync')
        opened = true
      })
      current.addEventListener('error', () => {
        setLive(false)
        if (current.readyState === EventSource.CLOSED) {
          const delay = Math.min(30_000, 2000 * 2 ** attempt)
          attempt += 1
          window.clearTimeout(retry)
          retry = window.setTimeout(connect, delay)
        }
      })
      current.addEventListener('message', (event) => {
        lastMessage = Date.now()
        let payload: { type?: string; topic?: LiveTopic; seq?: number } = {}
        try {
          payload = JSON.parse((event as MessageEvent).data)
        } catch {
          return
        }
        if (payload.type === 'hello' || payload.type === 'ping') {
          setLive(true)
          if (typeof payload.seq === 'number') {
            if (seenSeq !== null && payload.seq !== seenSeq) emitLive('resync')
            seenSeq = payload.seq
          }
          return
        }
        if (typeof payload.seq === 'number') seenSeq = payload.seq
        if (payload.type === 'change') emitLive(payload.topic || 'finanzas')
      })
    }

    const wake = () => {
      if (document.visibilityState !== 'visible') return
      emitLive('resync')
      if (!source || source.readyState === EventSource.CLOSED) {
        attempt = 0
        window.clearTimeout(retry)
        connect()
      }
    }

    const watchdog = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() - lastMessage < 65_000) return
      lastMessage = Date.now()
      setLive(false)
      attempt = 0
      window.clearTimeout(retry)
      connect()
      emitLive('resync')
    }, 15_000)

    connect()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)
    return () => {
      disposed = true
      window.clearTimeout(retry)
      window.clearInterval(watchdog)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
      source?.close()
    }
  }, [enabled])

  return live
}
