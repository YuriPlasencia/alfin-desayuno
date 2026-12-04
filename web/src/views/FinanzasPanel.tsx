import { CategoryArt, MerchantArt, categoryColor, type ArtKind } from '../components/CategoryArt'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { finanzas } from '../api'
import { Button, EmptyState, Icon, Input } from '../components/ui'
import { soles } from '../lib/format'
import { useLiveTopic } from '../lib/realtime'
import type { FinEntry } from '../types'

/*
 * Dashboard interactivo de finanzas:
 * - Filtros cruzados combinables: mes/día en el gráfico, categoría, comercio/destino, cuenta/tarjeta, rubro y búsqueda.
 * - Gráfico diario interactivo (cuando se mira 1 mes) y mensual agrupado clicable (3, 6 o 12 meses).
 * - Explorador agrupado por destino/comercio con acordeón desplegable y ordenamiento en vivo.
 */

type Period = 1 | 3 | 6 | 12
const PERIODS: { months: Period; label: string }[] = [
  { months: 1, label: 'Este mes' },
  { months: 3, label: '3 meses' },
  { months: 6, label: '6 meses' },
  { months: 12, label: '12 meses' },
]
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** Mes AAAA-MM desplazado n meses (n negativo = hacia atrás). */
export function shift(month: string, n: number) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`
const shortDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const round = (n: number) => Math.round(n * 100) / 100

/** Una línea de boleta con el comercio y la fecha de su boleta. */
type Line = { entryId: number; date: string; brand: string; category: string; description: string; amount: number; rubro: string }

function totalsWithCount(rows: [string, number][]): [string, number, number][] {
  const sums = new Map<string, number>()
  const counts = new Map<string, number>()
  for (const [key, value] of rows) {
    sums.set(key, (sums.get(key) || 0) + value)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return [...sums]
    .map(([k, v]) => [k, round(v), counts.get(k) || 0] as [string, number, number])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
}

// ---------- piezas compartidas ----------

/** Barras horizontales interactivas: cada fila muestra monto, conteo opcional, % y filtra al tocarla. */
export function RankBars({
  title,
  hint,
  rows,
  counts,
  active,
  onPick,
  limit = 7,
  art,
  shops,
  colored = false,
}: {
  title: string
  hint?: string
  rows: [string, number][]
  counts?: Record<string, number>
  active?: string | null
  onPick?: (key: string) => void
  limit?: number
  art?: ArtKind
  shops?: Record<string, string>
  colored?: boolean
}) {
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  const total = rows.reduce((a, [, v]) => a + v, 0)
  const max = rows[0][1]
  const shown = all ? rows : rows.slice(0, limit)
  return (
    <section className="card fin-panel-card">
      <header className="fin-panel-head">
        <h2 className="section-title">{title}</h2>
        {hint ? <span className="small muted">{hint}</span> : null}
      </header>
      <ul className="fin-rank">
        {shown.map(([label, value]) => {
          const share = total ? (value / total) * 100 : 0
          const count = counts?.[label]
          const tip = `${label}: ${soles(value)}${count ? ` (${count} ${count === 1 ? 'operación' : 'operaciones'})` : ''} · ${share.toFixed(1)}%`
          const barColor = colored ? categoryColor(label) : undefined
          const body = (
            <>
              <span className={`fin-rank-label ${art || shops ? 'has-art' : ''}`}>
                {art ? <CategoryArt name={label} kind={art} size={26} /> : null}
                {shops ? <MerchantArt name={label} category={shops[label] || 'Otros'} size={28} /> : null}
                <span className="fin-rank-title">
                  <span>{label}</span>
                  {count && count > 1 ? <small className="muted">{count} oper.</small> : null}
                </span>
              </span>
              <span className="fin-rank-track" aria-hidden="true">
                <i style={{ width: `${Math.max(3, (value / max) * 100)}%`, background: barColor }} />
              </span>
              <span className="fin-rank-value">
                <strong>{soles(value)}</strong>
                <span className="muted">{share.toFixed(0)}%</span>
              </span>
            </>
          )
          return (
            <li key={label}>
              {onPick ? (
                <button type="button" className={`fin-rank-row ${active === label ? 'is-active' : ''}`} title={tip} aria-pressed={active === label} onClick={() => onPick(label)}>
                  {body}
                </button>
              ) : (
                <div className="fin-rank-row" title={tip}>
                  {body}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {rows.length > limit ? (
        <button type="button" className="link-btn" onClick={() => setAll(!all)}>
          {all ? 'Ver menos' : `Ver los ${rows.length}`}
        </button>
      ) : null}
    </section>
  )
}

/** Barra vertical con solo el extremo de arriba redondeado (la base queda pegada al eje). */
function barPath(x: number, top: number, w: number, h: number) {
  const height = Math.max(1, h)
  const r = Math.min(4, w / 2, height)
  const bottom = top + height
  return `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${bottom} Z`
}

function niceScale(maxVal: number) {
  const max = Math.max(1, maxVal)
  const magnitude = 10 ** Math.floor(Math.log10(max / 4))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => Math.ceil(max / s) <= 4) ?? magnitude * 10
  const lines = Math.max(1, Math.ceil(max / step))
  return { step, lines, top: step * lines }
}

const shortAxis = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('es-PE', { maximumFractionDigits: 1 })}k` : String(Math.round(v)))

