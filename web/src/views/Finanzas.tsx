import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { correo, finanzas, fotos } from '../api'
import { MailInbox } from '../components/MailInbox'
import { PhotoInbox } from '../components/PhotoInbox'
import { Button, EmptyState, Field, Icon, IconButton, Input, Modal, Select } from '../components/ui'
import { soles } from '../lib/format'
import { compressImageFile, fileTakenAt } from '../lib/image'
import { fileToDataUrl, readPdf } from '../lib/pdf'
import { useLiveTopic } from '../lib/realtime'
import { FINANZAS_EVENT, entryForFinanzas, inboxMailDocument, takeInboxMailForFinanzas, takeInboxPhotoForFinanzas } from '../lib/shared'
import { PendingPhotosLink } from '../components/PhotoInbox'
import type { EventSummary, FinDraft, FinEntry, FinKind, FinLine, FinState, InboxPhoto } from '../types'
import { CategoryArt, MerchantArt, categoryColor } from '../components/CategoryArt'
import { DailyPulse, FinanzasPanel, GroupedDestinations, RankBars, shift } from './FinanzasPanel'
import '../finanzas.css'

// Mis finanzas es la portada de Juntay: cada pestaña tiene su dirección (#/gastos…); Inicio es #/.
type Tab = 'inicio' | 'gastos' | 'ingresos' | 'panel' | 'inversiones'
const TABS: { id: Tab; label: string }[] = [
  { id: 'inicio', label: 'Inicio' },
  { id: 'gastos', label: 'Gastos' },
  { id: 'ingresos', label: 'Ingresos' },
  { id: 'panel', label: 'Panel' },
  { id: 'inversiones', label: 'Inversiones' },
]
const KIND_OF: Record<'gastos' | 'ingresos' | 'inversiones', FinKind> = { ingresos: 'ingreso', gastos: 'gasto', inversiones: 'inversion' }

