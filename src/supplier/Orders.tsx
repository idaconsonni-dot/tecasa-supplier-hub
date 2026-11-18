
import { useMemo, useState } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import type { Plan } from '../types';
import { ActionButton, Search, useToast } from '../ui';
import { fmt, fmtDate, lineKey, matches, today } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { CreateShipmentModal } from './PrepareShipment';
import { ReferenceLink } from '../ReferenceLink';
import { DrawingEdition } from '../DrawingEdition';

type View = 'plan' | 'should' | 'ready' | 'all';
const daysBetween = (from: string | null, to: string | null) => from && to ? Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) : 0;

export function Orders() {
  const store = useStore();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const incomplete = states.filter((s) => s.remaining > 0);
  const should = states.flatMap((state) => state.batches.filter((plan) => plan.status === 'planned' && plan.planned_ready_date <= today()).map((plan) => ({ state, plan })));
  const ready = states.flatMap((state) => state.batches.filter((plan) => plan.status === 'ready').map((plan) => ({ state, plan })));
  const [view, setView] = useState<View>(incomplete.length ? 'plan' : should.length ? 'should' : ready.length ? 'ready' : 'all');
  const [query, setQuery] = useState('');
  const [openOrder, setOpenOrder] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [shipOpen, setShipOpen] = useState(false);

  const shown = states.filter((state) => {
    if (!matches(query, state.line.doc_num, state.line.item_code, state.line.description)) return false;
    if (view === 'plan') return state.remaining > 0;
    if (view === 'should') return state.batches.some((plan) => plan.status === 'planned' && plan.planned_ready_date <= today());
    if (view === 'ready') return state.batches.some((plan) => plan.status === 'ready');
    return true;
  });
  const groups = groupByPo(shown);
  const chosen = ready.filter(({ plan }) => selected.has(plan.id)).map(({ plan }) => plan);
  const readyIds = ready.filter(({ state }) => matches(query, state.line.doc_num, state.line.item_code, state.line.description)).map(({ plan }) => plan.id);
  const allSelected = readyIds.length > 0 && readyIds.every((id) => selected.has(id));
  const toggle = (ids: string[], on: boolean) => setSelected((current) => {
    const next = new Set(current);
    ids.forEach((id) => on ? next.add(id) : next.delete(id));
    return next;
  });

  return (
    <div className="production-page">
      <section className="production-intro">
        <div><span className="eyebrow">PRODUCTION DATES</span><h2>What needs your attention?</h2><p>Review TECASA's requested date. Accept it or propose another date. Partially confirmed articles stay here.</p></div>
        <div className="production-steps"><span><b>1</b> Add dates</span><span><b>2</b> Select ready goods</span><span><b>3</b> Create shipment</span></div>
      </section>

      <div className="production-toolbar">
        <div className="seg production-tabs">
          <button className={view === 'plan' ? 'active' : ''} onClick={() => setView('plan')}>To confirm <b>{incomplete.length}</b></button>
          <button className={view === 'should' ? 'active' : ''} onClick={() => setView('should')}>Should be ready <b>{should.length}</b></button>
          <button className={view === 'ready' ? 'active' : ''} onClick={() => setView('ready')}>Ready to ship <b>{ready.length}</b></button>
          <button className={view === 'all' ? 'active' : ''} onClick={() => setView('all')}>All articles <b>{states.length}</b></button>
        </div>
        <Search value={query} onChange={setQuery} placeholder="Search order or reference" />
      </div>

      {view === 'ready' && readyIds.length > 0 && (
        <div className="ready-actions">
          <div><b>{chosen.length ? chosen.length + ' batches selected' : 'Select the goods included in this shipment'}</b><small>Different SAP orders can be combined in one shipment.</small></div>
          <div className="row-actions">
            <button className="btn" onClick={() => toggle(readyIds, !allSelected)}>{allSelected ? 'Clear selection' : 'Select all (' + readyIds.length + ')'}</button>
            <button className="btn primary" disabled={!chosen.length || store.readOnly} onClick={() => setShipOpen(true)}>Create shipment ({chosen.length}) →</button>
          </div>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="production-empty"><span>✓</span><b>{view === 'plan' ? 'Every article is confirmed.' : view === 'should' ? 'Nothing is waiting for a readiness check.' : view === 'ready' ? 'Nothing has been confirmed ready to ship.' : 'Nothing found.'}</b></div>
      ) : (
        <div className="order-card-list">
          {groups.map((group, index) => {
            const open = openOrder === group.doc_num || Boolean(query) || groups.length === 1 || (openOrder === null && index === 0);
            const missing = group.lines.filter((state) => state.remaining > 0).length;
            const partial = group.lines.filter((state) => state.remaining > 0 && state.planned > 0).length;
            return (
              <section className={'production-order ' + (open ? 'open' : '')} key={group.doc_num}>
                <button className="production-order-head" onClick={() => setOpenOrder(open ? -1 : group.doc_num)}>
                  <span className="order-chevron">{open ? '▾' : '▸'}</span>
                  <span className="order-main"><b>Order {group.doc_num}</b><small>{group.lines.length} {group.lines.length === 1 ? 'article' : 'articles'} · {fmt(group.quantity)} units</small></span>
                  <span className="order-date"><small>Order date</small><b>{group.lines[0]?.line.order_date ? fmtDate(group.lines[0].line.order_date) : 'Pending SAP sync'}</b></span>
                  <span className="order-date"><small>TECASA requested date</small><b className={group.pastDue ? 'st-bad' : ''}>{fmtDate(group.first)}</b></span>
                  <span className={'order-status ' + (missing ? 'warn' : 'ok')}>{missing ? missing + ' awaiting confirmation' + (partial ? ' · ' + partial + ' partial' : '') : '✓ Fully planned'}</span>
                </button>
                {open && (
                  <div className="production-order-body">
                    <div className="order-secondary"><OrderDocs poNumber={group.doc_num} /></div>
                    {group.lines.map((state) => view === 'ready'
                      ? <ReadyLine key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} selected={selected} onToggle={(id, on) => toggle([id], on)} />
                      : view === 'should'
                        ? <ShouldLine key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} />
                        : <PlanLine key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} />)}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {shipOpen && <CreateShipmentModal plans={chosen} onClose={() => setShipOpen(false)} onDone={() => { setSelected(new Set()); setShipOpen(false); window.location.hash = '/shipments'; }} />}
    </div>
  );
}

function PlanLine({ state }: { state: LineState }) {
  const store = useStore();
  const toast = useToast();
  const [quantity, setQuantity] = useState(String(state.remaining));
  const [date, setDate] = useState(state.line.due_date ?? '');
  const done = state.remaining === 0;
  const percent = state.line.open_quantity ? Math.min(100, Math.round(state.planned / state.line.open_quantity * 100)) : 100;

  const save = async () => {
    const qty = Number(quantity);
    if (!(qty > 0 && qty <= state.remaining)) return toast('Enter a quantity between 1 and ' + fmt(state.remaining) + '.', 'error');
    if (!date) return toast('Choose the ready date.', 'error');
    const result = await store.savePlan(state.line, qty, date);
    if (!result.ok) return toast(result.error, 'error');
    toast(date === state.line.due_date ? 'Requested date accepted.' : 'New ready date proposed.', 'ok');
    setDate(state.line.due_date ?? '');
  };
  const changeDate = async (plan: Plan) => {
    const next = prompt('Enter the new ready date (YYYY-MM-DD):', plan.planned_ready_date);
    if (!next || next === plan.planned_ready_date) return;
    const result = await store.requestPlanDateChange(plan, next);
    toast(result.ok ? 'Date change requested. TECASA will approve or reject it.' : result.error, result.ok ? 'ok' : 'error');
  };
  const remove = async (plan: Plan) => {
    if (!confirm('Remove this production date?')) return;
    const result = await store.deletePlan(plan.id);
    toast(result.ok ? 'Date removed.' : result.error, result.ok ? 'ok' : 'error');
  };

  return (
    <article className={'production-line ' + (state.pastDue ? 'late' : '')}>
      <div className="production-line-top">
        <div className="production-ref"><b><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b><DrawingEdition value={state.line.drawing_edition} /><small title={state.line.description ?? ''}>{state.line.description}</small></div>
        <div className="production-facts">
          <span><small>Order quantity</small><b>{fmt(state.line.open_quantity)}</b></span>
          <span><small>With a date</small><b>{fmt(state.planned)}</b></span>
          <span className={done ? 'ok-text' : ''}><small>Still to plan</small><b>{fmt(state.remaining)}</b></span>
          <span><small>TECASA requested</small><b className={state.pastDue ? 'st-bad' : ''}>{fmtDate(state.line.due_date)}</b></span>
        </div>
      </div>
      <div className="production-progress"><i style={{ width: percent + '%' }} /><span>{percent}% dated</span></div>
      {state.batches.length > 0 && <div className="saved-batches">{state.batches.map((plan, index) => {
        const changes = store.planChanges.filter((change) => change.plan_id === plan.id);
        const pendingRequest = store.dateRequests.find((request) => request.plan_id === plan.id && request.status === 'pending');
        return (
          <div className="saved-batch-wrap" key={plan.id}>
            <div className="saved-batch">
              <span><small>Batch {index + 1}</small><b>{fmt(plan.planned_quantity)} units</b></span>
              <span><small>Ready date</small><b>{fmtDate(plan.planned_ready_date)}</b></span>
              <span className={'badge ' + (pendingRequest ? 'warn' : plan.planned_ready_date <= today() ? 'ok' : 'info')}>{pendingRequest ? `Change requested: ${fmtDate(pendingRequest.requested_date)}` : plan.status === 'ready' ? 'Ready to ship' : plan.status === 'planned' ? (plan.planned_ready_date <= today() ? 'Should be ready' : 'Committed') : 'In shipment'}</span>
              {plan.status === 'planned' && !store.readOnly && <span className="row-actions"><button className="mini-link" disabled={Boolean(pendingRequest)} onClick={() => changeDate(plan)}>{pendingRequest ? 'Waiting for TECASA' : 'Request date change'}</button><button className="mini-link" onClick={() => remove(plan)}>Remove</button></span>}
            </div>
            {changes.length > 0 && (
              <details className="date-history">
                <summary>Date history ({changes.length})</summary>
                {changes.map((change) => {
                  const days = daysBetween(change.old_ready_date, change.new_ready_date);
                  return (
                    <div className={'date-change ' + (change.is_delay ? 'delayed' : 'advanced')} key={change.id}>
                      <b>{fmtDate(change.old_ready_date)} → {fmtDate(change.new_ready_date)}</b>
                      <span>{days > 0 ? '+' + days + ' days' : days < 0 ? Math.abs(days) + ' days earlier' : 'Quantity changed'} · {change.changed_by_name || 'System'} · {new Date(change.changed_at).toLocaleString('en-GB')}</span>
                    </div>
                  );
                })}
              </details>
            )}
          </div>
        );
      })}</div>}
      {!done && (
        <div className="date-entry">
          <div><b>{state.planned > 0 ? 'Confirm the remaining quantity' : 'Confirm TECASA requested date'}</b><small>{fmt(state.remaining)} units are still waiting for confirmation.</small></div>
          <label><span>Quantity</span><input type="number" min="1" max={state.remaining} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
          <label><span>Accept or change date</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <ActionButton className="btn primary" busyText="Saving…" disabled={!date || store.readOnly} onClick={save}>{date === state.line.due_date ? 'Accept date' : 'Propose new date'}</ActionButton>
        </div>
      )}
    </article>
  );
}

function ShouldLine({ state }: { state: LineState }) {
  const store = useStore();
  const toast = useToast();
  const plans = state.batches.filter((plan) => plan.status === 'planned' && plan.planned_ready_date <= today());
  const delay = async (plan: Plan) => {
    const next = prompt('Enter the new ready date (YYYY-MM-DD):', plan.planned_ready_date);
    if (!next || next === plan.planned_ready_date) return;
    if (next <= today()) return toast('Choose a future date.', 'error');
    const result = await store.requestPlanDateChange(plan, next);
    toast(result.ok ? 'New date requested. TECASA will approve or reject it.' : result.error, result.ok ? 'ok' : 'error');
  };
  const confirmReady = async (plan: Plan) => {
    const result = await store.markPlanReady(plan.id);
    toast(result.ok ? 'Confirmed ready to ship.' : result.error, result.ok ? 'ok' : 'error');
  };
  if (!plans.length) return null;
  return (
    <article className="ready-line should-line">
      <div className="production-ref"><b><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b><DrawingEdition value={state.line.drawing_edition} /><small>{state.line.description}</small></div>
      <div className="ready-batches">{plans.map((plan) => {
        const pending = store.dateRequests.find((request) => request.plan_id === plan.id && request.status === 'pending');
        return (
          <div className="ready-batch should-ready-batch" key={plan.id}>
            <span><small>Quantity</small><b>{fmt(plan.planned_quantity)}</b></span>
            <span><small>Committed date</small><b>{fmtDate(plan.planned_ready_date)}</b></span>
            <span className="badge warn">{pending ? `Change requested: ${fmtDate(pending.requested_date)}` : 'Should be ready'}</span>
            {!store.readOnly && <span className="row-actions"><ActionButton className="btn primary" busyText="Saving…" onClick={() => confirmReady(plan)}>Ready now</ActionButton><button className="btn" disabled={Boolean(pending)} onClick={() => delay(plan)}>{pending ? 'Waiting for TECASA' : 'Delay date'}</button></span>}
          </div>
        );
      })}</div>
    </article>
  );
}

function ReadyLine({ state, selected, onToggle }: { state: LineState; selected: Set<string>; onToggle: (id: string, on: boolean) => void }) {
  const plans = state.batches.filter((plan) => plan.status === 'ready');
  if (!plans.length) return null;
  return (
    <article className="ready-line">
      <div className="production-ref"><b><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b><DrawingEdition value={state.line.drawing_edition} /><small>{state.line.description}</small></div>
      <div className="ready-batches">{plans.map((plan) => (
        <label className={'ready-batch ' + (selected.has(plan.id) ? 'selected' : '')} key={plan.id}>
          <input type="checkbox" checked={selected.has(plan.id)} onChange={(e) => onToggle(plan.id, e.target.checked)} />
          <span><small>Quantity</small><b>{fmt(plan.planned_quantity)}</b></span>
          <span><small>Ready date</small><b>{fmtDate(plan.planned_ready_date)}</b></span>
          <span className="badge ok">Ready</span>
        </label>
      ))}</div>
    </article>
  );
}
