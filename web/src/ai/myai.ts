// «Mi IA»: cada persona puede leer su letra con su propia cuenta de IA (Gemini, OpenRouter o Claude).
// La clave vive solo en la pestaña abierta (no se guarda) y la pizarra llama directo al proveedor: nunca pasa por Juntay.
// Si no hay IA propia, o falla por saldo, límite o clave, se usa la de Juntay (con el tope del plan).
import { useSyncExternalStore } from 'react';

// OpenAI no está directo: su API no acepta de forma fiable llamadas desde el navegador (CORS).
// Sus modelos se usan por OpenRouter (p. ej. openai/gpt-6-luna) sin que la clave pase por Juntay.
export type ProviderId = 'gemini' | 'openrouter' | 'anthropic';
export interface MyAI { provider: ProviderId; key: string; model: string }

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  defaultModel: string;
  /** algunos modelos que leen imágenes, para sugerir; se puede escribir cualquier otro */
  models: string[];
  keyUrl: string;
  keyHint: string;
  how: string;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'gemini', name: 'Google Gemini', defaultModel: 'gemini-3.5-flash-lite',
    models: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'],
    keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza…',
    how: 'Entra a Google AI Studio con tu cuenta de Google y crea una clave. Tiene un uso gratuito con límites diarios; en ese nivel Google puede usar lo que envías para mejorar sus productos.',
  },
  {
    id: 'openrouter', name: 'OpenRouter', defaultModel: 'google/gemma-4-31b-it:free',
    models: ['google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free', 'anthropic/claude-haiku-5.5', 'openai/gpt-6-luna'],
    keyUrl: 'https://openrouter.ai/settings/keys', keyHint: 'sk-or-…',
    how: 'Una sola cuenta para muchos modelos (Google, OpenAI, Claude y otros), algunos gratis: los que terminan en «:free», con límites. Conéctala con el botón, sin copiar ninguna clave.',
  },
  {
    id: 'anthropic', name: 'Claude (Anthropic)', defaultModel: 'claude-haiku-5-5',
    models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
    keyUrl: 'https://platform.claude.com/settings/keys', keyHint: 'sk-ant-…',
    how: 'Crea una clave de API en la consola de Claude. Se paga por uso; la suscripción de Claude.ai no sirve aquí.',
  },
];
export const providerInfo = (id: ProviderId) => PROVIDERS.find((p) => p.id === id)!;

// ---- dónde se guarda --------------------------------------------------------
// La clave NO se guarda en el dispositivo: vive solo en esta pestaña (sessionStorage) y se borra al cerrarla.
// Lo que no es secreto (proveedor y modelo) sí se recuerda, para que al volver solo haya que pegar la clave.
const K_KEY = 'pz.ai.key', K_PREF = 'pz.ai.pref', K_OLD = 'pz.ai';
try { localStorage.removeItem(K_OLD); } catch { /* sin almacenamiento */ } // versión anterior guardaba la clave aquí

export interface MyAIPref { provider: ProviderId; model: string }
const validProvider = (p: unknown): p is ProviderId => PROVIDERS.some((x) => x.id === p);
export function getMyAIPref(): MyAIPref | null {
  try {
    const v = JSON.parse(localStorage.getItem(K_PREF) || 'null');
    return v && validProvider(v.provider) ? { provider: v.provider, model: String(v.model || '') } : null;
  } catch { return null; }
}
const read = (): MyAI | null => {
  try {
    const pref = getMyAIPref(), key = sessionStorage.getItem(K_KEY);
    return pref && key ? { ...pref, key } : null;
  } catch { return null; }
};
let mine: MyAI | null = read();
const listeners = new Set<() => void>();
export const getMyAI = () => mine;
/** Conecta (clave solo en esta pestaña) o desconecta. Con null, también olvida proveedor y modelo. */
export function setMyAI(v: MyAI | null) {
  mine = v ? { ...v, key: v.key.trim(), model: v.model.trim() || providerInfo(v.provider).defaultModel } : null;
  try {
    if (mine) {
      sessionStorage.setItem(K_KEY, mine.key);
      localStorage.setItem(K_PREF, JSON.stringify({ provider: mine.provider, model: mine.model }));
    } else {
      sessionStorage.removeItem(K_KEY);
      localStorage.removeItem(K_PREF);
    }
  } catch { /* sin almacenamiento */ }
  pausedUntil = 0;
  listeners.forEach((f) => f());
}
export function useMyAI(): MyAI | null {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => mine);
}

// ---- instrucciones (las mismas que usa el servidor en server/latex.js) ------
const SYSTEM = `Transcribes matemáticas manuscritas a LaTeX para una pizarra de clase.
Devuelve únicamente el código LaTeX de lo escrito en la imagen: sin delimitadores $ ni \\[ \\], sin bloques de código, sin explicaciones.
Si hay varios renglones, usa \\begin{aligned} … \\end{aligned}, con & antes del signo de relación de cada renglón y \\\\ entre renglones.
Transcribe lo que está escrito, incluidos los errores matemáticos: no corrijas ni completes el desarrollo.
Las palabras van dentro de \\text{…}. Si un símbolo es dudoso, elige la lectura más probable por el contexto.
Si en la imagen no hay escritura (solo un dibujo, una flecha suelta o un garabato), responde únicamente con la palabra VACIO.`;
const USER = 'Transcribe a LaTeX lo escrito en esta imagen.';

