import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cloud, CloudUpload, FolderClosed, FolderInput, FolderPlus, HardDrive, LayoutGrid, LogOut, MoreHorizontal, Pencil, Plus, Search, Share2, Sparkles, Gem, Trash2, Upload, Users } from 'lucide-react';
import type { BoardMeta, Folder } from '../model/types';
import { logout, useUser } from '../data/api';
import { createBoard, createFolder, deleteBoard, deleteFolder, duplicateBoard, libraryRev, listLibrary, moveBoard, renameBoard, renameFolder, TEMPLATES, uploadToCloud, type Library as Lib, type Template } from '../data/repo';
import { fromFile } from '../export';
import { Dialog, initials, Menu, timeAgo, toast, toastError } from './kit';
import { AuthDialog, ShareDialog } from './panels';
import { MyAIDialog } from './MyAI';
import { PlansDialog } from './Plans';
import { getMyAIPref, providerInfo, useMyAI } from '../ai/myai';
import { go, scopePath, type LibraryScope as Scope } from '../router';

export function Library({ scope }: { scope: Scope }) {
  const user = useUser();
  const [lib, setLib] = useState<Lib | null>(null);
  const setScope = (s: Scope) => go(scopePath(s)); // la vista va en la dirección: «atrás» vuelve a la carpeta donde estabas
  const [query, setQuery] = useState('');
  const [auth, setAuth] = useState<null | string>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const myAI = useMyAI();
  const [sharing, setSharing] = useState<null | { kind: 'board' | 'folder'; id: string; title: string }>(null);
  const [naming, setNaming] = useState<null | { kind: 'new-folder' } | { kind: 'folder'; f: Folder } | { kind: 'board'; b: BoardMeta }>(null);
  const [confirming, setConfirming] = useState<null | { title: string; body: string; run: () => void }>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => listLibrary().then(setLib).catch(toastError), []);
  useEffect(() => { void refresh(); }, [refresh, user?.id]);
  // Lo hecho en otro equipo aparece solo: se pregunta al volver a la app y, con la lista a la vista, cada 10 s.
  useEffect(() => {
    if (!user?.id) return;
    let last = '', alive = true;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void libraryRev().then((r) => { if (!alive) return; if (last && r !== last) void refresh(); last = r; }).catch(() => {});
    };
    check();
    const t = setInterval(check, 10000);
    document.addEventListener('visibilitychange', check); window.addEventListener('focus', check);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); };
  }, [refresh, user?.id]);
  useEffect(() => { document.title = 'Juntay'; }, []);

  const scopeId = scope.k === 'folder' ? scope.id : null;
  const folder = scopeId ? lib?.folders.find((f) => f.id === scopeId) ?? null : null;
  const boards = useMemo(() => {
    if (!lib) return [];
    const q = query.trim().toLowerCase();
    return lib.boards.filter((b) => {
      if (q && !b.title.toLowerCase().includes(q)) return false;
      if (scope.k === 'shared') return b.where === 'cloud' && b.role !== 'owner';
      if (scope.k === 'folder') return b.folderId === scopeId;
      return b.where === 'local' || b.role === 'owner';
    });
  }, [lib, scope.k, scopeId, query]);
  const sharedCount = lib?.boards.filter((b) => b.where === 'cloud' && b.role !== 'owner').length ?? 0;

  const create = async (t: Template) => {
    try { const r = await createBoard(t, folder && folder.role === 'owner' ? folder : null); go('/b/' + r.id); }
    catch (e) { toastError(e); }
  };
  const act = (p: Promise<unknown>, done?: string) => p.then(() => { if (done) toast(done); return refresh(); }).catch(toastError);
  const submitName = (name: string) => {
    const n = naming; setNaming(null);
    if (!n || !name.trim()) return;
    if (n.kind === 'new-folder') void act(createFolder(name.trim()).then((f) => setScope({ k: 'folder', id: f.id })), 'Carpeta creada');
    else if (n.kind === 'folder') void act(renameFolder(n.f, name.trim()));
    else void act(renameBoard(n.b, name.trim()));
  };
  const importFile = async (f: File) => {
    try { const doc = await fromFile(f); const r = await duplicateBoard(doc, doc.title); toast('Pizarra importada'); go('/b/' + r.id); }
    catch (e) { toastError(e); }
  };
  const shareBoard = async (b: BoardMeta) => {
    if (!user) { setAuth('Para compartir necesitas una cuenta: así cada persona entra con su correo.'); return; }
    try { if (b.where === 'local') { await uploadToCloud(b.id); await refresh(); } setSharing({ kind: 'board', id: b.id, title: b.title }); }
    catch (e) { toastError(e); }
  };

  /** Nombre de la carpeta por defecto del mismo sitio (cuenta o dispositivo) que `f`. */
  const general = (f: Folder) => lib?.folders.find((x) => x.general && x.where === f.where)?.name ?? 'General';
  const folderName = (b: BoardMeta) => lib?.folders.find((x) => x.id === b.folderId)?.name;
  const title = scope.k === 'all' ? 'Mis pizarras' : scope.k === 'shared' ? 'Compartido conmigo' : folder?.name ?? 'Carpeta';
  const empty = lib && lib.boards.length === 0;

  return (
    <div className="library">
      <aside className="lib-side">
        <div className="brand"><span className="rail-logo is-static"><img src="/favicon.svg" alt="" width="30" height="30" /></span><strong>Juntay</strong></div>
        <nav aria-label="Biblioteca">
          <button type="button" className={'side-item' + (scope.k === 'all' ? ' is-on' : '')} onClick={() => setScope({ k: 'all' })}><LayoutGrid size={18} />Mis pizarras<span className="num">{lib?.boards.filter((b) => b.role === 'owner' || b.where === 'local').length ?? ''}</span></button>
          <button type="button" className={'side-item' + (scope.k === 'shared' ? ' is-on' : '')} onClick={() => setScope({ k: 'shared' })}><Users size={18} />Compartido conmigo<span className="num">{sharedCount || ''}</span></button>
          <div className="side-head"><span>Carpetas</span><button type="button" className="icon-btn" aria-label="Nueva carpeta" title="Nueva carpeta" onClick={() => setNaming({ kind: 'new-folder' })}><FolderPlus size={18} /></button></div>
          {lib?.folders.length === 0 && <p className="side-empty">Agrupa por materia o por curso. Lo que no pongas en una carpeta se guarda en «General».</p>}
          {lib?.folders.map((f) => (
            <div key={f.id} className={'side-item is-folder' + (scope.k === 'folder' && scope.id === f.id ? ' is-on' : '')}>
              <button type="button" className="side-main" onClick={() => setScope({ k: 'folder', id: f.id })}>
                <FolderClosed size={18} /><span className="clip">{f.name}</span>
                {f.where === 'local' ? <HardDrive size={13} className="where" aria-label="En este dispositivo" /> : f.role !== 'owner' ? <Users size={13} className="where" aria-label={`Compartida por ${f.ownerName}`} /> : null}
              </button>
              {f.role === 'owner' && (
                <Menu align="right" button={({ toggle }) => <button type="button" className="icon-btn" aria-label={`Opciones de ${f.name}`} onClick={toggle}><MoreHorizontal size={16} /></button>}>
                  {(close) => (<>
                    {/* «General» recibe sola las pizarras sin carpeta: ni se comparte entera ni se elimina */}
                    {f.where === 'cloud' && !f.general && <button role="menuitem" onClick={() => { close(); setSharing({ kind: 'folder', id: f.id, title: f.name }); }}><Share2 size={16} />Compartir carpeta</button>}
                    <button role="menuitem" onClick={() => { close(); setNaming({ kind: 'folder', f }); }}><Pencil size={16} />Cambiar nombre</button>
                    {!f.general && <hr />}
                    {!f.general && <button role="menuitem" className="is-danger" onClick={() => { close(); setConfirming({ title: 'Eliminar carpeta', body: `Se eliminará la carpeta «${f.name}». Sus pizarras no se borran: pasan a «${general(f)}».`, run: () => { setScope({ k: 'all' }); void act(deleteFolder(f), 'Carpeta eliminada'); } }); }}><Trash2 size={16} />Eliminar carpeta</button>}
                  </>)}
                </Menu>
              )}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <button type="button" className="side-ai" onClick={() => setPlansOpen(true)}>
            <Gem size={16} aria-hidden="true" />
            <span><b>Planes</b><small>Más páginas con la IA de Juntay</small></span>
          </button>
          <button type="button" className="side-ai" onClick={() => setAiOpen(true)}>
            <Sparkles size={16} aria-hidden="true" />
            <span><b>Mi IA</b><small>{myAI ? `Lee con ${providerInfo(myAI.provider).name}` : getMyAIPref() ? `Pega tu clave de ${providerInfo(getMyAIPref()!.provider).name}` : user ? 'Lee con la IA de Juntay' : 'Conecta tu IA para leer tu letra'}</small></span>
          </button>
          {user ? (
            <Menu up button={({ toggle }) => <button type="button" className="account" onClick={toggle}><span className="avatar">{initials(user.name)}</span><span className="clip"><b>{user.name}</b><small>{user.email}</small></span></button>}>
              {(close) => <button role="menuitem" onClick={() => { close(); void logout().then(() => toast('Sesión cerrada')); }}><LogOut size={16} />Cerrar sesión</button>}
            </Menu>
          ) : (
            <div className="signin-card">
              <p>Sin cuenta, tus pizarras se guardan solo en este dispositivo.</p>
              <button type="button" className="btn is-block" onClick={() => setAuth('')}>Iniciar sesión</button>
            </div>
          )}
        </div>
      </aside>

      <main className="lib-main">
        <header className="lib-head">
          <h1>{title}</h1>
          {lib?.cloud === 'offline' && <span className="tag is-warn">Sin conexión con el servidor: solo ves lo de este dispositivo</span>}
          <div className="lib-tools">
            <label className="search"><Search size={16} aria-hidden="true" /><input type="search" placeholder="Buscar por título" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar pizarras" /></label>
            <input ref={importRef} type="file" hidden accept=".pizarra,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
            <button type="button" className="btn" onClick={() => importRef.current?.click()}><Upload size={16} /><span>Abrir archivo</span></button>
            <Menu align="right" button={({ toggle, open }) => <button type="button" className="btn is-primary" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><Plus size={16} /><span>Nueva pizarra</span></button>}>
              {(close) => TEMPLATES.map((t, i) => (<Fragment key={t.key}>
                {t.mode === 'notas' && TEMPLATES[i - 1]?.mode !== 'notas' && <hr />}
                <button role="menuitem" onClick={() => { close(); void create(t); }}><span><b>{t.title}</b><small>{t.hint}</small></span></button>
              </Fragment>))}
            </Menu>
          </div>
        </header>

        {!lib ? <p className="muted pad">Cargando tus pizarras…</p> : empty ? (
          <section className="first-run">
            <h2>Empieza tu primera pizarra</h2>
            <p>Elige cómo vas a usarla. Podrás cambiar de modo, de fondo y de rayado en cualquier momento sin perder lo escrito.</p>
            <div className="starters">
              {TEMPLATES.map((t) => (
                <button key={t.key} type="button" className={'starter is-' + t.key} onClick={() => void create(t)}>
                  <span className="starter-art" aria-hidden="true"><StarterArt k={t.key} /></span>
                  <b>{t.title}</b><small>{t.hint}</small>
                </button>
              ))}
            </div>
          </section>
        ) : boards.length === 0 ? (
          <section className="first-run">
            <h2>{query ? 'Nada coincide con esa búsqueda' : scope.k === 'shared' ? 'Nadie ha compartido nada contigo todavía' : 'Esta carpeta está vacía'}</h2>
            <p>{query ? 'Prueba con otra palabra del título.' : scope.k === 'shared' ? 'Cuando alguien te dé acceso a una pizarra o carpeta con tu correo, aparecerá aquí.' : 'Crea una pizarra aquí con «Nueva pizarra» o mueve una desde «Mis pizarras».'}</p>
          </section>
        ) : (
          <ul className="grid">
            {boards.map((b) => (
              <li key={b.where + b.id} className="tile">
                <a href={'#/b/' + b.id} className="tile-link" aria-label={`Abrir ${b.title}`}>
                  <span className="thumb">{b.thumb ? <img src={b.thumb} alt="" loading="lazy" /> : <span className="thumb-empty" />}</span>
                  <span className="tile-title">{b.title}</span>
                  <span className="tile-meta">
                    {b.where === 'local' ? <HardDrive size={13} aria-label="En este dispositivo" /> : <Cloud size={13} aria-label="En tu cuenta" />}
                    <span>{timeAgo(b.updatedAt)}</span>
                    {scope.k !== 'folder' && folderName(b) && <span className="tile-folder"><FolderClosed size={12} aria-hidden="true" /><span className="clip">{folderName(b)}</span></span>}
                    {b.role && b.role !== 'owner' && <span className="tag">{b.role === 'editor' ? 'Puedes editar' : 'Solo lectura'}</span>}
                    {!!b.sharedCount && <span className="tag"><Users size={11} />Compartida</span>}
                  </span>
                  <span className="tile-more">{b.role && b.role !== 'owner' ? `De ${b.ownerName}` : b.where === 'local' ? 'Guardada en este dispositivo' : b.sharedCount ? 'Otras personas tienen acceso' : 'Solo tú tienes acceso'} · {new Date(b.updatedAt).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                </a>
                {(b.role === 'owner' || b.where === 'local') && (
                  <Menu align="right" className="tile-menu" button={({ toggle }) => <button type="button" className="icon-btn" aria-label={`Opciones de ${b.title}`} onClick={toggle}><MoreHorizontal size={18} /></button>}>
                    {(close) => (<>
                      <button role="menuitem" onClick={() => { close(); void shareBoard(b); }}><Share2 size={16} />Compartir</button>
                      {b.where === 'local' && user && <button role="menuitem" onClick={() => { close(); void act(uploadToCloud(b.id), 'Ahora está en tu cuenta'); }}><CloudUpload size={16} />Subir a mi cuenta</button>}
                      <button role="menuitem" onClick={() => { close(); setNaming({ kind: 'board', b }); }}><Pencil size={16} />Cambiar nombre</button>
                      {lib.folders.filter((f) => f.role === 'owner' && f.where === b.where && f.id !== b.folderId).map((f) => (
                        <button key={f.id} role="menuitem" onClick={() => { close(); void act(moveBoard(b, f.id), `Movida a «${f.name}»`); }}><FolderInput size={16} />Mover a «{f.name}»</button>
                      ))}
                      <hr />
                      <button role="menuitem" className="is-danger" onClick={() => { close(); setConfirming({ title: 'Eliminar pizarra', body: `Se eliminará «${b.title}» con todo su contenido. No se puede deshacer.`, run: () => { void act(deleteBoard(b), 'Pizarra eliminada'); } }); }}><Trash2 size={16} />Eliminar</button>
                    </>)}
                  </Menu>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>

      {naming && <NameDialog title={naming.kind === 'new-folder' ? 'Nueva carpeta' : 'Cambiar nombre'} initial={naming.kind === 'folder' ? naming.f.name : naming.kind === 'board' ? naming.b.title : ''} placeholder={naming.kind === 'board' ? 'Título de la pizarra' : 'Cálculo II, 3.º B…'} onSubmit={submitName} onClose={() => setNaming(null)} />}
      {confirming && (
        <Dialog title={confirming.title} onClose={() => setConfirming(null)}>
          <p>{confirming.body}</p>
          <div className="row is-end"><button type="button" className="btn is-quiet" autoFocus onClick={() => setConfirming(null)}>Cancelar</button><button type="button" className="btn is-danger" onClick={() => { const c = confirming; setConfirming(null); c.run(); }}>Eliminar</button></div>
        </Dialog>
      )}
      {auth !== null && <AuthDialog reason={auth || undefined} onClose={() => setAuth(null)} />}
      {plansOpen && <PlansDialog onClose={() => setPlansOpen(false)} onLogin={user ? undefined : () => { setPlansOpen(false); setAuth(''); }} onMyAI={() => { setPlansOpen(false); setAiOpen(true); }} />}
      {aiOpen && <MyAIDialog onClose={() => setAiOpen(false)} onLogin={user ? undefined : () => { setAiOpen(false); setAuth(''); }} />}
      {sharing && <ShareDialog {...sharing} onClose={() => { setSharing(null); void refresh(); }} />}
    </div>
  );
}

function NameDialog({ title, initial, placeholder, onSubmit, onClose }: { title: string; initial: string; placeholder: string; onSubmit: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="dialog" onClose={onClose} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <form className="dialog-body stack" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
        <h2>{title}</h2>
        <label className="field"><span>Nombre</span><input autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} maxLength={80} onFocus={(e) => e.target.select()} /></label>
        <div className="row is-end"><button type="button" className="btn is-quiet" onClick={onClose}>Cancelar</button><button className="btn is-primary" disabled={!v.trim()}>Guardar</button></div>
      </form>
    </dialog>
  );
}

function StarterArt({ k }: { k: string }) {
  // las de notas: papelitos de colores
  const sq = (x: number, y: number, c: string, w = 26, h = 26) => <rect x={x} y={y} width={w} height={h} rx="3" fill={c} fillOpacity=".55" stroke={c} strokeWidth="1.5" />;
  const tick = (x: number, y: number, on: boolean) => <><rect x={x} y={y} width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.6" />{on && <path d={`M${x + 1.6} ${y + 4.2}l2 2 3.4-4.4`} stroke="currentColor" strokeWidth="1.6" />}</>;
  if (k === 'ideas') return <svg viewBox="0 0 120 72" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M60 36L26 18M60 36L94 18M60 36L26 56M60 36L94 56" stroke="#7A8394" strokeWidth="1.5" />{sq(13, 6, '#F2B705')}{sq(81, 6, '#F2B705')}{sq(13, 44, '#E0569B')}{sq(81, 44, '#1B8A5A')}{sq(44, 22, '#2D9CDB', 32, 28)}<circle cx="72" cy="46" r="5" fill="#18327E" /></svg>;
  if (k === 'mercado') return <svg viewBox="0 0 120 72" fill="none" strokeLinecap="round" strokeLinejoin="round">{sq(30, 4, '#F2B705', 60, 64)}{tick(38, 14, true)}{tick(38, 30, true)}{tick(38, 46, false)}<path d="M52 18h28M52 34h22M52 50h26" stroke="currentColor" strokeWidth="2" /><path d="M52 18h28M52 34h22" stroke="currentColor" strokeWidth="1" opacity=".4" /></svg>;
  if (k === 'casa' || k === 'tareas') { const n = k === 'casa' ? 4 : 3, w = (108 - (n - 1) * 4) / n; const cs = ['#F2B705', '#2D9CDB', '#1B8A5A', '#E0569B']; return <svg viewBox="0 0 120 72" fill="none">{Array.from({ length: n }, (_, i) => <g key={i}><rect x={6 + i * (w + 4)} y="6" width={w} height="60" rx="4" fill="#7A8394" fillOpacity=".18" />{sq(10 + i * (w + 4), 16, cs[i], w - 8, 16)}{i < n - 1 && sq(10 + i * (w + 4), 38, cs[i], w - 8, 16)}</g>)}</svg>; }
  if (k === 'hospital') return <svg viewBox="0 0 120 72" fill="none" strokeLinecap="round">{sq(8, 6, '#2D9CDB', 32, 28)}{sq(44, 6, '#F2B705', 32, 28)}{sq(80, 6, '#7B2CBF', 32, 28)}{sq(8, 38, '#1B8A5A', 32, 28)}{sq(44, 38, '#E8590C', 32, 28)}{sq(80, 38, '#E0569B', 32, 28)}<path d="M24 14v12M18 20h12" stroke="currentColor" strokeWidth="2.5" /></svg>;
  if (k === 'mate') return <svg viewBox="0 0 120 72" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M14 50c6-22 10-30 14-30s3 10-2 30M36 34h10M36 40h10M56 46c0-14 6-20 12-20s8 6 4 12-10 8-16 8M82 26l8 20 8-20M100 36h8" stroke="currentColor" strokeWidth="3" /><path d="M10 58h100" stroke="var(--grid)" strokeWidth="2" /></svg>;
  if (k === 'clase') return <svg viewBox="0 0 120 72" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M16 22h46M16 36h70M16 50h34" stroke="currentColor" strokeWidth="5" /><circle cx="98" cy="48" r="6" fill="#F03030" /></svg>;
  if (k === 'arte') return <svg viewBox="0 0 120 72" fill="none" strokeLinecap="round"><path d="M12 52c14-30 26-34 36-18s22 14 34-6 20-10 26 2" stroke="#1F3FBF" strokeWidth="7" /><path d="M20 60c18-8 40-8 80-2" stroke="#E8590C" strokeWidth="3" /></svg>;
  return <svg viewBox="0 0 120 72" fill="none" strokeLinejoin="round"><path d="M22 28l24-12 24 12v24L46 64 22 52zM22 28l24 12 24-12M46 40v24" stroke="currentColor" strokeWidth="2.5" /><rect x="80" y="18" width="26" height="18" stroke="currentColor" strokeWidth="2.5" /><circle cx="93" cy="52" r="9" stroke="currentColor" strokeWidth="2.5" /></svg>;
}
