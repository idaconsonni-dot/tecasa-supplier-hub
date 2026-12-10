import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { supabase } from './supabase';
import { StoreProvider, useStore } from './store';
import type { Profile } from './types';
import { LangProvider, useLang } from './i18n';
import { ActionButton, Modal, useToast } from './ui';
import { ErrorBoundary } from './ErrorBoundary';
import { fmtDateTime } from './utils';
import { SupplierApp, navCountsSupplier, supplierRoutes } from './supplier/SupplierApp';
import { InternalApp, navCountsInternal, internalRoutes } from './internal/InternalApp';

export interface RouteDef {
  id: string;
  icon: string;
  label: string;
  title: string;
  sub: string;
  step?: number;
}

/* ---------- hash routing ---------- */
export function useRoute(fallback: string): [string, (r: string) => void] {
  const read = () => window.location.hash.replace(/^#\/?/, '') || fallback;
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [route, (r: string) => { window.location.hash = '/' + r; window.scrollTo({ top: 0 }); }];
}

/* ---------- root ---------- */
type Session = { profile: Profile; demo: boolean } | null;

export default function App() {
  const [session, setSession] = useState<Session | undefined>(undefined);
  const [message, setMessage] = useState('');

  const boot = async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return setSession(null);
    const { data: p } = await supabase.from('profiles').select('user_id,full_name,role,supplier_id').eq('user_id', data.session.user.id).single();
    if (!p) {
      await supabase.auth.signOut();
      setMessage('Your account is not set up yet. Please contact TECASA.');
      return setSession(null);
    }
    setSession({ profile: p as Profile, demo: false });
  };

  useEffect(() => {
    boot();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setSession((s) => (s?.demo ? s : null));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (session === undefined) return <div className="splash"><img src="/assets/tecasa-logo.jpg" alt="TECASA" /></div>;
  if (!session)
    return (
      <Login
        message={message}
        onSignedIn={boot}
        onDemo={(role) => setSession({ demo: true, profile: { user_id: 'demo', full_name: role === 'supplier' ? 'Jiulong (demo)' : 'TECASA (demo)', role, supplier_id: 'demo' } })}
      />
    );
  return <Shell key={session.profile.user_id + session.profile.role} session={session} onSignOut={async () => { if (!session.demo) await supabase.auth.signOut(); window.location.hash = ''; setSession(null); }} />;
}

/* ---------- login ---------- */
function Login({ message, onSignedIn, onDemo }: { message: string; onSignedIn: () => void; onDemo: (r: 'supplier' | 'internal') => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(message);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) return setError('Incorrect email or password.');
    onSignedIn();
  };
  return (
    <main className="login">
      <form className="login-card" onSubmit={submit}>
        <img src="/assets/tecasa-logo.jpg" alt="TECASA" />
        <h1>Supplier Hub</h1>
        <p className="muted">Production dates, shipments and documents</p>
        {error && <p className="alert bad">{error}</p>}
        <label className="field">
          <span>Email</span>
          <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="btn primary block lg" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <div className="demo-links">
          <span>Try the demo:</span>
          <button type="button" className="link" onClick={() => onDemo('supplier')}>Supplier portal</button>
          <button type="button" className="link" onClick={() => onDemo('internal')}>TECASA</button>
        </div>
        <p className="muted small center">Access is provided by TECASA.</p>
      </form>
    </main>
  );
}

/* ---------- shell ---------- */
function Shell({ session, onSignOut }: { session: NonNullable<Session>; onSignOut: () => void }) {
  const internal = session.profile.role === 'internal';
  const [preview, setPreview] = useState(false);
  const asSupplier = !internal || preview;
  return (
    <StoreProvider profile={session.profile} demo={session.demo} readOnly={internal && preview}>
      <LangProvider active={asSupplier}>
      <Layout
        asSupplier={asSupplier}
        internal={internal}
        preview={preview}
        togglePreview={() => { setPreview((p) => !p); window.location.hash = ''; }}
        onSignOut={onSignOut}
      />
      </LangProvider>
    </StoreProvider>
  );
}

function Layout({ asSupplier, internal, preview, togglePreview, onSignOut }: { asSupplier: boolean; internal: boolean; preview: boolean; togglePreview: () => void; onSignOut: () => void }) {
  const store = useStore();
  const routes = asSupplier ? supplierRoutes : internalRoutes;
  const [route, go] = useRoute(routes[0].id);
  // Una ruta puede llevar detalle detrás: "pedidos/2620031" sigue siendo la sección Pedidos.
  const current = routes.find((r) => r.id === route.split('/')[0]) ?? routes[0];
  const detalle = route.includes('/');
  const [account, setAccount] = useState<'name' | 'password' | null>(null);
  const es = !asSupplier;
  const lastSap = [...store.poLines, ...store.sales].map((x) => x.source_updated_at).filter(Boolean).sort().at(-1);

  return (
    <div className={`app ${asSupplier ? 'supplier' : 'internal'}`}>
      <aside className="sidebar">
        <div className="side-top">
          <img className="side-logo" src="/assets/tecasa-logo.jpg" alt="TECASA" />
          <div className="side-eyebrow">{asSupplier ? 'Supplier portal' : 'TECASA'}</div>
          <div className="side-who">
            <b>{store.profile.full_name}</b>
            <small>{asSupplier ? 'GD Jiulong' : 'Compras y planificación'}</small>
          </div>
        </div>

        <nav className="side-nav">
          {routes.map((r) => (
            <button key={r.id} className={`side-item ${r.id === current.id ? 'active' : ''}`} onClick={() => go(r.id)}>
              <span>{r.label}</span>
              <NavCount id={r.id} supplier={asSupplier} />
            </button>
          ))}
        </nav>

        <div className="side-foot">
          {asSupplier && <LangSwitch />}
          <span className="sync-info" title={es ? 'Última actualización de SAP' : 'Last SAP update'}>
            <span className={`dot ${store.loading ? 'busy' : ''}`} />
            {store.demo ? 'Demo' : fmtDateTime(lastSap, es ? 'es-ES' : 'en-GB')}
            {!store.demo && <ActionButton className="icon-btn" busyText="…" onClick={store.reload}>↻</ActionButton>}
          </span>
          {internal && <button className="side-link" onClick={togglePreview}>{preview ? '← Volver a TECASA' : 'Ver como Jiulong'}</button>}
          <button className="side-link" onClick={() => setAccount('name')}>{es ? 'Cambiar nombre' : 'Edit display name'}</button>
          <button className="side-link" onClick={() => setAccount('password')}>{es ? 'Cambiar contraseña' : 'Change password'}</button>
          <button className="side-link danger" onClick={onSignOut}>{es ? 'Cerrar sesión' : 'Sign out'}</button>
        </div>
      </aside>

      <main className="main">
        {preview && (
          <div className="preview-bar">
            Vista previa del portal de Jiulong · solo lectura
            <button className="btn sm" onClick={togglePreview}>Volver a TECASA</button>
          </div>
        )}
        {store.demo && <div className="preview-bar demo">Demo · sample data, changes are not saved</div>}
        {!detalle && (
          <div className="page-head">
            <h1>{current.title}</h1>
            <p>{current.sub}</p>
          </div>
        )}
        {store.loading && !store.loadedAt ? (
          <div className="loading">{es ? 'Cargando datos…' : 'Loading…'}</div>
        ) : (
          <ErrorBoundary key={route} es={es} onBack={() => go(routes[0].id)}>
            {asSupplier ? <SupplierApp route={current.id} go={go} /> : <InternalApp route={route} go={go} />}
          </ErrorBoundary>
        )}
      </main>

      {account && <AccountDialog mode={account} es={es} onClose={() => setAccount(null)} />}
    </div>
  );
}

function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <div className="lang-switch" data-no-translate title="Language / 语言">
      <button className={lang === 'en' ? 'active' : ''} onClick={() => lang !== 'en' && setLang('en')}>EN</button>
      <button className={lang === 'zh' ? 'active' : ''} onClick={() => lang !== 'zh' && setLang('zh')}>中文</button>
    </div>
  );
}