/** Ritmo diario interactivo de un mes: tocar una barra filtra los movimientos de ese día. */
export function DailyPulse({
  month,
  entries,
  activeDate,
  onPickDate,
}: {
  month: string
  entries: FinEntry[]
  activeDate?: string | null
  onPickDate?: (date: string) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const daysInMonth = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    return new Date(Date.UTC(y, m, 0)).getUTCDate()
  }, [month])

  const daily = useMemo(() => {
    const byDay = new Map<string, { total: number; count: number }>()
    for (const e of entries) {
      if (!e.date.startsWith(month)) continue
      const prev = byDay.get(e.date) || { total: 0, count: 0 }
      prev.total = round(prev.total + e.amount)
      prev.count += 1
      byDay.set(e.date, prev)
    }
    return Array.from({ length: daysInMonth }, (_, idx) => {
      const dayNum = String(idx + 1).padStart(2, '0')
      const date = `${month}-${dayNum}`
      const hit = byDay.get(date)
      return { dayNum, date, total: hit?.total || 0, count: hit?.count || 0 }
    })
  }, [entries, month, daysInMonth])

  const activeDays = daily.filter((d) => d.total > 0)
  if (!activeDays.length) return null

  const maxDay = Math.max(1, ...daily.map((d) => d.total))
  const avgActive = round(activeDays.reduce((a, d) => a + d.total, 0) / activeDays.length)
  const { step, lines, top } = niceScale(maxDay)
  const W = width
  const H = 196
  const left = W < 420 ? 40 : 50
  const bottom = 26
  const plotH = H - bottom - 10
  const slot = (W - left - 6) / daily.length
  const barW = Math.max(4, Math.min(18, slot - (W < 480 ? 2 : 4)))
  const y = (v: number) => 10 + plotH - (v / top) * plotH
  const h = hover !== null ? daily[hover] : null

  return (
    <section className="card fin-panel-card">
      <header className="fin-panel-head">
        <div>
          <h2 className="section-title">Actividad día por día</h2>
          <span className="small muted">{onPickDate ? 'Toca una barra para ver solo ese día' : 'Distribución diaria del mes'}</span>
        </div>
        <span className="fin-legend">
          <span>
            <i className="fin-swatch is-out" /> Día con movimiento ({activeDays.length})
          </span>
          <span className="muted">Prom. día activo: {soles(avgActive)}</span>
        </span>
      </header>
      <div className="fin-trend" ref={box} onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Movimientos por día de ${month}`}>
          {Array.from({ length: lines + 1 }, (_, i) => i).map((i) => {
            const v = step * i
            return (
              <g key={i}>
                <line x1={left} x2={W} y1={y(v)} y2={y(v)} className={i === 0 ? 'fin-axis' : 'fin-grid'} />
                <text x={left - 6} y={y(v) + 4} textAnchor="end" className="fin-tick">
                  {shortAxis(v)}
                </text>
              </g>
            )
          })}
          {avgActive > 0 && avgActive < top ? (
            <line x1={left} x2={W} y1={y(avgActive)} y2={y(avgActive)} className="fin-avg-line" strokeDasharray="4 4" />
          ) : null}
          {daily.map((d, i) => {
            const cx = left + slot * i + slot / 2
            const selected = activeDate === d.date
            const dimmed = Boolean(activeDate && !selected)
            const showLabel = i === 0 || (i + 1) % 5 === 0 || i === daily.length - 1
            return (
              <g key={d.date} className={onPickDate && d.total > 0 ? 'is-interactive' : undefined}>
                {hover === i || selected ? <rect x={left + slot * i + 1} y={6} width={Math.max(2, slot - 2)} height={plotH + 6} className={selected ? 'fin-selected-band' : 'fin-hover-band'} rx={4} /> : null}
                {d.total > 0 ? (
                  <path
                    d={barPath(cx - barW / 2, y(d.total), barW, y(0) - y(d.total))}
                    className={`fin-bar-out ${selected ? 'is-selected' : ''} ${dimmed ? 'is-dimmed' : ''}`}
                  />
                ) : null}
                {showLabel ? (
                  <text x={cx} y={H - 8} textAnchor="middle" className="fin-tick">
                    {d.dayNum}
                  </text>
                ) : null}
                <rect
                  x={left + slot * i}
                  y={0}
                  width={slot}
                  height={H}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onClick={() => d.total > 0 && onPickDate?.(d.date)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && d.total > 0 && onPickDate) {
                      e.preventDefault()
                      onPickDate(d.date)
                    }
                  }}
                  tabIndex={d.total > 0 ? 0 : -1}
                  aria-label={`${d.dayNum}/${month.slice(5, 7)}: ${soles(d.total)} (${d.count} operaciones)`}
                />
              </g>
            )
          })}
        </svg>
        {h && (h.total > 0 || activeDate === h.date) ? (
          <div className="fin-tooltip" style={{ left: `${Math.min(88, Math.max(12, ((left + slot * (hover! + 0.5)) / W) * 100))}%` }} role="status">
            <strong>
              {h.dayNum}/{month.slice(5, 7)}
            </strong>
            <span>{soles(h.total)}</span>
            <span className="muted">
              {h.count} {h.count === 1 ? 'operación' : 'operaciones'}
            </span>
          </div>
        ) : null}
      </div>
    </section>
  )
}

/** Ingresos y gastos por mes: tocar un mes filtra el dashboard a ese mes. */
function Trend({
  months,
  entries,
  activeMonth,
  onPickMonth,
}: {
  months: string[]
  entries: FinEntry[]
  activeMonth?: string | null
  onPickMonth?: (month: string) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const data = months.map((month) => {
    const of = (kind: string) => round(entries.filter((e) => e.kind === kind && e.date.startsWith(month)).reduce((a, e) => a + e.amount, 0))
    return { month, ingresos: of('ingreso'), gastos: of('gasto') }
  })
  const max = Math.max(1, ...data.flatMap((d) => [d.ingresos, d.gastos]))
  const { step, lines, top } = niceScale(max)
  const W = width
  const H = 220
  const left = W < 420 ? 44 : 56
  const bottom = 26
  const plotH = H - bottom - 10
  const slot = (W - left) / data.length
  const barW = Math.min(26, (slot - 14) / 2)
  const y = (v: number) => 10 + plotH - (v / top) * plotH
  const h = hover !== null ? data[hover] : null

  return (
    <section className="card fin-panel-card">
      <header className="fin-panel-head">
        <div>
          <h2 className="section-title">Ingresos y gastos por mes</h2>
          {onPickMonth ? <span className="small muted">Toca un mes para filtrar el panel</span> : null}
        </div>
        <span className="fin-legend">
          <span>
            <i className="fin-swatch is-in" /> Ingresos
          </span>
          <span>
            <i className="fin-swatch is-out" /> Gastos
          </span>
        </span>
      </header>
      <div className="fin-trend" ref={box} onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Ingresos y gastos de ${data.length} meses`}>
          {Array.from({ length: lines + 1 }, (_, i) => i).map((i) => {
            const v = step * i
            return (
              <g key={i}>
                <line x1={left} x2={W} y1={y(v)} y2={y(v)} className={i === 0 ? 'fin-axis' : 'fin-grid'} />
                <text x={left - 8} y={y(v) + 4} textAnchor="end" className="fin-tick">
                  {shortAxis(v)}
                </text>
              </g>
            )
          })}
          {data.map((d, i) => {
            const x = left + slot * i + slot / 2
            const selected = activeMonth === d.month
            const dimmed = Boolean(activeMonth && !selected)
            return (
              <g key={d.month} className={onPickMonth ? 'is-interactive' : undefined}>
                {hover === i || selected ? <rect x={left + slot * i + 2} y={6} width={slot - 4} height={plotH + 6} className={selected ? 'fin-selected-band' : 'fin-hover-band'} rx={6} /> : null}
                {d.ingresos > 0 ? <path d={barPath(x - barW - 1, y(d.ingresos), barW, y(0) - y(d.ingresos))} className={`fin-bar-in ${dimmed ? 'is-dimmed' : ''}`} /> : null}
                {d.gastos > 0 ? <path d={barPath(x + 1, y(d.gastos), barW, y(0) - y(d.gastos))} className={`fin-bar-out ${dimmed ? 'is-dimmed' : ''}`} /> : null}
                <text x={x} y={H - 8} textAnchor="middle" className="fin-tick">
                  {monthLabel(d.month)}
                </text>
                <rect
                  x={left + slot * i}
                  y={0}
                  width={slot}
                  height={H}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onFocus={() => setHover(i)}
                  onClick={() => onPickMonth?.(d.month)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && onPickMonth) {
                      e.preventDefault()
                      onPickMonth(d.month)
                    }
                  }}
                  tabIndex={0}
                  aria-label={`${monthLabel(d.month)}: ingresos ${soles(d.ingresos)}, gastos ${soles(d.gastos)}`}
                />
              </g>
            )
          })}
        </svg>
        {h ? (
          <div className="fin-tooltip" style={{ left: `${Math.min(86, Math.max(14, ((left + slot * (hover! + 0.5)) / W) * 100))}%` }} role="status">
            <strong>{monthLabel(h.month)}</strong>
            <span>
              <i className="fin-swatch is-in" /> Ingresos {soles(h.ingresos)}
            </span>
            <span>
              <i className="fin-swatch is-out" /> Gastos {soles(h.gastos)}
            </span>
            <span className="muted">Queda {soles(h.ingresos - h.gastos)}</span>
          </div>
        ) : null}
      </div>
    </section>
  )
}

