import { useMemo, useState } from 'react';
import { Field } from '../App';
import { lineStates } from '../calc';
import { useStore } from '../store';
import type { Plan, PoLine } from '../types';
import { ActionButton, FileSlot, Modal, Search, useToast } from '../ui';
import { checkFile, fmt, fmtDate, lineKey, matches, today } from '../utils';

/** Step 1 of creating a shipment: tick the goods that are leaving the factory. */
export function ShipmentPicker({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const store = useStore();
  const states = useMemo(() => lineStates(store.poLines, store.plans, store.dateRequests), [store.poLines, store.plans, store.dateRequests]);
  // Articles with a ready date already confirmed
  const dated = states
    .flatMap((state) => state.batches
      .filter((plan) => plan.status === 'planned' || plan.status === 'ready')
      .filter((plan) => !store.dateRequests.some((r) => r.plan_id === plan.id && r.status === 'pending'))
      .map((plan) => ({ key: plan.id, plan, line: state.line, quantity: plan.planned_quantity })))
    .sort((a, b) => a.plan.planned_ready_date.localeCompare(b.plan.planned_ready_date));
  // Articles with no ready date: they can ship too, the shipping date becomes their date
  const undated = states
    .filter((state) => state.remaining > 0)
    .map((state) => ({ key: lineKey(state.line.doc_entry, state.line.line_num), line: state.line, quantity: state.remaining }))
    .sort((a, b) => String(a.line.due_date).localeCompare(String(b.line.due_date)));

  // Propose what should already be ready: ready date reached, or TECASA's date reached when there is none
  const proposed = useMemo(() => new Set([
    ...dated.filter((d) => d.plan.planned_ready_date <= today()).map((d) => d.key),
    ...undated.filter((u) => u.line.due_date && u.line.due_date <= today()).map((u) => u.key),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ]), [store.plans, store.poLines]);
  // Nada marcado de entrada: la app señala lo que debería estar listo, pero elige Jiulong.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [qty, setQty] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [next, setNext] = useState(false);
  /** Cuánto sale de esa línea: todo salvo que escriban otra cantidad. */
  const qtyOf = (key: string, max: number) => {
    const typed = qty[key];
    if (typed === undefined || typed === '') return max;
    const n = Number(typed);
    return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), max) : 0;
  };
  const chosenPlans = dated.filter((d) => picked.has(d.key)).map((d) => ({ plan: d.plan, quantity: qtyOf(d.key, d.quantity) }));
  const chosenNew = undated.filter((u) => picked.has(u.key)).map((u) => ({ line: u.line, quantity: qtyOf(u.key, u.quantity) }));
  const count = chosenPlans.length + chosenNew.length;
  const units = chosenPlans.reduce((s, p) => s + p.quantity, 0) + chosenNew.reduce((s, n) => s + n.quantity, 0);
  const toggle = (id: string, on: boolean) => setPicked((c) => { const n = new Set(c); on ? n.add(id) : n.delete(id); return n; });
  const hit = (x: { line: PoLine }) => matches(query, x.line.doc_num, x.line.item_code, x.line.description);
  const datedShown = dated.filter(hit);
  const undatedShown = undated.filter(hit);
  const allKeys = [...datedShown, ...undatedShown].map((x) => x.key);
  const allOn = allKeys.length > 0 && allKeys.every((k) => picked.has(k));

  if (next && count) {
    return <CreateShipmentModal plans={chosenPlans} newLines={chosenNew} onClose={() => setNext(false)} onDone={onDone} />;
  }

  const row = (x: { key: string; line: PoLine; quantity: number; plan?: Plan }) => {
    const ready = x.plan?.planned_ready_date ?? null;
    const late = Boolean(ready && ready < today());
    return (
      <label className={'picker-row ' + (picked.has(x.key) ? 'selected' : '') + (late ? ' late' : '')} key={x.key}>
        <input type="checkbox" checked={picked.has(x.key)} onChange={(e) => toggle(x.key, e.target.checked)} />
        <span className="picker-ref"><b>{x.line.item_code}</b><small>Order {x.plan?.sap_po_number ?? x.line.doc_num}</small></span>
        <span className="num">
          {picked.has(x.key) ? (
            <input
              className="picker-qty" type="number" min={1} max={x.quantity}
              value={qty[x.key] ?? String(x.quantity)}
              onClick={(e) => e.preventDefault()}
              onChange={(e) => setQty((c) => ({ ...c, [x.key]: e.target.value }))}
              aria-label="Quantity leaving"
            />
          ) : <b>{fmt(x.quantity)}</b>}
          <small>{picked.has(x.key) && qtyOf(x.key, x.quantity) < x.quantity ? `of ${fmt(x.quantity)} units` : 'units'}</small>
        </span>
        <span>{ready
          ? <><small>Ready</small><b className={late ? 'st-bad' : ''}>{fmtDate(ready)}</b></>
          : <><small>TECASA asked for</small><b className={x.line.due_date && x.line.due_date < today() ? 'st-bad' : ''}>{fmtDate(x.line.due_date)}</b></>}</span>
        <span className="picker-flag">{proposed.has(x.key) ? <span className="badge warn">Should be ready</span> : ''}</span>
      </label>
    );
  };

  return (
    <Modal title="What is leaving the factory?" eyebrow="STEP 1 OF 2" onClose={onClose} wide>
      <div className="stack">
        {dated.length + undated.length === 0 ? (
          <p className="muted pad">There is nothing left to ship: every open article is already in a shipment.</p>
        ) : (
          <>
            {proposed.size > 0 && (
              <p className="picker-note">{`${proposed.size} ${proposed.size === 1 ? 'article is' : 'articles are'} past the ready date and marked "Should be ready". Tick whatever is actually leaving the factory.`}</p>
            )}
            <Search value={query} onChange={setQuery} placeholder="Search order or reference" />
            <div className="picker-bar">
              <b>{count ? `${count} ticked · ${fmt(units)} units` : 'Tick everything that goes in this shipment'}</b>
              <button className="btn" onClick={() => setPicked(allOn ? new Set() : new Set(allKeys))}>{allOn ? 'Clear' : `Select all (${allKeys.length})`}</button>
            </div>
            <div className="picker-list">
              {datedShown.length > 0 && <div className="picker-section">With a ready date<b>{datedShown.length}</b></div>}
              {datedShown.map(row)}
              {undatedShown.length > 0 && <div className="picker-section plain">No ready date yet · ticking one sets its date to the shipping date<b>{undatedShown.length}</b></div>}
              {undatedShown.map(row)}
              {datedShown.length + undatedShown.length === 0 && <p className="muted pad">Nothing found.</p>}
            </div>
            <p className="muted small">Articles from different orders can travel in the same shipment.</p>
          </>
        )}
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!count} onClick={() => setNext(true)}>Next: invoice and documents →</button>
        </div>
      </div>
    </Modal>
  );
}

