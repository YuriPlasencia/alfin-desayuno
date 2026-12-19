// Paneles del editor: ecuación LaTeX, objeto 3D, y diálogos de cuenta y compartir.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Copy, Send, Trash2, Upload } from 'lucide-react';
import type { Model3DSource, Solid } from '../model/types';
import { latexHasError, latexSvg, renderLatex } from '../engine/latex';
import { compile } from '../engine/expr';
import { currentPath } from '../router';
import { ApiError, authConfig, isNative, loginGoogle, loginName, sendCode, serverUrl, setServerUrl, shares, verifyCode, type AuthConfig, type Share } from '../data/api';
import { Dialog, Panel, Segmented, Switch, toast, toastError } from './kit';

// ---- ecuación -------------------------------------------------------------
const SNIPPETS: { label: string; tex: string; title: string }[] = [
  { label: 'a/b', tex: '\\frac{a}{b}', title: 'Fracción' },
  { label: '√', tex: '\\sqrt{x}', title: 'Raíz' },
  { label: 'xⁿ', tex: 'x^{n}', title: 'Potencia' },
  { label: 'xᵢ', tex: 'x_{i}', title: 'Subíndice' },
  { label: '∫', tex: '\\int_{a}^{b} f(x)\\,dx', title: 'Integral' },
  { label: 'Σ', tex: '\\sum_{i=1}^{n} a_i', title: 'Sumatoria' },
  { label: 'lím', tex: '\\lim_{x \\to 0}', title: 'Límite' },
  { label: 'd/dx', tex: '\\frac{d}{dx}', title: 'Derivada' },
  { label: '∂', tex: '\\frac{\\partial f}{\\partial x}', title: 'Derivada parcial' },
  { label: '[ ]', tex: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', title: 'Matriz' },
  { label: 'v⃗', tex: '\\vec{v}', title: 'Vector' },
  { label: '= =', tex: '\\begin{aligned} a &= b \\\\ &= c \\end{aligned}', title: 'Varios renglones alineados' },
];

export function LatexPreview({ tex }: { tex: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!tex.trim()) { setSrc(null); setErr(false); return; }
    const t = setTimeout(() => {
      void renderLatex(tex).then(() => {
        if (!alive) return;
        const svg = latexSvg(tex, '#10131A', 24);
        setSrc(svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : null);
        setErr(latexHasError(tex));
      });
    }, 160);
    return () => { alive = false; clearTimeout(t); };
  }, [tex]);
  return (
    <div className={'tex-preview' + (err ? ' is-error' : '')} aria-live="polite">
      {src ? <img src={src} alt={'Vista previa: ' + tex} /> : <span className="muted">La ecuación aparece aquí mientras escribes.</span>}
      {err && <p className="field-error">Hay un comando que LaTeX no reconoce. Revisa cómo está escrito antes de ponerlo en la pizarra.</p>}
    </div>
  );
}

export function EquationPanel({ initial, converted, onInsert, onReplace, onClose }: {
  initial: string; converted?: boolean;
  onInsert: (tex: string) => void; onReplace?: (tex: string) => void; onClose: () => void;
}) {
  const [tex, setTex] = useState(initial);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ta.current?.focus(); }, []);
  const add = (s: string) => {
    const el = ta.current!; const a = el.selectionStart, b = el.selectionEnd;
    const next = tex.slice(0, a) + s + tex.slice(b);
    setTex(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + s.length, a + s.length); });
  };
  const ok = tex.trim().length > 0;
  return (
    <Panel title={converted ? 'Tu letra en LaTeX' : 'Ecuación'} onClose={onClose}>
      {converted && <p className="muted">Revisa la lectura antes de usarla: la IA puede confundir símbolos parecidos.</p>}
      <LatexPreview tex={tex} />
      <label className="field">
        <span>LaTeX</span>
        <textarea ref={ta} className="mono" rows={4} value={tex} spellCheck={false} autoCapitalize="off" autoCorrect="off"
          onChange={(e) => setTex(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ok) (onReplace ?? onInsert)(tex.trim()); e.stopPropagation(); }} />
      </label>
      <div className="chips" aria-label="Insertar estructura">
        {SNIPPETS.map((s) => <button key={s.title} type="button" className="chip" title={s.title} aria-label={s.title} onClick={() => add(s.tex)}>{s.label}</button>)}
      </div>
      <div className="panel-actions">
        {onReplace && <button type="button" className="btn is-primary" disabled={!ok} onClick={() => onReplace(tex.trim())}>{converted ? 'Reemplazar la letra' : 'Guardar cambios'}</button>}
        {(!onReplace || converted) && <button type="button" className={'btn' + (onReplace ? '' : ' is-primary')} disabled={!ok} onClick={() => onInsert(tex.trim())}>{converted ? 'Insertar debajo' : 'Poner en la pizarra'}</button>}
        <button type="button" className="btn is-quiet" disabled={!ok} onClick={() => { void navigator.clipboard.writeText(tex.trim()).then(() => toast('LaTeX copiado')); }}><Copy size={16} />Copiar</button>
      </div>
    </Panel>
  );
}

