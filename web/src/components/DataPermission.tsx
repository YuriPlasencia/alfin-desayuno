import { useEffect, useState } from 'react'
import { platform } from '../api'
import { Button, Modal } from './ui'

/** Lo que la persona autoriza al marcar la casilla; el detalle está en /privacidad#uso-comercial. */
export const COMMERCIAL_LABEL = 'Autorizo a Juntay a usar mis datos para ofrecerme sus novedades y ofertas. Es opcional.'
export const COMMERCIAL_HREF = '/privacidad#uso-comercial'

const day = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' })

/**
 * «Uso de mis datos»: la persona da o retira, cuando quiere, el permiso de uso comercial de sus
 * datos. Es aparte de lo necesario para usar la app: sin el permiso, Juntay funciona igual.
 */
export function DataPermission({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<{ commercial: boolean; commercial_at: string; news: boolean } | null>(null)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    platform
      .permissions()
      .then((result) => {
        if (!alive) return
        setState(result)
        setChecked(result.commercial)
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'No se pudo cargar')
      })
    return () => {
      alive = false
    }
  }, [])

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await platform.setPermissions(checked)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar')
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Uso de mis datos"
      description="Tú decides, y puedes cambiarlo cuando quieras. Juntay funciona igual con o sin este permiso."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={busy || !state} onClick={() => void save()}>
            {busy ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="data-permission">
        {!state && !error ? (
          <div className="splash-inline">
            <span className="spinner" />
          </div>
        ) : null}
        {state ? (
          <>
            <label className="portal-news">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              <span>{COMMERCIAL_LABEL}</span>
            </label>
            <p className="small muted">
              Con tu permiso usamos los datos de tu cuenta y lo que registras en la app para ofrecerte novedades, funciones y promociones de Juntay, y para entender mejor qué te sirve. Solo
              Juntay los usa: no los vendemos ni los entregamos a otras empresas. <a href={COMMERCIAL_HREF}>Ver el detalle</a>.
            </p>
            {state.commercial ? (
              <p className="small muted">Lo autorizaste el {day(state.commercial_at)}. Si quitas la marca y guardas, dejamos de usar tus datos para esto y de enviarte novedades.</p>
            ) : state.news ? (
              <p className="small muted">Hoy solo recibes novedades por correo. Si guardas sin marcar la casilla, dejan de llegar.</p>
            ) : null}
          </>
        ) : null}
        {error ? (
          <p className="gate-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
