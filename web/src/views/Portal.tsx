import { useEffect, useRef, useState, type FormEvent } from 'react'
import { platform } from '../api'
import { Brand } from '../components/brand'
import { COMMERCIAL_HREF, COMMERCIAL_LABEL, DataPermission } from '../components/DataPermission'
import { MailInbox, MailWelcome } from '../components/MailInbox'
import { PhotoInbox } from '../components/PhotoInbox'
import { Avatar, Button, Field, Icon, Input, Modal, type IconName } from '../components/ui'
import { daysUntil, formatLongDate } from '../lib/format'
import { CATEGORIES, CATEGORY_IDS, EVENT_KINDS, isPersonal, readCategory, saveCategory } from '../lib/categories'
import { takeSharedPhoto } from '../lib/shared'
import { Calculadora } from './Calculadora'
import type { EventCategory, EventSummary, EventType, InboxPhoto, User } from '../types'

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void
          renderButton: (element: HTMLElement, options: Record<string, unknown>) => void
        }
      }
    }
  }
}

const params = new URLSearchParams(window.location.search)
/** Adónde volver después de entrar (p. ej. el enlace de invitación a un evento). */
const NEXT = (() => {
  const next = params.get('next') || ''
  return /^\/e\/[a-z0-9-]+/.test(next) ? next : ''
})()

/** Las pantallas de la portada, según lo que sigue al # de la dirección. */
type HubCategory = 'familiar' | 'trabajo' | 'entretenimiento'
type Route = 'inicio' | 'eventos' | 'finanzas' | 'mias' | 'calculadora' | HubCategory
const HUB: { id: HubCategory; label: string; icon: IconName; hint: string }[] = [
  { id: 'familiar', label: 'Familia', icon: 'heart', hint: 'Cumpleaños, almuerzos, amigo secreto' },
  { id: 'trabajo', label: 'Trabajo', icon: 'clipboard', hint: 'Desayunos, almuerzos y cenas del equipo' },
  { id: 'entretenimiento', label: 'Amigos', icon: 'sparkles', hint: 'Paseos, fiestas, partidos' },
]
function readRoute(): Route {
  const hash = window.location.hash
  if (hash === '#fotos' || hash === '#/finanzas/mias') return 'mias'
  if (hash === '#/finanzas/calculadora') return 'calculadora'
  if (hash === '#/finanzas') return 'finanzas'
  if (hash === '#/eventos') return 'eventos'
  const category = HUB.find((item) => hash === `#/eventos/${item.id}`)
  return category ? category.id : 'inicio'
}
/** Los eventos de antes no tienen categoría: se muestran en Trabajo. */
const hubCategoryOf = (event: EventSummary): HubCategory => HUB.find((item) => item.id === event.category)?.id || 'trabajo'

function goTo(path: string) {
  window.location.href = path
}

/** Botón oficial de Google (Google Identity Services). */
function GoogleButton({ clientId, onCredential }: { clientId: string; onCredential: (credential: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const render = () => {
      if (!window.google || !box.current) return
      window.google.accounts.id.initialize({ client_id: clientId, callback: (response) => onCredential(response.credential) })
      window.google.accounts.id.renderButton(box.current, {
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        locale: 'es',
        width: 300,
      })
    }
    if (window.google) return render()
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = render
    script.onerror = () => setFailed(true)
    document.head.appendChild(script)
  }, [clientId, onCredential])

  return failed ? <p className="gate-error">No se pudo cargar el ingreso con Google. Revisa tu conexión.</p> : <div ref={box} className="google-btn" />
}

/** Trabajo, Familiar, Entretenimiento o Finanzas personales: botones de una sola elección. */
function CategoryPicker({
  value,
  onChange,
  labelledBy,
  ids = CATEGORY_IDS,
}: {
  value: EventCategory
  onChange: (next: EventCategory) => void
  labelledBy?: string
  ids?: EventCategory[]
}) {
  return (
    <div className="chip-select category-picker" role="radiogroup" aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : 'Categoría'}>
      {ids.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          className={`chip event-kind ${value === id ? 'is-selected' : ''}`}
          onClick={() => onChange(id)}
        >
          <Icon name={CATEGORIES[id].icon} size={15} />
          {CATEGORIES[id].label}
        </button>
      ))}
    </div>
  )
}

