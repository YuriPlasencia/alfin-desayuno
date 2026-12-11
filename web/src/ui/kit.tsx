// Piezas pequeñas de interfaz compartidas por el editor y la biblioteca.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { X } from 'lucide-react';

// ---- avisos ---------------------------------------------------------------
interface Toast { id: number; msg: string; action?: { label: string; run: () => void }; error?: boolean }
let toasts: Toast[] = []; let nextId = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function toast(msg: string, action?: Toast['action'], error = false) {
  const t: Toast = { id: nextId++, msg, action, error };
  toasts = [...toasts.slice(-2), t]; emit();
  // un aviso largo necesita más tiempo para leerse
  setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); emit(); }, Math.min(12000, Math.max(action ? 6000 : 3600, msg.length * 70)));
}
export const toastError = (e: unknown) => toast(e instanceof Error ? e.message : 'Algo salió mal. Vuelve a intentarlo.', undefined, true);

export function Toasts() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={'toast' + (t.error ? ' is-error' : '')}>
          <span>{t.msg}</span>
          {t.action && <button onClick={() => { t.action!.run(); toasts = toasts.filter((x) => x.id !== t.id); emit(); }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}

// ---- controles ------------------------------------------------------------
export function Switch({ on, onChange, label, className = '' }: { on: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={'switch ' + className} onClick={() => onChange(!on)}>
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
      <span>{label}</span>
    </button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} title={o.title} aria-label={o.title} className={o.value === value ? 'is-on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Menú desplegable anclado a su botón. Se cierra con Esc o al pulsar fuera. */
export function Menu({ button, children, align = 'left', up = false, className = '' }: { button: (p: { open: boolean; toggle: () => void }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; up?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); e.stopPropagation(); } };
    document.addEventListener('pointerdown', down, true); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key, true); };
  }, [open]);
  return (
    <div className={'menu ' + className} ref={ref}>
      {button({ open, toggle: () => setOpen((v) => !v) })}
      {open && <div className={`menu-pop is-${align}` + (up ? ' is-up' : '')} role="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={'dialog' + (wide ? ' is-wide' : '')} onClose={onClose} onCancel={onClose} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <header className="dialog-head">
        <h2>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}><X size={18} /></button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

/** Panel lateral no modal sobre el lienzo (hoja inferior en pantallas estrechas). */
export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <aside className="panel" aria-label={title}>
      <header className="panel-head">
        <h2>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Cerrar panel" onClick={onClose}><X size={18} /></button>
      </header>
      <div className="panel-body">{children}</div>
    </aside>
  );
}

export function initials(name: string): string {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '·';
}

export function timeAgo(t: number): string {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 7) return `hace ${Math.floor(s / 86400)} d`;
  return new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}
