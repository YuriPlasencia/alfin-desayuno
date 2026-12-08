import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError, correo, pagos, type PlanBudget, type PlanOffer } from '../api'
import { culqi3ds, culqiDevice, openCulqi } from '../lib/culqi'
import { soles } from '../lib/format'
import { cachedGmailToken, clearCachedGmailToken, GMAIL_CANCELLED, prepareGmail } from '../lib/gmail'
import { useLiveTopic } from '../lib/realtime'
import { IMPORT_EVENT, MAIL_EVENT, goToFinanzas, openEntryInFinanzas, openMailImport, openMailInbox, sendInboxMailToFinanzas, takeMailImport, takeMailOpen } from '../lib/shared'
import type { InboxMail, MailBundle, MailPlan } from '../types'
import { Button, Icon, Modal } from './ui'

const when = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function relativeSync(iso: string): string {
  if (!iso) return ''
  const diffMin = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (diffMin < 1) return 'hace instantes'
  if (diffMin < 60) return `hace ${diffMin} min`
  const diffHours = Math.round(diffMin / 60)
  if (diffHours < 24) return `hace ${diffHours} ${diffHours === 1 ? 'hora' : 'horas'}`
  return when(iso)
}

/** Un texto para copiar (la dirección o un código) con su botón. */
function CopyBox({ value, label, code = false }: { value: string; label: string; code?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
      window.setTimeout(() => setState('idle'), 2500)
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <div className={`mail-address ${code ? 'is-code' : ''}`}>
        <code aria-label={label}>{value}</code>
        <Button variant="soft" size="sm" icon={state === 'copied' ? 'check' : 'clipboard'} onClick={() => void copy()}>
          {state === 'copied' ? (code ? 'Copiado' : 'Copiada') : 'Copiar'}
        </Button>
      </div>
      {state === 'failed' ? (
        <p className="gate-error" role="alert">
          No se pudo copiar. Mantén presionado el texto y elige Copiar.
        </p>
      ) : null}
    </>
  )
}

const Outside = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="link-btn" href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
)

type Provider = 'gmail' | 'outlook'
const PROVIDERS: { id: Provider; label: string }[] = [
  { id: 'gmail', label: 'Gmail' },
  { id: 'outlook', label: 'Outlook' },
]

/**
 * Cómo crear la regla que reenvía sola los correos de pagos, en Gmail y en Outlook. En Gmail hay
 * que confirmar la dirección con un código que llega a esta misma lista: si ya llegó, va en su paso.
 */
