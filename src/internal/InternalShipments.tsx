import { Fragment, useEffect, useRef, useState } from 'react';
import { Field } from '../App';
import { OcrFactura } from './OcrFactura';
import { hasDoc, isOpenShipment, shipmentQty, supplierDocsDone } from '../calc';
import { supabase } from '../supabase';
import { useStore } from '../store';
import type { DocType, MailboxDocument, MailboxFinding, Shipment, ShipmentStatus, TransportMode } from '../types';
import { ActionButton, Modal, Search, useAsk, useToast } from '../ui';
import { MODOS, modoIcono, modoTexto } from '../transport';
import { fmt, fmtDate, fmtShort, matches, today } from '../utils';
import { useSort } from '../sort';
import { DocCell } from '../supplier/Shipments';
import { Declarations } from './Declarations';
import { ShipmentProgress, shipmentStatusText } from '../ShipmentProgress';

export const statusEs: Record<ShipmentStatus, string> = {
  draft: 'En preparación', submitted: 'Enviado a TECASA', booked: 'Transporte reservado', shipped: 'En tránsito', arrived: 'Recibido', closed: 'Completado', cancelled: 'Cancelado',
};

/** The transport reference TECASA types in (booking / expedición). Old shipments copied the
 *  invoice number into this field, so a value equal to the invoice is not a real reference. */
export const shipmentRef = (s: Shipment) => (s.booking_reference && s.booking_reference !== s.invoice_number ? s.booking_reference : '');

