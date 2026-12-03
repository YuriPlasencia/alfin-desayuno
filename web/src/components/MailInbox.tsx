import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { correo } from '../api'
import { soles } from '../lib/format'
import { openEntryInFinanzas, sendInboxMailToFinanzas } from '../lib/shared'
import type { InboxMail } from '../types'
import { Button, Icon, Modal } from './ui'

const when = (iso: string) => new Date(iso).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Un texto para copiar (la dirección o un código) con su botón. */
function CopyBox({ value, label, code = false }: { value: string; label: string; code?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
      window.setTimeout(() => setState('idle'), 2500)
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <div className={`mail-address ${code ? 'is-code' : ''}`}>
        <code aria-label={label}>{value}</code>
        <Button variant="soft" size="sm" icon={state === 'copied' ? 'check' : 'clipboard'} onClick={() => void copy()}>
          {state === 'copied' ? (code ? 'Copiado' : 'Copiada') : 'Copiar'}
        </Button>
      </div>
      {state === 'failed' ? (
        <p className="gate-error" role="alert">
          No se pudo copiar. Mantén presionado el texto y elige Copiar.
        </p>
      ) : null}
    </>
  )
}

const Outside = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="link-btn" href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
)

type Provider = 'gmail' | 'outlook'
const PROVIDERS: { id: Provider; label: string }[] = [
  { id: 'gmail', label: 'Gmail' },
  { id: 'outlook', label: 'Outlook' },
]

/**
 * Cómo crear la regla que reenvía sola los correos de pagos, en Gmail y en Outlook. En Gmail hay
 * que confirmar la dirección con un código que llega a esta misma lista: si ya llegó, va en su paso.
 */
