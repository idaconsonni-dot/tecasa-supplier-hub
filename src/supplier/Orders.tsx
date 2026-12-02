
import { useEffect, useMemo, useState } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import type { Plan, PoLine } from '../types';
import { ActionButton, Search, useToast } from '../ui';
import { AUTO_ACCEPT_DAYS, daysBetween, fmt, fmtDate, lineKey, matches, needsApproval, today } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { OrderNotes } from '../OrderNotes';
import { ShipmentPicker } from './PrepareShipment';
import { ReferenceLink } from '../ReferenceLink';
import { DrawingEdition } from '../DrawingEdition';
import { RejectedNotice, isRejected } from '../RejectedNotice';
import { SortSelect, useSort } from '../sort';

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
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const [filter, setFilter] = useState<'pending' | 'done'>(() => {
    const wanted = sessionStorage.getItem('orders-view');
    sessionStorage.removeItem('orders-view');
    return wanted === 'done' ? 'done' : 'pending';
  });
  // Si venimos de Inicio, se abre solo ese pedido, o solo los de la tarjeta pulsada
  const asked = (() => {
    const v = sessionStorage.getItem('orders-open');
    sessionStorage.removeItem('orders-open');
    return v ? Number(v) : null;
  })();
  const askedFocus = (() => {
    const v = sessionStorage.getItem('orders-focus');
    sessionStorage.removeItem('orders-focus');
    if (!v) return null;
    try {
      const parsed = JSON.parse(v) as { label: string; orders: number[] };
      return parsed.orders?.length ? parsed : null;
    } catch { return null; }
  })();
  const [query, setQuery] = useState(asked ? String(asked) : '');
  const [openOrder, setOpenOrder] = useState<number | null>(asked ?? (askedFocus?.orders.length === 1 ? askedFocus.orders[0] : null));
  const [focus, setFocus] = useState(askedFocus);
  const [shipOpen, setShipOpen] = useState(false);

  const shown = states.filter((state) => matches(query, state.line.doc_num, state.line.item_code, state.line.description));
  const hasConf = (doc: number) => store.confirmations.some((c) => c.sap_po_number === doc);
  const needsDate = (g: { lines: LineState[] }) => g.lines.filter((state) => state.remaining > 0).length;
  const readyCount = (g: { lines: LineState[] }) => g.lines.reduce((n, state) => n + dueToShip(state).length, 0);
  const makingCount = (g: { lines: LineState[] }) => g.lines.reduce((n, state) => n + (shippable(state).length - dueToShip(state).length), 0);

  /** Finalizado: todos sus artículos tienen fecha y han salido en un envío. */
  const finished = (g: { lines: LineState[] }) => g.lines.length > 0 && g.lines.every(isSent);
  const grouped = groupByPo(shown)
    .filter((g) => (filter === 'done') === finished(g))
    .filter((g) => !focus || focus.orders.includes(g.doc_num));
  const groupSort = useSort(grouped, {
    due: (g) => g.first,
    orderDate: (g) => g.lines[0]?.line.order_date,
    order: (g) => g.doc_num,
    missing: (g) => -needsDate(g),
    conf: (g) => (hasConf(g.doc_num) ? 1 : 0),
  }, { key: 'orderDate', dir: -1 });
  const groups = groupSort.sorted;

  const readyToShip = states.flatMap(dueToShip).filter((plan) => !store.dateRequests.some((r) => r.plan_id === plan.id && r.status === 'pending'));

  const allGroups = groupByPo(states);
  const doneOrders = allGroups.filter((g) => g.lines.length > 0 && g.lines.every(isSent)).length;
  const pendingOrders = allGroups.length - doneOrders;

  return (
    <div className="production-page">
      {store.prices.filter(isRejected).length > 0 && (
        <a className="rejected-banner" href="#/prices">
          ✕ TECASA did not accept {store.prices.filter(isRejected).length} of your prices. Please check them and propose a new price →
        </a>
      )}

      <div className="production-toolbar">
        <div className="seg production-tabs">
          <button className={filter === 'pending' ? 'active' : ''} onClick={() => setFilter('pending')}>Open orders <b>{pendingOrders}</b></button>
          <button className={filter === 'done' ? 'active' : ''} onClick={() => setFilter('done')}>Finished <b>{doneOrders}</b></button>
        </div>
        <div className="row-actions">
          {!store.readOnly && (
            <button className={'btn ' + (readyToShip.length > 0 ? 'primary' : '')} onClick={() => setShipOpen(true)}>
              {readyToShip.length > 0 ? `Create shipment · ${readyToShip.length} ready →` : '+ New shipment'}
            </button>
          )}
          <Search value={query} onChange={setQuery} placeholder="Search order or reference" />
          <SortSelect sort={groupSort.sort} onChange={groupSort.setSort} options={[['orderDate', 'Order date'], ['due', 'TECASA requested date'], ['order', 'Order number'], ['missing', 'Most to confirm'], ['conf', 'Confirmation missing first']]} />
        </div>
      </div>


      {focus && (
        <div className="focus-bar">
          <b>{focus.label}</b>
          <span>{`${focus.orders.length} ${focus.orders.length === 1 ? 'order' : 'orders'}`}</span>
          <button className="mini-link" onClick={() => setFocus(null)}>Show all orders</button>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="production-empty"><span>✓</span><b>{query ? 'Nothing found.' : filter === 'done' ? 'No finished orders yet.' : 'No open orders. Everything has shipped.'}</b></div>
      ) : (
        <div className="order-card-list">
          {groups.map((group) => {
            // Todos plegados salvo el que se abra a propósito, o el que llegue pedido desde Inicio
            const open = openOrder === group.doc_num;
            const missing = needsDate(group);
            const ready = readyCount(group);
            const making = makingCount(group);
            return (
              <section className={'production-order ' + (open ? 'open' : '')} key={group.doc_num}>
                <button className="production-order-head" onClick={() => setOpenOrder(open ? -1 : group.doc_num)}>
                  <span className="order-chevron">{open ? '▾' : '▸'}</span>
                  <span className="order-main"><b>Order {group.doc_num}</b><small>{group.lines.length} {group.lines.length === 1 ? 'article' : 'articles'} · {fmt(group.quantity)} units</small></span>
                  <span className="order-date"><small>Order date</small><b>{group.lines[0]?.line.order_date ? fmtDate(group.lines[0].line.order_date) : 'Pending SAP sync'}</b></span>
                  <span className="order-date"><small>TECASA requested date</small><b className={group.pastDue ? 'st-bad' : ''}>{fmtDate(group.first)}</b></span>
                  <span className={'order-conf ' + (hasConf(group.doc_num) ? 'ok' : isOld(group) ? 'muted' : 'warn')}>{hasConf(group.doc_num) ? '✓ Confirmation uploaded' : 'Confirmation missing'}</span>
                  <span className={'order-status ' + (missing ? 'warn' : ready ? 'info' : making ? 'making' : 'ok')}>
                    {missing
                      ? `${missing} ${missing === 1 ? 'article needs' : 'articles need'} a date`
                      : ready ? `${ready} ready to ship`
                      : making ? `${making} being made`
                      : '✓ Nothing to do'}
                  </span>
                </button>
                {open && (
                  <div className="production-order-body">
                    {!isOld(group) && group.lines.filter((state) => state.remaining > 0 && state.pastDue).length > 0 && (
                      <p className="order-past-note">{`${group.lines.filter((state) => state.remaining > 0 && state.pastDue).length} of these articles are past the date TECASA asked for — please enter the real ready date.`}</p>
                    )}
                    {isOld(group) && (
                      <p className="old-order-note">This order was placed more than {OLD_MONTHS} months ago. TECASA is checking whether the goods were already received — please ask before entering dates.</p>
                    )}
                    <div className="order-secondary">
                      <OrderConfirm key={group.doc_num + ':' + missing} states={group.lines} />
                      <OrderDocs poNumber={group.doc_num} />
                    </div>
                    {(() => {
                      const open_ = group.lines.filter((state) => !isSent(state));
                      const sent = group.lines.filter(isSent);
                      return (
                        <>
                          {open_.length > 0 && (
                            <>
                              <div className="ar-head">
                                <span>Reference</span><span className="num">Quantity</span><span>TECASA needs it</span><span>Unit price</span><span>{'Your ready date'}</span>
                              </div>
                              {open_.map((state) => (
                                <ArticleRow key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} />
                              ))}
                            </>
                          )}
                          {sent.length > 0 && (
                            <details className="sent-rows">
                              <summary>{`✓ ${sent.length} ${sent.length === 1 ? 'article is' : 'articles are'} already in a shipment · nothing to do`}</summary>
                              {sent.map((state) => (
                                <ArticleRow key={lineKey(state.line.doc_entry, state.line.line_num)} state={state} />
                              ))}
                            </details>
                          )}
                        </>
                      );
                    })()}
                    <OrderNotes poNumber={group.doc_num} />
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}


      {shipOpen && <ShipmentPicker onClose={() => setShipOpen(false)} onDone={() => { setShipOpen(false); window.location.hash = '/shipments'; }} />}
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
      <span className="order-confirm-label"><b>Confirm the whole order</b><small>{`${todo.length} ${todo.length === 1 ? 'article' : 'articles'} without a date · one date for all. Different date for one article? Change it on its line. Already made? Put the date it was ready, even if it has passed.`}</small></span>
      <input type="date" className="pl-date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Ready date for the whole order" />
      <ActionButton className="btn primary" busyText="Saving…" disabled={!date} onClick={async () => {
        await confirmAll(todo.map((state) => ({ line: state.line, date, quantity: state.remaining })));
      }}>{`✓ Confirm ${todo.length} ${todo.length === 1 ? 'article' : 'articles'}`}</ActionButton>
      {!sameDue && dues.every((due) => due >= today()) && (
        <ActionButton className="btn" busyText="Saving…" onClick={() => confirmAll(todo.map((state) => ({ line: state.line, date: state.line.due_date!, quantity: state.remaining })))}>Accept TECASA's dates</ActionButton>
      )}
      {date && late > 0 && <small className="st-warn order-confirm-note">{`${late} more than ${AUTO_ACCEPT_DAYS} days after TECASA's date → TECASA must approve`}</small>}
    </div>
  );
}

/** One article of the order: the date it still owes, then one line per confirmed batch. */
function ArticleRow({ state }: { state: LineState }) {
  const store = useStore();
  const toast = useToast();
  const overdue = Boolean(state.line.due_date && state.line.due_date < today());
  // La casilla nace vacía: una fecha prerrellenada con la nuestra parece confirmada y no lo está.
  const [date, setDate] = useState('');
  const [other, setOther] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [quantity, setQuantity] = useState(String(state.remaining));
  const done = state.remaining === 0;
  /** Una sola tanda que cubre todo el artículo: cabe en la columna, no hace falta línea aparte. */
  const one = done && state.batches.length === 1;
  const lastRejected = store.dateRequests
    .filter((request) => request.kind === 'initial' && request.status === 'rejected' && request.sap_doc_entry === state.line.doc_entry && request.sap_line_num === state.line.line_num)
    .sort((a, b) => (b.reviewed_at ?? '').localeCompare(a.reviewed_at ?? ''))[0];

  /** Guarda la fecha que pidió TECASA de un solo clic. */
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
    <div className={'ar-row ' + (state.pastDue ? 'late' : '') + (done ? ' done' : '')}>
      <div className="ar-main">
        <div className="pl-ref">
          <b title={state.line.description ?? ''}><ReferenceLink itemCode={state.line.item_code}>{state.line.item_code}</ReferenceLink></b>
          <DrawingEdition value={state.line.drawing_edition} />
          {!done && lastRejected && <span className="rejected-note compact">✕ TECASA did not accept {fmtDate(lastRejected.requested_date)} — please enter a new date</span>}
        </div>
        <div className="num"><b>{fmt(state.line.open_quantity)}</b></div>
        <div><b className={state.pastDue ? 'st-bad' : ''}>{fmtDate(state.line.due_date)}</b></div>
        <PriceCell line={state.line} />
        {done ? (
          one
            ? <BatchLine state={state} plan={state.batches[0]} inline />
            : state.batches.length > 1
              ? <div className="ar-ready"><span className="badge info">{`Split into ${state.batches.length} dates`}</span></div>
              : <div className="ar-done">{`✓ Date given for all ${fmt(state.line.open_quantity)} units`}</div>
        ) : (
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
        )}
      </div>
      {!one && state.batches.map((plan) => (
        <BatchLine key={plan.id} state={state} plan={plan} />
      ))}
    </div>
  );
}

/** A confirmed batch: tick it when the goods leave the factory. */
function BatchLine({ state, plan, inline = false }: { state: LineState; plan: Plan; inline?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const pending = store.dateRequests.find((request) => request.plan_id === plan.id && request.status === 'pending');
  const lastRequest = store.dateRequests.filter((request) => request.plan_id === plan.id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const rejected = lastRequest?.status === 'rejected' ? lastRequest : null;
  const changes = store.planChanges.filter((change) => change.plan_id === plan.id);
  const inShipment = plan.status !== 'planned' && plan.status !== 'ready';
  const late = plan.planned_ready_date < today();
  const days = daysBetween(today(), plan.planned_ready_date);
  const canEdit = !inShipment && !pending && !store.readOnly;

  const changeDate = async () => {
    const next = prompt('Enter the new ready date (YYYY-MM-DD):', plan.planned_ready_date);
    if (!next || next === plan.planned_ready_date) return;
    const result = await store.requestPlanDateChange(plan, next);
    toast(result.ok ? (needsApproval(state.line.due_date, next) ? 'New date sent. TECASA will approve or reject it.' : 'Date changed.') : result.error, result.ok ? 'ok' : 'error');
  };
  const remove = async () => {
    if (!confirm('Remove this ready date?')) return;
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
  const pending = listed?.change_status === 'pending';
  const sap = line.unit_price && line.unit_price > 0 ? { value: line.unit_price, currency: (line.currency === 'USD' ? 'USD' : 'EUR') as 'EUR' | 'USD' } : null;
  const listedValid = listed && listed.current_price !== null ? { value: listed.current_price, currency: listed.currency } : null;
  const shown = pending && listed!.current_price !== null ? { value: listed!.current_price, currency: listed!.currency } : sap ?? listedValid;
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
