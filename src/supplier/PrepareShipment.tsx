import { useState } from 'react';
import { Field } from '../App';
import { useStore } from '../store';
import type { Plan } from '../types';
import { ActionButton, FileSlot, Modal, useToast } from '../ui';
import { checkFile, fmt, today } from '../utils';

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