function ForwardGuide({ confirm }: { confirm: InboxMail['confirm'] }) {
  const [provider, setProvider] = useState<Provider>('gmail')
  return (
    <>
      <p>
        Crea una regla en tu correo y los avisos de tu banco o de tu app de delivery llegan solos a esta lista. Se hace una vez, desde una computadora: las apps del celular no dejan
        crear estas reglas.
      </p>
      <div className="segmented" role="tablist" aria-label="Tu correo">
        {PROVIDERS.map((item) => (
          <button key={item.id} role="tab" aria-selected={provider === item.id} className={provider === item.id ? 'is-active' : ''} onClick={() => setProvider(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {provider === 'gmail' ? (
        <ol className="steps-list mail-steps">
          <li>
            Abre el <Outside href="https://mail.google.com/mail/u/0/#settings/fwdandpop">reenvío de Gmail</Outside> (Configuración → Ver toda la configuración → Reenvío y correo
            POP/IMAP).
          </li>
          <li>Toca «Agregar una dirección de reenvío», pega tu dirección de Juntay y confirma.</li>
          <li>
            {confirm ? (
              <>
                Gmail te pide un código{confirm.account ? ` para ${confirm.account}` : ''}. Ya llegó: cópialo, pégalo en Gmail y toca «Verificar».
                <CopyBox value={confirm.code} label="Código de confirmación de Gmail" code />
              </>
            ) : (
              <>Gmail manda un código a esta lista y aparece aquí en vivo apenas llega (también puedes tocar Actualizar abajo). Pégalo en Gmail y toca «Verificar».</>
            )}
          </li>
          <li>Deja el reenvío general inhabilitado: así no llega todo tu correo, solo lo que elijas en el paso que sigue.</li>
          <li>
            Abre los <Outside href="https://mail.google.com/mail/u/0/#settings/filters">filtros de Gmail</Outside> y crea uno nuevo: en «De» escribe el remitente de los avisos, toca
            «Crear filtro», marca la opción de reenviar a tu dirección de Juntay y guarda.
          </li>
        </ol>
      ) : (
        <ol className="steps-list mail-steps">
          <li>
            Abre las <Outside href="https://outlook.live.com/mail/0/options/mail/rules">reglas de Outlook</Outside> en el navegador (Configuración → Correo → Reglas).
          </li>
          <li>Toca «Agregar nueva regla» y ponle un nombre, por ejemplo «Pagos a Juntay».</li>
          <li>En la condición elige «De» y escribe el remitente de los avisos.</li>
          <li>En la acción elige «Reenviar a» y pega tu dirección de Juntay.</li>
          <li>Guarda. Outlook no pide código: el siguiente aviso ya llega aquí.</li>
        </ol>
      )}
      <p>
        ¿Qué remitente poner? Abre un aviso de pago que ya tengas y copia la dirección de quien lo envía. Repite el último paso por cada banco o app.
        {provider === 'outlook' ? ' Si es la cuenta de tu trabajo, tu empresa puede tener bloqueado el reenvío hacia fuera.' : ''}
      </p>
    </>
  )
}

// Lo que se busca en Gmail para encontrar los avisos de pagos y recibos de los últimos 2 meses.
const GMAIL_SEARCH =
  'newer_than:2m -in:drafts -in:chats -in:trash -in:spam (yape OR plin OR consumo OR transferencia OR recibo OR receipt OR "constancia de pago" OR "constancia de operación" OR "aviso de operación" OR "pago realizado" OR "pago exitoso" OR "boleta electrónica" OR "comprobante de pago" OR "viaje con Uber" OR from:uber.com OR from:cabify.com OR from:rappi.com OR from:pedidosya.com)'

/**
 * Cómo traer de una vez los avisos de los últimos 2 meses: se buscan en el correo, se seleccionan
 * y se reenvían juntos como adjuntos a la dirección de Juntay. Cada uno se lee y se anota aparte.
 */
function ImportGuide({ address }: { address: string }) {
  const [provider, setProvider] = useState<Provider>('gmail')
  return (
    <>
      <p>
        Reenvía de una vez los avisos de pagos de los últimos 2 meses y Juntay anota cada uno en tus finanzas. Se hace desde una computadora. Si un aviso ya estaba anotado, no se
        anota dos veces; los de hace más de 2 meses no se leen.
      </p>
      <div className="segmented" role="tablist" aria-label="Tu correo">
        {PROVIDERS.map((item) => (
          <button key={item.id} role="tab" aria-selected={provider === item.id} className={provider === item.id ? 'is-active' : ''} onClick={() => setProvider(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {provider === 'gmail' ? (
        <ol className="steps-list mail-steps">
          <li>
            Abre <Outside href={`https://mail.google.com/mail/u/0/#search/${encodeURIComponent(GMAIL_SEARCH)}`}>esta búsqueda en Gmail</Outside>, o copia el texto y pégalo en el
            buscador de Gmail:
            <CopyBox value={GMAIL_SEARCH} label="Búsqueda para Gmail" />
          </li>
          <li>Marca la casilla de arriba de la lista para elegir todos. Quita los que no sean pagos, si ves alguno.</li>
          <li>Toca los tres puntos (Más) y elige «Reenviar como archivo adjunto».</li>
          <li>
            En «Para» pega tu dirección de Juntay y envía. Si tienes más de una página de avisos, repite con la siguiente.
            <CopyBox value={address} label="Tu dirección de Juntay" />
          </li>
        </ol>
      ) : (
        <ol className="steps-list mail-steps">
          <li>
            Abre <Outside href="https://outlook.live.com/mail/0/">Outlook</Outside> en el navegador y busca los avisos: escribe «Yape», «Plin» o el nombre de tu banco.
          </li>
          <li>Con Filtros, elige las fechas de los últimos 2 meses.</li>
          <li>Selecciona los avisos (con Ctrl o Mayúsculas) y toca «Reenviar»: Outlook los pone como datos adjuntos.</li>
          <li>
            En «Para» pega tu dirección de Juntay y envía. Repite con cada banco o app.
            <CopyBox value={address} label="Tu dirección de Juntay" />
          </li>
        </ol>
      )}
      <p>Llega aquí como una importación y se lee en unos minutos. Después revisa en tus finanzas los movimientos que dicen «Sin revisar».</p>
    </>
  )
}

const countMails = (total: number) => `${total} ${total === 1 ? 'correo' : 'correos'}`
/** El nombre de una importación: llegó reenviada o se leyó del Gmail de la persona. */
const bundleTitle = (bundle: MailBundle) => (bundle.source === 'gmail' ? `Lectura de tu Gmail: ${countMails(bundle.total)}` : `Importación de ${countMails(bundle.total)}`)

/** Cómo va la lectura de un lote, en una línea. */
function bundleLine(bundle: MailBundle) {
  const read = bundle.added + bundle.merged
  if (bundle.stalled) return `Se interrumpió en ${bundle.done} de ${bundle.total}. ${bundle.source === 'gmail' ? 'Conecta tu Gmail otra vez' : 'Reenvíalo'} y sigue donde se quedó.`
  if (!bundle.finished) return `Leyendo ${bundle.done} de ${bundle.total}…`
  if (bundle.capped) return `Llegaste al tope de tu plan: ${read} ${read === 1 ? 'pago anotado' : 'pagos anotados'}, ${bundle.capped} ${bundle.capped === 1 ? 'aviso quedó' : 'avisos quedaron'} sin leer`
  return read ? `${read} ${read === 1 ? 'pago anotado' : 'pagos anotados'} de ${bundle.total} ${bundle.total === 1 ? 'correo' : 'correos'}` : `Sin pagos nuevos en ${bundle.total} correos`
}

const usd = (n: number) => `US$ ${n.toFixed(2)}`

const solesOf = (cents: number) => `S/ ${(cents / 100).toFixed(2)}`
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' })

/**
 * Los planes de lectura con IA. Si el servidor tiene Culqi, se pagan aquí por un mes o un año
 * (tarjeta o Yape, sin renovación automática); si no, se piden por correo.
 */
function PlansModal({ plans, current, onClose, onPaid }: { plans: MailPlan[]; current: string; onClose: () => void; onPaid: () => void }) {
  const [pay, setPay] = useState<{ enabled: boolean; public_key: string; email: string; current: PlanBudget; offers: PlanOffer[] } | null>(null)
  const [period, setPeriod] = useState<'mes' | 'anio'>('mes')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
  useEffect(() => {
    let alive = true
    pagos
      .config()
      .then((result) => {
        if (alive) setPay(result)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const mine = pay?.current.plan || current
  const until = pay?.current.until || ''

  // Con el token del checkout se hace el cargo; si el banco pide autenticar la tarjeta, se repite con 3DS.
  const charge = async (offer: PlanOffer, amountCents: number, token: string, deviceId: string) => {
    if (!pay) return
    setBusy(true)
    setNote({ text: 'Procesando tu pago…', error: false })
    try {
      const body = { plan: offer.id, period, token, ...(deviceId ? { device_id: deviceId } : {}) }
      let result = await pagos.charge(body)
      if (result.review) {
        setNote({ text: 'Tu banco pide confirmar el pago…', error: false })
        const auth = await culqi3ds({ publicKey: pay.public_key, token, amountCents, email: pay.email })
        result = await pagos.charge({ ...body, auth_3ds: auth })
      }
      if (!result.ok || !result.current) throw new Error('No se pudo confirmar el pago. Vuelve a intentarlo.')
      setPay({ ...pay, current: result.current })
      setNote({
        text: `Listo: tu plan ${result.current.label} está activo${result.current.until ? ` hasta el ${dayOf(result.current.until)}` : ''}. Vuelve a sincronizar para leer lo que quedó pendiente.`,
        error: false,
      })
      onPaid()
    } catch (err) {
      setNote({ text: err instanceof Error && err.message ? err.message : 'No se pudo hacer el pago.', error: true })
    } finally {
      setBusy(false)
    }
  }

  const start = async (offer: PlanOffer) => {
    if (!pay) return
    const chosen = offer.periods.find((item) => item.id === period)
    if (!chosen) return
    setNote(null)
    try {
      const deviceId = await culqiDevice(pay.public_key)
      await openCulqi({
        publicKey: pay.public_key,
        title: `Juntay · Plan ${offer.label}`,
        amountCents: chosen.amount_cents,
        email: pay.email,
        onToken: (token) => void charge(offer, chosen.amount_cents, token, deviceId),
      })
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : 'No se pudo abrir el pago.', error: true })
    }
  }

  const canPay = Boolean(pay?.enabled && pay.email)
  return (
    <Modal open onClose={onClose} title="Planes de Juntay" description="Cuánto puede leer Juntay de tus correos cada mes">
      {canPay ? (
        <p className="small">
          Pagar por:{' '}
          {(['mes', 'anio'] as const).map((id) => (
            <label key={id} style={{ marginRight: 12 }}>
              <input type="radio" name="periodo" checked={period === id} disabled={busy} onChange={() => setPeriod(id)} /> {id === 'mes' ? '1 mes' : '1 año'}
            </label>
          ))}
        </p>
      ) : null}
      <ul className="mail-bundle small">
        {plans.map((plan) => {
          const offer = canPay ? pay?.offers.find((item) => item.id === plan.id) : undefined
          const chosen = offer?.periods.find((item) => item.id === period)
          return (
            <li key={plan.id}>
              <strong>{plan.label}</strong> · {plan.price ? `${usd(plan.price)} al mes` : 'sin costo'} · hasta {usd(plan.cap)} de lectura al mes
              {plan.id === mine ? ` (tu plan${until ? `, hasta el ${dayOf(until)}` : ''})` : ''}
              {offer && chosen ? (
                <>
                  {' '}
                  <Button variant="soft" size="sm" disabled={busy} onClick={() => void start(offer)}>
                    {plan.id === mine ? 'Renovar' : 'Pagar'} {solesOf(chosen.amount_cents)}
                  </Button>
                </>
              ) : null}
            </li>
          )
        })}
      </ul>
      {note ? (
        <p className={note.error ? 'gate-error' : 'small fin-sync-ok'} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </p>
      ) : null}
      <p className="small muted">
        Los avisos de bancos, Yape y Plin que Juntay reconoce solo no consumen tu plan.{' '}
        {canPay ? (
          'Pagas con tarjeta o Yape a través de Culqi, en soles. No hay cobros automáticos: el plan vence solo si no lo renuevas, y vuelves al plan gratis.'
        ) : pay?.enabled ? (
          'Para pagar un plan necesitas una cuenta con correo: entra con tu correo o con Google.'
        ) : (
          <>
            Pronto podrás pagar tu plan desde aquí; por ahora escríbenos a <a href="mailto:yuplasencia@gmail.com">yuplasencia@gmail.com</a> y lo activamos.
          </>
        )}
      </p>
    </Modal>
  )
}

/**
 * «Conectar mi Gmail» / «Sincronizar Gmail»:
 * - La primera vez pide permiso en Google y lee los últimos 7 días.
 * - Después conserva el permiso en Google (la llave temporal solo vive en esta sesión del navegador),
 *   de modo que «Sincronizar Gmail» trae los pagos nuevos de un toque (o en silencio si la llave sigue vigente).
 */
function GmailConnect({
  clientId,
  days,
  syncedAt = '',
  onStarted,
  onDisconnected,
}: {
  clientId: string
  days: number
  syncedAt?: string
  onStarted: () => void
  onDisconnected?: () => void
}) {
  const ask = useRef<((alreadyConnected?: boolean) => Promise<string>) | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'asking' | 'sending'>('loading')
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
  const connected = Boolean(syncedAt)

  useEffect(() => {
    let alive = true
    prepareGmail(clientId)
      .then((request) => {
        if (!alive) return
        ask.current = request
        setState('ready')
      })
      .catch(() => {
        if (alive) setState('failed')
      })
    return () => {
      alive = false
    }
  }, [clientId])

  const runSync = async (customDays?: number, force = false) => {
    if (!ask.current) return
    setNote(null)
    setState('asking')
    try {
      let token = await ask.current(connected)
      setState('sending')
      let result
      try {
        result = await correo.gmail(token, customDays, force)
      } catch (err) {
        // Si la llave en memoria venció antes de tiempo, la limpia y pide una fresca.
        if (err instanceof ApiError && err.status === 401) {
          clearCachedGmailToken()
          setState('asking')
          token = await ask.current(connected)
          setState('sending')
          result = await correo.gmail(token, customDays, force)
        } else {
          throw err
        }
      }
      onStarted()
      if (result.total) {
        setNote({
          text: `Encontramos ${result.total} ${result.total === 1 ? 'aviso nuevo' : 'avisos nuevos'} en tu Gmail. Se están anotando en tus finanzas…`,
          error: false,
        })
      } else {
        setNote({
          text: connected
            ? 'Tu Gmail está al día: no hay avisos de pago nuevos desde la última lectura.'
            : `No encontramos avisos de pago de los últimos ${customDays || days} días en ese Gmail.`,
          error: false,
        })
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : ''
      if (text !== GMAIL_CANCELLED) setNote({ text: text || 'No se pudo sincronizar tu Gmail', error: true })
    } finally {
      setState('ready')
    }
  }

  const disconnect = async () => {
    setState('sending')
    setNote(null)
    const prev = clearCachedGmailToken()
    try {
      await correo.disconnectGmail(prev)
      onDisconnected?.()
      setNote({ text: 'Se desconectó tu Gmail. Lo que ya estaba anotado en tus finanzas se mantiene.', error: false })
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : 'No se pudo desconectar', error: true })
    } finally {
      setState('ready')
    }
  }

  return (
    <>
      <div className="btn-group">
        <Button icon={connected ? 'refresh' : 'mail'} disabled={state !== 'ready'} onClick={() => void runSync()}>
          {state === 'asking' ? 'Conectando con Google…' : state === 'sending' ? 'Sincronizando tu Gmail…' : connected ? 'Sincronizar Gmail ahora' : 'Conectar mi Gmail'}
        </Button>
        {connected ? (
          <>
            <Button variant="soft" size="sm" disabled={state !== 'ready'} onClick={() => void runSync(days, true)}>
              Revisar {days} días
            </Button>
            <Button variant="ghost" size="sm" disabled={state !== 'ready'} onClick={() => void disconnect()}>
              Desconectar
            </Button>
          </>
        ) : null}
      </div>
      {state === 'failed' ? (
        <p className="gate-error" role="alert">
          No se pudo cargar Google. Revisa tu conexión y vuelve a abrir esta pantalla.
        </p>
      ) : note ? (
        <p className={note.error ? 'gate-error' : 'small fin-sync-ok'} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </p>
      ) : null}
      {!connected ? (
        <p className="small muted">
          Estamos en piloto: la primera vez Google avisa que todavía no verificó a Juntay. Toca «Configuración avanzada» y luego «Ir a juntay.pe».
        </p>
      ) : null}
    </>
  )
}

/**
 * La invitación que aparece una vez, al entrar: traer los pagos que ya están en el correo y dejar
 * la regla para los que lleguen. Nada se lee sin que la persona lo autorice en Google o reenvíe sus
 * correos. No aparece si el servidor no recibe correos o no los lee solo.
 */
export function MailWelcome() {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // Si el servidor ofrece leer Gmail: el cliente de Google y cuántos días se leen.
  const [gmail, setGmail] = useState<{ clientId: string; days: number } | null>(null)
  useEffect(() => {
    let alive = true
    correo
      .list()
      .then((result) => {
        if (!alive || !result.enabled || !result.welcome) return
        if (result.gmail) setGmail({ clientId: result.gmail, days: result.gmail_days || 7 })
        setOpen(true)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const answer = async (value: 'si' | 'no') => {
    setBusy(true)
    await correo.welcome(value).catch(() => {})
    setOpen(false)
    setBusy(false)
    if (value === 'si') openMailImport()
  }
  // Ya empezó la lectura de su Gmail: la invitación queda respondida y se muestra cómo avanza.
  const started = async () => {
    await correo.welcome('si').catch(() => {})
    setOpen(false)
    openMailInbox()
  }

  if (!open) return null
  if (gmail) {
    return (
      <Modal open onClose={() => void answer('no')} title="Tus pagos, anotados solos" description="Con los correos de tu banco, Yape o Plin">
        <div className="mail-welcome">
          <ol className="steps-list mail-steps">
            <li>
              <strong>Tu última semana, con un toque.</strong> Das permiso en Google y Juntay busca en tu Gmail los avisos de pago de los últimos {gmail.days} días y anota cada uno
              en tus finanzas.
            </li>
            <li>
              <strong>De aquí en adelante.</strong> Creas una regla en tu correo y cada aviso nuevo llega y se anota solo. Tú solo confirmas que esté bien.
            </li>
          </ol>
          <p className="small muted">
            Juntay solo busca avisos de pago y nunca guarda la llave ni el texto de tus correos en su base. Puedes sincronizar tus nuevos pagos de un toque cuando quieras (o dejar una
            regla de reenvío para que entren solos las 24 horas). ¿Usas Outlook? Reenvía tú los avisos.
          </p>
          <div className="mail-gmail">
            <GmailConnect clientId={gmail.clientId} days={gmail.days} onStarted={() => void started()} />
          </div>
          <div className="btn-group">
            <Button variant="soft" disabled={busy} onClick={() => void answer('si')}>
              Prefiero reenviarlos
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void answer('no')}>
              Ahora no
            </Button>
          </div>
        </div>
      </Modal>
    )
  }
  return (
    <Modal open onClose={() => void answer('no')} title="Tus pagos, anotados solos" description="Con los correos de tu banco, Yape o Plin">
      <div className="mail-welcome">
        <ol className="steps-list mail-steps">
          <li>
            <strong>Los últimos 2 meses.</strong> Reenvías de una vez los avisos de pagos de tu correo y Juntay anota cada uno en tus finanzas.
          </li>
          <li>
            <strong>De aquí en adelante.</strong> Creas una regla en tu correo y cada aviso nuevo llega y se anota solo. Tú solo confirmas que esté bien.
          </li>
        </ol>
        <p className="small muted">
          Juntay no entra a tu buzón: solo lee los correos que tú le reenvías, y solo para anotar tus pagos. Lo dejas cuando quieras quitando la regla en tu correo. Necesitas una
          computadora, unos 5 minutos.
        </p>
        <div className="btn-group">
          <Button icon="mail" disabled={busy} onClick={() => void answer('si')}>
            Sí, empezar
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => void answer('no')}>
            Ahora no
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * Correos de pagos: la persona reenvía a su dirección privada el aviso de su banco, la constancia
 * de Yape o Plin o el recibo de un delivery, y desde aquí lo lleva a Mis finanzas. Juntay no entra
 * a su buzón: solo ve lo que ella reenvía. No aparece si el servidor no recibe correos.
 */
export function MailInbox({ onImported }: { onImported?: () => void }) {
  // auto: el servidor lee y anota solo cada correo que llega.
  const [box, setBox] = useState<{
    address: string
    forwarding: boolean
    forwardingActive: boolean
    auto: boolean
    mails: InboxMail[]
    gmail: string
    gmailDays: number
    gmailSyncAt: string
    appsRescanned: boolean
    plan: { plan: string; label: string; cap: number; spent: number } | null
    plans: MailPlan[]
  } | null>(null)
  const [plansOpen, setPlansOpen] = useState(false)
  const [shown, setShown] = useState(false)
  const [loading, setLoading] = useState(false)
  const [quickSyncing, setQuickSyncing] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const quickAskRef = useRef<((alreadyConnected?: boolean) => Promise<string>) | null>(null)
  const [renewing, setRenewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)

  const firstLoad = useRef(true)
  const load = useCallback(() => {
    setLoading(true)
    return correo
      .list()
      .then((result) => {
        if (!result.enabled) return
        setBox({
          address: result.address,
          forwarding: result.forwarding ?? Boolean(result.address),
          forwardingActive: Boolean(result.forwarding_active),
          auto: result.auto,
          mails: result.mails,
          gmail: result.gmail || '',
          gmailDays: result.gmail_days || 7,
          gmailSyncAt: result.gmail_sync_at || '',
          appsRescanned: Boolean(result.apps_rescanned),
          plan: result.plan || null,
          plans: result.plans || [],
        })
        if (firstLoad.current && result.auto && result.welcome_answer === 'si' && !result.mails.some((mail) => mail.bundle) && !result.gmail_sync_at) {
          setShown(true)
          setImportOpen(true)
        }
        firstLoad.current = false
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  // Se actualiza al instante por SSE cuando llega un correo o avanza una lectura.
  useLiveTopic(['correo'], () => void load())

  // Prepara el cliente OAuth para el botón rápido de sincronizar en la cabecera y para el auto-sync silencioso.
  useEffect(() => {
    if (!box?.gmail) return
    let alive = true
    prepareGmail(box.gmail)
      .then((reqFn) => {
        if (alive) quickAskRef.current = reqFn
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [box?.gmail])

  // Si la llave temporal sigue vigente en esta sesión y pasaron más de 2 minutos (o falta recuperar apps como Uber), busca en silencio.
  useEffect(() => {
    if (!box?.gmail || !box.gmailSyncAt) return
    const autoCheck = () => {
      if (document.visibilityState !== 'visible') return
      const token = cachedGmailToken()
      if (!token) return
      const needsApps = !box.appsRescanned
      const ageMs = Date.now() - Date.parse(box.gmailSyncAt || '0')
      if (!needsApps && ageMs < 2 * 60_000) return
      correo
        .gmail(token, needsApps ? box.gmailDays : 7)
        .then((res) => {
          void load()
          if (res.total) onImported?.()
        })
        .catch((err) => {
          if (err instanceof ApiError && err.status === 401) clearCachedGmailToken()
        })
    }
    autoCheck()
    document.addEventListener('visibilitychange', autoCheck)
    return () => document.removeEventListener('visibilitychange', autoCheck)
  }, [box?.gmail, box?.gmailSyncAt, box?.appsRescanned, box?.gmailDays, load, onImported])

  const quickSync = async () => {
    if (!box?.gmail) return
    if (!quickAskRef.current) {
      setShown(true)
      return
    }
    setQuickSyncing(true)
    setError(null)
    try {
      const connected = Boolean(box.gmailSyncAt)
      let token = await quickAskRef.current(connected)
      let res
      try {
        res = await correo.gmail(token)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          clearCachedGmailToken()
          token = await quickAskRef.current(connected)
          res = await correo.gmail(token)
        } else {
          throw err
        }
      }
      await load()
      if (res.total) {
        setShown(true)
        onImported?.()
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      if (msg && msg !== GMAIL_CANCELLED) {
        setError(msg)
        setShown(true)
      }
    } finally {
      setQuickSyncing(false)
    }
  }

  // Viene de la bienvenida: se abre la guía para traer los últimos 2 meses.
  useEffect(() => {
    const openImport = () => {
      if (!takeMailImport()) return
      setShown(true)
      setImportOpen(true)
      window.setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200)
    }
    openImport()
    window.addEventListener(IMPORT_EVENT, openImport)
    return () => window.removeEventListener(IMPORT_EVENT, openImport)
  }, [box !== null])

  // Empezó una lectura de Gmail: se trae la lista y, por si ya terminó (pocos avisos se leen en
  // segundos), también los movimientos. Si sigue leyendo, se traen de nuevo cuando acabe.
  const started = () => void load().then(() => onImported?.())
  // Empezó desde la bienvenida: la lista se despliega para ver cómo avanza.
  useEffect(() => {
    const openList = () => {
      if (!takeMailOpen()) return
      setShown(true)
      started()
      window.setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200)
    }
    openList()
    window.addEventListener(MAIL_EVENT, openList)
    return () => window.removeEventListener(MAIL_EVENT, openList)
  }, [box !== null, load])

  // Mientras se lee una importación, la lista se actualiza sola.
  const reading = Boolean(box?.mails.some((mail) => mail.bundle && !mail.bundle.finished && !mail.bundle.stalled))
  useEffect(() => {
    if (!reading) return
    const timer = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(timer)
  }, [reading, load])
  // Al terminar de leerse, sus pagos ya están en Mis finanzas: la pantalla los trae sin recargar.
  const wasReading = useRef(false)
  useEffect(() => {
    if (wasReading.current && !reading) onImported?.()
    wasReading.current = reading
  }, [reading, onImported])

  // El código de Gmail más reciente; cuando llega, la guía se abre sola en su paso.
  const confirm = box?.mails.find((mail) => mail.confirm)?.confirm ?? null
  const confirmCode = confirm?.code
  useEffect(() => {
    if (confirmCode) setGuideOpen(true)
  }, [confirmCode])

  if (!box) return null
  const open = box.mails.find((mail) => mail.id === openId) ?? null

  // El correo con el código de Gmail no es un pago: no cuenta entre los que faltan revisar.
  const payments = box.mails.filter((mail) => !mail.confirm)
  // Por revisar: los que no se anotaron solos ni se descartaron por no traer un pago (una importación se lee sola).
  const pending = payments.filter((mail) => !mail.finanzas_at && mail.auto !== 'sin pago' && mail.auto !== 'propia' && mail.auto !== 'lote').length
  const total = box.mails.length
  const onlyCode = Boolean(confirm) && !payments.length
  const sessionTokenActive = Boolean(cachedGmailToken())
  const needsCatalogUpgrade = Boolean(box.gmailSyncAt && !box.appsRescanned)
  const gmailStatus = box.gmailSyncAt
    ? needsCatalogUpgrade
      ? 'Toca «Sincronizar Gmail» para leer comercios y Uber'
      : sessionTokenActive
        ? `Gmail activo (${relativeSync(box.gmailSyncAt)})`
        : `Última lectura ${relativeSync(box.gmailSyncAt)} · Toca Sincronizar`
    : ''
  const hint = reading
    ? 'Sincronizando pagos…'
    : onlyCode
      ? 'Llegó el código de Gmail'
      : pending
        ? `${pending} por revisar${gmailStatus ? ` · ${gmailStatus}` : ''}`
        : gmailStatus
          ? `${gmailStatus}${box.forwardingActive ? ' · Reenvío 24/7 activo' : ''}`
          : !total
            ? box.gmail
              ? 'Conecta tu Gmail o activa el reenvío automático'
              : 'Reenvía los de tu banco, Yape o delivery'
            : total === 1
              ? '1 correo guardado'
              : `${total} correos guardados`

  const renew = async () => {
    setBusy(true)
    setError(null)
    try {
      const { address } = await correo.renew()
      setBox((current) => (current ? { ...current, address } : current))
      setRenewing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la dirección')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mail-inbox" aria-label="Correos de pagos" ref={sectionRef}>
      <div className="mail-bar-wrap">
        <button className={`shot-tile ${shown ? 'is-open' : ''}`} onClick={() => setShown((current) => !current)} aria-expanded={shown} aria-controls="correos-lista">
          <span className="shot-tile-icon">
            <Icon name="mail" size={22} />
          </span>
          <span className="shot-tile-text">
            <strong>Correos de pagos</strong>
            <span className="muted small">{hint}</span>
          </span>
          {pending ? <span className="photos-link-count">{pending}</span> : null}
          <Icon name="chevronDown" size={17} className="shot-tile-caret" />
        </button>
        {box.gmail ? (
          <Button
            variant={!box.gmailSyncAt || needsCatalogUpgrade ? 'primary' : 'soft'}
            size="sm"
            icon="refresh"
            className="mail-quick-sync"
            disabled={quickSyncing || reading}
            onClick={() => void quickSync()}
          >
            {quickSyncing || reading ? 'Sincronizando…' : box.gmailSyncAt ? 'Sincronizar Gmail' : 'Conectar Gmail'}
          </Button>
        ) : null}
      </div>
      {shown ? (
        <div id="correos-lista" className="mail-panel">
          <div className="mail-how">
            {box.gmail ? (
              <div className="mail-confirm mail-gmail">
                <div className="mail-sync-head">
                  <strong>{box.gmailSyncAt ? 'Sincronización con tu Gmail' : 'Conecta tu Gmail'}</strong>
                  <span className={`badge ${!box.gmailSyncAt || needsCatalogUpgrade ? 'tone-warning' : sessionTokenActive ? 'tone-success' : 'tone-info'}`}>
                    {!box.gmailSyncAt
                      ? 'Sin conectar'
                      : needsCatalogUpgrade
                        ? 'Catálogo actualizado · toca sincronizar'
                        : sessionTokenActive
                          ? `Sesión activa · ${relativeSync(box.gmailSyncAt)}`
                          : `En pausa · última lectura ${relativeSync(box.gmailSyncAt)}`}
                  </span>
                </div>
                <p className="small">
                  {box.gmailSyncAt
                    ? sessionTokenActive
                      ? 'Tu sesión temporal de Google (~1 h) está activa: Juntay busca recibos de bancos, Yape, Plin, Uber y comercios del Perú. Puedes tocar «Sincronizar Gmail ahora» cuando quieras.'
                      : 'Por seguridad Google da llaves temporales de 1 hora: toca «Sincronizar Gmail ahora» para leer tus pagos nuevos (o activa abajo el reenvío 24/7 para que entren solos siempre).'
                    : `Das permiso en Google y Juntay busca en los últimos ${box.gmailDays} días recibos de bancos, billeteras, Uber, apps y comercios del Perú.`}
                </p>
                <GmailConnect
                  clientId={box.gmail}
                  days={box.gmailDays}
                  syncedAt={box.gmailSyncAt}
                  onStarted={started}
                  onDisconnected={() => void load()}
                />
                {box.plan ? (
                  <p className="small">
                    Plan {box.plan.label}: usaste {usd(Math.min(box.plan.spent, box.plan.cap))} de {usd(box.plan.cap)} de lectura este mes.{' '}
                    {box.plan.spent >= box.plan.cap ? 'Llegaste al tope: los avisos que necesitan lectura con IA esperan al próximo mes o a un plan mayor. ' : ''}
                    <button type="button" className="link-btn" onClick={() => setPlansOpen(true)}>
                      Ver planes
                    </button>
                  </p>
                ) : null}
              </div>
            ) : null}
            {box.forwarding ? (
              <>
                <div className="mail-sync-head">
                  <span className="small">
                    <strong>Reenvío automático 24/7</strong> (con la app cerrada)
                  </span>
                  <span className={`badge ${box.forwardingActive ? 'tone-success' : 'tone-neutral'}`}>
                    {box.forwardingActive ? 'Activo' : 'Opcional · sin regla aún'}
                  </span>
                </div>
                <p className="small">
                  Reenvía a esta dirección los avisos de tu banco, Yape, Plin o delivery.{' '}
                  {box.auto ? 'Apenas llegan, Juntay los anota en vivo en tus finanzas sin recargar la página.' : ''}
                </p>
                <CopyBox value={box.address} label="Tu dirección de Juntay" />
              </>
            ) : null}
            {error ? (
              <p className="gate-error" role="alert">
                {error}
              </p>
            ) : null}
            {box.auto && box.forwarding ? (
              <details className="mail-help small" open={importOpen} onToggle={(event) => setImportOpen(event.currentTarget.open)}>
                <summary>{box.gmail ? 'Traer los últimos 2 meses reenviándolos (también desde Outlook)' : 'Traer los pagos de los últimos 2 meses'}</summary>
                <ImportGuide address={box.address} />
              </details>
            ) : null}
            {box.forwarding ? (
              <details className="mail-help small" open={guideOpen} onToggle={(event) => setGuideOpen(event.currentTarget.open)}>
                <summary>Configurar regla en Gmail u Outlook para que entren solos las 24 h</summary>
                <ForwardGuide confirm={confirm} />
                {renewing ? (
                  <div className="mail-renew">
                    <p>La dirección actual deja de recibir. Si creaste una regla de reenvío, tendrás que ponerle la nueva.</p>
                    <div className="btn-group">
                      <Button variant="danger" size="sm" disabled={busy} onClick={() => void renew()}>
                        Sí, cambiarla
                      </Button>
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRenewing(false)}>
                        Volver
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p>
                    ¿Tu dirección llegó a manos de otra persona?{' '}
                    <button className="link-btn" onClick={() => setRenewing(true)}>
                      Cambiar dirección
                    </button>
                  </p>
                )}
              </details>
            ) : null}
          </div>

          <div className="mail-list-head">
            <p className="photo-inbox-count small">
              {!total
                ? 'Todavía no llega ningún correo. Reenvía el primero y toca Actualizar.'
                : onlyCode
                  ? 'Llegó el código de Gmail: está en el paso 3 de la guía. Cuando lo uses, quita ese correo.'
                  : pending
                  ? `${pending} ${pending === 1 ? 'correo por revisar' : 'correos por revisar'}. Toca uno para llevarlo a tus finanzas.`
                  : box.auto
                    ? 'Tus correos ya están en tus finanzas. Toca uno para ver cómo quedó.'
                    : 'Ya revisaste todos tus correos. Quita los que no necesites.'}
            </p>
            <Button variant="ghost" size="sm" icon="refresh" disabled={loading} onClick={() => void load()}>
              {loading ? 'Actualizando…' : 'Actualizar'}
            </Button>
          </div>
          {total ? (
            <ul className="mail-list">
              {box.mails.map((mail) => (
                <li key={mail.id}>
                  <button className="mail-row" onClick={() => setOpenId(mail.id)}>
                    <span className="mail-row-text">
                      <strong>{mail.bundle ? bundleTitle(mail.bundle) : mail.subject || 'Sin asunto'}</strong>
                      <span className="small muted">
                        {mail.sender} · {when(mail.created_at)}
                      </span>
                      {mail.bundle ? (
                        <span className="small muted">{bundleLine(mail.bundle)}</span>
                      ) : mail.preview ? (
                        <span className="small muted">{mail.preview}</span>
                      ) : null}
                    </span>
                    {mail.bundle ? (
                      mail.bundle.stalled ? (
                        <span className="badge tone-warning">Interrumpida</span>
                      ) : mail.bundle.finished ? (
                        <span className="badge tone-success">Importada</span>
                      ) : (
                        <span className="badge tone-info">Leyendo…</span>
                      )
                    ) : mail.confirm ? (
                      <span className="badge tone-brand-soft">Código de Gmail</span>
                    ) : mail.auto === 'anotado' ? (
                      <span className="badge tone-success">Anotado solo</span>
                    ) : mail.auto === 'unido' ? (
                      <span className="badge tone-info">Ya estaba anotado</span>
                    ) : mail.auto === 'sin pago' && !mail.finanzas_at ? (
                      <span className="badge tone-muted">No es un pago</span>
                    ) : mail.auto === 'propia' && !mail.finanzas_at ? (
                      <span className="badge tone-muted">Entre tus cuentas</span>
                    ) : mail.finanzas_at ? (
                      <span className="badge tone-info">En finanzas</span>
                    ) : (
                      <span className="badge tone-warning">Por revisar</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {open ? (
        <MailActions
          mail={open}
          onClose={() => setOpenId(null)}
          onUpgrade={box.plans.length ? () => setPlansOpen(true) : undefined}
          onRemoved={() => {
            setBox((current) => (current ? { ...current, mails: current.mails.filter((mail) => mail.id !== open.id) } : current))
            setOpenId(null)
          }}
        />
      ) : null}
      {plansOpen ? <PlansModal plans={box.plans} current={box.plan?.plan || 'gratis'} onClose={() => setPlansOpen(false)} onPaid={() => void load()} /> : null}
    </section>
  )
}

/** Qué pasó con cada correo de una importación. */
function BundleSummary({ bundle, onUpgrade }: { bundle: MailBundle; onUpgrade?: () => void }) {
  // Cómo intentarlo otra vez: reenviando el lote o conectando el Gmail de nuevo.
  const gmail = bundle.source === 'gmail'
  // [cuántos, si es uno, si son varios]
  const rows: [number, string, string][] = [
    [bundle.added, 'pago anotado, por revisar en tus finanzas', 'pagos anotados, por revisar en tus finanzas'],
    [bundle.merged, 'ya estaba anotado (se unió a su movimiento)', 'ya estaban anotados (se unieron a su movimiento)'],
    [bundle.none, 'no era un pago', 'no eran un pago'],
    [bundle.own || 0, 'fue a una cuenta tuya: no es un gasto', 'fueron a cuentas tuyas: no son gastos'],
    [bundle.repeated, 'ya se había leído antes', 'ya se habían leído antes'],
    [bundle.capped || 0, 'quedó sin leer por el tope de tu plan', 'quedaron sin leer por el tope de tu plan'],
    [bundle.old, 'es de hace más de 2 meses: no se leyó', 'son de hace más de 2 meses: no se leyeron'],
    [bundle.over, `pasó el tope de lectura: ${gmail ? 'conecta tu Gmail mañana' : 'reenvíalo mañana'}`, `pasaron el tope de lectura: ${gmail ? 'conecta tu Gmail mañana' : 'reenvíalos mañana'}`],
    [
      bundle.failed,
      `no se pudo leer: ${gmail ? 'conecta tu Gmail otra vez para intentarlo' : 'reenvíalo para intentarlo otra vez'}`,
      `no se pudieron leer: ${gmail ? 'conecta tu Gmail otra vez para intentarlo' : 'reenvíalos para intentarlo otra vez'}`,
    ],
  ]
  return (
    <div className="mail-confirm">
      <p className="small">
        <strong>{bundleLine(bundle)}</strong>
      </p>
      {!bundle.finished && !bundle.stalled ? (
        <div className="mail-progress" role="progressbar" aria-valuemin={0} aria-valuemax={bundle.total} aria-valuenow={bundle.done}>
          <span style={{ width: `${bundle.total ? Math.round((bundle.done / bundle.total) * 100) : 0}%` }} />
        </div>
      ) : null}
      <ul className="mail-bundle small">
        {rows
          .filter(([count]) => count > 0)
          .map(([count, one, many]) => (
            <li key={many}>
              <strong>{count}</strong> {count === 1 ? one : many}
            </li>
          ))}
      </ul>
      {bundle.capped ? (
        <p className="small">
          Llegaste al tope de lectura de este mes{bundle.plan ? ` de tu plan ${bundle.plan}` : ''}
          {bundle.cap ? ` (${usd(bundle.cap)})` : ''}. Mejora tu plan y vuelve a sincronizar para leer lo que falta de los últimos 7 días, o espera al próximo mes.{' '}
          {onUpgrade ? (
            <button type="button" className="link-btn" onClick={onUpgrade}>
              Ver planes
            </button>
          ) : null}
        </p>
      ) : null}
      <p className="small muted">Juntay no guarda el texto de estos correos: solo los movimientos que anotó.</p>
    </div>
  )
}

function MailActions({ mail, onClose, onRemoved, onUpgrade }: { mail: InboxMail; onClose: () => void; onRemoved: () => void; onUpgrade?: () => void }) {
  const [body, setBody] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const bundle = mail.bundle
  useEffect(() => {
    // Una importación no guarda el texto de sus correos: se muestra su resumen.
    if (bundle) return
    let alive = true
    correo
      .get(mail.id)
      .then((result) => {
        if (alive) setBody(result.mail.body)
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'No se pudo abrir el correo')
      })
    return () => {
      alive = false
    }
  }, [mail.id, Boolean(bundle)])

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await correo.remove(mail.id)
      onRemoved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo quitar')
      setBusy(false)
    }
  }

  const notes = [
    mail.has_doc ? 'Trae un PDF adjunto: al llevarlo a tus finanzas se lee ese archivo.' : '',
    mail.photos ? `${mail.photos === 1 ? 'Su foto adjunta está' : `Sus ${mail.photos} fotos adjuntas están`} en Mis fotos.` : '',
    mail.finanzas_at && !mail.auto ? `Lo llevaste a tus finanzas el ${when(mail.finanzas_at)}.` : '',
    mail.auto === 'sin pago' && !mail.finanzas_at ? 'Juntay no encontró un pago en este correo. Si lo hay, llévalo a tus finanzas.' : '',
    mail.auto === 'propia' && !mail.finanzas_at ? 'Es una transferencia a una cuenta que marcaste como tuya: no se anotó como gasto.' : '',
  ].filter(Boolean)
  const entry = mail.entry

  return (
    <Modal open onClose={onClose} title={bundle ? bundleTitle(bundle) : mail.subject || 'Sin asunto'} description={`De ${mail.sender} · ${when(mail.created_at)}`}>
      <div className="photo-actions">
        {mail.confirm ? (
          <div className="mail-confirm">
            <p className="small">
              Gmail pide este código para reenviar a Juntay los correos{mail.confirm.account ? ` de ${mail.confirm.account}` : ''}. Escríbelo en Gmail, donde agregaste tu dirección, y
              toca «Verificar».
            </p>
            <CopyBox value={mail.confirm.code} label="Código de confirmación de Gmail" code />
            <p className="small muted">Si tú no agregaste esta dirección en Gmail, no uses el código: quita el correo de la lista.</p>
          </div>
        ) : null}
        {entry ? (
          <div className="mail-confirm">
            <p className="small">
              {mail.auto === 'anotado'
                ? 'Juntay lo anotó solo en tus finanzas:'
                : mail.auto === 'unido'
                  ? 'Este pago ya estaba anotado en tus finanzas; el correo se unió a ese movimiento:'
                  : 'Está en tus finanzas:'}
            </p>
            <p className="mail-entry">
              <strong>{soles(entry.amount)}</strong>
              <span>
                {entry.kind === 'ingreso' ? 'Ingreso' : 'Gasto'}
                {entry.merchant ? ` · ${entry.merchant}` : ''} · {entry.date.slice(8, 10)}/{entry.date.slice(5, 7)}
                {entry.account ? ` · ${entry.account}` : ''}
              </span>
            </p>
          </div>
        ) : null}
        {bundle ? (
          <BundleSummary bundle={bundle} onUpgrade={onUpgrade} />
        ) : /* El correo se muestra como texto, nunca como HTML: es contenido que viene de fuera. */
        body === null && !error ? (
          <div className="splash-inline">
            <span className="spinner" />
          </div>
        ) : body ? (
          <pre className="mail-body">{body}</pre>
        ) : body === '' ? (
          <p className="small muted">Este correo no trae texto.</p>
        ) : null}
        {notes.length ? <p className="small muted">{notes.join(' ')}</p> : null}
        {error ? (
          <p className="gate-error" role="alert">
            {error}
          </p>
        ) : null}
        {confirming ? (
          <div className="photo-events">
            <p className="small">Se borra el correo de esta lista. Lo que ya guardaste en tus finanzas no cambia.</p>
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>
              Sí, quitar el correo
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Volver
            </Button>
          </div>
        ) : (
          <>
            {bundle ? (
              <Button icon="wallet" disabled={busy} onClick={() => goToFinanzas('#/gastos')}>
                Ver mis finanzas
              </Button>
            ) : mail.confirm ? null : entry ? (
              // Ya tiene su movimiento: se abre ese, en vez de anotarlo otra vez.
              <Button icon="wallet" disabled={busy} onClick={() => openEntryInFinanzas(entry)}>
                Ver en mis finanzas
              </Button>
            ) : (
              <Button icon="wallet" disabled={busy} onClick={() => sendInboxMailToFinanzas(mail.id)}>
                {mail.finanzas_at ? 'Llevar otra vez a mis finanzas' : 'A mis finanzas'}
              </Button>
            )}
            <Button variant="ghost" icon="trash" disabled={busy} onClick={() => setConfirming(true)}>
              Quitar de la lista
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}
