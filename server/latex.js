import Anthropic from '@anthropic-ai/sdk'

/*
 * Escritura a mano → LaTeX con Claude (visión). Es lo único de Juntay que cuesta por uso:
 * cada lectura se registra (usage.js) y cuenta contra el tope mensual del plan de la persona.
 * Es el respaldo de «Mi IA»: quien conecta su propia IA lee con ella y no pasa por aquí.
 * LATEX_MODEL cambia el modelo (por defecto Claude Haiku 5.5, el más barato).
 */

export const AI_ENABLED = Boolean(String(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || '').trim())
export const LATEX_MODEL = String(process.env.LATEX_MODEL || '').trim() || 'claude-haiku-5-5'

export class AiError extends Error {
  constructor(status, message, usage = null) {
    super(message)
    this.status = status
    this.usage = usage
  }
}

// Precio por millón de tokens (entrada, salida) en dólares, según el modelo que respondió.
const PRICES = [
  ['claude-haiku-5-5', 0.1, 0.5],
  ['claude-sonnet-5', 2, 10],
  ['claude-opus-5-5', 4, 20],
  ['claude-opus', 5, 25],
  ['claude-fable-5-2', 8, 40],
  ['claude-fable', 10, 50],
]

/** Costo estimado de una respuesta, en dólares. */
export function costOf(model, input, output) {
  const [, inPrice, outPrice] = PRICES.find(([prefix]) => String(model).startsWith(prefix)) || PRICES[2]
  return (input * inPrice + output * outPrice) / 1_000_000
}

let client = null
const getClient = () => (client ??= new Anthropic({ timeout: 60_000, maxRetries: 1 }))

const NO_KEY = 'Juntay no tiene configurada la lectura de letra a mano en este momento. Lo demás funciona igual.'

const SYSTEM = `Transcribes matemáticas manuscritas a LaTeX para una pizarra de clase.
Devuelve únicamente el código LaTeX de lo escrito en la imagen: sin delimitadores $ ni \\[ \\], sin bloques de código, sin explicaciones.
Si hay varios renglones, usa \\begin{aligned} … \\end{aligned}, con & antes del signo de relación de cada renglón y \\\\ entre renglones.
Transcribe lo que está escrito, incluidos los errores matemáticos: no corrijas ni completes el desarrollo.
Las palabras van dentro de \\text{…}. Si un símbolo es dudoso, elige la lectura más probable por el contexto.
Si en la imagen no hay escritura (solo un dibujo, una flecha suelta o un garabato), responde únicamente con la palabra VACIO.`

function clean(text) {
  let t = text.trim()
  t = t.replace(/^```(?:latex|tex)?\s*/i, '').replace(/\s*```$/, '').trim()
  t = t.replace(/^\\\[\s*/, '').replace(/\s*\\\]$/, '').replace(/^\$\$?\s*/, '').replace(/\s*\$\$?$/, '')
  return t.trim()
}

function usageOf(response, started) {
  const u = response.usage || {}
  const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)
  const output = u.output_tokens || 0
  const model = response.model || LATEX_MODEL
  return { model, input, output, cost: costOf(model, input, output), ms: Date.now() - started, error: '' }
}

/** Lee la imagen (PNG en base64) y devuelve { latex, usage }. Lanza AiError con el consumo, si lo hubo. */
export async function toLatex(base64Png) {
  if (!AI_ENABLED) throw new AiError(503, NO_KEY)
  const started = Date.now()
  let response
  try {
    response = await getClient().beta.messages.create({
      model: LATEX_MODEL,
      max_tokens: 8000,
      // Transcribir es una tarea sencilla: esfuerzo bajo para responder rápido y gastar poco.
      output_config: { effort: 'low' },
      // Si el modelo declina por política, la API reintenta en el modelo de respaldo dentro de la misma llamada.
      ...(LATEX_MODEL.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64Png } },
            { type: 'text', text: 'Transcribe a LaTeX lo escrito en esta imagen.' },
          ],
        },
      ],
    })
  } catch (e) {
    const usage = { model: LATEX_MODEL, input: 0, output: 0, cost: 0, ms: Date.now() - started, error: e?.status ? `error ${e.status}` : 'sin conexión' }
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError(503, NO_KEY, usage)
    if (e instanceof Anthropic.RateLimitError) throw new AiError(429, 'La lectura de letra está muy solicitada. Vuelve a intentarlo en un momento.', usage)
    if (e instanceof Anthropic.APIConnectionError) throw new AiError(502, 'No se pudo conectar con el lector de letra. Vuelve a intentarlo.', usage)
    if (e instanceof Anthropic.APIError) throw new AiError(502, `El lector de letra devolvió un error (${e.status ?? 'sin código'}). Vuelve a intentarlo.`, usage)
    throw new AiError(503, NO_KEY, usage)
  }
  const usage = usageOf(response, started)
  if (response.stop_reason === 'refusal') throw new AiError(422, 'No se pudo transcribir esa imagen.', { ...usage, error: 'refusal' })
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
  const latex = clean(text)
  if (!latex || /^VAC[IÍ]O\.?$/i.test(latex)) throw new AiError(422, 'No se reconoció ninguna escritura en la selección.', { ...usage, error: 'vacío' })
  return { latex, usage }
}