const readTab = (): Tab => {
  const hash = window.location.hash.replace(/^#\/?/, '')
  if (hash === 'resumen') return 'panel' // la dirección de antes
  return TABS.find((t) => t.id === hash)?.id ?? 'inicio'
}
// Hoy y este mes según el reloj de la persona, no en UTC: de noche en el Perú, en UTC ya es mañana.
const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
const thisMonth = () => today().slice(0, 7)
const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100
/** «noviembre de 2026», de un mes en AAAA-MM. */
const monthName = (month: string) => new Date(`${month}-15T12:00:00`).toLocaleDateString('es-PE', { month: 'long', year: 'numeric' })

/** Lo que se edita en el formulario: un movimiento guardado o el borrador de una boleta. */
type Editing = {
  kind: FinKind
  entry: FinEntry | null
  draft: FinDraft | null
  docId: number | null
  source: 'manual' | 'ocr' | 'ia'
  warning: string
}

/**
 * Mis finanzas, la portada de Juntay para quien entró. Va dentro de la portada (Portal), que pone
 * la cabecera, el ingreso y los eventos. events: para llevar una foto a un evento; sharedPhoto: la
 * imagen que llegó del menú Compartir del celular; name: el nombre de pila, para el saludo.
 */
export function Finanzas({ events = [], sharedPhoto = null, name = '' }: { events?: EventSummary[]; sharedPhoto?: InboxPhoto | null; name?: string }) {
  const [tab, setTab] = useState<Tab>(readTab)
  // Llegó desde un correo que se anotó solo: se abre ese movimiento, en su mes.
  const [wanted, setWanted] = useState(() => entryForFinanzas())
  const [month, setMonth] = useState(() => wanted?.month || thisMonth())
  const [state, setState] = useState<FinState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [scanning, setScanning] = useState(false)
  // La foto de la bandeja «por ordenar» que se está registrando: al guardar, se anota que ya vino aquí.
  const inboxPhoto = useRef<number | null>(null)
  // Lo mismo para un correo reenviado de la lista «por revisar».
  const inboxMail = useRef<number | null>(null)

  const load = useCallback(() => {
    finanzas
      .list(month)
      .then((next) => {
        setState(next)
        setError(null)
      })
      .catch((err) => {
        if (err?.status === 401) window.location.href = '/?next=' // sin sesión: vuelve a la portada
        setError(err instanceof Error ? err.message : 'No se pudo cargar')
      })
  }, [month])

  useEffect(() => {
    load()
  }, [load])
  useLiveTopic(['finanzas'], load)
  useEffect(() => {
    const onHash = () => setTab(readTab())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    const before = document.title
    document.title = 'Mis finanzas · Juntay'
    return () => {
      document.title = before
    }
  }, [])

  const go = (next: Tab) => {
    setTab(next)
    window.location.hash = next === 'inicio' ? '#/' : `#/${next}`
  }

  /** Foto o PDF → lectura → borrador para revisar. */
  const scan = async (kind: 'ingreso' | 'gasto', file: File, overrideTakenAt?: string) => {
    setScanning(true)
    setError(null)
    try {
      let body: { kind: 'ingreso' | 'gasto'; file: string; text?: string; image?: string; taken_at?: string }
      const takenAt = overrideTakenAt || (await fileTakenAt(file))
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        if (file.size > 8 * 1024 * 1024) throw new Error('El PDF pesa más de 8 MB')
        const [data, read] = await Promise.all([fileToDataUrl(file), readPdf(file)])
        body = { kind, file: data.replace(/^data:[^;]*;/, 'data:application/pdf;'), text: read.text, image: read.image || undefined, ...(takenAt ? { taken_at: takenAt } : {}) }
      } else {
        // Comprimida pero legible: el OCR necesita ver las letras chicas de la boleta.
        const image = await compressImageFile(file, 1800, 0.85).catch(() => {
          throw new Error('No se pudo abrir esa imagen. Usa una foto JPG o PNG.')
        })
        body = { kind, file: image, ...(takenAt ? { taken_at: takenAt } : {}) }
      }
      const result = await finanzas.scan(body)
      setEditing({ kind, entry: null, draft: result.draft, docId: result.doc_id, source: result.draft ? result.source : 'manual', warning: result.warning })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer la boleta')
    } finally {
      setScanning(false)
    }
  }

  /** Correo reenviado → lectura → borrador. Con un PDF adjunto se lee ese archivo; si no, el texto. */
  const scanMail = async (id: number) => {
    setScanning(true)
    setError(null)
    try {
      const { mail } = await correo.get(id)
      inboxMail.current = id
      if (mail.has_doc) return await scan('gasto', await inboxMailDocument(id, mail.doc_name))
      const result = await finanzas.scanMail(id)
      // La lectura dice si el correo es un pago hecho o uno recibido: se abre en su pestaña.
      go(result.kind === 'ingreso' ? 'ingresos' : 'gastos')
      setEditing({ kind: result.kind, entry: null, draft: result.draft, docId: null, source: result.draft ? result.source : 'manual', warning: result.warning })
    } catch (err) {
      inboxMail.current = null
      setError(err instanceof Error ? err.message : 'No se pudo leer el correo')
    } finally {
      setScanning(false)
    }
  }

  // Llegó desde la bandeja de fotos, desde un correo reenviado o desde un movimiento que anotó un
  // correo: se lee y se abre para revisar. Al abrir la página y cada vez que avisan (FINANZAS_EVENT).
  const takeIncoming = useRef(() => {})
  takeIncoming.current = () => {
    const entry = entryForFinanzas()
    if (entry) {
      setWanted(entry)
      setMonth(entry.month)
    }
    const mailId = takeInboxMailForFinanzas()
    if (mailId) return void scanMail(mailId)
    takeInboxPhotoForFinanzas()
      .then((taken) => {
        if (!taken) return
        inboxPhoto.current = taken.id
        void scan('gasto', taken.file, taken.takenAt)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo abrir la foto'))
  }
  useEffect(() => {
    const take = () => takeIncoming.current()
    take()
    window.addEventListener(FINANZAS_EVENT, take)
    return () => window.removeEventListener(FINANZAS_EVENT, take)
  }, [])

  const entries = state?.entries ?? []
  const byKind = (kind: FinKind) => entries.filter((e) => e.kind === kind)
  const openEntry = (entry: FinEntry) => setEditing({ kind: entry.kind, entry, draft: null, docId: entry.doc_id, source: entry.source, warning: '' })

  useEffect(() => {
    if (!wanted || !state || state.month !== wanted.month) return
    setWanted(null)
    entryForFinanzas(true)
    const entry = state.entries.find((e) => e.id === wanted.id)
    if (entry) openEntry(entry)
  }, [state, wanted])

  /** «Están bien»: confirma los movimientos del mes que se anotaron solos. */
  const confirmAll = (ids: number[]) => {
    setError(null)
    finanzas
      .reviewed(ids)
      .then(load)
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo confirmar'))
  }

  return (
    <div className={`fin stack ${tab === 'inicio' ? 'is-inicio' : ''}`}>
        <div className="page-head">
          <div>
            <h1>{tab === 'inicio' && name ? `Hola, ${name}` : 'Mis finanzas'}</h1>
            <p className="muted">{tab === 'inicio' ? 'Tus gastos e ingresos del mes, con una foto o un correo.' : 'Sube tus boletas y Juntay llena las líneas. Revisa y guarda.'}</p>
          </div>
          {tab !== 'inversiones' ? <MonthPicker value={month} onChange={setMonth} /> : null}
        </div>

        <div className="segmented fin-tabs" role="tablist" aria-label="Secciones de finanzas">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-active' : ''} onClick={() => go(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {error ? (
          <p className="gate-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="fin-note fin-notice small" role="status">
            <Icon name="check" size={15} /> {notice}
            <button type="button" className="link-btn" onClick={() => setNotice(null)}>
              Entendido
            </button>
          </p>
        ) : null}
        {state && !state.ai && (tab === 'gastos' || tab === 'ingresos') ? (
          <p className="fin-note small muted">
            <Icon name="info" size={15} /> La lectura automática es gratuita y a veces se equivoca: revisa las líneas antes de guardar.
          </p>
        ) : null}

        {!state ? (
          <div className="splash-inline">
            <span className="spinner" />
          </div>
        ) : tab === 'inicio' ? (
          <FinHome
            state={state}
            events={events}
            sharedPhoto={sharedPhoto}
            scanning={scanning}
            onScan={(file) => void scan('gasto', file)}
            onAdd={(kind) => setEditing({ kind, entry: null, draft: null, docId: null, source: 'manual', warning: '' })}
            onOpen={openEntry}
            onGo={go}
            onMonth={setMonth}
            onReload={() => void load()}
          />
        ) : tab === 'panel' ? (
          <FinanzasPanel month={month} onGo={go} onOpen={openEntry} />
        ) : tab === 'inversiones' ? (
          <Investments entries={byKind('inversion')} onAdd={() => setEditing({ kind: 'inversion', entry: null, draft: null, docId: null, source: 'manual', warning: '' })} onOpen={(entry) => setEditing({ kind: 'inversion', entry, draft: null, docId: entry.doc_id, source: entry.source, warning: '' })} />
        ) : (
          <Movements
            kind={KIND_OF[tab]}
            month={month}
            entries={byKind(KIND_OF[tab])}
            scanning={scanning}
            onScan={(file) => void scan(KIND_OF[tab] as 'ingreso' | 'gasto', file)}
            onAdd={() => setEditing({ kind: KIND_OF[tab], entry: null, draft: null, docId: null, source: 'manual', warning: '' })}
            onOpen={openEntry}
            otherMonths={state.unreviewed.filter((u) => u.kind === KIND_OF[tab] && u.month !== month).map((u) => u.month)}
            onMonth={setMonth}
            onConfirm={confirmAll}
            ownAccounts={KIND_OF[tab] === 'gasto' ? state.own_accounts || [] : []}
            onRemoveOwn={(key) => void finanzas.removeOwn(key).then(load).catch(() => {})}
          />
        )}

      {editing && state ? (
        <EntryEditor
          editing={editing}
          catalog={state.catalog}
          mailId={inboxMail.current}
          onClose={() => {
            inboxPhoto.current = null
            inboxMail.current = null
            setEditing(null)
          }}
          onSaved={(saved, message) => {
            if (inboxPhoto.current) void fotos.mark(inboxPhoto.current, { finanzas: true }).catch(() => {})
            if (inboxMail.current) void correo.mark(inboxMail.current, saved?.id).catch(() => {})
            // Ese pago ya estaba anotado por la otra vía (la boleta o el aviso del banco): quedó uno solo.
            setNotice(message ?? (saved?.merged ? 'Este pago ya estaba anotado: se unieron y quedó uno solo.' : null))
            inboxPhoto.current = null
            inboxMail.current = null
            setEditing(null)
            load()
          }}
        />
      ) : null}
    </div>
  )
}

const shortDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

/**
 * Inicio: lo que pasó en el mes de un vistazo (lo gastado, lo que entró y lo que queda), lo que
 * falta revisar, las formas de anotar (foto, correo, a mano) y los últimos movimientos. Lo demás de
 * Juntay (eventos, calculadora) queda abajo, como un botón más.
 */
