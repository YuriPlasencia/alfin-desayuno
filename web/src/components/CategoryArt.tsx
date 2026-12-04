import type { ReactNode } from 'react'

/**
 * Una imagen por tipo de gasto, de ingreso y de producto: la tiendita del supermercado, el bus del
 * transporte, la casa de la vivienda… Son dibujos propios de Juntay, planos y de dos colores sobre
 * una baldosa de color suave, para reconocer cada movimiento de un vistazo.
 */

type Tone = { bg: string; main: string; accent: string }

const T = {
  green: { bg: '#dff3e4', main: '#15803d', accent: '#f2b21b' },
  orange: { bg: '#ffe6d3', main: '#d9480f', accent: '#f2b21b' },
  blue: { bg: '#dde6ff', main: '#1d3fbf', accent: '#f2b21b' },
  teal: { bg: '#d5f1ee', main: '#0f766e', accent: '#f2b21b' },
  red: { bg: '#fde2df', main: '#d33a2c', accent: '#15803d' },
  indigo: { bg: '#e2e4fb', main: '#3730a3', accent: '#f2b21b' },
  pink: { bg: '#fde1ee', main: '#be185d', accent: '#f2b21b' },
  cyan: { bg: '#d6eefa', main: '#0e7490', accent: '#f2b21b' },
  amber: { bg: '#fdefc8', main: '#b45309', accent: '#1d3fbf' },
  slate: { bg: '#e4e9f1', main: '#475569', accent: '#f2b21b' },
} satisfies Record<string, Tone>

type Art = { tone: Tone; draw: (tone: Tone) => ReactNode }