// ---- objeto 3D ------------------------------------------------------------
const SOLIDS: { key: Solid; label: string }[] = [
  { key: 'cubo', label: 'Cubo' }, { key: 'esfera', label: 'Esfera' }, { key: 'cilindro', label: 'Cilindro' }, { key: 'cono', label: 'Cono' },
  { key: 'prisma', label: 'Prisma' }, { key: 'tetraedro', label: 'Tetraedro' }, { key: 'octaedro', label: 'Octaedro' }, { key: 'toro', label: 'Toro' },
];
const SURFACES = ['x^2 - y^2', 'sin(x)*cos(y)', 'exp(-(x^2+y^2))', 'sqrt(x^2+y^2)', 'sin(sqrt(x^2+y^2))', 'x*y/2'];

export function Model3DPanel({ onInsert, onFile, onClose }: { onInsert: (s: Model3DSource) => void; onFile: (f: File) => void; onClose: () => void }) {
  const [tab, setTab] = useState<'solid' | 'surface' | 'file'>('solid');
  const [expr, setExpr] = useState('x^2 - y^2');
  const [range, setRange] = useState(2);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const plot = (e: FormEvent) => {
    e.preventDefault();
    try { const f = compile(expr); f(0.3, 0.7); setError(''); onInsert({ kind: 'surface', expr: expr.trim(), range }); }
    catch (err) { setError(err instanceof Error ? err.message : 'No entiendo esa expresión'); }
  };
  return (
    <Panel title="Objeto 3D" onClose={onClose}>
      <Segmented label="Tipo de objeto" value={tab} onChange={setTab} options={[{ value: 'solid', label: 'Sólido' }, { value: 'surface', label: 'Superficie' }, { value: 'file', label: 'Archivo' }]} />
      {tab === 'solid' && (
        <div className="solid-grid">
          {SOLIDS.map((s) => <button key={s.key} type="button" className="solid" onClick={() => onInsert({ kind: 'solid', solid: s.key })}><SolidGlyph solid={s.key} />{s.label}</button>)}
        </div>
      )}
      {tab === 'surface' && (
        <form onSubmit={plot} className="stack">
          <label className="field">
            <span>z = f(x, y)</span>
            <input className="mono" value={expr} onChange={(e) => { setExpr(e.target.value); setError(''); }} onKeyDown={(e) => e.stopPropagation()} spellCheck={false} autoCapitalize="off" aria-invalid={!!error} aria-describedby="surf-err" />
          </label>
          {error && <p className="field-error" id="surf-err">{error}</p>}
          <div className="chips">{SURFACES.map((s) => <button key={s} type="button" className="chip mono" onClick={() => { setExpr(s); setError(''); }}>{s}</button>)}</div>
          <label className="field is-row">
            <span>Rango de x e y</span>
            <select value={range} onChange={(e) => setRange(Number(e.target.value))}>
              {[1, 2, 3, 5, 10].map((r) => <option key={r} value={r}>−{r} a {r}</option>)}
            </select>
          </label>
          <button className="btn is-primary" type="submit">Graficar en la pizarra</button>
        </form>
      )}
      {tab === 'file' && (
        <div className="stack">
          <p className="muted">Trae un diseño hecho en Blender, SketchUp, Fusion, Tinkercad u otro programa. Formatos: GLB, glTF, OBJ y STL, hasta 15 MB.</p>
          <input ref={file} type="file" hidden accept=".glb,.gltf,.obj,.stl,model/gltf-binary" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
          <button type="button" className="btn is-primary" onClick={() => file.current?.click()}><Upload size={16} />Elegir archivo 3D</button>
          <p className="muted">También puedes arrastrar el archivo directamente sobre la pizarra.</p>
        </div>
      )}
      <p className="muted panel-foot">Ya en la pizarra: doble clic sobre el objeto para girarlo; la rueda acerca y aleja.</p>
    </Panel>
  );
}

