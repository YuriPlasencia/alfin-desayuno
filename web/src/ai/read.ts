// Leer la letra a mano: primero con la IA de la persona («Mi IA»); si no tiene, o la suya falla
// por clave, saldo, límite o conexión, con la de Juntay (requiere cuenta y descuenta del tope del plan).
import { ApiError, currentUser, handwritingToLatex, type PagesLeft } from '../data/api';
import { toast } from '../ui/kit';
import { getMyAI, getMyAIPref, myAIPaused, MyAIError, pauseMyAI, providerInfo, readWithMyAI } from './myai';

/** No hay IA propia ni cuenta de Juntay: hay que conectar una de las dos. */
export class NeedAI extends Error {
  constructor() { super('Para leer tu letra, conecta tu IA o inicia sesión en Juntay.'); }
}

export const canReadLatex = () => Boolean(getMyAI() || currentUser());

let lastNotice = 0;
/** Avisa una sola vez por rato (al exportar se leen varios bloques a la vez). */
function notice(msg: string) {
  if (Date.now() - lastNotice < 60_000) return;
  lastNotice = Date.now();
  toast(msg);
}

/** Lee la imagen (data URL PNG) y devuelve el LaTeX. Un 422 significa «no se vio escritura». */
export async function readLatex(image: string, board?: string, page?: number): Promise<{ latex: string; via: 'mine' | 'juntay'; pages?: PagesLeft }> {
  const mine = getMyAI();
  if (mine && !myAIPaused()) {
    try {
      return { latex: await readWithMyAI(mine, image), via: 'mine' };
    } catch (e) {
      if (e instanceof MyAIError && e.kind === 'empty') throw new ApiError(422, e.message);
      if (e instanceof MyAIError && e.kind !== 'other') pauseMyAI();
      const why = e instanceof Error ? e.message : 'Tu IA no respondió.';
      if (!currentUser()) throw new Error(`${why} Para seguir, revisa «Mi IA» o inicia sesión y usa la de Juntay.`);
      notice(`${why} Se pasa a la IA de Juntay.`);
    }
  }
  if (!currentUser()) throw new NeedAI();
  // Eligió su IA antes, pero la clave no se guarda: en una pestaña nueva hay que volver a pegarla.
  const pref = getMyAIPref();
  if (!mine && pref) notice(`Tu clave de ${providerInfo(pref.provider).name} no está en esta pestaña: se usa la IA de Juntay. Pégala en «Mi IA» para usar la tuya.`);
  const r = await handwritingToLatex(image, board, page);
  return { latex: r.latex, via: 'juntay', pages: r.pages };
}

/** «Te quedan 7 de 10 páginas este mes…», o '' si no aplica (leyó con su IA o el plan no tiene tope). */
export function pagesLeftText(p?: PagesLeft): string {
  if (!p || p.cap === null || p.left === null) return '';
  if (p.left === 0) return `Usaste tus ${p.cap} páginas de este mes con la IA de Juntay; con «Mi IA» puedes seguir.`;
  return `Te ${p.left === 1 ? 'queda 1 página' : `quedan ${p.left} páginas`} de ${p.cap} este mes con la IA de Juntay.`;
}
