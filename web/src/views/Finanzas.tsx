import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { correo, finanzas, fotos, platform } from '../api'
import { Brand } from '../components/brand'
import { Button, EmptyState, Field, Icon, IconButton, Input, Modal, Select } from '../components/ui'
import { soles } from '../lib/format'
import { compressImageFile } from '../lib/image'
import { fileToDataUrl, readPdf } from '../lib/pdf'
import { entryForFinanzas, inboxMailDocument, takeInboxMailForFinanzas, takeInboxPhotoForFinanzas } from '../lib/shared'
import { PendingPhotosLink } from '../components/PhotoInbox'
import type { FinDraft, FinEntry, FinKind, FinLine, FinState } from '../types'
import { FinanzasPanel, RankBars, shift } from './FinanzasPanel'
import '../finanzas.css'

type Tab = 'resumen' | 'ingresos' | 'gastos' | 'inversiones'
const TABS: { id: Tab; label: string }[] = [
  { id: 'resumen', label: 'Panel' },
  { id: 'ingresos', label: 'Ingresos' },
  { id: 'gastos', label: 'Gastos' },
  { id: 'inversiones', label: 'Inversiones' },
]
const KIND_OF: Record<Exclude<Tab, 'resumen'>, FinKind> = { ingresos: 'ingreso', gastos: 'gasto', inversiones: 'inversion' }

