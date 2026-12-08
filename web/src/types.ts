export type TaskStatus = 'pendiente' | 'en_curso' | 'bloqueada' | 'hecha'
export type Priority = 'alta' | 'media' | 'baja'
export type AgreementStatus = 'propuesto' | 'acordado' | 'cumplido'
export type BudgetKind = 'ingreso' | 'gasto'
export type BudgetStatus = 'pendiente' | 'hecho'

export interface Member {
  id: number
  name: string
  role: string
  area: string
  phone: string
  email: string
  color: string
  is_lead: number
  /** Foto de perfil (data URL), vacía si no tiene. */
  photo_url?: string
  position: number
  created_at: string
}

export interface ChecklistItem {
  id: number
  task_id: number
  title: string
  done: number
  position: number
  done_by: number | null
  done_at: string | null
  done_by_name?: string | null
}

export interface TaskOption {
  id: number
  task_id: number
  title: string
  detail: string
  price: number
  image_url: string
  created_by: number | null
  created_by_name: string
  is_winner: number
  created_at: string
  votes: number[]
  vote_count: number
}

export interface Task {
  id: number
  title: string
  detail: string
  area: string
  status: TaskStatus
  priority: Priority
  due_date: string | null
  position: number
  created_at: string
  updated_at: string
  assignees: number[]
  checklist: ChecklistItem[]
  checklist_total: number
  checklist_done: number
  options?: TaskOption[]
}

export interface Agreement {
  id: number
  title: string
  detail: string
  status: AgreementStatus
  owner_id: number | null
  owner_name?: string | null
  due_date: string | null
  created_at: string
  updated_at: string
}

export interface BudgetItem {
  id: number
  kind: BudgetKind
  concept: string
  amount: number
  status: BudgetStatus
  owner_id: number | null
  owner_name?: string | null
  due_date: string | null
  note: string
  /** Solo llega al pedir la constancia o en el respaldo; en el refresco viene has_receipt. */
  receipt_url?: string
  has_receipt?: number
  /** 'cuota' para el aporte de un integrante. */
  category?: string
  validated_by?: number | null
  validated_by_name?: string | null
  validated_at?: string | null
  /** 'plan' = partida del presupuesto inicial; 'real' = ingreso o gasto ejecutado. */
  stage?: 'plan' | 'real'
  /** Partida del presupuesto inicial a la que corresponde un gasto real. */
  plan_id?: number | null
  /** Foto de actividad (cotización) usada como constancia. */
  option_id?: number | null
  created_at: string
}


export interface LogEntry {
  id: number
  actor_id: number | null
  actor_name: string
  entity: string
  entity_id: number | null
  action: string
  detail: string
  created_at: string
}

export interface EventSettings {
  id: number
  event_name: string
  event_date: string
  event_time: string
  location: string
  guests: number
  team_size: number
  note: string
  treasurer_id?: number | null
  /** Elegidos al crear el evento ('' en eventos de antes). */
  event_type?: EventType | ''
  event_category?: EventCategory | ''
  updated_at: string
}

export interface Bootstrap {
  settings: EventSettings
  members: Member[]
  tasks: Task[]
  agreements: Agreement[]
  budget: BudgetItem[]
  log: LogEntry[]
  serverTime: string
  /** Contador de cambios del servidor (para notar avisos perdidos). */
  seq?: number
  slug?: string
  /** La cuenta que entra: su rol en el evento y qué imán es. */
  me?: {
    user: User
    role: 'admin' | 'member'
    member_id: number | null
    /** Imanes ya ligados a alguna cuenta. */
    claimed: number[]
  }
  /** Amigo secreto: solo el resumen (las parejas nunca viajan aquí). */
  secreto?: SecretSummary | null
}

export type SecretStatus = 'armando' | 'sorteado' | 'revelado'

export interface SecretSummary {
  status: SecretStatus
  title: string
  deliver_date: string
  count: number
  joined: boolean
  /** Mensajes anónimos sin leer. */
  unread: number
  /** Ya hubo sorteo y todavía no abre su papelito. */
  pending: boolean
}

export interface SecretGame {
  status: SecretStatus
  title: string
  budget_min: number
  budget_max: number
  deliver_date: string
  deliver_time: string
  place: string
  rules: string
  /** Endulzadas: detalles anónimos mientras llega el día. */
  sweets: number
  created_by: number | null
  drawn_at: string | null
  revealed_at: string | null
}