function NavCount({ id, supplier }: { id: string; supplier: boolean }) {
  const n = useNavCounts(supplier)[id];
  return n ? <b className="nav-count">{n}</b> : null;
}

function useNavCounts(supplier: boolean): Record<string, number> {
  const s = useStore();
  return supplier ? navCountsSupplier(s) : navCountsInternal(s);
}

function AccountDialog({ mode, es, onClose }: { mode: 'name' | 'password'; es: boolean; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [name, setName] = useState(store.profile.full_name);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const submit = async () => {
    if (mode === 'name') {
      if (name.trim().length < 2) return toast(es ? 'Escribe un nombre válido.' : 'Enter a valid name.', 'error');
      const r = await store.updateName(name.trim());
      if (!r.ok) return toast(r.error, 'error');
      toast(es ? 'Nombre actualizado.' : 'Name updated.');
    } else {
      if (pw.length < 8) return toast(es ? 'Mínimo 8 caracteres.' : 'Use at least 8 characters.', 'error');
      if (pw !== pw2) return toast(es ? 'Las contraseñas no coinciden.' : 'The passwords do not match.', 'error');
      const r = await store.changePassword(pw);
      if (!r.ok) return toast(r.error, 'error');
      toast(es ? 'Contraseña cambiada.' : 'Password changed.');
    }
    onClose();
  };
  return (
    <Modal title={mode === 'name' ? (es ? 'Cambiar nombre' : 'Edit display name') : es ? 'Cambiar contraseña' : 'Change password'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="stack">
        {mode === 'name' ? (
          <Field label={es ? 'Nombre visible' : 'Display name'}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
          </Field>
        ) : (
          <>
            <Field label={es ? 'Nueva contraseña' : 'New password'}>
              <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
            </Field>
            <Field label={es ? 'Repetir contraseña' : 'Repeat password'}>
              <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </Field>
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>{es ? 'Cancelar' : 'Cancel'}</button>
          <ActionButton type="submit" className="btn primary" onClick={undefined}>{es ? 'Guardar' : 'Save'}</ActionButton>
        </div>
      </form>
    </Modal>
  );
}

export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>
);
