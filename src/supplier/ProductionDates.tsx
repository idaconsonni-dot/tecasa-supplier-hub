import { useEffect, useMemo, useRef, useState } from 'react';
import { groupByPo, lineStates, type LineState, type PoGroup } from '../calc';
import { useStore } from '../store';
import type { Plan } from '../types';
import { ActionButton, Badge, Chips, Empty, Progress, Search, useToast } from '../ui';
import { fmt, fmtDate, lineKey, matches, today } from '../utils';

type Filter = 'todo' | 'late' | 'done' | 'all';

const key = (s: LineState) => lineKey(s.line.doc_entry, s.line.line_num);

/** A line can take "one date for everything" when it has no batches, or one editable batch covering the full quantity. */
const simplePlan = (s: LineState): { ok: boolean; plan?: Plan } => {
  if (s.batches.length === 0) return { ok: true };
  if (s.batches.length === 1 && s.batches[0].status === 'planned' && s.batches[0].planned_quantity === s.line.open_quantity) return { ok: true, plan: s.batches[0] };
  return { ok: false };
};

/** Catch typos such as a wrong year. Returns an error, a question to confirm, or null. */
function checkDate(date: string): { error?: string; confirm?: string } {
  const y = Number(date.slice(0, 4));
  const now = new Date().getFullYear();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || y < now - 1 || y > now + 2) return { error: 'Please check the year of this date.' };
  const days = (new Date(date).getTime() - Date.now()) / 86400000;
  if (days > 300) return { confirm: `${fmtDate(date)} is almost a year from now. Is that correct?` };
  return {};
}

