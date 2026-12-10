import type { Config, Context } from '@netlify/functions';

/**
 * Alta y baja de usuarios del hub.
 *
 * Crear una cuenta en Supabase necesita la clave de servicio, que no puede vivir
 * en el navegador: por eso se hace aquí. Quien llama tiene que ser un usuario
 * interno de TECASA; se comprueba con su propio token antes de tocar nada.
 */

const SUPABASE_URL = 'https://kubxeorwsncccsofddlp.supabase.co';
const ANON = 'sb_publishable_mnu7Q4MPfQ-e1q0deXBJ6w_bJCj8_6e';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Contraseña inicial fácil de dictar por teléfono y suficientemente larga. */
function contrasenaTemporal() {
  const letras = 'abcdefghijkmnpqrstuvwxyz';
  const numeros = '23456789';
  const pick = (s: string, n: number) => Array.from({ length: n }, () => s[Math.floor(Math.random() * s.length)]).join('');
  return `${pick(letras, 4)}-${pick(numeros, 4)}-${pick(letras, 4)}`;
}

async function sb(path: string, init: RequestInit, key: string) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { ok: res.ok, status: res.status, data };
}

export default async (req: Request, _context: Context) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return json({ error: 'Falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno de Netlify.' }, 500);

  // 1. Quién llama: su token tiene que ser el de un usuario interno
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  if (!token) return json({ error: 'No autenticado.' }, 401);
  const quien = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
  if (!quien.ok) return json({ error: 'No autenticado.' }, 401);
  const usuario = (await quien.json()) as { id: string };
  const perfil = await sb(`/rest/v1/profiles?select=role&user_id=eq.${usuario.id}`, { method: 'GET' }, service);
  if (perfil.data?.[0]?.role !== 'internal') return json({ error: 'Solo TECASA puede gestionar usuarios.' }, 403);

  const body = (await req.json()) as {
    action: 'create' | 'reset' | 'disable';
    email?: string; full_name?: string; role?: 'internal' | 'supplier'; supplier_id?: string | null; user_id?: string;
  };

  // 2. Alta
  if (body.action === 'create') {
    const email = (body.email ?? '').trim().toLowerCase();
    if (!email.includes('@')) return json({ error: 'El correo no es válido.' }, 400);
    if (body.role === 'supplier' && !body.supplier_id) return json({ error: 'Elige el proveedor.' }, 400);

    const password = contrasenaTemporal();
    const alta = await sb('/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ email, password, email_confirm: true }),
    }, service);
    if (!alta.ok) return json({ error: alta.data?.msg ?? alta.data?.message ?? 'No se pudo crear la cuenta.' }, 400);

    const perfilNuevo = await sb('/rest/v1/profiles', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        user_id: alta.data.id, email,
        full_name: (body.full_name ?? '').trim() || email.split('@')[0],
        role: body.role === 'supplier' ? 'supplier' : 'internal',
        supplier_id: body.role === 'supplier' ? body.supplier_id : null,
      }),
    }, service);
    if (!perfilNuevo.ok) {
      // Sin perfil la cuenta no sirve de nada: se deshace el alta
      await sb(`/auth/v1/admin/users/${alta.data.id}`, { method: 'DELETE' }, service);
      return json({ error: 'La cuenta se creó pero no su perfil; se ha deshecho. Inténtalo otra vez.' }, 500);
    }
    return json({ ok: true, password, user_id: alta.data.id });
  }

  // 3. Nueva contraseña temporal
  if (body.action === 'reset') {
    if (!body.user_id) return json({ error: 'Falta el usuario.' }, 400);
    const password = contrasenaTemporal();
    const r = await sb(`/auth/v1/admin/users/${body.user_id}`, { method: 'PUT', body: JSON.stringify({ password }) }, service);
    if (!r.ok) return json({ error: 'No se pudo cambiar la contraseña.' }, 400);
    return json({ ok: true, password });
  }

  // 4. Baja: se borra la cuenta y su perfil
  if (body.action === 'disable') {
    if (!body.user_id) return json({ error: 'Falta el usuario.' }, 400);
    if (body.user_id === usuario.id) return json({ error: 'No puedes darte de baja a ti misma.' }, 400);
    await sb(`/rest/v1/profiles?user_id=eq.${body.user_id}`, { method: 'DELETE' }, service);
    const r = await sb(`/auth/v1/admin/users/${body.user_id}`, { method: 'DELETE' }, service);
    if (!r.ok) return json({ error: 'No se pudo dar de baja.' }, 400);
    return json({ ok: true });
  }

  return json({ error: 'Acción desconocida.' }, 400);
};

export const config: Config = { path: '/api/users' };
