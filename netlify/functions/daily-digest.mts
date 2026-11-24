import type { Config } from '@netlify/functions';

// Daily email summary of Supplier Hub events.
// Events are written by database triggers (public.notification_events); this function
// reads the unsent ones, sends one email per audience through Brevo and marks them sent.
// If sending fails, nothing is marked and the events go out in the next run.

const SUPABASE_URL = 'https://kubxeorwsncccsofddlp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_mnu7Q4MPfQ-e1q0deXBJ6w_bJCj8_6e'; // publishable; access is checked by the digest secret
const APP_URL = 'https://tecasa-supplier-hub.netlify.app';

const list = (v: string | undefined, fallback: string[]) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : fallback);
const TECASA_TO = () => list(Netlify.env.get('NOTIFY_TECASA_EMAILS'), ['amaia@tecasa.com', 'aconsonni@comercialtecasa.com', 'a.morales@tecasa.com']);
const SUPPLIER_TO = () => list(Netlify.env.get('NOTIFY_SUPPLIER_EMAILS'), ['export@gd-jiulong.com']);

interface Event { id: number; audience: 'tecasa' | 'supplier'; kind: string; ref: string | null; title: string; detail: string | null; created_at: string }

const rpc = async (fn: string, body: unknown) => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${fn} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res.json();
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const SECTIONS: Record<'tecasa' | 'supplier', { kind: string; label: string }[]> = {
  tecasa: [
    { kind: 'date_request', label: 'Fechas por aprobar' },
    { kind: 'price', label: 'Precios por aprobar' },
    { kind: 'confirmation', label: 'Confirmaciones de pedido' },
    { kind: 'shipment', label: 'Envíos nuevos' },
    { kind: 'document', label: 'Documentos de envío' },
  ],
  supplier: [
    { kind: 'new_order', label: 'New purchase orders' },
    { kind: 'date_decision', label: 'Ready dates' },
    { kind: 'price_decision', label: 'Prices' },
    { kind: 'document', label: 'Shipment documents' },
  ],
};

function render(audience: 'tecasa' | 'supplier', events: Event[]) {
  const es = audience === 'tecasa';
  const blocks = SECTIONS[audience]
    .map(({ kind, label }) => {
      const items = events.filter((e) => e.kind === kind);
      if (!items.length) return '';
      return `<h3 style="font-size:15px;margin:22px 0 8px;color:#17384d">${esc(label)} (${items.length})</h3>
        <table style="width:100%;border-collapse:collapse;font-size:14px">${items
          .map((e) => `<tr><td style="padding:8px 10px;border-bottom:1px solid #e2e8ed"><b>${esc(e.title)}</b><br><span style="color:#55636f">${esc(e.detail ?? '')}</span></td></tr>`)
          .join('')}</table>`;
    })
    .join('');
  const others = events.filter((e) => !SECTIONS[audience].some((s) => s.kind === e.kind));
  const extra = others.length ? `<p>${others.map((e) => esc(`${e.title}: ${e.detail ?? ''}`)).join('<br>')}</p>` : '';
  const pending = es
    ? 'Las fechas y precios propuestos por Jiulong no son válidos hasta que los aceptéis en la app.'
    : 'Please log in to the portal to review the details.';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f7f9;font-family:Arial,Helvetica,sans-serif;color:#16232f">
    <div style="max-width:640px;margin:0 auto;padding:24px">
      <div style="background:#fff;border:1px solid #e2e8ed;border-radius:12px;padding:24px">
        <h2 style="margin:0 0 4px;font-size:20px">${es ? 'Supplier Hub · Resumen de novedades' : 'TECASA Supplier Portal · Daily update'}</h2>
        <p style="margin:0;color:#6b7885">${es ? `${events.length} novedades de Jiulong desde el último resumen.` : `${events.length} updates from TECASA since the last email.`}</p>
        ${blocks}${extra}
        <p style="margin:22px 0 0;color:#55636f;font-size:13px">${pending}</p>
        <p style="margin:18px 0 0"><a href="${APP_URL}" style="background:#2f79a8;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:bold;display:inline-block">${es ? 'Abrir Supplier Hub' : 'Open the portal'}</a></p>
      </div>
      <p style="color:#9aa6b0;font-size:12px;text-align:center">${es ? 'Email automático del Supplier Hub de TECASA.' : 'Automatic email from the TECASA Supplier Portal.'}</p>
    </div></body></html>`;
  const subject = es ? `Supplier Hub · ${events.length} novedades de Jiulong` : `TECASA Supplier Portal · ${events.length} update${events.length === 1 ? '' : 's'}`;
  return { subject, html };
}

async function send(to: string[], subject: string, html: string, bcc: string[] = []) {
  const apiKey = Netlify.env.get('BREVO_API_KEY');
  const senderEmail = Netlify.env.get('NOTIFY_SENDER_EMAIL');
  if (!apiKey || !senderEmail) throw new Error('BREVO_API_KEY / NOTIFY_SENDER_EMAIL not configured');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      sender: { name: Netlify.env.get('NOTIFY_SENDER_NAME') || 'TECASA Supplier Hub', email: senderEmail },
      to: to.map((email) => ({ email })),
      ...(bcc.length ? { bcc: bcc.map((email) => ({ email })) } : {}),
      replyTo: { email: TECASA_TO()[0] },
      subject,
      htmlContent: html,
      tags: ['supplier-hub-digest'],
    }),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

export default async () => {
  const secret = Netlify.env.get('DIGEST_SECRET');
  if (!secret) return console.error('DIGEST_SECRET not configured');
  const events = (await rpc('digest_pending', { p_secret: secret })) as Event[];
  for (const audience of ['tecasa', 'supplier'] as const) {
    const mine = events.filter((e) => e.audience === audience);
    if (!mine.length) continue;
    try {
      const { subject, html } = render(audience, mine);
      // Jiulong's email also goes to TECASA in blind copy, so you always know what they were told.
      if (audience === 'tecasa') await send(TECASA_TO(), subject, html);
      else await send(SUPPLIER_TO(), subject, html, TECASA_TO());
      await rpc('digest_mark_sent', { p_secret: secret, p_ids: mine.map((e) => e.id) });
      console.log(`digest ${audience}: ${mine.length} events sent`);
    } catch (err) {
      console.error(`digest ${audience} failed, will retry next run:`, err);
    }
  }
};

// Monday–Friday 07:00 UTC = 08:00 in Spain in winter (09:00 in summer time).
export const config: Config = { schedule: '0 7 * * 1-5' };