export function ProductionDates() {
  const store = useStore();
  const toast = useToast();
  const [q, setQ] = useState('');
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const counts = {
    todo: states.filter((s) => s.needsDate).length,
    late: states.filter((s) => s.late || s.pastDue).length,
    done: states.filter((s) => !s.needsDate).length,
    all: states.length,
  };
  const [filter, setFilter] = useState<Filter>(counts.todo ? 'todo' : 'all');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDate, setBulkDate] = useState('');
  // Lines edited in this visit stay visible even if they no longer match the filter.
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const remember = (ks: string[]) => setKeep((k) => new Set([...k, ...ks]));

  const visible = states.filter(
    (s) =>
      (filter === 'all' || keep.has(key(s)) || (filter === 'todo' && s.needsDate) || (filter === 'late' && (s.late || s.pastDue)) || (filter === 'done' && !s.needsDate)) &&
      matches(q, s.line.doc_num, s.line.item_code, s.line.description),
  );
  const groups = groupByPo(visible);
  const autoOpen = q.trim().length > 0 || groups.length <= 2;
  const isOpen = (g: PoGroup) => autoOpen || open.has(g.doc_num);
  const byKey = new Map(states.map((s) => [key(s), s]));
  const chosen = [...selected].map((k) => byKey.get(k)).filter(Boolean) as LineState[];

  const toggleGroup = (g: PoGroup) => setOpen((o) => { const n = new Set(o); n.has(g.doc_num) ? n.delete(g.doc_num) : n.add(g.doc_num); return n; });
  const selectable = (g: PoGroup) => g.lines.filter((s) => simplePlan(s).ok).map(key);
  const toggleSel = (ks: string[], on: boolean) => setSelected((sel) => { const n = new Set(sel); ks.forEach((k) => (on ? n.add(k) : n.delete(k))); return n; });

  const applyBulk = async () => {
    const c = checkDate(bulkDate);
    if (!bulkDate) return toast('Choose the ready date first.', 'error');
    if (c.error) return toast(c.error, 'error');
    if (c.confirm && !confirm(c.confirm)) return;
    if (store.demo || store.readOnly) return toast(store.demo ? 'Changes are disabled in the demo.' : 'Preview only — changes are disabled.', 'error');
    const items = chosen.map((s) => ({ line: s.line, date: bulkDate, quantity: s.line.open_quantity, planId: simplePlan(s).plan?.id }));
    remember(chosen.map(key));
    const r = await store.setDates(items);
    toast(r.failed ? `${r.saved} saved, ${r.failed} could not be saved.` : `Ready date ${fmtDate(bulkDate)} saved for ${r.saved} ${r.saved === 1 ? 'line' : 'lines'}.`, r.failed ? 'error' : 'ok');
    setSelected(new Set());
    setBulkDate('');
  };

  return (
    <div className="stack with-footer">
      <div className="tip">
        <b>Tip:</b> pick a date in a row and it is saved automatically. To give the same date to many lines, tick them (or a whole order) and set the date once at the bottom.
      </div>
      <div className="toolbar card">
        <Search value={q} onChange={setQ} placeholder="Search order number or reference" />
        <Chips<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            ['todo', 'Need a date', counts.todo],
            ['late', 'Late', counts.late],
            ['done', 'Fully planned', counts.done],
            ['all', 'All', counts.all],
          ]}
        />
      </div>

      {groups.length === 0 ? (
        <div className="card">
          {filter === 'todo' && !q ? (
            <Empty title="Every order line has a production date">Next step: prepare a shipment when goods are ready.</Empty>
          ) : (
            <Empty icon="⌕" title="Nothing found">Try another search or filter.</Empty>
          )}
        </div>
      ) : (
        groups.map((g) => {
          const ks = selectable(g);
          const allOn = ks.length > 0 && ks.every((k) => selected.has(k));
          const need = g.lines.filter((s) => s.needsDate).length;
          const late = g.lines.filter((s) => s.late || s.pastDue).length;
          return (
            <section key={g.doc_num} className={`card po-card ${isOpen(g) ? 'open' : ''}`}>
              <header className="po-head clickable" onClick={() => toggleGroup(g)}>
                <input
                  type="checkbox"
                  checked={allOn}
                  disabled={!ks.length}
                  title="Select all lines of this order"
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => { toggleSel(ks, e.target.checked); if (e.target.checked) setOpen((o) => new Set(o).add(g.doc_num)); }}
                />
                <div className="po-title">
                  <small>ORDER</small>
                  <h3>{g.doc_num}</h3>
                </div>
                <div className="po-meta">
                  <span>{g.lines.length} {g.lines.length === 1 ? 'line' : 'lines'} · {fmt(g.quantity)} units</span>
                  <span>Needed {fmtDate(g.first)}{g.last !== g.first ? ` – ${fmtDate(g.last)}` : ''}</span>
                </div>
                <div className="po-progress">
                  <small>{fmt(g.planned)} of {fmt(g.quantity)} planned</small>
                  <Progress value={g.planned} max={g.quantity} />
                </div>
                <div className="badges">
                  {need > 0 ? <Badge tone="muted">{need} need a date</Badge> : <Badge tone="ok">All dated</Badge>}
                  {late > 0 && <Badge tone="bad">{late} late</Badge>}
                </div>
                <span className="chevron">{isOpen(g) ? '▾' : '▸'}</span>
              </header>
              {isOpen(g) && (
                <div className="line-table">
                  {g.lines.map((s) => (
                    <LineRow key={key(s)} s={s} checked={selected.has(key(s))} onCheck={(on) => toggleSel([key(s)], on)} onSaved={() => remember([key(s)])} />
                  ))}
                </div>
              )}
            </section>
          );
        })
      )}

      <div className={`footer-bar ${chosen.length ? 'show' : ''}`}>
        <div>
          <b>{chosen.length} {chosen.length === 1 ? 'line' : 'lines'} selected</b>
          <small>{fmt(chosen.reduce((a, s) => a + s.line.open_quantity, 0))} units · <button className="link" onClick={() => setSelected(new Set())}>clear</button></small>
        </div>
        <div className="row-actions">
          <label className="mini inline">
            <span>Ready date for all</span>
            <input type="date" min={today()} value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} />
          </label>
          <ActionButton className="btn primary lg" busyText="Saving…" disabled={!bulkDate || store.readOnly} onClick={applyBulk}>
            Save date
          </ActionButton>
        </div>
      </div>
    </div>
  );
}

