import { correo, fotos } from '../api'
import { compressImageFile, fileTakenAt } from './image'
import type { InboxPhoto } from '../types'

const CACHE = 'alfin-compartido'
const KEY = '/compartido/constancia'

/** Si la app se abrió desde el menú Compartir, entrega la imagen recibida (una sola vez). */
export async function takeSharedFile(): Promise<File | null> {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('compartido') || !('caches' in window)) return null
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
  try {
    const cache = await caches.open(CACHE)
    const response = await cache.match(KEY)
    if (!response) return null
    await cache.delete(KEY)
    const blob = await response.blob()
    const name = decodeURIComponent(response.headers.get('X-Nombre') || 'constancia.jpg')
    return new File([blob], name, { type: blob.type || 'image/jpeg' })
  } catch {
    return null
  }
}

/** Deja una imagen donde Presupuesto recoge las compartidas. */
async function stashSharedFile(file: File) {
  const cache = await caches.open(CACHE)
  await cache.put(KEY, new Response(file, { headers: { 'Content-Type': file.type, 'X-Nombre': encodeURIComponent(file.name) } }))
}

/**
 * La imagen que llegó del menú Compartir pasa a Mis fotos, donde la persona decide si va a sus
 * finanzas o a un evento. Devuelve la foto guardada, o null si no llegó ninguna imagen.
 * Si la bandeja no la acepta (está llena) y hay un evento, se abre ese evento con la imagen, como antes.
 */
export async function takeSharedPhoto(fallbackEvent: string): Promise<InboxPhoto | null> {
  const file = await takeSharedFile()
  if (!file) return null
  try {
    const [takenAt, compressed] = await Promise.all([fileTakenAt(file), compressImageFile(file, 1800, 0.85)])
    return (await fotos.add(compressed, takenAt)).photo
  } catch (error) {
    if (!fallbackEvent) throw error
    await stashSharedFile(file)
    window.location.href = `/e/${fallbackEvent}/?compartido=1#/presupuesto`
    return null
  }
}

const INBOX_KEY = 'juntay.fotoParaFinanzas'

async function inboxPhotoFile(id: number): Promise<File> {
  const response = await fetch(fotos.image(id))
  if (!response.ok) throw new Error('Esa foto ya no está en la bandeja')
  const blob = await response.blob()
  return new File([blob], `foto-${id}.jpg`, { type: blob.type || 'image/jpeg' })
}

/**
 * Lleva una foto de la bandeja a un evento: la deja donde Presupuesto recoge las imágenes
 * compartidas y abre el evento, que pregunta si es una cuota o un gasto.
 */
export async function sendInboxPhotoToEvent(id: number, slug: string): Promise<void> {
  if (!('caches' in window)) throw new Error('Este navegador no permite pasar la foto. Súbela desde el evento.')
  await stashSharedFile(await inboxPhotoFile(id))
  await fotos.mark(id, { event: slug })
  window.location.href = `/e/${slug}/?compartido=1#/presupuesto`
}

/** Lleva una foto de la bandeja a Mis finanzas, que la lee y abre el gasto para revisar. */
export function sendInboxPhotoToFinanzas(id: number) {
  try {
    sessionStorage.setItem(INBOX_KEY, String(id))
  } catch {
    /* sin almacenamiento: igual se abre Mis finanzas */
  }
  goToFinanzas('#/gastos')
}

/** La foto de la bandeja pendiente de registrar en Mis finanzas (se entrega una sola vez). */
export async function takeInboxPhotoForFinanzas(): Promise<{ id: number; file: File; takenAt?: string } | null> {
  let id = 0
  try {
    id = Number(sessionStorage.getItem(INBOX_KEY))
    sessionStorage.removeItem(INBOX_KEY)
  } catch {
    return null
  }
  if (!(id > 0)) return null
  const [file, list] = await Promise.all([inboxPhotoFile(id), fotos.list().catch(() => ({ photos: [] as InboxPhoto[] }))])
  const found = list.photos.find((p) => p.id === id)
  return { id, file, takenAt: found?.taken_at || found?.created_at }
}

const MAIL_KEY = 'juntay.correoParaFinanzas'

/** Lleva un correo de la lista a Mis finanzas, que lo lee y abre el movimiento para revisar. */
export function sendInboxMailToFinanzas(id: number) {
  try {
    sessionStorage.setItem(MAIL_KEY, String(id))
  } catch {
    /* sin almacenamiento: igual se abre Mis finanzas */
  }
  goToFinanzas('#/gastos')
}

/** El correo pendiente de registrar en Mis finanzas (se entrega una sola vez). */
export function takeInboxMailForFinanzas(): number | null {
  try {
    const id = Number(sessionStorage.getItem(MAIL_KEY))
    sessionStorage.removeItem(MAIL_KEY)
    return id > 0 ? id : null
  } catch {
    return null
  }
}