const tag: Art = {
  tone: T.slate,
  draw: (c) => (
    <>
      <path d="M11 14a2 2 0 0 1 2-2h10.2a2 2 0 0 1 1.4.6l12 12a2 2 0 0 1 0 2.8l-8.2 8.2a2 2 0 0 1-2.8 0l-12-12a2 2 0 0 1-.6-1.4z" fill={c.main} />
      <circle cx="18" cy="19" r="2.6" fill="#fff" />
      <path d="M24 30l6-6" stroke={c.accent} strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
}

const ART: Record<string, Art> = {
  // ---------- gastos ----------
  supermercado: {
    tone: T.green,
    draw: (c) => (
      <>
        <rect x="12" y="20" width="24" height="17" rx="1.5" fill="#fff" />
        <path d="M13.5 11h21l3.5 9H10z" fill={c.main} />
        <circle cx="13.5" cy="20" r="3.5" fill={c.accent} />
        <circle cx="20.5" cy="20" r="3.5" fill={c.main} />
        <circle cx="27.5" cy="20" r="3.5" fill={c.accent} />
        <circle cx="34.5" cy="20" r="3.5" fill={c.main} />
        <rect x="27" y="27" width="6" height="10" rx="1" fill={c.main} />
        <rect x="15" y="27" width="9" height="6" rx="1" fill={c.accent} />
      </>
    ),
  },
  'restaurantes y delivery': {
    tone: T.orange,
    draw: (c) => (
      <>
        <path d="M19 19c-2.5-3 2.5-4.5 0-8M28 19c-2.5-3 2.5-4.5 0-8" stroke={c.main} strokeWidth="2.6" strokeLinecap="round" fill="none" />
        <path d="M10 23h28a14 14 0 0 1-28 0z" fill={c.main} />
        <path d="M13 27h22" stroke={c.accent} strokeWidth="2.6" strokeLinecap="round" />
        <rect x="18" y="36" width="12" height="3" rx="1.5" fill={c.main} />
      </>
    ),
  },
  transporte: {
    tone: T.blue,
    draw: (c) => (
      <>
        <rect x="14" y="33" width="5" height="6" rx="1.5" fill="#12205a" />
        <rect x="29" y="33" width="5" height="6" rx="1.5" fill="#12205a" />
        <rect x="11" y="9" width="26" height="27" rx="5" fill={c.main} />
        <rect x="14" y="13" width="20" height="11" rx="2" fill="#fff" />
        <circle cx="16.5" cy="30" r="2.2" fill={c.accent} />
        <circle cx="31.5" cy="30" r="2.2" fill={c.accent} />
        <rect x="21" y="29" width="6" height="2.4" rx="1.2" fill="#fff" />
      </>
    ),
  },
  'vivienda y servicios': {
    tone: T.teal,
    draw: (c) => (
      <>
        <rect x="13" y="22" width="22" height="16" rx="1.5" fill="#fff" />
        <path d="M8.5 24.5 24 10l15.5 14.5z" fill={c.main} />
        <rect x="30" y="11" width="4" height="7" fill={c.main} />
        <path d="M25.8 23.5 20 31.2h3.8L22.6 37l5.8-7.7h-3.8z" fill={c.accent} />
      </>
    ),
  },
  salud: {
    tone: T.red,
    draw: (c) => (
      <>
        <path d="M24 38S9.5 30 9.5 19.5a7.5 7.5 0 0 1 14.5-2.7 7.5 7.5 0 0 1 14.5 2.7C38.5 30 24 38 24 38z" fill={c.main} />
        <rect x="22" y="17" width="4" height="13" rx="1.2" fill="#fff" />
        <rect x="17.5" y="21.5" width="13" height="4" rx="1.2" fill="#fff" />
      </>
    ),
  },
  educacion: {
    tone: T.indigo,
    draw: (c) => (
      <>
        <path d="M24 15.5c-4-3-9-3.5-13.5-2.5v21c4.5-1 9.5-.5 13.5 2.5z" fill={c.main} />
        <path d="M24 15.5c4-3 9-3.5 13.5-2.5v21c-4.5-1-9.5-.5-13.5 2.5z" fill="#fff" />
        <path d="M27.5 20c2.2-1.1 4.4-1.5 6.5-1.5M27.5 25c2.2-1.1 4.4-1.5 6.5-1.5" stroke={c.main} strokeWidth="2" strokeLinecap="round" fill="none" />
        <path d="M30 9h5v9l-2.5-2-2.5 2z" fill={c.accent} />
      </>
    ),
  },
  entretenimiento: {
    tone: T.pink,
    draw: (c) => (
      <>
        <g transform="rotate(-12 24 24)">
          <path d="M9 17a2 2 0 0 1 2-2h26a2 2 0 0 1 2 2v3.5a3.5 3.5 0 0 0 0 7V31a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2v-3.5a3.5 3.5 0 0 0 0-7z" fill={c.main} />
          <path d="M30 17.5v13" stroke="#fff" strokeWidth="2" strokeDasharray="2.4 2.4" />
          <path d="m20 19 1.5 3.2 3.5.4-2.6 2.4.7 3.5-3.1-1.8-3.1 1.8.7-3.5-2.6-2.4 3.5-.4z" fill={c.accent} />
        </g>
      </>
    ),
  },
  'ropa y calzado': {
    tone: T.cyan,
    draw: (c) => (
      <>
        <path d="M17.5 10 8.5 15.5l3.5 6.5 4-2v18h16V20l4 2 3.5-6.5L30.5 10c-1 2.8-3.5 4-6.5 4s-5.5-1.2-6.5-4z" fill={c.main} />
        <rect x="26" y="23" width="4.5" height="4.5" rx="1" fill={c.accent} />
      </>
    ),
  },
  'transferencias a personas': {
    tone: T.amber,
    draw: (c) => (
      <>
        <circle cx="13" cy="33" r="5" fill={c.main} />
        <circle cx="35" cy="15" r="5" fill={c.accent} />
        <path d="M11 17h17m-4.5-4.5L28 17l-4.5 4.5" stroke={c.main} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <path d="M37 31H20m4.5-4.5L20 31l4.5 4.5" stroke={c.accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </>
    ),
  },
  otros: tag,
  'sin clasificar': tag,

  // ---------- ingresos ----------
  sueldo: {
    tone: T.green,
    draw: (c) => (
      <>
        <path d="M18.5 17v-3a2.5 2.5 0 0 1 2.5-2.5h6a2.5 2.5 0 0 1 2.5 2.5v3" stroke={c.main} strokeWidth="3" fill="none" />
        <rect x="9" y="16" width="30" height="21" rx="3.5" fill={c.main} />
        <path d="M9 25h30" stroke="#fff" strokeWidth="2" />
        <rect x="20.5" y="22" width="7" height="6.5" rx="1.5" fill={c.accent} />
      </>
    ),
  },
  honorarios: {
    tone: T.indigo,
    draw: (c) => (
      <>
        <rect x="11" y="9" width="20" height="29" rx="2.5" fill="#fff" />
        <path d="M15.5 16h11M15.5 21.5h11M15.5 27h6" stroke={c.main} strokeWidth="2.4" strokeLinecap="round" />
        <path d="m25 38 1.5-6 9-9 4.5 4.5-9 9z" fill={c.main} />
        <path d="m35.5 23 2-2a1.5 1.5 0 0 1 2.1 0l2.4 2.4a1.5 1.5 0 0 1 0 2.1l-2 2z" fill={c.accent} />
      </>
    ),
  },
  negocio: {
    tone: T.teal,
    draw: (c) => (
      <>
        <ellipse cx="19" cy="34" rx="9.5" ry="4" fill={c.main} />
        <ellipse cx="19" cy="29" rx="9.5" ry="4" fill="#fff" />
        <ellipse cx="19" cy="28" rx="9.5" ry="4" fill={c.main} />
        <ellipse cx="19" cy="23" rx="9.5" ry="4" fill="#fff" />
        <ellipse cx="19" cy="22" rx="9.5" ry="4" fill={c.accent} />
        <path d="M35 34V14m-5 5 5-5 5 5" stroke={c.main} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </>
    ),
  },
  alquileres: {
    tone: T.amber,
    draw: (c) => (
      <>
        <circle cx="16.5" cy="24" r="8" fill={c.main} />
        <circle cx="14.5" cy="24" r="2.8" fill="#fff" />
        <rect x="23" y="22" width="17" height="4" rx="1.5" fill={c.main} />
        <rect x="31" y="25" width="3.5" height="5" rx="1" fill={c.accent} />
        <rect x="36" y="25" width="3.5" height="4" rx="1" fill={c.accent} />
      </>
    ),
  },
  'otros:ingreso': {
    tone: T.green,
    draw: (c) => (
      <>
        <circle cx="24" cy="24" r="14" fill={c.accent} />
        <circle cx="24" cy="24" r="10" fill={c.main} />
        <path d="M24 18.5v11M18.5 24h11" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      </>
    ),
  },

  // ---------- inversiones ----------
  inversion: {
    tone: T.green,
    draw: (c) => (
      <>
        <path d="M24 31V19" stroke={c.main} strokeWidth="3" strokeLinecap="round" />
        <path d="M24 22c0-6 4.5-9.5 11-9.5 0 6-4.5 9.5-11 9.5z" fill={c.main} />
        <path d="M24 27c0-4.5-3.5-7.5-9-7.5 0 4.5 3.5 7.5 9 7.5z" fill={c.accent} />
        <path d="M15 30h18l-2 8.5H17z" fill="#b45309" />
      </>
    ),
  },

  // ---------- tipos de producto (rubros del supermercado) ----------
  abarrotes: {
    tone: T.amber,
    draw: (c) => (
      <>
        <path d="M18.5 17c0-7.5 11-7.5 11 0" stroke={c.main} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <path d="M12 16h24l-2 22H14z" fill={c.main} />
        <rect x="18.5" y="23" width="11" height="7" rx="1.5" fill="#fff" />
        <path d="M21 26.5h6" stroke={c.accent} strokeWidth="2.2" strokeLinecap="round" />
      </>
    ),
  },
  'carnes y pescados': {
    tone: T.cyan,
    draw: (c) => (
      <>
        <path d="M8.5 24c5.5-9 17-10 23.5-3l6.5-5.5v17L32 27c-6.5 7-18 6-23.5-3z" fill={c.main} />
        <circle cx="16.5" cy="22" r="1.9" fill="#fff" />
        <path d="M22.5 19.5c2 2.8 2 6.2 0 9" stroke={c.accent} strokeWidth="2.2" strokeLinecap="round" fill="none" />
      </>
    ),
  },
  'frutas y verduras': {
    tone: T.red,
    draw: (c) => (
      <>
        <path d="M24 18.5c-3.5-3-12-2-12 7.5 0 7 5 12.5 8.5 12.5 1.5 0 2.3-.8 3.5-.8s2 .8 3.5.8c3.5 0 8.5-5.5 8.5-12.5 0-9.5-8.5-10.5-12-7.5z" fill={c.main} />
        <path d="M24 18c0-4.5 3-7.5 8-7.5 0 4.5-3 7.5-8 7.5z" fill={c.accent} />
        <path d="M17 26c0-2.5 1.2-4 3-4.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" />
      </>
    ),
  },
  'lacteos y huevos': {
    tone: T.blue,
    draw: (c) => (
      <>
        <path d="M14 19l4.5-8.5h7L30 19v19H14z" fill="#fff" />
        <path d="M14 19h16" stroke={c.main} strokeWidth="2" />
        <rect x="14" y="24" width="16" height="8" fill={c.main} />
        <ellipse cx="35" cy="32.5" rx="5" ry="6" fill={c.accent} />
      </>
    ),
  },
  'panaderia y dulces': {
    tone: T.amber,
    draw: (c) => (
      <>
        <path d="M9.5 24c0-5.5 5-9 14.5-9s14.5 3.5 14.5 9c0 2-.9 3.5-2.5 4.5V36a1.5 1.5 0 0 1-1.5 1.5h-21A1.5 1.5 0 0 1 12 36v-7.5C10.4 27.5 9.5 26 9.5 24z" fill={c.main} />
        <path d="M18 20.5l1.5 4.5M24 19.5V25M30 20.5 28.5 25" stroke="#fdefc8" strokeWidth="2.4" strokeLinecap="round" />
      </>
    ),
  },
  bebidas: {
    tone: T.teal,
    draw: (c) => (
      <>
        <rect x="20.5" y="7.5" width="7" height="4" rx="1.2" fill={c.accent} />
        <path d="M21 11.5h6v4.5l3.5 5.5V37a2.5 2.5 0 0 1-2.5 2.5h-8a2.5 2.5 0 0 1-2.5-2.5V21.5L21 16z" fill={c.main} />
        <rect x="17.5" y="25" width="13" height="7.5" fill="#fff" />
      </>
    ),
  },
  'limpieza del hogar': {
    tone: T.blue,
    draw: (c) => (
      <>
        <rect x="14" y="21" width="15" height="18" rx="3.5" fill={c.main} />
        <rect x="18.5" y="15" width="6" height="7" fill={c.main} />
        <path d="M16 9h12v6H16z" fill={c.accent} />
        <path d="M28 10h5v3.5h-5z" fill={c.main} />
        <circle cx="38" cy="9" r="1.5" fill={c.main} />
        <circle cx="39" cy="14" r="1.5" fill={c.main} />
        <circle cx="36.5" cy="18" r="1.5" fill={c.main} />
        <rect x="17.5" y="27" width="8" height="6" rx="1.2" fill="#fff" />
      </>
    ),
  },
  'cuidado personal': {
    tone: T.pink,
    draw: (c) => (
      <>
        <rect x="9" y="25" width="25" height="13" rx="6" fill={c.main} />
        <path d="M15 31.5h13" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="33" cy="16" r="5" fill="#fff" stroke={c.main} strokeWidth="2" />
        <circle cx="23.5" cy="14" r="3" fill="#fff" stroke={c.main} strokeWidth="2" />
        <circle cx="39" cy="26" r="2.4" fill={c.accent} />
      </>
    ),
  },
  bebes: {
    tone: T.cyan,
    draw: (c) => (
      <>
        <path d="M21 14c0-4 1-7 3-7s3 3 3 7z" fill={c.accent} />
        <rect x="16.5" y="14" width="15" height="5" rx="1.5" fill={c.accent} />
        <rect x="17.5" y="19" width="13" height="20" rx="4.5" fill={c.main} />
        <path d="M25 25h5.5M26.5 29.5h4M25 34h5.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  mascotas: {
    tone: T.orange,
    draw: (c) => (
      <>
        <ellipse cx="24" cy="30.5" rx="8.5" ry="7" fill={c.main} />
        <circle cx="12.5" cy="23" r="3.6" fill={c.main} />
        <circle cx="19.5" cy="15.5" r="3.8" fill={c.main} />
        <circle cx="28.5" cy="15.5" r="3.8" fill={c.main} />
        <circle cx="35.5" cy="23" r="3.6" fill={c.main} />
        <circle cx="24" cy="31" r="2.6" fill={c.accent} />
      </>
    ),
  },
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()

export type ArtKind = 'gasto' | 'ingreso' | 'inversion'

function artOf(name: string, kind: ArtKind): Art {
  if (kind === 'inversion') return ART.inversion
  const key = plain(name)
  return (kind === 'ingreso' ? ART[`${key}:ingreso`] : undefined) || ART[key] || (kind === 'ingreso' ? ART['otros:ingreso'] : tag)
}

/** El color fuerte del tipo (para la barra que lo acompaña). */
export const categoryColor = (name: string, kind: ArtKind = 'gasto') => artOf(name, kind).tone.main

export function CategoryArt({ name, kind = 'gasto', size = 40, className = '' }: { name: string; kind?: ArtKind; size?: number; className?: string }) {
  const art = artOf(name, kind)
  return (
    <span className={`cat-art ${className}`} style={{ width: size, height: size, background: art.tone.bg }} aria-hidden="true">
      <svg viewBox="0 0 48 48" width="100%" height="100%">
        {art.draw(art.tone)}
      </svg>
    </span>
  )
}

/** Palabras que no cuentan para las iniciales de un comercio. */
const SKIP = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'sa', 'sac', 'saa', 'srl', 'eirl', 'sociedad', 'anonima', 'cerrada'])

/** «Plaza Vea» → PV, «Tambo» → T, «Tanta Larcomar (cinco…)» → TL. */
export function initialsOf(name: string): string {
  const words = name
    .replace(/\([^)]*\)?/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    // Un número suelto (el de una cuenta, el de una tienda) no es una inicial.
    .filter((word) => word && !/^\d+$/.test(word) && !SKIP.has(plain(word)))
  const picked = (words.length ? words : name.trim().split(/\s+/)).slice(0, 2)
  return picked.map((word) => word[0]?.toUpperCase() || '').join('')
}

/**
 * La imagen de un comercio (o de una persona, en una transferencia): sus iniciales sobre el color de
 * su tipo de gasto y, si hay espacio, la imagen del tipo como distintivo. No se usan logos: son
 * marcas de cada empresa; esto es propio de Juntay y sirve para cualquier comercio.
 */
export function MerchantArt({ name, category, kind = 'gasto', size = 40, badge = size >= 36 }: { name: string; category: string; kind?: ArtKind; size?: number; badge?: boolean }) {
  // «Cuenta ···1234» no es el nombre de nadie: una transferencia así lleva la imagen de su tipo.
  const initials = /^cuenta\b/i.test(name.trim()) ? '' : initialsOf(name)
  // Sin nombre de comercio se muestra la imagen del tipo.
  if (!initials)
    return (
      <span className="shop-art" style={{ width: size, height: size }} aria-hidden="true">
        <CategoryArt name={category} kind={kind} size={size} />
      </span>
    )
  const tone = artOf(category, kind).tone
  return (
    <span className="shop-art" style={{ width: size, height: size }} aria-hidden="true">
      <span className="shop-art-tile" style={{ background: tone.bg, color: tone.main, fontSize: Math.round(size * (initials.length > 1 ? 0.38 : 0.46)) }}>
        {initials}
      </span>
      {badge ? <CategoryArt name={category} kind={kind} size={Math.round(size * 0.46)} className="shop-art-badge" /> : null}
    </span>
  )
}
