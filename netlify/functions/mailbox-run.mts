import type { Config } from '@netlify/functions';
import { buscarFaltantes, completarConFacturas, run } from '../lib/mailbox.mts';

// "Revisar el correo ahora", desde la pantalla de Envíos. Hace lo mismo que la
// pasada automática, pero cuando TECASA lo pide. Solo para usuarios internos.

const SUPABASE_URL = 'https://kubxeorwsncccsofddlp.supabase.co';
const ANON = 'sb_publishable_mnu7Q4MPfQ-e1q0deXBJ6w_bJCj8_6e';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export default async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return json({ error: 'Falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno de Netlify.' }, 500);

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  if (!token) return json({ error: 'No autenticado.' }, 401);
  const quien = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` } });
  if (!quien.ok) return json({ error: 'No autenticado.' }, 401);
  const usuario = (await quien.json()) as { id: string };
  // Con su propio token: cada uno puede leer su perfil, así que no hace falta la clave de servicio.
  const perfil = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=role&user_id=eq.${usuario.id}`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` },
  });
  const texto = await perfil.text();
  let rol: string | undefined;
  try { rol = (JSON.parse(texto) as { role: string }[])?.[0]?.role; } catch { /* abajo se explica */ }
  if (rol !== 'internal') {
    return json({ error: `Solo TECASA puede revisar el correo. (perfil ${perfil.status}: ${texto.slice(0, 160)})` }, 403);
  }

  const cuerpo = await req.json().catch(() => ({})) as { days?: number; mode?: string; shipmentId?: string };
  const desdeDias = Number(cuerpo.days) > 0 ? Math.min(Number(cuerpo.days), 400) : undefined;
  try {
    if (cuerpo.mode === 'reread' && cuerpo.shipmentId) return json(await completarConFacturas(cuerpo.shipmentId));
    if (cuerpo.mode === 'missing') {
      const papeles = await buscarFaltantes();
      const datos = await completarConFacturas();
      return json({ ...papeles, ...datos });
    }
    return json(await run({ desdeDias }));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
};

export const config: Config = { path: '/api/mailbox-scan' };
