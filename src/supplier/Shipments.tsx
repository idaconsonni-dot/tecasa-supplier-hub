
import { useRef, useState } from 'react';
import { Field } from '../App';
import { isOpenShipment, shipmentQty, supplierDocsDone } from '../calc';
import { useStore } from '../store';
import type { DocType, Shipment, ShipmentStatus, TransportMode } from '../types';
import { ActionButton, Modal, useToast } from '../ui';
import { MODOS, modoIcono, modoTexto } from '../transport';
import { checkFile, fmt, fmtShort } from '../utils';
import { SortSelect, useSort } from '../sort';
import { ShipmentPicker } from './PrepareShipment';
import { lineStates } from '../calc';
import { ShipmentProgress } from '../ShipmentProgress';

export const shipmentStatusEn = (status: ShipmentStatus) =>
  ({ draft: 'In preparation', submitted: 'Sent to TECASA', booked: 'Transport booked', shipped: 'In transit', arrived: 'Arrived', closed: 'Received by TECASA', cancelled: 'Cancelled' })[status] ?? status;

export function Shipments() {
  const store = useStore();
  const open = store.shipments.filter(isOpenShipment);
  const [filter, setFilter] = useState<'open' | 'history'>('open');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Shipment | null>(null);
  const [newShipment, setNewShipment] = useState(false);
  const history = store.shipments.filter((shipment) => !isOpenShipment(shipment) && shipment.status !== 'cancelled');
  const { sorted: list, sort, setSort } = useSort(filter === 'open' ? open : history, {
    etd: (s) => s.estimated_departure_date,
    eta: (s) => s.estimated_arrival_date,
    invoice: (s) => s.invoice_number || s.shipment_number,
    units: (s) => shipmentQty(s),
    docs: (s) => (supplierDocsDone(s) ? 1 : 0),
  }, { key: 'etd', dir: -1 });

  const readyCount = lineStates(store.poLines, store.plans, store.dateRequests)
    .flatMap((state) => state.batches.filter((plan) => plan.status === 'planned' || plan.status === 'ready'))
    .filter((plan) => !store.dateRequests.some((r) => r.plan_id === plan.id && r.status === 'pending')).length;

  return (
    <div className="shipment-page">
      <section className="shipment-intro">
        <div><span className="eyebrow">SHIPMENTS</span><h2>Send TECASA the essential information</h2><p>Enter the departure date and invoice number, then attach the Invoice and Packing List. TECASA completes the transport details.</p></div>
        <div className="row-actions">
          {!store.readOnly && <button className="btn primary big" onClick={() => setNewShipment(true)}>{readyCount > 0 ? `+ New shipment · ${readyCount} ready` : '+ New shipment'}</button>}
          <a className="btn" href="#/orders">← Orders</a>
        </div>
      </section>
      <div className="production-toolbar">
        <div className="seg">
          <button className={filter === 'open' ? 'active' : ''} onClick={() => setFilter('open')}>Open <b>{open.length}</b></button>
          <button className={filter === 'history' ? 'active' : ''} onClick={() => setFilter('history')}>History <b>{history.length}</b></button>
        </div>
        <SortSelect sort={sort} onChange={setSort} options={[['etd', 'Departure date'], ['eta', 'Arrival date'], ['invoice', 'Invoice number'], ['units', 'Units'], ['docs', 'Documents missing first']]} />
      </div>

      {list.length === 0 ? (
        <div className="production-empty"><span>✓</span><b>No shipments yet.</b><small>Ready goods can be selected from Production.</small></div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Invoice</th><th>Progress</th><th>ETD</th><th>ETA</th><th>Orders</th><th>Documents</th><th>Open</th></tr></thead>
            <tbody>{list.map((shipment) => {
              const isExpanded = expanded === shipment.id;
              const missing = (['commercial_invoice', 'packing_list'] as const).filter((type) =>
                !shipment.shipment_documents.some((document) => document.document_type === type));
              const orders = [...new Set(shipment.shipment_lines.map((line) => line.production_plan_lines?.sap_po_number).filter(Boolean))];
              const step = shipment.status === 'closed' ? 3 : ['shipped', 'arrived'].includes(shipment.status) ? 2 : shipment.status === 'booked' ? 1 : 0;
              return <ShipmentRows key={shipment.id} shipment={shipment} isExpanded={isExpanded} step={step} docsMissing={missing.length} orders={orders.join(', ')}
                onToggle={() => setExpanded(isExpanded ? null : shipment.id)} onEdit={() => setEdit(shipment)} />;
            })}</tbody>
          </table>
        </div>
      )}
      {newShipment && <ShipmentPicker onClose={() => setNewShipment(false)} onDone={() => setNewShipment(false)} />}
      {edit && <EditShipment shipment={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ShipmentRows({ shipment, isExpanded, step, docsMissing, orders, onToggle, onEdit }: {
  shipment: Shipment; isExpanded: boolean; step: number; docsMissing: number; orders: string; onToggle: () => void; onEdit: () => void;
}) {
  const store = useStore();
  const reference = shipment.booking_reference || shipment.shipment_number;
  // La factura es lo que identifica el envío para los dos lados; la reserva va debajo
  return <>
    <tr className="clickable" onClick={onToggle}>
      <td className="ship-cell">
        <b>{shipment.invoice_number || reference}</b>
        <small>{shipment.invoice_number && shipment.invoice_number !== reference ? `${reference} · ` : ''}{`${fmt(shipmentQty(shipment))} pcs`}{shipment.transport_mode ? ` · ${modoIcono(shipment.transport_mode)} ${modoTexto(shipment.transport_mode, false)}` : ''}</small>
      </td>
      <td><ShipmentProgress shipment={shipment} /></td>
      <td className="fecha-col mono">{fmtShort(shipment.estimated_departure_date)}</td>
      <td className="fecha-col mono">{fmtShort(shipment.estimated_arrival_date)}</td>
      <td>{orders || '—'}</td><td><span className={'badge ' + (docsMissing ? 'warn' : 'ok')}>{docsMissing ? `Missing ${docsMissing}` : 'Complete'}</span></td>
      <td><button className="mini-link" aria-expanded={isExpanded} aria-label={`Open shipment ${reference}`} onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}>{isExpanded ? '▾' : '→'}</button></td>
    </tr>
    {isExpanded && <tr className="detail-row"><td colSpan={7}>
      <section className="shipment-card">
        <div className="shipment-summary" aria-label="Shipment progress">
          {['Planned', 'Booked', 'In transit', 'Received'].map((label, index) =>
            <span key={label} aria-current={index === step ? 'step' : undefined}><small>{index < step ? '✓ ' : ''}{label}</small>{index === step && <b>Current stage</b>}</span>)}
        </div>
        <div className="shipment-summary">
          <span><small>Units</small><b>{fmt(shipmentQty(shipment))}</b></span>
          <span><small>Invoice number</small><b>{shipment.invoice_number || 'Not entered'}</b></span>
          <span><small>Vessel</small><b>{shipment.vessel_name || '—'}</b></span>
          {isOpenShipment(shipment) && !store.readOnly && ['draft', 'submitted'].includes(shipment.status) && <button className="btn" onClick={onEdit}>Edit details</button>}
        </div>
        <div className="supplier-docs">
          <DocumentCard shipment={shipment} type="commercial_invoice" title="Commercial Invoice" />
          <DocumentCard shipment={shipment} type="packing_list" title="Packing List" />
        </div>
        <div className="shipment-goods">
          <b>What's on board</b>
          {shipment.shipment_lines.map((line) => <div className="shipment-good" key={line.plan_line_id}>
            <span><b>{line.production_plan_lines?.item_code ?? '—'}</b><small>Order {line.production_plan_lines?.sap_po_number ?? '—'}</small></span>
            <b>{fmt(line.shipped_quantity)} units</b>
          </div>)}
        </div>
      </section>
    </td></tr>}
  </>;
}

function DocumentCard({ shipment, type, title }: { shipment: Shipment; type: DocType; title: string }) {
  const store = useStore();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const document = shipment.shipment_documents.filter((item) => item.document_type === type).at(-1);
  const upload = async (file?: File) => {
    if (!file) return;
    const error = checkFile(file);
    if (error) return toast(error, 'error');
    setBusy(true);
    const result = await store.uploadDoc(shipment, type, file);
    setBusy(false);
    toast(result.ok ? 'Document uploaded.' : result.error, result.ok ? 'ok' : 'error');
  };
  return (
    <div
      className={'supplier-document ' + (document ? 'done' : 'missing') + (drag ? ' drag' : '')}
      onDragOver={(event) => { if (!store.readOnly) { event.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(event) => { event.preventDefault(); setDrag(false); if (!store.readOnly) upload(event.dataTransfer.files[0]); }}
    >
      <span className="document-icon">{document ? '✓' : '+'}</span>
      <span className="document-copy"><b>{title}</b><small>{busy ? 'Uploading…' : document ? document.file_name : 'Drop file here or click to choose'}</small></span>
      {document ? <button className="btn sm" onClick={() => document.storage_path && store.openDoc(document.storage_path)}>View</button> : <button className="btn sm" disabled={store.readOnly} onClick={() => input.current?.click()}>Upload</button>}
      {document && !store.readOnly && <button className="mini-link" onClick={() => input.current?.click()}>Replace</button>}
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} />
    </div>
  );
}


export function DocCell({ s, type, readOnly, es }: { s: Shipment; type: DocType; readOnly?: boolean; es?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const document = s.shipment_documents.filter((item) => item.document_type === type).at(-1);
  const upload = async (file?: File) => {
    if (!file || readOnly || store.readOnly) return;
    const error = checkFile(file);
    if (error) return toast(es ? 'Usa un PDF, JPG o PNG de menos de 10 MB.' : error, 'error');
    setBusy(true);
    const result = await store.uploadDoc(s, type, file);
    setBusy(false);
    toast(result.ok ? (es ? 'Documento subido.' : 'Document uploaded.') : result.error, result.ok ? 'ok' : 'error');
  };
  return (
    <div className="doc-cell">
      {busy ? <span className="muted">{es ? 'Subiendo…' : 'Uploading…'}</span> : document ? (
        <>
          <button className="mini-link ok" onClick={() => document.storage_path && store.openDoc(document.storage_path)}>✓ {es ? 'Ver' : 'View'}</button>
          {!readOnly && !store.readOnly && <button className="mini-link" onClick={() => input.current?.click()}>{es ? 'cambiar' : 'replace'}</button>}
        </>
      ) : readOnly || store.readOnly ? <span className="muted">—</span> : <button className="upload-btn" onClick={() => input.current?.click()}>＋ {es ? 'Subir' : 'Upload'}</button>}
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} />
    </div>
  );
}

function EditShipment({ shipment, onClose }: { shipment: Shipment; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [invoice, setInvoice] = useState(shipment.invoice_number ?? '');
  const [departure, setDeparture] = useState(shipment.estimated_departure_date ?? '');
  const [modo, setModo] = useState<string>(shipment.transport_mode ?? '');
  return (
    <Modal title="Shipment details" onClose={onClose}>
      <div className="stack">
        <Field label="Shipment reference"><input value={shipment.booking_reference || shipment.shipment_number} disabled /></Field>
        <Field label="Invoice number"><input value={invoice} onChange={(event) => setInvoice(event.target.value)} /></Field>
        <Field label="Departure date"><input type="date" value={departure} onChange={(event) => setDeparture(event.target.value)} /></Field>
        <Field label="How it travels" hint="Sea, air or courier. TECASA can change it later.">
          <select value={modo} onChange={(event) => setModo(event.target.value)}>
            <option value="">Not decided</option>
            {MODOS.map((m) => <option key={m.key} value={m.key}>{m.icon} {m.en}</option>)}
          </select>
        </Field>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <ActionButton className="btn primary" busyText="Saving…" onClick={async () => {
            if (!invoice.trim() || !departure) return toast('Enter the invoice number and departure date.', 'error');
            const result = await store.updateShipment(shipment.id, { invoice_number: invoice.trim(), estimated_departure_date: departure, transport_mode: (modo || null) as TransportMode | null });
            toast(result.ok ? 'Shipment updated.' : result.error, result.ok ? 'ok' : 'error');
            if (result.ok) onClose();
          }}>Save changes</ActionButton>
        </div>
      </div>
    </Modal>
  );
}