export interface SecretWish {
  id: number
  title: string
  link: string
  price: number
  /** La foto se pide aparte con secreto.wishPhoto(id). */
  has_photo: boolean
}

export interface SecretMessage {
  id: number
  mine: boolean
  kind: 'mensaje' | 'endulzada'
  body: string
  created_at: string
}

export interface SecretState {
  game: SecretGame | null
  can_manage: boolean
  participants: { member_id: number; wishes: number; seen: boolean; gift_ready: boolean; guessed: boolean }[]
  exclusions: [number, number][]
  me: {
    member_id: number
    wishes: SecretWish[]
    /** A quién le regalas (solo tú lo recibes). */
    receiver: { member_id: number; wishes: SecretWish[] } | null
    seen: boolean
    gift_ready: boolean
    guess_id: number | null
    to_receiver: SecretMessage[]
    from_giver: SecretMessage[]
    unread_to_receiver: number
    unread_from_giver: number
  } | null
  /** Tu nombre se apuntó desde otra cuenta. */
  locked: boolean
  reveal: { giver_id: number; receiver_id: number }[] | null
  guesses?: { member_id: number; guess_id: number | null }[] | null
}

export const AREAS = [
  'Coordinación',
  'Finanzas',
  'Compras',
  'Cocina',
  'Logística',
  'Ambientación',
  'Servicio',
  'Comunicación',
  'Regalos',
  'Dinámicas',
] as const

export const AREA_COLORS: Record<string, string> = {
  Coordinación: '#E4572E',
  Finanzas: '#2F8F5B',
  Compras: '#D98E04',
  Cocina: '#C2412D',
  Logística: '#3B6EA5',
  Ambientación: '#8B5CF6',
  Servicio: '#0E7490',
  Comunicación: '#A16207',
  Regalos: '#DB2777',
  Dinámicas: '#1D3FBF',
}

export interface PresenceMember {
  id: number
  name: string
  color: string
  role: string
  is_lead: number
  is_online: boolean
  last_seen_at: string | null
  device: string
  total_visits: number
  last_view: string
  actions_count: number
}

export interface RecentPageView {
  id: number
  member_id: number | null
  member_name: string
  view_name: string
  device: string
  created_at: string
}

export interface PresenceStats {
  summary: {
    total: number
    online: number
    active_today: number
    never: number
  }
  members: PresenceMember[]
  recent_views: RecentPageView[]
}

export interface ScrapedQuote {
  ok: boolean
  detectedAmount: number | null
  detectedConcept: string
  allPrices: number[]
  rawText: string
  /** Quién dio la lectura: Claude ('ia') o el OCR de respaldo. */
  source?: 'ia' | 'ocr'
  error?: string
  wallet?: string
  operationCode?: string
  paidAt?: string
}



export interface User {
  id: number
  email: string
  name: string
  picture: string
}

/** Un evento de Juntay, como se ve en "Tus eventos". */
/** Tipo elegido al crear el evento ('' en eventos antiguos). */
export type EventType =
  | 'desayuno'
  | 'almuerzo'
  | 'cena'
  | 'cumpleanos'
  | 'paseo'
  | 'fiesta'
  | 'partido'
  | 'secreto'
  | 'mes'
  | 'viaje'
  | 'ahorro'

/** Finanzas personales de la cuenta (no de un evento). */
export type FinKind = 'ingreso' | 'gasto' | 'inversion'

export interface FinLine {
  description: string
  quantity: number
  amount: number
  /** Rubro del producto (gastos) o Ingreso / Descuento (boleta de pago). */
  rubro: string
}

export interface FinEntry {
  id: number
  kind: FinKind
  date: string
  concept: string
  merchant: string
  /** Comercio normalizado (lo calcula el servidor) para agrupar el gasto por tienda. */
  brand: string
  category: string
  amount: number
  current_value: number | null
  note: string
  /** De qué cuenta, tarjeta o billetera salió («BCP Crédito ···1234», «Yape»); '' si no se sabe. */
  account: string
  doc_id: number | null
  has_doc: boolean
  source: 'manual' | 'ocr' | 'ia'
  /** Falso mientras la persona no confirma un movimiento que se anotó solo desde un correo. */
  reviewed: boolean
  /** Tiene el aviso de su banco (lo anotó un correo o un correo se le unió). */
  from_mail: boolean
  /** Es una transferencia de la que se sabe a dónde fue: se puede marcar «fue a una cuenta mía». */
  can_own?: boolean
  /** En una transferencia leída de un correo, los dígitos de la cuenta destino (solo al crearla). */
  to_account?: string
  /** Instante exacto del pago o de la foto (ISO UTC), si se conoce. */
  occurred_at?: string
  lines: FinLine[]
}

