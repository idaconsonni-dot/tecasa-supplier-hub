
// Revisa el buzón de TECASA (amaia@) por Microsoft Graph y vuelca en la app lo que llega:
//
//  · Jiulong manda la factura y el PL como adjuntos. El nombre lleva el número de
//    factura: "CI20261216(BY SEA).pdf" → factura 20261216, que es la misma que el
//    envío tiene en la app. Si cuadra, el PDF se cuelga del envío.
//  · El transitario (Decoexa) manda el aviso de embarque. De ahí salen ETD, ETA,
//    buque y referencia; no se tocan los datos del envío: se dejan propuestos en
//    mailbox_findings para que TECASA los acepte desde la pantalla de Envíos.
//
// Nunca pisa un documento ni una fecha que ya estén puestos: si el envío ya tiene
// factura, lo deja anotado y sigue. Todo lo visto queda en mailbox_messages, también
// lo que no ha sabido interpretar, para poder afinar las reglas con casos reales.

import { leerPdf, pdfText, readInvoice, type InvoiceData } from '../../src/invoice.ts';

const SUPABASE_URL = 'https://kubxeorwsncccsofddlp.supabase.co';
const BUCKET = 'shipment-documents';
const GRAPH = 'https://graph.microsoft.com/v1.0';

const env = (k: string) => Netlify.env.get(k) ?? '';
const list = (v: string, fallback: string[]) => (v ? v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : fallback);

/** De quién nos fiamos para cada cosa. Configurable sin tocar el código. */
const FACTORY = () => list(env('MAILBOX_FACTORY_DOMAINS'), ['gd-jiulong.com']);
const FORWARDER = () => list(env('MAILBOX_FORWARDER_DOMAINS'), ['decoexa.com']);

interface GraphMessage {
  id: string;
  subject: string | null;
  receivedDateTime: string;
  hasAttachments: boolean;
  webLink: string | null;
  body?: { content: string | null };
  bodyPreview?: string | null;
  from?: { emailAddress?: { address?: string } };
}
interface GraphAttachment {
  '@odata.type': string;
  name: string;
  contentType: string | null;
  isInline: boolean;
  contentBytes?: string;
}
interface Shipment { id: string; supplier_id: string; invoice_number: string | null; booking_reference: string | null; estimated_departure_date: string | null; estimated_arrival_date: string | null; vessel_name: string | null }
interface Doc { shipment_id: string; document_type: string }

// ---------- Supabase ----------

