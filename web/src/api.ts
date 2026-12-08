import type { Bootstrap, EventCategory, EventSummary, EventType, FinDraft, FinEntry, FinKind, FinState, InboxMail, InboxPhoto, MailPlan, TaskOption, PresenceStats, ScrapedQuote, SecretState, User } from './types'

/** Por qué el servidor no deja pasar: falta iniciar sesión, unirse al evento o el evento no existe. */
export type GateReason = 'login' | 'join' | 'no-event'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly reason?: GateReason,
  ) {
    super(message)
  }
}

// Evento en curso: todas sus llamadas van a /api/e/<slug>/…
let eventSlug = ''
export function setEventSlug(slug: string) {
  eventSlug = slug
}
export const eventPath = (path: string) => `/api/e/${eventSlug}${path}`

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { ...(init?.body ? { 'Content-Type': 'application/json' } : {}) }
  const slow = /\/(?:scan|ocr|gmail|cargo)\b/.test(path)
  const signal = init?.signal ?? (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(slow ? 65_000 : 25_000) : undefined)

  let response: Response
  try {
    response = await fetch(path, { ...init, signal, headers: { ...headers, ...(init?.headers as Record<string, string>) } })
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ApiError('El servidor tardó demasiado en responder. Intenta de nuevo.')
    }
    throw new ApiError('No hay conexión con el servidor')
  }

  // La app se mudó de dirección (dominio propio): salta a la nueva en la misma página.
  if (response.status === 421) {
    const body = (await response.json().catch(() => ({}))) as { moved?: string }
    if (body.moved && /^https:\/\//.test(body.moved)) {
      window.location.replace(body.moved + window.location.pathname + window.location.search + window.location.hash)
    }
    throw new ApiError('La app se mudó a otra dirección', 421)
  }

  if (!response.ok) {
    let message = `Error ${response.status}`
    let reason: GateReason | undefined
    try {
      const body = (await response.json()) as { error?: string; reason?: GateReason }
      if (body?.error) message = body.error
      reason = body?.reason
    } catch {
      /* respuesta sin JSON */
    }
    throw new ApiError(message, response.status, reason)
  }

  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })

export const api = {
  bootstrap: () => request<Bootstrap>(eventPath('/bootstrap')),
  claim: (memberId: number | null) => request<{ member_id: number }>(eventPath('/claim'), json({ member_id: memberId })),
  changeCode: (code: string) => request<{ ok: boolean }>(eventPath('/code'), { method: 'PATCH', body: JSON.stringify({ code }) }),

  createTask: (body: Record<string, unknown>) => request<{ task: Bootstrap['tasks'][number] }>(eventPath('/tasks'), json(body)),
  updateTask: (id: number, body: Record<string, unknown>) =>
    request<{ task: Bootstrap['tasks'][number] }>(eventPath(`/tasks/${id}`), { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTask: (id: number) => request<{ ok: boolean }>(eventPath(`/tasks/${id}`), { method: 'DELETE' }),
  addChecklistItem: (taskId: number, title: string) =>
    request<{ item: Bootstrap['tasks'][number]['checklist'][number] }>(eventPath(`/tasks/${taskId}/checklist`), json({ title })),
  updateChecklistItem: (id: number, body: Record<string, unknown>) =>
    request<{ item: Bootstrap['tasks'][number]['checklist'][number] }>(eventPath(`/checklist/${id}`), {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteChecklistItem: (id: number) => request<{ ok: boolean }>(eventPath(`/checklist/${id}`), { method: 'DELETE' }),
  createTaskOption: (taskId: number, body: { title: string; detail?: string; price?: number; image_url?: string }) =>
    request<{ option: TaskOption }>(eventPath(`/tasks/${taskId}/options`), json(body)),
  voteTaskOption: (optionId: number) =>
    request<{ ok: boolean; option: TaskOption }>(eventPath(`/options/${optionId}/vote`), { method: 'POST' }),
  setOptionWinner: (optionId: number, isWinner: boolean) =>
    request<{ ok: boolean; option: TaskOption }>(eventPath(`/options/${optionId}/winner`), {
      method: 'PATCH',
      body: JSON.stringify({ is_winner: isWinner ? 1 : 0 }),
    }),
  deleteTaskOption: (optionId: number) => request<{ ok: boolean }>(eventPath(`/options/${optionId}`), { method: 'DELETE' }),

  createAgreement: (body: Record<string, unknown>) =>
    request<{ agreement: Bootstrap['agreements'][number] }>(eventPath('/agreements'), json(body)),
  updateAgreement: (id: number, body: Record<string, unknown>) =>
    request<{ agreement: Bootstrap['agreements'][number] }>(eventPath(`/agreements/${id}`), {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteAgreement: (id: number) => request<{ ok: boolean }>(eventPath(`/agreements/${id}`), { method: 'DELETE' }),

  createMember: (body: Record<string, unknown>) =>
    request<{ member: Bootstrap['members'][number] }>(eventPath('/members'), json(body)),
  updateMember: (id: number, body: Record<string, unknown>) =>
    request<{ member: Bootstrap['members'][number] }>(eventPath(`/members/${id}`), { method: 'PATCH', body: JSON.stringify(body) }),
  deleteMember: (id: number) => request<{ ok: boolean }>(eventPath(`/members/${id}`), { method: 'DELETE' }),

  createBudget: (body: Record<string, unknown>) =>
    request<{ item: Bootstrap['budget'][number] }>(eventPath('/budget'), json(body)),
  updateBudget: (id: number, body: Record<string, unknown>) =>
    request<{ item: Bootstrap['budget'][number] }>(eventPath(`/budget/${id}`), { method: 'PATCH', body: JSON.stringify(body) }),
  deleteBudget: (id: number) => request<{ ok: boolean }>(eventPath(`/budget/${id}`), { method: 'DELETE' }),
  getReceipt: (id: number) => request<{ receipt_url: string }>(eventPath(`/budget/${id}/receipt`)),
  validateBudget: (id: number, validated = true) =>
    request<{ ok: boolean }>(eventPath(`/budget/${id}/validate`), json({ validated })),

  updateSettings: (body: Record<string, unknown>) =>
    request<{ settings: Bootstrap['settings'] }>(eventPath('/settings'), { method: 'PATCH', body: JSON.stringify(body) }),
  importData: (data: unknown) => request<Bootstrap>(eventPath('/import'), json(data)),
  logActivity: (body: { entity?: string; action?: string; detail: string; entityId?: number }) =>
    request<{ ok: boolean }>(eventPath('/activity'), json(body)),
  pingPresence: (view?: string) => request<{ ok: boolean }>(eventPath('/presence'), json({ view })),
  getPresenceStats: () => request<PresenceStats>(eventPath('/presence/stats')),
  scrapeQuoteImage: (image: string) => request<ScrapedQuote>(eventPath('/ocr/scrape'), json({ image })),
}

const secretPost = (path: string, body: unknown = {}) => request<SecretState>(eventPath(`/secreto${path}`), json(body))

/** Amigo secreto: cada llamada devuelve el juego tal como lo ve quien pregunta. */
export const secreto = {
  get: () => request<SecretState>(eventPath('/secreto')),
  save: (body: Record<string, unknown>) => request<SecretState>(eventPath('/secreto'), { method: 'PUT', body: JSON.stringify(body) }),
  cancel: () => request<SecretState>(eventPath('/secreto'), { method: 'DELETE' }),
  join: () => secretPost('/join'),
  leave: (memberId?: number) => secretPost('/leave', { member_id: memberId }),
  addWish: (body: { title: string; link?: string; price?: number; photo_url?: string }) => secretPost('/wishes', body),
  wishPhoto: (id: number) => request<{ photo_url: string }>(eventPath(`/secreto/wishes/${id}/photo`)),
  removeWish: (id: number) => request<SecretState>(eventPath(`/secreto/wishes/${id}`), { method: 'DELETE' }),
  setExclusions: (pairs: [number, number][]) =>
    request<SecretState>(eventPath('/secreto/exclusions'), { method: 'PUT', body: JSON.stringify({ pairs }) }),
  draw: () => secretPost('/draw'),
  reopen: () => secretPost('/reopen'),
  seen: () => secretPost('/seen'),
  gift: (ready: boolean) => secretPost('/gift', { ready }),
  guess: (memberId: number | null) => secretPost('/guess', { member_id: memberId }),
  message: (to: 'receiver' | 'giver', body: string, kind: 'mensaje' | 'endulzada' = 'mensaje') => secretPost('/messages', { to, body, kind }),
  read: (thread: 'receiver' | 'giver') => secretPost('/read', { thread }),
  reveal: () => secretPost('/reveal'),
}




/** Finanzas personales de la cuenta: ingresos, gastos e inversiones. */
export const finanzas = {
  list: (month: string) => request<FinState>(`/api/finanzas?mes=${encodeURIComponent(month)}`),
  /** Varios meses a la vez, para el panel (desde y hasta en AAAA-MM, inclusive). */
  range: (from: string, to: string) => request<FinState>(`/api/finanzas?desde=${encodeURIComponent(from)}&hasta=${encodeURIComponent(to)}`),
  /** merged: ese pago ya estaba anotado por la otra vía (boleta o aviso del banco) y se unieron en uno. mail_id: el correo del que sale. */
  create: (body: Partial<FinEntry> & { kind: FinKind; source?: string; mail_id?: number | null }) => request<{ id: number; merged: boolean }>('/api/finanzas/entries', json(body)),
  /** Confirma los movimientos que se anotaron solos desde un correo. */
  reviewed: (ids: number[]) => request<{ ok: boolean }>('/api/finanzas/revisados', json({ ids })),
  update: (id: number, body: Partial<FinEntry>) => request<{ ok: boolean }>(`/api/finanzas/entries/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: number) => request<{ ok: boolean }>(`/api/finanzas/entries/${id}`, { method: 'DELETE' }),
  /** «Fue a una cuenta mía»: quita de los gastos las transferencias a esa cuenta y la recuerda. */
  own: (id: number) => request<{ ok: boolean; label: string; removed: number }>(`/api/finanzas/entries/${id}/propia`, { method: 'POST' }),
  /** Deja de tratar una cuenta como propia. */
  removeOwn: (key: string) => request<{ ok: boolean }>('/api/finanzas/cuentas-propias', { method: 'DELETE', body: JSON.stringify({ key }) }),
  doc: (id: number) => request<{ mime: string; data: string }>(`/api/finanzas/docs/${id}`),
  /** Lee una boleta: devuelve un borrador para revisar (no guarda el movimiento). */
  scan: (body: { kind: 'ingreso' | 'gasto'; file: string; text?: string; image?: string; taken_at?: string }) =>
    request<{ doc_id: number; source: 'ocr' | 'ia' | 'manual'; warning: string; draft: FinDraft | null }>('/api/finanzas/scan', json(body)),
  /** Lee el texto de un correo reenviado: la lectura dice si es un gasto o un ingreso. */
  scanMail: (id: number) =>
    request<{ kind: 'ingreso' | 'gasto'; doc_id: null; source: 'ocr' | 'ia' | 'manual'; warning: string; draft: FinDraft | null }>('/api/finanzas/scan-mail', json({ id })),
  /** Enlace para descargar en CSV los movimientos de un mes (o todos si no se pasa mes). */
  exportCsv: (month?: string) => (month ? `/api/finanzas/export.csv?mes=${encodeURIComponent(month)}` : '/api/finanzas/export.csv'),
}

/** Fotos por ordenar: se toman con la cámara y después van a las finanzas o a un evento. */
export const fotos = {
  list: () => request<{ photos: InboxPhoto[]; max: number }>('/api/fotos'),
  add: (file: string, takenAt?: string) => request<{ photo: InboxPhoto }>('/api/fotos', json({ file, ...(takenAt ? { taken_at: takenAt } : {}) })),
  /** Dirección de la imagen, para una etiqueta <img> o para descargarla. */
  image: (id: number) => `/api/fotos/${id}/imagen`,
  mark: (id: number, body: { finanzas?: true; event?: string }) => request<{ photo: InboxPhoto }>(`/api/fotos/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: number) => request<{ ok: boolean }>(`/api/fotos/${id}`, { method: 'DELETE' }),
}

export interface PlanBudget {
  plan: string
  label: string
  price: number
  cap: number
  spent: number
  left: number
  /** Hasta cuándo vale el plan pagado ('' si es el gratis o no vence). */
  until?: string
}
export interface PlanOffer extends MailPlan {
  periods: { id: 'mes' | 'anio'; label: string; months: number; amount_cents: number }[]
}

/** Pago de los planes con Culqi. enabled: false si el servidor no tiene las llaves (los planes se piden por correo). */
export const pagos = {
  config: () => request<{ enabled: boolean; public_key: string; email: string; current: PlanBudget; offers: PlanOffer[] }>('/api/pagos'),
  /** review: el banco pide autenticar la tarjeta (3DS); se repite con auth_3ds. */
  charge: (body: { plan: string; period: string; token: string; device_id?: string; auth_3ds?: Record<string, string> }) =>
    request<{ ok?: boolean; review?: boolean; amount_cents?: number; current?: PlanBudget }>('/api/pagos/cargo', json(body)),
}

/** Correos por revisar: lo que la persona reenvía a su dirección privada (banco, Yape, delivery). */
export const correo = {
  /** enabled: false si el servidor no tiene configurada la recepción de correos. */
  /** auto: los correos se leen y se anotan solos al llegar. */
  /** welcome: todavía no respondió la invitación a traer sus pagos de los últimos 2 meses. */
  list: () =>
    request<{
      enabled: boolean
      auto: boolean
      ai?: boolean
      forwarding?: boolean
      forwarding_active?: boolean
      last_inbound_at?: string
      address: string
      mails: InboxMail[]
      max: number
      welcome?: boolean
      welcome_answer?: '' | 'si' | 'no'
      /** El cliente de Google para pedir permiso de leer Gmail ('' si no se ofrece) y cuántos días se leen. */
      gmail?: string
      gmail_days?: number
      gmail_sync_at?: string
      apps_rescanned?: boolean
      /** El plan de la persona y lo que lleva consumido en lecturas con IA este mes (dólares). */
      plan?: PlanBudget
      plans?: MailPlan[]
    }>('/api/correo'),
  /** Sincroniza los avisos de pago de Gmail con la llave que dio Google (total: cuántos nuevos encontró). */
  gmail: (accessToken: string, days?: number, force = false) =>
    request<{ id: number | null; total: number; checked?: number; up_to_date?: boolean; gmail_sync_at?: string }>(
      '/api/correo/gmail',
      json({ access_token: accessToken, ...(days ? { days } : {}), ...(force ? { force: true } : {}) }),
    ),
  /** Desconecta el Gmail de la persona y revoca la llave si sigue activa. */
  disconnectGmail: (accessToken?: string) => request<{ ok: boolean }>('/api/correo/gmail/desconectar', json({ access_token: accessToken || '' })),
  /** La respuesta a esa invitación. */
  welcome: (answer: 'si' | 'no') => request<{ ok: boolean }>('/api/correo/bienvenida', json({ answer })),
  get: (id: number) => request<{ mail: InboxMail & { body: string; doc_name: string } }>(`/api/correo/${id}`),
  /** Dirección del PDF adjunto, para descargarlo. */
  document: (id: number) => `/api/correo/${id}/documento`,
  /** Anota que el correo ya está en Mis finanzas (entryId: el movimiento en que quedó). */
  mark: (id: number, entryId?: number) => request<{ mail: InboxMail }>(`/api/correo/${id}`, { method: 'PATCH', body: JSON.stringify({ finanzas: true, entry_id: entryId }) }),
  remove: (id: number) => request<{ ok: boolean }>(`/api/correo/${id}`, { method: 'DELETE' }),
  /** Cambia la dirección: la anterior deja de recibir. */
  renew: () => request<{ address: string }>('/api/correo/direccion', { method: 'POST' }),
}

/** Juntay: cuentas y eventos (fuera de un evento). */
export const platform = {
  /** gmailRead: se ofrece conectar Gmail para leer, una vez, los avisos de pago del último mes. */
  config: () => request<{ googleClientId: string; nameLogin: boolean; emailVerify: boolean; gmailRead?: boolean }>('/api/config'),
  /** Manda un código de 6 dígitos y un enlace al correo. */
  startEmail: (name: string, email: string, commercial: boolean, next: string) =>
    request<{ ok: boolean }>('/api/auth/email/start', json({ name, email, commercial, next })),
  /** Entra con el código (y el correo) o con el enlace del correo. */
  verifyEmail: (body: { email?: string; code?: string; token?: string }) =>
    request<{ user: User; next: string }>('/api/auth/email/verify', json(body)),
  me: () => request<{ user: User | null; events: EventSummary[] }>('/api/me'),
  /** commercial: la casilla opcional de uso comercial de los datos, tal como estaba al entrar. */
  loginGoogle: (credential: string, commercial = false) => request<{ user: User }>('/api/auth/google', json({ credential, commercial })),
  loginName: (name: string, email: string, commercial: boolean) => request<{ user: User }>('/api/auth/name', json({ name, email, commercial })),
  /** Qué autorizó la persona: uso comercial de sus datos (y desde cuándo) o solo novedades por correo. */
  permissions: () => request<{ commercial: boolean; commercial_at: string; news: boolean }>('/api/me/permisos'),
  setPermissions: (commercial: boolean) =>
    request<{ commercial: boolean; commercial_at: string; news: boolean }>('/api/me/permisos', { method: 'PATCH', body: JSON.stringify({ commercial }) }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  createEvent: (body: { name: string; date: string; time: string; location: string; guests: number; code: string; type: EventType; category: EventCategory }) =>
    request<{ slug: string }>('/api/events', json(body)),
  publicEvent: (slug: string) => request<EventSummary>(`/api/events/${encodeURIComponent(slug)}/public`),
  join: (slug: string, code: string) => request<{ ok: boolean }>(`/api/events/${encodeURIComponent(slug)}/join`, json({ code })),
}