const LAST_LOGIN = 'juntay.lastLogin'
function readLastLogin(): { name: string; email: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_LOGIN) || '{}')
    return { name: typeof saved.name === 'string' ? saved.name : '', email: typeof saved.email === 'string' ? saved.email : '' }
  } catch {
    return { name: '', email: '' }
  }
}
function saveLastLogin(name: string, email: string) {
  try {
    localStorage.setItem(LAST_LOGIN, JSON.stringify({ name, email }))
  } catch {
    /* sin almacenamiento */
  }
}

/** Lo que se puede hacer con Juntay: se muestra junto al cuadro para entrar. */
const CAN_DO: { icon: IconName; text: string }[] = [
  { icon: 'camera', text: 'Guarda tus boletas con una foto: Juntay lee los montos' },
  { icon: 'chart', text: 'Ve tus ingresos, gastos e inversiones de cada mes' },
  { icon: 'users', text: 'Organiza eventos con tu familia, tu trabajo o tus amigos' },
  { icon: 'wallet', text: 'Junta las cuotas por Yape o Plin, con la foto de cada pago' },
  { icon: 'gift', text: 'Arma el amigo secreto con papelito privado y lista de deseos' },
  { icon: 'target', text: 'Calcula la cuota de un préstamo o la TIR de un proyecto' },
]