const sb = async (path: string, init: RequestInit = {}) => {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) },
  });
  if (!res.ok) throw new Error(`Supabase ${path} (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res;
};
const sbJson = async <T>(path: string, init?: RequestInit): Promise<T> => (await sb(path, init)).json();

// ---------- Microsoft Graph ----------

const graphToken = async () => {
  const body = new URLSearchParams({
    client_id: env('GRAPH_CLIENT_ID'),
    client_secret: env('GRAPH_CLIENT_SECRET'),
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });
  const res = await fetch(`https://login.microsoftonline.com/${env('GRAPH_TENANT_ID')}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
  });
  if (!res.ok) throw new Error(`No se pudo entrar en Microsoft 365 (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return (await res.json() as { access_token: string }).access_token;
};

const graph = async <T>(token: string, url: string): Promise<T> => {
  const res = await fetch(url.startsWith('http') ? url : GRAPH + url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Graph ${url.slice(0, 80)} (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res.json();
};

// ---------- Leer el correo ----------

/** El texto del correo, sin etiquetas: es donde el transitario pone fechas y buque. */
const plainText = (m: GraphMessage) => {
  const html = m.body?.content ?? m.bodyPreview ?? '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');
};

/** Un correo reenviado arrastra la conversación entera. Solo interesa lo de arriba. */
const topOfMessage = (text: string) => text.slice(0, 1500);

const domainOf = (address: string | undefined) => (address ?? '').toLowerCase().split('@')[1] ?? '';

// ---------- Jiulong: factura y PL ----------

/** "CI20261216(BY SEA).pdf" → 20261216. El número de factura del envío. */
const invoiceInName = (name: string) => name.match(/C\.?I\.?\s*[-_ ]?(\d{6,10})/i)?.[1] ?? null;

/** Qué documento es, por el nombre del fichero. Jiulong los llama CI…, PL…, HBLcopy… */
const docTypeOf = (name: string): string | null => {
  const n = name.toLowerCase().replace(/\.pdf$/, '');
  if (/h?b[\/\s._-]?l|bill\s*of\s*lading|waybill|awb|negotiable/.test(n)) return 'bill_of_lading';
  if (/p[\/\s._-]?l[\s._-]*\d|packing|\bpl\b/.test(n)) return 'packing_list';
  if (/c[\/\s._-]?i[\s._-]*\d|invoice|factura|\bci\b/.test(n)) return 'commercial_invoice';
  return null;
};

/** La referencia del transitario que Jiulong mete en el nombre: …LCL_DSL2612007A.pdf */
const referenceInName = (name: string) => name.match(/([A-Z]{2,4}\d{6,9}[A-Z]?)/)?.[1] ?? null;

const isPdf = (a: GraphAttachment) => /\.(pdf)$/i.test(a.name);

// ---------- Transitario: fechas, buque y referencia ----------

/** Fechas escritas como 12/01/2027, 12-01-27 o 12.01.2027 → 2027-01-12. */
const toIsoDate = (raw: string) => {
  const m = raw.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const day = Number(d), month = Number(mo);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2020 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

/** La fecha que sigue a una etiqueta (ETD, salida, ETA, llegada…). */
const dateAfter = (text: string, labels: string[]) => {
  for (const label of labels) {
    const m = text.match(new RegExp(`${label}[^0-9]{0,25}(\\d{1,2}[\\/.-]\\d{1,2}[\\/.-]\\d{2,4})`, 'i'));
    const iso = m && toIsoDate(m[1]);
    if (iso) return iso;
  }
  return null;
};

const vesselIn = (text: string) =>
  text.match(/(?:vessel|buque|barco|m\/v|mv)\s*(?:name)?\s*[:\-]\s*([A-Z0-9][A-Z0-9 .\-]{2,30})/i)?.[1]?.trim() ?? null;

/** Todo número largo del asunto y del texto: ahí está la factura o el booking. */
const referencesIn = (text: string) => [...new Set(text.match(/\b\d{6,12}\b/g) ?? [])];

// ---------- El trabajo ----------

export const run = async (opciones: { desdeDias?: number } = {}) => {
  for (const k of ['GRAPH_TENANT_ID', 'GRAPH_CLIENT_ID', 'GRAPH_CLIENT_SECRET', 'MAILBOX_ADDRESS', 'SUPABASE_SERVICE_ROLE_KEY']) {
    if (!env(k)) throw new Error(`Falta la variable ${k} en Netlify.`);
  }
  const mailbox = env('MAILBOX_ADDRESS');
  const token = await graphToken();

  // Desde el último correo leído, 7 días atrás la primera vez, o lo que pidan.
  const last = await sbJson<{ received_at: string }[]>('/rest/v1/mailbox_messages?select=received_at&order=received_at.desc&limit=1');
  const since = opciones.desdeDias
    ? new Date(Date.now() - opciones.desdeDias * 864e5).toISOString()
    : last[0]?.received_at ?? new Date(Date.now() - 7 * 864e5).toISOString();

  // Graph devuelve 50 por página: se siguen hasta 10, que sobra para unos meses.
  const messages: GraphMessage[] = [];
  let url: string | undefined = `${GRAPH}/users/${encodeURIComponent(mailbox)}/messages`
    + `?$filter=receivedDateTime gt ${new Date(since).toISOString()}`
    + `&$select=id,subject,receivedDateTime,hasAttachments,webLink,from,bodyPreview,body`
    + `&$orderby=receivedDateTime desc&$top=50`;
  for (let pagina = 0; url && pagina < 10; pagina++) {
    const res: { value: GraphMessage[]; '@odata.nextLink'?: string } = await graph(token, url);
    messages.push(...res.value);
    url = res['@odata.nextLink'];
  }

  // Lo ya procesado no se vuelve a tocar, aunque se pida mirar otra vez hacia atrás.
  const vistos = new Set((await sbJson<{ graph_id: string }[]>('/rest/v1/mailbox_messages?select=graph_id&limit=5000')).map((x) => x.graph_id));

  // De quién llega el correo: si no reconocemos a nadie, esto dice a quién añadir.
  const porDominio = new Map<string, number>();

  const [shipments, docs] = await Promise.all([
    sbJson<Shipment[]>('/rest/v1/shipments?select=id,supplier_id,invoice_number,booking_reference,estimated_departure_date,estimated_arrival_date,vessel_name'),
    sbJson<Doc[]>('/rest/v1/shipment_documents?select=shipment_id,document_type'),
  ]);
  const hasDoc = (shipmentId: string, type: string) => docs.some((d) => d.shipment_id === shipmentId && d.document_type === type);
  const byRef = (ref: string) => shipments.find((s) => s.invoice_number === ref || s.booking_reference === ref);

  // La carpeta del proveedor es la que pueden leer los dos lados; con un solo proveedor, el suyo.
  const supplierId = shipments[0]?.supplier_id ?? (await sbJson<{ supplier_id: string }[]>('/rest/v1/supplier_catalog?select=supplier_id&limit=1'))[0]?.supplier_id;
  if (!supplierId) throw new Error('No hay ningún proveedor en la base de datos.');

  const seen: Record<string, unknown>[] = [];
  const findings: Record<string, unknown>[] = [];
  const pendientes: Record<string, unknown>[] = [];
  let guardados = 0;

  for (const m of messages) {
    const from = m.from?.emailAddress?.address ?? '';
    const dominio = domainOf(from);
    if (dominio) porDominio.set(dominio, (porDominio.get(dominio) ?? 0) + 1);
    if (vistos.has(m.id)) continue;
    const deFabrica = FACTORY().some((d) => dominio === d || dominio.endsWith('.' + d));
    const deTransitario = FORWARDER().some((d) => dominio === d || dominio.endsWith('.' + d));
    if (!deFabrica && !deTransitario) continue;

    const fila = {
      graph_id: m.id, received_at: m.receivedDateTime, from_address: from, subject: m.subject,
      source: deFabrica ? 'factory' : 'forwarder', web_link: m.webLink,
      shipment_id: null as string | null, outcome: 'none', note: null as string | null,
    };

    if (deFabrica) {
      const notas: string[] = [];
      if (!m.hasAttachments) {
        notas.push('Sin adjuntos.');
      } else {
        const { value: adjuntos } = await graph<{ value: GraphAttachment[] }>(token, `/users/${encodeURIComponent(mailbox)}/messages/${m.id}/attachments`);
        const ficheros = adjuntos.filter((a) => !a.isInline && isPdf(a));
        // El número de factura: del nombre de un CI del propio correo, o del asunto.
        const numeroCorreo = ficheros.map((a) => invoiceInName(a.name)).find(Boolean)
          ?? referencesIn(m.subject ?? '').find((r) => byRef(r)) ?? null;

        for (const a of ficheros) {
          const completo = await graph<GraphAttachment>(token, `/users/${encodeURIComponent(mailbox)}/messages/${m.id}/attachments/${(a as unknown as { id: string }).id}`);
          if (!completo.contentBytes) { notas.push(`${a.name}: no se pudo descargar.`); continue; }

          // El PDF se guarda SIEMPRE, aunque todavía no se sepa de qué envío es:
          // va a la carpeta del proveedor, que es la que luego pueden leer los dos lados.
          const tipo = docTypeOf(a.name);
          const bytes0 = Uint8Array.from(atob(completo.contentBytes), (c) => c.charCodeAt(0));
          // La factura se lee por dentro: lo que diga el PDF manda sobre el nombre del fichero.
          const leido: InvoiceData | null = tipo === 'commercial_invoice' ? readInvoice(await pdfText(bytes0)) : null;
          const numero = leido?.invoiceNumber ?? invoiceInName(a.name) ?? numeroCorreo;
          const envio = numero ? byRef(numero) : undefined;
          const ruta = `${envio?.supplier_id ?? supplierId}/correo/${crypto.randomUUID()}.pdf`;
          await sb(`/storage/v1/object/${BUCKET}/${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: bytes0 });

          // Se cuelga del envío solo si está claro y no pisa nada. Si no, queda sin asignar.
          const motivo = !tipo ? 'No se sabe qué documento es.'
            : !numero ? 'No se ha podido leer el número de factura.'
            : !envio ? `Todavía no hay ningún envío con la factura ${numero}.`
            : hasDoc(envio.id, tipo) ? 'El envío ya tiene ese documento: decide tú si lo sustituyes.'
            : null;

          if (!motivo && tipo && envio) {
            await sb('/rest/v1/shipment_documents', { method: 'POST', body: JSON.stringify({ shipment_id: envio.id, document_type: tipo, file_name: a.name, storage_path: ruta }) });
            docs.push({ shipment_id: envio.id, document_type: tipo });
            fila.shipment_id = envio.id;
            guardados++;
            notas.push(`${a.name} → envío ${numero}.`);
          } else {
            pendientes.push({
              graph_id: m.id, file_name: a.name, storage_path: ruta, guessed_type: tipo, guessed_invoice: numero,
              guessed_reference: referenceInName(a.name), extracted: leido && leido.invoiceNumber ? leido : null,
              from_address: from, subject: m.subject, received_at: m.receivedDateTime,
              shipment_id: envio?.id ?? null, reason: motivo,
            });
            if (envio) fila.shipment_id = envio.id;
            notas.push(`${a.name}: ${motivo}`);
          }
        }
        fila.outcome = guardados ? 'documents' : pendientes.length ? 'pending' : 'skipped';
      }
      fila.note = notas.join(' ') || null;
    }

    if (deTransitario) {
      const texto = topOfMessage(`${m.subject ?? ''} ${plainText(m)}`);
      const envio = referencesIn(texto).map(byRef).find(Boolean);
      if (!envio) {
        fila.note = 'No se ha reconocido a qué envío se refiere.';
      } else {
        fila.shipment_id = envio.id;
        const propuestas: [string, string | null, string | null][] = [
          ['estimated_departure_date', dateAfter(texto, ['etd', 'atd', 'fecha\\s*(?:de\\s*)?salida', 'salida', 'departure', 'sailing']), envio.estimated_departure_date],
          ['estimated_arrival_date', dateAfter(texto, ['eta', 'ata', 'fecha\\s*(?:de\\s*)?llegada', 'llegada', 'arrival']), envio.estimated_arrival_date],
          ['vessel_name', vesselIn(texto), envio.vessel_name],
        ];
        const nuevas = propuestas.filter(([, valor, actual]) => valor && valor !== actual);
        nuevas.forEach(([campo, valor]) => findings.push({ graph_id: m.id, shipment_id: envio.id, field: campo, value: valor }));
        fila.outcome = nuevas.length ? 'proposed' : 'skipped';
        fila.note = nuevas.length ? nuevas.map(([c, v]) => `${c}: ${v}`).join(' · ') : 'Nada nuevo que proponer.';
      }
    }

    seen.push(fila);
  }

  if (seen.length) await sb('/rest/v1/mailbox_messages', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(seen) });
  if (findings.length) await sb('/rest/v1/mailbox_findings', { method: 'POST', body: JSON.stringify(findings) });
  if (pendientes.length) await sb('/rest/v1/mailbox_documents', { method: 'POST', body: JSON.stringify(pendientes) });

  const remitentes = [...porDominio.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([d, n]) => `${d} (${n})`);
  return { leidos: messages.length, nuestros: seen.length, documentos: guardados, pendientes: pendientes.length, propuestas: findings.length, remitentes };
};