export function InternalShipments() {
  const store = useStore();
  const toast = useToast();
  const open = store.shipments.filter(isOpenShipment);
  const [f, setF] = useState<'open' | 'history'>('open');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Shipment | null>(null);
  const [plastics, setPlastics] = useState<{ s: Shipment | null } | null>(null);
  const list = store.shipments.filter((s) => f === 'open' ? isOpenShipment(s) : !isOpenShipment(s) && s.status !== 'cancelled');
  const t = today();
  const statusOrder: ShipmentStatus[] = ['draft', 'submitted', 'booked', 'shipped', 'arrived', 'closed', 'cancelled'];
  const { sorted, by } = useSort(list, {
    inv: (s) => s.invoice_number || s.booking_reference || s.shipment_number, units: (s) => shipmentQty(s),
    ref: (s) => shipmentRef(s), modo: (s) => s.transport_mode, etd: (s) => s.estimated_departure_date, eta: (s) => s.estimated_arrival_date,
    status: (s) => statusOrder.indexOf(s.status),
  });
  // Kg de plástico del trimestre en curso: es lo que pide la declaración de la Ley 7/2022
  const trimestre = (() => {
    const hoy = new Date();
    const q = Math.floor(hoy.getMonth() / 3);
    const desde = new Date(hoy.getFullYear(), q * 3, 1).toISOString().slice(0, 10);
    const dentro = store.shipments.filter((x) => (x.invoice_date ?? x.estimated_departure_date ?? '') >= desde);
    return {
      etiqueta: `Q${q + 1} ${hoy.getFullYear()}`,
      reciclado: dentro.reduce((n, x) => n + (x.plastic_recycled_kg ?? 0), 0),
      virgen: dentro.reduce((n, x) => n + (x.plastic_non_recycled_kg ?? 0), 0),
    };
  })();

  return (
    <div className="sheet-page">
      {(trimestre.reciclado > 0 || trimestre.virgen > 0) && (
        <div className="plastic-card" title="Suma de los envíos de este trimestre, para la declaración de plásticos">
          <span className="plastic-icon" aria-hidden>♻</span>
          <span>
            <small>ENVASES DE PLÁSTICO · {trimestre.etiqueta}</small>
            <b className="mono">{fmt(trimestre.reciclado)} kg reciclado · {fmt(trimestre.virgen)} kg virgen</b>
          </span>
        </div>
      )}
      <SinAsignar />
      <div className="sheet-bar">
        <div className="seg">
          {([['open', 'Abiertos', open.length], ['history', 'Historial', store.shipments.filter((s) => !isOpenShipment(s) && s.status !== 'cancelled').length]] as const).map(([k, l, n]) => (
            <button key={k} className={f === k ? 'active' : ''} onClick={() => setF(k)}>{l} <b>{n}</b></button>
          ))}
        </div>
        <div className="row-actions">
          <RevisarCorreo />
          <button className="btn ghost sm" onClick={() => setPlastics({ s: null })} title="Plásticos y gases fluorados, para cualquier importación">Declaraciones para aduana</button>
        </div>
      </div>
      {list.length === 0 ? (
        <div className="sheet-empty">No hay envíos.</div>
      ) : (
        <div className="sheet-wrap">
          <table className="sheet">
            <thead>
              <tr><th>{by('inv', 'Factura')}</th><th className="num">{by('units', 'Uds')}</th><th>{by('ref', 'Referencia')}</th><th>{by('modo', 'Transporte')}</th><th>{by('etd', 'Salida')}</th><th>{by('eta', 'Llegada')}</th><th>Factura</th><th>PL</th><th>BL</th><th>{by('status', 'Estado')}</th><th className="c-act">Acciones</th></tr>
            </thead>
            <tbody>
              {sorted.map((s) => {
                const old = isOpenShipment(s) && s.estimated_arrival_date && s.estimated_arrival_date < t;
                return (
                  <Fragment key={s.id}>
                    <tr className={isOpenShipment(s) && (!s.estimated_arrival_date || !supplierDocsDone(s) || !hasDoc(s, 'bill_of_lading')) ? 'attn' : ''}>
                      <td><button className="mini-link strong" onClick={() => setExpanded(expanded === s.id ? null : s.id)}>{expanded === s.id ? '▾' : '▸'} {s.invoice_number || s.booking_reference || s.shipment_number}</button></td>
                      <td className="num">{fmt(shipmentQty(s))}</td>
                      <td>{shipmentRef(s) || <button className="mini-link quiet" onClick={() => setEdit(s)} title="Añadir la referencia del envío">+ Referencia</button>}</td>
                      <td>{s.transport_mode ? <span title={modoTexto(s.transport_mode, true)}>{modoIcono(s.transport_mode)} {modoTexto(s.transport_mode, true)}</span> : <button className="mini-link quiet" onClick={() => setEdit(s)} title="Decir cómo viaja">+ Transporte</button>}</td>
                      <td className="mono">{fmtShort(s.estimated_departure_date, 'es-ES')}</td>
                      <td className={'mono ' + (!s.estimated_arrival_date ? 'st-bad' : '')}>{s.estimated_arrival_date ? fmtShort(s.estimated_arrival_date, 'es-ES') : 'Sin ETA'}</td>
                      <td><DocCell s={s} type="commercial_invoice" readOnly es /></td>
                      <td><DocCell s={s} type="packing_list" readOnly es /></td>
                      <td><DocCell s={s} type="bill_of_lading" es /></td>
                      <td className={old ? 'st-warn' : ''} title={s.sap_receipt_numbers ? 'Entradas de mercancía en SAP: ' + s.sap_receipt_numbers : old ? 'La ETA ya pasó: ¿cerrar el envío?' : ''}>
                        <EstadoEnvio s={s} />{old && !s.received_at ? <small className="block warn-text">¿llegó?</small> : null}
                        {s.received_at && <small className="receipt-note">Recibido en SAP {fmtDate(s.received_at, 'es-ES')}</small>}
                        {!s.received_at && s.sap_receipt_numbers && <small className="receipt-note partial">Recibido en parte en SAP</small>}
                      </td>
                      <td className="c-act">
                        <div className="row-actions">
                          {isOpenShipment(s) && (
                            <>
                            {!s.received_at && <ActionButton
                              className="btn sm primary"
                              busyText="Guardando…"
                              confirmar={{ title: '¿El envío ha llegado?', message: 'Se marcará como recibido y pasará al historial.', confirmText: 'Sí, ha llegado', cancelText: 'Todavía no' }}
                              onClick={async () => {
                                const r = await store.updateShipment(s.id, { status: 'arrived', estimated_arrival_date: today() });
                                toast(r.ok ? 'Envío marcado como recibido y guardado en el historial.' : r.error, r.ok ? 'ok' : 'error');
                              }}
                            >
                              Marcar recibido
                            </ActionButton>}
                            <button className="btn sm" onClick={() => setEdit(s)}>Editar</button>
                            </>
                          )}
                          <button className="btn sm ghost" onClick={() => setPlastics({ s })} title="Plásticos (Ley 7/2022) y gases fluorados (UE 2024/573)">Declaraciones</button>
                        </div>
                      </td>
                    </tr>
                    <DelCorreo s={s} />
                    {expanded === s.id && (
                      <tr className="sheet-detail">
                        <td colSpan={11}>
                          {s.sap_receipt_numbers && (
                            <p className="receipt-line">Entradas de mercancía en SAP: <b>{s.sap_receipt_numbers}</b>{s.received_at ? ` · última el ${fmtDate(s.received_at, 'es-ES')}` : ' · todavía falta material por recibir'}</p>
                          )}
                          <table className="sheet inner">
                            <thead><tr><th>Referencia</th><th>Pedido SAP</th><th className="num">Uds</th></tr></thead>
                            <tbody>
                              {s.shipment_lines.map((l) => (
                                <tr key={l.plan_line_id}><td><b>{l.production_plan_lines?.item_code ?? '—'}</b></td><td>{l.production_plan_lines?.sap_po_number ?? '—'}</td><td className="num">{fmt(l.shipped_quantity)}</td></tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {edit && <EditDialog s={edit} onClose={() => setEdit(null)} />}
      {plastics && <Declarations s={plastics.s} onClose={() => setPlastics(null)} />}
    </div>
  );
}

/** Lanza ahora la revisión del buzón, sin esperar a la pasada de la hora. */
function RevisarCorreo() {
  const store = useStore();
  const toast = useToast();
  const ask = useAsk();
  if (store.demo || store.readOnly) return null;

  const llamar = async (cuerpo: Record<string, unknown>) => {
    const { data } = await supabase.auth.getSession();
    const res = await fetch('/api/mailbox-scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    return res.json() as Promise<Record<string, unknown>>;
  };

  const revisar = async (days?: number) => {
    const r = await llamar(days ? { days } : {}) as { error?: string; documentos?: number; pendientes?: number; propuestas?: number; leidos?: number; remitentes?: string[] };
    if (r.error) return toast(r.error, 'error');
    const partes = [
      r.documentos ? `${r.documentos} documento${r.documentos === 1 ? '' : 's'} colgado${r.documentos === 1 ? '' : 's'}` : '',
      r.pendientes ? `${r.pendientes} sin asignar` : '',
      r.propuestas ? `${r.propuestas} fecha${r.propuestas === 1 ? '' : 's'} por confirmar` : '',
    ].filter(Boolean);
    if (partes.length) toast(partes.join(' · '), 'ok');
    else if (r.remitentes?.length) toast(`Nada nuevo. De ${r.leidos} correos mirados, los remitentes más frecuentes son: ${r.remitentes.join(', ')}.`, 'ok');
    else toast('Nada nuevo en el correo.', 'ok');
    await store.reload();
  };

  return (
    <>
      <ActionButton className="btn ghost sm" busyText="Mirando el correo…" title="Mira ahora el buzón de TECASA: facturas de Jiulong y avisos de embarque" onClick={() => revisar()}>Revisar el correo</ActionButton>
      <ActionButton className="btn ghost sm" busyText="Buscando en el correo…" title="Busca en el buzón los papeles que faltan y rellena cada envío con lo que dice su factura: fecha, incoterm, puerto y mercancía" onClick={async () => {
        const r = await llamar({ mode: 'missing' }) as { error?: string; envios?: number; colgados?: number; sinSuerte?: string[]; completados?: number; conLineas?: number; porQue?: string[] };
        if (r.error) return toast(r.error, 'error');
        const partes = [
          r.colgados ? `${r.colgados} documento${r.colgados === 1 ? '' : 's'} del correo` : '',
          r.completados ? `${r.completados} con fecha e incoterm de la factura` : '',
          r.conLineas ? `${r.conLineas} con su mercancía` : '',
        ].filter(Boolean);
        const falta = r.sinSuerte?.length ? ` Sin encontrar: ${r.sinSuerte.join(', ')}.` : '';
        const motivos = r.porQue?.length ? ' ' + r.porQue.join('. ') + '.' : '';
        toast(partes.length ? partes.join(' · ') + '.' + motivos : `Nada que completar.${falta}${motivos}`, partes.length ? 'ok' : 'error');
        await store.reload();
      }}>Completar con el correo</ActionButton>
      <ActionButton className="btn ghost sm" busyText="Buscando…" title="Mirar también correos antiguos" onClick={async () => {
        const dias = await ask({ title: '¿Hasta cuándo miramos?', message: 'Días hacia atrás en el buzón. Lo ya revisado no se repite.', input: { label: 'Días', type: 'text', value: '90' }, confirmText: 'Buscar', cancelText: 'Dejarlo' });
        if (typeof dias !== 'string' || !Number(dias)) return;
        await revisar(Number(dias));
      }}>Más atrás…</ActionButton>
    </>
  );
}

const TIPO_DOC: [DocType, string][] = [['commercial_invoice', 'Factura'], ['packing_list', 'PL'], ['bill_of_lading', 'BL'], ['other', 'Otro']];

/** Los PDF que han llegado por correo y todavía no cuelgan de ningún envío. */
function SinAsignar() {
  const store = useStore();
  const toast = useToast();
  const pend = store.mailDocs.filter((d) => d.status === 'pending');
  if (!pend.length) return null;
  return (
    <section className="inbox-card">
      <div className="inbox-head">
        <span aria-hidden>📥</span> Del correo, sin asignar <b>{pend.length}</b>
        <small>Llegaron por correo y no cuelgan de ningún envío. Elige el envío, o crea uno nuevo con el número de factura que trae.</small>
      </div>
      <table className="sheet inbox-table">
        <thead>
          <tr><th>Fichero</th><th>De</th><th>Llegó</th><th>Factura</th><th>Referencia</th><th>Documento</th><th>Envío</th><th className="c-act">Acciones</th></tr>
        </thead>
        <tbody>
          {pend.map((d) => <FilaSinAsignar key={d.id} d={d} onDone={(m, ok) => toast(m, ok ? 'ok' : 'error')} />)}
        </tbody>
      </table>
    </section>
  );
}

function FilaSinAsignar({ d, onDone }: { d: MailboxDocument; onDone: (m: string, ok: boolean) => void }) {
  const store = useStore();
  const [tipo, setTipo] = useState<DocType>(d.guessed_type ?? 'commercial_invoice');
  const [envio, setEnvio] = useState(d.shipment_id ?? '');
  const abiertos = store.shipments.filter(isOpenShipment);
  return (
    <tr>
      <td>
        <button className="mini-link strong" onClick={() => store.openDoc(d.storage_path)} title="Abrir el PDF">{d.file_name}</button>
        {d.extracted?.lines?.length ? (
          <small className="block muted">
            {d.extracted.lines.length} referencia{d.extracted.lines.length === 1 ? '' : 's'}
            {d.extracted.totalQuantity ? ` · ${d.extracted.totalQuantity.toLocaleString('es-ES')} uds` : ''}
            {d.extracted.incoterm ? ` · ${d.extracted.incoterm} ${d.extracted.portOfLoading ?? ''}` : ''}
            {d.extracted.invoiceDate ? ` · ${fmtShort(d.extracted.invoiceDate, 'es-ES')}` : ''}
          </small>
        ) : d.reason ? <small className="block muted">{d.reason}</small> : null}
      </td>
      <td><small>{d.from_address}</small></td>
      <td className="mono">{fmtShort(d.received_at.slice(0, 10), 'es-ES')}</td>
      <td className="mono">{d.guessed_invoice ?? <span className="muted">—</span>}</td>
      <td className="mono">{d.guessed_reference ?? <span className="muted">—</span>}</td>
      <td>
        <select value={tipo} onChange={(e) => setTipo(e.target.value as DocType)}>
          {TIPO_DOC.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </td>
      <td>
        <select value={envio} onChange={(e) => setEnvio(e.target.value)}>
          <option value="">Elegir envío…</option>
          {abiertos.map((s) => <option key={s.id} value={s.id}>{s.invoice_number || s.booking_reference || s.shipment_number}</option>)}
          <option value="__nuevo__">➕ Crear envío {d.guessed_invoice ? d.guessed_invoice : 'nuevo'}</option>
        </select>
      </td>
      <td className="c-act">
        <div className="row-actions end">
          <ActionButton className="btn sm primary" busyText="…" disabled={!envio} onClick={async () => {
            const r = envio === '__nuevo__' ? await store.shipmentFromMailDoc(d) : await store.fileMailDoc(d, { shipmentId: envio, type: tipo });
            onDone(r.ok ? (envio === '__nuevo__' ? 'Envío creado con el documento colgado.' : 'Documento colgado del envío.') : r.error, r.ok);
          }}>{envio === '__nuevo__' ? 'Crear el envío' : 'Colgar del envío'}</ActionButton>
          <ActionButton className="btn sm ghost" busyText="…" confirmar={{ title: '¿Descartar este documento?', message: 'Se quita de la lista. El fichero sigue guardado.', confirmText: 'Descartar', cancelText: 'Dejarlo', danger: true }} onClick={async () => {
            const r = await store.fileMailDoc(d, null);
            onDone(r.ok ? 'Descartado.' : r.error, r.ok);
          }}>Descartar</ActionButton>
        </div>
      </td>
    </tr>
  );
}

const CAMPO: Record<MailboxFinding['field'], string> = {
  estimated_departure_date: 'Salida', estimated_arrival_date: 'Llegada', vessel_name: 'Buque',
};

/** Lo que la app ha leído en un correo del transitario y todavía nadie ha confirmado. */
function DelCorreo({ s }: { s: Shipment }) {
  const store = useStore();
  const toast = useToast();
  const mias = store.mailFindings.filter((f) => f.shipment_id === s.id && f.status === 'pending');
  if (!mias.length) return null;
  const actual = (f: MailboxFinding) => {
    const v = s[f.field];
    return v ? (f.field === 'vessel_name' ? String(v) : fmtDate(String(v), 'es-ES')) : null;
  };
  const nuevo = (f: MailboxFinding) => (f.field === 'vessel_name' ? f.value : fmtDate(f.value, 'es-ES'));
  const decidir = async (f: MailboxFinding, aceptar: boolean) => {
    const r = await store.decideFinding(f, aceptar);
    toast(r.ok ? (aceptar ? `${CAMPO[f.field]} guardada en el envío.` : 'Descartado.') : r.error, r.ok ? 'ok' : 'error');
  };
  return (
    <tr className="mail-row">
      <td colSpan={11}>
        <div className="mail-head"><span aria-hidden>✉</span> Del correo, sin confirmar</div>
        <table className="mail-table">
          <tbody>
            {mias.map((f) => (
              <tr key={f.id}>
                <td className="mail-campo">{CAMPO[f.field]}</td>
                <td className="mail-antes mono">{actual(f) ?? '—'}</td>
                <td className="mail-flecha" aria-hidden>→</td>
                <td className="mail-nuevo mono"><b>{nuevo(f)}</b></td>
                <td className="mail-act">
                  <div className="row-actions end">
                    <ActionButton className="btn sm primary" busyText="…" onClick={() => decidir(f, true)}>Guardar</ActionButton>
                    <ActionButton className="btn sm ghost" busyText="…" onClick={() => decidir(f, false)}>Descartar</ActionButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/** Los estados por los que pasa un envío, en orden. TECASA puede ponerlos a mano desde la lista. */
const PASOS: ShipmentStatus[] = ['draft', 'submitted', 'booked', 'shipped', 'arrived', 'closed'];

/** El estado del envío, cambiable con un clic: no hace falta entrar en Editar. */
function EstadoEnvio({ s }: { s: Shipment }) {
  const store = useStore();
  const toast = useToast();
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = () => setAbierto(false);
    window.addEventListener('scroll', fuera, true);
    window.addEventListener('resize', fuera);
    document.addEventListener('mousedown', fuera);
    return () => {
      window.removeEventListener('scroll', fuera, true);
      window.removeEventListener('resize', fuera);
      document.removeEventListener('mousedown', fuera);
    };
  }, [abierto]);

  if (store.readOnly || s.status === 'cancelled') return <ShipmentProgress shipment={s} es />;

  const abrir = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 4, left: r.left });
    setAbierto(true);
  };

  const poner = async (estado: ShipmentStatus) => {
    setAbierto(false);
    if (estado === s.status) return;
    const extra = estado === 'arrived' || estado === 'closed' ? { estimated_arrival_date: s.estimated_arrival_date ?? today() } : {};
    const r = await store.updateShipment(s.id, { status: estado, ...extra });
    if (!r.ok) return toast(r.error, 'error');
    toast(estado === 'arrived' || estado === 'closed'
      ? `Envío marcado como ${shipmentStatusText(estado, true).toLowerCase()}. Pasa al historial.`
      : `Estado cambiado a ${shipmentStatusText(estado, true).toLowerCase()}.`, 'ok');
  };

  return (
    <>
      <button
        ref={ref}
        className="estado-btn"
        title="Cambiar el estado del envío"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={abrir}
      >
        <ShipmentProgress shipment={s} es />
        <span className="estado-caret" aria-hidden>▾</span>
      </button>
      {abierto && pos && (
        <div className="menu estado-menu" style={{ position: 'fixed', top: pos.top, left: pos.left }} onMouseDown={(e) => e.stopPropagation()}>
          {PASOS.map((k) => (
            <button key={k} className={k === s.status ? 'activo' : ''} onClick={() => poner(k)}>
              {shipmentStatusText(k, true)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Qué artículos van en el envío: los que lleva y cómo meter más. */
function Mercancia({ s }: { s: Shipment }) {
  const store = useStore();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [cant, setCant] = useState<Record<string, string>>({});
  const [ocr, setOcr] = useState<string | null>(null);

  const planById = new Map(store.plans.map((p) => [p.id, p]));
  const dentro = s.shipment_lines.map((l) => ({ l, plan: planById.get(l.plan_line_id) }));
  const total = s.shipment_lines.reduce((a, l) => a + l.shipped_quantity, 0);

  // Lo que dice la factura, si se ha podido leer
  const factura = store.mailDocs.find((d) => d.shipment_id === s.id && d.extracted?.lines?.length)?.extracted ?? null;
  const facturaPath = s.shipment_documents.filter((d) => d.document_type === 'commercial_invoice').at(-1)?.storage_path ?? '';

  const candidatas = q.trim().length < 2 ? [] : store.poLines
    .filter((l) => l.open_quantity > 0 && matches(q, l.item_code, l.description ?? '', String(l.doc_num)))
    .slice(0, 12);

  const meter = async (line: typeof store.poLines[number]) => {
    const clave = `${line.doc_entry}-${line.line_num}`;
    const n = Number(cant[clave] ?? line.open_quantity);
    if (!Number.isFinite(n) || n <= 0) return toast('Pon cuántas unidades van.', 'error');
    const r = await store.addShipmentGoods(s.id, [{ line, quantity: n }]);
    toast(r.ok ? `${line.item_code} añadido al envío.` : r.error, r.ok ? 'ok' : 'error');
    if (r.ok) setCant({ ...cant, [clave]: '' });
  };

  const releer = async () => {
    const { data } = await supabase.auth.getSession();
    const res = await fetch('/api/mailbox-scan', {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'reread', shipmentId: s.id }),
    });
    const r = await res.json() as { error?: string; completados?: number; conLineas?: number; porQue?: string[] };
    if (r.error) return toast(r.error, 'error');
    if (r.conLineas || r.completados) {
      toast([r.conLineas ? 'mercancía' : '', r.completados ? 'fecha, incoterm y puerto' : ''].filter(Boolean).join(' y ') + ' de la factura.', 'ok');
    } else {
      toast(r.porQue?.length ? r.porQue.join('. ') : 'La factura no añade nada nuevo.', r.porQue?.length ? 'error' : 'ok');
    }
    await store.reload();
  };

  return (
    <div className="merca">
      <div className="merca-top">
        <span className="side-eyebrow">Mercancía del envío {total ? `· ${fmt(total)} uds` : ''}</span>
        {!store.demo && !store.readOnly && hasDoc(s, 'commercial_invoice') && (
          <div className="row-actions">
            <ActionButton className="btn ghost sm" busyText="Leyendo la factura…" title="Lee la factura colgada y mete lo que dice: pedido, referencia y unidades" onClick={releer}>Releer la factura</ActionButton>
            <button className="btn ghost sm" title="Si la factura es un escaneo, reconoce su texto aquí mismo" onClick={() => setOcr(facturaPath)}>Si está escaneada…</button>
          </div>
        )}
      </div>
      {ocr && <OcrFactura s={s} path={ocr} onClose={() => setOcr(null)} />}
      {dentro.length ? (
        <table className="merca-tabla">
          <thead><tr><th>Referencia</th><th>Pedido</th><th className="num">Unidades</th><th className="c-act"></th></tr></thead>
          <tbody>
            {dentro.map(({ l, plan }) => (
              <tr key={l.plan_line_id}>
                <td><b>{plan?.item_code ?? '—'}</b></td>
                <td className="mono">{plan?.sap_po_number ?? '—'}</td>
                <td className="num mono">{fmt(l.shipped_quantity)}</td>
                <td className="c-act">
                  <ActionButton className="btn ghost sm" busyText="…" confirmar={{ title: '¿Quitarlo del envío?', message: 'Vuelve a estar disponible para otro envío.', confirmText: 'Quitar', cancelText: 'Dejarlo', danger: true }}
                    onClick={async () => { const r = await store.removeShipmentGoods(s.id, l.plan_line_id); toast(r.ok ? 'Quitado del envío.' : r.error, r.ok ? 'ok' : 'error'); }}>Quitar</ActionButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted small">Todavía no lleva nada. Busca la referencia abajo y añádela.</p>}

      {factura && (
        <p className="merca-factura">
          La factura dice: {factura.lines.map((l) => `${l.itemCode} · ${fmt(l.quantity)} uds (pedido ${l.po})`).join(' — ')}
        </p>
      )}

      <Search value={q} onChange={setQ} placeholder="Buscar referencia o número de pedido para añadir" />
      {candidatas.length > 0 && (
        <table className="merca-tabla">
          <thead><tr><th>Referencia</th><th>Pedido</th><th className="num">Pendiente</th><th className="num">Van</th><th className="c-act"></th></tr></thead>
          <tbody>
            {candidatas.map((l) => {
              const clave = `${l.doc_entry}-${l.line_num}`;
              return (
                <tr key={clave}>
                  <td><b>{l.item_code}</b><small className="block muted truncate">{l.description}</small></td>
                  <td className="mono">{l.doc_num}</td>
                  <td className="num mono">{fmt(l.open_quantity)}</td>
                  <td className="num"><input className="merca-cant" type="number" min={1} max={l.open_quantity} value={cant[clave] ?? ''} placeholder={String(l.open_quantity)} onChange={(e) => setCant({ ...cant, [clave]: e.target.value })} /></td>
                  <td className="c-act"><ActionButton className="btn primary sm" busyText="…" onClick={() => meter(l)}>Añadir</ActionButton></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function EditDialog({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [v, setV] = useState({
    invoice_number: s.invoice_number ?? '',
    booking_reference: shipmentRef(s),
    estimated_departure_date: s.estimated_departure_date ?? '',
    estimated_arrival_date: s.estimated_arrival_date ?? '',
    transport_mode: s.transport_mode ?? '',
    status: s.status,
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    if (!v.invoice_number.trim() || !v.estimated_departure_date) return toast('Factura y fecha de salida son obligatorias.', 'error');
    const r = await store.updateShipment(s.id, {
      invoice_number: v.invoice_number.trim(),
      booking_reference: v.booking_reference.trim() || null,
      estimated_departure_date: v.estimated_departure_date,
      estimated_arrival_date: v.estimated_arrival_date || null,
      transport_mode: (v.transport_mode || null) as TransportMode | null,
      status: v.status as ShipmentStatus,
    });
    toast(r.ok ? 'Envío actualizado. Jiulong ya lo ve.' : r.error, r.ok ? 'ok' : 'error');
    if (r.ok) onClose();
  };
  return (
    <Modal title="Completar envío" eyebrow={`FACTURA ${s.invoice_number ?? ''}`} onClose={onClose} wide>
      <div className="stack">
        <div className="grid-2">
          <Field label="Número de factura"><input value={v.invoice_number} onChange={set('invoice_number')} /></Field>
          <Field label="Estado">
            <select value={v.status} onChange={set('status')}>
              {(['draft', 'booked', 'shipped', 'arrived', 'closed'] as ShipmentStatus[]).map((k) => <option key={k} value={k}>{statusEs[k]}</option>)}
            </select>
          </Field>
          <Field label="Salida (ETD)"><input type="date" value={v.estimated_departure_date} onChange={set('estimated_departure_date')} /></Field>
          <Field label="Llegada estimada (ETA)"><input type="date" value={v.estimated_arrival_date} onChange={set('estimated_arrival_date')} /></Field>
          <Field label="Cómo viaja">
            <select value={v.transport_mode} onChange={set('transport_mode')}>
              <option value="">Sin decidir</option>
              {MODOS.map((m) => <option key={m.key} value={m.key}>{m.icon} {m.es}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Referencia del envío" hint="La vuestra o la del transitario: expedición, booking, AWB, nº de contenedor…"><input value={v.booking_reference} onChange={set('booking_reference')} placeholder="p. ej. EXP-2026/1184" /></Field>

        <Mercancia s={s} />

        <div className="docs-envio">
          <span className="side-eyebrow">Documentos del envío</span>
          <div className="docs-envio-grid">
            <span><small>BL · lo subís vosotros</small><DocCell s={s} type="bill_of_lading" es /></span>
            <span><small>Factura · la sube Jiulong</small><DocCell s={s} type="commercial_invoice" readOnly es /></span>
            <span><small>PL · lo sube Jiulong</small><DocCell s={s} type="packing_list" readOnly es /></span>
          </div>
        </div>
        <div className="modal-actions spread">
          <ActionButton
            className="btn danger-ghost"
            busyText="Cancelando…"
            confirmar={{ title: '¿Cancelar este envío?', message: 'Los lotes vuelven a estar disponibles para que Jiulong los envíe de nuevo.', confirmText: 'Cancelar el envío', cancelText: 'Dejarlo', danger: true }}
            onClick={async () => {
              const r = await store.cancelShipment(s);
              toast(r.ok ? 'Envío cancelado. Lotes liberados.' : r.error, r.ok ? 'ok' : 'error');
              if (r.ok) onClose();
            }}
          >
            Cancelar envío
          </ActionButton>
          <div className="row-actions">
            <button className="btn ghost" onClick={onClose}>Cerrar</button>
            <ActionButton className="btn primary" busyText="Guardando…" onClick={save}>Guardar</ActionButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
