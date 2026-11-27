import { useMemo, useState } from 'react';
import { Field } from '../App';
import { lineStates } from '../calc';
import { useStore } from '../store';
import type { Plan } from '../types';
import { ActionButton, FileSlot, Modal, useToast } from '../ui';
import { checkFile, fmt, fmtDate, today } from '../utils';

/** Step 1 of creating a shipment: tick the goods that are leaving the factory. */
export function ShipmentPicker({ onClose, onDone, preselect = [] }: { onClose: () => void; onDone: () => void; preselect?: string[] }) {
  const store = useStore();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const items = states
    .flatMap((state) => state.batches
      .filter((plan) => plan.status === 'planned' || plan.status === 'ready')
      .filter((plan) => !store.dateRequests.some((r) => r.plan_id === plan.id && r.status === 'pending'))
      .map((plan) => ({ plan, line: state.line })))
    .sort((a, b) => a.plan.planned_ready_date.localeCompare(b.plan.planned_ready_date) || String(a.plan.sap_po_number).localeCompare(String(b.plan.sap_po_number)));
  const [picked, setPicked] = useState<Set<string>>(new Set(preselect));
  const [next, setNext] = useState(false);
  const chosen = items.filter((i) => picked.has(i.plan.id)).map((i) => i.plan);
  const toggle = (id: string, on: boolean) => setPicked((c) => { const n = new Set(c); on ? n.add(id) : n.delete(id); return n; });
  const allOn = items.length > 0 && items.every((i) => picked.has(i.plan.id));

  if (next && chosen.length) return <CreateShipmentModal plans={chosen} onClose={() => setNext(false)} onDone={onDone} />;

  return (
    <Modal title="What is leaving the factory?" eyebrow="STEP 1 OF 2" onClose={onClose} wide>
      <div className="stack">
        {items.length === 0 ? (
          <p className="muted pad">Nothing is ready to ship yet. Give your articles a ready date in Orders first.</p>
        ) : (
          <>
            <div className="picker-bar">
              <b>{chosen.length ? `${chosen.length} ticked · ${fmt(chosen.reduce((s, p) => s + p.planned_quantity, 0))} units` : 'Tick everything that goes in this shipment'}</b>
              <button className="btn" onClick={() => setPicked(allOn ? new Set() : new Set(items.map((i) => i.plan.id)))}>{allOn ? 'Clear' : `Select all (${items.length})`}</button>
            </div>
            <div className="picker-list">
              {items.map(({ plan, line }) => {
                const late = plan.planned_ready_date < today();
                return (
                  <label className={'picker-row ' + (picked.has(plan.id) ? 'selected' : '') + (late ? ' late' : '')} key={plan.id}>
                    <input type="checkbox" checked={picked.has(plan.id)} onChange={(e) => toggle(plan.id, e.target.checked)} />
                    <span className="picker-ref"><b>{line.item_code}</b><small>Order {plan.sap_po_number ?? line.doc_num}</small></span>
                    <span className="num"><b>{fmt(plan.planned_quantity)}</b><small>units</small></span>
                    <span><small>Ready</small><b className={late ? 'st-bad' : ''}>{fmtDate(plan.planned_ready_date)}</b></span>
                  </label>
                );
              })}
            </div>
            <p className="muted small">Articles from different orders can travel in the same shipment. Anything without a ready date does not appear here.</p>
          </>
        )}
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!chosen.length} onClick={() => setNext(true)}>Next: invoice and documents →</button>
        </div>
      </div>
    </Modal>
  );
}

export function CreateShipmentModal({ plans, onClose, onDone }: { plans: Plan[]; onClose: () => void; onDone: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [etd, setEtd] = useState(today());
  const [invoice, setInvoice] = useState<File | null>(null);
  const [packing, setPacking] = useState<File | null>(null);
  const units = plans.reduce((s, p) => s + p.planned_quantity, 0);

  const pick = (set: (f: File) => void) => (f: File) => {
    const err = checkFile(f);
    if (err) return toast(err, 'error');
    set(f);
  };

  const submit = async () => {
    if (!invoiceNumber.trim()) return toast('Enter the invoice number.', 'error');
    if (!etd) return toast('Choose the shipping date.', 'error');
    const r = await store.createShipment({ planIds: plans.map((p) => p.id), invoiceNumber: invoiceNumber.trim(), etd, invoice, packing });
    if (!r.ok) {
      toast(r.error, 'error');
      if (!r.error.startsWith('Shipment created')) return;
    } else toast(invoice && packing ? 'Shipment created with documents.' : 'Shipment created. Remember to upload the missing documents.');
    onDone();
  };

  return (
    <Modal title="Create shipment" eyebrow={`${plans.length} ${plans.length === 1 ? 'BATCH' : 'BATCHES'} · ${fmt(units)} UNITS`} onClose={onClose} wide>
      <div className="stack">
        <details className="summary-list">
          <summary>See the goods in this shipment</summary>
          <table className="table compact">
            <thead><tr><th>Reference</th><th>Order</th><th className="num">Units</th></tr></thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.id}><td><b>{p.item_code}</b></td><td>{p.sap_po_number}</td><td className="num">{fmt(p.planned_quantity)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
        <div className="grid-2">
          <Field label="Invoice number *">
            <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="e.g. JL-2026-1007" autoFocus />
          </Field>
          <Field label="Shipping date (departure) *">
            <input type="date" value={etd} onChange={(e) => setEtd(e.target.value)} />
          </Field>
        </div>
        <div className="stack-sm">
          <FileSlot label="Commercial Invoice" fileName={invoice?.name} onFile={pick(setInvoice)} required />
          <FileSlot label="Packing List" fileName={packing?.name} onFile={pick(setPacking)} required />
          <p className="muted small">Documents not ready yet? You can create the shipment now and upload them later in “Shipments & documents”.</p>
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <ActionButton className="btn primary lg" busyText="Creating…" onClick={submit}>Create shipment</ActionButton>
        </div>
      </div>
    </Modal>
  );
}
