import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import type { Plan } from '../types';
import { ActionButton, Search, useToast } from '../ui';
import { fmt, fmtDate, lineKey, matches, today } from '../utils';
import { CreateShipmentModal } from './PrepareShipment';
import { OrderDocs } from '../OrderDocs';

type Filter = 'nodate' | 'all' | 'ready';

/** One table row = one batch, or the part of a line that has no date yet. */
interface Row {
  id: string; // plan id, or "open:<line>" for the undated remainder
  s: LineState;
  plan?: Plan;
  qty: number;
}

function rowsFor(s: LineState): Row[] {
  const rows: Row[] = s.batches.map((p) => ({ id: p.id, s, plan: p, qty: p.planned_quantity }));
  if (s.remaining > 0) rows.push({ id: `open:${lineKey(s.line.doc_entry, s.line.line_num)}`, s, qty: s.remaining });
  return rows;
}

function checkDate(date: string): { error?: string; confirm?: string } {
  const y = Number(date.slice(0, 4));
  const now = new Date().getFullYear();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || y < now - 1 || y > now + 2) return { error: 'Please check the year of this date.' };
  if ((new Date(date).getTime() - Date.now()) / 86400000 > 300) return { confirm: `${fmtDate(date)} is almost a year from now. Is that correct?` };
  return {};
}

