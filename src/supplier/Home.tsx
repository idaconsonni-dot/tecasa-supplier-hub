import { useMemo } from 'react';
import { groupByPo, isOpenShipment, lineStates, supplierDocsDone } from '../calc';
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
  const states = useMemo(() => lineStates(store.poLines, store.plans, store.dateRequests), [store.poLines, store.plans, store.dateRequests]);
  const orders = groupByPo(states);
  const confirmed = (docNum: number) => store.confirmations.some((c) => c.sap_po_number === docNum);
  const counts = countOrders(orders);

  const openOne = (docNum: number) => () => { sessionStorage.setItem('orders-open', String(docNum)); go('orders'); };
  const focus = (label: string, docNums: number[]) => () => {
    sessionStorage.setItem('orders-focus', JSON.stringify({ label, orders: [...new Set(docNums)] }));
    go('orders');
  };

  const tab = (key: string) => () => { sessionStorage.setItem('orders-tab', key); go('orders'); };
  const items: Item[] = [];
  const masAntiguo = <T,>(xs: T[], fecha: (x: T) => string | null | undefined) =>
    [...xs].sort((a, b) => String(fecha(a) ?? '9999').localeCompare(String(fecha(b) ?? '9999')))[0];
  const veces = (n: number, one: string) => `${fmt(n)} ${n === 1 ? one : one + 's'}`;

  // 1. Orders with no confirmation uploaded yet
  const sinConfirmar = orders.filter((g) => !confirmed(g.doc_num));
  if (sinConfirmar.length) {
    const prim = masAntiguo(sinConfirmar, (g) => g.first);
    const uno = sinConfirmar.length === 1;
    items.push({
      key: 'confirm', firma: sinConfirmar.map((g) => g.doc_num).sort().join(','),
      tag: 'CONFIRM ORDER', tone: 'warn', when: prim.first,
      ref: uno ? `PO ${prim.doc_num}` : veces(sinConfirmar.length, 'order'),
      title: uno ? `Confirm order ${prim.doc_num}` : `Confirm ${veces(sinConfirmar.length, 'order')}`,
      text: `${veces(sinConfirmar.reduce((n, g) => n + g.lines.length, 0), 'line')} · ${fmt(sinConfirmar.reduce((n, g) => n + g.quantity, 0))} units · upload your order confirmation${uno ? '' : ` · oldest: PO ${prim.doc_num}`}`,
      act: uno ? openOne(prim.doc_num) : focus('Orders to confirm', sinConfirmar.map((g) => g.doc_num)),
    });
  }

  // 2. Dates TECASA did not accept: a new plan is needed
  const lastRejected = new Map<string, string>();
  store.dateRequests
    .filter((r) => r.kind === 'initial' && r.status === 'rejected' && r.sap_doc_entry != null)
    .forEach((r) => lastRejected.set(lineKey(r.sap_doc_entry!, r.sap_line_num!), r.requested_date));
  const rechazadas = states.filter((s) => s.remaining > 0 && lastRejected.has(lineKey(s.line.doc_entry, s.line.line_num)));
  if (rechazadas.length) {
    const prim = masAntiguo(rechazadas, (s) => s.line.due_date);
    const uno = rechazadas.length === 1;
    items.push({
      key: 'rejected', firma: rechazadas.map((s) => lineKey(s.line.doc_entry, s.line.line_num)).sort().join(','),
      tag: 'DATE CHANGE', tone: 'bad', when: prim.line.due_date,
      ref: uno ? `PO ${prim.line.doc_num} · ${prim.line.item_code}` : veces(rechazadas.length, 'line'),
      title: uno
        ? `TECASA did not accept ${fmtDate(lastRejected.get(lineKey(prim.line.doc_entry, prim.line.line_num)))} — send a new plan`
        : `TECASA did not accept your dates on ${veces(rechazadas.length, 'line')} — send a new plan`,
      text: `${fmt(rechazadas.reduce((n, s) => n + s.remaining, 0))} units${uno ? '' : ` · first one: ${prim.line.item_code}, PO ${prim.line.doc_num}`} · requested for ${fmtDate(prim.line.due_date)}`,
      act: uno ? openOne(prim.line.doc_num) : focus('Dates to plan again', rechazadas.map((s) => s.line.doc_num)),
    });
  }

  // 3. Batches that were due to be ready and have not shipped
  const tarde = states.flatMap((s) => s.batches
    .filter((b) => (b.status === 'planned' || b.status === 'ready') && b.planned_ready_date < t)
    .map((b) => ({ s, b })));
  if (tarde.length) {
    const prim = masAntiguo(tarde, (x) => x.b.planned_ready_date);
    const uno = tarde.length === 1;
    items.push({
      key: 'late', firma: tarde.map((x) => x.b.id + ':' + x.b.planned_ready_date).sort().join(','),
      tag: 'LATE', tone: 'bad', when: prim.b.planned_ready_date,
      ref: uno ? `PO ${prim.s.line.doc_num} · ${prim.s.line.item_code}` : veces(tarde.length, 'batch'),
      title: uno
        ? `${fmt(prim.b.planned_quantity)} units of ${prim.s.line.item_code} are past your ready date`
        : `${veces(tarde.length, 'batch')} are past your ready date`,
      text: uno
        ? `You planned ${fmtDate(prim.b.planned_ready_date)} and they have not shipped yet`
        : `${fmt(tarde.reduce((n, x) => n + x.b.planned_quantity, 0))} units have not shipped yet · oldest: ${prim.s.line.item_code}, planned ${fmtDate(prim.b.planned_ready_date)}`,
      act: uno ? openOne(prim.s.line.doc_num) : tab('late'),
    });
  }

  // 4. Lines still without a production date, the ones TECASA needs first
  const pendientes = states
    .filter((s) => s.remaining > 0 && !lastRejected.has(lineKey(s.line.doc_entry, s.line.line_num)))
    .sort((a, b) => String(a.line.due_date).localeCompare(String(b.line.due_date)));
  if (pendientes.length) {
    const prim = pendientes[0];
    const uno = pendientes.length === 1;
    items.push({
      key: 'dates', firma: pendientes.map((s) => lineKey(s.line.doc_entry, s.line.line_num) + ':' + s.remaining).sort().join(','),
      tag: 'PRODUCTION DATE', tone: prim.line.due_date && prim.line.due_date < t ? 'bad' : 'warn', when: prim.line.due_date,
      ref: uno ? `PO ${prim.line.doc_num} · ${prim.line.item_code}` : veces(pendientes.length, 'line'),
      title: uno ? `Add a production date for ${prim.line.item_code}` : `${veces(pendientes.length, 'line')} still need a production date`,
      text: `${fmt(pendientes.reduce((n, s) => n + s.remaining, 0))} units in ${veces(new Set(pendientes.map((s) => s.line.doc_num)).size, 'order')}${uno ? '' : ` · oldest: ${prim.line.item_code}`} · TECASA asked for ${fmtDate(prim.line.due_date)}`,
      act: uno ? openOne(prim.line.doc_num) : tab('needs'),
    });
  }

  // 5. Shipments still missing the invoice or the packing list
  const faltanDocs = store.shipments.filter((s) => isOpenShipment(s) && !supplierDocsDone(s));
  if (faltanDocs.length) {
    const queFalta = (s: typeof faltanDocs[number]) => [
      !s.shipment_documents.some((d) => d.document_type === 'commercial_invoice') && 'Commercial Invoice',
      !s.shipment_documents.some((d) => d.document_type === 'packing_list') && 'Packing List',
    ].filter(Boolean) as string[];
    const prim = masAntiguo(faltanDocs, (s) => s.estimated_departure_date);
    const uno = faltanDocs.length === 1;
    const nombre = (s: typeof faltanDocs[number]) => s.invoice_number || s.shipment_number;
    items.push({
      key: 'shipdocs', firma: faltanDocs.map((s) => s.id + ':' + queFalta(s).join('|')).sort().join(','),
      tag: 'SHIPMENT', tone: 'warn', when: prim.estimated_departure_date,
      ref: uno ? nombre(prim) : veces(faltanDocs.length, 'shipment'),
      title: uno ? `Complete shipment ${nombre(prim)}` : `${veces(faltanDocs.length, 'shipment')} are missing documents`,
      text: uno
        ? `Missing: ${queFalta(prim).join(' and ')}`
        : `${veces(faltanDocs.filter((s) => queFalta(s).includes('Commercial Invoice')).length, 'Commercial Invoice')} and ${veces(faltanDocs.filter((s) => queFalta(s).includes('Packing List')).length, 'Packing List')} missing · oldest: ${nombre(prim)}`,
      act: () => go('shipments'),
    });
  }

  // 6. Prices TECASA turned down
  const rechazados = store.prices.filter(isRejected);
  if (rechazados.length) {
    const uno = rechazados.length === 1;
    items.push({
      key: 'prices', firma: rechazados.map((p) => p.id).sort().join(','),
      tag: 'PRICE', tone: 'bad',
      ref: uno ? rechazados[0].item_code : veces(rechazados.length, 'price'),
      title: uno ? `Price change for ${rechazados[0].item_code} was not accepted` : `${veces(rechazados.length, 'price')} were not accepted`,
      text: uno ? 'Propose a new price' : `Propose a new price for ${rechazados.slice(0, 3).map((p) => p.item_code).join(', ')}${rechazados.length > 3 ? '…' : ''}`,
      act: () => go('prices'),
    });
  }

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
