import { useCallback, useEffect, useRef, useState } from 'react'
import { fotos } from '../api'
import { compressImageFile, fileTakenAt } from '../lib/image'
import { useLiveTopic } from '../lib/realtime'
import { sendInboxPhotoToEvent, sendInboxPhotoToFinanzas } from '../lib/shared'
import type { EventSummary, InboxPhoto } from '../types'
import { Button, Icon, Modal } from './ui'

/** Dirección de la bandeja de fotos en la portada. */
export const PHOTOS_HREF = '/#fotos'

/** Cuántas fotos esperan destino y cuántas hay en total (null mientras carga o sin sesión). */
export function usePendingPhotos() {
  const [counts, setCounts] = useState<{ pending: number; total: number } | null>(null)
  const load = useCallback(() => {
    fotos
      .list()
      .then(({ photos }) => {
        setCounts({ pending: photos.filter((p) => !p.finanzas_at && !p.event_at).length, total: photos.length })
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useLiveTopic(['fotos'], load)
  return counts
}

/**
 * Enlace de vuelta a la bandeja, para quien tomó varias fotos y quiere seguir ordenándolas.
 * No aparece si la persona no tiene fotos.
 */
export function PendingPhotosLink({ className = 'btn btn-soft btn-sm' }: { className?: string }) {
  const counts = usePendingPhotos()
  if (!counts || !counts.total) return null
  return (
    <a className={`${className} photos-link`} href={PHOTOS_HREF}>
      <Icon name="camera" size={16} />
      {counts.pending ? 'Fotos por ordenar' : 'Mis fotos'}
      {counts.pending ? <span className="photos-link-count">{counts.pending}</span> : null}
    </a>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * Cámara y fotos por ordenar (en Finanzas, `hero`: la cámara en grande con Dashboard y Mis fotos debajo): la persona toma la foto de una boleta o un pago y después
 * decide si va a sus finanzas, a un evento o a los dos.
 */
export function PhotoInbox({
  events,
  hero = false,
  bare = false,
  noCamera = false,
  dashboardHref,
  onGuest,
  opened,
}: {
  events: EventSummary[]
  hero?: boolean
  /** Solo la cámara, sin los botones de Dashboard y Mis fotos (la portada). */
  bare?: boolean
  /** Solo «Mis fotos», sin el botón de la cámara (Mis finanzas ya tiene el suyo, que lee la boleta de una vez). */
  noCamera?: boolean
  dashboardHref?: string
  /** Sin sesión: la cámara y los botones se ven igual, pero al tocarlos se pide entrar. */
  onGuest?: () => void
  /** Una foto recién llegada (del menú Compartir): se abre de una vez la pregunta de a dónde va. */
  opened?: InboxPhoto | null
}) {
  // Las fotos no se muestran de entrada: se abren con «Mis fotos» o al llegar con /#fotos.
  const [shown, setShown] = useState(() => window.location.hash === '#fotos')
  const [saved, setSaved] = useState<InboxPhoto | null>(null)
  const [photos, setPhotos] = useState<InboxPhoto[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<InboxPhoto | null>(opened ?? null)
  useEffect(() => {
    if (opened) setOpen(opened)
  }, [opened])
  const input = useRef<HTMLInputElement>(null)

  const loadPhotos = useCallback(() => {
    if (onGuest) return setPhotos([])
    fotos
      .list()
      .then((result) => setPhotos(result.photos))
      .catch(() => setPhotos([]))
  }, [Boolean(onGuest)])

  useEffect(() => {
    loadPhotos()
  }, [loadPhotos])

  useLiveTopic(['fotos'], loadPhotos)
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    if (photos && window.location.hash === '#fotos') box.current?.scrollIntoView({ block: 'start' })
  }, [photos])

  const add = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      // Comprimida pero legible: después hay que leer las letras chicas de la boleta.
      const [takenAt, image] = await Promise.all([fileTakenAt(file), compressImageFile(file, 1800, 0.85)])
      const { photo } = await fotos.add(image, takenAt)
      setPhotos((current) => [photo, ...(current || [])])
      setSaved(photo)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la foto')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  const pending = (photos || []).filter((photo) => !photo.finanzas_at && !photo.event_at).length
  const eventName = (slug: string) => events.find((event) => event.slug === slug)?.name || 'un evento'

  const total = photos?.length || 0
  const toggleGallery = () => {
    if (onGuest) return onGuest()
    setShown((current) => !current)
    setSaved(null)
  }
  const hint = onGuest ? 'Tus boletas guardadas' : !total ? 'Aquí quedan las que tomes' : pending ? `${pending} por ordenar` : total === 1 ? '1 foto guardada' : `${total} fotos guardadas`

  return (
    <section ref={box} id="fotos" className={`photo-inbox ${hero ? 'is-hero' : ''}`} aria-label="Fotos de boletas">
      {/* capture abre la cámara en el celular; en la computadora, el selector de archivos. */}
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void add(e.target.files?.[0])} />
      {hero ? (
        <>
          {noCamera ? null : (
          <button className="shot" disabled={busy} onClick={() => (onGuest ? onGuest() : input.current?.click())}>
            <span className="shot-lens" aria-hidden="true">
              {busy ? <span className="spinner" /> : <Icon name="camera" size={34} />}
            </span>
            <span className="shot-text">
              <strong>{busy ? 'Guardando la foto…' : 'Tomar foto'}</strong>
              <span>Una boleta, un pago, una constancia. Juntay lee los montos por ti.</span>
            </span>
          </button>
          )}
          {bare ? null : (
          <div className="shot-nav">
            {dashboardHref ? (
              <a
                className="shot-tile"
                href={dashboardHref}
                onClick={(e) => {
                  if (!onGuest) return
                  e.preventDefault()
                  onGuest()
                }}
              >
                <span className="shot-tile-icon">
                  <Icon name="chart" size={22} />
                </span>
                <span className="shot-tile-text">
                  <strong>Dashboard</strong>
                  <span className="muted small">Panel, ingresos, gastos e inversiones</span>
                </span>
                <Icon name="arrowRight" size={17} />
              </a>
            ) : null}
            <button className={`shot-tile ${shown ? 'is-open' : ''}`} onClick={toggleGallery} aria-expanded={shown} aria-controls="fotos-galeria">
              <span className="shot-tile-icon">
                <Icon name="image" size={22} />
              </span>
              <span className="shot-tile-text">
                <strong>Mis fotos</strong>
                <span className="muted small">{hint}</span>
              </span>
              {pending ? <span className="photos-link-count">{pending}</span> : null}
              <Icon name="chevronDown" size={17} className="shot-tile-caret" />
            </button>
          </div>
          )}
        </>
      ) : (
        <div className="photo-inbox-head">
          <div>
            <h2>Guarda tus boletas con una foto</h2>
            <p className="muted small">Tómala ahora y después decides si va a tus finanzas, a un evento o a los dos.</p>
          </div>
          <div className="btn-group">
            {total ? (
              <Button variant="soft" icon="image" onClick={toggleGallery} aria-expanded={shown} aria-controls="fotos-galeria">
                Mis fotos
                {pending ? <span className="photos-link-count">{pending}</span> : null}
              </Button>
            ) : null}
            <Button icon="camera" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? 'Guardando…' : 'Tomar foto'}
            </Button>
          </div>
        </div>
      )}
      {error ? (
        <p className="gate-error" role="alert">
          {error}
        </p>
      ) : null}
      {saved && !shown ? (
        <p className="shot-saved" role="status">
          <Icon name="check" size={17} />
          <span>Foto guardada.</span>
          <button className="link-btn" onClick={() => setOpen(saved)}>
            Decidir a dónde va
          </button>
        </p>
      ) : null}
      {shown ? (
        <div id="fotos-galeria" className="photo-gallery">
          {total ? (
            <>
              <p className="photo-inbox-count small">
                {pending
                  ? `${pending} ${pending === 1 ? 'foto por ordenar' : 'fotos por ordenar'}. Toca una para llevarla a su lugar.`
                  : 'Todas tus fotos ya tienen destino. Quita las que no necesites.'}
              </p>
              <ul className="photo-grid">
                {(photos || []).map((photo) => (
                  <li key={photo.id}>
                    <button className="photo-card" onClick={() => setOpen(photo)} aria-label={`Foto del ${when(photo.created_at)}`}>
                      <img src={fotos.image(photo.id)} alt="" loading="lazy" />
                      <span className="photo-card-foot">
                        <span className="small">{when(photo.created_at)}</span>
                        {photo.finanzas_at ? <span className="badge tone-info">En finanzas</span> : null}
                        {photo.event_at ? <span className="badge tone-neutral">En evento</span> : null}
                        {!photo.finanzas_at && !photo.event_at ? <span className="badge tone-warning">Por ordenar</span> : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted small photo-inbox-count">{photos ? 'Todavía no tienes fotos. Toma la primera.' : 'Cargando tus fotos…'}</p>
          )}
        </div>
      ) : null}
      {open ? (
        <PhotoActions
          photo={open}
          events={events}
          eventName={eventName}
          onClose={() => setOpen(null)}
          onRemoved={() => {
            setPhotos((current) => (current || []).filter((photo) => photo.id !== open.id))
            setOpen(null)
          }}
        />
      ) : null}
    </section>
  )
}

function PhotoActions({
  photo,
  events,
  eventName,
  onClose,
  onRemoved,
}: {
  photo: InboxPhoto
  events: EventSummary[]
  eventName: (slug: string) => string
  onClose: () => void
  onRemoved: () => void
}) {
  const [choosing, setChoosing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar')
      setBusy(false)
    }
  }
  const toEvent = (slug: string) => run(() => sendInboxPhotoToEvent(photo.id, slug))

  return (
    <Modal open onClose={onClose} title="¿A dónde va esta foto?" description={`Tomada el ${when(photo.created_at)}. Puedes llevarla a los dos lugares: se queda aquí hasta que la quites.`}>
      <div className="photo-actions">
        <img src={fotos.image(photo.id)} alt="Foto guardada" />
        {photo.finanzas_at || photo.event_at ? (
          <p className="small muted">
            {[photo.finanzas_at ? `La llevaste a tus finanzas el ${when(photo.finanzas_at)}` : '', photo.event_at ? `La llevaste a ${eventName(photo.event_slug)} el ${when(photo.event_at)}` : '']
              .filter(Boolean)
              .join(' · ')}
            .
          </p>
        ) : null}
        {error ? (
          <p className="gate-error" role="alert">
            {error}
          </p>
        ) : null}
        {choosing ? (
          <div className="photo-events">
            <p className="small muted">Elige el evento:</p>
            {events.map((event) => (
              <Button key={event.slug} variant="outline" disabled={busy} onClick={() => void toEvent(event.slug)}>
                {event.name}
              </Button>
            ))}
            <Button variant="ghost" size="sm" onClick={() => setChoosing(false)}>
              Volver
            </Button>
          </div>
        ) : confirming ? (
          <div className="photo-events">
            <p className="small">Se borra la foto de esta bandeja. Lo que ya guardaste en tus finanzas o en un evento no cambia.</p>
            <Button variant="danger" disabled={busy} onClick={() => void run(() => fotos.remove(photo.id).then(onRemoved))}>
              Sí, quitar la foto
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Volver
            </Button>
          </div>
        ) : (
          <>
            <Button icon="wallet" disabled={busy} onClick={() => sendInboxPhotoToFinanzas(photo.id)}>
              {photo.finanzas_at ? 'Llevar otra vez a mis finanzas' : 'A mis finanzas'}
            </Button>
            {events.length ? (
              <Button variant="soft" icon="users" disabled={busy} onClick={() => (events.length === 1 ? void toEvent(events[0].slug) : setChoosing(true))}>
                {events.length === 1 ? `A ${events[0].name}` : 'A un evento'}
              </Button>
            ) : (
              <p className="small muted">
                <Icon name="info" size={15} /> Para llevarla a un evento, primero crea uno o únete a uno.
              </p>
            )}
            <Button variant="ghost" icon="trash" disabled={busy} onClick={() => setConfirming(true)}>
              Quitar de la bandeja
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}
