import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { correo } from '../api'
import { soles } from '../lib/format'
import { GMAIL_CANCELLED, prepareGmail } from '../lib/gmail'
import { IMPORT_EVENT, MAIL_EVENT, goToFinanzas, openEntryInFinanzas, openMailImport, openMailInbox, sendInboxMailToFinanzas, takeMailImport, takeMailOpen } from '../lib/shared'
import type { InboxMail, MailBundle } from '../types'
import { Button, Icon, Modal } from './ui'

const when = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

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
              <>Gmail manda un código a esta lista. Toca Actualizar, aquí abajo: cuando llegue, aparece en este paso. Pégalo en Gmail y toca «Verificar».</>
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

// Lo que se busca en Gmail para encontrar los avisos de pagos de los últimos 2 meses.
const GMAIL_SEARCH =
  'newer_than:2m -category:promotions (yape OR plin OR consumo OR "constancia de pago" OR "pago realizado" OR "pago exitoso" OR transferencia OR "operación realizada" OR "operación exitosa")'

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
  return read ? `${read} ${read === 1 ? 'pago anotado' : 'pagos anotados'} de ${bundle.total} ${bundle.total === 1 ? 'correo' : 'correos'}` : `Sin pagos nuevos en ${bundle.total} correos`
}

/**
 * «Conectar mi Gmail»: Google pide permiso para ver el correo y Juntay busca, una sola vez, los
 * avisos de pago de los últimos días. La llave que entrega Google va al servidor, que la suelta al
 * terminar; aquí no se guarda. onStarted: ya empezó la lectura (aparece en la lista como importación).
 */