function clean(text: string) {
  let t = text.trim();
  t = t.replace(/^```(?:latex|tex)?\s*/i, '').replace(/\s*```$/, '').trim();
  t = t.replace(/^\\\[\s*/, '').replace(/\s*\\\]$/, '').replace(/^\$\$?\s*/, '').replace(/\s*\$\$?$/, '');
  return t.trim();
}

/**
 * Por qué falló la IA propia: 'empty' = no vio escritura (no tiene sentido reintentar con otra IA);
 * 'auth' = clave inválida; 'quota' = sin saldo o al límite; 'model' = modelo inexistente o sin imágenes;
 * 'network' = sin conexión; 'other' = cualquier otro error del proveedor.
 */
export class MyAIError extends Error {
  constructor(public kind: 'empty' | 'auth' | 'quota' | 'model' | 'network' | 'other', message: string) { super(message); }
}

const why = (status: number, body: string, name: string): MyAIError => {
  const b = body.toLowerCase();
  if (status === 401 || status === 403 || b.includes('api key not valid') || b.includes('invalid_api_key') || b.includes('invalid x-api-key'))
    return new MyAIError('auth', `${name} no aceptó tu clave. Revísala en «Mi IA».`);
  if (status === 402 || status === 429 || b.includes('insufficient_quota') || b.includes('credit balance') || b.includes('resource_exhausted'))
    return new MyAIError('quota', `Tu cuenta de ${name} no tiene saldo o llegó a su límite por ahora.`);
  if (status === 404 || b.includes('not found') || b.includes('does not support image') || b.includes('no endpoints found'))
    return new MyAIError('model', `${name} no tiene ese modelo o no lee imágenes. Elige otro en «Mi IA».`);
  return new MyAIError('other', `${name} devolvió un error (${status}).`);
};

async function post(url: string, headers: Record<string, string>, body: unknown, name: string) {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  } catch {
    throw new MyAIError('network', `No se pudo conectar con ${name}.`);
  }
  const text = await res.text();
  if (!res.ok) throw why(res.status, text, name);
  try { return JSON.parse(text); } catch { throw new MyAIError('other', `${name} respondió algo que no se entiende.`); }
}

/** Lee la imagen (data URL PNG) con la IA propia y devuelve el LaTeX. */
export async function readWithMyAI(ai: MyAI, dataUrl: string): Promise<string> {
  const data = dataUrl.replace(/^data:image\/png;base64,/, '');
  const { name } = providerInfo(ai.provider);
  const model = ai.model || providerInfo(ai.provider).defaultModel;
  let text = '';

  if (ai.provider === 'gemini') {
    const r = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': ai.key }, {
      system_instruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/png', data } }, { text: USER }] }],
    }, name);
    if (r.promptFeedback?.blockReason) throw new MyAIError('other', `${name} no quiso leer esa imagen.`);
    text = (r.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string; thought?: boolean }) => (p.thought ? '' : p.text ?? '')).join('');
  } else if (ai.provider === 'openrouter') {
    const r = await post('https://openrouter.ai/api/v1/chat/completions', { authorization: 'Bearer ' + ai.key, 'HTTP-Referer': location.origin, 'X-Title': 'Juntay' }, {
      model,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: [{ type: 'text', text: USER }, { type: 'image_url', image_url: { url: dataUrl } }] },
      ],
    }, name);
    if (r.error) throw why(Number(r.error.code) || 500, JSON.stringify(r.error), name);
    text = r.choices?.[0]?.message?.content ?? '';
  } else {
    text = await readWithClaude(ai.key, model, data, name);
  }

  const latex = clean(text);
  if (!latex || /^VAC[IÍ]O\.?$/i.test(latex)) throw new MyAIError('empty', 'No se reconoció ninguna escritura en la selección.');
  return latex;
}

/** Claude con el SDK oficial (se carga solo si alguien usa su clave de Claude). */
async function readWithClaude(key: string, model: string, data: string, name: string): Promise<string> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  // La clave es de la propia persona y no sale de esta pestaña: por eso se permite usarla desde el navegador.
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 60_000 });
  try {
    const r = await client.beta.messages.create({
      model,
      max_tokens: 4000,
      output_config: { effort: 'low' },
      // Haiku no tiene modelo de respaldo; los demás reintentan en otro modelo si el suyo declina.
      ...(model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
      system: SYSTEM,
      messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data } }, { type: 'text', text: USER }] }],
    } as Parameters<typeof client.beta.messages.create>[0]) as { stop_reason?: string; content: { type: string; text?: string }[] };
    if (r.stop_reason === 'refusal') throw new MyAIError('other', `${name} no quiso leer esa imagen.`);
    return r.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n');
  } catch (e) {
    if (e instanceof MyAIError) throw e;
    if (e instanceof Anthropic.APIConnectionError) throw new MyAIError('network', `No se pudo conectar con ${name}.`);
    if (e instanceof Anthropic.APIError) throw why(e.status ?? 500, String(e.message), name);
    throw new MyAIError('other', `${name} devolvió un error.`);
  }
}

// Si la IA propia falló por clave, saldo o conexión, no se insiste en cada bloque: se descansa unos minutos.
let pausedUntil = 0;
export const myAIPaused = () => Date.now() < pausedUntil;
export const pauseMyAI = () => { pausedUntil = Date.now() + 5 * 60_000; };
