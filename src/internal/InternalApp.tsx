import type { RouteDef } from '../App';
import { coverageRows, groupByPo, hasDoc, isOpenShipment, lineStates, supplierDocsDone, weeklyNeeds } from '../calc';
import { useStore, type Data } from '../store';
import { Badge } from '../ui';
import { fmt, fmtDate, plural, today } from '../utils';
import { PurchasePlan } from './PurchasePlan';
import { JiulongOrders } from './JiulongOrders';
import { InternalShipments } from './InternalShipments';
import { PriceReview } from './PriceReview';
import { OrderDocuments } from '../OrderDocuments';

export const internalRoutes: RouteDef[] = [
  { id: 'inicio', icon: '⌂', label: 'Inicio', title: 'Hoy', sub: 'Lo que necesita tu atención, de la compra a la llegada.' },
  { id: 'compra', icon: '★', label: 'Compras', title: 'Compras', sub: 'Solo lo que falta pedir. Los retrasos se revisan aparte.' },
  { id: 'pedidos', icon: '≡', label: 'Producción', title: 'Producción', sub: 'Fechas comprometidas por Jiulong y pedidos que necesitan seguimiento.' },
  { id: 'precios', icon: '€', label: 'Precios', title: 'Precios', sub: 'Solicitudes de cambio de precio pendientes de aprobar o rechazar.' },
  { id: 'documentos', icon: '▤', label: 'Documentos', title: 'Documentos de pedidos', sub: 'Pedidos enviados a Jiulong y confirmaciones recibidas.' },
  { id: 'envios', icon: '◇', label: 'Envíos', title: 'Envíos', sub: 'Salidas, llegadas y documentación de cada envío.' },
];

function counts(d: Data) {
  const states = lineStates(d.poLines, d.plans);
  return {
    toBuy: weeklyNeeds(d).filter((x) => x.suggested > 0).length,
    shortages: coverageRows(d).filter((x) => x.shortage > 0).length,
    lateOrders: groupByPo(states).filter((g) => g.late || g.pastDue).length,
    dateRequests: d.dateRequests.filter((request) => request.status === 'pending').length,
    recentDelays: d.planChanges.filter((change) => change.is_delay && Date.now() - new Date(change.changed_at).getTime() < 14 * 86400000).length,
    noDate: states.filter((s) => s.batches.length === 0).length,
    shipAttention: d.shipments.filter((s) => isOpenShipment(s) && (!s.estimated_arrival_date || !supplierDocsDone(s) || !hasDoc(s, 'bill_of_lading'))).length,
    prices: d.prices.filter((p) => p.change_status === 'pending').length,
  };
}

export function navCountsInternal(d: Data): Record<string, number> {
  const c = counts(d);
  return { compra: c.toBuy, pedidos: c.recentDelays + c.dateRequests, envios: c.shipAttention, precios: c.prices, documentos: d.poLines.filter((line, ix, rows) => rows.findIndex((x) => x.doc_num === line.doc_num) === ix && !d.confirmations.some((c) => c.sap_po_number === line.doc_num)).length };
}

export function InternalApp({ route, go }: { route: string; go: (r: string) => void }) {
  switch (route) {
    case 'compra': return <PurchasePlan />;
    case 'pedidos': return <JiulongOrders />;
    case 'envios': return <InternalShipments />;
    case 'precios': return <PriceReview />;
    case 'documentos': return <OrderDocuments es canUpload={false} canUploadPo />;
    default: return <Inicio go={go} />;
  }
}

function Inicio({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const c = counts(store);
  const t = today();
  const upcoming = store.shipments.filter(isOpenShipment).slice(0, 5);
  const cards = [
    ...(c.dateRequests ? [{ route: 'pedidos', label: 'Fechas por aprobar', n: c.dateRequests, text: 'Jiulong propone fechas más tarde de lo pedido', tone: 'bad' }] : []),
    ...(c.prices ? [{ route: 'precios', label: 'Precios por aprobar', n: c.prices, text: 'Precios nuevos o cambiados por Jiulong', tone: 'bad' }] : []),
    { route: 'compra', label: 'Comprar', n: c.toBuy, text: 'Referencias que faltan pedir', tone: 'info' },
    { route: 'pedidos', label: 'Producción', n: c.lateOrders + c.recentDelays, text: c.recentDelays ? `${plural(c.recentDelays, 'fecha retrasada')} por Jiulong · ${plural(c.noDate, 'línea')} sin fecha` : `${plural(c.noDate, 'línea')} aún sin fecha de Jiulong`, tone: 'warn' },
    { route: 'envios', label: 'Envíos', n: c.shipAttention, text: 'Llegadas o documentos por completar', tone: 'warn' },
  ];
  return (
    <div className="stack-lg">
      <section className="kpis">
        {cards.map((k) => (
          <button key={k.route} className={`kpi ${k.n ? k.tone : 'clear'}`} onClick={() => go(k.route)}>
            <small>{k.label}</small>
            <strong>{k.n ? fmt(k.n) : '✓'}</strong>
            <span>{k.text}</span>
          </button>
        ))}
      </section>
      <section className="card">
        <div className="card-head">
          <h3>Envíos abiertos</h3>
          <button className="btn ghost sm" onClick={() => go('envios')}>Ver todos</button>
        </div>
        {upcoming.length ? (
          <ul className="rows">
            {upcoming.map((s) => (
              <li key={s.id} className="row" onClick={() => go('envios')}>
                <div className="grow">
                  <b>Factura {s.invoice_number || s.booking_reference}</b>
                  <small>Salida {fmtDate(s.estimated_departure_date, 'es-ES')} · Llegada {s.estimated_arrival_date ? fmtDate(s.estimated_arrival_date, 'es-ES') : 'sin ETA'}</small>
                </div>
                {s.estimated_departure_date && s.estimated_departure_date < t && s.status === 'draft' && <Badge tone="warn">¿Ya salió?</Badge>}
                <Badge tone={supplierDocsDone(s) ? 'ok' : 'warn'}>{supplierDocsDone(s) ? 'Docs Jiulong OK' : 'Faltan docs'}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted pad">No hay envíos abiertos.</p>
        )}
      </section>
      <section className="flow">
        <div><small>1 · PEDIDO</small><b>Creas el pedido en SAP</b></div><i>→</i>
        <div><small>2 · PRODUCCIÓN</small><b>Jiulong pone fechas</b></div><i>→</i>
        <div><small>3 · ENVÍO</small><b>Jiulong agrupa y factura</b></div><i>→</i>
        <div><small>4 · LOGÍSTICA</small><b>TECASA completa ETA y BL</b></div>
      </section>
    </div>
  );
}