function Login({ onLogged }: { onLogged: (user: User) => void }) {
  const [config, setConfig] = useState<{ googleClientId: string; nameLogin: boolean; emailVerify: boolean } | null>(null)
  const [name, setName] = useState(() => readLastLogin().name)
  const [email, setEmail] = useState(() => readLastLogin().email)
  // Permiso opcional de uso comercial de los datos: vale para cualquier forma de entrar.
  const [commercial, setCommercial] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // Comprobación de correo: después de enviar, se pide el código que llegó.
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')

  useEffect(() => {
    platform.config().then(setConfig).catch(() => setMessage('No hay conexión con el servidor'))
  }, [])

  const finish = async (action: () => Promise<{ user: User }>) => {
    setBusy(true)
    setMessage(null)
    try {
      const { user } = await action()
      if (user.email) saveLastLogin(user.name, user.email)
      onLogged(user)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No se pudo iniciar sesión')
    } finally {
      setBusy(false)
    }
  }

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())
  const sendCode = async () => {
    setBusy(true)
    setMessage(null)
    try {
      await platform.startEmail(name.trim(), email.trim(), commercial, NEXT)
      setSentTo(email.trim().toLowerCase())
      setCode('')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No pudimos enviar el código')
    } finally {
      setBusy(false)
    }
  }
  const byName = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !emailOk) return
    if (config?.emailVerify) void sendCode()
    else void finish(() => platform.loginName(name.trim(), email.trim(), commercial))
  }
  const byCode = (e: FormEvent) => {
    e.preventDefault()
    if (sentTo && code.replace(/\D/g, '').length === 6) void finish(() => platform.verifyEmail({ email: sentTo, code }))
  }

  return (
    <div className="portal-login">
      {/* Ya no se elige para qué es antes de entrar: se cuenta todo lo que se puede hacer. */}
      <section className="board portal-hero">
        <h1 className="board-title">Tus cuentas y tus eventos, en un solo lugar</h1>
        <p className="board-sub">Entras una vez y tienes todo: tus finanzas, tu calculadora y los eventos con tu familia, tu trabajo y tus amigos.</p>
        <ul className="portal-points">
          {CAN_DO.map((point) => (
            <li key={point.text}>
              <Icon name={point.icon} size={18} /> {point.text}
            </li>
          ))}
        </ul>
      </section>

      <section className="gate portal-access">
        <h2 className="splash-title">{NEXT ? 'Entra para unirte al evento' : 'Entra a Juntay'}</h2>
        {config && !sentTo ? (
          <label className="portal-news portal-consent">
            <input type="checkbox" checked={commercial} onChange={(e) => setCommercial(e.target.checked)} />
            <span>
              {COMMERCIAL_LABEL} <a href={COMMERCIAL_HREF}>Qué significa</a>
            </span>
          </label>
        ) : null}
        {config?.googleClientId ? (
          <GoogleButton clientId={config.googleClientId} onCredential={(credential) => void finish(() => platform.loginGoogle(credential, commercial))} />
        ) : null}
        {config?.googleClientId && !config.nameLogin ? (
          <p className="portal-privacy muted small">
            Usamos tu nombre y tu correo de Google para identificarte en tus eventos. Al entrar aceptas los <a href="/terminos">términos y condiciones</a> y la <a href="/privacidad">política de privacidad</a>.
          </p>
        ) : null}
        {config?.nameLogin && sentTo ? (
          <form className="portal-name" onSubmit={byCode}>
            <p className="portal-sent">
              Te enviamos un código a <strong>{sentTo}</strong>. Escríbelo aquí o toca el enlace del correo.
            </p>
            <Field label="Código de 6 dígitos">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, '').slice(0, 7))}
                placeholder="123 456"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                className="portal-code"
              />
            </Field>
            <Button type="submit" disabled={busy || code.replace(/\D/g, '').length !== 6}>
              {busy ? 'Entrando…' : 'Entrar'}
            </Button>
            <p className="portal-privacy muted small">
              ¿No llegó? Revisa spam o{' '}
              <button type="button" className="link-btn" disabled={busy} onClick={() => void sendCode()}>
                envíalo de nuevo
              </button>
              {' · '}
              <button type="button" className="link-btn" onClick={() => setSentTo(null)}>
                cambiar correo
              </button>
            </p>
          </form>
        ) : config?.nameLogin ? (
          <form className="portal-name" onSubmit={byName}>
            {config.googleClientId ? <p className="portal-or">o con tu nombre</p> : null}
            <Field label="Tu nombre y apellido">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Ana Torres" autoComplete="name" />
            </Field>
            <Field label="Tu correo">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Ej. ana@correo.com"
                autoComplete="email"
                inputMode="email"
              />
            </Field>
            <Button type="submit" disabled={busy || !name.trim() || !emailOk}>
              {busy ? (config.emailVerify ? 'Enviando…' : 'Entrando…') : config.emailVerify ? 'Enviarme el código' : 'Entrar'}
            </Button>
            <p className="portal-privacy muted small">
              Usamos tu correo para identificarte en tus eventos. No lo compartimos con nadie. Las novedades y ofertas llegan solo si marcas la casilla de arriba. Al entrar aceptas los{' '}
              <a href="/terminos">términos y condiciones</a> y la <a href="/privacidad">política de privacidad</a>.
            </p>
          </form>
        ) : null}
        {!config && !message ? <span className="spinner" /> : null}
        {message ? (
          <p className="gate-error" role="alert">
            {message}
          </p>
        ) : null}
      </section>
    </div>
  )
}

function EventCard({ event }: { event: EventSummary }) {
  const days = daysUntil(event.date)
  return (
    <a className="event-card" href={`/e/${event.slug}`}>
      <span className="event-card-top">
        {event.role === 'admin' ? <span className="badge tone-info">Organizas</span> : <span className="badge tone-neutral">Participas</span>}
        {days !== null ? (
          <span className={`event-days ${days < 0 ? 'is-past' : ''}`}>
            {days < 0 ? 'Ya pasó' : days === 0 ? '¡Es hoy!' : days === 1 ? 'Mañana' : `En ${days} días`}
          </span>
        ) : null}
      </span>
      <strong className="event-card-name">{event.name}</strong>
      {eventLabel(event) ? <span className="event-card-kind">{eventLabel(event)}</span> : null}
      <span className="muted small">
        {event.date ? formatLongDate(event.date) : 'Fecha por definir'}
        {event.time ? ` · ${event.time}` : ''}
      </span>
      {event.location ? <span className="muted small">{event.location}</span> : null}
      <span className="event-card-go">
        Entrar <Icon name="arrowRight" size={15} />
      </span>
    </a>
  )
}

/** «Familiar · Cumpleaños» para la tarjeta (vacío en eventos de antes). */
const eventLabel = (event: EventSummary) =>
  [event.category ? CATEGORIES[event.category]?.label : '', event.type ? EVENT_KINDS[event.type]?.label : ''].filter(Boolean).join(' · ')

