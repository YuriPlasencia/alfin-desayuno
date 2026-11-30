import { useCallback, useEffect, useState } from 'react'
import { correo } from '../api'
import { sendInboxMailToFinanzas } from '../lib/shared'
import type { InboxMail } from '../types'
import { Button, Icon, Modal } from './ui'

const when = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * Correos de pagos: la persona reenvía a su dirección privada el aviso de su banco, la constancia
 * de Yape o Plin o el recibo de un delivery, y desde aquí lo lleva a Mis finanzas. Juntay no entra
 * a su buzón: solo ve lo que ella reenvía. No aparece si el servidor no recibe correos.
 */
export function MailInbox() {
  const [box, setBox] = useState<{ address: string; mails: InboxMail[] } | null>(null)
  const [shown, setShown] = useState(false)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<InboxMail | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    return correo
      .list()
      .then((result) => {
        if (result.enabled) setBox({ address: result.address, mails: result.mails })
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  if (!box) return null

  const pending = box.mails.filter((mail) => !mail.finanzas_at).length
  const total = box.mails.length
  const hint = !total ? 'Reenvía los de tu banco, Yape o delivery' : pending ? `${pending} por revisar` : total === 1 ? '1 correo guardado' : `${total} correos guardados`

  const copy = async () => {
    setError(null)
    try {
      await navigator.clipboard.writeText(box.address)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('No se pudo copiar. Mantén presionada la dirección y elige Copiar.')
    }
  }

  const renew = async () => {
    setBusy(true)
    setError(null)
    try {
      const { address } = await correo.renew()
      setBox((current) => (current ? { ...current, address } : current))
      setRenewing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la dirección')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mail-inbox" aria-label="Correos de pagos">
      <button className={`shot-tile ${shown ? 'is-open' : ''}`} onClick={() => setShown((current) => !current)} aria-expanded={shown} aria-controls="correos-lista">
        <span className="shot-tile-icon">
          <Icon name="mail" size={22} />
        </span>
        <span className="shot-tile-text">
          <strong>Correos de pagos</strong>
          <span className="muted small">{hint}</span>
        </span>
        {pending ? <span className="photos-link-count">{pending}</span> : null}
        <Icon name="chevronDown" size={17} className="shot-tile-caret" />
      </button>
      {shown ? (
        <div id="correos-lista" className="mail-panel">
          <div className="mail-how">
            <p className="small">
              Reenvía a esta dirección el correo de un pago: el aviso de tu banco, la constancia de Yape o Plin, el recibo de un delivery. Juntay solo ve lo que tú le reenvías.
            </p>
            <div className="mail-address">
              <code>{box.address}</code>
              <Button variant="soft" size="sm" icon={copied ? 'check' : 'clipboard'} onClick={() => void copy()}>
                {copied ? 'Copiada' : 'Copiar'}
              </Button>
            </div>
            {error ? (
              <p className="gate-error" role="alert">
                {error}
              </p>
            ) : null}
            <details className="mail-help small">
              <summary>Que lleguen solos, sin reenviar cada uno</summary>
              <p>
                En Gmail o en Outlook puedes crear una regla que reenvíe a esta dirección los correos de tu banco o de tu app de delivery. Si te piden confirmar la dirección, el correo de
                confirmación llega a esta lista: ábrelo y copia el código.
              </p>
              {renewing ? (
                <div className="mail-renew">
                  <p>La dirección actual deja de recibir. Si creaste una regla de reenvío, tendrás que ponerle la nueva.</p>
                  <div className="btn-group">
                    <Button variant="danger" size="sm" disabled={busy} onClick={() => void renew()}>
                      Sí, cambiarla
                    </Button>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRenewing(false)}>
                      Volver
                    </Button>
                  </div>
                </div>
              ) : (
                <p>
                  ¿Tu dirección llegó a manos de otra persona?{' '}
                  <button className="link-btn" onClick={() => setRenewing(true)}>
                    Cambiar dirección
                  </button>
                </p>
              )}
            </details>
          </div>

          <div className="mail-list-head">
            <p className="photo-inbox-count small">
              {!total
                ? 'Todavía no llega ningún correo. Reenvía el primero y toca Actualizar.'
                : pending
                  ? `${pending} ${pending === 1 ? 'correo por revisar' : 'correos por revisar'}. Toca uno para llevarlo a tus finanzas.`
                  : 'Ya revisaste todos tus correos. Quita los que no necesites.'}
            </p>
            <Button variant="ghost" size="sm" icon="refresh" disabled={loading} onClick={() => void load()}>
              {loading ? 'Actualizando…' : 'Actualizar'}
            </Button>
          </div>
          {total ? (
            <ul className="mail-list">
              {box.mails.map((mail) => (
                <li key={mail.id}>
                  <button className="mail-row" onClick={() => setOpen(mail)}>
                    <span className="mail-row-text">
                      <strong>{mail.subject || 'Sin asunto'}</strong>
                      <span className="small muted">
                        {mail.sender} · {when(mail.created_at)}
                      </span>
                      {mail.preview ? <span className="small muted">{mail.preview}</span> : null}
                    </span>
                    {mail.finanzas_at ? <span className="badge tone-info">En finanzas</span> : <span className="badge tone-warning">Por revisar</span>}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {open ? (
        <MailActions
          mail={open}
          onClose={() => setOpen(null)}
          onRemoved={() => {
            setBox((current) => (current ? { ...current, mails: current.mails.filter((mail) => mail.id !== open.id) } : current))
            setOpen(null)
          }}
        />
      ) : null}
    </section>
  )
}

function MailActions({ mail, onClose, onRemoved }: { mail: InboxMail; onClose: () => void; onRemoved: () => void }) {
  const [body, setBody] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    correo
      .get(mail.id)
      .then((result) => {
        if (alive) setBody(result.mail.body)
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'No se pudo abrir el correo')
      })
    return () => {
      alive = false
    }
  }, [mail.id])

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await correo.remove(mail.id)
      onRemoved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo quitar')
      setBusy(false)
    }
  }

  const notes = [
    mail.has_doc ? 'Trae un PDF adjunto: al llevarlo a tus finanzas se lee ese archivo.' : '',
    mail.photos ? `${mail.photos === 1 ? 'Su foto adjunta está' : `Sus ${mail.photos} fotos adjuntas están`} en Mis fotos.` : '',
    mail.finanzas_at ? `Lo llevaste a tus finanzas el ${when(mail.finanzas_at)}.` : '',
  ].filter(Boolean)

  return (
    <Modal open onClose={onClose} title={mail.subject || 'Sin asunto'} description={`De ${mail.sender} · ${when(mail.created_at)}`}>
      <div className="photo-actions">
        {/* El correo se muestra como texto, nunca como HTML: es contenido que viene de fuera. */}
        {body === null && !error ? (
          <div className="splash-inline">
            <span className="spinner" />
          </div>
        ) : body ? (
          <pre className="mail-body">{body}</pre>
        ) : body === '' ? (
          <p className="small muted">Este correo no trae texto.</p>
        ) : null}
        {notes.length ? <p className="small muted">{notes.join(' ')}</p> : null}
        {error ? (
          <p className="gate-error" role="alert">
            {error}
          </p>
        ) : null}
        {confirming ? (
          <div className="photo-events">
            <p className="small">Se borra el correo de esta lista. Lo que ya guardaste en tus finanzas no cambia.</p>
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>
              Sí, quitar el correo
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Volver
            </Button>
          </div>
        ) : (
          <>
            <Button icon="wallet" disabled={busy} onClick={() => sendInboxMailToFinanzas(mail.id)}>
              {mail.finanzas_at ? 'Llevar otra vez a mis finanzas' : 'A mis finanzas'}
            </Button>
            <Button variant="ghost" icon="trash" disabled={busy} onClick={() => setConfirming(true)}>
              Quitar de la lista
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}