function FinHome({
  state,
  events,
  sharedPhoto,
  scanning,
  onScan,
  onAdd,
  onOpen,
  onGo,
  onMonth,
  onReload,
}: {
  state: FinState
  events: EventSummary[]
  sharedPhoto: InboxPhoto | null
  scanning: boolean
  onScan: (file: File) => void
  onAdd: (kind: FinKind) => void
  onOpen: (entry: FinEntry) => void
  onGo: (tab: Tab) => void
  onMonth: (month: string) => void
  /** Vuelve a pedir los movimientos (una importación de correos terminó de leerse). */
  onReload: () => void
}) {
  const camera = useRef<HTMLInputElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const spent = sum(state.entries.filter((e) => e.kind === 'gasto').map((e) => e.amount))
  const earned = sum(state.entries.filter((e) => e.kind === 'ingreso').map((e) => e.amount))
  const left = sum([earned, -spent])
  const moves = state.entries.filter((e) => e.kind !== 'inversion').length
  const pending = state.unreviewed.filter((u) => u.kind !== 'inversion')
  const pendingCount = pending.reduce((total, u) => total + u.count, 0)
  // Lo sin revisar de este mes primero; si no hay, el mes más reciente que tenga.
  const firstPending = pending.find((u) => u.month === state.month) || [...pending].sort((a, b) => b.month.localeCompare(a.month))[0]
  const recent = state.entries
    .filter((e) => e.kind !== 'inversion')
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    .slice(0, 6)
  const pick = (input: HTMLInputElement | null) => {
    const chosen = input?.files?.[0]
    if (input) input.value = ''
    if (chosen) onScan(chosen)
  }
  // En qué se fue el mes, por tipo de gasto: del que más pesa al que menos.
  const byCategory = new Map<string, number>()
  for (const e of state.entries) if (e.kind === 'gasto') byCategory.set(e.category || 'Otros', (byCategory.get(e.category || 'Otros') || 0) + e.amount)
  const topCategories = [...byCategory].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1])

  // Con gastos va arriba, junto al resumen; en un mes vacío baja, para que lo primero sea anotar.
  const categories = (
    <section className="fin-home-block">
      <div className="fin-home-head">
        <h2 className="section-title">{topCategories.length ? 'En qué se fue' : 'Tus gastos, por tipo'}</h2>
        {topCategories.length ? (
          <button type="button" className="link-btn small" onClick={() => onGo('panel')}>
            Ver el panel
          </button>
        ) : null}
      </div>
      {topCategories.length ? (
        <ul className="fin-cats">
          {topCategories.slice(0, 6).map(([name, total]) => {
            const share = spent > 0 ? (total / spent) * 100 : 0
            return (
              <li key={name}>
                <CategoryArt name={name} size={52} />
                <span className="fin-cat-text">
                  <span className="fin-cat-name">{name}</span>
                  <strong>{soles(total)}</strong>
                  <span className="fin-cat-track" aria-hidden="true">
                    <i style={{ width: `${Math.max(3, share)}%`, background: categoryColor(name) }} />
                  </span>
                </span>
                <span className="fin-cat-share">{Math.round(share)}%</span>
              </li>
            )
          })}
        </ul>
      ) : (
        // Mes sin gastos: se muestran los tipos, para que se vea cómo se ordena lo que se anote.
        <div className="fin-cats-empty">
          <ul>
            {state.catalog.gasto.map((name) => (
              <li key={name}>
                <CategoryArt name={name} size={46} />
                <span>{name}</span>
              </li>
            ))}
          </ul>
          <p className="small muted">Cada gasto que anotes aparece aquí con su imagen y cuánto pesa en tu mes.</p>
        </div>
      )}
    </section>
  )

  return (
    <div className="stack">
      <section className="fin-home-sum" aria-label={`Resumen de ${monthName(state.month)}`}>
        <div>
          <span className="small muted">Gastaste</span>
          <strong>{soles(spent)}</strong>
        </div>
        <div>
          <span className="small muted">Te entró</span>
          <strong>{soles(earned)}</strong>
        </div>
        {earned > 0 ? (
          <div className={left < 0 ? 'is-negative' : ''}>
            <span className="small muted">{left < 0 ? 'Te faltó' : 'Te queda'}</span>
            <strong>{soles(Math.abs(left))}</strong>
          </div>
        ) : (
          // Sin ingresos anotados no hay saldo que mostrar: se cuenta lo anotado.
          <div>
            <span className="small muted">{moves === 1 ? 'Movimiento' : 'Movimientos'}</span>
            <strong>{moves}</strong>
          </div>
        )}
      </section>

      {topCategories.length ? categories : null}

      {pendingCount ? (
        <div className="fin-review" role="status">
          <Icon name="mail" size={18} />
          <p>
            <strong>
              {pendingCount} {pendingCount === 1 ? 'movimiento por revisar' : 'movimientos por revisar'}
            </strong>{' '}
            que se anotaron solos desde tus correos.
          </p>
          <Button
            size="sm"
            onClick={() => {
              if (!firstPending) return
              onMonth(firstPending.month)
              onGo(firstPending.kind === 'ingreso' ? 'ingresos' : 'gastos')
            }}
          >
            Revisar
          </Button>
        </div>
      ) : null}

      <div className="photo-inbox is-hero">
        {/* capture abre la cámara en el celular; en la computadora, el selector de archivos. */}
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.currentTarget)} />
        <input ref={file} type="file" accept="image/*,application/pdf,.pdf" hidden onChange={(e) => pick(e.currentTarget)} />
        <button className="shot" disabled={scanning} onClick={() => camera.current?.click()}>
          <span className="shot-lens" aria-hidden="true">
            {scanning ? <span className="spinner" /> : <Icon name="camera" size={34} />}
          </span>
          <span className="shot-text">
            <strong>{scanning ? 'Leyendo la boleta…' : 'Foto de una boleta'}</strong>
            <span>Juntay lee el monto, el comercio y cada producto. Tú revisas y guardas.</span>
          </span>
        </button>
        <div className="btn-group fin-home-add">
          <Button variant="outline" icon="upload" disabled={scanning} onClick={() => file.current?.click()}>
            Subir PDF o captura
          </Button>
          <Button variant="outline" icon="plus" onClick={() => onAdd('gasto')}>
            Anotar un gasto
          </Button>
          <Button variant="ghost" icon="plus" onClick={() => onAdd('ingreso')}>
            Anotar un ingreso
          </Button>
        </div>
      </div>

      <MailInbox onImported={onReload} />
      <PhotoInbox events={events} hero noCamera opened={sharedPhoto} />
      {topCategories.length ? null : categories}

      <section className="fin-home-block">
        <div className="fin-home-head">
          <h2 className="section-title">Últimos movimientos</h2>
          {recent.length ? (
            <button type="button" className="link-btn small" onClick={() => onGo('gastos')}>
              Ver todos
            </button>
          ) : null}
        </div>
        {recent.length ? (
          <ul className="fin-home-list">
            {recent.map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => onOpen(entry)}>
                  {/* Un gasto muestra las iniciales del comercio; lo demás, la imagen de su tipo. */}
                  {entry.kind === 'gasto' ? (
                    <MerchantArt name={entry.brand || entry.merchant} category={entry.category} size={40} />
                  ) : (
                    <CategoryArt name={entry.category} kind={entry.kind} size={40} />
                  )}
                  <span className="fin-home-what">
                    <strong>{entry.merchant || entry.concept || entry.category}</strong>
                    <span className="small muted">
                      {shortDate(entry.date)} · {entry.category}
                      {entry.account ? ` · ${entry.account}` : ''}
                      {entry.has_doc ? ' · Con foto' : ''}
                    </span>
                  </span>
                  {entry.reviewed ? null : <span className="badge tone-warning">Sin revisar</span>}
                  <span className={`fin-home-amount ${entry.kind === 'ingreso' ? 'is-income' : ''}`}>
                    {entry.kind === 'ingreso' ? '+' : '−'}
                    {soles(entry.amount)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon="wallet" title={`Nada anotado en ${monthName(state.month)}`} hint="Toma la foto de una boleta o reenvía el correo de un pago: Juntay lo anota por ti." />
        )}
      </section>

      <section className="fin-home-block">
        <h2 className="section-title">También en Juntay</h2>
        <div className="shot-nav">
          <a className="shot-tile" href="#/eventos">
            <span className="shot-tile-icon">
              <Icon name="users" size={22} />
            </span>
            <span className="shot-tile-text">
              <strong>Eventos</strong>
              <span className="muted small">{events.length ? `${events.length} ${events.length === 1 ? 'evento' : 'eventos'} con tu grupo` : 'La vaca del grupo: familia, trabajo y amigos'}</span>
            </span>
            <Icon name="arrowRight" size={17} />
          </a>
          <a className="shot-tile" href="#/calculadora">
            <span className="shot-tile-icon">
              <Icon name="target" size={22} />
            </span>
            <span className="shot-tile-text">
              <strong>Calculadora</strong>
              <span className="muted small">Cuentas, cuotas de un préstamo y TIR</span>
            </span>
            <Icon name="arrowRight" size={17} />
          </a>
        </div>
      </section>
    </div>
  )
}