// Las finanzas personales ya no son un evento: tienen su propia sección.
const EVENT_CATEGORY_IDS = CATEGORY_IDS.filter((id) => !isPersonal(id))
const eventCategory = (): EventCategory => (isPersonal(readCategory()) ? 'trabajo' : readCategory())

function CreateEvent({ onClose }: { onClose: () => void }) {
  const [category, setCategory] = useState<EventCategory>(eventCategory)
  const [type, setType] = useState<EventType>(() => CATEGORIES[eventCategory()].types[0])
  const [timeTouched, setTimeTouched] = useState(false)
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [time, setTime] = useState(() => EVENT_KINDS[CATEGORIES[eventCategory()].types[0]].time)
  const kind = EVENT_KINDS[type]
  const secret = type === 'secreto'
  const personal = isPersonal(category)
  const pickType = (next: EventType) => {
    setType(next)
    // La hora sugerida acompaña al tipo mientras nadie la haya cambiado a mano.
    if (!timeTouched) setTime(EVENT_KINDS[next].time)
  }
  const pickCategory = (next: EventCategory) => {
    setCategory(next)
    saveCategory(next)
    // Si el tipo elegido no existe en la nueva categoría, se pasa al primero de ella.
    if (!CATEGORIES[next].types.includes(type)) pickType(CATEGORIES[next].types[0])
  }
  const [location, setLocation] = useState('')
  const [guests, setGuests] = useState('20')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const { slug } = await platform.createEvent({ name: name.trim(), date, time, location, guests: Number(guests) || 20, code, type, category })
      // Un amigo secreto se abre en su juego; las finanzas personales, en Presupuesto.
      goTo(secret ? `/e/${slug}#/secreto` : personal ? `/e/${slug}#/presupuesto` : `/e/${slug}`)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No se pudo crear el evento')
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={personal ? 'Nuevas finanzas' : 'Nuevo evento'}
      description={
        secret
          ? 'Juntay abre el juego: cada quien se apunta, deja su lista de deseos y recibe su papelito secreto.'
          : personal
            ? 'Tu propio presupuesto: escanea boletas y comprobantes y ve cuánto gastaste frente a lo planeado.'
            : 'Tendrá su propia pizarra: actividades, acuerdos, equipo y presupuesto.'
      }
      footer={
        <>
          <span className="spacer" />
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={busy || !name.trim() || code.trim().length < 6}>
            {busy ? 'Creando…' : personal ? 'Crear' : 'Crear evento'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Categoría">
          <CategoryPicker value={category} onChange={pickCategory} ids={EVENT_CATEGORY_IDS} />
        </Field>
        <Field label={personal ? 'Para qué' : 'Tipo de evento'}>
          <div className="chip-select" role="radiogroup" aria-label="Tipo de evento">
            {CATEGORIES[category].types.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={type === id}
                className={`chip event-kind ${type === id ? 'is-selected' : ''}`}
                onClick={() => pickType(id)}
              >
                {id === 'secreto' ? <Icon name="gift" size={15} /> : null}
                {EVENT_KINDS[id].label}
              </button>
            ))}
          </div>
        </Field>
        <Field label={personal ? 'Nombre' : 'Nombre del evento'}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind.example} autoFocus />
        </Field>
        {personal ? (
          // De una sola persona: sin hora, lugar ni invitados.
          <Field label={type === 'mes' ? 'Mes' : type === 'ahorro' ? 'Fecha meta' : 'Fecha del viaje'}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        ) : (
          <>
            <div className="form-row">
              <Field label={secret ? 'Fecha de entrega' : 'Fecha'}>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Hora">
                <Input
                  type="time"
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value)
                    setTimeTouched(true)
                  }}
                />
              </Field>
              {secret ? null : (
                <Field label="Invitados">
                  <Input type="number" min="1" value={guests} onChange={(e) => setGuests(e.target.value)} />
                </Field>
              )}
            </div>
            <Field label={secret ? 'Lugar de entrega' : 'Lugar'}>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Salón, dirección o referencia" />
            </Field>
          </>
        )}
        <Field
          label={personal ? 'Código' : 'Código del evento'}
          hint={
            personal
              ? 'Es tu llave: solo entra quien lo tenga. Compártelo solo si quieres que alguien más lo vea. Mínimo 6 caracteres.'
              : 'Quien quiera entrar lo necesita. Mínimo 6 caracteres; podrás cambiarlo en Ajustes.'
          }
        >
          <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder={personal ? 'Ej. mis-cuentas-26' : 'Ej. desayuno-nov'} autoComplete="off" />
        </Field>
        {message ? (
          <p className="gate-error" role="alert">
            {message}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}

/** Un botón grande de la portada: lleva a otra pantalla. */
function Tile({ href, icon, title, hint }: { href: string; icon: IconName; title: string; hint: string }) {
  return (
    <a className="shot-tile" href={href}>
      <span className="shot-tile-icon">
        <Icon name={icon} size={22} />
      </span>
      <span className="shot-tile-text">
        <strong>{title}</strong>
        <span className="muted small">{hint}</span>
      </span>
      <Icon name="arrowRight" size={17} />
    </a>
  )
}

const Back = ({ href, children }: { href: string; children: string }) => (
  <a className="link-btn portal-back" href={href}>
    ← {children}
  </a>
)

/** Unirse con el enlace que pasó el equipo (o el nombre corto del evento). */
function JoinEvent({ onClose }: { onClose: () => void }) {
  const [link, setLink] = useState('')
  const slug = (link.trim().match(/\/e\/([a-z0-9-]+)/)?.[1] || link.trim().toLowerCase()).replace(/[^a-z0-9-]/g, '')
  return (
    <Modal
      open
      onClose={onClose}
      title="Unirme a un evento"
      description="Pega el enlace que te compartieron. Luego te pedirá el código del evento."
      footer={
        <>
          <span className="spacer" />
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => goTo(`/e/${slug}`)} disabled={!slug}>
            Continuar
          </Button>
        </>
      }
    >
      <Field label="Enlace del evento">
        <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…/e/al-fin-desayuno-noviembre-2026" autoFocus />
      </Field>
    </Modal>
  )
}

