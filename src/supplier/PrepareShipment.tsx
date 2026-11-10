import { useMemo, useState } from 'react';
import { Field } from '../App';
import { useStore } from '../store';
import type { Plan } from '../types';
import { ActionButton, Empty, FileSlot, Modal, Search, useToast } from '../ui';
import { checkFile, fmt, fmtDate, lineKey, matches, today } from '../utils';

export function PrepareShipment({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);

  const descByLine = useMemo(() => new Map(store.poLines.map((l) => [lineKey(l.doc_entry, l.line_num), l])), [store.poLines]);
  const available = store.plans
    .filter((p) => p.status === 'planned' && descByLine.has(lineKey(p.sap_doc_entry, p.sap_line_num)))
    .filter((p) => matches(q, p.item_code, p.sap_po_number))
    .sort((a, b) => a.planned_ready_date.localeCompare(b.planned_ready_date));
  const t = today();
  const ready = available.filter((p) => p.planned_ready_date <= t);
  const later = available.filter((p) => p.planned_ready_date > t);
  const chosen = store.plans.filter((p) => selected.has(p.id));
  const units = chosen.reduce((s, p) => s + p.planned_quantity, 0);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const allReady = ready.length > 0 && ready.every((p) => selected.has(p.id));

  const list = (items: Plan[]) => (
    <ul className="pick-list">
      {items.map((p) => {
        const line = descByLine.get(lineKey(p.sap_doc_entry, p.sap_line_num));
        const on = selected.has(p.id);
        return (
          <li key={p.id} className={`pick ${on ? 'on' : ''}`} onClick={() => toggle(p.id)}>
            <input type="checkbox" checked={on} readOnly aria-label={`Select ${p.item_code}`} />
            <div className="grow">
              <b>{p.item_code}</b>
              <small>{line?.description} · Order {p.sap_po_number}</small>
            </div>
            <span className="pick-qty"><b>{fmt(p.planned_quantity)}</b><small>units</small></span>
            <span className="pick-date"><small>Ready</small><b>{fmtDate(p.planned_ready_date)}</b></span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="stack with-footer">
      {available.length === 0 && !q ? (
        <div className="card">
          <Empty icon="◇" title="No goods to ship yet">
            First add production dates. Batches with a date appear here so you can put them in a shipment.
            <br />
            <button className="btn primary" style={{ marginTop: 14 }} onClick={() => go('dates')}>Add production dates →</button>
          </Empty>
        </div>
      ) : (
        <>
          <div className="toolbar card">
            <Search value={q} onChange={setQ} placeholder="Search reference or order" />
            {ready.length > 0 && (
              <button className="btn ghost" onClick={() => setSelected(allReady ? new Set() : new Set([...selected, ...ready.map((p) => p.id)]))}>
                {allReady ? 'Clear selection' : `Select all ready (${ready.length})`}
              </button>
            )}
          </div>
          <section className="card">
            <div className="card-head">
              <h3>Ready now</h3>
              <small className="muted">Ready date is today or earlier</small>
            </div>
            {ready.length ? list(ready) : <p className="muted pad">No batches ready today.</p>}
          </section>
          {later.length > 0 && (
            <section className="card">
              <div className="card-head">
                <h3>Coming later</h3>
                <small className="muted">You can also ship these if they are ready early</small>
              </div>
              {list(later)}
            </section>
          )}
        </>
      )}

      <div className={`footer-bar ${chosen.length ? 'show' : ''}`}>
        <div>
          <b>{chosen.length} {chosen.length === 1 ? 'batch' : 'batches'} selected</b>
          <small>{fmt(units)} units</small>
        </div>
        <button className="btn primary lg" disabled={!chosen.length || store.readOnly} onClick={() => setOpen(true)}>
          Create shipment →
        </button>
      </div>

      {open && (
        <CreateShipmentModal
          plans={chosen}
          onClose={() => setOpen(false)}
          onDone={() => {
            setSelected(new Set());
            setOpen(false);
            go('shipments');
          }}
        />
      )}
    </div>
  );
}

function CreateShipmentModal({ plans, onClose, onDone }: { plans: Plan[]; onClose: () => void; onDone: () => void }) {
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
