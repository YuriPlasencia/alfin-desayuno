// «Conectar con OpenRouter» (OAuth con PKCE): la persona autoriza en openrouter.ai y vuelve con un código
// que se cambia por su clave. Así no tiene que copiar ni pegar nada. https://openrouter.ai/docs/use-cases/oauth-pkce
import { currentPath } from '../router';
import { providerInfo, setMyAI } from './myai';

const K = 'pz.openrouter';
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function startOpenRouter() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  // Se recuerda a dónde volver (la pizarra abierta) para regresar ahí después de autorizar.
  sessionStorage.setItem(K, JSON.stringify({ verifier, state, hash: '#' + currentPath() }));
  const callback = location.origin + '/';
  location.href = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callback)}&code_challenge=${challenge}&code_challenge_method=S256&state=${state}`;
}

/** Al volver de openrouter.ai con ?code=…: cambia el código por la clave y la guarda en «Mi IA». */
export async function finishOpenRouter(): Promise<'none' | 'ok' | 'error'> {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem(K) || 'null'); } catch { return null; } })();
  if (!code || !saved) return 'none';
  sessionStorage.removeItem(K);
  history.replaceState(null, '', location.pathname + (saved.hash || ''));
  if (params.get('state') !== saved.state) return 'error';
  try {
    const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: saved.verifier, code_challenge_method: 'S256' }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.key) return 'error';
    setMyAI({ provider: 'openrouter', key: data.key, model: providerInfo('openrouter').defaultModel });
    return 'ok';
  } catch {
    return 'error';
  }
}