/** Los eventos de una categoría (Familia, Trabajo o Amigos): lo mismo que antes era «Tus eventos». */
function EventList({ category, events, onJoin, onCreate }: { category: (typeof HUB)[number]; events: EventSummary[]; onJoin: () => void; onCreate: (category: HubCategory) => void }) {
  const mine = events.filter((event) => hubCategoryOf(event) === category.id)
  return (
    <div className="stack">
      <Back href="#/eventos">Eventos</Back>
      <div className="page-head">
        <div>
          <h1>{category.label}</h1>
          <p className="muted">{mine.length === 0 ? 'Crea uno o únete con el enlace que te pasaron.' : 'Entra a la pizarra de cada uno.'}</p>
        </div>
        <div className="btn-group">
          <Button variant="outline" icon="users" onClick={onJoin}>
            Unirme a un evento
          </Button>
          <Button icon="plus" onClick={() => onCreate(category.id)}>
            Crear evento
          </Button>
        </div>
      </div>
      {mine.length === 0 ? (
        <div className="empty">
          <span className="empty-icon">
            <Icon name={category.icon} size={22} />
          </span>
          <p className="empty-title">Todavía no tienes eventos aquí</p>
          <p className="muted small">{category.hint}: cada evento tiene su propia pizarra y su código.</p>
        </div>
      ) : (
        <div className="event-grid">
          {mine.map((event) => (
            <EventCard key={event.slug} event={event} />
          ))}
        </div>
      )}
    </div>
  )
}