/**
 * El mes que se mira, siempre en español. El selector de mes del navegador sale en el idioma del
 * navegador («December 2026») y no existe en todos; este es una lista con flechas para ir mes a mes.
 */
function MonthPicker({ value, onChange }: { value: string; onChange: (month: string) => void }) {
  const options = useMemo(() => {
    const now = thisMonth()
    // Los últimos tres años y el mes elegido, aunque quede fuera de ese rango.
    const list = new Set(Array.from({ length: 36 }, (_, i) => shift(now, -i)))
    list.add(value)
    return [...list].sort().reverse()
  }, [value])
  const label = (month: string) => monthName(month).replace(/^\p{L}/u, (c) => c.toUpperCase())
  return (
    <div className="fin-month">
      <label className="small muted" htmlFor="fin-mes">
        Mes
      </label>
      <div className="fin-month-row">
        <IconButton icon="chevronDown" label="Mes anterior" className="fin-month-prev" onClick={() => onChange(shift(value, -1))} />
        <Select id="fin-mes" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((month) => (
            <option key={month} value={month}>
              {label(month)}
            </option>
          ))}
        </Select>
        <IconButton icon="chevronDown" label="Mes siguiente" className="fin-month-next" onClick={() => onChange(shift(value, 1))} />
      </div>
    </div>
  )
}

// ---------- ingresos y gastos ----------