function LineRow({ s, checked, onCheck, onSaved }: { s: LineState; checked: boolean; onCheck: (on: boolean) => void; onSaved: () => void }) {
  const store = useStore();
  const toast = useToast();
  const { line } = s;
  const simple = simplePlan(s);
  const [expanded, setExpanded] = useState(!simple.ok && s.batches.some((b) => b.status === 'planned'));
  const [date, setDate] = useState(simple.plan?.planned_ready_date ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const timer = useRef<number>();
  useEffect(() => setDate(simple.plan?.planned_ready_date ?? ''), [simple.plan?.planned_ready_date]);

  const autoSave = (v: string) => {
    setDate(v);
    window.clearTimeout(timer.current);
    if (!v) return;
    timer.current = window.setTimeout(async () => {
      const c = checkDate(v);
      if (c.error) return toast(c.error, 'error');
      if (c.confirm && !confirm(c.confirm)) { setDate(simple.plan?.planned_ready_date ?? ''); return; }
      if (v === simple.plan?.planned_ready_date) return;
      setState('saving');
      onSaved();
      const r = await store.savePlan(line, line.open_quantity, v, simple.plan?.id);
      if (!r.ok) { setState('idle'); return toast(r.error, 'error'); }
      setState('saved');
      window.setTimeout(() => setState('idle'), 2500);
    }, 700);
  };

  const lateDate = date && line.due_date && date > line.due_date;
  const locked = s.batches.length > 0 && s.batches.every((b) => b.status !== 'planned');

  return (
    <div className={`lrow ${checked ? 'on' : ''}`}>
      <div className="lrow-main">
        <input type="checkbox" checked={checked} disabled={!simple.ok} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${line.item_code}`} />
        <div className="lrow-ref">
          <b>{line.item_code}</b>
          <small title={line.description ?? ''}>{line.description}</small>
        </div>
        <div className="lrow-num"><small>Quantity</small><b>{fmt(line.open_quantity)}</b></div>
        <div className="lrow-num"><small>Needed</small><b className={line.due_date && line.due_date < today() ? 'bad-text' : ''}>{fmtDate(line.due_date)}</b></div>
        <div className="lrow-date">
          {simple.ok ? (
            <input type="date" value={date} onChange={(e) => autoSave(e.target.value)} className={lateDate ? 'warn' : date ? 'set' : ''} disabled={store.readOnly} aria-label={`Ready date for ${line.item_code}`} />
          ) : locked ? (
            <span className="muted">In a shipment</span>
          ) : (
            <span><b>{s.batches.length} {s.batches.length === 1 ? "batch" : "batches"}</b> <small className="muted">· {fmt(s.planned)} of {fmt(line.open_quantity)}</small></span>
          )}
        </div>
        <div className="lrow-state">
          {state === 'saving' ? <Badge tone="muted">Saving…</Badge> : state === 'saved' ? <Badge tone="ok">✓ Saved</Badge> : lateDate ? <Badge tone="warn">Later than needed</Badge> : s.pastDue && !date ? <Badge tone="bad">Late</Badge> : null}
        </div>
        <button className="btn ghost sm" onClick={() => { setExpanded((x) => !x); onSaved(); }}>
          {expanded ? 'Close' : simple.ok ? 'Split' : 'Edit batches'}
        </button>
      </div>
      {expanded && (
        <div className="batches">
          <p className="muted small">Ready in parts? Give each part its own quantity and date.</p>
          {s.batches.map((b, i) => <BatchRow key={b.id} s={s} batch={b} index={i} />)}
          {s.remaining > 0 && <BatchRow key={`new-${s.remaining}-${s.batches.length}`} s={s} index={s.batches.length} />}
        </div>
      )}
    </div>
  );
}

function BatchRow({ s, batch, index }: { s: LineState; batch?: Plan; index: number }) {
  const store = useStore();
  const toast = useToast();
  const max = s.remaining + (batch?.planned_quantity ?? 0);
  const [qty, setQty] = useState(String(batch?.planned_quantity ?? s.remaining));
  const [date, setDate] = useState(batch?.planned_ready_date ?? '');
  const locked = batch && batch.status !== 'planned';
  const dirty = !batch || Number(qty) !== batch.planned_quantity || date !== batch.planned_ready_date;

  if (locked)
    return (
      <div className="batch locked">
        <span className="batch-n">Batch {index + 1}</span>
        <span><b>{fmt(batch.planned_quantity)}</b> units</span>
        <span>ready {fmtDate(batch.planned_ready_date)}</span>
        <Badge tone="info">{batch.status === 'shipped' ? 'Shipped' : 'In a shipment'}</Badge>
      </div>
    );

  const save = async () => {
    const n = Number(qty);
    if (!date) return toast('Choose the date it will be ready.', 'error');
    const c = checkDate(date);
    if (c.error) return toast(c.error, 'error');
    if (c.confirm && !confirm(c.confirm)) return;
    if (!Number.isFinite(n) || n <= 0) return toast('Enter a quantity.', 'error');
    if (n > max) return toast(`Maximum ${fmt(max)} units for this line.`, 'error');
    const r = await store.savePlan(s.line, n, date, batch?.id);
    toast(r.ok ? 'Saved.' : r.error, r.ok ? 'ok' : 'error');
  };

  return (
    <div className={`batch ${batch ? '' : 'new'}`}>
      <span className="batch-n">{batch ? `Batch ${index + 1}` : `+ Batch ${index + 1}`}</span>
      <label className="mini">
        <span>Quantity</span>
        <input type="number" inputMode="numeric" min={1} max={max} value={qty} onChange={(e) => setQty(e.target.value)} />
      </label>
      <label className="mini">
        <span>Ready date</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <div className="batch-actions">
        {dirty && <ActionButton className={`btn ${batch ? '' : 'primary'}`} busyText="Saving…" onClick={save} disabled={store.readOnly}>{batch ? 'Save change' : 'Save'}</ActionButton>}
        {batch && (
          <ActionButton
            className="btn ghost sm"
            busyText="…"
            disabled={store.readOnly}
            onClick={async () => {
              if (!confirm('Remove this batch?')) return;
              const r = await store.deletePlan(batch.id);
              toast(r.ok ? 'Batch removed.' : r.error, r.ok ? 'ok' : 'error');
            }}
          >
            Remove
          </ActionButton>
        )}
      </div>
    </div>
  );
}