export function CreateShipmentModal({ plans, newLines = [], onClose, onDone }: { plans: { plan: Plan; quantity: number }[]; newLines?: { line: PoLine; quantity: number }[]; onClose: () => void; onDone: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [etd, setEtd] = useState(today());
  const [invoice, setInvoice] = useState<File | null>(null);
  const [packing, setPacking] = useState<File | null>(null);
  const units = plans.reduce((s, p) => s + p.quantity, 0) + newLines.reduce((s, n) => s + n.quantity, 0);
  const count = plans.length + newLines.length;

  const pick = (set: (f: File) => void) => (f: File) => {
    const err = checkFile(f);
    if (err) return toast(err, 'error');
    set(f);
  };

  const submit = async () => {
    if (!invoiceNumber.trim()) return toast('Enter the invoice number.', 'error');
    if (!etd) return toast('Choose the shipping date.', 'error');
    const r = await store.createShipment({ plans: plans.map((p) => ({ id: p.plan.id, quantity: p.quantity })), newLines, invoiceNumber: invoiceNumber.trim(), etd, invoice, packing });
    if (!r.ok) {
      toast(r.error, 'error');
      if (!r.error.startsWith('Shipment created')) return;
    } else toast(invoice && packing ? 'Shipment created with documents.' : 'Shipment created. Remember to upload the missing documents.');
    onDone();
  };

  return (
    <Modal title="Create shipment" eyebrow={`${count} ${count === 1 ? 'ARTICLE' : 'ARTICLES'} · ${fmt(units)} UNITS`} onClose={onClose} wide>
      <div className="stack">
        <details className="summary-list">
          <summary>See the goods in this shipment</summary>
          <table className="table compact">
            <thead><tr><th>Reference</th><th>Order</th><th className="num">Units</th></tr></thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p.plan.id}><td><b>{p.plan.item_code}</b></td><td>{p.plan.sap_po_number}</td><td className="num">{fmt(p.quantity)}{p.quantity < p.plan.planned_quantity && <small className="muted">{` of ${fmt(p.plan.planned_quantity)}`}</small>}</td></tr>
              ))}
              {newLines.map((n) => (
                <tr key={`${n.line.doc_entry}-${n.line.line_num}`}><td><b>{n.line.item_code}</b></td><td>{n.line.doc_num}</td><td className="num">{fmt(n.quantity)}</td></tr>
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