function GmailConnect({ clientId, days, onStarted }: { clientId: string; days: number; onStarted: () => void }) {
  const ask = useRef<(() => Promise<string>) | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'asking' | 'sending'>('loading')
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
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

  const connect = async () => {
    if (!ask.current) return
    setNote(null)
    setState('asking')
    try {
      // La ventana de Google se abre aquí mismo, dentro del toque: después el navegador la bloquearía.
      const token = await ask.current()
      setState('sending')
      const result = await correo.gmail(token)
      if (result.total) onStarted()
      else setNote({ text: `No hay avisos de pago de los últimos ${days} días en ese Gmail. Si los recibes en otro correo, reenvíalos a tu dirección de Juntay.`, error: false })
    } catch (err) {
      const text = err instanceof Error ? err.message : ''
      if (text !== GMAIL_CANCELLED) setNote({ text: text || 'No se pudo conectar tu Gmail', error: true })
    } finally {
      setState('ready')
    }
  }

  return (
    <>
      <Button icon="mail" disabled={state !== 'ready'} onClick={() => void connect()}>
        {state === 'asking' ? 'Esperando a Google…' : state === 'sending' ? 'Buscando tus avisos…' : 'Conectar mi Gmail'}
      </Button>
      {state === 'failed' ? (
        <p className="gate-error" role="alert">
          No se pudo cargar Google. Revisa tu conexión y vuelve a abrir esta pantalla.
        </p>
      ) : note ? (
        <p className={note.error ? 'gate-error' : 'small'} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </p>
      ) : null}
      <p className="small muted">
        Estamos en piloto: Google avisa que todavía no verificó a Juntay. Para seguir, toca «Configuración avanzada» y luego «Ir a juntay.pe».
      </p>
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
        if (result.gmail) setGmail({ clientId: result.gmail, days: result.gmail_days || 31 })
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
              <strong>Tu último mes, con un toque.</strong> Das permiso en Google y Juntay busca en tu Gmail los avisos de pago de los últimos {gmail.days} días y anota cada uno
              en tus finanzas.
            </li>
            <li>
              <strong>De aquí en adelante.</strong> Creas una regla en tu correo y cada aviso nuevo llega y se anota solo. Tú solo confirmas que esté bien.
            </li>
          </ol>
          <p className="small muted">
            Juntay lee tu Gmail una sola vez, solo busca avisos de pago y suelta el permiso al terminar: no guarda la llave de tu correo ni el texto de los avisos. ¿Usas Outlook o
            prefieres no dar permiso? Reenvía tú los avisos.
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
  const [box, setBox] = useState<{ address: string; auto: boolean; mails: InboxMail[]; gmail: string; gmailDays: number } | null>(null)
  const [shown, setShown] = useState(false)
  const [loading, setLoading] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  const [renewing, setRenewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // El correo abierto, por su id: así sigue al día mientras la lista se actualiza (una importación que se lee).
  const [openId, setOpenId] = useState<number | null>(null)

  // Dijo que sí a traer sus pagos y todavía no llega ninguna importación: la guía sigue abierta cada
  // vez que vuelve (solo al cargar la primera vez, para no reabrirla si la cierra).
  const firstLoad = useRef(true)
  const load = useCallback(() => {
    setLoading(true)
    return correo
      .list()
      .then((result) => {
        if (!result.enabled) return
        setBox({ address: result.address, auto: result.auto, mails: result.mails, gmail: result.gmail || '', gmailDays: result.gmail_days || 31 })
        if (firstLoad.current && result.auto && result.welcome_answer === 'si' && !result.mails.some((mail) => mail.bundle)) {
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
  const hint = !total ? (box.gmail ? 'Conecta tu Gmail o reenvía tus avisos' : 'Reenvía los de tu banco, Yape o delivery') : onlyCode ? 'Llegó el código de Gmail' : pending ? `${pending} por revisar` : total === 1 ? '1 correo guardado' : `${total} correos guardados`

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
      {shown ? (
        <div id="correos-lista" className="mail-panel">
          <div className="mail-how">
            {box.gmail ? (
              <div className="mail-confirm mail-gmail">
                <p>
                  <strong>Trae los pagos de tu último mes desde Gmail</strong>
                </p>
                <p className="small">
                  Das permiso en Google y Juntay busca los avisos de pago de los últimos {box.gmailDays} días, anota cada uno en tus finanzas y suelta el permiso al terminar. No
                  guarda la llave de tu correo ni el texto de los avisos.
                </p>
                <GmailConnect clientId={box.gmail} days={box.gmailDays} onStarted={started} />
              </div>
            ) : null}
            <p className="small">
              Reenvía a esta dirección el correo de un pago: el aviso de tu banco, la constancia de Yape o Plin, el recibo de un delivery.{' '}
              {box.auto ? 'Juntay lo lee y lo anota solo en tus finanzas; tú solo confirmas que esté bien. ' : ''}Juntay solo ve lo que tú le reenvías.
            </p>
            <CopyBox value={box.address} label="Tu dirección de Juntay" />
            {error ? (
              <p className="gate-error" role="alert">
                {error}
              </p>
            ) : null}
            {box.auto ? (
              <details className="mail-help small" open={importOpen} onToggle={(event) => setImportOpen(event.currentTarget.open)}>
                <summary>{box.gmail ? 'Traer los últimos 2 meses reenviándolos (también desde Outlook)' : 'Traer los pagos de los últimos 2 meses'}</summary>
                <ImportGuide address={box.address} />
              </details>
            ) : null}
            <details className="mail-help small" open={guideOpen} onToggle={(event) => setGuideOpen(event.currentTarget.open)}>
              <summary>Que lleguen solos, sin reenviar cada uno</summary>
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
          onRemoved={() => {
            setBox((current) => (current ? { ...current, mails: current.mails.filter((mail) => mail.id !== open.id) } : current))
            setOpenId(null)
          }}
        />
      ) : null}
    </section>
  )
}

/** Qué pasó con cada correo de una importación. */
function BundleSummary({ bundle }: { bundle: MailBundle }) {
  // Cómo intentarlo otra vez: reenviando el lote o conectando el Gmail de nuevo.
  const gmail = bundle.source === 'gmail'
  // [cuántos, si es uno, si son varios]
  const rows: [number, string, string][] = [
    [bundle.added, 'pago anotado, por revisar en tus finanzas', 'pagos anotados, por revisar en tus finanzas'],
    [bundle.merged, 'ya estaba anotado (se unió a su movimiento)', 'ya estaban anotados (se unieron a su movimiento)'],
    [bundle.none, 'no era un pago', 'no eran un pago'],
    [bundle.own || 0, 'fue a una cuenta tuya: no es un gasto', 'fueron a cuentas tuyas: no son gastos'],
    [bundle.repeated, 'ya se había leído antes', 'ya se habían leído antes'],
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
      <p className="small muted">Juntay no guarda el texto de estos correos: solo los movimientos que anotó.</p>
    </div>
  )
}

function MailActions({ mail, onClose, onRemoved }: { mail: InboxMail; onClose: () => void; onRemoved: () => void }) {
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
          <BundleSummary bundle={bundle} />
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
