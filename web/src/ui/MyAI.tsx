// Ventana «Mi IA»: conectar la IA propia para leer la letra a mano, probarla o quitarla.
import { useState, type FormEvent } from 'react';
import { Dialog, toast } from './kit';
import { useUser } from '../data/api';
import { getMyAI, getMyAIPref, PROVIDERS, providerInfo, readWithMyAI, setMyAI, useMyAI, type ProviderId } from '../ai/myai';
import { startOpenRouter } from '../ai/openrouter';

/** Una ecuación corta escrita en el lienzo, para probar que la IA conectada lee de verdad. */
function samplePNG(): string {
  const c = document.createElement('canvas');
  c.width = 520; c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#111'; g.font = 'italic 64px "Segoe Print", "Comic Sans MS", cursive';
  g.fillText('x² + 3x = 10', 24, 104);
  return c.toDataURL('image/png');
}

export function MyAIDialog({ onClose, onLogin }: { onClose: () => void; onLogin?: () => void }) {
  const saved = useMyAI();
  const user = useUser();
  const pref = saved ?? getMyAIPref();
  const [provider, setProvider] = useState<ProviderId>(pref?.provider ?? 'gemini');
  const [key, setKey] = useState(saved?.key ?? '');
  const [model, setModel] = useState(pref?.model || providerInfo(pref?.provider ?? 'gemini').defaultModel);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const info = providerInfo(provider);

  const pick = (p: ProviderId) => {
    setProvider(p); setResult(null);
    setKey(saved?.provider === p ? saved.key : '');
    setModel(pref?.provider === p && pref.model ? pref.model : providerInfo(p).defaultModel);
  };

  // Guarda y lee una ecuación de prueba con la IA elegida, sin pasar por Juntay.
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return;
    const ai = { provider, key: key.trim(), model: model.trim() || info.defaultModel };
    setBusy(true); setResult(null);
    try {
      const latex = await readWithMyAI(ai, samplePNG());
      setMyAI(ai);
      setResult({ ok: true, text: `Conectada. Leyó la prueba como: ${latex}` });
      toast(`Tu letra se leerá con ${info.name}`);
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'No respondió.' });
    } finally { setBusy(false); }
  };

  const remove = () => { setMyAI(null); setKey(''); setResult(null); toast('Se quitó tu IA'); };

  return (
    <Dialog title="Mi IA" onClose={onClose}>
      <div className="stack">
        <p className="muted small">
          Lee tu letra a mano con tu propia cuenta de IA. La pizarra habla directo con el proveedor: la clave no
          pasa por Juntay y no se guarda. Vive solo mientras esta pestaña esté abierta; al cerrarla se borra y la
          próxima vez la vuelves a pegar.
          {user ? ' Si tu IA falla o no tiene saldo, se usa la de Juntay, con el tope de tu plan.' : ''}
        </p>
        {saved && (
          <p className="notice">Conectada: <b>{providerInfo(saved.provider).name}</b> · <span className="mono">{saved.model}</span></p>
        )}

        <div className="ai-pick" role="radiogroup" aria-label="Proveedor">
          {PROVIDERS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={p.id === provider} className={p.id === provider ? 'is-on' : ''} onClick={() => pick(p.id)}>
              {p.name}{p.id === 'gemini' && <small>gratis con límites</small>}{p.id === 'openrouter' && <small>modelos gratis</small>}
            </button>
          ))}
        </div>

        <p className="small">{info.how}</p>

        {provider === 'openrouter' && (
          <button type="button" className="btn is-primary is-block" onClick={() => void startOpenRouter()}>Conectar con OpenRouter</button>
        )}

        <form className="stack" onSubmit={(e) => void save(e)}>
          <label className="field">
            <span>{provider === 'openrouter' ? 'O pega tu clave' : 'Clave de API'} · <a href={info.keyUrl} target="_blank" rel="noopener noreferrer">conseguir una</a></span>
            <span className="row">
              <input className="mono grow" type={show ? 'text' : 'password'} value={key} onChange={(e) => setKey(e.target.value)} placeholder={info.keyHint} autoComplete="off" autoCapitalize="off" spellCheck={false} />
              <button type="button" className="btn" onClick={() => setShow(!show)}>{show ? 'Ocultar' : 'Ver'}</button>
            </span>
          </label>
          <label className="field">
            <span>Modelo</span>
            <input className="mono" list={`ai-models-${provider}`} value={model} onChange={(e) => setModel(e.target.value)} autoCapitalize="off" spellCheck={false} />
            <datalist id={`ai-models-${provider}`}>{info.models.map((m) => <option key={m} value={m} />)}</datalist>
          </label>
          {result && <p className={result.ok ? 'notice' : 'field-error'} role="status">{result.text}</p>}
          <button className="btn is-primary is-block" disabled={busy || !key.trim()}>{busy ? 'Probando…' : 'Guardar y probar'}</button>
        </form>

        {(saved || pref) && <button type="button" className="btn is-block" onClick={remove}>Quitar mi IA</button>}
        <p className="muted small">Al probar se gasta muy poco de tu cuenta. Si quieres usarla en otra pestaña o al volver, ten tu clave a mano.</p>
        {!user && !getMyAI() && onLogin && (
          <p className="small">¿No tienes una? <button type="button" className="link" onClick={onLogin}>Inicia sesión</button> y usa la IA de Juntay, incluida en tu plan.</p>
        )}
      </div>
    </Dialog>
  );
}
