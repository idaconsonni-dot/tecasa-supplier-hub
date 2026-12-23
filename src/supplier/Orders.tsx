
import { useEffect, useMemo, useState } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import type { Plan, PoLine } from '../types';
import { ActionButton, Search, useAsk, useToast } from '../ui';
import { AUTO_ACCEPT_DAYS, daysBetween, fmt, fmtDate, fmtShort, lineKey, matches, needsApproval, today } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { OrderNotes } from '../OrderNotes';
import { ShipmentPicker } from './PrepareShipment';
import { ReferenceLink } from '../ReferenceLink';
import { DrawingEdition } from '../DrawingEdition';
import { RejectedNotice, isRejected } from '../RejectedNotice';
import { StatusChip, daysLate, isShipped, lineStatus, orderStatus, statusLabel, statusRank, type LineStatus } from '../status';

/** A confirmed batch that is not in a shipment yet. */
const shippable = (state: LineState) => state.batches.filter((plan) => plan.status === 'planned' || plan.status === 'ready');
/** Really ready: the date has arrived, or Jiulong ticked it as ready. Anything else is still being made. */
const dueToShip = (state: LineState) => shippable(state).filter((plan) => plan.status === 'ready' || plan.planned_ready_date <= today());
/** Nothing left to do on this article: every unit has a date and every batch is already in a shipment. */
const isSent = (state: LineState) =>
  state.remaining === 0 && state.batches.length > 0 && state.batches.every((plan) => plan.status !== 'planned' && plan.status !== 'ready');
/** Orders placed long ago: TECASA is still checking whether they were already received. */
export const OLD_MONTHS = 3;
const oldCutoff = () => { const d = new Date(); d.setMonth(d.getMonth() - OLD_MONTHS); return d.toISOString().slice(0, 10); };
export const isOldOrder = (orderDate: string | null | undefined) => Boolean(orderDate && orderDate < oldCutoff());
const isOld = (g: { lines: LineState[] }) => isOldOrder(g.lines[0]?.line.order_date);

