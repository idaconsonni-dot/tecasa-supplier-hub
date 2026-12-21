import { useMemo } from 'react';
import { groupByPo, isOpenShipment, lineStates, supplierDocsDone, type LineState } from '../calc';
import { isRejected } from '../RejectedNotice';
import { useStore } from '../store';
import { StatusBand, countOrders } from '../status';
import { fmt, fmtDate, lineKey, today } from '../utils';
import { firmaDe, separarQuitados } from '../todos';
import { ActionButton, useToast } from '../ui';

const DAY = 86400000;
const daysFrom = (from: string, to: string) => Math.round((new Date(to + 'T12:00:00Z').getTime() - new Date(from + 'T12:00:00Z').getTime()) / DAY);
const inDays = (d: number) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : d === -1 ? 'yesterday' : d > 0 ? `in ${d} days` : `${-d} days ago`);

type Tag = 'CONFIRM ORDER' | 'DATE CHANGE' | 'PRODUCTION DATE' | 'LATE' | 'SHIPMENT' | 'PRICE';
interface Item { key: string; firma?: string; tag: Tag; tone: 'bad' | 'warn' | 'info'; ref: string; title: string; text: string; when?: string | null; act: () => void }

/** Supplier start page: everything TECASA is waiting on, most urgent first. */
export function Home({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const toast = useToast();
  const t = today();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const orders = groupByPo(states);
  const confirmed = (docNum: number) => store.confirmations.some((c) => c.sap_po_number === docNum);
  const counts = countOrders(orders);

  const openOne = (docNum: number) => () => { sessionStorage.setItem('orders-open', String(docNum)); go('orders'); };
  const focus = (label: string, docNums: number[]) => () => {
    sessionStorage.setItem('orders-focus', JSON.stringify({ label, orders: [...new Set(docNums)] }));
    go('orders');
  };

  const items: Item[] = [];

  // 1. Orders with no confirmation uploaded yet
  orders.filter((g) => !confirmed(g.doc_num)).forEach((g) => {
    items.push({
      key: 'c' + g.doc_num, firma: `${g.lines.length}:${g.quantity}`, tag: 'CONFIRM ORDER', tone: 'warn', ref: `PO ${g.doc_num}`, when: g.first,
      title: `Confirm order ${g.doc_num}`,
      text: `${g.lines.length} line${g.lines.length === 1 ? '' : 's'} · ${fmt(g.quantity)} units · upload your order confirmation`,
      act: openOne(g.doc_num),
    });
  });

  // 2. Dates TECASA did not accept: a new plan is needed
  const lastRejected = new Map<string, string>();
  store.dateRequests
    .filter((r) => r.kind === 'initial' && r.status === 'rejected' && r.sap_doc_entry != null)
    .forEach((r) => lastRejected.set(lineKey(r.sap_doc_entry!, r.sap_line_num!), r.requested_date));
  states.filter((s) => s.remaining > 0 && lastRejected.has(lineKey(s.line.doc_entry, s.line.line_num))).forEach((s) => {
    items.push({
      key: 'r' + lineKey(s.line.doc_entry, s.line.line_num), firma: String(lastRejected.get(lineKey(s.line.doc_entry, s.line.line_num))), tag: 'DATE CHANGE', tone: 'bad',
      ref: `PO ${s.line.doc_num} · ${s.line.item_code}`, when: s.line.due_date,
      title: `TECASA did not accept ${fmtDate(lastRejected.get(lineKey(s.line.doc_entry, s.line.line_num)))} — send a new plan`,
      text: `${fmt(s.remaining)} units requested for ${fmtDate(s.line.due_date)}`,
      act: openOne(s.line.doc_num),
    });
  });

  // 3. Batches that were due to be ready and have not shipped
  states.forEach((s) => s.batches.filter((b) => (b.status === 'planned' || b.status === 'ready') && b.planned_ready_date < t).forEach((b) => {
    items.push({
      key: 'l' + b.id, firma: `${b.planned_ready_date}:${b.planned_quantity}`, tag: 'LATE', tone: 'bad', ref: `PO ${s.line.doc_num} · ${s.line.item_code}`, when: b.planned_ready_date,
      title: `${fmt(b.planned_quantity)} units of ${s.line.item_code} are past your ready date`,
      text: `You planned ${fmtDate(b.planned_ready_date)} and they have not shipped yet`,
      act: openOne(s.line.doc_num),
    });
  }));

  // 4. Lines still without a production date, the ones TECASA needs first
  const sinFecha = (s: LineState) => s.remaining > 0 && !lastRejected.has(lineKey(s.line.doc_entry, s.line.line_num));
  const pendientes = states.filter(sinFecha).sort((a, b) => String(a.line.due_date).localeCompare(String(b.line.due_date)));
  pendientes.slice(0, 8).forEach((s) => {
    items.push({
      key: 'd' + lineKey(s.line.doc_entry, s.line.line_num), firma: `${s.remaining}:${s.line.due_date}`, tag: 'PRODUCTION DATE',
      tone: s.line.due_date && s.line.due_date < t ? 'bad' : 'warn',
      ref: `PO ${s.line.doc_num} · ${s.line.item_code}`, when: s.line.due_date,
      title: `Add a production date for ${s.line.item_code}`,
      text: `${fmt(s.remaining)} units · TECASA asked for ${fmtDate(s.line.due_date)}`,
      act: openOne(s.line.doc_num),
    });
  });

  // 5. Shipments still missing the invoice or the packing list
  store.shipments.filter((s) => isOpenShipment(s) && !supplierDocsDone(s)).forEach((s) => {
    const falta = [!s.shipment_documents.some((d) => d.document_type === 'commercial_invoice') && 'Commercial Invoice', !s.shipment_documents.some((d) => d.document_type === 'packing_list') && 'Packing List'].filter(Boolean);
    items.push({
      key: 's' + s.id, firma: falta.join('|'), tag: 'SHIPMENT', tone: 'warn', ref: s.invoice_number || s.shipment_number, when: s.estimated_departure_date,
      title: `Complete shipment ${s.invoice_number || s.shipment_number}`,
      text: `Missing: ${falta.join(' and ')}`,
      act: () => go('shipments'),
    });
  });

  // 6. Prices TECASA turned down
  store.prices.filter(isRejected).forEach((p) => {
    items.push({
      key: 'p' + p.id, firma: String(p.rejected_price ?? p.id), tag: 'PRICE', tone: 'bad', ref: p.item_code,
      title: `Price change for ${p.item_code} was not accepted`,
      text: 'Propose a new price',
      act: () => go('prices'),
    });
  });

  const peso = { bad: 0, warn: 1, info: 2 } as const;
  items.sort((a, b) => peso[a.tone] - peso[b.tone] || String(a.when ?? '9999').localeCompare(String(b.when ?? '9999')));

  const { visibles, ocultos } = separarQuitados(items, store.todoDismissals);
  const quitar = async (x: Item) => { const r = await store.dismissTodo(x.key, firmaDe(x)); if (!r.ok) toast(r.error, 'error'); };

  // Right column
  const in3w = new Date(Date.now() + 21 * DAY).toISOString().slice(0, 10);
  const listo = states.flatMap((s) => s.batches.filter((b) => (b.status === 'planned' || b.status === 'ready') && b.planned_ready_date >= t && b.planned_ready_date <= in3w).map((b) => ({ s, b })))
    .sort((x, y) => x.b.planned_ready_date.localeCompare(y.b.planned_ready_date)).slice(0, 8);
  const moving = store.shipments.filter(isOpenShipment).sort((a, b) => String(a.estimated_departure_date).localeCompare(String(b.estimated_departure_date))).slice(0, 6);
  const waitingDates = store.dateRequests.filter((r) => r.status === 'pending').length;
  const waitingPrices = store.prices.filter((p) => p.proposed_price != null).length;

  return (
    <div className="stack-lg">
      <StatusBand
        counts={counts}
        onPick={(k) => focus(k === 'late' ? 'Late orders' : k === 'off' ? 'Orders later than asked' : k === 'nodate' ? 'Orders without a date' : k === 'ok' ? 'Orders on time' : 'Shipped orders',
          orders.filter((g) => countOrders([g])[k] === 1).map((g) => g.doc_num))()}
      />

      {(waitingDates > 0 || waitingPrices > 0) && (
        <div className="home-waiting">
          ⏳ Waiting for TECASA: {waitingDates > 0 && <span>{waitingDates === 1 ? '1 ready date' : `${fmt(waitingDates)} ready dates`}</span>}
          {waitingDates > 0 && waitingPrices > 0 && ' · '}
          {waitingPrices > 0 && <span>{waitingPrices === 1 ? '1 price' : `${fmt(waitingPrices)} prices`}</span>}
        </div>
      )}

      <div className="home-split">
        <section className="card">
          <div className="card-head">
            <div><h3>Needs your attention</h3><small className="muted">Open an item to act on it. The most urgent come first.</small></div>
          </div>
          {visibles.length === 0 ? (
            <p className="muted pad">✓ Nothing needs your attention right now.</p>
          ) : (
            <ul className="todo-list">
              {visibles.slice(0, 14).map((x) => (
                <li key={x.key} className={'todo-item ' + x.tone} onClick={x.act} style={{ cursor: 'pointer' }}>
                  <div className="grow">
                    <div className="todo-tag"><b>{x.tag}</b><span>{x.ref}</span></div>
                    <b>{x.title}</b><small>{x.text}</small>
                  </div>
                  {x.when && <div className="todo-when">{fmtDate(x.when)}<small>{inDays(daysFrom(t, x.when))}</small></div>}
                  <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                    <span className="mini-link" onClick={x.act}>Open →</span>
                    <ActionButton className="btn-x" busyText="…" title="Remove from this list" onClick={() => quitar(x)}>×</ActionButton>
                  </div>
                </li>
              ))}
              {visibles.length > 14 && (
                <li className="todo-item info" onClick={() => go('orders')} style={{ cursor: 'pointer' }}>
                  <div className="grow"><b>{fmt(visibles.length - 14)} more open items</b><small>See them all in Orders</small></div>
                  <div className="row-actions"><span className="mini-link">Orders →</span></div>
                </li>
              )}
            </ul>
          )}
          {ocultos > 0 && (
            <div className="todo-hidden">
              {ocultos === 1 ? '1 item removed from this list' : `${fmt(ocultos)} items removed from this list`}
              <ActionButton className="mini-link" busyText="…" onClick={async () => { const r = await store.restoreTodos(); if (!r.ok) toast(r.error, 'error'); }}>Show them again</ActionButton>
            </div>
          )}
        </section>

        <aside className="stack">
          <section className="card">
            <div className="card-head"><h3>Ready in the next 3 weeks</h3></div>
            {listo.length ? (
              <ul className="rows">
                {listo.map(({ s, b }) => (
                  <li className="row" key={b.id} onClick={openOne(s.line.doc_num)}>
                    <div className="grow"><b>{s.line.item_code}</b><small>{`PO ${s.line.doc_num} · ${fmt(b.planned_quantity)} pcs`}</small></div>
                    <div className="todo-when">{fmtDate(b.planned_ready_date)}<small>{inDays(daysFrom(t, b.planned_ready_date))}</small></div>
                  </li>
                ))}
              </ul>
            ) : <p className="muted pad">Nothing planned for the next three weeks.</p>}
          </section>

          <section className="card">
            <div className="card-head"><h3>Shipments on the move</h3></div>
            {moving.length ? (
              <ul className="rows">
                {moving.map((s) => (
                  <li className="row" key={s.id} onClick={() => go('shipments')}>
                    <div className="grow"><b>{s.invoice_number || s.shipment_number}</b><small>{supplierDocsDone(s) ? 'Documents complete' : 'Documents missing'}</small></div>
                    <div className="todo-when">{s.estimated_departure_date ? 'ETD ' + fmtDate(s.estimated_departure_date) : 'No ETD'}<small>{s.estimated_arrival_date ? 'ETA ' + fmtDate(s.estimated_arrival_date) : 'no ETA'}</small></div>
                  </li>
                ))}
              </ul>
            ) : <p className="muted pad">No shipment is on the way right now.</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}
