
import { useRef, useState } from 'react';
import { Field } from '../App';
import { isOpenShipment, shipmentQty, supplierDocsDone } from '../calc';
import { useStore } from '../store';
import type { DocType, Shipment, ShipmentStatus } from '../types';
import { ActionButton, Modal, useToast } from '../ui';
import { checkFile, fmt, fmtDate } from '../utils';
import { SortSelect, useSort } from '../sort';
import { ShipmentPicker } from './PrepareShipment';
import { lineStates } from '../calc';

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

  const readyCount = lineStates(store.poLines, store.plans)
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
        <div className="shipment-card-list">
          {list.map((shipment) => {
            const complete = supplierDocsDone(shipment) && Boolean(shipment.invoice_number) && Boolean(shipment.estimated_departure_date);
            const isExpanded = expanded === shipment.id;
            return (
              <section className={'shipment-card ' + (!complete && isOpenShipment(shipment) ? 'needs-info' : '')} key={shipment.id}>
                <div className="shipment-card-head">
                  <button className="shipment-title" onClick={() => setExpanded(isExpanded ? null : shipment.id)}>
                    <span>{isExpanded ? '▾' : '▸'}</span>
                    <span><small>SHIPMENT REFERENCE</small><b>{shipment.booking_reference || shipment.shipment_number}</b></span>
                  </button>
                  <span className={'badge ' + (complete ? 'ok' : 'warn')}>{complete ? 'Information complete' : 'Action needed'}</span>
                </div>
                <div className="shipment-summary">
                  <span><small>Quantity</small><b>{fmt(shipmentQty(shipment))}</b></span>
                  <span><small>Invoice number</small><b>{shipment.invoice_number || 'Not entered'}</b></span>
                  <span><small>Departure date</small><b>{shipment.estimated_departure_date ? fmtDate(shipment.estimated_departure_date) : 'Not entered'}</b></span>
                  <span><small>Status</small><b>{shipmentStatusEn(shipment.status)}</b></span>
                  {['draft', 'submitted'].includes(shipment.status) && !store.readOnly && <button className="btn" onClick={() => setEdit(shipment)}>Edit details</button>}
                </div>
                <div className="supplier-docs">
                  <DocumentCard shipment={shipment} type="commercial_invoice" title="Commercial Invoice" />
                  <DocumentCard shipment={shipment} type="packing_list" title="Packing List" />
                </div>
                {isExpanded && (
                  <div className="shipment-goods">
                    <b>Shipped articles</b>
                    {shipment.shipment_lines.map((line) => (
                      <div className="shipment-good" key={line.plan_line_id}>
                        <span><b>{line.production_plan_lines?.item_code ?? '—'}</b><small>Order {line.production_plan_lines?.sap_po_number ?? '—'}</small></span>
                        <b>{fmt(line.shipped_quantity)} units</b>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {newShipment && <ShipmentPicker onClose={() => setNewShipment(false)} onDone={() => setNewShipment(false)} />}
      {edit && <EditShipment shipment={edit} onClose={() => setEdit(null)} />}
    </div>
  );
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
  return (
    <Modal title="Shipment details" onClose={onClose}>
      <div className="stack">
        <Field label="Shipment reference"><input value={shipment.booking_reference || shipment.shipment_number} disabled /></Field>
        <Field label="Invoice number"><input value={invoice} onChange={(event) => setInvoice(event.target.value)} /></Field>
        <Field label="Departure date"><input type="date" value={departure} onChange={(event) => setDeparture(event.target.value)} /></Field>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <ActionButton className="btn primary" busyText="Saving…" onClick={async () => {
            if (!invoice.trim() || !departure) return toast('Enter the invoice number and departure date.', 'error');
            const result = await store.updateShipment(shipment.id, { invoice_number: invoice.trim(), estimated_departure_date: departure });
            toast(result.ok ? 'Shipment updated.' : result.error, result.ok ? 'ok' : 'error');
            if (result.ok) onClose();
          }}>Save changes</ActionButton>
        </div>
      </div>
    </Modal>
  );
}
