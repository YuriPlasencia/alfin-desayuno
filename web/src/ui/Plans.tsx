// Ventana «Planes»: cuántas páginas de letra lee la IA de Juntay en cada plan y pagar uno con Culqi
// (tarjeta o Yape, por un mes o un año, sin cobros automáticos).
import { useEffect, useState } from 'react';
import { Dialog, toast } from './kit';
import { authConfig, isNative, pagos, useUser, type PayConfig, type PlanInfo, type PlanOffer } from '../data/api';
import { culqi3ds, culqiDevice, openCulqi } from '../pay/culqi';

const soles = (cents: number) => `S/ ${(cents / 100).toFixed(2)}`;
const usd = (n: number) => (n ? `${n} USD al mes` : 'Gratis');
const dayOf = (iso: string) => new Date(iso).toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
const pagesText = (n: number) => `${n.toLocaleString('es-PE')} páginas al mes`;

/** Con el token del checkout hace el cargo; si el banco pide autenticar la tarjeta, lo repite con 3DS. */
async function chargePlan(c: { publicKey: string; email: string; plan: string; period: 'mes' | 'anio'; amountCents: number; deviceId: string }, token: string) {
  toast('Procesando tu pago…');
  try {
    const body = { plan: c.plan, period: c.period, token, ...(c.deviceId ? { device_id: c.deviceId } : {}) };
    let r = await pagos.charge(body);
    if (r.review) {
      toast('Tu banco pide confirmar el pago…');
      const auth = await culqi3ds({ publicKey: c.publicKey, token, amountCents: c.amountCents, email: c.email });
      r = await pagos.charge({ ...body, auth_3ds: auth });
    }
    if (!r.ok || !r.current) throw new Error('No se pudo confirmar el pago. Vuelve a intentarlo.');
    toast(`Listo: tu plan ${r.current.label} está activo${r.current.until ? ` hasta el ${dayOf(r.current.until)}` : ''}. Tienes ${r.current.pages.cap} páginas al mes con la IA de Juntay.`);
  } catch (e) {
    toast(e instanceof Error && e.message ? e.message : 'No se pudo hacer el pago.', undefined, true);
  }
}

export function PlansDialog({ onClose, onLogin, onMyAI }: { onClose: () => void; onLogin?: () => void; onMyAI?: () => void }) {
  const user = useUser();
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [pay, setPay] = useState<PayConfig | null>(null);
  const [period, setPeriod] = useState<'mes' | 'anio'>('mes');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    authConfig().then((c) => { if (alive && c.plans) setPlans(c.plans); }).catch(() => {});
    if (user) pagos.config().then((c) => { if (alive) { setPay(c); setPlans(c.plans); } }).catch(() => {});
    return () => { alive = false; };
  }, [user]);

  const current = pay?.current;
  const native = isNative();
  const canPay = Boolean(pay?.enabled && pay.email && !native);

  // El checkout de Culqi no puede quedar encima de esta ventana (va en la capa superior del navegador):
  // al pagar se cierra y el resultado se avisa abajo.
  const start = async (offer: PlanOffer) => {
    if (!pay) return;
    const chosen = offer.periods.find((p) => p.id === period);
    if (!chosen) return;
    setBusy(true);
    try {
      const deviceId = await culqiDevice(pay.public_key);
      const ctx = { publicKey: pay.public_key, email: pay.email, plan: offer.id, period, amountCents: chosen.amount_cents, deviceId };
      onClose();
      await openCulqi({ publicKey: pay.public_key, title: `Juntay · Plan ${offer.label}`, amountCents: chosen.amount_cents, email: pay.email, onToken: (token) => void chargePlan(ctx, token) });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo abrir el pago.', undefined, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Planes" onClose={onClose}>
      <div className="stack">
        <p className="muted small">
          Los planes cuentan las páginas de pizarra que la IA de Juntay pasa a LaTeX cada mes. Cada página cuenta una
          vez al mes, aunque la descargues varias veces. Todo lo demás de la pizarra es igual en todos los planes.
        </p>
        {current && (
          <p className="notice">
            Tu plan: <b>{current.label}</b>{current.until ? ` hasta el ${dayOf(current.until)}` : ''}
            {current.pages.left !== null && <> · te quedan <b>{current.pages.left}</b> de {current.pages.cap} páginas este mes</>}
          </p>
        )}

        {canPay && (
          <div className="ai-pick" role="radiogroup" aria-label="Pagar por">
            {(['mes', 'anio'] as const).map((id) => (
              <button key={id} type="button" role="radio" aria-checked={period === id} className={period === id ? 'is-on' : ''} disabled={busy} onClick={() => setPeriod(id)}>
                {id === 'mes' ? '1 mes' : '1 año'}<small>{id === 'mes' ? 'pagas un mes' : 'pagas 12 meses juntos'}</small>
              </button>
            ))}
          </div>
        )}

        <ul className="plan-list">
          {plans.map((p) => {
            const offer = canPay ? pay?.offers.find((o) => o.id === p.id) : undefined;
            const chosen = offer?.periods.find((o) => o.id === period);
            const mine = (current?.plan ?? 'gratis') === p.id && Boolean(user);
            return (
              <li key={p.id} className={mine ? 'is-mine' : ''}>
                <span className="grow"><b>{p.label}</b>{mine && <span className="muted"> · tu plan</span>}<small>{usd(p.price)} · {pagesText(p.pages)}</small></span>
                {offer && chosen && (
                  <button type="button" className="btn is-primary" disabled={busy} onClick={() => void start(offer)}>
                    {mine ? 'Renovar' : 'Pagar'} {soles(chosen.amount_cents)}
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        <p className="muted small">
          {!user ? null
            : native ? 'Para pagar un plan, entra a juntay.pe desde el navegador con tu misma cuenta.'
            : canPay ? 'Pagas con tarjeta o Yape a través de Culqi, en soles. Los datos de tu tarjeta no pasan por Juntay. No hay cobros automáticos: el plan vence solo si no lo renuevas y vuelves al Gratis.'
            : pay?.enabled ? 'Para pagar un plan necesitas una cuenta con correo: entra con tu correo o con Google.'
            : pay ? <>Pronto podrás pagar desde aquí; por ahora escríbenos a <a href="mailto:yuplasencia@gmail.com">yuplasencia@gmail.com</a> y lo activamos.</>
            : null}
          {onMyAI && <> Con <button type="button" className="link" onClick={onMyAI}>«Mi IA»</button> lees con tu propia IA, sin tope de páginas.</>}
        </p>
        {!user && onLogin && (
          <p className="small"><button type="button" className="link" onClick={onLogin}>Inicia sesión</button> para usar las 10 páginas gratis o pagar un plan.</p>
        )}
      </div>
    </Dialog>
  );
}
