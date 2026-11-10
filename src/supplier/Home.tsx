import { isOpenShipment, shipmentQty, supplierDocsDone } from '../calc';
import { useStore } from '../store';
import { Badge } from '../ui';
import { fmt, fmtDate, plural } from '../utils';
import { supplierCounts } from './SupplierApp';
import { shipmentStatusEn } from './Shipments';

export function Home({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const c = supplierCounts(store);
  const open = store.shipments.filter(isOpenShipment).slice(0, 4);

  const steps = [
    {
      n: 1, route: 'dates', title: 'Add production dates', count: c.needDate,
      text: c.needDate ? `${plural(c.needDate, 'order line')} still ${c.needDate === 1 ? 'needs' : 'need'} a ready date` : 'All order lines have a date',
      extra: c.late ? `${plural(c.late, 'line')} late or past TECASA's date` : null,
      button: 'Add dates',
    },
    {
      n: 2, route: 'ship', title: 'Prepare a shipment', count: c.ready,
      text: c.ready ? `${plural(c.ready, 'batch', 'batches')} ready to ship` : c.planned ? `${plural(c.planned, 'batch', 'batches')} planned, none ready yet` : 'Nothing ready to ship yet',
      extra: null,
      button: 'Select goods',
    },
    {
      n: 3, route: 'shipments', title: 'Upload documents', count: c.missingDocs,
      text: c.missingDocs ? `${plural(c.missingDocs, 'shipment')} missing Invoice or Packing List` : 'All documents uploaded',
      extra: null,
      button: 'Open shipments',
    },
  ];

  return (
    <div className="stack-lg">
      <section className="steps">
        {steps.map((s) => (
          <article key={s.n} className={`step-card ${s.count ? 'todo' : 'clear'}`}>
            <div className="step-top">
              <span className="step-n">{s.n}</span>
              <span className="step-count">{s.count ? fmt(s.count) : '✓'}</span>
            </div>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
            {s.extra && <p className="warn-text">⚠ {s.extra}</p>}
            <button className={`btn ${s.count ? 'primary' : 'ghost'} block`} onClick={() => go(s.route)}>
              {s.button} →
            </button>
          </article>
        ))}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Open shipments</h3>
          <button className="btn ghost sm" onClick={() => go('shipments')}>See all</button>
        </div>
        {open.length ? (
          <ul className="rows">
            {open.map((s) => (
              <li key={s.id} className="row" onClick={() => go('shipments')}>
                <div className="grow">
                  <b>Invoice {s.invoice_number || s.booking_reference || s.shipment_number}</b>
                  <small>{fmt(shipmentQty(s))} units · departure {fmtDate(s.estimated_departure_date)}</small>
                </div>
                <Badge tone={supplierDocsDone(s) ? 'ok' : 'warn'}>{supplierDocsDone(s) ? 'Documents complete' : 'Documents missing'}</Badge>
                <Badge tone="info">{shipmentStatusEn(s.status)}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted pad">No open shipments.</p>
        )}
      </section>

      <section className="how">
        <h3>How it works</h3>
        <ol>
          <li><b>Production dates.</b> For every order line, enter the quantity and the date it will be ready. If it is ready in parts, add more than one batch.</li>
          <li><b>Prepare shipment.</b> Tick the batches that are ready, enter the invoice number and shipping date. You can combine goods from different orders.</li>
          <li><b>Documents.</b> Upload the Commercial Invoice and Packing List. TECASA adds arrival date, vessel and Bill of Lading.</li>
        </ol>
        {c.missingPrices > 0 && (
          <p className="muted">
            Also: {plural(c.missingPrices, 'reference')} in your <button className="link" onClick={() => go('prices')}>price list</button> still {c.missingPrices === 1 ? 'has' : 'have'} no price.
          </p>
        )}
      </section>
    </div>
  );
}
