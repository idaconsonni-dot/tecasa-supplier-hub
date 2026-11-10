import type { RouteDef } from '../App';
import { coverageRows, groupByPo, hasDoc, isOpenShipment, lineStates, supplierDocsDone, weeklyNeeds } from '../calc';
import { useStore, type Data } from '../store';
import { Badge } from '../ui';
import { fmt, fmtDate, fmtDateTime, plural, today } from '../utils';
import { PurchasePlan } from './PurchasePlan';
import { CustomerNeeds } from './CustomerNeeds';
import { JiulongOrders } from './JiulongOrders';
import { InternalShipments } from './InternalShipments';
import { PriceReview } from './PriceReview';

export const internalRoutes: RouteDef[] = [
  { id: 'inicio', icon: '⌂', label: 'Inicio', title: 'Hoy', sub: 'Lo que necesita tu atención, de la compra a la llegada.' },
  { id: 'compra', icon: '★', label: 'Plan de compra', title: 'Plan de compra', sub: 'Qué pedir a Jiulong en SAP y qué pedidos ya llegan tarde.' },
  { id: 'clientes', icon: '◎', label: 'Necesidades clientes', title: 'Necesidades de clientes', sub: 'Pedidos de cliente cubiertos por stock o compras a tiempo.' },
  { id: 'pedidos', icon: '≡', label: 'Pedidos a Jiulong', title: 'Pedidos a Jiulong', sub: 'Pedidos de compra abiertos en SAP y las fechas que ha puesto Jiulong.' },
  { id: 'envios', icon: '◇', label: 'Envíos', title: 'Envíos', sub: 'Completa ETA, buque, BL y estado. Jiulong lo ve al momento.' },
  { id: 'precios', icon: '€', label: 'Precios', title: 'Precios de Jiulong', sub: 'Revisa los cambios de precio antes de pedir.' },
  { id: 'sap', icon: '↻', label: 'Conexión SAP', title: 'Conexión SAP', sub: 'Sincronización automática de ventas, compras y stock.' },
];

function counts(d: Data) {
  const states = lineStates(d.poLines, d.plans);
  return {
    toBuy: weeklyNeeds(d).filter((x) => x.suggested > 0).length,
    shortages: coverageRows(d).filter((x) => x.shortage > 0).length,
    lateOrders: groupByPo(states).filter((g) => g.late || g.pastDue).length,
    noDate: states.filter((s) => s.batches.length === 0).length,
    shipAttention: d.shipments.filter((s) => isOpenShipment(s) && (!s.estimated_arrival_date || !supplierDocsDone(s) || !hasDoc(s, 'bill_of_lading'))).length,
    prices: d.prices.filter((p) => p.change_status === 'pending' && p.previous_price !== null).length,
  };
}

export function navCountsInternal(d: Data): Record<string, number> {
  const c = counts(d);
  return { compra: c.toBuy, envios: c.shipAttention, precios: c.prices };
}

export function InternalApp({ route, go }: { route: string; go: (r: string) => void }) {
  switch (route) {
    case 'compra': return <PurchasePlan />;
    case 'clientes': return <CustomerNeeds />;
    case 'pedidos': return <JiulongOrders />;
    case 'envios': return <InternalShipments />;
    case 'precios': return <PriceReview />;
    case 'sap': return <SapStatus />;
    default: return <Inicio go={go} />;
  }
}

function Inicio({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const c = counts(store);
  const t = today();
  const upcoming = store.shipments.filter(isOpenShipment).slice(0, 5);
  const cards = [
    { route: 'compra', label: 'Referencias a pedir', n: c.toBuy, text: 'Propuesta de pedido para SAP', tone: 'info' },
    { route: 'clientes', label: 'Líneas de cliente sin cubrir', n: c.shortages, text: 'Faltará material a tiempo', tone: 'bad' },
    { route: 'pedidos', label: 'Pedidos Jiulong con retraso', n: c.lateOrders, text: `${plural(c.noDate, 'línea')} aún sin fecha de Jiulong`, tone: 'warn' },
    { route: 'envios', label: 'Envíos por completar', n: c.shipAttention, text: 'Faltan ETA, documentos o BL', tone: 'warn' },
    { route: 'precios', label: 'Cambios de precio', n: c.prices, text: 'Pendientes de aceptar o rechazar', tone: 'warn' },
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

function SapStatus() {
  const store = useStore();
  const last = [...store.allPoLines, ...store.sales].map((x) => x.source_updated_at).filter(Boolean).sort().at(-1);
  const stale = last ? Date.now() - new Date(last).getTime() > 60 * 60 * 1000 : true;
  return (
    <div className="stack">
      <section className="kpis">
        <div className="kpi clear"><small>Líneas de venta abiertas</small><strong>{fmt(store.sales.length)}</strong></div>
        <div className="kpi clear"><small>Líneas de compra Jiulong</small><strong>{fmt(store.poLines.length)}</strong></div>
        <div className="kpi clear"><small>Líneas de compra (todos)</small><strong>{fmt(store.allPoLines.length)}</strong></div>
        <div className="kpi clear"><small>Artículos catálogo Jiulong</small><strong>{fmt(store.catalog.length)}</strong></div>
      </section>
      <section className={`card pad ${stale ? 'attention' : ''}`}>
        <h3>{stale ? '⚠ La última sincronización tiene más de 1 hora' : '✓ SAP TECASA conectado'}</h3>
        <p>Último dato recibido de SAP: <b>{fmtDateTime(last, 'es-ES')}</b>. La sincronización de Windows envía pedidos de venta, compras y stock cada 5 minutos.</p>
        <p className="muted">Jiulong solo ve sus líneas de compra, sus lotes, envíos, documentos y precios. Nunca ve clientes, demanda ni stock.</p>
      </section>
    </div>
  );
}
