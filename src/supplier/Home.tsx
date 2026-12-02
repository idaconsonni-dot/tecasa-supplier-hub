import { useMemo } from 'react';
import { groupByPo, isOpenShipment, lineStates, supplierDocsDone } from '../calc';
import { isRejected } from '../RejectedNotice';
import { useStore } from '../store';
import { fmt, fmtDate, lineKey, today } from '../utils';

type Tone = 'bad' | 'warn' | 'info' | 'ok';
interface Card { key: string; label: string; n: number; text: string; tone: Tone; go: () => void }

/** Lleva a Pedidos mostrando solo los pedidos de esta tarjeta. */
const focusOrders = (label: string, orders: number[], go: (r: string) => void) => () => {
  sessionStorage.setItem('orders-focus', JSON.stringify({ label, orders: [...new Set(orders)] }));
  go('orders');
};

/** Supplier start page: only what needs Jiulong's attention, most urgent first. */
export function Home({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const t = today();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  /** Abrir un pedido concreto, no la lista entera. */
  const openOne = (docNum: number) => () => { sessionStorage.setItem('orders-open', String(docNum)); go('orders'); };

  // Dates TECASA did not accept and that still need a new date
  const lastRejected = new Map<string, string>();
  store.dateRequests
    .filter((r) => r.kind === 'initial' && r.status === 'rejected' && r.sap_doc_entry != null)
    .forEach((r) => lastRejected.set(lineKey(r.sap_doc_entry!, r.sap_line_num!), r.requested_date));
  const rejectedDates = states.filter((s) => s.remaining > 0 && lastRejected.has(lineKey(s.line.doc_entry, s.line.line_num)));
  const rejectedPrices = store.prices.filter(isRejected);
  const toConfirm = states.filter((s) => s.remaining > 0);
  const overdueNoDate = toConfirm.filter((s) => s.line.due_date && s.line.due_date < t);
  const shouldBeReady = store.plans.filter((p) => p.status === 'planned' && p.planned_ready_date < t && states.some((s) => s.batches.includes(p)));
  const orders = groupByPo(states);
  const noConfirmation = orders.filter((g) => !store.confirmations.some((c) => c.sap_po_number === g.doc_num));
  const docsMissing = store.shipments.filter((s) => isOpenShipment(s) && !supplierDocsDone(s));
  const waitingDates = store.dateRequests.filter((r) => r.status === 'pending').length;
  const waitingPrices = store.prices.filter((p) => p.change_status === 'pending').length;

  const lateStates = states.filter((s) => s.batches.some((p) => shouldBeReady.includes(p)));
  const cards: Card[] = [
    { key: 'rd', label: 'Dates not accepted by TECASA', n: rejectedDates.length, text: 'Enter a new ready date for these articles', tone: 'bad', go: focusOrders('Dates TECASA did not accept', rejectedDates.map((s) => s.line.doc_num), go) },
    { key: 'rp', label: 'Prices not accepted by TECASA', n: rejectedPrices.length, text: 'Propose a new price', tone: 'bad', go: () => go('prices') },
    { key: 'late', label: 'Late', n: overdueNoDate.length + shouldBeReady.length, text: [overdueNoDate.length ? `${fmt(overdueNoDate.length)} past the requested date without a ready date` : '', shouldBeReady.length ? `${fmt(shouldBeReady.length)} past the ready date, not shipped` : ''].filter(Boolean).join(' · '), tone: 'bad', go: focusOrders('Late articles', [...overdueNoDate, ...lateStates].map((s) => s.line.doc_num), go) },
    { key: 'tc', label: 'Articles to confirm', n: toConfirm.length, text: 'Accept the requested date or propose another', tone: 'warn', go: focusOrders('Articles to confirm', toConfirm.map((s) => s.line.doc_num), go) },
    { key: 'nc', label: 'Order confirmations missing', n: noConfirmation.length, text: 'Upload your order confirmation / proforma invoice', tone: 'warn', go: focusOrders('Order confirmations missing', noConfirmation.map((g) => g.doc_num), go) },
    { key: 'sd', label: 'Shipments missing documents', n: docsMissing.length, text: 'Upload the Commercial Invoice and Packing List', tone: 'warn', go: () => go('shipments') },
  ];
  const todo = cards.filter((c) => c.n > 0);

  // Most urgent articles: requested date already passed, oldest first
  const urgent = [...overdueNoDate].sort((a, b) => String(a.line.due_date).localeCompare(String(b.line.due_date))).slice(0, 8);

  return (
    <div className="stack-lg">
      {todo.length === 0 ? (
        <div className="sheet-empty">✓ Nothing needs your attention right now.</div>
      ) : (
        <section className="kpis">
          {todo.map((c) => (
            <button key={c.key} className={`kpi ${c.tone}`} onClick={c.go}>
              <small>{c.label}</small>
              <strong>{fmt(c.n)}</strong>
              <span>{c.text}</span>
            </button>
          ))}
        </section>
      )}

      {(waitingDates > 0 || waitingPrices > 0) && (
        <div className="home-waiting">
          ⏳ Waiting for TECASA: {waitingDates > 0 && <span>{waitingDates === 1 ? '1 ready date' : `${fmt(waitingDates)} ready dates`}</span>}
          {waitingDates > 0 && waitingPrices > 0 && ' · '}
          {waitingPrices > 0 && <span>{waitingPrices === 1 ? '1 price' : `${fmt(waitingPrices)} prices`}</span>}
        </div>
      )}

      {urgent.length > 0 && (
        <section>
          <h3 className="home-h">Most urgent</h3>
          <div className="sheet-wrap">
            <table className="sheet">
              <thead><tr><th>Order</th><th>Reference</th><th className="num">Quantity</th><th>TECASA requested date</th><th /></tr></thead>
              <tbody>
                {urgent.map((s) => (
                  <tr key={lineKey(s.line.doc_entry, s.line.line_num)}>
                    <td><b>{s.line.doc_num}</b></td>
                    <td><b>{s.line.item_code}</b></td>
                    <td className="num">{fmt(s.remaining)}</td>
                    <td className="st-bad">{fmtDate(s.line.due_date)}</td>
                    <td className="c-act"><button className="mini-link" onClick={openOne(s.line.doc_num)}>Enter date →</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
