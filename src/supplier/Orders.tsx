
import { useEffect, useMemo, useState } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import type { Plan, PoLine } from '../types';
import { ActionButton, Search, useToast } from '../ui';
import { AUTO_ACCEPT_DAYS, daysBetween, fmt, fmtDate, lineKey, matches, needsApproval, today } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { CreateShipmentModal } from './PrepareShipment';
import { ReferenceLink } from '../ReferenceLink';
import { DrawingEdition } from '../DrawingEdition';
import { RejectedNotice, isRejected } from '../RejectedNotice';
import { SortSelect, useSort } from '../sort';

type View = 'plan' | 'ship' | 'all';
const SOON_DAYS = 14;
const addDaysIso = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
interface ShipItem { state: LineState; plan: Plan }

export function Orders() {
  const store = useStore();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const incomplete = states.filter((s) => s.remaining > 0);
  // Step 2: every confirmed batch that is not in a shipment yet, earliest date first
  const toShip: ShipItem[] = states
    .flatMap((state) => state.batches.filter((plan) => plan.status === 'planned' || plan.status === 'ready').map((plan) => ({ state, plan })))
    .sort((a, b) => a.plan.planned_ready_date.localeCompare(b.plan.planned_ready_date) || a.state.line.item_code.localeCompare(b.state.line.item_code));
  const [view, setView] = useState<View>(() => {
    // The Home page can open a specific list
    const wanted = sessionStorage.getItem('orders-view') as View | null;
    sessionStorage.removeItem('orders-view');
    if (wanted === 'plan' || wanted === 'ship' || wanted === 'all') return wanted;
    return incomplete.length ? 'plan' : toShip.length ? 'ship' : 'all';
  });
  const [query, setQuery] = useState('');
  const [openOrder, setOpenOrder] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [shipOpen, setShipOpen] = useState(false);

  const shown = states.filter((state) => {
    if (!matches(query, state.line.doc_num, state.line.item_code, state.line.description)) return false;
    if (view === 'plan') return state.remaining > 0;
    return true;
  });
  const hasConf = (doc: number) => store.confirmations.some((c) => c.sap_po_number === doc);
  const grouped = groupByPo(shown);
  const groupSort = useSort(grouped, {
    due: (g) => g.first,
    orderDate: (g) => g.lines[0]?.line.order_date,
    order: (g) => g.doc_num,
    missing: (g) => -g.lines.filter((state) => state.remaining > 0).length,
    conf: (g) => (hasConf(g.doc_num) ? 1 : 0),
  }, { key: 'due', dir: 1 });
  const groups = groupSort.sorted;
  const shipFiltered = toShip.filter(({ state }) => matches(query, state.line.doc_num, state.line.item_code, state.line.description));
  const shipSort = useSort(shipFiltered, {
    order: (x) => x.plan.sap_po_number ?? x.state.line.doc_num,
    ref: (x) => x.state.line.item_code,
    units: (x) => x.plan.planned_quantity,
    date: (x) => x.plan.planned_ready_date,
    status: (x) => (store.dateRequests.some((r) => r.plan_id === x.plan.id && r.status === 'pending') ? 1 : x.plan.planned_ready_date < today() ? 0 : 2),
  }, { key: 'date', dir: 1 });
  const shipShown = shipSort.sorted;
  const sectioned = shipSort.sort?.key === 'date' && shipSort.sort.dir === 1;
  const chosen = toShip.filter(({ plan }) => selected.has(plan.id)).map(({ plan }) => plan);
  const shipIds = shipShown.map(({ plan }) => plan.id);
  const allSelected = shipIds.length > 0 && shipIds.every((id) => selected.has(id));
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
          <button className={view === 'plan' ? 'active' : ''} onClick={() => setView('plan')}>1 · Confirm dates <b>{incomplete.length}</b></button>
          <button className={view === 'ship' ? 'active' : ''} onClick={() => setView('ship')}>2 · Ship goods <b>{toShip.length}</b></button>
          <button className={view === 'all' ? 'active' : ''} onClick={() => setView('all')}>Overview <b>{states.length}</b></button>
        </div>
        <div className="row-actions">
          {view !== 'ship' && <SortSelect sort={groupSort.sort} onChange={groupSort.setSort} options={[['due', 'TECASA requested date'], ['orderDate', 'Order date'], ['order', 'Order number'], ['missing', 'Most to confirm'], ['conf', 'Confirmation missing first']]} />}
          <Search value={query} onChange={setQuery} placeholder="Search order or reference" />
        </div>
      </div>

      <p className="flow-hint">
        {view === 'plan' && 'Confirm the whole order with one date, or change single articles on their line. Up to 7 days after TECASA’s date is accepted automatically; later dates need TECASA’s approval.'}
        {view === 'ship' && 'When goods leave the factory: tick them and create the shipment. Not ready on the date? Use “Change date” and TECASA will approve it.'}
        {view === 'all' && 'Overview of every open article: its dates, what is still to confirm and what is already shipped. Nothing to do here.'}
      </p>

      {view === 'ship' ? (
        shipShown.length === 0 ? (
          <div className="production-empty"><span>✓</span><b>{toShip.length ? 'Nothing found.' : 'Nothing waiting to ship. Confirm dates first in “1 · Confirm dates”.'}</b></div>
        ) : (
          <>
            <div className="ready-actions">
              <div><b>{chosen.length ? chosen.length + ' selected · ' + fmt(chosen.reduce((sum, plan) => sum + plan.planned_quantity, 0)) + ' units' : 'Tick the goods leaving in this shipment'}</b><small>Different orders can go in the same shipment.</small></div>
              <div className="row-actions">
                <button className="btn" onClick={() => toggle(shipIds, !allSelected)}>{allSelected ? 'Clear selection' : 'Select all (' + shipIds.length + ')'}</button>
                <button className="btn primary" disabled={!chosen.length || store.readOnly} onClick={() => setShipOpen(true)}>Create shipment ({chosen.length}) →</button>
              </div>
            </div>
            <div className="ship-table">
              <div className="ship-row ship-head"><span /><span>{shipSort.by('order', 'Order')}</span><span>{shipSort.by('ref', 'Reference')}</span><span className="num">{shipSort.by('units', 'Units')}</span><span>{shipSort.by('date', 'Ready date')}</span><span>{shipSort.by('status', 'Status')}</span><span /></div>
              {(() => {
                const soonLimit = addDaysIso(today(), SOON_DAYS);
                const soon = shipShown.filter(({ plan }) => plan.planned_ready_date <= soonLimit);
                const later = shipShown.filter(({ plan }) => plan.planned_ready_date > soonLimit);
                if (!sectioned) return shipShown.map((item) => <ShipRow key={item.plan.id} item={item} checked={selected.has(item.plan.id)} onToggle={(on) => toggle([item.plan.id], on)} />);
                const row = (item: ShipItem) => <ShipRow key={item.plan.id} item={item} checked={selected.has(item.plan.id)} onToggle={(on) => toggle([item.plan.id], on)} />;
                return (
                  <>
                    <div className="ship-section">{`Due now · ready date in the next ${SOON_DAYS} days or already passed`}<b>{soon.length}</b></div>
                    {soon.length ? soon.map(row) : <div className="ship-section-empty">{`Nothing due in the next ${SOON_DAYS} days.`}</div>}
                    {later.length > 0 && <div className="ship-section later">{'Later · ready ahead of time? You can ship it early too'}<b>{later.length}</b></div>}
                    {later.map(row)}
                  </>
                );
              })()}
            </div>
          </>
        )
      ) : groups.length === 0 ? (
        <div className="production-empty"><span>✓</span><b>{view === 'plan' ? 'Every article has a date. Go to “2 · Ship goods” when goods are ready.' : 'Nothing found.'}</b></div>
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
                  <span className={'order-conf ' + (hasConf(group.doc_num) ? 'ok' : 'warn')}>{hasConf(group.doc_num) ? '✓ Confirmation uploaded' : 'Confirmation missing'}</span>
                  <span className={'order-status ' + (missing ? 'warn' : 'ok')}>{missing ? missing + ' awaiting confirmation' + (partial ? ' · ' + partial + ' partial' : '') : '✓ Fully planned'}</span>
                </button>
                {open && (
                  <div className="production-order-body">
                    <div className="order-secondary">
                      <OrderConfirm key={group.doc_num + ':' + group.lines.filter((state) => state.remaining > 0).length} states={group.lines} />
                      <OrderDocs poNumber={group.doc_num} />
                    </div>
                    {view === 'plan' && <div className="pl-head"><span>Reference</span><span className="num">Quantity</span><span>TECASA needs it</span><span>Unit price</span><span className="num">To confirm</span><span>Ready date</span><span /></div>}
                    {group.lines.map((state) => <PlanLine key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} />)}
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

/** One confirmed batch waiting to ship. Late batches can get a new date. */
function ShipRow({ item, checked, onToggle }: { item: ShipItem; checked: boolean; onToggle: (on: boolean) => void }) {
  const store = useStore();
  const toast = useToast();
  const { state, plan } = item;
  const pending = store.dateRequests.find((request) => request.plan_id === plan.id && request.status === 'pending');
  const late = plan.planned_ready_date < today();
  const days = daysBetween(today(), plan.planned_ready_date);
  const changeDate = async () => {
    const next = prompt('Enter the new ready date (YYYY-MM-DD):', today());
    if (!next || next === plan.planned_ready_date) return;
    if (next < today()) return toast('Choose today or a future date.', 'error');
    const result = await store.requestPlanDateChange(plan, next);
    toast(result.ok ? (needsApproval(state.line.due_date, next) ? 'New date sent. TECASA will approve or reject it.' : 'Date changed.') : result.error, result.ok ? 'ok' : 'error');
  };
  return (
    <label className={'ship-row ' + (checked ? 'selected' : '') + (late ? ' late' : '')}>
      <input type="checkbox" checked={checked} disabled={store.readOnly} onChange={(e) => onToggle(e.target.checked)} />
      <span>{plan.sap_po_number ?? state.line.doc_num}</span>
      <span className="ship-ref"><b title={state.line.description ?? ''}><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b><DrawingEdition value={state.line.drawing_edition} /></span>
      <span className="num"><b>{fmt(plan.planned_quantity)}</b></span>
      <span><b className={late ? 'st-bad' : ''}>{fmtDate(plan.planned_ready_date)}</b></span>
      <span>{pending
        ? <span className="badge warn">{pending.kind === 'initial' ? 'Waiting for TECASA' : 'New date requested: ' + fmtDate(pending.requested_date)}</span>
        : late ? <span className="badge bad">Date passed</span> : <span className={'badge ' + (days <= SOON_DAYS ? 'warn' : 'ok')}>{days === 0 ? 'Due today' : `In ${days} ${days === 1 ? 'day' : 'days'}`}</span>}</span>
      <span>{!store.readOnly && !pending && <button className={'mini-link' + (late ? ' strong' : '')} onClick={(e) => { e.preventDefault(); changeDate(); }}>{late ? 'Not ready? New date' : 'Change date'}</button>}</span>
    </label>
  );
}

/** Confirm every article of the order still without a date, with one ready date. */
function OrderConfirm({ states }: { states: LineState[] }) {
  const store = useStore();
  const toast = useToast();
  const todo = states.filter((state) => state.remaining > 0);
  const dues = todo.map((state) => state.line.due_date).filter(Boolean) as string[];
  const latestDue = dues.sort().at(-1) ?? '';
  const sameDue = new Set(dues).size <= 1;
  const [date, setDate] = useState(latestDue && latestDue >= today() ? latestDue : '');
  if (!todo.length || store.readOnly) return <span />;
  const late = todo.filter((state) => needsApproval(state.line.due_date, date)).length;
  const confirmAll = async (items: { line: PoLine; date: string; quantity: number }[]) => {
    const result = await store.setDates(items);
    const waiting = items.filter((item) => needsApproval(item.line.due_date, item.date)).length;
    if (result.failed) return toast(`${result.saved} confirmed, ${result.failed} could not be saved.`, 'error');
    toast(waiting ? `${result.saved} confirmed. ${waiting} more than ${AUTO_ACCEPT_DAYS} days after TECASA's date: sent to TECASA for approval.` : `${result.saved} ${result.saved === 1 ? 'article' : 'articles'} confirmed.`, 'ok');
  };
  return (
    <div className="order-confirm">
      <span className="order-confirm-label"><b>Confirm the whole order</b><small>{`${todo.length} ${todo.length === 1 ? 'article' : 'articles'} without a date · one date for all. Different date for one article? Change it on its line.`}</small></span>
      <input type="date" className="pl-date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Ready date for the whole order" />
      <ActionButton className="btn primary" busyText="Saving…" disabled={!date} onClick={async () => {
        if (date < today()) return toast('The ready date cannot be in the past.', 'error');
        await confirmAll(todo.map((state) => ({ line: state.line, date, quantity: state.remaining })));
      }}>{`✓ Confirm ${todo.length} ${todo.length === 1 ? 'article' : 'articles'}`}</ActionButton>
      {!sameDue && dues.every((due) => due >= today()) && (
        <ActionButton className="btn" busyText="Saving…" onClick={() => confirmAll(todo.map((state) => ({ line: state.line, date: state.line.due_date!, quantity: state.remaining })))}>Accept TECASA's dates</ActionButton>
      )}
      {date && late > 0 && <small className="st-warn order-confirm-note">{`${late} more than ${AUTO_ACCEPT_DAYS} days after TECASA's date → TECASA must approve`}</small>}
    </div>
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
    toast(needsApproval(state.line.due_date, date) ? `More than ${AUTO_ACCEPT_DAYS} days after TECASA's date: sent to TECASA for approval.` : 'Date confirmed.', 'ok');
    setDate(overdue ? '' : state.line.due_date ?? '');
  };
  const changeDate = async (plan: Plan) => {
    const next = prompt('Enter the new ready date (YYYY-MM-DD):', plan.planned_ready_date);
    if (!next || next === plan.planned_ready_date) return;
    if (next < today()) return toast('Choose today or a future date.', 'error');
    const result = await store.requestPlanDateChange(plan, next);
    toast(result.ok ? (needsApproval(state.line.due_date, next) ? 'Date change sent. TECASA will approve or reject it.' : 'Date changed.') : result.error, result.ok ? 'ok' : 'error');
  };
  const remove = async (plan: Plan) => {
    if (!confirm('Remove this production date?')) return;
    const result = await store.deletePlan(plan.id);
    toast(result.ok ? 'Date removed.' : result.error, result.ok ? 'ok' : 'error');
  };

  return (
    <div className={'pl-row ' + (state.pastDue ? 'late' : '') + (done ? ' done' : '')}>
      <div className="pl-ref">
        <b title={state.line.description ?? ''}><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b>
        <DrawingEdition value={state.line.drawing_edition} />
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
            <ActionButton className={'btn ' + (needsApproval(state.line.due_date, date) ? 'warn-btn' : 'primary')} busyText="…" disabled={!date || store.readOnly} onClick={save}>
              {accepting ? 'Accept' : needsApproval(state.line.due_date, date) ? 'Propose date' : 'Confirm'}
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
            const label = pendingRequest ? (pendingRequest.kind === 'initial' ? 'waiting for TECASA approval' : `change requested → ${fmtDate(pendingRequest.requested_date)}`) : rejected ? `TECASA did not accept ${fmtDate(rejected.requested_date)}` : plan.status === 'planned' || plan.status === 'ready' ? (plan.planned_ready_date < today() ? 'date passed · not shipped' : 'confirmed') : 'in shipment';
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