export type DestSort = 'monto' | 'frecuencia' | 'reciente'

/**
 * Explorador interactivo agrupado por destino o comercio: en lugar de repetir 12 filas idénticas
 * («Transferencia interbancaria…»), agrupa cada destino con su conteo, barra de peso y acordeón
 * desplegable para inspeccionar o editar cada operación individual.
 */
export function GroupedDestinations({
  entries,
  onOpen,
  activeBrand,
  onFilterBrand,
}: {
  entries: FinEntry[]
  onOpen?: (entry: FinEntry) => void
  activeBrand?: string | null
  onFilterBrand?: (brand: string) => void
}) {
  const [sortBy, setSortBy] = useState<DestSort>('monto')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const groups = useMemo(() => {
    const map = new Map<string, FinEntry[]>()
    for (const entry of entries) {
      const key = entry.brand || entry.merchant || entry.concept || 'Sin destino'
      const prev = map.get(key) || []
      prev.push(entry)
      map.set(key, prev)
    }
    const list = [...map].map(([name, items]) => {
      const sortedItems = [...items].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      const total = round(items.reduce((acc, e) => acc + e.amount, 0))
      const category = items[0]?.category || 'Otros'
      const latest = sortedItems[0]?.date || ''
      const oldest = sortedItems[sortedItems.length - 1]?.date || ''
      const accounts = [...new Set(items.map((i) => i.account).filter(Boolean))]
      const unreviewed = items.filter((i) => !i.reviewed).length
      return { name, items: sortedItems, total, count: items.length, category, latest, oldest, accounts, unreviewed }
    })
    return list.sort((a, b) =>
      sortBy === 'frecuencia'
        ? b.count - a.count || b.total - a.total
        : sortBy === 'reciente'
          ? b.latest.localeCompare(a.latest) || b.total - a.total
          : b.total - a.total,
    )
  }, [entries, sortBy])

  const grandTotal = useMemo(() => round(entries.reduce((a, e) => a + e.amount, 0)), [entries])
  const allOpen = groups.length > 0 && groups.every((g) => expanded[g.name])

  const toggleOne = (name: string) => setExpanded((prev) => ({ ...prev, [name]: !prev[name] }))
  const toggleAll = () => {
    if (allOpen) setExpanded({})
    else setExpanded(Object.fromEntries(groups.map((g) => [g.name, true])))
  }

  if (!groups.length) return null

  return (
    <div className="stack fin-grouped-wrap">
      <div className="fin-explorer-bar">
        <div className="segmented" role="group" aria-label="Ordenar destinos">
          <button type="button" className={sortBy === 'monto' ? 'is-active' : ''} onClick={() => setSortBy('monto')}>
            Mayor monto
          </button>
          <button type="button" className={sortBy === 'frecuencia' ? 'is-active' : ''} onClick={() => setSortBy('frecuencia')}>
            Más frecuentes
          </button>
          <button type="button" className={sortBy === 'reciente' ? 'is-active' : ''} onClick={() => setSortBy('reciente')}>
            Más recientes
          </button>
        </div>
        <Button variant="ghost" size="sm" onClick={toggleAll}>
          {allOpen ? 'Contraer todos' : 'Desplegar todos'}
        </Button>
      </div>

      <ul className="fin-dest-list">
        {groups.map((g) => {
          const isOpen = Boolean(expanded[g.name]) || groups.length === 1
          const share = grandTotal > 0 ? (g.total / grandTotal) * 100 : 0
          const dateSpan = g.count > 1 && g.oldest !== g.latest ? `${shortDay(g.oldest)} – ${shortDay(g.latest)}` : shortDay(g.latest)
          return (
            <li key={g.name} className={`card fin-dest-card ${isOpen ? 'is-open' : ''} ${activeBrand === g.name ? 'is-filtered' : ''}`}>
              <div className="fin-dest-head">
                <button type="button" className="fin-dest-toggle" aria-expanded={isOpen} onClick={() => toggleOne(g.name)}>
                  <MerchantArt name={g.name} category={g.category} size={40} />
                  <span className="fin-dest-info">
                    <span className="fin-dest-title-row">
                      <strong>{g.name}</strong>
                      <span className="badge tone-neutral">
                        {g.count} {g.count === 1 ? 'operación' : 'operaciones'}
                      </span>
                      {g.unreviewed > 0 ? <span className="badge tone-warning">{g.unreviewed} sin revisar</span> : null}
                    </span>
                    <span className="small muted">
                      {g.category} · {dateSpan}
                      {g.accounts.length ? ` · Desde ${g.accounts.slice(0, 2).join(', ')}` : ''}
                    </span>
                    <span className="fin-dest-bar" aria-hidden="true">
                      <i style={{ width: `${Math.max(3, share)}%`, background: categoryColor(g.category) }} />
                    </span>
                  </span>
                  <span className="fin-dest-sum">
                    <strong>{soles(g.total)}</strong>
                    <span className="small muted">{Math.round(share)}% del total</span>
                  </span>
                  <Icon name="chevronDown" size={17} className="fin-dest-caret" />
                </button>
                {onFilterBrand && groups.length > 1 ? (
                  <button
                    type="button"
                    className={`icon-btn fin-dest-pin ${activeBrand === g.name ? 'is-active' : ''}`}
                    title={activeBrand === g.name ? 'Quitar filtro de este destino' : 'Filtrar todo el dashboard por este destino'}
                    aria-label={activeBrand === g.name ? 'Quitar filtro' : `Filtrar por ${g.name}`}
                    onClick={() => onFilterBrand(g.name)}
                  >
                    <Icon name="target" size={16} />
                  </button>
                ) : null}
              </div>

              {isOpen ? (
                <div className="fin-dest-body">
                  <table className="data-table fin-table fin-dest-subtable">
                    <tbody>
                      {g.items.map((item) => {
                        const cleanConcept = item.concept && item.concept.toLowerCase() !== g.name.toLowerCase() ? item.concept : item.category
                        return (
                          <tr key={item.id} onClick={onOpen ? () => onOpen(item) : undefined} className={onOpen ? 'is-clickable' : undefined}>
                            <td className="nowrap">{shortDay(item.date)}</td>
                            <td>
                              <span>{cleanConcept}</span>
                              {item.has_doc ? <Icon name="clipboard" size={13} /> : null}
                              {item.from_mail ? <Icon name="mail" size={13} /> : null}
                              {!item.reviewed ? <span className="badge tone-warning fin-row-badge">Sin revisar</span> : null}
                            </td>
                            <td className="small muted">{item.account || ''}</td>
                            <td className="num">{soles(item.amount)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

// ---------- panel completo ----------

export function FinanzasPanel({
  month,
  onGo,
  onOpen,
}: {
  month: string
  onGo: (tab: 'ingresos' | 'gastos' | 'inversiones') => void
  onOpen?: (entry: FinEntry) => void
}) {
  const [period, setPeriod] = useState<Period>(1)
  const [entries, setEntries] = useState<FinEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [brand, setBrand] = useState<string | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [account, setAccount] = useState<string | null>(null)
  const [rubro, setRubro] = useState<string | null>(null)
  const [pickedDate, setPickedDate] = useState<string | null>(null)
  const [pickedMonth, setPickedMonth] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [explorerMode, setExplorerMode] = useState<'agrupado' | 'detalle'>('agrupado')
  const [detailSort, setDetailSort] = useState<'fecha' | 'monto'>('monto')

  const months = useMemo(() => Array.from({ length: period }, (_, i) => shift(month, i - period + 1)), [month, period])
  useEffect(() => {
    setPickedDate(null)
    setPickedMonth(null)
  }, [month, period])

  const loadRange = useCallback(() => {
    finanzas
      .range(months[0], months[months.length - 1])
      .then((state) => {
        setEntries(state.entries)
        setError(null)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'No se pudo cargar'))
  }, [months])
  useEffect(() => {
    setEntries(null)
    loadRange()
  }, [loadRange])
  useLiveTopic(['finanzas'], loadRange)

  const view = useMemo(() => {
    const list = entries ?? []
    const inTime = (date: string) => (!pickedDate || date === pickedDate) && (!pickedMonth || date.startsWith(pickedMonth))
    const allGastos = list.filter((e) => e.kind === 'gasto')
    const ingresos = list.filter((e) => e.kind === 'ingreso' && inTime(e.date))
    const inversiones = list.filter((e) => e.kind === 'inversion')

    const q = fold(query.trim())
    const matchesEntryText = (e: FinEntry) =>
      !q ||
      fold(`${e.brand} ${e.merchant} ${e.concept} ${e.category} ${e.account} ${e.note}`).includes(q) ||
      e.lines.some((l) => fold(l.description).includes(q))

    // Gastos filtrados por todos los ejes activos
    const selEntries = allGastos.filter(
      (e) =>
        inTime(e.date) &&
        (!brand || e.brand === brand) &&
        (!category || e.category === category) &&
        (!account || (e.account || 'Sin indicar') === account) &&
        (!rubro || e.lines.some((l) => (l.rubro || 'Otros') === rubro)) &&
        matchesEntryText(e),
    )

    // Para cada gráfico de barras se filtra por los DEMÁS ejes, de modo que puedas cambiar de opción sin que desaparezcan las otras barras
    const forBrand = allGastos.filter((e) => inTime(e.date) && (!category || e.category === category) && (!account || (e.account || 'Sin indicar') === account) && matchesEntryText(e))
    const forCategory = allGastos.filter((e) => inTime(e.date) && (!brand || e.brand === brand) && (!account || (e.account || 'Sin indicar') === account) && matchesEntryText(e))
    const forAccount = allGastos.filter((e) => inTime(e.date) && (!brand || e.brand === brand) && (!category || e.category === category) && matchesEntryText(e))
    const forChart = allGastos.filter((e) => (!brand || e.brand === brand) && (!category || e.category === category) && (!account || (e.account || 'Sin indicar') === account) && matchesEntryText(e))

    const brandTriples = totalsWithCount(forBrand.map((e) => [e.brand, e.amount]))
    const brandRows = brandTriples.map(([k, v]) => [k, v] as [string, number])
    const brandCounts = Object.fromEntries(brandTriples.map(([k, , c]) => [k, c]))

    const catTriples = totalsWithCount(forCategory.map((e) => [e.category, e.amount]))
    const categoryRows = catTriples.map(([k, v]) => [k, v] as [string, number])
    const categoryCounts = Object.fromEntries(catTriples.map(([k, , c]) => [k, c]))

    const hasAccounts = forAccount.some((e) => e.account)
    const accTriples = hasAccounts ? totalsWithCount(forAccount.map((e) => [e.account || 'Sin indicar', e.amount])) : []
    const accountRows = accTriples.map(([k, v]) => [k, v] as [string, number])
    const accountCounts = Object.fromEntries(accTriples.map(([k, , c]) => [k, c]))

    const lines: Line[] = selEntries.flatMap((e) =>
      e.lines.map((l) => ({ entryId: e.id, date: e.date, brand: e.brand, category: e.category, description: l.description, amount: l.amount, rubro: l.rubro || 'Otros' })),
    )
    const rubroTriples = totalsWithCount(
      allGastos
        .filter((e) => inTime(e.date) && (!brand || e.brand === brand) && e.category === 'Supermercado')
        .flatMap((e) => e.lines.map((l) => [l.rubro || 'Otros', l.amount] as [string, number])),
    )
    const rubroRows = rubroTriples.map(([k, v]) => [k, v] as [string, number])

    // El tipo de gasto que más pesa en cada comercio: da el color de sus iniciales.
    const brandCategory: Record<string, string> = {}
    const heaviest: Record<string, number> = {}
    const byShop = new Map<string, Map<string, number>>()
    for (const e of allGastos) {
      const sums = byShop.get(e.brand) || new Map<string, number>()
      sums.set(e.category, (sums.get(e.category) || 0) + e.amount)
      byShop.set(e.brand, sums)
    }
    for (const [shop, sums] of byShop) {
      for (const [cat, total] of sums) {
        if (total > (heaviest[shop] ?? -1)) {
          heaviest[shop] = total
          brandCategory[shop] = cat
        }
      }
    }

    const gastosTotal = round(selEntries.reduce((a, e) => a + e.amount, 0))
    const ingresosTotal = round(ingresos.reduce((a, e) => a + e.amount, 0))
    const avgTicket = selEntries.length ? round(gastosTotal / selEntries.length) : 0
    const topDest = brandTriples[0] || null

    return {
      ingresos: ingresosTotal,
      ingresosCount: ingresos.length,
      gastos: gastosTotal,
      gastosCount: selEntries.length,
      avgTicket,
      topDest,
      invested: round(inversiones.reduce((a, e) => a + e.amount, 0)),
      value: round(inversiones.reduce((a, e) => a + (e.current_value ?? e.amount), 0)),
      hasGastos: allGastos.length > 0,
      forChart,
      selEntries,
      brandRows,
      brandCounts,
      brandCategory,
      categoryRows,
      categoryCounts,
      accountRows,
      accountCounts,
      rubroRows,
      lines,
      filtered: Boolean(brand || category || account || rubro || pickedDate || pickedMonth || q),
    }
  }, [entries, brand, category, account, rubro, pickedDate, pickedMonth, query])

  const withYear = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
  const periodLabel = pickedDate
    ? `Día ${shortDay(pickedDate)}`
    : pickedMonth
      ? withYear(pickedMonth)
      : period === 1
        ? withYear(month)
        : `${withYear(months[0])} – ${withYear(months[months.length - 1])}`
  const toggle = (current: string | null, set: (v: string | null) => void) => (value: string) => set(current === value ? null : value)
  const q = query.trim()

  const clearAll = () => {
    setBrand(null)
    setCategory(null)
    setAccount(null)
    setRubro(null)
    setPickedDate(null)
    setPickedMonth(null)
    setQuery('')
  }

  const sortedDetail = useMemo(
    () =>
      [...view.selEntries].sort((a, b) =>
        detailSort === 'monto' ? b.amount - a.amount || b.date.localeCompare(a.date) : b.date.localeCompare(a.date) || b.id - a.id,
      ),
    [view.selEntries, detailSort],
  )

  return (
    <div className="stack fin-panel">
      <div className="fin-filters">
        <div className="segmented" role="group" aria-label="Periodo">
          {PERIODS.map((p) => (
            <button key={p.months} className={period === p.months ? 'is-active' : ''} aria-pressed={period === p.months} onClick={() => setPeriod(p.months)}>
              {p.label}
            </button>
          ))}
        </div>
        <label className="fin-search">
          <Icon name="search" size={16} />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar destino, comercio, Yape, producto…"
            aria-label="Buscar en el dashboard"
            type="search"
          />
        </label>
      </div>

      {view.filtered ? (
        <div className="fin-active" role="region" aria-label="Filtros activos">
          <span className="small muted">Filtrando:</span>
          {pickedDate ? (
            <button type="button" className="chip is-selected" onClick={() => setPickedDate(null)}>
              Día {shortDay(pickedDate)} <Icon name="x" size={13} />
            </button>
          ) : null}
          {pickedMonth ? (
            <button type="button" className="chip is-selected" onClick={() => setPickedMonth(null)}>
              Mes {withYear(pickedMonth)} <Icon name="x" size={13} />
            </button>
          ) : null}
          {category ? (
            <button type="button" className="chip is-selected" onClick={() => setCategory(null)}>
              {category} <Icon name="x" size={13} />
            </button>
          ) : null}
          {brand ? (
            <button type="button" className="chip is-selected" onClick={() => setBrand(null)}>
              {brand} <Icon name="x" size={13} />
            </button>
          ) : null}
          {account ? (
            <button type="button" className="chip is-selected" onClick={() => setAccount(null)}>
              Cuenta: {account} <Icon name="x" size={13} />
            </button>
          ) : null}
          {rubro ? (
            <button type="button" className="chip is-selected" onClick={() => setRubro(null)}>
              Rubro: {rubro} <Icon name="x" size={13} />
            </button>
          ) : null}
          {q ? (
            <button type="button" className="chip is-selected" onClick={() => setQuery('')}>
              «{q}» <Icon name="x" size={13} />
            </button>
          ) : null}
          <button type="button" className="link-btn" onClick={clearAll}>
            Quitar filtros
          </button>
        </div>
      ) : null}

      {error ? (
        <p className="gate-error" role="alert">
          {error}
        </p>
      ) : null}

      {!entries ? (
        <div className="splash-inline">
          <span className="spinner" />
        </div>
      ) : (
        <>
          <div className="fin-tiles">
            <button type="button" className="fin-tile is-out" onClick={() => onGo('gastos')}>
              <span className="fin-tile-label">
                <Icon name="upload" size={16} /> {view.filtered ? 'Gastos filtrados' : 'Gastos'}
              </span>
              <strong>{soles(view.gastos)}</strong>
              <span className="small muted">
                {view.gastosCount} {view.gastosCount === 1 ? 'operación' : 'operaciones'}
                {view.avgTicket > 0 ? ` · prom. ${soles(view.avgTicket)}` : ''}
              </span>
            </button>
            <button type="button" className="fin-tile is-in" onClick={() => onGo('ingresos')}>
              <span className="fin-tile-label">
                <Icon name="download" size={16} /> Ingresos
              </span>
              <strong>{soles(view.ingresos)}</strong>
              <span className="small muted">
                {view.ingresosCount ? `${view.ingresosCount} ${view.ingresosCount === 1 ? 'abono' : 'abonos'} · ` : ''}
                {periodLabel}
              </span>
            </button>
            <div className={`fin-tile ${view.ingresos - view.gastos < 0 ? 'is-negative' : ''}`}>
              <span className="fin-tile-label">
                <Icon name="wallet" size={16} /> {view.ingresos - view.gastos < 0 ? 'Diferencia' : 'Te queda'}
              </span>
              <strong>{soles(view.ingresos - view.gastos)}</strong>
              <span className="small muted">
                {view.ingresos > 0
                  ? `${Math.round(((view.ingresos - view.gastos) / view.ingresos) * 100)}% de tus ingresos`
                  : 'ingresos menos gastos'}
              </span>
            </div>
            <button type="button" className="fin-tile is-inv" onClick={() => (view.value > 0 ? onGo('inversiones') : view.topDest && setBrand(brand === view.topDest[0] ? null : view.topDest[0]))}>
              <span className="fin-tile-label">
                <Icon name={view.value > 0 ? 'chart' : 'target'} size={16} /> {view.value > 0 ? 'Inversiones' : 'Mayor destino'}
              </span>
              <strong>{view.value > 0 ? soles(view.value) : view.topDest ? soles(view.topDest[1]) : soles(0)}</strong>
              <span className="small muted">
                {view.value > 0
                  ? view.invested
                    ? `${view.value >= view.invested ? '+' : ''}${soles(view.value - view.invested)} sobre lo invertido`
                    : 'valor actual'
                  : view.topDest
                    ? `${view.topDest[0]} (${view.topDest[2]} oper.)`
                    : 'sin movimientos'}
              </span>
            </button>
          </div>

          {period === 1 ? (
            <DailyPulse month={month} entries={view.forChart} activeDate={pickedDate} onPickDate={toggle(pickedDate, setPickedDate)} />
          ) : (
            <Trend months={months} entries={entries.filter((e) => e.kind === 'ingreso' || view.forChart.includes(e))} activeMonth={pickedMonth} onPickMonth={toggle(pickedMonth, setPickedMonth)} />
          )}

          {!view.hasGastos ? (
            <EmptyState icon="wallet" title="Aún no hay gastos en este periodo" hint="Entra a Gastos, sube una boleta o sincroniza tu Gmail: el dashboard se arma solo." />
          ) : (
            <>
              <div className="fin-panel-grid">
                <RankBars
                  title="¿A dónde fue el dinero?"
                  hint="Toca un destino o comercio para filtrar"
                  rows={view.brandRows}
                  counts={view.brandCounts}
                  shops={view.brandCategory}
                  active={brand}
                  onPick={toggle(brand, setBrand)}
                />
                <RankBars
                  title="Por categoría"
                  hint="Toca una categoría para filtrar"
                  rows={view.categoryRows}
                  counts={view.categoryCounts}
                  active={category}
                  onPick={toggle(category, setCategory)}
                  art="gasto"
                  colored
                />
                {view.accountRows.length ? (
                  <RankBars
                    title="¿De qué cuenta o tarjeta salió?"
                    hint="Toca una cuenta para filtrar"
                    rows={view.accountRows}
                    counts={view.accountCounts}
                    active={account}
                    onPick={toggle(account, setAccount)}
                  />
                ) : null}
                {view.rubroRows.length ? (
                  <RankBars
                    title="Supermercado por rubro"
                    hint="Toca un rubro para filtrar"
                    rows={view.rubroRows}
                    active={rubro}
                    onPick={toggle(rubro, setRubro)}
                    art="gasto"
                  />
                ) : null}
              </div>

              <section className="stack fin-explorer-section">
                <div className="fin-view-bar">
                  <div>
                    <h2 className="section-title" style={{ margin: 0 }}>
                      Movimientos {view.filtered ? 'filtrados' : 'del periodo'} ({view.selEntries.length})
                    </h2>
                    <span className="small muted">Agrupados por destino para no repetir filas iguales, o uno por uno.</span>
                  </div>
                  <div className="segmented" role="tablist" aria-label="Vista de movimientos">
                    <button role="tab" aria-selected={explorerMode === 'agrupado'} className={explorerMode === 'agrupado' ? 'is-active' : ''} onClick={() => setExplorerMode('agrupado')}>
                      Agrupado por destino
                    </button>
                    <button role="tab" aria-selected={explorerMode === 'detalle'} className={explorerMode === 'detalle' ? 'is-active' : ''} onClick={() => setExplorerMode('detalle')}>
                      Lista detallada
                    </button>
                  </div>
                </div>

                {view.selEntries.length === 0 ? (
                  <EmptyState icon="search" title="Ningún movimiento coincide con estos filtros" hint="Quita alguno de los filtros de arriba para ver más resultados." />
                ) : explorerMode === 'agrupado' ? (
                  <GroupedDestinations entries={view.selEntries} onOpen={onOpen} activeBrand={brand} onFilterBrand={toggle(brand, setBrand)} />
                ) : (
                  <div className="card table-card">
                    <div className="fin-detail-bar">
                      <span className="small muted">Ordenar por:</span>
                      <div className="segmented" role="group" aria-label="Ordenar lista">
                        <button type="button" className={detailSort === 'monto' ? 'is-active' : ''} onClick={() => setDetailSort('monto')}>
                          Mayor monto
                        </button>
                        <button type="button" className={detailSort === 'fecha' ? 'is-active' : ''} onClick={() => setDetailSort('fecha')}>
                          Más recientes
                        </button>
                      </div>
                    </div>
                    <table className="data-table fin-table">
                      <thead>
                        <tr>
                          <th>Fecha</th>
                          <th>Destino / concepto</th>
                          <th>Cuenta</th>
                          <th className="num">Monto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedDetail.map((entry) => (
                          <tr key={entry.id} onClick={onOpen ? () => onOpen(entry) : undefined} className={onOpen ? 'is-clickable' : undefined}>
                            <td className="nowrap">{shortDay(entry.date)}</td>
                            <td className="fin-shop-cell">
                              <MerchantArt name={entry.brand || entry.merchant} category={entry.category} size={34} badge={false} />
                              <strong>{entry.brand || entry.merchant || entry.concept}</strong>
                              {!entry.reviewed ? <span className="badge tone-warning fin-row-badge">Sin revisar</span> : null}
                              {entry.concept && entry.concept !== (entry.brand || entry.merchant) ? <span className="fin-row-detail small muted">{entry.concept}</span> : null}
                            </td>
                            <td className="small muted">{entry.account || entry.category}</td>
                            <td className="num">{soles(entry.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={3}>Total ({sortedDetail.length} operaciones)</td>
                          <td className="num">{soles(view.gastos)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