export function Orders() {
  const store = useStore();
  const states = useMemo(() => lineStates(store.poLines, store.plans, store.dateRequests), [store.poLines, store.plans, store.dateRequests]);
  const [initial] = useState(() => {
    const order = Number(sessionStorage.getItem('orders-open')) || null;
    const finished = sessionStorage.getItem('orders-view') === 'done';
    const raw = sessionStorage.getItem('orders-focus');
    let focus: { label: string; orders: number[] } | null = null;
    try { if (raw) focus = JSON.parse(raw); } catch { /* Invalid navigation state. */ }
    const tab = sessionStorage.getItem('orders-tab');
    return { order, finished, focus, tab };
  });
  useEffect(() => {
    for (const key of ['orders-open', 'orders-focus', 'orders-view', 'orders-tab']) sessionStorage.removeItem(key);
  }, []);
  const [filter, setFilter] = useState<LineStatus | 'all' | 'needs' | 'open'>((initial.tab as LineStatus | 'all' | 'needs' | 'open' | null) ?? (initial.finished ? 'shipped' : 'open'));
  const [query, setQuery] = useState('');
  const [openOrder, setOpenOrder] = useState(initial.order);
  const [focus, setFocus] = useState(initial.focus);
  const [shipOpen, setShipOpen] = useState(false);
  const rows = groupByPo(states).map((group) => {
    const status = orderStatus(group.lines);
    // Una línea ya enviada no dice nada de cómo va el pedido: solo cuenta lo abierto
    const abiertas = group.lines.filter((l) => !isShipped(l));
    const dates = (abiertas.length ? abiertas : group.lines).map(({ line, batches }) => {
      const planned = batches.map((p) => p.planned_ready_date).sort().at(-1) ?? null;
      return { item: line.item_code, due: line.due_date, planned, delay: daysLate(line.due_date, planned) };
    });
    const datesByDelay = [...dates].sort((a, b) => b.delay - a.delay);
    const representative = datesByDelay[0]?.delay > 0
      ? datesByDelay[0]
      : [...dates].sort((a, b) => String(a.due ?? '9999').localeCompare(String(b.due ?? '9999')))[0] ?? dates[0];
    return { group, status, date: representative };
  }).sort((a, b) => statusRank(a.status) - statusRank(b.status)
    || (b.date?.delay ?? 0) - (a.date?.delay ?? 0)
    || (a.group.first ?? '9999').localeCompare(b.group.first ?? '9999')
    || a.group.doc_num - b.group.doc_num);
  const matchesSearch = rows.filter(({ group }) => matches(query, group.doc_num,
    ...group.lines.flatMap(({ line }) => [line.item_code, line.description]))
    && (!focus || focus.orders.includes(group.doc_num)));
  const enPestana = (status: LineStatus, key: typeof filter) =>
    key === 'all' ? true : key === 'open' ? status !== 'shipped' : status === key;
  const visible = matchesSearch.filter(({ status }) => enPestana(status, filter));
  // Todas las líneas que siguen sin fecha, de todos los pedidos, para ponerlas de una sentada
  const noDateLines = states
    .filter((state) => state.remaining > 0 && matches(query, state.line.doc_num, state.line.item_code, state.line.description))
    .filter((state) => !focus || focus.orders.includes(state.line.doc_num))
    .sort((a, b) => String(a.line.due_date ?? '9999').localeCompare(String(b.line.due_date ?? '9999')) || a.line.doc_num - b.line.doc_num);
  const selected = rows.find(({ group }) => group.doc_num === openOrder);
  const readyToShip = states.flatMap(dueToShip).filter((plan) =>
    !store.dateRequests.some((r) => r.plan_id === plan.id && r.status === 'pending'));

  return (
    <div className="production-page">
      {store.prices.filter(isRejected).length > 0 && (
        <a className="rejected-banner" href="#/prices">
          ✕ TECASA did not accept {store.prices.filter(isRejected).length} of your prices. Please check them and propose a new price →
        </a>
      )}

      <div className="production-toolbar">
        {!selected && <div className="seg production-tabs">
          {(['open', 'late', 'nodate', 'off', 'shipped', 'all'] as const).map((key) => (
            <button key={key} aria-pressed={filter === key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
              {key === 'all' ? 'All' : key === 'open' ? 'Open orders' : statusLabel(key)} <b>{matchesSearch.filter((row) => enPestana(row.status, key)).length}</b>
            </button>
          ))}
          <button aria-pressed={filter === 'needs'} className={filter === 'needs' ? 'active' : ''} onClick={() => setFilter('needs')}>
            Needs a date <b>{noDateLines.length}</b>
          </button>
        </div>}
        <div className="row-actions">
          {!selected && !store.readOnly && (
            <button className={'btn ' + (readyToShip.length > 0 ? 'primary' : '')} onClick={() => setShipOpen(true)}>
              {readyToShip.length > 0 ? `Create shipment · ${readyToShip.length} ready →` : '+ New shipment'}
            </button>
          )}
          {!selected && <Search value={query} onChange={setQuery} placeholder="Search PO or item" />}
        </div>
      </div>


      {focus && (
        <div className="focus-bar">
          <b>{focus.label}</b>
          <span>{`${focus.orders.length} ${focus.orders.length === 1 ? 'order' : 'orders'}`}</span>
          <button className="mini-link" onClick={() => setFocus(null)}>Show all orders</button>
        </div>
      )}

      {!selected && filter === 'needs' ? (
        <div className="stack">
          {noDateLines.length === 0 ? (
            <div className="production-empty"><span>✓</span><b>Every article has a ready date.</b></div>
          ) : (
            <>
              <section className="production-order" style={{ padding: 16 }}>
                <OrderConfirm key={'all:' + noDateLines.length} states={noDateLines} />
              </section>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Order</th><th>Reference</th><th className="num">Open units</th><th>TECASA requested</th><th>Your ready date</th></tr></thead>
                  <tbody>{noDateLines.map((state) => (
                    <tr key={lineKey(state.line.doc_entry, state.line.line_num)}>
                      <td><b>{`PO ${state.line.doc_num}`}</b></td>
                      <td className="pl-ref">
                        <b><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b>
                        <DrawingEdition value={state.line.drawing_edition} />
                        <small className="block muted" title={state.line.description ?? ''}>{state.line.description}</small>
                      </td>
                      <td className="num">{fmt(state.remaining)}</td>
                      <td className={'fecha-col mono' + (state.pastDue ? ' st-bad' : '')}>{fmtDate(state.line.due_date)}</td>
                      <td><DateEntry state={state} /></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : !selected ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>PO</th><th>Order date</th><th>Items</th><th>Qty</th><th>Status</th><th>TECASA requested</th><th>Jiulong planned</th><th className="num">Late by</th><th scope="col">Open</th></tr></thead>
            <tbody>{visible.map(({ group, status, date }) => (
              <tr key={group.doc_num} className="clickable" onClick={() => setOpenOrder(group.doc_num)}>
                <td style={{ whiteSpace: 'nowrap' }}><b>PO {group.doc_num}</b></td>
                <td className="fecha-col mono">{fmtShort(group.lines[0]?.line.order_date)}</td>
                <td>
                  <span>{group.refs.length} {group.refs.length === 1 ? 'reference' : 'references'}</span>
                  {date?.delay ? <small className="block st-bad">{date.item} · {date.delay} {date.delay === 1 ? 'day' : 'days'} late</small> : null}
                </td>
                <td className="num">{fmt(group.quantity)}</td>
                <td><StatusChip status={status} /></td>
                <td className="fecha-col">{fmtDate(date?.due)}</td>
                <td className={'fecha-col' + (date?.delay ? ' st-bad' : '')}>{date?.planned ? fmtDate(date.planned) : 'No date'}</td>
                <td className="num">{date?.delay ? <b className="st-bad">{`${date.delay} d`}</b> : <span className="muted">—</span>}</td>
                <td><button className="mini-link" aria-label={`Open PO ${group.doc_num}`} onClick={(event) => {
                  event.stopPropagation();
                  setOpenOrder(group.doc_num);
                }}>→</button></td>
              </tr>
            ))}{visible.length === 0 && <tr><td colSpan={9}>No matching orders.</td></tr>}</tbody>
          </table>
        </div>
      ) : (() => {
        const { group, status } = selected;
        const confirmed = store.confirmations.some((confirmation) => confirmation.sap_po_number === group.doc_num);
        const missing = group.lines.filter((state) => state.remaining > 0).length;
        const sent = group.lines.filter(isSent);
        const open = group.lines.filter((state) => !isSent(state));
        const shipmentIds = new Set(group.lines.flatMap((state) => state.batches.map((batch) => batch.id)));
        const shipments = store.shipments.filter((shipment) => shipment.shipment_lines.some((line) =>
          shipmentIds.has(line.plan_line_id) || line.production_plan_lines?.sap_po_number === group.doc_num));
        return (
          <section aria-label={`Purchase order ${group.doc_num}`} style={{ display: 'grid', gap: 16 }}>
            <header className="production-order" style={{ padding: 20 }}>
              <button className="mini-link" onClick={() => setOpenOrder(null)}>← All orders</button>
              <div className="row-actions" style={{ margin: '8px 0' }}>
                <h2 style={{ margin: 0, fontFamily: 'var(--mono)' }}>PO {group.doc_num}</h2>
                <StatusChip status={status} />
              </div>
              <div>Ordered {fmtDate(group.lines[0]?.line.order_date)} · {group.lines.length} {group.lines.length === 1 ? 'line' : 'lines'} · {fmt(group.quantity)} open units</div>
            </header>
            {isOld(group) ? <p className="old-order-note">TECASA is checking whether this order was already received. Please check with TECASA before entering dates.</p>
              : !confirmed ? <div className="order-past-note">
                <b>Order confirmation required</b>
                <div style={{ marginTop: 6 }}><OrderDocs poNumber={group.doc_num} /></div>
              </div>
              : missing > 0 ? <p className="order-past-note">{missing} {missing === 1 ? 'line still needs' : 'lines still need'} a ready date.</p> : null}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 660px', minWidth: 0, display: 'grid', gap: 12 }}>
                <h3>Lines &amp; production dates</h3>
                {missing > 0 && !store.readOnly && <details className="production-order" style={{ padding: 12 }}>
                  <summary>Assign one ready date to {missing} {missing === 1 ? 'article' : 'articles'}</summary>
                  <OrderConfirm key={group.doc_num + ':' + missing} states={group.lines} />
                </details>}
                {open.map((state) => <ArticleRow key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} confirmed={confirmed} />)}
                {sent.length > 0 && <details className="production-order sent-rows">
                  <summary>{sent.length} {sent.length === 1 ? 'line' : 'lines'} already in a shipment</summary>
                  {sent.map((state) => <ArticleRow key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} confirmed={confirmed} />)}
                </details>}
                <div className="production-order"><OrderNotes poNumber={group.doc_num} /></div>
              </div>
              <aside style={{ flex: '0 0 320px', maxWidth: 320, display: 'grid', gap: 12 }}>
                {(confirmed || isOld(group)) && <section className="production-order" style={{ padding: 16 }}>
                  <h3>Documents</h3>
                  <OrderDocs poNumber={group.doc_num} />
                </section>}
                <section className="production-order" style={{ padding: 16 }}>
                  <h3>Linked shipments</h3>
                  {shipments.length ? <ul>{shipments.map((shipment) => <li key={shipment.id}>
                    <b>{shipment.shipment_number}</b> · ETD {fmtDate(shipment.estimated_departure_date)} · ETA {fmtDate(shipment.estimated_arrival_date)}
                  </li>)}</ul> : <p>No shipments linked yet.</p>}
                  {shipments.length > 0 && <a className="mini-link" href="#/shipments">Open shipments →</a>}
                </section>
              </aside>
            </div>
          </section>
        );
      })()}

      {shipOpen && <ShipmentPicker onClose={() => setShipOpen(false)} onDone={() => { setShipOpen(false); window.location.hash = '/shipments'; }} />}
    </div>
  );
}


/** Poner la fecha de un artículo: aceptar la que pide TECASA, dar otra, o repartir la cantidad. */
export function DateEntry({ state }: { state: LineState }) {
  const store = useStore();
  const toast = useToast();
  const overdue = Boolean(state.line.due_date && state.line.due_date < today());
  // La casilla nace vacía: una fecha ya puesta parece confirmada sin estarlo.
  const [date, setDate] = useState('');
  const [other, setOther] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [quantity, setQuantity] = useState(String(state.remaining));

  const saveOn = async (when: string) => {
    const result = await store.savePlan(state.line, state.remaining, when);
    toast(result.ok ? 'Date confirmed.' : result.error, result.ok ? 'ok' : 'error');
  };

  const save = async () => {
    const qty = splitting ? Number(quantity) : state.remaining;
    if (!(qty > 0 && qty <= state.remaining)) return toast('Enter a quantity between 1 and ' + fmt(state.remaining) + '.', 'error');
    if (!date) return toast('Choose the ready date.', 'error');
    const result = await store.savePlan(state.line, qty, date);
    if (!result.ok) return toast(result.error, 'error');
    toast(needsApproval(state.line.due_date, date) ? `More than ${AUTO_ACCEPT_DAYS} days after TECASA's date: sent to TECASA for approval.` : date < today() ? 'Saved: it was ready on ' + fmtDate(date) + '.' : 'Date confirmed.', 'ok');
    setDate('');
    setSplitting(false);
    setOther(false);
  };

  return (
          <div className="ar-ready">
            {other ? (
              <>
                <div className="ar-date">
                  <input className="pl-date changed" type="date" value={date} autoFocus onChange={(e) => setDate(e.target.value)} aria-label="Ready date" />
                  {splitting && <input className="pl-qty" type="number" min="1" max={state.remaining} value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-label="Quantity for this date" />}
                </div>
                <div className="ar-choice">
                  <ActionButton className={'btn sm ' + (needsApproval(state.line.due_date, date) ? 'warn-btn' : 'primary')} busyText="…" disabled={!date || store.readOnly} onClick={save}>
                    {needsApproval(state.line.due_date, date) ? 'Propose date' : date && date < today() ? 'It was ready' : 'Confirm'}
                  </ActionButton>
                  <button className="mini-link quiet" onClick={() => { setOther(false); setDate(''); setSplitting(false); }}>Cancel</button>
                </div>
                {!splitting && state.remaining > 1 && !store.readOnly && (
                  <button className="mini-link quiet" onClick={() => setSplitting(true)}>Only part of this quantity</button>
                )}
              </>
            ) : (
              <>
                <span className="badge warn">No date yet</span>
                <div className="ar-choice">
                  {state.line.due_date && !overdue && (
                    <ActionButton className="btn sm" busyText="…" disabled={store.readOnly} onClick={() => { setDate(state.line.due_date!); return saveOn(state.line.due_date!); }}>
                      {`Accept ${fmtDate(state.line.due_date)}`}
                    </ActionButton>
                  )}
                  <button className="mini-link" disabled={store.readOnly} onClick={() => setOther(true)}>Another date</button>
                </div>
              </>
            )}
          </div>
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
      <span className="order-confirm-label"><b>Set a shared ready date</b><small>{`${todo.length} ${todo.length === 1 ? 'article' : 'articles'} without a date · one date for all. Different date for one article? Change it on its line. Already made? Put the date it was ready, even if it has passed.`}</small></span>
      <input type="date" className="pl-date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Ready date for the whole order" />
      <ActionButton className="btn primary" busyText="Saving…" disabled={!date} onClick={async () => {
        await confirmAll(todo.map((state) => ({ line: state.line, date, quantity: state.remaining })));
      }}>{`✓ Set date for ${todo.length} ${todo.length === 1 ? 'article' : 'articles'}`}</ActionButton>
      {!sameDue && dues.every((due) => due >= today()) && (
        <ActionButton className="btn" busyText="Saving…" onClick={() => confirmAll(todo.map((state) => ({ line: state.line, date: state.line.due_date!, quantity: state.remaining })))}>Accept TECASA's dates</ActionButton>
      )}
      {date && late > 0 && <small className="st-warn order-confirm-note">{`${late} more than ${AUTO_ACCEPT_DAYS} days after TECASA's date → TECASA must approve`}</small>}
    </div>
  );
}

/** One article of the order: the date it still owes, then one line per confirmed batch. */
function ArticleRow({ state }: { state: LineState; confirmed?: boolean }) {
  const store = useStore();
  const done = state.remaining === 0;
  /** Una sola tanda que cubre todo el artículo: cabe en la columna, no hace falta línea aparte. */
  const one = done && state.batches.length === 1;
  const plannedDate = state.batches.map((batch) => batch.planned_ready_date).sort().at(-1) ?? null;
  const delay = daysLate(state.line.due_date, plannedDate);
  const lastRejected = store.dateRequests
    .filter((request) => request.kind === 'initial' && request.status === 'rejected' && request.sap_doc_entry === state.line.doc_entry && request.sap_line_num === state.line.line_num)
    .sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? ''))[0];

  const shipments = state.batches.filter((plan) => plan.status !== 'planned' && plan.status !== 'ready');

  return (
    <article className={'oline ' + (state.pastDue ? 'late' : '') + (done ? ' done' : '')}>
      <div className="oline-top">
        <span className="side-eyebrow">{`${fmt(state.line.open_quantity)} open units`}</span>
        <StatusChip status={lineStatus(state)} />
      </div>
      <div className="oline-ref">
        <b><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b>
        <DrawingEdition value={state.line.drawing_edition} />
        {state.line.description && <small title={state.line.description}>{state.line.description}</small>}
      </div>
      {!done && lastRejected && <p className="rejected-note compact">TECASA did not accept {fmtDate(lastRejected.requested_date)}. Enter a new date.</p>}


      <div className="oline-foot">
        <span><small>TECASA requested</small><b className={state.pastDue ? 'st-bad' : ''}>{fmtDate(state.line.due_date)}</b></span>
        <span><small>Your ready date</small><b className={delay > 0 ? 'st-bad' : ''}>{plannedDate ? fmtDate(plannedDate) : 'No date yet'}{delay > 0 ? ` (+${delay} d)` : ''}</b></span>
        <span><small>Unit price</small><PriceCell line={state.line} /></span>
        <span><small>Shipments</small><b>{shipments.length ? `${shipments.length} booked` : 'Not booked yet'}</b></span>
      </div>

      <div className="oline-act">
        {done ? (
          one
            ? <BatchLine state={state} plan={state.batches[0]} inline />
            : state.batches.length > 1
              ? <span className="badge info">{`Split into ${state.batches.length} dates`}</span>
              : <span className="ar-done">{`✓ Date given for all ${fmt(state.line.open_quantity)} units`}</span>
        ) : (
          <DateEntry state={state} />
        )}
      </div>
      {!one && state.batches.length > 0 && (
        <div className="oline-batches">
          {state.batches.map((plan) => <BatchLine key={plan.id} state={state} plan={plan} />)}
        </div>
      )}
    </article>
  );
}

/** A confirmed batch: tick it when the goods leave the factory. */
function BatchLine({ state, plan, inline = false }: { state: LineState; plan: Plan; inline?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const ask = useAsk();
  const pending = store.dateRequests.find((request) => request.plan_id === plan.id && request.status === 'pending');
  const lastRequest = store.dateRequests.filter((request) => request.plan_id === plan.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const rejected = lastRequest?.status === 'rejected' ? lastRequest : null;
  const changes = store.planChanges.filter((change) => change.plan_id === plan.id);
  const inShipment = plan.status !== 'planned' && plan.status !== 'ready';
  const late = plan.planned_ready_date < today();
  const days = daysBetween(today(), plan.planned_ready_date);
  const canEdit = !inShipment && !pending && !store.readOnly;

  const changeDate = async () => {
    const next = await ask({
      title: 'Change the ready date',
      input: { label: 'New ready date', type: 'date', value: plan.planned_ready_date },
      confirmText: 'Send date',
      cancelText: 'Cancel',
    });
    if (typeof next !== 'string' || !next || next === plan.planned_ready_date) return;
    const result = await store.requestPlanDateChange(plan, next);
    toast(result.ok ? (needsApproval(state.line.due_date, next) ? 'New date sent. TECASA will approve or reject it.' : 'Date changed.') : result.error, result.ok ? 'ok' : 'error');
  };
  const remove = async () => {
    if (!(await ask({ title: 'Remove this ready date?', message: 'The item goes back to the list of items without a date.', confirmText: 'Remove', cancelText: 'Keep it', danger: true }))) return;
    const result = await store.deletePlan(plan.id);
    toast(result.ok ? 'Date removed.' : result.error, result.ok ? 'ok' : 'error');
  };

  const status = pending
    ? <span className="badge warn">{pending.kind === 'initial' ? 'Waiting for TECASA' : `New date asked: ${fmtDate(pending.requested_date)}`}</span>
    : rejected ? <span className="badge bad">TECASA did not accept {fmtDate(rejected.requested_date)}</span>
    : inShipment ? <span className="badge info">In a shipment</span>
    : late ? <span className="badge bad">Date passed</span>
    : <span className="badge ok">{days === 0 ? 'Ready today' : `Ready in ${days} ${days === 1 ? 'day' : 'days'}`}</span>;

  if (inline)
    return (
      <div className="ar-ready">
        <span className="ar-ready-date">
          <b className={late && !inShipment ? 'st-bad' : ''}>{fmtDate(plan.planned_ready_date)}</b>
          {changes.length > 0 && <span className="pl-hist" title={changes.map((c) => `${fmtDate(c.old_ready_date)} → ${fmtDate(c.new_ready_date)} (${c.changed_by_name || 'System'})`).join('\n')}>↻{changes.length}</span>}
        </span>
        {status}
        {canEdit && (
          <span className="ar-choice">
            <button className={'mini-link' + (late ? ' strong' : '')} onClick={changeDate}>{late ? 'Not ready? New date' : 'Change date'}</button>
            <button className="mini-link quiet" onClick={remove}>Remove</button>
          </span>
        )}
      </div>
    );

  return (
    <div className={'ar-batch ' + (inShipment ? 'shipped' : '') + (late && !inShipment ? ' late' : '')}>
      <span className="ar-tick-placeholder">{inShipment ? '✓' : '·'}</span>
      <span className="ar-batch-text">
        <b>{`${fmt(plan.planned_quantity)} units ready`}</b> <b className={late && !inShipment ? 'st-bad' : ''}>{fmtDate(plan.planned_ready_date)}</b>
        {changes.length > 0 && <span className="pl-hist" title={changes.map((c) => `${fmtDate(c.old_ready_date)} → ${fmtDate(c.new_ready_date)} (${c.changed_by_name || 'System'})`).join('\n')}>↻{changes.length}</span>}
      </span>
      {status}
      <span className="ar-batch-actions">
        {canEdit && <>
          <button className={'mini-link' + (late ? ' strong' : '')} onClick={changeDate}>{late ? 'Not ready? New date' : 'Change date'}</button>
          <button className="mini-link quiet" onClick={remove}>Remove</button>
        </>}
      </span>
      <span className="ar-tick-hint">{inShipment ? 'Shipped' : canEdit ? 'Ready to ship' : ''}</span>
    </div>
  );
}
/** Unit price for the article: SAP order price if set, otherwise the price list.
 *  Saving goes to the price list with the same approval flow as the Prices tab. */
function PriceCell({ line }: { line: PoLine }) {
  const store = useStore();
  const toast = useToast();
  const listed = store.prices.find((p) => p.item_code === line.item_code);
  const pending = listed?.proposed_price != null;
  const sap = line.unit_price && line.unit_price > 0 ? { value: line.unit_price, currency: (line.currency === 'USD' ? 'USD' : 'EUR') as 'EUR' | 'USD' } : null;
  const listedValid = listed && listed.current_price !== null ? { value: listed.current_price, currency: listed.currency } : null;
  const shown = listedValid ?? sap;
  const initial = shown ? String(shown.value) : '';
  const [value, setValue] = useState(initial);
  const [cur, setCur] = useState<'EUR' | 'USD'>(shown?.currency ?? 'EUR');
  useEffect(() => { setValue(initial); setCur(shown?.currency ?? 'EUR'); }, [initial, shown?.currency]);
  const [editing, setEditing] = useState(false);
  const dirty = value !== initial || cur !== (shown?.currency ?? 'EUR');
  const save = async () => {
    const n = Number(value);
    if (value === '' || !Number.isFinite(n) || n < 0) return toast('Enter a valid price.', 'error');
    const r = await store.savePrice(line.item_code, n, cur);
    toast(r.ok ? 'Price sent to TECASA for approval. It is also updated in your price list.' : r.error, r.ok ? 'ok' : 'error');
    if (r.ok) setEditing(false);
  };
  const source = pending ? 'Waiting for TECASA' : sap ? 'SAP order price' : listedValid ? 'Price list' : 'No price yet';
  if (!editing) {
    return (
      <div className="pl-price">
        <span className="pl-price-read">
          {shown ? <b>{shown.value} {shown.currency}</b> : <b className="st-bad">—</b>}
          {!store.readOnly && <button className={'mini-link' + (shown ? '' : ' needed')} onClick={() => setEditing(true)}>{shown ? 'Change' : 'Add price'}</button>}
        </span>
        {listed && isRejected(listed) && <RejectedNotice price={listed} compact />}
        <small className={pending ? 'st-warn' : shown ? 'muted' : 'st-bad'}>{shown ? source : 'No price yet'}</small>
      </div>
    );
  }
  return (
    <div className="pl-price">
      <div className="pl-price-edit">
        <input type="number" min={0} step="0.0001" value={value} placeholder="—" autoFocus onChange={(e) => setValue(e.target.value)} aria-label="Unit price" />
        <select value={cur} onChange={(e) => setCur(e.target.value as 'EUR' | 'USD')}><option>EUR</option><option>USD</option></select>
        {dirty
          ? <ActionButton className="btn sm primary" busyText="…" onClick={save}>Save</ActionButton>
          : <button className="mini-link" onClick={() => setEditing(false)}>Cancel</button>}
      </div>
      {listed && isRejected(listed) && <RejectedNotice price={listed} compact />}
      <small className={pending ? 'st-warn' : 'muted'}>{source}</small>
    </div>
  );
}
