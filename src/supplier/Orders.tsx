
import { useEffect, useMemo, useState } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import type { Plan, PoLine } from '../types';
import { ActionButton, Search, useToast } from '../ui';
import { fmt, fmtDate, lineKey, matches, today } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { CreateShipmentModal } from './PrepareShipment';
import { ReferenceLink } from '../ReferenceLink';
import { DrawingEdition } from '../DrawingEdition';
import { RejectedNotice, isRejected } from '../RejectedNotice';

type View = 'plan' | 'should' | 'ready' | 'all';

export function Orders() {
  const store = useStore();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const incomplete = states.filter((s) => s.remaining > 0);
  const should = states.flatMap((state) => state.batches.filter((plan) => plan.status === 'planned' && plan.planned_ready_date <= today()).map((plan) => ({ state, plan })));
  const ready = states.flatMap((state) => state.batches.filter((plan) => plan.status === 'ready').map((plan) => ({ state, plan })));
  const [view, setView] = useState<View>(() => {
    // The Home page can open a specific list
    const wanted = sessionStorage.getItem('orders-view') as View | null;
    sessionStorage.removeItem('orders-view');
    if (wanted) return wanted;
    return incomplete.length ? 'plan' : should.length ? 'should' : ready.length ? 'ready' : 'all';
  });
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

      {store.prices.filter(isRejected).length > 0 && (
        <a className="rejected-banner" href="#/prices">
          ✕ TECASA did not accept {store.prices.filter(isRejected).length} of your prices. Please check them and propose a new price →
        </a>
      )}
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
                    <div className="order-secondary">
                      {view === 'plan' && <AcceptAll states={group.lines.filter((state) => state.remaining > 0)} />}
                      <OrderDocs poNumber={group.doc_num} />
                    </div>
                    {view === 'plan' && <div className="pl-head"><span>Reference</span><span className="num">Quantity</span><span>TECASA needs it</span><span>Unit price</span><span className="num">To confirm</span><span>Ready date</span><span /></div>}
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

function AcceptAll({ states }: { states: LineState[] }) {
  const store = useStore();
  const toast = useToast();
  const todo = states.filter((state) => state.remaining > 0 && state.line.due_date && state.line.due_date >= today());
  if (!todo.length || store.readOnly) return <span />;
  return (
    <ActionButton
      className="btn primary"
      busyText="Saving…"
      onClick={async () => {
        if (!confirm(`Accept TECASA's requested date for all ${todo.length} ${todo.length === 1 ? 'article' : 'articles'} still to confirm in this order?`)) return;
        const result = await store.setDates(todo.map((state) => ({ line: state.line, date: state.line.due_date!, quantity: state.remaining })));
        toast(result.failed ? `${result.saved} accepted, ${result.failed} could not be saved.` : `${result.saved} ${result.saved === 1 ? 'date' : 'dates'} accepted.`, result.failed ? 'error' : 'ok');
      }}
    >
      ✓ Accept all requested dates ({todo.length})
    </ActionButton>
  );
}

function PlanLine({ state }: { state: LineState }) {
  const store = useStore();
  const toast = useToast();
  const [quantity, setQuantity] = useState(String(state.remaining));
  const overdue = Boolean(state.line.due_date && state.line.due_date < today());
  const [date, setDate] = useState(overdue ? '' : state.line.due_date ?? '');
  const done = state.remaining === 0;
  const accepting = !overdue && date === state.line.due_date;
  const lastRejected = store.dateRequests
    .filter((request) => request.kind === 'initial' && request.status === 'rejected' && request.sap_doc_entry === state.line.doc_entry && request.sap_line_num === state.line.line_num)
    .sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? ''))[0];

  const save = async () => {
    const qty = Number(quantity);
    if (!(qty > 0 && qty <= state.remaining)) return toast('Enter a quantity between 1 and ' + fmt(state.remaining) + '.', 'error');
    if (!date) return toast('Choose the ready date.', 'error');
    if (date < today()) return toast('The ready date cannot be in the past.', 'error');
    const result = await store.savePlan(state.line, qty, date);
    if (!result.ok) return toast(result.error, 'error');
    toast(accepting || (state.line.due_date && date < state.line.due_date) ? 'Date confirmed.' : 'New date sent to TECASA for approval.', 'ok');
    setDate(overdue ? '' : state.line.due_date ?? '');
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
    <div className={'pl-row ' + (state.pastDue ? 'late' : '') + (done ? ' done' : '')}>
      <div className="pl-ref">
        <b><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b>
        <DrawingEdition value={state.line.drawing_edition} />
        <small title={state.line.description ?? ''}>{state.line.description}</small>
        {!done && lastRejected && <span className="rejected-note compact">✕ TECASA did not accept {fmtDate(lastRejected.requested_date)} — please enter a new date</span>}
        {!done && overdue && !lastRejected && <span className="overdue-note">Requested date has passed — please enter the real ready date</span>}
      </div>
      <div className="num"><b>{fmt(state.line.open_quantity)}</b></div>
      <div><b className={state.pastDue ? 'st-bad' : ''}>{fmtDate(state.line.due_date)}</b></div>
      <PriceCell line={state.line} />
      {done ? (
        <div className="pl-done">✓ All {fmt(state.line.open_quantity)} units have a date</div>
      ) : (
        <>
          <div className="num"><input className="pl-qty" type="number" min="1" max={state.remaining} value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-label="Quantity to confirm" /></div>
          <div><input className={'pl-date ' + (accepting ? '' : 'changed')} type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Ready date" /></div>
          <div>
            <ActionButton className={'btn ' + (accepting ? 'primary' : 'warn-btn')} busyText="…" disabled={!date || store.readOnly} onClick={save}>
              {accepting ? 'Accept' : overdue ? 'Send date' : 'Propose date'}
            </ActionButton>
          </div>
        </>
      )}
      {state.batches.length > 0 && (
        <div className="pl-batches">
          {state.batches.map((plan) => {
            const pendingRequest = store.dateRequests.find((request) => request.plan_id === plan.id && request.status === 'pending');
            const changes = store.planChanges.filter((change) => change.plan_id === plan.id);
            const lastRequest = store.dateRequests.filter((request) => request.plan_id === plan.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
            const rejected = lastRequest?.status === 'rejected' ? lastRequest : null;
            const label = pendingRequest ? (pendingRequest.kind === 'initial' ? 'waiting for TECASA approval' : `change requested → ${fmtDate(pendingRequest.requested_date)}`) : rejected ? `TECASA did not accept ${fmtDate(rejected.requested_date)}` : plan.status === 'ready' ? 'ready to ship' : plan.status === 'planned' ? (plan.planned_ready_date <= today() ? 'should be ready' : 'confirmed') : 'in shipment';
            return (
              <span className={'pl-chip ' + (pendingRequest ? 'warn' : rejected ? 'bad' : plan.status === 'planned' ? 'ok' : 'info')} key={plan.id}>
                <b>{fmt(plan.planned_quantity)}</b> · {fmtDate(plan.planned_ready_date)} <em>{label}</em>
                {changes.length > 0 && <span className="pl-hist" title={changes.map((c) => `${fmtDate(c.old_ready_date)} → ${fmtDate(c.new_ready_date)} (${c.changed_by_name || 'System'})`).join('\n')}>↻{changes.length}</span>}
                {plan.status === 'planned' && !store.readOnly && !pendingRequest && (
                  <>
                    <button className="mini-link" onClick={() => changeDate(plan)}>change</button>
                    <button className="mini-link" onClick={() => remove(plan)}>✕</button>
                  </>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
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

/** Unit price for the article: SAP order price if set, otherwise the price list.
 *  Saving goes to the price list with the same approval flow as the Prices tab. */
function PriceCell({ line }: { line: PoLine }) {
  const store = useStore();
  const toast = useToast();
  const listed = store.prices.find((p) => p.item_code === line.item_code);
  const pending = listed?.change_status === 'pending';
  const sap = line.unit_price && line.unit_price > 0 ? { value: line.unit_price, currency: (line.currency === 'USD' ? 'USD' : 'EUR') as 'EUR' | 'USD' } : null;
  const listedValid = listed && listed.current_price !== null ? { value: listed.current_price, currency: listed.currency } : null;
  const shown = pending && listed!.current_price !== null ? { value: listed!.current_price, currency: listed!.currency } : sap ?? listedValid;
  const initial = shown ? String(shown.value) : '';
  const [value, setValue] = useState(initial);
  const [cur, setCur] = useState<'EUR' | 'USD'>(shown?.currency ?? 'EUR');
  useEffect(() => { setValue(initial); setCur(shown?.currency ?? 'EUR'); }, [initial, shown?.currency]);
  const dirty = value !== initial || cur !== (shown?.currency ?? 'EUR');
  const save = async () => {
    const n = Number(value);
    if (value === '' || !Number.isFinite(n) || n < 0) return toast('Enter a valid price.', 'error');
    const r = await store.savePrice(line.item_code, n, cur);
    toast(r.ok ? 'Price sent to TECASA for approval. It is also updated in your price list.' : r.error, r.ok ? 'ok' : 'error');
  };
  return (
    <div className="pl-price">
      <div className="pl-price-edit">
        <input type="number" min={0} step="0.0001" value={value} placeholder="—" onChange={(e) => setValue(e.target.value)} disabled={store.readOnly} aria-label="Unit price" />
        <select value={cur} onChange={(e) => setCur(e.target.value as 'EUR' | 'USD')} disabled={store.readOnly}><option>EUR</option><option>USD</option></select>
        {dirty && !store.readOnly && <ActionButton className="btn sm primary" busyText="…" onClick={save}>Save</ActionButton>}
      </div>
      {listed && isRejected(listed) && <RejectedNotice price={listed} compact />}
      <small className={pending ? 'st-warn' : 'muted'}>
        {pending
          ? `Waiting for TECASA${listed!.previous_price !== null ? ` · approved ${listed!.previous_price}` : ''}`
          : sap ? 'SAP order price' : listedValid ? 'Price list' : 'No price yet'}
      </small>
    </div>
  );
}