export function Orders() {
  const store = useStore();
  const toast = useToast();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const allRows = useMemo(() => states.flatMap(rowsFor), [states]);
  const t = today();
  const isReadyRow = (r: Row) => r.plan?.status === 'planned' && r.plan.planned_ready_date <= t;
  const counts = { nodate: allRows.filter((r) => !r.plan).length, ready: allRows.filter(isReadyRow).length, all: allRows.length };

  const [filter, setFilter] = useState<Filter>(counts.nodate ? 'nodate' : 'all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [keep, setKeep] = useState<Set<string>>(new Set()); // lines touched now stay visible
  const [bulkDate, setBulkDate] = useState('');
  const [shipOpen, setShipOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Set<number>>(new Set());
  const toggleGroup = (n: number) => setOpenGroups((o) => { const x = new Set(o); x.has(n) ? x.delete(n) : x.add(n); return x; });

  const lk = (s: LineState) => lineKey(s.line.doc_entry, s.line.line_num);
  const show = (r: Row) =>
    (filter === 'all' || keep.has(lk(r.s)) || (filter === 'nodate' ? !r.plan : isReadyRow(r))) && matches(q, r.s.line.doc_num, r.s.line.item_code, r.s.line.description);
  const groups = groupByPo(states)
    .map((g) => ({ g, rows: g.lines.flatMap(rowsFor).filter(show) }))
    .filter((x) => x.rows.length);
  const forceOpen = filter === 'ready' || q.trim().length > 0 || groups.length <= 2;
  const isOpen = (n: number) => forceOpen || openGroups.has(n);
  const allOpen = groups.every(({ g }) => isOpen(g.doc_num));

  const rowById = new Map(allRows.map((r) => [r.id, r]));
  const chosen = [...sel].map((id) => rowById.get(id)).filter(Boolean) as Row[];
  const editable = (r: Row) => !r.plan || r.plan.status === 'planned';
  const visibleIds = groups.flatMap(({ rows }) => rows.filter(editable).map((r) => r.id));
  const allVisibleOn = visibleIds.length > 0 && visibleIds.every((i) => sel.has(i));
  const shippable = chosen.length > 0 && chosen.every((r) => r.plan?.status === 'planned');
  const toggle = (ids: string[], on: boolean) => setSel((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; });
  const touch = (rs: Row[]) => setKeep((k) => new Set([...k, ...rs.map((r) => lk(r.s))]));

  const saveDate = async (r: Row, date: string) => {
    const c = checkDate(date);
    if (c.error) return toast(c.error, 'error');
    if (c.confirm && !confirm(c.confirm)) return;
    touch([r]);
    const res = await store.savePlan(r.s.line, r.qty, date, r.plan?.id);
    if (!res.ok) toast(res.error, 'error');
  };

  const applyBulk = async () => {
    if (store.demo || store.readOnly) return toast(store.demo ? 'Changes are disabled in the demo.' : 'Preview only.', 'error');
    const c = checkDate(bulkDate);
    if (c.error) return toast(c.error, 'error');
    if (c.confirm && !confirm(c.confirm)) return;
    const items = chosen.filter(editable).map((r) => ({ line: r.s.line, date: bulkDate, quantity: r.qty, planId: r.plan?.id }));
    touch(chosen);
    const res = await store.setDates(items);
    toast(res.failed ? `${res.saved} saved, ${res.failed} not saved.` : `Ready date saved for ${res.saved} ${res.saved === 1 ? 'line' : 'lines'}.`, res.failed ? 'error' : 'ok');
    setSel(new Set());
    setBulkDate('');
  };

  const split = async (r: Row) => {
    const n = Number(prompt(`How many of the ${fmt(r.qty)} units will be ready on this date?\nThe rest gets its own row for another date.`, ''));
    if (!n) return;
    if (!(n > 0 && n < r.qty)) return toast(`Enter a number between 1 and ${fmt(r.qty - 1)}.`, 'error');
    touch([r]);
    const res = await store.savePlan(r.s.line, n, r.plan!.planned_ready_date, r.plan!.id);
    if (!res.ok) toast(res.error, 'error');
  };

  const remove = async (r: Row, ask = true) => {
    if (!r.plan || (ask && !confirm('Remove this date?'))) return;
    touch([r]);
    const res = await store.deletePlan(r.plan.id);
    if (!res.ok) toast(res.error, 'error');
  };

  return (
    <div className="sheet-page">
      <div className="sheet-bar">
        <div className="seg">
          {([['nodate', 'Without date', counts.nodate], ['ready', 'Ready to ship', counts.ready], ['all', 'All', counts.all]] as [Filter, string, number][]).map(([k, label, n]) => (
            <button key={k} className={filter === k ? 'active' : ''} onClick={() => { setFilter(k); setKeep(new Set()); }}>
              {label} <b>{n}</b>
            </button>
          ))}
        </div>
        <div className="row-actions">
          {!forceOpen && groups.length > 0 && (
            <button className="btn ghost sm" onClick={() => setOpenGroups(allOpen ? new Set() : new Set(groups.map(({ g }) => g.doc_num)))}>
              {allOpen ? '▴ Collapse all' : '▾ Expand all'}
            </button>
          )}
          <Search value={q} onChange={setQ} placeholder="Search order or reference" />
        </div>
      </div>

      {filter === 'ready' && counts.ready > 0 && (
        <div className="ship-guide">
          <ol>
            <li><b>Tick</b> the goods you are shipping: one by one, a whole order, or <b>Select all</b></li>
            <li>Press <b>Create shipment</b></li>
            <li>Enter the <b>invoice number</b> and <b>departure date</b>, and upload the <b>Commercial Invoice</b> and <b>Packing List</b></li>
          </ol>
          <div className="row-actions">
            <button className="btn" onClick={() => toggle(visibleIds, !allVisibleOn)}>{allVisibleOn ? 'Clear selection' : `Select all (${visibleIds.length})`}</button>
            <button className="btn primary lg" disabled={!shippable || store.readOnly} onClick={() => setShipOpen(true)}>
              {chosen.length ? `Create shipment (${chosen.length}) →` : 'Tick rows first'}
            </button>
          </div>
        </div>
      )}
      {filter !== 'ready' && counts.ready > 0 && (
        <button className="ready-hint" onClick={() => { setFilter('ready'); setKeep(new Set()); }}>
          📦 {counts.ready} {counts.ready === 1 ? 'line is' : 'lines are'} ready to ship — <u>prepare a shipment</u>
        </button>
      )}

      {groups.length === 0 ? (
        <div className="sheet-empty">
          {filter === 'nodate' ? '✓ All order lines have a ready date.' : filter === 'ready' ? 'Nothing is ready to ship today.' : 'Nothing found.'}
        </div>
      ) : (
        <div className="sheet-wrap">
          <table className="sheet">
            <thead>
              <tr>
                <th className="c-check"><input type="checkbox" checked={allVisibleOn} disabled={!visibleIds.length} onChange={(e) => toggle(visibleIds, e.target.checked)} title="Select all" aria-label="Select all" /></th>
                <th>Reference</th>
                <th className="num">Qty</th>
                <th>Needed by</th>
                <th className="c-date">Ready date</th>
                <th>Status</th>
                <th className="c-act" />
              </tr>
            </thead>
            <tbody>
              {groups.map(({ g, rows }) => {
                const ids = rows.filter(editable).map((r) => r.id);
                const allOn = ids.length > 0 && ids.every((i) => sel.has(i));
                return (
                  <Fragment key={g.doc_num}>
                    <tr className={`sheet-group ${isOpen(g.doc_num) ? 'open' : ''}`} onClick={() => toggleGroup(g.doc_num)}>
                      <td className="c-check" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={allOn} disabled={!ids.length} onChange={(e) => toggle(ids, e.target.checked)} aria-label={`Select order ${g.doc_num}`} /></td>
                      <td colSpan={2}>
                        <span className="g-chev">{isOpen(g.doc_num) ? '▾' : '▸'}</span>
                        <span className="g-title">Order {g.doc_num}</span>
                        <span className="g-meta">{g.lines.length} {g.lines.length === 1 ? 'line' : 'lines'} · {fmt(g.quantity)} units</span>
                      </td>
                      <td className={g.first && g.first < today() ? 'g-late' : ''}>{fmtDate(g.first)}</td>
                      <td colSpan={3}>
                        <div className="g-right">
                        {(() => {
                          if (filter === 'ready') return <span className="g-pill ok">{rows.length} ready to ship</span>;
                          const nd = g.lines.reduce((a, l) => a + (l.remaining > 0 ? 1 : 0), 0);
                          return nd ? <span className="g-pill warn">{nd} without date</span> : <span className="g-pill ok">✓ All dated</span>;
                        })()}
                        <OrderDocs poNumber={g.doc_num} />
                        </div>
                      </td>
                    </tr>
                    {isOpen(g.doc_num) && rows.map((r) => (
                      <SheetRow key={r.id} r={r} checked={sel.has(r.id)} onCheck={(on) => toggle([r.id], on)} onDate={(d) => saveDate(r, d)} onSplit={() => split(r)} onRemove={() => remove(r, false)} onRemoveAsk={() => remove(r)} canRemove={Boolean(r.plan && r.s.batches.length > 1 && r.plan.status === 'planned')} />
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className={`action-bar ${chosen.length ? 'show' : ''}`}>
        <span className="action-count"><b>{chosen.length}</b> selected · {fmt(chosen.reduce((a, r) => a + r.qty, 0))} units <button className="link" onClick={() => setSel(new Set())}>clear</button></span>
        <div className="action-group">
          <input type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} aria-label="Ready date for selected" />
          <ActionButton className="btn" busyText="Saving…" disabled={!bulkDate || store.readOnly || !chosen.some(editable)} onClick={applyBulk}>Set ready date</ActionButton>
        </div>
        <span className="action-or">or</span>
        <button className="btn primary" disabled={!shippable || store.readOnly} title={shippable ? '' : 'Only rows with a ready date can be shipped'} onClick={() => setShipOpen(true)}>
          Create shipment →
        </button>
      </div>

      {shipOpen && (
        <CreateShipmentModal
          plans={chosen.map((r) => r.plan!).filter(Boolean)}
          onClose={() => setShipOpen(false)}
          onDone={() => { setSel(new Set()); setShipOpen(false); window.location.hash = '/shipments'; }}
        />
      )}
    </div>
  );
}

function SheetRow({ r, checked, onCheck, onDate, onSplit, onRemove, onRemoveAsk, canRemove }: { r: Row; checked: boolean; onRemoveAsk: () => void; onCheck: (on: boolean) => void; onDate: (d: string) => Promise<void> | void; onSplit: () => void; onRemove: () => Promise<void> | void; canRemove: boolean }) {
  const { line } = r.s;
  const [date, setDate] = useState(r.plan?.planned_ready_date ?? '');
  const [busy, setBusy] = useState(false);
  const t = today();
  const locked = r.plan && r.plan.status !== 'planned';
  const late = (date && line.due_date && date > line.due_date) || (!date && line.due_date && line.due_date < t);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const commit = async (v = date) => {
    window.clearTimeout(timer.current);
    if (!v && r.plan?.status === 'planned' && r.s.batches.length === 1) { setBusy(true); await onRemove(); setBusy(false); return; }
    if (!v || v === r.plan?.planned_ready_date) return;
    setBusy(true);
    await onDate(v);
    setBusy(false);
  };
  const change = (v: string) => {
    setDate(v);
    window.clearTimeout(timer.current);
    const y = Number(v.slice(0, 4)), now = new Date().getFullYear();
    // Calendar pick or fully typed date: save shortly after; partial typing waits for blur.
    if (v && y >= now - 1 && y <= now + 2) timer.current = window.setTimeout(() => commit(v), 600);
  };

  let status: { text: string; cls: string };
  if (locked) status = { text: r.plan!.status === 'shipped' ? 'Shipped' : 'In a shipment', cls: 'st-info' };
  else if (busy) status = { text: 'Saving…', cls: 'muted' };
  else if (!r.plan) status = { text: late ? 'No date · late' : 'No date', cls: late ? 'st-bad' : 'muted' };
  else if (r.plan.planned_ready_date <= t) status = { text: late ? 'Ready · late' : 'Ready to ship', cls: late ? 'st-warn' : 'st-ok' };
  else status = { text: late ? 'Later than needed' : 'Planned', cls: late ? 'st-warn' : 'st-ok' };

  return (
    <tr className={`${checked ? 'on' : ''} ${locked ? 'locked' : ''}`}>
      <td className="c-check"><input type="checkbox" checked={checked} disabled={Boolean(locked)} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${line.item_code}`} /></td>
      <td className="c-ref">
        <b>{line.item_code}</b>
        <small title={line.description ?? ''}>{line.description}</small>
      </td>
      <td className="num"><b>{fmt(r.qty)}</b>{r.qty !== line.open_quantity && <small className="muted"> / {fmt(line.open_quantity)}</small>}</td>
      <td className={line.due_date && line.due_date < t ? 'st-bad' : ''}>{fmtDate(line.due_date)}</td>
      <td className="c-date">
        {locked ? (
          <span>{fmtDate(r.plan!.planned_ready_date)}</span>
        ) : (
          <input type="date" value={date} onChange={(e) => change(e.target.value)} onBlur={() => commit()} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} className={r.plan ? 'set' : ''} />
        )}
      </td>
      <td className={status.cls}>{status.text}</td>
      <td className="c-act">
        {r.plan?.status === 'planned' && r.qty > 1 && <button className="mini-link" onClick={onSplit} title="Ready in parts? Split this quantity">Split</button>}
        {canRemove && <button className="mini-link" onClick={onRemoveAsk} title="Remove this date">✕</button>}
      </td>
    </tr>
  );
}