export function Portal() {
  const [state, setState] = useState<{ user: User | null; events: EventSummary[] } | null>(null)
  const [creating, setCreating] = useState(false)
  const [joining, setJoining] = useState(false)
  const [permissions, setPermissions] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  // La imagen que llegó del menú Compartir del celular, ya guardada en Mis fotos.
  const [sharedPhoto, setSharedPhoto] = useState<InboxPhoto | null>(null)
  // Cada pantalla tiene su dirección (#/eventos, #/finanzas…): el botón Atrás del celular funciona.
  const [route, setRoute] = useState<Route>(readRoute)
  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute())
      if (window.location.hash !== '#fotos') window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  // Sin sesión se ve la portada; el ingreso aparece al tocar «Entrar», la cámara o un botón.
  const [wantLogin, setWantLogin] = useState(() => Boolean(NEXT) || params.has('verificar'))
  const backHome = () => {
    setWantLogin(false)
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setRoute('inicio')
  }

  const load = async () => {
    // Llegó desde el enlace del correo: se comprueba y se limpia la dirección.
    const token = params.get('verificar')
    if (token) {
      params.delete('verificar')
      window.history.replaceState(null, '', window.location.pathname + (params.size ? `?${params}` : '') + window.location.hash)
      try {
        const { next } = await platform.verifyEmail({ token })
        if (next) return goTo(next)
      } catch (err) {
        setLinkError(err instanceof Error ? err.message : 'Ese enlace no es válido. Pide un código nuevo.')
      }
    }
    setOffline(false)
    const ask = async () => {
      for (const wait of [0, 1000, 3000]) {
        if (wait) await new Promise((done) => setTimeout(done, wait))
        try {
          return await platform.me()
        } catch {
          /* sin conexión: se reintenta */
        }
      }
      throw new Error('sin conexión')
    }
    return ask()
      .then(async (me) => {
        // Llegó desde el menú Compartir del celular (Yape, Plin, el banco, la galería): la imagen
        // queda en Mis fotos y se pregunta si va a las finanzas o a un evento.
        if (params.has('compartido') && me.user) {
          let last = ''
          try {
            last = localStorage.getItem('juntay.lastEvent') || ''
          } catch {
            /* sin almacenamiento */
          }
          const known = me.events.some((event) => event.slug === last) ? last : me.events[0]?.slug || ''
          try {
            const photo = await takeSharedPhoto(known)
            if (photo) {
              // La dirección con la que abre el celular trae #/presupuesto: aquí va la portada.
              window.history.replaceState(null, '', window.location.pathname)
              setRoute('inicio')
              setSharedPhoto(photo)
            }
          } catch (err) {
            setLinkError(err instanceof Error ? err.message : 'No se pudo guardar la imagen que compartiste.')
          }
        }
        if (me.user && NEXT) return goTo(NEXT)
        setState(me)
      })
      .catch(() => setOffline(true))
  }

  useEffect(() => {
    void load()
  }, [])

  const logout = async () => {
    await platform.logout().catch(() => {})
    backHome()
    setState({ user: null, events: [] })
  }

  const needLogin = Boolean(state && !state.user && (wantLogin || route !== 'inicio'))

  return (
    <div className="portal">
      <header className="portal-top">
        <Brand subtitle="Tus gastos y la vaca del grupo" />
        {state?.user ? (
          <div className="portal-user">
            <Avatar member={{ name: state.user.name, color: '#1D3FBF', photo_url: state.user.picture }} size="sm" />
            <span className="portal-user-name">{state.user.name.split(' ')[0]}</span>
            <Button variant="ghost" size="sm" onClick={() => void logout()}>
              Salir
            </Button>
          </div>
        ) : state && !needLogin ? (
          <button className="portal-enter" onClick={() => setWantLogin(true)}>
            <Icon name="user" size={16} /> Entrar
          </button>
        ) : null}
      </header>

      <main className="portal-main">
        {offline && !state ? (
          <div className="splash-inline stack">
            <p className="muted">No hay conexión con Juntay. Tu sesión sigue abierta.</p>
            <Button onClick={() => void load()}>Reintentar</Button>
          </div>
        ) : !state ? (
          <div className="splash-inline">
            <span className="spinner" />
          </div>
        ) : needLogin ? (
          <>
            {NEXT ? null : (
              <button className="link-btn portal-back" onClick={backHome}>
                ← Volver
              </button>
            )}
            {linkError ? (
              <p className="gate-error portal-link-error" role="alert">
                {linkError}
              </p>
            ) : null}
            <Login onLogged={() => void load()} />
          </>
        ) : route === 'inicio' ? (
          <div className="stack fin-start">
            <div className="page-head">
              <div>
                <h1>{state.user ? `Hola, ${state.user.name.split(' ')[0]}` : 'Tus cuentas, con una foto'}</h1>
                <p className="muted">Toma la foto de una boleta o elige a dónde ir.</p>
              </div>
            </div>
            {linkError && state.user ? (
              <p className="gate-error" role="alert">
                {linkError}
              </p>
            ) : null}
            <PhotoInbox
              events={state.events}
              hero
              bare
              opened={sharedPhoto}
              onGuest={
                state.user
                  ? undefined
                  : () => {
                      window.location.hash = '#/finanzas/mias'
                    }
              }
            />
            <div className="shot-nav">
              <Tile href="#/eventos" icon="users" title="Eventos" hint="Familia, trabajo y amigos" />
              <Tile href="#/finanzas" icon="wallet" title="Finanzas" hint="Mis finanzas y calculadora" />
            </div>
          </div>
        ) : route === 'eventos' ? (
          <div className="stack fin-start">
            <Back href="#/">Inicio</Back>
            <div className="page-head">
              <div>
                <h1>Eventos</h1>
                <p className="muted">¿Con quién es? Cada evento tiene su pizarra y su código.</p>
              </div>
              <Button variant="outline" icon="users" onClick={() => setJoining(true)}>
                Unirme a un evento
              </Button>
            </div>
            <div className="hub-list">
              {HUB.map((item) => {
                const count = state.events.filter((event) => hubCategoryOf(event) === item.id).length
                return <Tile key={item.id} href={`#/eventos/${item.id}`} icon={item.icon} title={item.label} hint={count ? `${count} ${count === 1 ? 'evento' : 'eventos'}` : item.hint} />
              })}
            </div>
          </div>
        ) : route === 'finanzas' ? (
          <div className="stack fin-start">
            <Back href="#/">Inicio</Back>
            <div className="page-head">
              <div>
                <h1>Finanzas</h1>
                <p className="muted">Tus cuentas de cada mes y una calculadora para decidir mejor.</p>
              </div>
            </div>
            <div className="shot-nav">
              <Tile href="#/finanzas/mias" icon="wallet" title="Mis finanzas" hint="Boletas, panel y fotos" />
              <Tile href="#/finanzas/calculadora" icon="target" title="Calculadora" hint="Cuentas, cuotas y TIR" />
            </div>
          </div>
        ) : route === 'mias' ? (
          <div className="stack fin-start">
            <Back href="#/finanzas">Finanzas</Back>
            <div className="page-head">
              <div>
                <h1>Mis finanzas</h1>
                <p className="muted">Toma la foto y Juntay arma tus cuentas.</p>
              </div>
            </div>
            <PhotoInbox events={state.events} hero dashboardHref="/finanzas#/resumen" />
            <MailInbox />
          </div>
        ) : route === 'calculadora' ? (
          <div className="stack fin-start">
            <Back href="#/finanzas">Finanzas</Back>
            <div className="page-head">
              <div>
                <h1>Calculadora</h1>
                <p className="muted">Cuentas rápidas, la cuota de un préstamo y la TIR de un proyecto.</p>
              </div>
            </div>
            <Calculadora />
          </div>
        ) : (
          <EventList
            category={HUB.find((item) => item.id === route) || HUB[1]}
            events={state.events}
            onJoin={() => setJoining(true)}
            onCreate={(category) => {
              saveCategory(category)
              setCreating(true)
            }}
          />
        )}
      </main>
      {state?.user ? (
        <footer className="portal-foot small">
          <a href="/terminos">Términos</a>
          <a href="/privacidad">Privacidad</a>
          <button className="link-btn" onClick={() => setPermissions(true)}>
            Uso de mis datos
          </button>
        </footer>
      ) : null}
      {permissions ? <DataPermission onClose={() => setPermissions(false)} /> : null}
      {/* Una vez, al entrar: la invitación a traer los pagos de los últimos 2 meses desde el correo. */}
      {state?.user && !sharedPhoto && !needLogin ? <MailWelcome /> : null}
      {creating ? <CreateEvent onClose={() => setCreating(false)} /> : null}
      {joining ? <JoinEvent onClose={() => setJoining(false)} /> : null}
    </div>
  )
}
