import { useMemo, useState } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import type { Plan } from '../types';
import { ActionButton, Badge, Chips, Empty, Progress, Search, useToast } from '../ui';
import { fmt, fmtDate, matches, today } from '../utils';

type Filter = 'todo' | 'late' | 'done' | 'all';

export function ProductionDates() {
  const store = useStore();
  const [q, setQ] = useState('');
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const counts = {
    todo: states.filter((s) => s.needsDate).length,
    late: states.filter((s) => s.late || s.pastDue).length,
    done: states.filter((s) => !s.needsDate).length,
    all: states.length,
  };
  const [filter, setFilter] = useState<Filter>(counts.todo ? 'todo' : 'all');

  const visible = states.filter(
    (s) =>
      (filter === 'all' || (filter === 'todo' && s.needsDate) || (filter === 'late' && (s.late || s.pastDue)) || (filter === 'done' && !s.needsDate)) &&
      matches(q, s.line.doc_num, s.line.item_code, s.line.description),
  );
  const groups = groupByPo(visible);

  return (
    <div className="stack">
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
        groups.map((g) => (
          <section key={g.doc_num} className="card po-card">
            <header className="po-head">
              <div>
                <small>TECASA ORDER</small>
                <h3>{g.doc_num}</h3>
              </div>
              <div className="po-meta">
                <span>{g.lines.length} {g.lines.length === 1 ? 'line' : 'lines'}</span>
                <span>{fmt(g.quantity)} units</span>
                <span>Due {fmtDate(g.first)}{g.last !== g.first ? ` – ${fmtDate(g.last)}` : ''}</span>
              </div>
            </header>
            {g.lines.map((s) => (
              <LineCard key={`${s.line.doc_entry}:${s.line.line_num}`} s={s} />
            ))}
          </section>
        ))
      )}
    </div>
  );
}

function LineCard({ s }: { s: LineState }) {
  const { line } = s;
  const status = s.pastDue
    ? <Badge tone="bad">Past TECASA's date</Badge>
    : s.late
      ? <Badge tone="warn">Later than requested</Badge>
      : s.needsDate
        ? s.batches.length ? <Badge tone="warn">Partly planned</Badge> : <Badge tone="muted">Needs a date</Badge>
        : <Badge tone="ok">Fully planned</Badge>;

  return (
    <div className="line">
      <div className="line-head">
        <div className="line-id">
          <b>{line.item_code}</b>
          <small>{line.description}</small>
        </div>
        <div className="line-facts">
          <span><small>Quantity</small><b>{fmt(line.open_quantity)}</b></span>
          <span><small>TECASA needs it</small><b>{fmtDate(line.due_date)}</b></span>
          <span className="line-progress">
            <small>{fmt(s.planned)} of {fmt(line.open_quantity)} planned</small>
            <Progress value={s.planned} max={line.open_quantity} />
          </span>
          {status}
        </div>
      </div>

      <div className="batches">
        {s.batches.map((b, i) => (
          <BatchRow key={b.id} s={s} batch={b} index={i} />
        ))}
        {s.remaining > 0 && <BatchRow key={`new-${s.remaining}-${s.batches.length}`} s={s} index={s.batches.length} />}
      </div>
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
  const lateDate = date && s.line.due_date && date > s.line.due_date;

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
    if (!Number.isFinite(n) || n <= 0) return toast('Enter a quantity.', 'error');
    if (n > max) return toast(`Maximum ${fmt(max)} units for this line.`, 'error');
    const r = await store.savePlan(s.line, n, date, batch?.id);
    if (!r.ok) return toast(r.error, 'error');
    toast(lateDate ? 'Saved — note this is later than TECASA needs it.' : 'Saved.');
  };

  return (
    <div className={`batch ${batch ? '' : 'new'}`}>
      <span className="batch-n">{batch ? `Batch ${index + 1}` : index ? `+ Batch ${index + 1}` : 'Plan'}</span>
      <label className="mini">
        <span>Quantity</span>
        <input type="number" inputMode="numeric" min={1} max={max} value={qty} onChange={(e) => setQty(e.target.value)} />
      </label>
      <label className="mini">
        <span>Ready date</span>
        <input type="date" min={batch ? undefined : today()} value={date} onChange={(e) => setDate(e.target.value)} className={lateDate ? 'warn' : ''} />
      </label>
      <div className="batch-actions">
        {(dirty || !batch) && (
          <ActionButton className={`btn ${batch ? '' : 'primary'}`} busyText="Saving…" onClick={save} disabled={store.readOnly}>
            {batch ? 'Save change' : 'Save'}
          </ActionButton>
        )}
        {batch && !dirty && <Badge tone="ok">Saved</Badge>}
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
      {lateDate && <p className="batch-warn">⚠ Later than TECASA needs it ({fmtDate(s.line.due_date)})</p>}
      {!batch && index > 0 && <p className="batch-hint">{fmt(s.remaining)} units still without a date. Ready in parts? Enter part of the quantity and add another batch.</p>}
    </div>
  );
}
