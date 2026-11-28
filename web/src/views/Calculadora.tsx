import { useMemo, useState, type KeyboardEvent } from 'react'
import { Button, Field, Icon, Input } from '../components/ui'
import '../calculadora.css'

/*
 * Calculadora de Juntay: la de siempre (sumar, restar, multiplicar, dividir) y dos de
 * finanzas: la cuota de un préstamo y la TIR y el VAN de un proyecto.
 * Todo se calcula en el dispositivo; nada se guarda ni se envía.
 */

type Mode = 'basica' | 'cuotas' | 'tir'
const MODES: { id: Mode; label: string }[] = [
  { id: 'basica', label: 'Básica' },
  { id: 'cuotas', label: 'Cuotas' },
  { id: 'tir', label: 'TIR y VAN' },
]

const num = (text: string) => {
  const value = Number(String(text).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(value) ? value : NaN
}
const money = (value: number) => 'S/ ' + value.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const percent = (value: number, digits = 2) => (value * 100).toLocaleString('es-PE', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' %'
const plain = (value: number) => {
  if (!Number.isFinite(value)) return 'No se puede'
  const rounded = Math.round(value * 1e10) / 1e10
  return rounded.toLocaleString('es-PE', { maximumFractionDigits: 10 })
}

// ---------- aritmética ----------

/**
 * Resuelve una cuenta escrita con + − × ÷, paréntesis y % (sin `eval`).
 * Devuelve null si la cuenta todavía está a medias o no tiene sentido.
 */
export function solve(expression: string): number | null {
  const text = expression.replace(/\s/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '.')
  if (!text) return null
  let at = 0
  const peek = () => text[at]
  const factor = (): number => {
    if (peek() === '-') {
      at++
      return -factor()
    }
    if (peek() === '+') {
      at++
      return factor()
    }
    let value: number
    if (peek() === '(') {
      at++
      value = sum()
      if (peek() !== ')') throw new Error('falta )')
      at++
    } else {
      const match = /^\d*\.?\d+|^\d+\.?/.exec(text.slice(at))
      if (!match) throw new Error('falta número')
      at += match[0].length
      value = Number(match[0])
    }
    // «50%» es 0,5: así «200 × 15%» da 30.
    while (peek() === '%') {
      at++
      value /= 100
    }
    return value
  }
  const product = (): number => {
    let value = factor()
    while (peek() === '*' || peek() === '/') {
      const op = text[at++]
      const right = factor()
      value = op === '*' ? value * right : value / right
    }
    return value
  }
  const sum = (): number => {
    let value = product()
    while (peek() === '+' || peek() === '-') {
      const op = text[at++]
      const right = product()
      value = op === '+' ? value + right : value - right
    }
    return value
  }
  try {
    const value = sum()
    return at === text.length ? value : null
  } catch {
    return null
  }
}

const KEYS = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', ',', '%', '=']
const OPERATORS = '÷×−+'

function Basic() {
  const [expression, setExpression] = useState('')
  const [history, setHistory] = useState<{ expression: string; result: string }[]>([])
  const live = solve(expression)

  const press = (key: string) => {
    if (key === 'C') return setExpression('')
    if (key === '⌫') return setExpression((current) => current.slice(0, -1))
    if (key === '=') {
      if (live === null) return
      const result = plain(live)
      setHistory((current) => [{ expression, result }, ...current].slice(0, 5))
      // El resultado queda listo para seguir la cuenta.
      return setExpression(Number.isFinite(live) ? String(Math.round(live * 1e10) / 1e10).replace('.', ',') : '')
    }
    setExpression((current) => {
      // Dos operadores seguidos: el segundo reemplaza al primero.
      if (OPERATORS.includes(key) && current && OPERATORS.includes(current.slice(-1))) return current.slice(0, -1) + key
      return (current + key).slice(0, 60)
    })
  }

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const map: Record<string, string> = { '*': '×', x: '×', X: '×', '/': '÷', '-': '−', '.': ',', Enter: '=', Backspace: '⌫', Escape: 'C', Delete: 'C' }
    const key = map[event.key] || event.key
    if (KEYS.includes(key) || key === '⌫') {
      event.preventDefault()
      press(key)
    }
  }

  return (
    <div className="calc-basic" tabIndex={0} onKeyDown={onKey} aria-label="Calculadora básica. Puedes escribir con el teclado.">
      <div className="calc-screen">
        {history.length ? (
          <ul className="calc-history">
            {history
              .slice(0, 2)
              .reverse()
              .map((item, index) => (
                <li key={index}>
                  {item.expression} = <b>{item.result}</b>
                </li>
              ))}
          </ul>
        ) : null}
        <p className="calc-expression" aria-live="polite">
          {expression || '0'}
        </p>
        <p className="calc-result">{expression && live !== null && plain(live) !== expression ? '= ' + plain(live) : ' '}</p>
        <button className="calc-back" onClick={() => press('⌫')} aria-label="Borrar el último" disabled={!expression}>
          ⌫
        </button>
      </div>
      <div className="calc-keys">
        {KEYS.map((key) => (
          <button
            key={key}
            className={`calc-key ${key === '=' ? 'is-equal' : OPERATORS.includes(key) ? 'is-op' : /\d|,/.test(key) ? '' : 'is-soft'}`}
            onClick={() => press(key)}
            aria-label={{ C: 'Borrar todo', '÷': 'Dividir', '×': 'Multiplicar', '−': 'Restar', '+': 'Sumar', '=': 'Igual', ',': 'Coma decimal', '%': 'Por ciento' }[key] || key}
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  )
}

// ---------- cuotas de un préstamo ----------

/** Cuota fija (método francés) con tasa efectiva anual: la forma usual en el Perú. */
export function loan(amount: number, tea: number, months: number) {
  const tem = Math.pow(1 + tea, 1 / 12) - 1
  const payment = tem === 0 ? amount / months : (amount * tem) / (1 - Math.pow(1 + tem, -months))
  const rows: { n: number; interest: number; capital: number; balance: number }[] = []
  let balance = amount
  for (let n = 1; n <= months; n++) {
    const interest = balance * tem
    const capital = payment - interest
    balance = Math.max(0, balance - capital)
    rows.push({ n, interest, capital, balance })
  }
  return { tem, payment, total: payment * months, interest: payment * months - amount, rows }
}

function Result({ label, value, strong = false, hint }: { label: string; value: string; strong?: boolean; hint?: string }) {
  return (
    <div className={`calc-stat ${strong ? 'is-strong' : ''}`}>
      <span className="calc-stat-label">{label}</span>
      <span className="calc-stat-value">{value}</span>
      {hint ? <span className="muted small">{hint}</span> : null}
    </div>
  )
}

function Loan() {
  const [amount, setAmount] = useState('10000')
  const [rate, setRate] = useState('20')
  const [months, setMonths] = useState('12')
  const [open, setOpen] = useState(false)
  const result = useMemo(() => {
    const a = num(amount)
    const r = num(rate) / 100
    const m = Math.round(num(months))
    if (!(a > 0) || !(r >= 0) || !(m >= 1) || m > 600) return null
    return loan(a, r, m)
  }, [amount, rate, months])

  return (
    <div className="calc-form">
      <div className="calc-fields">
        <Field label="Monto del préstamo (S/)">
          <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Tasa efectiva anual, TEA (%)" hint="La que figura en tu contrato o en la oferta del banco.">
          <Input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Plazo (meses)">
          <Input value={months} onChange={(e) => setMonths(e.target.value)} inputMode="numeric" />
        </Field>
      </div>
      {result ? (
        <>
          <div className="calc-stats">
            <Result strong label="Cuota mensual" value={money(result.payment)} hint={`${Math.round(num(months))} cuotas iguales`} />
            <Result label="Total que pagas" value={money(result.total)} />
            <Result label="Intereses" value={money(result.interest)} hint={percent(result.interest / num(amount), 1) + ' del monto'} />
            <Result label="Tasa mensual, TEM" value={percent(result.tem, 3)} />
          </div>
          <Button variant="soft" icon="list" onClick={() => setOpen((current) => !current)} aria-expanded={open}>
            {open ? 'Ocultar el cronograma' : 'Ver el cronograma de pagos'}
          </Button>
          {open ? (
            <div className="calc-scroll">
              <table className="calc-table">
                <thead>
                  <tr>
                    <th>Cuota</th>
                    <th>Interés</th>
                    <th>Capital</th>
                    <th>Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.n}>
                      <td>{row.n}</td>
                      <td>{money(row.interest)}</td>
                      <td>{money(row.capital)}</td>
                      <td>{money(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="muted small">Cuota fija sin seguros, comisiones ni ITF: la cuota real del banco puede ser un poco mayor (mira la TCEA).</p>
        </>
      ) : (
        <p className="calc-empty">Escribe el monto, la tasa y el plazo (hasta 600 meses) para ver la cuota.</p>
      )}
    </div>
  )
}

// ---------- TIR y VAN de un proyecto ----------

export const npv = (rate: number, flows: number[]) => flows.reduce((total, flow, period) => total + flow / Math.pow(1 + rate, period), 0)

/** TIR por bisección. null si los flujos no cambian de signo (no hay TIR) o no se encuentra. */
export function irr(flows: number[]): number | null {
  if (!flows.some((f) => f > 0) || !flows.some((f) => f < 0)) return null
  let low = -0.99
  let high = 10
  let atLow = npv(low, flows)
  const atHigh = npv(high, flows)
  if (atLow * atHigh > 0) return null
  for (let i = 0; i < 200; i++) {
    const mid = (low + high) / 2
    const value = npv(mid, flows)
    if (Math.abs(value) < 1e-9) return mid
    if (value * atLow < 0) high = mid
    else {
      low = mid
      atLow = value
    }
  }
  return (low + high) / 2
}

function Project() {
  const [initial, setInitial] = useState('10000')
  const [flows, setFlows] = useState(['3000', '4000', '5000'])
  const [rate, setRate] = useState('10')
  const setFlow = (index: number, value: string) => setFlows((current) => current.map((flow, i) => (i === index ? value : flow)))

  const result = useMemo(() => {
    const first = num(initial)
    const rest = flows.map(num)
    const discount = num(rate) / 100
    if (!(first > 0) || rest.some(Number.isNaN) || Number.isNaN(discount) || discount <= -1) return null
    const all = [-first, ...rest]
    let running = -first
    let payback: number | null = null
    rest.forEach((flow, index) => {
      running += flow
      if (payback === null && running >= 0) payback = index + 1
    })
    return { irr: irr(all), npv: npv(discount, all), payback: payback as number | null, total: rest.reduce((a, b) => a + b, 0) - first }
  }, [initial, flows, rate])

  return (
    <div className="calc-form">
      <div className="calc-fields">
        <Field label="Inversión inicial (S/)" hint="Lo que pones hoy, en el periodo 0.">
          <Input value={initial} onChange={(e) => setInitial(e.target.value)} inputMode="decimal" />
        </Field>
        <Field label="Tasa de descuento por periodo (%)" hint="Lo que ganarías con esa plata en otra parte. Sirve para el VAN.">
          <Input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" />
        </Field>
      </div>
      <div className="calc-flows">
        <p className="field-label">Lo que entra (o sale, con signo menos) en cada periodo</p>
        {flows.map((flow, index) => (
          <div className="calc-flow" key={index}>
            <span className="calc-flow-n">Periodo {index + 1}</span>
            <Input value={flow} onChange={(e) => setFlow(index, e.target.value)} inputMode="decimal" aria-label={`Flujo del periodo ${index + 1}`} />
            <button className="icon-btn" onClick={() => setFlows((current) => current.filter((_, i) => i !== index))} disabled={flows.length <= 1} aria-label={`Quitar el periodo ${index + 1}`}>
              <Icon name="x" size={16} />
            </button>
          </div>
        ))}
        <Button variant="soft" icon="plus" size="sm" onClick={() => setFlows((current) => [...current, '0'])} disabled={flows.length >= 60}>
          Agregar periodo
        </Button>
      </div>
      {result ? (
        <>
          <div className="calc-stats">
            <Result
              strong
              label="TIR por periodo"
              value={result.irr === null ? 'No tiene' : percent(result.irr)}
              hint={result.irr === null ? 'Los flujos no llegan a recuperar la inversión' : result.irr > num(rate) / 100 ? 'Rinde más que tu tasa de descuento' : 'Rinde menos que tu tasa de descuento'}
            />
            <Result label="VAN" value={money(result.npv)} hint={result.npv >= 0 ? 'Positivo: conviene' : 'Negativo: no conviene a esa tasa'} />
            <Result label="Recuperas la inversión" value={result.payback ? `En el periodo ${result.payback}` : 'No se recupera'} />
            <Result label="Ganancia sin descontar" value={money(result.total)} />
          </div>
          <p className="muted small">Si tus periodos son meses, la TIR y la tasa de descuento son mensuales; si son años, anuales.</p>
        </>
      ) : (
        <p className="calc-empty">Escribe la inversión inicial y un número en cada periodo.</p>
      )}
    </div>
  )
}

export function Calculadora() {
  const [mode, setMode] = useState<Mode>('basica')
  return (
    <section className="calc">
      <div className="segmented" role="tablist" aria-label="Tipo de cálculo">
        {MODES.map((item) => (
          <button key={item.id} role="tab" aria-selected={mode === item.id} className={mode === item.id ? 'is-active' : ''} onClick={() => setMode(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {mode === 'basica' ? <Basic /> : mode === 'cuotas' ? <Loan /> : <Project />}
    </section>
  )
}