// ---------- Buscar en el correo los documentos que le faltan a un envío ----------

/** Los tres documentos de un envío. Si falta alguno, se busca en el buzón. */
const NECESARIOS = ['commercial_invoice', 'packing_list', 'bill_of_lading'] as const;

/**
 * Al revés que el repaso del buzón: parte de los envíos y busca sus papeles.
 * Solo cuelga un PDF cuando no hay duda de a qué envío pertenece:
 *   · es una factura y el número que lleva dentro es el del envío, o
 *   · el nombre del fichero lleva el número de factura o la referencia del envío.
 * Si no, lo deja estar: antes nada que un BL en el envío equivocado.
 */
export const buscarFaltantes = async () => {
  for (const k of ['GRAPH_TENANT_ID', 'GRAPH_CLIENT_ID', 'GRAPH_CLIENT_SECRET', 'MAILBOX_ADDRESS', 'SUPABASE_SERVICE_ROLE_KEY']) {
    if (!env(k)) throw new Error(`Falta la variable ${k} en Netlify.`);
  }
  const mailbox = env('MAILBOX_ADDRESS');
  const token = await graphToken();

  const [shipments, docs] = await Promise.all([
    sbJson<Shipment[]>('/rest/v1/shipments?select=id,supplier_id,invoice_number,booking_reference,estimated_departure_date,estimated_arrival_date,vessel_name&status=not.eq.cancelled'),
    sbJson<Doc[]>('/rest/v1/shipment_documents?select=shipment_id,document_type'),
  ]);
  const tiene = (id: string, tipo: string) => docs.some((d) => d.shipment_id === id && d.document_type === tipo);

  let colgados = 0;
  const buscados: string[] = [];
  const sinSuerte: string[] = [];

  for (const envio of shipments) {
    const faltan = NECESARIOS.filter((t) => !tiene(envio.id, t));
    if (!faltan.length) continue;
    const terminos = [envio.invoice_number, envio.booking_reference].filter(Boolean) as string[];
    if (!terminos.length) continue;
    buscados.push(envio.invoice_number || envio.booking_reference || envio.id);
    let encontrado = 0;

    for (const termino of terminos) {
      if (!faltan.some((t) => !tiene(envio.id, t))) break;
      const url = `${GRAPH}/users/${encodeURIComponent(mailbox)}/messages`
        + `?$search=${encodeURIComponent(`"${termino}"`)}`
        + `&$select=id,subject,receivedDateTime,hasAttachments,from&$top=25`;
      let mensajes: GraphMessage[] = [];
      try {
        ({ value: mensajes } = await graph<{ value: GraphMessage[] }>(token, url));
      } catch { continue; }

      for (const m of mensajes) {
        if (!m.hasAttachments) continue;
        const dominio = domainOf(m.from?.emailAddress?.address);
        const deFuera = ![...FACTORY(), ...FORWARDER()].some((d) => dominio === d || dominio.endsWith('.' + d));
        const { value: adjuntos } = await graph<{ value: GraphAttachment[] }>(token, `/users/${encodeURIComponent(mailbox)}/messages/${m.id}/attachments`);

        for (const a of adjuntos.filter((x) => !x.isInline && isPdf(x))) {
          const tipo = docTypeOf(a.name);
          if (!tipo || tiene(envio.id, tipo)) continue;

          const completo = await graph<GraphAttachment>(token, `/users/${encodeURIComponent(mailbox)}/messages/${m.id}/attachments/${(a as unknown as { id: string }).id}`);
          if (!completo.contentBytes) continue;
          const bytes = Uint8Array.from(atob(completo.contentBytes), (c) => c.charCodeAt(0));

          // ¿Seguro que este papel es de este envío?
          const porNombre = terminos.some((t) => a.name.toUpperCase().includes(t.toUpperCase()));
          const dentro = tipo === 'commercial_invoice' ? readInvoice(await pdfText(bytes)).invoiceNumber : null;
          const porDentro = Boolean(dentro && envio.invoice_number && dentro === envio.invoice_number);
          if (!porNombre && !porDentro) continue;
          // De un remitente que no es ni la fábrica ni el transitario, solo si el nombre lo dice.
          if (deFuera && !porNombre) continue;

          const ruta = `${envio.supplier_id}/correo/${crypto.randomUUID()}.pdf`;
          await sb(`/storage/v1/object/${BUCKET}/${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: bytes });
          await sb('/rest/v1/shipment_documents', { method: 'POST', body: JSON.stringify({ shipment_id: envio.id, document_type: tipo, file_name: a.name, storage_path: ruta }) });
          docs.push({ shipment_id: envio.id, document_type: tipo });
          colgados++;
          encontrado++;
        }
      }
    }
    if (!encontrado) sinSuerte.push(envio.invoice_number || envio.booking_reference || envio.id);
  }

  return { envios: buscados.length, colgados, sinSuerte };
};

// ---------- Completar un envío con lo que dice su factura ----------

interface SapLine { doc_entry: number; line_num: number; doc_num: number; item_code: string; open_quantity: number }

/** Las referencias se escriben de varias maneras: "SP-131HT/1x" aquí, "SP 131 HT/1" en SAP. */
const normaliza = (v: string) => v.toUpperCase().replace(/[\s.\-_]/g, '').trim();
const normalizaSuave = (v: string) => normaliza(v.replace(/["“”].*?["“”]/g, '')).replace(/X$/, '');
interface ShipmentFull extends Shipment { invoice_date: string | null; incoterm: string | null; port_of_loading: string | null; plastic_non_recycled_kg: number | null }

/** Baja un PDF del almacén y lo lee, diciendo qué ha pasado si no sale texto. */
const leerDeStorage = async (ruta: string) => {
  let bytes: Uint8Array;
  try {
    const res = await sb(`/storage/v1/object/${BUCKET}/${ruta}`);
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    return { text: '', pages: 0, error: `no se pudo bajar el PDF (${e instanceof Error ? e.message : String(e)})`, bytes: 0 };
  }
  const r = await leerPdf(bytes);
  return { ...r, bytes: bytes.length };
};

/**
 * Lee las facturas que ya están guardadas y rellena lo que falte:
 *  · en los documentos del correo que aún no se habían leído por dentro;
 *  · en el envío: fecha de factura, incoterm y puerto, sin pisar nada puesto a mano;
 *  · las líneas del envío, cruzando cada línea de la factura (pedido + referencia)
 *    con las líneas abiertas de SAP. Solo en envíos que todavía no tienen mercancía.
 */
export const completarConFacturas = async (soloEnvio?: string) => {
  if (!env('SUPABASE_SERVICE_ROLE_KEY')) throw new Error('Falta SUPABASE_SERVICE_ROLE_KEY en Netlify.');

  // 1) Documentos del correo guardados antes de saber leer PDF
  const pendientes = await sbJson<{ id: string; storage_path: string; guessed_invoice: string | null }[]>(
    '/rest/v1/mailbox_documents?select=id,storage_path,guessed_invoice&status=eq.pending&extracted=is.null&guessed_type=eq.commercial_invoice');
  let leidos = 0;
  for (const d of pendientes) {
    const datos = readInvoice((await leerDeStorage(d.storage_path)).text);
    if (!datos.invoiceNumber) continue;
    await sb(`/rest/v1/mailbox_documents?id=eq.${d.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ extracted: datos, guessed_invoice: d.guessed_invoice ?? datos.invoiceNumber }),
    });
    leidos++;
  }

  // 2) Envíos a los que les falten datos de cabecera o mercancía
  const [shipments, docs, lineas] = await Promise.all([
    sbJson<ShipmentFull[]>('/rest/v1/shipments?select=id,supplier_id,invoice_number,booking_reference,invoice_date,incoterm,port_of_loading,plastic_non_recycled_kg,estimated_departure_date,estimated_arrival_date,vessel_name&status=not.eq.cancelled'),
    sbJson<{ shipment_id: string; document_type: string; storage_path: string }[]>('/rest/v1/shipment_documents?select=shipment_id,document_type,storage_path'),
    sbJson<{ shipment_id: string }[]>('/rest/v1/shipment_lines?select=shipment_id'),
  ]);
  const conMercancia = new Set(lineas.map((l) => l.shipment_id));

  let completados = 0;
  let conLineas = 0;
  // Por qué un envío se queda como está: es lo primero que hace falta saber cuando no pasa nada.
  const porQue: string[] = [];
  for (const envio of shipments) {
    if (soloEnvio && envio.id !== soloEnvio) continue;
    const quien = envio.invoice_number || envio.booking_reference || envio.id.slice(0, 8);
    const factura = docs.find((d) => d.shipment_id === envio.id && d.document_type === 'commercial_invoice');
    if (!factura) continue;
    const faltaCabecera = !envio.invoice_date || !envio.incoterm || !envio.port_of_loading;
    const faltaMercancia = !conMercancia.has(envio.id);
    if (!faltaCabecera && !faltaMercancia && !soloEnvio) continue;

    const pdf = await leerDeStorage(factura.storage_path);
    if (!pdf.text.trim()) {
      porQue.push(pdf.error
        ? `${quien}: no se pudo leer el PDF — ${pdf.error}`
        : `${quien}: el PDF tiene ${pdf.pages} página${pdf.pages === 1 ? '' : 's'} y ni una letra: está escaneado`);
      continue;
    }
    const datos = readInvoice(pdf.text);
    if (!datos.invoiceNumber) { porQue.push(`${quien}: no se encuentra el "Invoice No." dentro del PDF`); continue; }
    // Por si acaso: la factura colgada tiene que ser la de este envío.
    if (envio.invoice_number && datos.invoiceNumber !== envio.invoice_number) {
      porQue.push(`${quien}: la factura colgada es la ${datos.invoiceNumber}`);
      continue;
    }

    if (faltaCabecera) {
      const patch: Record<string, unknown> = {};
      if (!envio.invoice_date && datos.invoiceDate) patch.invoice_date = datos.invoiceDate;
      if (!envio.incoterm && datos.incoterm) patch.incoterm = datos.incoterm;
      if (!envio.port_of_loading && datos.portOfLoading) patch.port_of_loading = datos.portOfLoading;
      if (envio.plastic_non_recycled_kg == null && datos.plasticKg) patch.plastic_non_recycled_kg = datos.plasticKg;
      if (Object.keys(patch).length) {
        await sb(`/rest/v1/shipments?id=eq.${envio.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
        completados++;
      }
    }

    // La mercancía: cada línea de la factura contra su línea de pedido en SAP
    if (faltaMercancia && datos.lines.length) {
      const pedidos = [...new Set(datos.lines.map((l) => l.po))];
      const sap = await sbJson<SapLine[]>(
        `/rest/v1/sap_purchase_supply?select=doc_entry,line_num,doc_num,item_code,open_quantity&doc_num=in.(${pedidos.join(',')})`);
      const nuevos: Record<string, unknown>[] = [];
      for (const l of datos.lines) {
        const sapLine = sap.find((x) => x.doc_num === l.po && normaliza(x.item_code) === normaliza(l.itemCode))
          ?? sap.find((x) => x.doc_num === l.po && normalizaSuave(x.item_code) === normalizaSuave(l.itemCode));
        if (!sapLine) continue;
        nuevos.push({
          supplier_id: envio.supplier_id, sap_doc_entry: sapLine.doc_entry, sap_line_num: sapLine.line_num,
          sap_po_number: sapLine.doc_num, item_code: sapLine.item_code, ordered_open_quantity: sapLine.open_quantity,
          planned_quantity: l.quantity, planned_ready_date: datos.invoiceDate ?? new Date().toISOString().slice(0, 10),
          status: 'selected',
        });
      }
      if (!nuevos.length) {
        porQue.push(`${quien}: la factura pide ${datos.lines.map((l) => `${l.itemCode} (pedido ${l.po})`).join(', ')}, y eso no está en los pedidos abiertos de SAP`);
      }
      if (nuevos.length) {
        const creados = await (await sb('/rest/v1/production_plan_lines', {
          method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(nuevos),
        })).json() as { id: string; planned_quantity: number }[];
        await sb('/rest/v1/shipment_lines', {
          method: 'POST',
          body: JSON.stringify(creados.map((x) => ({ shipment_id: envio.id, plan_line_id: x.id, shipped_quantity: x.planned_quantity }))),
        });
        conLineas++;
      }
    }
  }

  return { leidos, completados, conLineas, porQue };
};