function SolidGlyph({ solid }: { solid: Solid }) {
  const p: Record<Solid, string> = {
    cubo: 'M6 12l12-6 12 6v14l-12 6-12-6zM6 12l12 6 12-6M18 18v14',
    esfera: 'M18 6a13 13 0 100 26 13 13 0 000-26zM5 19c0 3 6 5 13 5s13-2 13-5',
    cilindro: 'M7 10c0-3 5-5 11-5s11 2 11 5v18c0 3-5 5-11 5S7 31 7 28zM7 10c0 3 5 5 11 5s11-2 11-5',
    cono: 'M18 4L6 28c0 3 5 5 12 5s12-2 12-5zM6 28c0-3 5-5 12-5s12 2 12 5',
    prisma: 'M8 12l10-6 10 6v14l-10 6-10-6zM8 12l10 5 10-5M18 17v15',
    tetraedro: 'M18 5L5 29l15 4 12-8zM18 5l2 28',
    octaedro: 'M18 4L5 19l13 15 13-15zM5 19l13 4 13-4M18 4v19',
    toro: 'M18 9C9 9 3 13 3 19s6 10 15 10 15-4 15-10S27 9 18 9zM11 18c2 2 4 3 7 3s5-1 7-3M13 19c1-2 3-3 5-3s4 1 5 3',
  };
  return <svg viewBox="0 0 36 38" width="36" height="38" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={p[solid]} /></svg>;
}

// ---- cuenta ---------------------------------------------------------------
declare global {
  interface Window {
    google?: { accounts: { id: {
      initialize: (o: Record<string, unknown>) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
      cancel: () => void;
    } } };
  }
}

/** Botón «Continuar con Google» (Google Identity Services). Solo en la web: Google no permite entrar dentro de una app con WebView. */
function GoogleButton({ clientId, onCredential }: { clientId: string; onCredential: (credential: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(onCredential);
  latest.current = onCredential;
  useEffect(() => {
    const render = () => {
      if (!window.google || !box.current) return;
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r: { credential: string }) => latest.current(r.credential), context: 'signin', itp_support: true, use_fedcm_for_prompt: true });
      window.google.accounts.id.renderButton(box.current, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'es', width: 300 });
    };
    if (window.google) { render(); return; }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = render;
    script.onerror = () => setFailed(true);
    document.head.appendChild(script);
  }, [clientId]);
  return failed ? <p className="field-error">No se pudo cargar el ingreso con Google. Entra con tu correo.</p> : <div ref={box} className="google-btn" />;
}

/**
 * Entrar a Juntay: con Google (web) o con un código de 6 dígitos que llega al correo.
 * Sin contraseñas. En local, sin correo configurado, se entra con nombre y correo.
 */
