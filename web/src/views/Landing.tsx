import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { platform } from '../api'
import { Brand } from '../components/brand'
import { Icon } from '../components/ui'
import '../landing.css'

/**
 * Portada sin sesión. La idea: Juntay viene de «juntar»; el borde en zigzag de una boleta es la
 * única forma de la página (el filo de la foto, los papeles, las bandas, las viñetas).
 * Las fotos son propias de Juntay (carpeta /portada): no llevan crédito de terceros.
 * Los montos y comercios son ejemplos.
 */

type Photo = { src: string; alt: string; width: number; height: number }
/** La foto principal: echadas para pantallas anchas, paradas para el celular. */
const HERO_WIDE: Photo[] = [
  { src: '/portada/muros-de-piedra.jpg', alt: 'Muros de piedra de una ciudadela antigua en lo alto de la montaña, bajo la neblina', width: 1159, height: 869 },
  { src: '/portada/flor-rosada.jpg', alt: 'Una flor rosada entre hojas grandes, con el campo y el cielo al fondo', width: 1159, height: 869 },
]
const HERO_TALL: Photo[] = [
  { src: '/portada/piedras-apiladas.jpg', alt: 'Una torre de piedras apiladas una sobre otra en un paisaje seco de altura', width: 651, height: 869 },
  { src: '/portada/flores-coral.jpg', alt: 'Racimos de flores color coral bajo un cielo azul', width: 651, height: 869 },
  { src: '/portada/heliconia.jpg', alt: 'Una heliconia roja y amarilla colgando entre hojas de selva', width: 651, height: 869 },
]

type Source = {
  id: string
  name: string
  stage: string
  paper: { title: string; sub: string; lines: [string, string][]; total?: [string, string]; foot?: string }
  row: { kind: 'Gasto' | 'Ingreso'; what: string; category: string; account: string; date: string; amount: string }
  fact: string
}

/** Lo que se le puede mandar a Juntay y cómo queda anotado. Comercios, personas y montos de ejemplo. */
const SOURCES: Source[] = [
  {
    id: 'boleta',
    name: 'una boleta de la bodega',
    stage: 'var(--blue)',
    paper: {
      title: 'BODEGA DOÑA ROSA',
      sub: 'Boleta de venta electrónica · 02/12/2026',
      lines: [
        ['Arroz extra 5 kg', '21.50'],
        ['Aceite vegetal 1 L', '9.80'],
        ['Huevos x 15', '9.90'],
      ],
      total: ['Total S/', '41.20'],
      foot: 'Gracias por su compra',
    },
    row: { kind: 'Gasto', what: 'Compra en Bodega Doña Rosa', category: 'Supermercado', account: '', date: '2 dic', amount: 'S/ 41.20' },
    fact: 'De la foto salen el comercio, la fecha, el total y cada producto con su precio.',
  },
  {
    id: 'yape',
    name: 'un aviso de Yape',
    stage: 'var(--yolk)',
    paper: {
      title: '¡Yapeaste!',
      sub: '2 dic 2026 · 7:42 p. m.',
      lines: [
        ['Monto', 'S/ 30.00'],
        ['Para', 'María Q.'],
        ['Código de operación', '123 456'],
      ],
    },
    row: { kind: 'Gasto', what: 'María Q.', category: 'Transferencias a personas', account: 'Yape', date: '2 dic', amount: 'S/ 30.00' },
    fact: 'Lo que le pasas a una persona queda aparte, para que no se mezcle con tus compras.',
  },
  {
    id: 'banco',
    name: 'un correo del banco',
    stage: 'var(--rail)',
    paper: {
      title: 'Constancia de consumo',
      sub: 'De: tu banco · Para: ti',
      lines: [
        ['Comercio', 'BOTICA SAN JUAN'],
        ['Monto', 'S/ 45.90'],
        ['Tarjeta', 'Crédito ···1234'],
        ['Fecha', '02/12/2026'],
      ],
    },
    row: { kind: 'Gasto', what: 'Botica San Juan', category: 'Salud', account: 'Crédito ···1234', date: '2 dic', amount: 'S/ 45.90' },
    fact: 'Tu Gmail o tu Outlook se lo reenvía solo a Juntay, y el consumo se anota con la tarjeta que usaste.',
  },
  {
    id: 'plin',
    name: 'un Plin que te llegó',
    stage: 'var(--green)',
    paper: {
      title: 'Recibiste dinero',
      sub: 'Plin · 28 nov 2026',
      lines: [
        ['Monto', 'S/ 120.00'],
        ['De', 'Ana T.'],
        ['Operación', '778 899'],
      ],
    },
    row: { kind: 'Ingreso', what: 'Ana T.', category: 'Otros', account: 'Plin', date: '28 nov', amount: 'S/ 120.00' },
    fact: 'Lo que te entra también se anota: así sabes cuánto te queda de verdad.',
  },
  {
    id: 'luz',
    name: 'el recibo de luz',
    stage: 'var(--red)',
    paper: {
      title: 'Recibo de luz',
      sub: 'Noviembre 2026 · PDF',
      lines: [
        ['Consumo del mes', '82.10'],
        ['Alumbrado público', '8.40'],
        ['Cargo fijo', '5.90'],
      ],
      total: ['Total a pagar S/', '96.40'],
    },
    row: { kind: 'Gasto', what: 'Recibo de luz', category: 'Vivienda y servicios', account: '', date: '30 nov', amount: 'S/ 96.40' },
    fact: 'También lee un PDF o la captura de pantalla de un recibo.',
  },
]

