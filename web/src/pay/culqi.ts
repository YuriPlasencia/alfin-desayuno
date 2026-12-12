/*
 * Pago de los planes con Culqi desde el navegador (ver server/pagos.js):
 * - openCulqi abre el checkout de Culqi (tarjeta o Yape) y entrega el token del pago.
 *   Los datos de la tarjeta los recibe Culqi: nunca pasan por Juntay.
 * - culqiDevice y culqi3ds cubren la autenticación 3DS que algunos bancos piden para tarjetas.
 */

interface CulqiInstance {
  token?: { id?: string }
  error?: { user_message?: string; merchant_message?: string }
  culqi?: () => void
  open: () => void
  close: () => void
}
interface Culqi3DSLib {
  publicKey: string
  settings: unknown
  options: unknown
  generateDevice: () => Promise<string | null>
  initAuthentication: (tokenId: string) => Promise<void>
  reset: () => void
}
declare global {
  interface Window {
    CulqiCheckout?: new (publicKey: string, config: unknown) => CulqiInstance
    Culqi3DS?: Culqi3DSLib
  }
}

const loaded = new Map<string, Promise<void>>()
function loadScript(src: string): Promise<void> {
  let promise = loaded.get(src)
  if (!promise) {
    promise = new Promise<void>((resolve, reject) => {
      const tag = document.createElement('script')
      tag.src = src
      tag.async = true
      tag.onload = () => resolve()
      tag.onerror = () => {
        loaded.delete(src)
        reject(new Error('No se pudo cargar el pago de Culqi. Revisa tu conexión y vuelve a intentarlo.'))
      }
      document.head.append(tag)
    })
    loaded.set(src, promise)
  }
  return promise
}

/**
 * Abre el checkout y llama a onToken con el token del pago (tkn_… de tarjeta o ype_… de Yape).
 * Si la persona lo cierra sin pagar no pasa nada: el checkout no avisa, así que quien llama no debe quedarse esperando.
 */
export async function openCulqi({ publicKey, title, amountCents, email, onToken }: { publicKey: string; title: string; amountCents: number; email: string; onToken: (token: string) => void }): Promise<void> {
  await loadScript('https://js.culqi.com/checkout-js')
  const Checkout = window.CulqiCheckout
  if (!Checkout) throw new Error('No se pudo abrir el pago de Culqi.')
  const culqi = new Checkout(publicKey, {
    settings: { title, currency: 'PEN', amount: amountCents },
    client: { email },
    options: { lang: 'auto', installments: false, modal: true, paymentMethods: { tarjeta: true, yape: true }, paymentMethodsSort: ['tarjeta', 'yape'] },
    appearance: { theme: 'default', menuType: 'sidebar' },
  })
  let used = false
  culqi.culqi = () => {
    const id = culqi.token?.id
    if (id && !used) {
      used = true
      culqi.close()
      onToken(id)
    } else if (culqi.error) {
      // Culqi muestra el error dentro del checkout y la persona puede corregir: no se cierra.
      console.warn('[culqi]', culqi.error.merchant_message || culqi.error.user_message)
    }
  }
  culqi.open()
}

async function load3ds(publicKey: string): Promise<Culqi3DSLib> {
  await loadScript('https://3ds.culqi.com')
  const lib = window.Culqi3DS
  if (!lib) throw new Error('No se pudo cargar la autenticación de la tarjeta.')
  lib.publicKey = publicKey
  return lib
}

/** El identificador del dispositivo que Culqi usa contra el fraude ('' si no se pudo generar: el cargo sigue sin él). */
export async function culqiDevice(publicKey: string): Promise<string> {
  try {
    return (await (await load3ds(publicKey)).generateDevice()) || ''
  } catch {
    return ''
  }
}

/** Hace la autenticación 3DS del banco para ese token y resuelve con los parámetros que pide el cargo. */
export async function culqi3ds({ publicKey, token, amountCents, email }: { publicKey: string; token: string; amountCents: number; email: string }): Promise<Record<string, string>> {
  const lib = await load3ds(publicKey)
  lib.settings = { charge: { totalAmount: amountCents, returnUrl: window.location.href, currency: 'PEN' }, card: { email } }
  lib.options = { showModal: true, showLoading: true, showIcon: true }
  return new Promise<Record<string, string>>((resolve, reject) => {
    const done = () => {
      window.removeEventListener('message', onMessage)
      lib.reset()
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const data = event.data as { parameters3DS?: Record<string, string>; error?: string } | null
      if (data?.parameters3DS) {
        done()
        resolve(data.parameters3DS)
      } else if (data?.error) {
        done()
        reject(new Error(typeof data.error === 'string' ? data.error : 'Tu banco no autorizó el pago.'))
      }
    }
    window.addEventListener('message', onMessage)
    lib.initAuthentication(token).catch((err: unknown) => {
      done()
      reject(err instanceof Error ? err : new Error('No se pudo autenticar la tarjeta.'))
    })
  })
}
