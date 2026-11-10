import { useState } from 'react';
import { Field } from '../App';
import { isOpenShipment, shipmentQty, supplierDocsDone } from '../calc';
import { useStore } from '../store';
import type { DocType, Shipment, ShipmentStatus } from '../types';
import { ActionButton, Badge, Chips, Empty, FileSlot, Modal, useToast } from '../ui';
import { checkFile, fmt, fmtDate } from '../utils';

export const shipmentStatusEn = (s: ShipmentStatus) =>
  ({ draft: 'In preparation', submitted: 'Sent to TECASA', booked: 'Transport booked', shipped: 'In transit', arrived: 'Arrived', closed: 'Completed', cancelled: 'Cancelled' })[s] ?? s;

export function Shipments() {
  const store = useStore();
  const openCount = store.shipments.filter(isOpenShipment).length;
  const [filter, setFilter] = useState<'open' | 'all'>(openCount ? 'open' : 'all');
  const list = store.shipments.filter((s) => (filter === 'all' ? s.status !== 'cancelled' : isOpenShipment(s)));

  return (
    <div className="stack">
      <div className="toolbar card">
        <Chips value={filter} onChange={setFilter} options={[['open', 'Open', openCount], ['all', 'All', store.shipments.filter((s) => s.status !== 'cancelled').length]]} />
      </div>
      {list.length === 0 ? (
        <div className="card"><Empty icon="◇" title="No shipments yet">Create one in step 2 “Prepare shipment”.</Empty></div>
      ) : (
        list.map((s) => <ShipmentCard key={s.id} s={s} />)
      )}
    </div>
  );
}

function ShipmentCard({ s }: { s: Shipment }) {
  const store = useStore();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const doc = (t: DocType) => s.shipment_documents.filter((d) => d.document_type === t).at(-1);
  const done = supplierDocsDone(s);
  const upload = (t: DocType) => async (f: File) => {
    const err = checkFile(f);
    if (err) return toast(err, 'error');
    const r = await store.uploadDoc(s, t, f);
    toast(r.ok ? 'Document uploaded.' : r.error, r.ok ? 'ok' : 'error');
  };
  const view = (t: DocType) => {
    const d = doc(t);
    return d?.storage_path ? () => store.openDoc(d.storage_path) : undefined;
  };
  const canEdit = ['draft', 'submitted'].includes(s.status);

  return (
    <article className={`card shipment ${done ? '' : 'attention'}`}>
      <header className="shipment-head">
        <div>
          <small>INVOICE</small>
          <h3>{s.invoice_number || s.booking_reference || s.shipment_number}</h3>
        </div>
        <div className="badges">
          <Badge tone={done ? 'ok' : 'warn'}>{done ? 'Documents complete' : 'Documents missing'}</Badge>
          <Badge tone="info">{shipmentStatusEn(s.status)}</Badge>
        </div>
      </header>

      <div className="facts">
        <span><small>Units</small><b>{fmt(shipmentQty(s))}</b></span>
        <span><small>Departure (ETD)</small><b>{fmtDate(s.estimated_departure_date)}</b></span>
        <span><small>Arrival (ETA)</small><b>{s.estimated_arrival_date ? fmtDate(s.estimated_arrival_date) : <em className="muted">TECASA adds it</em>}</b></span>
        {s.vessel_name && <span><small>Vessel</small><b>{s.vessel_name}</b></span>}
        {canEdit && <button className="btn ghost sm" onClick={() => setEdit(true)} disabled={store.readOnly}>Edit invoice / date</button>}
      </div>

      <div className="docs">
        <FileSlot label="Commercial Invoice" fileName={doc('commercial_invoice')?.file_name} onFile={upload('commercial_invoice')} onView={view('commercial_invoice')} required disabled={store.readOnly} />
        <FileSlot label="Packing List" fileName={doc('packing_list')?.file_name} onFile={upload('packing_list')} onView={view('packing_list')} required disabled={store.readOnly} />
        <FileSlot label="Bill of Lading" fileName={doc('bill_of_lading')?.file_name} onView={view('bill_of_lading')} hint="Added by TECASA" />
      </div>

      <details className="goods">
        <summary>Goods in this shipment ({s.shipment_lines.length})</summary>
        <table className="table compact">
          <thead><tr><th>Reference</th><th>Order</th><th className="num">Units</th></tr></thead>
          <tbody>
            {s.shipment_lines.map((l) => (
              <tr key={l.plan_line_id}><td><b>{l.production_plan_lines?.item_code ?? '—'}</b></td><td>{l.production_plan_lines?.sap_po_number ?? '—'}</td><td className="num">{fmt(l.shipped_quantity)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>

      {edit && <EditShipment s={s} onClose={() => setEdit(false)} />}
    </article>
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
        <Field label="Shipping date (departure)"><input type="date" value={etd} onChange={(e) => setEtd(e.target.value)} /></Field>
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
