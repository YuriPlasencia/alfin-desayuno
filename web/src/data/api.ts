// Cliente del servidor de Juntay y sesión del usuario.
// En la web la sesión va en una cookie HttpOnly del mismo dominio. En la app de Android (Capacitor)
// la página vive en https://localhost: la sesión se guarda aquí y viaja en la cabecera Authorization.
import { useSyncExternalStore } from 'react';

export interface User { id: number; email: string; name: string; picture?: string; verified?: boolean }
export interface AuthConfig { googleClientId: string; nameLogin: boolean; emailVerify: boolean; ai: boolean; pay?: boolean; plans?: PlanInfo[] }
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
  /** true si no se pudo llegar al servidor */
  get offline() { return this.status === 0; }
}

const K_TOKEN = 'pz.token', K_USER = 'pz.user', K_SERVER = 'pz.server';
const DEFAULT_SERVER = 'https://juntay.pe';

export const isNative = () => (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
};

/** Dirección del servidor: vacía en la web (mismo dominio); en Android, juntay.pe o la que se haya elegido. */
export function serverUrl(): string {
  const fromBuild = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
  return (store.get(K_SERVER) ?? (fromBuild || (isNative() ? DEFAULT_SERVER : ''))).replace(/\/+$/, '');
}
export function setServerUrl(url: string) {
  store.set(K_SERVER, url.trim() ? url.trim() : null);
}

let user: User | null = (() => { try { return JSON.parse(store.get(K_USER) || 'null'); } catch { return null; } })();
const listeners = new Set<() => void>();
function setSession(token: string | null, u: User | null) {
  user = u;
  store.set(K_USER, u ? JSON.stringify(u) : null);
  // El valor de la sesión solo se guarda en la app instalada; en la web basta la cookie.
  store.set(K_TOKEN, u && token && isNative() ? token : null);
  listeners.forEach((f) => f());
}
export const currentUser = () => user;
export function useUser(): User | null {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => user);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = store.get(K_TOKEN);
  let res: Response;
  try {
    res = await fetch(serverUrl() + '/api' + path, {
      method,
      credentials: isNative() ? 'omit' : 'same-origin',
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No hay conexión con Juntay.');
  }
  let data: unknown = null;
  try { data = await res.json(); } catch { /* respuesta sin JSON */ }
  if (!res.ok) {
    // La sesión venció o se cerró en otro lado: se sigue sin cuenta (las pizarras del dispositivo quedan).
    if (res.status === 401 && user && !path.startsWith('/auth/')) setSession(null, null);
    const msg = (data as { error?: string } | null)?.error;
    throw new ApiError(msg ? res.status : res.status >= 500 || res.status === 404 ? 0 : res.status, msg ?? 'No hay conexión con Juntay.');
  }
  return data as T;
}

/** Al abrir: confirma con el servidor si la sesión sigue viva (la cookie puede haber vencido o venir de antes). */
export async function checkSession() {
  try {
    const r = await api<{ user: User }>('GET', '/me');
    setSession(store.get(K_TOKEN), r.user);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) setSession(null, null);
  }
}

let config: Promise<AuthConfig> | null = null;
export const authConfig = () => (config ??= api<AuthConfig>('GET', '/config').catch((e) => { config = null; throw e; }));

type Signed = { token: string; user: User; next?: string };
const signed = (r: Signed) => { setSession(r.token, r.user); return r; };

export const loginGoogle = (credential: string) => api<Signed>('POST', '/auth/google', { credential }).then(signed);
export const loginName = (name: string, email: string) => api<Signed>('POST', '/auth/name', { name, email }).then(signed);
export const sendCode = (name: string, email: string, next = '') => api<{ ok: true }>('POST', '/auth/email/start', { name, email, next });
export const verifyCode = (email: string, code: string) => api<Signed>('POST', '/auth/email/verify', { email, code }).then(signed);
export const verifyLink = (token: string) => api<Signed>('POST', '/auth/email/verify', { token }).then(signed);

export async function logout() {
  try { await api('POST', '/auth/logout'); } catch { /* se cierra localmente de todos modos */ }
  setSession(null, null);
}

export interface Share { id: string; email: string; role: 'viewer' | 'editor'; name: string | null; pending: boolean }
export const shares = {
  list: (kind: 'board' | 'folder', id: string) => api<{ shares: Share[]; linkRole: 'viewer' | 'editor' | null }>('GET', `/shares/${kind}/${id}`),
  add: (kind: 'board' | 'folder', id: string, email: string, role: 'viewer' | 'editor') => api('POST', `/shares/${kind}/${id}`, { email, role }),
  remove: (kind: 'board' | 'folder', id: string, shareId: string) => api('DELETE', `/shares/${kind}/${id}/${shareId}`),
  /** `role`: qué puede hacer quien tenga el enlace; null lo cierra */
  setLink: (id: string, role: 'viewer' | 'editor' | null) => api('PUT', `/boards/${id}/link`, { role }),
};

/** Páginas leídas este mes con la IA de Juntay: used de cap (cap null = sin tope). */
export interface PagesLeft { used: number; cap: number | null; left: number | null }
export const handwritingToLatex = (image: string, board?: string, page?: number) => api<{ latex: string; pages?: PagesLeft }>('POST', '/latex', { image, board, page });

// ---------- planes y pagos (Culqi) ----------

export interface PlanInfo { id: string; label: string; price: number; cap: number; pages: number }
export interface PlanBudget { plan: string; label: string; until: string; pages: PagesLeft }
export interface PlanOffer { id: string; label: string; price: number; pages: number; periods: { id: 'mes' | 'anio'; label: string; months: number; amount_cents: number }[] }
export interface PayConfig { enabled: boolean; public_key: string; email: string; current: PlanBudget; plans: PlanInfo[]; offers: PlanOffer[] }
type ChargeBody = { plan: string; period: 'mes' | 'anio'; token: string; device_id?: string; auth_3ds?: Record<string, string> };
export const pagos = {
  config: () => api<PayConfig>('GET', '/pagos'),
  charge: (body: ChargeBody) => api<{ ok?: true; review?: true; current?: PlanBudget }>('POST', '/pagos/cargo', body),
};