function ForwardGuide({ confirm }: { confirm: InboxMail['confirm'] }) {
  const [provider, setProvider] = useState<Provider>('gmail')
  return (
    <>
      <p>
        Crea una regla en tu correo y los avisos de tu banco o de tu app de delivery llegan solos a esta lista. Se hace una vez, desde una computadora: las apps del celular no dejan
        crear estas reglas.
      </p>
      <div className="segmented" role="tablist" aria-label="Tu correo">
        {PROVIDERS.map((item) => (
          <button key={item.id} role="tab" aria-selected={provider === item.id} className={provider === item.id ? 'is-active' : ''} onClick={() => setProvider(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {provider === 'gmail' ? (
        <ol className="steps-list mail-steps">
          <li>
            Abre el <Outside href="https://mail.google.com/mail/u/0/#settings/fwdandpop">reenvío de Gmail</Outside> (Configuración → Ver toda la configuración → Reenvío y correo
            POP/IMAP).
          </li>
          <li>Toca «Agregar una dirección de reenvío», pega tu dirección de Juntay y confirma.</li>
          <li>
            {confirm ? (
              <>
                Gmail te pide un código{confirm.account ? ` para ${confirm.account}` : ''}. Ya llegó: cópialo, pégalo en Gmail y toca «Verificar».
                <CopyBox value={confirm.code} label="Código de confirmación de Gmail" code />
              </>
            ) : (
              <>Gmail manda un código a esta lista. Toca Actualizar, aquí abajo: cuando llegue, aparece en este paso. Pégalo en Gmail y toca «Verificar».</>
            )}
          </li>
          <li>Deja el reenvío general inhabilitado: así no llega todo tu correo, solo lo que elijas en el paso que sigue.</li>
          <li>
            Abre los <Outside href="https://mail.google.com/mail/u/0/#settings/filters">filtros de Gmail</Outside> y crea uno nuevo: en «De» escribe el remitente de los avisos, toca
            «Crear filtro», marca la opción de reenviar a tu dirección de Juntay y guarda.
          </li>
        </ol>
      ) : (
        <ol className="steps-list mail-steps">
          <li>
            Abre las <Outside href="https://outlook.live.com/mail/0/options/mail/rules">reglas de Outlook</Outside> en el navegador (Configuración → Correo → Reglas).
          </li>
          <li>Toca «Agregar nueva regla» y ponle un nombre, por ejemplo «Pagos a Juntay».</li>
          <li>En la condición elige «De» y escribe el remitente de los avisos.</li>
          <li>En la acción elige «Reenviar a» y pega tu dirección de Juntay.</li>
          <li>Guarda. Outlook no pide código: el siguiente aviso ya llega aquí.</li>
        </ol>
      )}
      <p>
        ¿Qué remitente poner? Abre un aviso de pago que ya tengas y copia la dirección de quien lo envía. Repite el último paso por cada banco o app.
        {provider === 'outlook' ? ' Si es la cuenta de tu trabajo, tu empresa puede tener bloqueado el reenvío hacia fuera.' : ''}
      </p>
    </>
  )
}

/**
 * Correos de pagos: la persona reenvía a su dirección privada el aviso de su banco, la constancia
 * de Yape o Plin o el recibo de un delivery, y desde aquí lo lleva a Mis finanzas. Juntay no entra
 * a su buzón: solo ve lo que ella reenvía. No aparece si el servidor no recibe correos.
 */
export function MailInbox() {
  // auto: el servidor lee y anota solo cada correo que llega.
  const [box, setBox] = useState<{ address: string; auto: boolean; mails: InboxMail[] } | null>(null)
  const [shown, setShown] = useState(false)
  const [loading, setLoading] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<InboxMail | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    return correo
      .list()
      .then((result) => {
        if (result.enabled) setBox({ address: result.address, auto: result.auto, mails: result.mails })
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  // El código de Gmail más reciente; cuando llega, la guía se abre sola en su paso.
  const confirm = box?.mails.find((mail) => mail.confirm)?.confirm ?? null
  const confirmCode = confirm?.code
  useEffect(() => {
    if (confirmCode) setGuideOpen(true)
  }, [confirmCode])

  if (!box) return null

  // El correo con el código de Gmail no es un pago: no cuenta entre los que faltan revisar.
  const payments = box.mails.filter((mail) => !mail.confirm)
  // Por revisar: los que no se anotaron solos ni se descartaron por no traer un pago.
  const pending = payments.filter((mail) => !mail.finanzas_at && mail.auto !== 'sin pago').length
  const total = box.mails.length
  const onlyCode = Boolean(confirm) && !payments.length
  const hint = !total ? 'Reenvía los de tu banco, Yape o delivery' : onlyCode ? 'Llegó el código de Gmail' : pending ? `${pending} por revisar` : total === 1 ? '1 correo guardado' : `${total} correos guardados`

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
              Reenvía a esta dirección el correo de un pago: el aviso de tu banco, la constancia de Yape o Plin, el recibo de un delivery.{' '}
              {box.auto ? 'Juntay lo lee y lo anota solo en tus finanzas; tú solo confirmas que esté bien. ' : ''}Juntay solo ve lo que tú le reenvías.
            </p>
            <CopyBox value={box.address} label="Tu dirección de Juntay" />
            {error ? (
              <p className="gate-error" role="alert">
                {error}
              </p>
            ) : null}
            <details className="mail-help small" open={guideOpen} onToggle={(event) => setGuideOpen(event.currentTarget.open)}>
              <summary>Que lleguen solos, sin reenviar cada uno</summary>
              <ForwardGuide confirm={confirm} />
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
                : onlyCode
                  ? 'Llegó el código de Gmail: está en el paso 3 de la guía. Cuando lo uses, quita ese correo.'
                  : pending
                  ? `${pending} ${pending === 1 ? 'correo por revisar' : 'correos por revisar'}. Toca uno para llevarlo a tus finanzas.`
                  : box.auto
                    ? 'Tus correos ya están en tus finanzas. Toca uno para ver cómo quedó.'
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
                    {mail.confirm ? (
                      <span className="badge tone-brand-soft">Código de Gmail</span>
                    ) : mail.auto === 'anotado' ? (
                      <span className="badge tone-success">Anotado solo</span>
                    ) : mail.auto === 'unido' ? (
                      <span className="badge tone-info">Ya estaba anotado</span>
                    ) : mail.auto === 'sin pago' && !mail.finanzas_at ? (
                      <span className="badge tone-muted">No es un pago</span>
                    ) : mail.finanzas_at ? (
                      <span className="badge tone-info">En finanzas</span>
                    ) : (
                      <span className="badge tone-warning">Por revisar</span>
                    )}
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
    mail.finanzas_at && !mail.auto ? `Lo llevaste a tus finanzas el ${when(mail.finanzas_at)}.` : '',
    mail.auto === 'sin pago' && !mail.finanzas_at ? 'Juntay no encontró un pago en este correo. Si lo hay, llévalo a tus finanzas.' : '',
  ].filter(Boolean)
  const entry = mail.entry

  return (
    <Modal open onClose={onClose} title={mail.subject || 'Sin asunto'} description={`De ${mail.sender} · ${when(mail.created_at)}`}>
      <div className="photo-actions">
        {mail.confirm ? (
          <div className="mail-confirm">
            <p className="small">
              Gmail pide este código para reenviar a Juntay los correos{mail.confirm.account ? ` de ${mail.confirm.account}` : ''}. Escríbelo en Gmail, donde agregaste tu dirección, y
              toca «Verificar».
            </p>
            <CopyBox value={mail.confirm.code} label="Código de confirmación de Gmail" code />
            <p className="small muted">Si tú no agregaste esta dirección en Gmail, no uses el código: quita el correo de la lista.</p>
          </div>
        ) : null}
        {entry ? (
          <div className="mail-confirm">
            <p className="small">
              {mail.auto === 'anotado'
                ? 'Juntay lo anotó solo en tus finanzas:'
                : mail.auto === 'unido'
                  ? 'Este pago ya estaba anotado en tus finanzas; el correo se unió a ese movimiento:'
                  : 'Está en tus finanzas:'}
            </p>
            <p className="mail-entry">
              <strong>{soles(entry.amount)}</strong>
              <span>
                {entry.kind === 'ingreso' ? 'Ingreso' : 'Gasto'}
                {entry.merchant ? ` · ${entry.merchant}` : ''} · {entry.date.slice(8, 10)}/{entry.date.slice(5, 7)}
                {entry.account ? ` · ${entry.account}` : ''}
              </span>
            </p>
          </div>
        ) : null}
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
            {mail.confirm ? null : entry ? (
              // Ya tiene su movimiento: se abre ese, en vez de anotarlo otra vez.
              <Button icon="wallet" disabled={busy} onClick={() => openEntryInFinanzas(entry)}>
                Ver en mis finanzas
              </Button>
            ) : (
              <Button icon="wallet" disabled={busy} onClick={() => sendInboxMailToFinanzas(mail.id)}>
                {mail.finanzas_at ? 'Llevar otra vez a mis finanzas' : 'A mis finanzas'}
              </Button>
            )}
            <Button variant="ghost" icon="trash" disabled={busy} onClick={() => setConfirming(true)}>
              Quitar de la lista
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}