function Movements({
  kind,
  month,
  entries,
  scanning,
  onScan,
  onAdd,
  onOpen,
  otherMonths,
  onMonth,
  onConfirm,
  ownAccounts,
  onRemoveOwn,
}: {
  kind: FinKind
  month: string
  entries: FinEntry[]
  scanning: boolean
  onScan: (file: File) => void
  onAdd: () => void
  onOpen: (entry: FinEntry) => void
  /** Otros meses con movimientos de este tipo anotados solos, sin confirmar. */
  otherMonths: string[]
  onMonth: (month: string) => void
  onConfirm: (ids: number[]) => void
  /** Cuentas que la persona marcó como suyas (solo en Gastos). */
  ownAccounts: { key: string; label: string }[]
  onRemoveOwn: (key: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [filterText, setFilterText] = useState('')
  const isIncome = kind === 'ingreso'
  const unreviewed = entries.filter((e) => !e.reviewed)
  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return entries
    return entries.filter((e) => `${e.merchant} ${e.brand} ${e.concept} ${e.category} ${e.account} ${e.note}`.toLowerCase().includes(q))
  }, [entries, filterText])
  const what = (n: number) => (isIncome ? (n === 1 ? 'ingreso se anotó solo' : 'ingresos se anotaron solos') : n === 1 ? 'gasto se anotó solo' : 'gastos se anotaron solos')
  return (
    <div className="stack">
      {unreviewed.length ? (
        <div className="fin-review" role="status">
          <Icon name="mail" size={18} />
          <p>
            <strong>
              {unreviewed.length} {what(unreviewed.length)}
            </strong>{' '}
            desde tus correos. {unreviewed.length === 1 ? 'Míralo en la lista: tócalo si hay algo que corregir.' : 'Míralos en la lista: toca el que esté mal para corregirlo.'}
          </p>
          <Button size="sm" icon="check" onClick={() => onConfirm(unreviewed.map((e) => e.id))}>
            {unreviewed.length === 1 ? 'Está bien' : 'Están bien'}
          </Button>
        </div>
      ) : null}
      {otherMonths.length ? (
        <p className="small muted fin-review-more">
          También hay sin revisar en{' '}
          {otherMonths.map((m, i) => (
            <span key={m}>
              {i ? ', ' : ''}
              <button type="button" className="link-btn" onClick={() => onMonth(m)}>
                {monthName(m)}
              </button>
            </span>
          ))}
          .
        </p>
      ) : null}
      <div className="fin-actions">
        <Button icon="camera" disabled={scanning} onClick={() => input.current?.click()}>
          {scanning ? 'Leyendo la boleta…' : isIncome ? 'Subir boleta de pago' : 'Subir boleta o recibo'}
        </Button>
        <Button variant="outline" icon="plus" onClick={onAdd}>
          Agregar a mano
        </Button>
        {entries.length > 0 ? (
          <a className="btn btn-soft btn-sm" href={finanzas.exportCsv(month)} download>
            <Icon name="download" size={15} /> Exportar CSV
          </a>
        ) : null}
        <span className="small muted">Foto, JPG, PNG, WEBP o PDF</span>
        <PendingPhotosLink />
        <input
          ref={input}
          type="file"
          accept="image/*,application/pdf,.pdf"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) onScan(file)
          }}
        />
      </div>
      {entries.length > 3 ? (
        <div className="fin-filter-bar">
          <Input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={isIncome ? 'Filtrar por concepto, empleador o cuenta…' : 'Filtrar por comercio, concepto, Yape o tarjeta…'}
            aria-label="Filtrar movimientos"
          />
          {filterText ? (
            <Button variant="ghost" size="sm" onClick={() => setFilterText('')}>
              Limpiar
            </Button>
          ) : null}
        </div>
      ) : null}
      {entries.length === 0 ? (
        <EmptyState
          icon={isIncome ? 'download' : 'upload'}
          title={isIncome ? 'Sin ingresos este mes' : 'Sin gastos este mes'}
          hint={isIncome ? 'Sube tu boleta de pago: se llenan el neto y cada concepto.' : 'Sube la boleta del súper: cada producto queda con su rubro.'}
        />
      ) : filtered.length === 0 ? (
        <EmptyState icon="search" title="Sin coincidencias" hint="Prueba con otro comercio, concepto o medio de pago." />
      ) : isIncome ? (
        <EntryTable entries={filtered} isIncome onOpen={onOpen} />
      ) : (
        <ExpenseViews month={month} entries={filtered} onOpen={onOpen} />
      )}
      {ownAccounts.length ? (
        <details className="mail-help small fin-own">
          <summary>
            {ownAccounts.length === 1 ? 'Mi cuenta' : 'Mis cuentas'} ({ownAccounts.length})
          </summary>
          <p>Las transferencias a {ownAccounts.length === 1 ? 'esta cuenta' : 'estas cuentas'} no se anotan como gasto: es plata tuya que cambia de sitio.</p>
          <ul>
            {ownAccounts.map((account) => (
              <li key={account.key}>
                <span>{account.label}</span>
                <button type="button" className="link-btn" onClick={() => onRemoveOwn(account.key)}>
                  Ya no es mía
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

/** Lista de boletas del mes, una por fila. */
function EntryTable({ entries, isIncome, onOpen }: { entries: FinEntry[]; isIncome?: boolean; onOpen: (entry: FinEntry) => void }) {
  return (
    <div className="card table-card">
      <table className="data-table fin-table">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>{isIncome ? 'Concepto' : 'Comercio y compra'}</th>
            <th>Categoría</th>
            <th className="num">Monto</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            // En un gasto manda el comercio; lo que se compró va debajo, más chico.
            const title = isIncome ? entry.concept || entry.merchant : entry.brand || entry.merchant || entry.concept
            const detail = isIncome
              ? entry.merchant && entry.concept && !entry.concept.toLowerCase().includes(entry.merchant.toLowerCase())
                ? entry.merchant
                : ''
              : entry.concept && entry.concept !== title
                ? entry.concept
                : ''
            return (
              <tr key={entry.id} onClick={() => onOpen(entry)} className="is-clickable">
                <td className="nowrap">{entry.date.slice(8, 10)}/{entry.date.slice(5, 7)}</td>
                <td className={isIncome ? undefined : 'fin-shop-cell'}>
                  {isIncome ? null : <MerchantArt name={entry.brand || entry.merchant} category={entry.category} size={34} badge={false} />}
                  <strong>{title}</strong>
                  {entry.has_doc ? <Icon name="camera" size={13} /> : null}
                  {entry.from_mail ? <Icon name="mail" size={13} /> : null}
                  {entry.reviewed ? null : <span className="badge tone-warning fin-row-badge">Sin revisar</span>}
                  {detail ? <span className="fin-row-detail small muted">{detail}</span> : null}
                  {entry.account ? <span className="fin-row-detail small muted">{entry.account}</span> : null}
                  {!isIncome && entry.lines.length ? (
                    <span className="fin-row-detail small muted">
                      {entry.lines.length} {entry.lines.length === 1 ? 'producto' : 'productos'} · {rubrosOf(entry).join(', ')}
                    </span>
                  ) : null}
                  {isIncome && entry.lines.length ? <span className="small muted"> · {entry.lines.length} líneas</span> : null}
                </td>
                <td>
                  <span className="fin-cat-cell">
                    <CategoryArt name={entry.category} kind={isIncome ? 'ingreso' : 'gasto'} size={26} />
                    {entry.category}
                  </span>
                </td>
                <td className="num">{soles(entry.amount)}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Total del mes</td>
            <td className="num">{soles(sum(entries.map((e) => e.amount)))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** Los rubros de una boleta, del que más pesa al que menos. */
function rubrosOf(entry: FinEntry): string[] {
  const totals = new Map<string, number>()
  for (const line of entry.lines) totals.set(line.rubro || 'Otros', (totals.get(line.rubro || 'Otros') || 0) + line.amount)
  return [...totals].sort((a, b) => b[1] - a[1]).map(([rubro]) => rubro)
}

/** Un producto comprado, con la boleta de donde salió. */
type Item = { key: string; entry: FinEntry; description: string; quantity: number; amount: number; tipo: string }

/**
 * Cada producto del mes con su tipo. Una boleta sin líneas cuenta entera, con su categoría como tipo.
 * Si las líneas de una boleta no suman su total (redondeo, descuento que no se leyó), la diferencia
 * va aparte para que el total del mes siga cuadrando.
 */
function itemsOf(entries: FinEntry[]): Item[] {
  const items: Item[] = []
  for (const entry of entries) {
    if (!entry.lines.length) {
      items.push({ key: `e${entry.id}`, entry, description: entry.concept || entry.merchant || 'Gasto', quantity: 1, amount: entry.amount, tipo: entry.category || 'Otros' })
      continue
    }
    entry.lines.forEach((line, i) =>
      items.push({ key: `e${entry.id}-${i}`, entry, description: line.description, quantity: line.quantity || 1, amount: line.amount, tipo: line.rubro || 'Otros' }),
    )
    const gap = Math.round((entry.amount - sum(entry.lines.map((l) => l.amount))) * 100) / 100
    if (Math.abs(gap) >= 0.05) items.push({ key: `e${entry.id}-gap`, entry, description: 'Diferencia con el total de la boleta', quantity: 1, amount: gap, tipo: 'Sin clasificar' })
  }
  return items
}

/**
 * Dashboard interactivo de Gastos del mes:
 * - Tarjetas resumen + gráfico diario clicable + barras cruzadas por categoría y por destino.
 * - Tres modos de exploración: Agrupado por destino (evita filas idénticas repetidas), Detalle ordenable y Productos.
 */
function ExpenseViews({ month, entries, onOpen }: { month: string; entries: FinEntry[]; onOpen: (entry: FinEntry) => void }) {
  // Si hay destinos repetidos (p. ej. varias transferencias o varios Yapes), arranca en vista Agrupada.
  const hasRepeats = useMemo(() => {
    const seen = new Set<string>()
    for (const e of entries) {
      const k = e.brand || e.merchant || e.concept
      if (seen.has(k)) return true
      seen.add(k)
    }
    return false
  }, [entries])
  const [view, setView] = useState<'agrupado' | 'boletas' | 'productos'>(() => (hasRepeats ? 'agrupado' : 'boletas'))
  const [detailSort, setDetailSort] = useState<'fecha' | 'monto'>('monto')
  const [tipo, setTipo] = useState<string | null>(null)
  const [pickedBrand, setPickedBrand] = useState<string | null>(null)
  const [pickedDate, setPickedDate] = useState<string | null>(null)

  useEffect(() => {
    setPickedDate(null)
  }, [month])

  const timeAndBrandFiltered = useMemo(
    () => entries.filter((e) => (!pickedDate || e.date === pickedDate) && (!pickedBrand || e.brand === pickedBrand)),
    [entries, pickedDate, pickedBrand],
  )

  const activeEntries = useMemo(() => {
    if (!tipo) return timeAndBrandFiltered
    return timeAndBrandFiltered.filter((e) => e.category === tipo || e.lines.some((l) => (l.rubro || 'Otros') === tipo))
  }, [timeAndBrandFiltered, tipo])

  const items = useMemo(() => itemsOf(timeAndBrandFiltered), [timeAndBrandFiltered])
  const groups = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const item of items) map.set(item.tipo, [...(map.get(item.tipo) || []), item])
    return [...map]
      .map(([name, list]) => ({ name, list: [...list].sort((a, b) => b.amount - a.amount), total: sum(list.map((i) => i.amount)) }))
      .sort((a, b) => b.total - a.total)
  }, [items])

  const brandSummary = useMemo(() => {
    const base = entries.filter((e) => (!pickedDate || e.date === pickedDate) && (!tipo || e.category === tipo || e.lines.some((l) => (l.rubro || 'Otros') === tipo)))
    const sums = new Map<string, number>()
    const counts: Record<string, number> = {}
    const shops: Record<string, string> = {}
    for (const e of base) {
      const k = e.brand || e.merchant || 'Sin destino'
      sums.set(k, (sums.get(k) || 0) + e.amount)
      counts[k] = (counts[k] || 0) + 1
      if (!shops[k]) shops[k] = e.category
    }
    const rows = [...sums].map(([k, v]) => [k, Math.round(v * 100) / 100] as [string, number]).sort((a, b) => b[1] - a[1])
    return { rows, counts, shops, top: rows[0] || null }
  }, [entries, pickedDate, tipo])

  const total = sum(activeEntries.map((e) => e.amount))
  const avgTicket = activeEntries.length ? Math.round((total / activeEntries.length) * 100) / 100 : 0
  const typeRows = groups.filter((g) => g.total > 0).map((g) => [g.name, g.total] as [string, number])
  const shown = tipo ? groups.filter((g) => g.name === tipo) : groups
  const sortedDetail = useMemo(
    () =>
      [...activeEntries].sort((a, b) =>
        detailSort === 'monto' ? b.amount - a.amount || b.date.localeCompare(a.date) : b.date.localeCompare(a.date) || b.id - a.id,
      ),
    [activeEntries, detailSort],
  )
  const hasFilters = Boolean(tipo || pickedBrand || pickedDate)

  return (
    <>
      <div className="fin-tiles">
        <div className="fin-tile is-out">
          <span className="fin-tile-label">
            <Icon name="upload" size={16} /> {hasFilters ? 'Total filtrado' : 'Total del mes'}
          </span>
          <strong>{soles(total)}</strong>
          <span className="small muted">
            {activeEntries.length} {activeEntries.length === 1 ? 'operación' : 'operaciones'}
          </span>
        </div>
        <div className="fin-tile">
          <span className="fin-tile-label">
            <Icon name="chart" size={16} /> Promedio por operación
          </span>
          <strong>{soles(avgTicket)}</strong>
          <span className="small muted">{brandSummary.rows.length} {brandSummary.rows.length === 1 ? 'destino distinto' : 'destinos distintos'}</span>
        </div>
        {brandSummary.top ? (
          <button
            type="button"
            className="fin-tile is-inv"
            onClick={() => setPickedBrand(pickedBrand === brandSummary.top![0] ? null : brandSummary.top![0])}
          >
            <span className="fin-tile-label">
              <Icon name="target" size={16} /> Mayor destino
            </span>
            <strong>{soles(brandSummary.top[1])}</strong>
            <span className="small muted">
              {brandSummary.top[0]} ({brandSummary.counts[brandSummary.top[0]] || 1} oper.)
            </span>
          </button>
        ) : null}
      </div>

      {hasFilters ? (
        <div className="fin-active" role="region" aria-label="Filtros activos">
          <span className="small muted">Filtrando:</span>
          {pickedDate ? (
            <button type="button" className="chip is-selected" onClick={() => setPickedDate(null)}>
              Día {shortDate(pickedDate)} <Icon name="x" size={13} />
            </button>
          ) : null}
          {tipo ? (
            <button type="button" className="chip is-selected" onClick={() => setTipo(null)}>
              {tipo} <Icon name="x" size={13} />
            </button>
          ) : null}
          {pickedBrand ? (
            <button type="button" className="chip is-selected" onClick={() => setPickedBrand(null)}>
              {pickedBrand} <Icon name="x" size={13} />
            </button>
          ) : null}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setTipo(null)
              setPickedBrand(null)
              setPickedDate(null)
            }}
          >
            Quitar filtros
          </button>
        </div>
      ) : null}

      <DailyPulse
        month={month}
        entries={entries.filter((e) => (!pickedBrand || e.brand === pickedBrand) && (!tipo || e.category === tipo || e.lines.some((l) => (l.rubro || 'Otros') === tipo)))}
        activeDate={pickedDate}
        onPickDate={(d) => setPickedDate(pickedDate === d ? null : d)}
      />

      <div className="fin-panel-grid">
        <RankBars
          title="¿A dónde fue este mes?"
          hint="Toca un destino o comercio para filtrar"
          rows={brandSummary.rows}
          counts={brandSummary.counts}
          shops={brandSummary.shops}
          active={pickedBrand}
          onPick={(b) => setPickedBrand(pickedBrand === b ? null : b)}
          limit={6}
        />
        <RankBars
          title="Por categoría o rubro"
          hint="Toca uno para filtrar"
          rows={typeRows}
          active={tipo}
          onPick={(name) => setTipo(tipo === name ? null : name)}
          limit={6}
          art="gasto"
          colored
        />
      </div>

      <div className="fin-view-bar">
        <div className="segmented" role="tablist" aria-label="Cómo ver los gastos">
          <button role="tab" aria-selected={view === 'agrupado'} className={view === 'agrupado' ? 'is-active' : ''} onClick={() => setView('agrupado')}>
            Agrupado por destino
          </button>
          <button role="tab" aria-selected={view === 'boletas'} className={view === 'boletas' ? 'is-active' : ''} onClick={() => setView('boletas')}>
            Lista detallada
          </button>
          <button role="tab" aria-selected={view === 'productos'} className={view === 'productos' ? 'is-active' : ''} onClick={() => setView('productos')}>
            Por producto
          </button>
        </div>
        {view === 'boletas' && sortedDetail.length > 1 ? (
          <div className="segmented" role="group" aria-label="Ordenar lista">
            <button type="button" className={detailSort === 'monto' ? 'is-active' : ''} onClick={() => setDetailSort('monto')}>
              Mayor monto
            </button>
            <button type="button" className={detailSort === 'fecha' ? 'is-active' : ''} onClick={() => setDetailSort('fecha')}>
              Más recientes
            </button>
          </div>
        ) : null}
      </div>

      {activeEntries.length === 0 ? (
        <EmptyState icon="search" title="Sin movimientos con estos filtros" hint="Quita alguno de los filtros activos arriba." />
      ) : view === 'agrupado' ? (
        <GroupedDestinations
          entries={activeEntries}
          onOpen={onOpen}
          activeBrand={pickedBrand}
          onFilterBrand={(b) => setPickedBrand(pickedBrand === b ? null : b)}
        />
      ) : view === 'boletas' ? (
        <EntryTable entries={sortedDetail} onOpen={onOpen} />
      ) : (
        <div className="stack fin-groups">
          {shown.map((group) => (
            <section key={group.name} className="card table-card">
              <header className="fin-group-head">
                <h2 className="section-title fin-group-name">
                  <CategoryArt name={group.name} size={30} />
                  {group.name}
                </h2>
                <span className="fin-group-total">
                  <strong>{soles(group.total)}</strong>
                  <span className="small muted">{total > 0 ? `${Math.round((group.total / total) * 100)}%` : ''}</span>
                </span>
              </header>
              <table className="data-table fin-table fin-items">
                <tbody>
                  {group.list.map((item) => (
                    <tr key={item.key} onClick={() => onOpen(item.entry)} className="is-clickable">
                      <td className="nowrap">{item.entry.date.slice(8, 10)}/{item.entry.date.slice(5, 7)}</td>
                      <td>
                        {item.description}
                        {item.quantity > 1 ? <span className="small muted"> × {item.quantity}</span> : null}
                      </td>
                      <td className="small muted">{item.entry.brand || item.entry.merchant}</td>
                      <td className="num">{soles(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <p className="fin-month-total">
            <span>{tipo ? `Total de ${tipo.toLowerCase()}` : 'Total seleccionado'}</span>
            <strong>{soles(tipo ? shown[0]?.total || 0 : total)}</strong>
          </p>
        </div>
      )}
    </>
  )
}

// ---------- inversiones ----------

function Investments({ entries, onAdd, onOpen }: { entries: FinEntry[]; onAdd: () => void; onOpen: (entry: FinEntry) => void }) {
  return (
    <div className="stack">
      <div className="fin-actions">
        <Button icon="plus" onClick={onAdd}>
          Agregar inversión
        </Button>
        <span className="small muted">Depósitos, fondos, acciones, AFP voluntario, cripto…</span>
      </div>
      {entries.length === 0 ? (
        <EmptyState icon="chart" title="Aún no registras inversiones" hint="Anota cuánto pusiste y actualiza su valor cuando quieras ver cuánto ganó." />
      ) : (
        <div className="fin-invest">
          {entries.map((entry) => {
            const current = entry.current_value ?? entry.amount
            const gain = current - entry.amount
            const pct = entry.amount ? (gain / entry.amount) * 100 : 0
            return (
              <button type="button" key={entry.id} className="card fin-invest-card" onClick={() => onOpen(entry)}>
                <span className="fin-tile-label">{entry.category}</span>
                <strong>{entry.concept || entry.merchant}</strong>
                {entry.merchant && entry.concept ? <span className="small muted">{entry.merchant}</span> : null}
                <span className="fin-invest-row">
                  <span className="small muted">Invertido {soles(entry.amount)}</span>
                  <span className={`fin-gain ${gain < 0 ? 'is-negative' : ''}`}>
                    {soles(current)} ({gain >= 0 ? '+' : ''}
                    {pct.toFixed(1)}%)
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------- editor ----------

function DocViewer({ docId }: { docId: number }) {
  const [doc, setDoc] = useState<{ mime: string; data: string } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setDoc(null)
    setFailed(false)
    finanzas
      .doc(docId)
      .then(setDoc)
      .catch(() => setFailed(true))
  }, [docId])
  const pdfUrl = useMemo(() => {
    if (!doc || doc.mime !== 'application/pdf') return ''
    const bytes = Uint8Array.from(atob(doc.data.split(',')[1] || ''), (c) => c.charCodeAt(0))
    return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  }, [doc])
  useEffect(() => () => (pdfUrl ? URL.revokeObjectURL(pdfUrl) : undefined), [pdfUrl])
  if (failed) return null
  if (!doc) return <span className="spinner" />
  return doc.mime === 'application/pdf' ? (
    <a className="link-btn" href={pdfUrl} target="_blank" rel="noreferrer">
      <Icon name="clipboard" size={14} /> Abrir el PDF original en otra pestaña
    </a>
  ) : (
    <div className="stack">
      <span className="small muted">
        <Icon name="camera" size={14} /> Foto / comprobante original
      </span>
      <img src={doc.data} alt="Foto o boleta original" className="fin-doc" />
    </div>
  )
}

function EntryEditor({
  editing,
  catalog,
  mailId,
  onClose,
  onSaved,
}: {
  editing: Editing
  catalog: FinState['catalog']
  /** El correo de la lista del que sale este movimiento, si la persona lo trajo de ahí. */
  mailId: number | null
  onClose: () => void
  /** saved: el movimiento creado (merged: se unió con uno que ya estaba). Sin valor al editar o borrar. message: qué avisar. */
  onSaved: (saved?: { id: number; merged: boolean }, message?: string) => void
}) {
  const { kind, entry, draft } = editing
  const base = entry ?? draft
  const isIncome = kind === 'ingreso'
  const isInvest = kind === 'inversion'
  const categories = isIncome ? catalog.ingreso : isInvest ? catalog.inversion : catalog.gasto
  const lineTypes = isIncome ? catalog.lineasIngreso : catalog.rubros

  const [date, setDate] = useState(base?.date || today())
  const [concept, setConcept] = useState(base?.concept || '')
  const [merchant, setMerchant] = useState(base?.merchant || '')
  const [category, setCategory] = useState(base && categories.includes(base.category) ? base.category : categories[0])
  const [amount, setAmount] = useState(base ? String(base.amount) : '')
  const [current, setCurrent] = useState(entry?.current_value != null ? String(entry.current_value) : '')
  const [note, setNote] = useState(entry?.note || '')
  const [account, setAccount] = useState(base?.account || '')
  const [lines, setLines] = useState<FinLine[]>(base?.lines ? base.lines.map((l) => ({ ...l })) : [])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const linesTotal = sum(lines.map((l) => Number(l.amount) || 0))
  const setLine = (index: number, patch: Partial<FinLine>) => setLines((list) => list.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  const showRubros = !isIncome && category === 'Supermercado'

  const save = async () => {
    setBusy(true)
    setMessage(null)
    const body = {
      date,
      concept: concept.trim(),
      merchant: merchant.trim(),
      category,
      amount: Number(amount) || 0,
      current_value: isInvest && current !== '' ? Number(current) : null,
      note: note.trim(),
      account: isInvest ? '' : account.trim(),
      to_account: draft?.to_account || '',
      occurred_at: draft?.occurred_at || entry?.occurred_at || '',
      lines: isInvest ? [] : lines.filter((l) => l.description.trim() || l.amount),
    }
    try {
      if (entry) {
        await finanzas.update(entry.id, body)
        onSaved()
      } else {
        onSaved(await finanzas.create({ ...body, kind, doc_id: editing.docId, source: editing.source, mail_id: mailId }))
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No se pudo guardar')
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!entry || !window.confirm('¿Borrar este movimiento? No se puede deshacer.')) return
    setBusy(true)
    await finanzas.remove(entry.id).catch(() => {})
    onSaved()
  }

  // La transferencia fue a una cuenta de la misma persona: no es un gasto. Se quita y se recuerda la cuenta.
  const markOwn = async () => {
    const ask = '¿Esta transferencia fue a una cuenta tuya?\n\nSe quita de tus gastos, junto con las demás transferencias a esa misma cuenta, y las próximas ya no se anotarán como gasto.'
    if (!entry || !window.confirm(ask)) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await finanzas.own(entry.id)
      onSaved(undefined, `«${result.label}» quedó como cuenta tuya: ${result.removed === 1 ? 'se quitó 1 transferencia' : `se quitaron ${result.removed} transferencias`} de tus gastos.`)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No se pudo guardar')
      setBusy(false)
    }
  }

  const title = entry ? 'Editar' : draft ? 'Revisa lo que se leyó' : isIncome ? 'Nuevo ingreso' : isInvest ? 'Nueva inversión' : 'Nuevo gasto'

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={title}
      description={
        draft
          ? editing.source === 'ia'
            ? 'Leído con IA. Revisa y guarda.'
            : 'Leído automáticamente. Revisa cada línea y corrige lo que haga falta.'
          : entry && !entry.reviewed
            ? 'Se anotó solo desde un correo. Corrige lo que haga falta y guarda: queda revisado.'
            : undefined
      }
      footer={
        <>
          {entry ? (
            <Button variant="ghost" icon="trash" disabled={busy} onClick={() => void remove()}>
              Borrar
            </Button>
          ) : null}
          <span className="spacer" />
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={busy || (!concept.trim() && !merchant.trim())}>
            {busy ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        {editing.warning ? <p className="fin-note small">{editing.warning}</p> : null}
        {entry?.can_own ? (
          <p className="fin-note small">
            ¿Es plata que pasaste a otra cuenta tuya? Entonces no es un gasto.{' '}
            <button type="button" className="link-btn" disabled={busy} onClick={() => void markOwn()}>
              Fue a una cuenta mía
            </button>
          </p>
        ) : null}
        <div className="form-row">
          <Field label={isInvest ? 'Tipo' : 'Categoría'}>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label={isInvest ? 'Desde' : 'Fecha'}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div className="form-row">
          <Field label={isIncome ? 'Concepto' : isInvest ? 'Nombre' : 'Concepto'}>
            <Input value={concept} onChange={(e) => setConcept(e.target.value)} placeholder={isIncome ? 'Ej. Sueldo de noviembre' : isInvest ? 'Ej. Depósito a 12 meses' : 'Ej. Compra semanal'} />
          </Field>
          <Field label={isIncome ? 'Empleador o cliente' : isInvest ? 'Entidad' : 'Comercio'}>
            <Input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder={isIncome ? 'Ej. Empresa S.A.C.' : isInvest ? 'Ej. BCP, Interbank' : 'Ej. Plaza Vea'} />
          </Field>
        </div>
        <div className="form-row">
          <Field label={isIncome ? 'Neto recibido (S/)' : isInvest ? 'Monto invertido (S/)' : 'Total (S/)'}>
            <Input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          {isInvest ? (
            <Field label="Valor actual (S/)" hint="Actualízalo para ver cuánto ganaste">
              <Input type="number" inputMode="decimal" min="0" step="0.01" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </Field>
          ) : (
            <Field label={isIncome ? 'Cuenta donde entró (opcional)' : 'Cuenta o tarjeta (opcional)'}>
              <Input value={account} onChange={(e) => setAccount(e.target.value)} maxLength={60} placeholder="Ej. BCP Crédito ···1234, Yape, efectivo" />
            </Field>
          )}
        </div>

        {!isInvest ? (
          <div className="fin-lines">
            <div className="fin-lines-head">
              <h3 className="section-title">{isIncome ? 'Conceptos de la boleta' : 'Líneas de la boleta'}</h3>
              {lines.length ? (
                <span className={`small ${Math.abs(linesTotal - (Number(amount) || 0)) > 0.05 ? 'danger-text' : 'muted'}`}>
                  Suma de líneas {soles(linesTotal)}
                  {Math.abs(linesTotal - (Number(amount) || 0)) > 0.05 ? (
                    <>
                      {' · '}
                      <button type="button" className="link-btn" onClick={() => setAmount(String(linesTotal))}>
                        usar como total
                      </button>
                    </>
                  ) : null}
                </span>
              ) : null}
            </div>
            {lines.length ? (
              <ul className="fin-line-list">
                {lines.map((line, index) => (
                  <li key={index} className={showRubros || isIncome ? 'has-type' : ''}>
                    <Input value={line.description} onChange={(e) => setLine(index, { description: e.target.value })} placeholder="Descripción" aria-label="Descripción" />
                    {showRubros || isIncome ? (
                      <Select value={line.rubro || lineTypes[0]} onChange={(e) => setLine(index, { rubro: e.target.value })} aria-label={isIncome ? 'Tipo' : 'Rubro'}>
                        {lineTypes.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    ) : null}
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      value={String(line.amount)}
                      onChange={(e) => setLine(index, { amount: Number(e.target.value) })}
                      aria-label="Monto"
                      className="num"
                    />
                    <IconButton icon="trash" label="Quitar línea" onClick={() => setLines((list) => list.filter((_, i) => i !== index))} />
                  </li>
                ))}
              </ul>
            ) : null}
            <button
              type="button"
              className="link-btn"
              onClick={() => setLines((list) => [...list, { description: '', quantity: 1, amount: 0, rubro: isIncome ? 'Ingreso' : showRubros ? 'Abarrotes' : '' }])}
            >
              <Icon name="plus" size={14} /> Agregar línea
            </button>
            {isIncome ? <p className="small muted">Los descuentos (AFP, ONP, renta) van en negativo.</p> : null}
          </div>
        ) : null}

        <Field label="Nota (opcional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {editing.docId ? <DocViewer docId={editing.docId} /> : null}
        {message ? (
          <p className="gate-error" role="alert">
            {message}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