export function AuthDialog({ reason, onClose }: { reason?: string; onClose: () => void }) {
  const [cfg, setCfg] = useState<AuthConfig | null>(null);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [code, setCode] = useState('');
  const [server, setServer] = useState(serverUrl());
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const native = isNative();

  const load = () => { setError(''); authConfig().then(setCfg).catch(() => setError('No se pudo conectar con Juntay. Revisa tu conexión.')); };
  useEffect(load, []);

  const fail = (err: unknown) => setError(err instanceof ApiError && err.offline ? 'No se pudo conectar con Juntay. Revisa tu conexión.' : err instanceof Error ? err.message : 'No se pudo entrar.');
  const done = () => { toast('Sesión iniciada'); onClose(); };
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true); setError('');
    try { await fn(); (after ?? done)(); } catch (err) { fail(err); } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!cfg) return;
    if (step === 'code') return void run(() => verifyCode(email, code));
    if (cfg.emailVerify) return void run(() => sendCode(name, email, /^\/[bc]\//.test(currentPath()) ? '/#' + currentPath() : ''), () => setStep('code'));
    return void run(() => loginName(name, email));
  };

  return (
    <Dialog title={step === 'code' ? 'Revisa tu correo' : 'Entrar a Juntay'} onClose={onClose}>
      {reason && step === 'email' && <p className="notice">{reason}</p>}
      {!cfg && !error && <p className="muted">Un momento…</p>}
      {cfg && step === 'email' && cfg.googleClientId && !native && (
        <div className="stack">
          <GoogleButton clientId={cfg.googleClientId} onCredential={(c) => void run(() => loginGoogle(c))} />
          <p className="muted small or-line">o con tu correo</p>
        </div>
      )}
      {cfg && (cfg.emailVerify || cfg.nameLogin) && (
        <form onSubmit={submit} className="stack">
          {step === 'email' ? (<>
            <label className="field"><span>Nombre</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={60} /></label>
            <label className="field"><span>Correo</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></label>
            {cfg.emailVerify && <small className="muted">Te enviamos un código de 6 dígitos para entrar. Sin contraseñas.</small>}
          </>) : (<>
            <p>Enviamos un código a <b>{email}</b>. Escríbelo aquí o toca el enlace del correo.</p>
            <label className="field"><span>Código</span><input className="mono" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder="123 456" required autoFocus /></label>
          </>)}
          {error && <p className="field-error" role="alert">{error}</p>}
          <button className="btn is-primary is-block" disabled={busy}>{busy ? 'Un momento…' : step === 'code' ? 'Entrar' : cfg.emailVerify ? 'Enviarme el código' : 'Entrar'}</button>
          {step === 'code' && <button type="button" className="btn is-block" onClick={() => { setStep('email'); setCode(''); setError(''); }}>Usar otro correo</button>}
        </form>
      )}
      {cfg && !cfg.emailVerify && !cfg.nameLogin && error && <p className="field-error" role="alert">{error}</p>}
      {!cfg && error && <><p className="field-error" role="alert">{error}</p><button type="button" className="btn is-block" onClick={load}>Reintentar</button></>}
      {native && (
        <details className="advanced">
          <summary>Servidor</summary>
          <label className="field"><span>Dirección del servidor</span><input className="mono" value={server} onChange={(e) => setServer(e.target.value)} onBlur={() => { setServerUrl(server); load(); }} placeholder="https://juntay.pe" inputMode="url" autoCapitalize="off" />
            <small className="muted">Déjalo vacío para usar juntay.pe.</small></label>
        </details>
      )}
    </Dialog>
  );
}

