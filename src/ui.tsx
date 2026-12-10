import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/* ---------- Toast ---------- */
type ToastKind = 'ok' | 'error';
const ToastCtx = createContext<(msg: string, kind?: ToastKind) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; kind: ToastKind; id: number } | null>(null);
  const show = useCallback((msg: string, kind: ToastKind = 'ok') => setT({ msg, kind, id: Date.now() }), []);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), t.kind === 'error' ? 5000 : 3000);
    return () => clearTimeout(h);
  }, [t]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && (
        <div key={t.id} className={`toast ${t.kind}`} role="status">
          <span>{t.kind === 'ok' ? '✓' : '!'}</span>
          {t.msg}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

/* ---------- Preguntar antes de hacer algo ---------- */
/** Las ventanas del navegador (confirm/prompt) salen con la cara del navegador y
 *  encima del todo: esto pregunta lo mismo con la cara de la app. */
interface Pregunta {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  /** Si se pone, la ventana pide un valor con esta etiqueta en vez de solo confirmar. */
  input?: { label: string; type?: 'text' | 'date'; value?: string; placeholder?: string };
}
type Respuesta = string | boolean | null;
const AskCtx = createContext<(q: Pregunta) => Promise<Respuesta>>(async () => null);
/** Devuelve false/null si se cancela; true al confirmar, o el texto escrito si se pidió un valor. */
export const useAsk = () => useContext(AskCtx);

export function AskProvider({ children }: { children: ReactNode }) {
  const [q, setQ] = useState<(Pregunta & { resolve: (r: Respuesta) => void }) | null>(null);
  const [value, setValue] = useState('');
  const ask = useCallback((p: Pregunta) => {
    setValue(p.input?.value ?? '');
    return new Promise<Respuesta>((resolve) => setQ({ ...p, resolve }));
  }, []);
  const close = (r: Respuesta) => { q?.resolve(r); setQ(null); };
  return (
    <AskCtx.Provider value={ask}>
      {children}
      {q && (
        <Modal title={q.title} onClose={() => close(q.input ? null : false)}>
          <div className="stack ask">
            {q.message && <p>{q.message}</p>}
            {q.input && (
              <label className="field">
                <span>{q.input.label}</span>
                <input
                  type={q.input.type ?? 'text'}
                  value={value}
                  placeholder={q.input.placeholder}
                  autoFocus
                  onChange={(e) => setValue(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && value) close(value); }}
                />
              </label>
            )}
            <div className="row-actions end">
              <button className="btn ghost" onClick={() => close(q.input ? null : false)}>{q.cancelText ?? 'Cancelar'}</button>
              <button
                className={'btn ' + (q.danger ? 'danger' : 'primary')}
                disabled={Boolean(q.input) && !value}
                onClick={() => close(q.input ? value : true)}
              >
                {q.confirmText ?? 'Aceptar'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </AskCtx.Provider>
  );
}

/* ---------- Modal ---------- */
export function Modal({ title, eyebrow, onClose, children, wide }: { title: string; eyebrow?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} onClose={onClose} onCancel={onClose}>
      <div className="modal-head">
        <div>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h2>{title}</h2>
        </div>
        <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}

/* ---------- Small pieces ---------- */
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;

export const Empty = ({ icon = '✓', title, children }: { icon?: string; title: string; children?: ReactNode }) => (
  <div className="empty">
    <span>{icon}</span>
    <b>{title}</b>
    {children && <p>{children}</p>}
  </div>
);

export function Progress({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="progress" aria-label={`${Math.round(pct)}%`}>
      <i style={{ width: `${pct}%` }} className={pct >= 100 ? 'full' : ''} />
    </div>
  );
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="search">
      <span>⌕</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear">
          ×
        </button>
      )}
    </label>
  );
}

export function Chips<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string, number?][] }) {
  return (
    <div className="chips">
      {options.map(([k, label, count]) => (
        <button key={k} type="button" className={value === k ? 'active' : ''} onClick={() => onChange(k)}>
          {label}
          {count !== undefined && <b>{count}</b>}
        </button>
      ))}
    </div>
  );
}

/** Async button: disables itself while the action runs. */
export function ActionButton({ onClick, children, className = 'btn', busyText, disabled, type = 'button', title, confirmar }: { onClick?: () => Promise<unknown> | void; children: ReactNode; className?: string; busyText?: string; disabled?: boolean; type?: 'button' | 'submit'; title?: string; confirmar?: Pregunta }) {
  const [busy, setBusy] = useState(false);
  const ask = useAsk();
  return (
    <button
      type={type}
      title={title}
      className={className}
      disabled={disabled || busy}
      onClick={async () => {
        if (!onClick) return;
        if (confirmar && !(await ask(confirmar))) return;
        setBusy(true);
        try {
          await onClick();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? busyText ?? '…' : children}
    </button>
  );
}

/** Drag-and-drop file slot. */
export function FileSlot({ label, fileName, onFile, onView, hint, disabled, required, es }: { label: string; fileName?: string | null; onFile?: (f: File) => Promise<void> | void; onView?: () => void; hint?: string; disabled?: boolean; required?: boolean; es?: boolean }) {
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const take = async (f?: File) => {
    if (!f || !onFile) return;
    setBusy(true);
    try {
      await onFile(f);
    } finally {
      setBusy(false);
    }
  };
  const done = Boolean(fileName);
  return (
    <div
      className={`file-slot ${done ? 'done' : required ? 'missing' : ''} ${drag ? 'drag' : ''} ${busy ? 'busy' : ''} ${disabled ? 'disabled' : ''}`}
      onDragOver={(e) => {
        if (disabled || !onFile) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (!disabled) take(e.dataTransfer.files[0]);
      }}
    >
      <span className="file-icon">{busy ? '…' : done ? '✓' : '＋'}</span>
      <div className="file-text">
        <b>{label}</b>
        <small>{busy ? (es ? 'Subiendo…' : 'Uploading…') : fileName ?? hint ?? (es ? 'PDF, JPG o PNG · máx. 10 MB' : 'PDF, JPG or PNG · max 10 MB')}</small>
      </div>
      <div className="file-actions">
        {done && onView && (
          <button type="button" className="btn ghost sm" onClick={onView}>
            {es ? 'Ver' : 'View'}
          </button>
        )}
        {onFile && !disabled && (
          <button type="button" className={`btn sm ${done ? 'ghost' : ''}`} onClick={() => input.current?.click()}>
            {done ? (es ? 'Reemplazar' : 'Replace') : es ? 'Subir' : 'Upload'}
          </button>
        )}
      </div>
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}