const readTab = (): Tab => {
  const hash = window.location.hash.replace(/^#\/?/, '') as Tab
  return TABS.some((t) => t.id === hash) ? hash : 'resumen'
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

export function Finanzas() {
  const [tab, setTab] = useState<Tab>(readTab)
  // Llegó desde un correo que se anotó solo: se abre ese movimiento, en su mes.
  const [wanted] = useState(() => entryForFinanzas())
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
  useEffect(() => {
    const onHash = () => setTab(readTab())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    document.title = 'Mis finanzas · Juntay'
  }, [])

  const go = (next: Tab) => {
    setTab(next)
    window.location.hash = `#/${next}`
  }

  /** Foto o PDF → lectura → borrador para revisar. */
  const scan = async (kind: 'ingreso' | 'gasto', file: File) => {
    setScanning(true)
    setError(null)
    try {
      let body: { kind: 'ingreso' | 'gasto'; file: string; text?: string; image?: string }
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        if (file.size > 8 * 1024 * 1024) throw new Error('El PDF pesa más de 8 MB')
        const [data, read] = await Promise.all([fileToDataUrl(file), readPdf(file)])
        body = { kind, file: data.replace(/^data:[^;]*;/, 'data:application/pdf;'), text: read.text, image: read.image || undefined }
      } else {
        // Comprimida pero legible: el OCR necesita ver las letras chicas de la boleta.
        const image = await compressImageFile(file, 1800, 0.85).catch(() => {
          throw new Error('No se pudo abrir esa imagen. Usa una foto JPG o PNG.')
        })
        body = { kind, file: image }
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

  // Llegó desde la bandeja de fotos o desde un correo reenviado: se lee y se abre para revisar.
  const tookInbox = useRef(false)
  useEffect(() => {
    if (tookInbox.current) return
    tookInbox.current = true
    const mailId = takeInboxMailForFinanzas()
    if (mailId) return void scanMail(mailId)
    takeInboxPhotoForFinanzas()
      .then((taken) => {
        if (!taken) return
        inboxPhoto.current = taken.id
        void scan('gasto', taken.file)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo abrir la foto'))
    // Solo al abrir la página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const entries = state?.entries ?? []
  const byKind = (kind: FinKind) => entries.filter((e) => e.kind === kind)
  const openEntry = (entry: FinEntry) => setEditing({ kind: entry.kind, entry, draft: null, docId: entry.doc_id, source: entry.source, warning: '' })

  const openedWanted = useRef(false)
  useEffect(() => {
    if (!wanted || openedWanted.current || !state || state.month !== wanted.month) return
    openedWanted.current = true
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
    <div className="portal fin">
      <header className="portal-top">
        <a href="/" className="brand-link" title="Volver a Juntay">
          <Brand subtitle="Mis finanzas" />
        </a>
        <div className="portal-user">
          <PendingPhotosLink className="btn btn-ghost btn-sm" />
          <a className="btn btn-ghost btn-sm" href="/#/eventos">
            <Icon name="users" size={16} /> Mis eventos
          </a>
          <Button variant="ghost" size="sm" onClick={() => void platform.logout().finally(() => (window.location.href = '/'))}>
            Salir
          </Button>
        </div>
      </header>

      <main className="portal-main stack">
        <div className="page-head">
          <div>
            <h1>Mis finanzas</h1>
            <p className="muted">Sube tus boletas y Juntay llena las líneas. Revisa y guarda.</p>
          </div>
          {tab !== 'inversiones' ? (
            <MonthPicker value={month} onChange={setMonth} />
          ) : null}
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
        {state && !state.ai && tab !== 'resumen' && tab !== 'inversiones' ? (
          <p className="fin-note small muted">
            <Icon name="info" size={15} /> La lectura automática es gratuita y a veces se equivoca: revisa las líneas antes de guardar.
          </p>
        ) : null}

        {!state ? (
          <div className="splash-inline">
            <span className="spinner" />
          </div>
        ) : tab === 'resumen' ? (
          <FinanzasPanel month={month} onGo={go} />
        ) : tab === 'inversiones' ? (
          <Investments entries={byKind('inversion')} onAdd={() => setEditing({ kind: 'inversion', entry: null, draft: null, docId: null, source: 'manual', warning: '' })} onOpen={(entry) => setEditing({ kind: 'inversion', entry, draft: null, docId: entry.doc_id, source: entry.source, warning: '' })} />
        ) : (
          <Movements
            kind={KIND_OF[tab]}
            entries={byKind(KIND_OF[tab])}
            scanning={scanning}
            onScan={(file) => void scan(KIND_OF[tab] as 'ingreso' | 'gasto', file)}
            onAdd={() => setEditing({ kind: KIND_OF[tab], entry: null, draft: null, docId: null, source: 'manual', warning: '' })}
            onOpen={openEntry}
            otherMonths={state.unreviewed.filter((u) => u.kind === KIND_OF[tab] && u.month !== month).map((u) => u.month)}
            onMonth={setMonth}
            onConfirm={confirmAll}
          />
        )}
      </main>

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
          onSaved={(saved) => {
            if (inboxPhoto.current) void fotos.mark(inboxPhoto.current, { finanzas: true }).catch(() => {})
            if (inboxMail.current) void correo.mark(inboxMail.current, saved?.id).catch(() => {})
            // Ese pago ya estaba anotado por la otra vía (la boleta o el aviso del banco): quedó uno solo.
            setNotice(saved?.merged ? 'Este pago ya estaba anotado: se unieron y quedó uno solo.' : null)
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
  entries,
  scanning,
  onScan,
  onAdd,
  onOpen,
  otherMonths,
  onMonth,
  onConfirm,
}: {
  kind: FinKind
  entries: FinEntry[]
  scanning: boolean
  onScan: (file: File) => void
  onAdd: () => void
  onOpen: (entry: FinEntry) => void
  /** Otros meses con movimientos de este tipo anotados solos, sin confirmar. */
  otherMonths: string[]
  onMonth: (month: string) => void
  onConfirm: (ids: number[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const isIncome = kind === 'ingreso'
  const unreviewed = entries.filter((e) => !e.reviewed)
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
      {entries.length === 0 ? (
        <EmptyState
          icon={isIncome ? 'download' : 'upload'}
          title={isIncome ? 'Sin ingresos este mes' : 'Sin gastos este mes'}
          hint={isIncome ? 'Sube tu boleta de pago: se llenan el neto y cada concepto.' : 'Sube la boleta del súper: cada producto queda con su rubro.'}
        />
      ) : isIncome ? (
        <EntryTable entries={entries} isIncome onOpen={onOpen} />
      ) : (
        <ExpenseViews entries={entries} onOpen={onOpen} />
      )}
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
                <td>
                  <strong>{title}</strong>
                  {entry.has_doc ? <Icon name="clipboard" size={13} /> : null}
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
                <td>{entry.category}</td>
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

/** Gastos del mes: resumen por tipo de producto y dos vistas, por boleta o producto por producto. */
function ExpenseViews({ entries, onOpen }: { entries: FinEntry[]; onOpen: (entry: FinEntry) => void }) {
  const [view, setView] = useState<'boletas' | 'productos'>('boletas')
  const [tipo, setTipo] = useState<string | null>(null)
  const items = useMemo(() => itemsOf(entries), [entries])
  const groups = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const item of items) map.set(item.tipo, [...(map.get(item.tipo) || []), item])
    return [...map]
      .map(([name, list]) => ({ name, list: [...list].sort((a, b) => b.amount - a.amount), total: sum(list.map((i) => i.amount)) }))
      .sort((a, b) => b.total - a.total)
  }, [items])
  const total = sum(entries.map((e) => e.amount))
  const rows = groups.filter((g) => g.total > 0).map((g) => [g.name, g.total] as [string, number])
  // Al elegir un tipo en el resumen se ve qué productos lo forman.
  const pick = (name: string) => {
    const next = tipo === name ? null : name
    setTipo(next)
    if (next) setView('productos')
  }
  const shown = tipo ? groups.filter((g) => g.name === tipo) : groups

  return (
    <>
      <RankBars title="En qué se fue este mes" hint="Por tipo de producto. Toca uno para ver qué compraste." rows={rows} active={tipo} onPick={pick} limit={6} />
      <div className="fin-view-bar">
        <div className="segmented" role="tablist" aria-label="Cómo ver los gastos">
          <button role="tab" aria-selected={view === 'boletas'} className={view === 'boletas' ? 'is-active' : ''} onClick={() => { setView('boletas'); setTipo(null) }}>
            Por boleta
          </button>
          <button role="tab" aria-selected={view === 'productos'} className={view === 'productos' ? 'is-active' : ''} onClick={() => setView('productos')}>
            Por producto
          </button>
        </div>
        {tipo ? (
          <button type="button" className="link-btn" onClick={() => setTipo(null)}>
            Ver todos los tipos
          </button>
        ) : null}
      </div>
      {view === 'boletas' ? (
        <EntryTable entries={entries} onOpen={onOpen} />
      ) : (
        <div className="stack fin-groups">
          {shown.map((group) => (
            <section key={group.name} className="card table-card">
              <header className="fin-group-head">
                <h2 className="section-title">{group.name}</h2>
                <span className="fin-group-total">
                  <strong>{soles(group.total)}</strong>
                  <span className="small muted">{total > 0 ? `${Math.round((group.total / total) * 100)}% del mes` : ''}</span>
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
            <span>{tipo ? `Total de ${tipo.toLowerCase()}` : 'Total del mes'}</span>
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
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (open && !doc) finanzas.doc(docId).then(setDoc).catch(() => setOpen(false))
  }, [open, doc, docId])
  const pdfUrl = useMemo(() => {
    if (!doc || doc.mime !== 'application/pdf') return ''
    const bytes = Uint8Array.from(atob(doc.data.split(',')[1] || ''), (c) => c.charCodeAt(0))
    return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  }, [doc])
  useEffect(() => () => (pdfUrl ? URL.revokeObjectURL(pdfUrl) : undefined), [pdfUrl])
  if (!open) {
    return (
      <button type="button" className="link-btn" onClick={() => setOpen(true)}>
        <Icon name="clipboard" size={14} /> Ver la boleta original
      </button>
    )
  }
  if (!doc) return <span className="spinner" />
  return doc.mime === 'application/pdf' ? (
    <a className="link-btn" href={pdfUrl} target="_blank" rel="noreferrer">
      Abrir el PDF en otra pestaña
    </a>
  ) : (
    <img src={doc.data} alt="Boleta original" className="fin-doc" />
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
  /** saved: el movimiento creado (merged: se unió con uno que ya estaba). Sin valor al editar o borrar. */
  onSaved: (saved?: { id: number; merged: boolean }) => void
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