// ---- compartir ------------------------------------------------------------
export function ShareDialog({ kind, id, title, onClose, onLink }: { kind: 'board' | 'folder'; id: string; title: string; onClose: () => void; /** avisa cuando se enciende o apaga el enlace público; puede esperar a que la vista previa esté lista */ onLink?: (on: boolean) => void | Promise<void> }) {
  const [list, setList] = useState<Share[] | null>(null);
  const [link, setLink] = useState(false);
  /** qué puede hacer quien reciba el enlace */
  const [can, setCan] = useState<'viewer' | 'editor'>('viewer');
  const [email, setEmail] = useState(''); const [role, setRole] = useState<'viewer' | 'editor'>('viewer');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const load = () => shares.list(kind, id).then((r) => { setList(r.shares); if (r.shares.length) setMore(true); setLink(r.linkRole !== null); if (r.linkRole) setCan(r.linkRole); }).catch((e) => { setError(e instanceof Error ? e.message : 'No se pudo cargar'); setList([]); });
  useEffect(() => { void load(); }, [kind, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    // un correo mal escrito no avisa: esa persona simplemente nunca recibiría el acceso
    const typo = /\.(cpm|con|comm|vom|xom|cm|co m)$|@(gmial|gmai|gamil|gmal|hotmial|hotmal|outlok)\./i.exec(email.trim());
    if (typo) { setError(`Revisa el correo: «${typo[0].replace('@', '')}» parece un error al escribir.`); return; }
    setBusy(true);
    try { await shares.add(kind, id, email, role); setEmail(''); await load(); toast('Acceso concedido'); }
    catch (err) { setError(err instanceof Error ? err.message : 'No se pudo compartir'); }
    finally { setBusy(false); }
  };
  const url = `${isNative() ? serverUrl() : location.origin}/b/${id}`;
  const turnLink = async (v: boolean, role = can) => {
    const was = link; setLink(v);
    try { await shares.setLink(id, v ? role : null); await onLink?.(v); return true; } catch (e) { setLink(was); toastError(e); return false; }
  };
  const pickCan = (role: 'viewer' | 'editor') => {
    const was = can; setCan(role);
    // con el enlace ya abierto el cambio vale de inmediato; cerrado, se aplica al enviarlo
    if (link) void shares.setLink(id, role).catch((e) => { setCan(was); toastError(e); });
  };
  const copyLink = async () => {
    setBusy(true);
    try { if (!link && !(await turnLink(true))) return; await navigator.clipboard.writeText(url); toast('Enlace copiado: pégalo donde quieras'); }
    catch (e) { toastError(e); } finally { setBusy(false); }
  };
  /** Un solo toque: deja el enlace abierto para quien lo reciba y lo manda por la app que se elija. */
  const sendLink = async () => {
    setBusy(true);
    try {
      if (!link && !(await turnLink(true))) return;
      if (navigator.share) { try { await navigator.share({ title, url }); } catch (e) { if ((e as Error).name !== 'AbortError') toastError(e); } return; }
      await navigator.clipboard.writeText(url); toast('Enlace copiado: pégalo en WhatsApp o donde quieras');
    } catch (e) { toastError(e); }
    finally { setBusy(false); }
  };
  const people = (<>
      <form onSubmit={add} className="share-add">
        <label className="field"><span>Correo de la persona</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@correo.com" required /></label>
        <label className="field"><span>Permiso</span>
          <select value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'editor')}><option value="viewer">Puede ver</option><option value="editor">Puede editar</option></select></label>
        <button className="btn is-primary" disabled={busy}>Dar acceso</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      <h3 className="list-title">Personas con acceso</h3>
      {list === null ? <p className="muted">Cargando…</p> : list.length === 0 ? <p className="muted">Todavía nadie más. Escribe un correo arriba: si esa persona aún no tiene cuenta, verá {kind === 'board' ? 'la pizarra' : 'la carpeta'} en cuanto la cree con ese correo.</p> : (
        <ul className="share-list">
          {list.map((s) => (
            <li key={s.id}>
              <div><strong>{s.name ?? s.email}</strong>{s.name ? <span className="muted"> {s.email}</span> : <span className="tag">aún sin cuenta</span>}</div>
              <select aria-label={`Permiso de ${s.email}`} value={s.role} onChange={(e) => { void shares.add(kind, id, s.email, e.target.value as 'viewer' | 'editor').then(load).catch(toastError); }}>
                <option value="viewer">Puede ver</option><option value="editor">Puede editar</option>
              </select>
              <button type="button" className="icon-btn" aria-label={`Quitar acceso a ${s.email}`} title="Quitar acceso" onClick={() => { void shares.remove(kind, id, s.id).then(load).catch(toastError); }}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
  </>);
  return (
    <Dialog title={kind === 'board' ? 'Compartir pizarra' : 'Compartir carpeta'} onClose={onClose} wide>
      <p className="share-target">{title}{kind === 'folder' && <span className="muted"> · todas sus pizarras, también las que añadas después</span>}</p>
      {kind === 'board' && (
        <div className="share-link">
          <button type="button" className="btn is-primary share-send" disabled={busy} onClick={() => void sendLink()}><Send size={20} />Enviar por WhatsApp u otra app</button>
          <Segmented label="Quien reciba el enlace puede" value={can} onChange={pickCan} options={[{ value: 'viewer', label: 'Solo ver' }, { value: 'editor', label: 'Ver y editar' }]} />
          <p className="muted share-note">{!link ? 'Dejaste de compartirla: ahora el enlace no abre. Al enviarlo otra vez, volverá a abrir sin pedir cuenta.'
            : can === 'editor' ? 'Quien tenga el enlace puede marcar, escribir y borrar sin crear cuenta. Envíalo solo a personas de confianza.'
            : 'Quien reciba el enlace ve la pizarra sin crear cuenta. No puede modificarla.'}</p>
          <div className="link-row">
            <button type="button" className="btn" disabled={busy} onClick={() => void copyLink()}><Copy size={16} />Copiar enlace</button>
            {link && <button type="button" className="btn is-quiet" onClick={() => void turnLink(false)}>Dejar de compartir</button>}
          </div>
        </div>
      )}
      {kind === 'board' ? (
        <details className="share-more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
          <summary>Dar permiso a una persona para ver o editar{list?.length ? ` (${list.length})` : ''}</summary>
          {people}
        </details>
      ) : people}
    </Dialog>
  );
}