const ALSO: { name: string; detail: string; go: string }[] = [
  { name: 'Gastos', detail: 'por categoría y por cuenta', go: '#/gastos' },
  { name: 'Ingresos', detail: 'sueldo, abonos y yapeos', go: '#/ingresos' },
  { name: 'Inversiones', detail: 'lo que tienes guardado', go: '#/inversiones' },
  { name: 'Eventos', detail: 'la vaca del grupo', go: '#/eventos' },
  { name: 'Calculadora', detail: 'cuotas, préstamos y TIR', go: '#/calculadora' },
]

/** El borde de boleta: una tira de dientes del color que se le pida. */
function Zz({ className = '' }: { className?: string }) {
  return <span className={`lp-zz ${className}`} aria-hidden="true" />
}

/** Números al azar que salen siempre iguales, para que el dibujo no cambie en cada visita. */
function seeded(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Bit = { x: number; y: number; r: number; tone: 'a' | 'b' | 'c' | 'd' }

/** Papeles sueltos → una tira apretada → filas en orden. `tall` lo dibuja de arriba abajo (celular). */
function useBits(tall: boolean) {
  return useMemo(() => {
    const rand = seeded(tall ? 77 : 1969)
    const bits: Bit[] = []
    const S = 12
    if (!tall) {
      for (let i = 0; i < 52; i++) bits.push({ x: 6 + rand() * 262, y: 8 + rand() * 172, r: rand() * 70 - 35, tone: i % 2 ? 'a' : 'b' })
      for (let i = 0; i < 48; i++) bits.push({ x: 324 + Math.floor(i / 3) * 15, y: 78 + (i % 3) * 15, r: 0, tone: 'c' })
      for (let i = 0; i < 50; i++) bits.push({ x: 618 + (i % 10) * 28, y: 30 + Math.floor(i / 10) * 32, r: 0, tone: 'd' })
    } else {
      for (let i = 0; i < 46; i++) bits.push({ x: 6 + rand() * 180, y: 6 + rand() * 132, r: rand() * 70 - 35, tone: i % 2 ? 'a' : 'b' })
      for (let i = 0; i < 39; i++) bits.push({ x: 78 + (i % 3) * 15, y: 168 + Math.floor(i / 3) * 15, r: 0, tone: 'c' })
      for (let i = 0; i < 35; i++) bits.push({ x: 8 + (i % 7) * 28, y: 392 + Math.floor(i / 7) * 30, r: 0, tone: 'd' })
    }
    return { bits, size: S }
  }, [tall])
}

function Gather({ tall = false }: { tall?: boolean }) {
  const { bits, size } = useBits(tall)
  return (
    <svg
      className={`lp-gather ${tall ? 'is-tall' : 'is-wide'}`}
      viewBox={tall ? '0 0 200 540' : '0 0 900 200'}
      role="img"
      aria-label="Papeles sueltos que se juntan en una tira y salen ordenados en filas"
      data-rise
    >
      {bits.map((bit, index) => (
        <rect
          key={index}
          className={`lp-bit is-${bit.tone}`}
          x={bit.x}
          y={bit.y}
          width={size}
          height={size}
          transform={bit.r ? `rotate(${bit.r.toFixed(1)} ${(bit.x + size / 2).toFixed(1)} ${(bit.y + size / 2).toFixed(1)})` : undefined}
          style={{ animationDelay: `${index * 4}ms` }}
        />
      ))}
    </svg>
  )
}

function Paper({ source }: { source: Source }) {
  const { paper } = source
  return (
    <div className="lp-paper" data-ui key={source.id}>
      <Zz className="is-top" />
      <strong className="lp-paper-title">{paper.title}</strong>
      <span className="lp-paper-sub">{paper.sub}</span>
      <dl className="lp-paper-lines">
        {paper.lines.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {paper.total ? (
        <p className="lp-paper-total">
          <span>{paper.total[0]}</span>
          <strong>{paper.total[1]}</strong>
        </p>
      ) : null}
      {paper.foot ? <span className="lp-paper-sub">{paper.foot}</span> : null}
      <Zz className="is-bottom" />
    </div>
  )
}

export function Landing({ onEnter, login }: { onEnter: () => void; login: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  // Se elige una vez, al abrir: el celular parado usa las fotos paradas.
  const [HERO] = useState(() => (window.matchMedia('(max-aspect-ratio: 1/1)').matches ? HERO_TALL : HERO_WIDE))
  const [shot, setShot] = useState(0)
  // ¿Se ofrece conectar Gmail para leer el último mes? De eso depende lo que se promete sobre el buzón.
  const [gmailRead, setGmailRead] = useState(false)
  useEffect(() => {
    let alive = true
    platform
      .config()
      .then((config) => {
        if (alive) setGmailRead(Boolean(config.gmailRead))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  const [pick, setPick] = useState(0)
  const source = SOURCES[pick]

  // La foto principal cambia despacio; quieta si se pidió menos movimiento.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setShot((current) => (current + 1) % HERO.length)
    }, 6500)
    return () => window.clearInterval(timer)
  }, [HERO])

  // Cada parte entra una vez, al llegar a ella. Sin esto (o sin script) todo se ve desde el inicio.
  useEffect(() => {
    const node = root.current
    if (!node || !('IntersectionObserver' in window)) return
    node.classList.add('is-live')
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.classList.add('is-in')
          seen.unobserve(entry.target)
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    )
    // Lo que ya entró no se vuelve a esconder; al saber si se ofrece Gmail aparece un bloque nuevo.
    node.querySelectorAll('[data-rise]:not(.is-in)').forEach((part) => seen.observe(part))
    return () => seen.disconnect()
  }, [gmailRead])

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const enterAt = (hash: string) => {
    window.history.replaceState(null, '', hash)
    if (hash === '#/eventos' || hash === '#/calculadora') window.dispatchEvent(new HashChangeEvent('hashchange'))
    else onEnter()
  }

  return (
    <div className="lp" ref={root}>
      <header className="lp-hero">
        <div className="lp-hero-photos" aria-hidden={false}>
          {HERO.map((photo, index) => (
            <img
              key={photo.src}
              className={index === shot ? 'is-on' : ''}
              src={photo.src}
              alt={index === shot ? photo.alt : ''}
              width={photo.width}
              height={photo.height}
              loading={index ? 'lazy' : undefined}
              decoding="async"
            />
          ))}
        </div>
        <div className="lp-hero-tint" aria-hidden="true" />

        <nav className="lp-nav" aria-label="Principal">
          <Brand />
          <div className="lp-nav-links">
            <button type="button" onClick={() => scrollTo('lp-prueba')}>
              Pruébalo
            </button>
            <button type="button" onClick={() => scrollTo('lp-como')}>
              Cómo funciona
            </button>
            <button type="button" onClick={() => scrollTo('lp-privacidad')}>
              Tu privacidad
            </button>
          </div>
          <button type="button" className="lp-nav-enter" onClick={onEnter}>
            Entrar
          </button>
        </nav>

        <div className="lp-hero-text">
          <h1>
            Tus gastos <br />
            se anotan solos
          </h1>
          {/* Lo primero que se resalta: funciona con el correo que la persona ya usa. */}
          <p className="lp-hero-mail">
            <span>Se conecta con</span>
            <strong>
              <Icon name="mail" size={20} /> Gmail
            </strong>
            <strong>
              <Icon name="mail" size={20} /> Outlook
            </strong>
          </p>
          <p className="lp-hero-sub">
            Los avisos de tu banco, Yape o Plin llegan solos desde tu correo. O toma la foto de una boleta: Juntay lee el monto y arma tus cuentas del mes, en soles.
          </p>
          <div className="lp-hero-go">
            <button type="button" className="lp-btn" onClick={onEnter}>
              Crear mi cuenta
            </button>
            <button type="button" className="lp-link" onClick={() => scrollTo('lp-prueba')}>
              Ver un ejemplo
            </button>
          </div>
        </div>
        <Zz className="lp-hero-edge" />
      </header>

      <main>
        <section className="lp-try" id="lp-prueba" aria-labelledby="lp-try-h">
          <div className="lp-try-names">
            <h2 id="lp-try-h" data-rise>
              Mándale a Juntay
            </h2>
            <div className="lp-try-list" role="radiogroup" aria-labelledby="lp-try-h" data-rise>
              {SOURCES.map((item, index) => (
                <button key={item.id} type="button" role="radio" aria-checked={index === pick} className={index === pick ? 'is-on' : ''} onClick={() => setPick(index)}>
                  <Zz className="lp-dot" />
                  {item.name}
                </button>
              ))}
            </div>
          </div>

          <div className="lp-try-stage" style={{ background: source.stage }}>
            <Paper source={source} />
            <Zz className="lp-stage-edge" />
          </div>

          <div className="lp-try-result" aria-live="polite">
            <p className="lp-try-lead">Queda anotado así:</p>
            <div className={`lp-row ${source.row.kind === 'Ingreso' ? 'is-in-money' : ''}`} data-ui key={source.id}>
              <span className="lp-row-kind">{source.row.kind}</span>
              <strong className="lp-row-what">{source.row.what}</strong>
              <span className="lp-row-meta">
                {source.row.category}
                {source.row.account ? ` · ${source.row.account}` : ''} · {source.row.date}
              </span>
              <strong className="lp-row-amount">
                {source.row.kind === 'Ingreso' ? '+ ' : '− '}
                {source.row.amount}
              </strong>
            </div>
            <p className="lp-try-fact">{source.fact}</p>
          </div>
        </section>

        <section className="lp-how" id="lp-como" aria-labelledby="lp-how-h">
          <div className="lp-how-head">
            <h2 id="lp-how-h" data-rise>
              De papeles sueltos <br />a una sola lista
            </h2>
            <p data-rise>Juntay viene de juntar. Tú le pasas lo que ya tienes en el bolsillo y en el correo; él lo lee y lo deja en orden.</p>
          </div>
          <div className="lp-how-body">
            <Gather />
            <Gather tall />
            <ol className="lp-how-steps">
              <li data-rise>
                <strong>Junta</strong>
                <span>Los avisos de pago que te llegan a Gmail u Outlook, la foto de una boleta, un PDF o una captura.</span>
              </li>
              <li data-rise>
                <strong>Lee</strong>
                <span>Juntay saca el comercio, la fecha, el monto, la categoría y la cuenta con la que pagaste.</span>
              </li>
              <li data-rise>
                <strong>Ordena</strong>
                <span>Tus cuentas del mes: cuánto gastaste, en qué se fue y cuánto te queda.</span>
              </li>
            </ol>
          </div>
        </section>

        <section className="lp-board" aria-labelledby="lp-board-h">
          <div className="lp-tile is-head" data-rise>
            <h2 id="lp-board-h">
              Lo que ves <br />
              cada mes
            </h2>
          </div>

          <article className="lp-tile is-big is-blue" data-rise>
            <div className="lp-ui lp-ui-figure" data-ui>
              <span>Gastaste en noviembre</span>
              <strong>S/ 1,284.50</strong>
            </div>
            <div className="lp-cap">
              <h3>Cuánto gastaste</h3>
              <p>El total del mes, sin sumar nada a mano.</p>
            </div>
          </article>

          <article className="lp-tile is-tall is-yolk" data-rise>
            <div className="lp-ui lp-ui-cats" data-ui>
              <p>
                <span>Supermercado</span>
                <strong>412.30</strong>
              </p>
              <p>
                <span>Vivienda y servicios</span>
                <strong>186.40</strong>
              </p>
              <p>
                <span>Restaurantes y delivery</span>
                <strong>154.80</strong>
              </p>
              <p>
                <span>Transporte</span>
                <strong>96.00</strong>
              </p>
            </div>
            <div className="lp-cap">
              <h3>En qué se fue</h3>
              <p>Cada gasto entra con su categoría.</p>
            </div>
          </article>

          <article className="lp-tile is-tall is-green" data-rise>
            <div className="lp-ui lp-ui-left" data-ui>
              <span>Te queda</span>
              <strong>S/ 715.50</strong>
            </div>
            <div className="lp-cap">
              <h3>Cuánto te queda</h3>
              <p>Lo que te entró menos lo que gastaste.</p>
            </div>
          </article>

          <article className="lp-tile is-wide is-rail" data-rise>
            <div className="lp-ui lp-ui-review" data-ui>
              <span>Por revisar</span>
              <b>3</b>
            </div>
            <div className="lp-cap">
              <h3>Tú solo revisas</h3>
              <p>Lo que no se leyó bien te espera aparte.</p>
            </div>
          </article>

          <article className="lp-tile is-small is-white" data-rise>
            <div className="lp-ui lp-ui-toggle" data-ui>
              <span className="is-on">Gastos</span>
              <span>Ingresos</span>
            </div>
            <div className="lp-cap">
              <h3>Los dos lados</h3>
              <p>Lo que sale y lo que entra.</p>
            </div>
          </article>

          <article className="lp-tile is-small is-soft" data-rise>
            <div className="lp-ui lp-ui-shot" data-ui>
              <Icon name="camera" size={56} />
            </div>
            <div className="lp-cap">
              <h3>Una foto basta</h3>
              <p>Desde la cámara del celular.</p>
            </div>
          </article>

          <article className="lp-tile is-small is-white" data-rise>
            <div className="lp-ui lp-ui-accounts" data-ui>
              <span>Yape</span>
              <span>Plin</span>
            </div>
            <div className="lp-cap">
              <h3>Por cuenta</h3>
              <p>Tarjeta, Yape, Plin o efectivo.</p>
            </div>
          </article>

          <article className="lp-tile is-small is-photo" data-rise>
            <img src="/portada/arbol-en-flor.jpg" alt="Ramas de un árbol con flores amarillas" width={651} height={869} loading="lazy" decoding="async" />
            <div className="lp-cap">
              <h3>En soles</h3>
              <p>Hecho en el Perú, para las boletas de aquí.</p>
            </div>
          </article>
        </section>

        <section className="lp-safe" id="lp-privacidad" aria-labelledby="lp-safe-h">
          <div className="lp-safe-panel">
            <div className="lp-safe-left">
              <h2 id="lp-safe-h" data-rise>
                {gmailRead ? (
                  <>
                    Tu correo, <br />con tu permiso
                  </>
                ) : (
                  <>
                    No entramos <br />a tu buzón
                  </>
                )}
              </h2>
              <div className="lp-safe-photo" data-rise>
                <Zz className="is-top" />
                <img src="/portada/flor-amarilla.jpg" alt="Una flor amarilla en forma de campana, con gotas de lluvia en la rama" width={651} height={869} loading="lazy" decoding="async" />
              </div>
            </div>
            <div className="lp-safe-right">
              <div data-rise>
                <h3>Tú eliges qué llega</h3>
                <p>
                  Gmail u Outlook le reenvían a Juntay solo los avisos de pago que tú eliges, con una regla que creas una vez.{' '}
                  {gmailRead ? 'Por esa vía Juntay no entra a tu buzón.' : 'Juntay no entra a tu buzón ni lee lo demás.'}
                </p>
              </div>
              {gmailRead ? (
                <div data-rise>
                  <h3>Tu último mes, una sola vez</h3>
                  <p>
                    Si quieres, conectas tu Gmail: Juntay busca solo los avisos de pago de los últimos 31 días, los anota y suelta el permiso. No guarda la llave de tu correo ni el texto
                    de los avisos.
                  </p>
                </div>
              ) : null}
              <div data-rise>
                <h3>Sin claves del banco</h3>
                <p>Nunca te pedimos la clave de tu banco, de Yape ni de tu correo, tampoco para conectarlo. Juntay no mueve plata: solo anota lo que ya pagaste o te pagaron.</p>
              </div>
              <a className="lp-btn" href="/privacidad" data-rise>
                Leer la política de privacidad
              </a>
            </div>
          </div>
        </section>

        <section className="lp-also" aria-label="Todo lo que trae Juntay">
          <Zz className="is-top" />
          <ul>
            {ALSO.map((item) => (
              <li key={item.name} data-rise>
                <a
                  href={item.go}
                  onClick={(event) => {
                    event.preventDefault()
                    enterAt(item.go)
                  }}
                >
                  <span className="lp-also-name">{item.name}</span>
                  <span className="lp-also-detail">{item.detail}</span>
                </a>
              </li>
            ))}
          </ul>
          <Zz className="is-bottom" />
        </section>

        <section className="lp-start" id="lp-entrar" aria-labelledby="lp-start-h">
          <div className="lp-start-text">
            <h2 id="lp-start-h" data-rise>
              Empieza con <br />
              una foto
            </h2>
            <p data-rise>Entra, toma la foto de tu primera boleta y mira cómo queda anotada.</p>
          </div>
          <div className="lp-start-gate" data-rise>
            {login}
          </div>
          <Zz className="lp-start-edge" />
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-mark" aria-label="Juntay" role="img" data-rise>
          {'JUNTAY'.split('').map((letter, index) => (
            <span key={index} className={`is-${index}`} aria-hidden="true">
              {letter}
            </span>
          ))}
        </div>
        <div className="lp-foot-cols">
          <nav aria-label="Juntay">
            <button type="button" onClick={onEnter}>
              Entrar
            </button>
            <a href="/terminos">Términos y condiciones</a>
            <a href="/privacidad">Política de privacidad</a>
          </nav>
          <p className="lp-credits">Las fotos de esta página son de Juntay. Los comercios, personas y montos que aparecen son ejemplos.</p>
        </div>
        <p className="lp-copy">© 2026 Juntay. Textos, diseño y fotos propios.</p>
      </footer>
    </div>
  )
}