const ENTRY_KEY = 'juntay.movimientoParaRevisar'

/** Mis finanzas avisa con este evento que dejaron algo para abrir (una foto, un correo, un movimiento). */
export const FINANZAS_EVENT = 'juntay:finanzas'

/**
 * Va a una pestaña de Mis finanzas, que es la portada (/). Si ya está abierta, solo cambia la
 * pestaña y avisa para que recoja lo que se le dejó; si no, la abre.
 */
export function goToFinanzas(hash: string) {
  if (window.location.pathname === '/') {
    window.location.hash = hash
    window.dispatchEvent(new Event(FINANZAS_EVENT))
  } else window.location.href = `/${hash}`
}

/** Abre en Mis finanzas un movimiento ya guardado (el que anotó un correo), en su mes y su pestaña. */
const IMPORT_KEY = 'juntay.importarCorreos'
export const IMPORT_EVENT = 'juntay:importar-correos'

/** Abre Mis finanzas con la guía para traer los pagos de los últimos 2 meses ya abierta. */
export function openMailImport() {
  try {
    sessionStorage.setItem(IMPORT_KEY, '1')
  } catch {
    /* sin almacenamiento: igual se abre Mis finanzas */
  }
  // La guía está en la pestaña Inicio de Mis finanzas (la portada). Si ya está abierta, la recoge con el evento.
  goToFinanzas('#/')
  window.dispatchEvent(new Event(IMPORT_EVENT))
}

const MAIL_OPEN_KEY = 'juntay.verCorreos'
export const MAIL_EVENT = 'juntay:ver-correos'

/** Abre Mis finanzas con la lista de Correos de pagos desplegada (empezó una lectura de Gmail). */
export function openMailInbox() {
  try {
    sessionStorage.setItem(MAIL_OPEN_KEY, '1')
  } catch {
    /* sin almacenamiento: igual se abre Mis finanzas */
  }
  goToFinanzas('#/')
  window.dispatchEvent(new Event(MAIL_EVENT))
}

/** ¿Hay que desplegar esa lista? Se entrega una sola vez. */
export function takeMailOpen(): boolean {
  try {
    const asked = sessionStorage.getItem(MAIL_OPEN_KEY) === '1'
    sessionStorage.removeItem(MAIL_OPEN_KEY)
    return asked
  } catch {
    return false
  }
}

/** ¿Hay que abrir esa guía? Se entrega una sola vez. */
export function takeMailImport(): boolean {
  try {
    const asked = sessionStorage.getItem(IMPORT_KEY) === '1'
    sessionStorage.removeItem(IMPORT_KEY)
    return asked
  } catch {
    return false
  }
}

export function openEntryInFinanzas(entry: { id: number; kind: string; date: string }) {
  try {
    sessionStorage.setItem(ENTRY_KEY, JSON.stringify({ id: entry.id, month: entry.date.slice(0, 7) }))
  } catch {
    /* sin almacenamiento: igual se abre Mis finanzas */
  }
  goToFinanzas(entry.kind === 'ingreso' ? '#/ingresos' : '#/gastos')
}

/** El movimiento que Mis finanzas debe abrir al cargar; con forget se borra, una vez abierto. */
export function entryForFinanzas(forget = false): { id: number; month: string } | null {
  try {
    const raw = sessionStorage.getItem(ENTRY_KEY)
    if (forget) sessionStorage.removeItem(ENTRY_KEY)
    const value = raw ? JSON.parse(raw) : null
    return value && Number(value.id) > 0 && /^\d{4}-\d{2}$/.test(String(value.month)) ? { id: Number(value.id), month: String(value.month) } : null
  } catch {
    return null
  }
}

/** El PDF adjunto de un correo, como archivo, para leerlo igual que una boleta subida. */
export async function inboxMailDocument(id: number, name: string): Promise<File> {
  const response = await fetch(correo.document(id))
  if (!response.ok) throw new Error('Ese correo ya no tiene su PDF')
  return new File([await response.blob()], name || 'adjunto.pdf', { type: 'application/pdf' })
}

const OPTION_KEY = 'alfin.gastoDesdeFoto'

/** Desde una actividad: abre Presupuesto con el gasto armado a partir de esa foto. */
export function sendPhotoToExpenses(optionId: number) {
  try {
    sessionStorage.setItem(OPTION_KEY, String(optionId))
  } catch {
    /* sin almacenamiento: igual se abre Presupuesto */
  }
  window.location.hash = '#/presupuesto'
}

/** La foto de actividad pendiente de registrar como gasto (se entrega una sola vez). */
export function takePhotoForExpense(): number | null {
  try {
    const raw = sessionStorage.getItem(OPTION_KEY)
    sessionStorage.removeItem(OPTION_KEY)
    const id = Number(raw)
    return id > 0 ? id : null
  } catch {
    return null
  }
}
