import { Fragment, useRef, useState } from 'react';
import { Field } from '../App';
import { isOpenShipment, shipmentQty, supplierDocsDone } from '../calc';
import { useStore } from '../store';
import type { DocType, Shipment, ShipmentStatus } from '../types';
import { ActionButton, Modal, useToast } from '../ui';
import { checkFile, fmt, fmtDate } from '../utils';

export const shipmentStatusEn = (s: ShipmentStatus) =>
  ({ draft: 'In preparation', submitted: 'Sent to TECASA', booked: 'Transport booked', shipped: 'In transit', arrived: 'Arrived', closed: 'Completed', cancelled: 'Cancelled' })[s] ?? s;

export function Shipments() {
  const store = useStore();
  const open = store.shipments.filter(isOpenShipment);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Shipment | null>(null);
  const list = filter === 'open' ? open : store.shipments.filter((s) => s.status !== 'cancelled');

  return (
    <div className="sheet-page">
      <div className="sheet-bar">
        <div className="seg">
          <button className={filter === 'open' ? 'active' : ''} onClick={() => setFilter('open')}>Open <b>{open.length}</b></button>
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All <b>{store.shipments.filter((s) => s.status !== 'cancelled').length}</b></button>
        </div>
        <span className="muted small">To create a shipment: go to <a href="#/orders">Orders</a>, tick the ready rows and press “Create shipment”.</span>
      </div>

      {list.length === 0 ? (
        <div className="sheet-empty">No shipments yet.</div>
      ) : (
        <div className="sheet-wrap">
          <table className="sheet">
            <thead>
              <tr>
                <th>Invoice</th>
                <th className="num">Units</th>
                <th>Departure</th>
                <th>Arrival</th>
                <th>Commercial Invoice</th>
                <th>Packing List</th>
                <th>Bill of Lading</th>
                <th>Status</th>
                <th className="c-act" />
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <Fragment key={s.id}>
                  <tr className={!supplierDocsDone(s) && isOpenShipment(s) ? 'attn' : ''}>
                    <td><button className="mini-link strong" onClick={() => setExpanded(expanded === s.id ? null : s.id)}>{expanded === s.id ? '▾' : '▸'} {s.invoice_number || s.booking_reference || s.shipment_number}</button></td>
                    <td className="num">{fmt(shipmentQty(s))}</td>
                    <td>{fmtDate(s.estimated_departure_date)}</td>
                    <td>{s.estimated_arrival_date ? fmtDate(s.estimated_arrival_date) : <span className="muted">by TECASA</span>}</td>
                    <td><DocCell s={s} type="commercial_invoice" /></td>
                    <td><DocCell s={s} type="packing_list" /></td>
                    <td><DocCell s={s} type="bill_of_lading" readOnly /></td>
                    <td>{shipmentStatusEn(s.status)}</td>
                    <td className="c-act">{['draft', 'submitted'].includes(s.status) && !store.readOnly && <button className="mini-link" onClick={() => setEdit(s)}>Edit</button>}</td>
                  </tr>
                  {expanded === s.id && (
                    <tr className="sheet-detail">
                      <td colSpan={9}>
                        <table className="sheet inner">
                          <thead><tr><th>Reference</th><th>Order</th><th className="num">Units</th></tr></thead>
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
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <EditShipment s={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Upload / view a document right inside the table cell. Also accepts drag & drop. */
export function DocCell({ s, type, readOnly, es }: { s: Shipment; type: DocType; readOnly?: boolean; es?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const doc = s.shipment_documents.filter((d) => d.document_type === type).at(-1);
  const canUpload = !readOnly && !store.readOnly;
  const take = async (f?: File) => {
    if (!f) return;
    const err = checkFile(f);
    if (err) return toast(es ? 'Usa un PDF, JPG o PNG de menos de 10 MB.' : err, 'error');
    setBusy(true);
    const r = await store.uploadDoc(s, type, f);
    setBusy(false);
    toast(r.ok ? (es ? 'Documento subido.' : 'Document uploaded.') : r.error, r.ok ? 'ok' : 'error');
  };
  return (
    <div
      className={`doc-cell ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { if (canUpload) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (canUpload) take(e.dataTransfer.files[0]); }}
    >
      {busy ? (
        <span className="muted">{es ? 'Subiendo…' : 'Uploading…'}</span>
      ) : doc ? (
        <>
          <button className="mini-link ok" onClick={() => doc.storage_path && store.openDoc(doc.storage_path)} title={doc.file_name}>✓ {es ? 'Ver' : 'View'}</button>
          {canUpload && <button className="mini-link" onClick={() => input.current?.click()}>{es ? 'cambiar' : 'replace'}</button>}
        </>
      ) : canUpload ? (
        <button className="upload-btn" onClick={() => input.current?.click()}>＋ {es ? 'Subir' : 'Upload'}</button>
      ) : (
        <span className="muted">—</span>
      )}
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

function EditShipment({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [inv, setInv] = useState(s.invoice_number ?? '');
  const [etd, setEtd] = useState(s.estimated_departure_date ?? '');
  return (
    <Modal title="Edit shipment" onClose={onClose}>
      <div className="stack">
        <Field label="Invoice number"><input value={inv} onChange={(e) => setInv(e.target.value)} /></Field>
        <Field label="Departure date"><input type="date" value={etd} onChange={(e) => setEtd(e.target.value)} /></Field>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <ActionButton
            className="btn primary"
            busyText="Saving…"
            onClick={async () => {
              if (!inv.trim() || !etd) return toast('Enter the invoice number and date.', 'error');
              const r = await store.updateShipment(s.id, { invoice_number: inv.trim(), booking_reference: inv.trim(), estimated_departure_date: etd });
              toast(r.ok ? 'Shipment updated.' : r.error, r.ok ? 'ok' : 'error');
              if (r.ok) onClose();
            }}
          >
            Save
          </ActionButton>
        </div>
      </div>
    </Modal>
  );
}
