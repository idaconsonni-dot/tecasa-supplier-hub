import { useEffect, useState } from 'react';
import { supabase } from '../supabase';
import { useStore } from '../store';
import { ActionButton, Badge, Empty, Modal, useToast } from '../ui';

interface Perfil { user_id: string; full_name: string | null; email: string | null; role: 'internal' | 'supplier'; supplier_id: string | null }
interface Proveedor { id: string; name: string | null; code: string | null }

/** Quién puede entrar al hub: la oficina de TECASA y la gente de cada proveedor. */
export function Users() {
  const store = useStore();
  const toast = useToast();
  const [perfiles, setPerfiles] = useState<Perfil[] | null>(null);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [alta, setAlta] = useState(false);
  const [clave, setClave] = useState<{ email: string; password: string } | null>(null);

  const cargar = async () => {
    const [p, s] = await Promise.all([
      supabase.from('profiles').select('user_id,full_name,email,role,supplier_id').order('role'),
      supabase.from('suppliers').select('id,name,code').order('name'),
    ]);
    setPerfiles((p.data as Perfil[] | null) ?? []);
    setProveedores((s.data as Proveedor[] | null) ?? []);
  };
  useEffect(() => { cargar(); }, []);

  const llamar = async (body: Record<string, unknown>) => {
    const { data } = await supabase.auth.getSession();
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: JSON.stringify(body),
    });
    return (await res.json()) as { ok?: boolean; error?: string; password?: string };
  };

  const nombreProveedor = (id: string | null) => proveedores.find((x) => x.id === id)?.name ?? '—';

  if (store.demo) return <Empty title="Los usuarios no se tocan en la demo" />;

  return (
    <div className="stack">
      <div className="sheet-bar">
        <p className="muted">Quien no esté aquí no puede entrar. La contraseña que se da al alta es temporal: cada uno se la cambia desde su propia pantalla.</p>
        <button className="btn primary" onClick={() => setAlta(true)}>+ Añadir usuario</button>
      </div>

      {perfiles === null ? (
        <div className="loading">Cargando…</div>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Nombre</th><th>Correo</th><th>Entra como</th><th>Proveedor</th><th className="c-act">Acciones</th></tr></thead>
              <tbody>
                {perfiles.map((p) => (
                  <tr key={p.user_id}>
                    <td><b>{p.full_name || '—'}</b></td>
                    <td className="mono">{p.email || '—'}</td>
                    <td>{p.role === 'internal' ? <Badge tone="info">TECASA</Badge> : <Badge tone="ok">Proveedor</Badge>}</td>
                    <td>{p.role === 'supplier' ? nombreProveedor(p.supplier_id) : '—'}</td>
                    <td className="c-act">
                      <div className="row-actions">
                        <ActionButton className="btn ghost sm" busyText="…" confirmar={{ title: 'Nueva contraseña', message: `Se le dará una contraseña nueva a ${p.full_name || p.email}. La de ahora dejará de servir.`, confirmText: 'Darle una nueva', cancelText: 'Dejarlo' }} onClick={async () => {
                          const r = await llamar({ action: 'reset', user_id: p.user_id });
                          if (r.password) setClave({ email: p.email ?? '', password: r.password });
                          else toast(r.error ?? 'No se pudo.', 'error');
                        }}>Nueva contraseña</ActionButton>
                        <ActionButton className="btn ghost sm" busyText="…" confirmar={{ title: '¿Dar de baja?', message: `${p.full_name || p.email} dejará de poder entrar.`, confirmText: 'Dar de baja', cancelText: 'Dejarlo', danger: true }} onClick={async () => {
                          const r = await llamar({ action: 'disable', user_id: p.user_id });
                          if (r.ok) { toast('Usuario dado de baja.', 'ok'); cargar(); } else toast(r.error ?? 'No se pudo.', 'error');
                        }}>Dar de baja</ActionButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {alta && (
        <AltaUsuario
          proveedores={proveedores}
          onClose={() => setAlta(false)}
          onDone={(email, password) => { setAlta(false); setClave({ email, password }); cargar(); }}
          llamar={llamar}
        />
      )}

      {clave && (
        <Modal title="Contraseña temporal" onClose={() => setClave(null)}>
          <div className="stack">
            <p>Pásasela a <b>{clave.email}</b>. Al entrar, que se la cambie desde «Cambiar contraseña».</p>
            <p className="clave-temporal">{clave.password}</p>
            <div className="row-actions">
              <button className="btn" onClick={() => { navigator.clipboard?.writeText(clave.password); toast('Copiada.', 'ok'); }}>Copiar</button>
              <button className="btn ghost" onClick={() => setClave(null)}>Cerrar</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function AltaUsuario({ proveedores, onClose, onDone, llamar }: {
  proveedores: Proveedor[];
  onClose: () => void;
  onDone: (email: string, password: string) => void;
  llamar: (body: Record<string, unknown>) => Promise<{ ok?: boolean; error?: string; password?: string }>;
}) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [nombre, setNombre] = useState('');
  const [rol, setRol] = useState<'internal' | 'supplier'>('internal');
  const [proveedor, setProveedor] = useState(proveedores[0]?.id ?? '');

  return (
    <Modal title="Añadir usuario" onClose={onClose}>
      <div className="stack">
        <label className="field"><span>Correo</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@empresa.com" autoFocus /></label>
        <label className="field"><span>Nombre</span><input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Como quieres que salga en la app" /></label>
        <label className="field">
          <span>Entra como</span>
          <select value={rol} onChange={(e) => setRol(e.target.value as 'internal' | 'supplier')}>
            <option value="internal">TECASA · lo ve todo</option>
            <option value="supplier">Proveedor · solo sus pedidos</option>
          </select>
        </label>
        {rol === 'supplier' && (
          <label className="field">
            <span>Proveedor</span>
            <select value={proveedor} onChange={(e) => setProveedor(e.target.value)}>
              {proveedores.map((p) => <option key={p.id} value={p.id}>{p.name ?? p.code}</option>)}
            </select>
          </label>
        )}
        <div className="row-actions">
          <ActionButton className="btn primary" busyText="Creando…" disabled={!email.includes('@')} onClick={async () => {
            const r = await llamar({ action: 'create', email, full_name: nombre, role: rol, supplier_id: rol === 'supplier' ? proveedor : null });
            if (r.password) onDone(email.trim().toLowerCase(), r.password);
            else toast(r.error ?? 'No se pudo crear.', 'error');
          }}>Crear usuario</ActionButton>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}