export interface FinState {
  month: string
  entries: FinEntry[]
  /** Movimientos anotados solos que faltan confirmar, por mes y tipo (también fuera del mes que se mira). */
  unreviewed: { month: string; kind: FinKind; count: number }[]
  /** Cuentas que la persona marcó como suyas: las transferencias hacia ellas no se anotan como gasto. */
  own_accounts?: { key: string; label: string }[]
  catalog: { gasto: string[]; rubros: string[]; ingreso: string[]; lineasIngreso: string[]; inversion: string[] }
  ai: boolean
}

/** Borrador que devuelve la lectura de una boleta, para revisar antes de guardar. */
export interface FinDraft {
  merchant: string
  to_account?: string
  date: string
  occurred_at?: string
  concept: string
  category: string
  amount: number
  /** La cuenta o tarjeta, cuando la lectura de un correo la trae. */
  account?: string
  lines: FinLine[]
}

/** Para qué se usa el evento. */
export type EventCategory = 'trabajo' | 'familiar' | 'entretenimiento' | 'finanzas'

/** Una foto de la bandeja «por ordenar»: cuándo se tomó y a dónde ya se llevó. */
export interface InboxPhoto {
  id: number
  created_at: string
  taken_at?: string
  finanzas_at: string
  event_slug: string
  event_at: string
}

/** Un correo reenviado a la dirección privada de la persona, a la espera de ir a Mis finanzas. */
/**
 * La lectura de un lote de correos adjuntos. total: los que trajo; done: los ya vistos. De esos:
 * added (anotados), merged (ese pago ya estaba), none (no eran un pago), repeated (ya se habían
 * leído), old (de más de 2 meses), over (pasaron el tope), failed (no se pudieron leer).
 */
export interface MailBundle {
  total: number
  done: number
  added: number
  merged: number
  none: number
  /** Transferencias a una cuenta que la persona marcó como suya: no se anotaron. */
  own?: number
  failed: number
  repeated: number
  old: number
  over: number
  /** No se leyeron: se acabó el consumo de IA del mes en el plan de la persona (plan y cap dicen cuál, en dólares). */
  capped?: number
  plan?: string
  cap?: number
  finished: boolean
  /** Se quedó a medias (el servidor se reinició): reenviarlo sigue donde se quedó. */
  stalled: boolean
  /** 'gmail': no llegó reenviado, se leyó del Gmail de la persona con su permiso. */
  source?: 'gmail'
}

/** Un plan de lectura con IA: lo que cuesta al mes y lo que deja consumir (dólares). */
export interface MailPlan {
  id: string
  label: string
  price: number
  cap: number
}

export interface InboxMail {
  id: number
  sender: string
  subject: string
  /** Si es el correo con el que Gmail pide confirmar el reenvío: su código y la cuenta que lo pidió. */
  confirm: { code: string; account: string } | null
  /** Qué pasó al leerlo solo: se anotó, ese pago ya estaba anotado, no era un pago, o '' si espera a la persona. */
  auto: '' | 'anotado' | 'unido' | 'sin pago' | 'propia' | 'lote'
  /** Si trajo varios correos adjuntos (la importación de los últimos 2 meses): cómo va su lectura. */
  bundle: MailBundle | null
  /** El movimiento de Mis finanzas en que quedó (null si no hay o ya se borró). */
  entry: { id: number; kind: FinKind; date: string; amount: number; merchant: string; account: string } | null
  /** Las primeras palabras del correo. */
  preview: string
  created_at: string
  finanzas_at: string
  /** Trae un PDF adjunto (se lee ese, en vez del texto). */
  has_doc: boolean
  /** Imágenes adjuntas que pasaron a Mis fotos. */
  photos: number
}

export interface EventSummary {
  slug: string
  name: string
  date: string
  time: string
  location: string
  type?: EventType | ''
  category?: EventCategory | ''
  role?: 'admin' | 'member'
}
