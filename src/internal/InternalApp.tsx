import type { RouteDef } from '../App';
import { coverageRows, groupByPo, hasDoc, isOpenShipment, lineStates, shipmentQty, supplierDocsDone, weeklyNeeds } from '../calc';
import { useStore, type Data } from '../store';
import type { Shipment } from '../types';
import { ActionButton, Badge, useToast } from '../ui';
import { fmt, fmtDate, money, plural, today } from '../utils';
import { PurchasePlan } from './PurchasePlan';
import { JiulongOrders } from './JiulongOrders';
import { InternalShipments, shipmentRef } from './InternalShipments';
import { PriceReview } from './PriceReview';
import { OrderPage } from './OrderPage';
import { Users } from './Users';
import { StatusBand, orderStatus, type LineStatus } from '../status';
import { FILTRO_KEY } from './JiulongOrders';
import { firmaDe, separarQuitados } from '../todos';

export const internalRoutes: RouteDef[] = [
  { id: 'inicio', icon: '⌂', label: 'Inicio', title: 'Hoy', sub: 'Lo que necesita tu atención, de la compra a la llegada.' },
  { id: 'compra', icon: '★', label: 'Compras', title: 'Compras', sub: 'Solo lo que falta pedir. Los retrasos se ven en Pedidos.' },
  { id: 'pedidos', icon: '≡', label: 'Pedidos', title: 'Pedidos', sub: 'Cada pedido con sus fechas, documentos (PDF y confirmación de Jiulong) y seguimiento.' },
  { id: 'precios', icon: '€', label: 'Precios', title: 'Precios', sub: 'El precio que vale es el que ponéis vosotros. Jiulong solo puede pedir un cambio.' },
  { id: 'envios', icon: '◇', label: 'Envíos', title: 'Envíos', sub: 'Salidas, llegadas y documentación de cada envío.' },
  { id: 'usuarios', icon: '☺', label: 'Usuarios', title: 'Usuarios', sub: 'Quién puede entrar: la oficina de TECASA y la gente de cada proveedor.' },
];

function counts(d: Data) {
  const states = lineStates(d.poLines, d.plans, d.dateRequests);
  const off = new Map(d.dismissals.map((x) => [x.item_code, x.dismissed_quantity]));
  const kept = (code: string, need: number) => !off.has(code) || need > (off.get(code) ?? 0);
  return {
    toBuy: weeklyNeeds(d).filter((x) => x.suggested > 0 && kept(x.code, x.suggested)).length,
    otherNeeds: d.otherNeeds.filter((x) => kept(x.item_code, x.suggested_purchase_quantity)).length,
    shortages: coverageRows(d).filter((x) => x.shortage > 0).length,
    lateOrders: groupByPo(states).filter((g) => g.late || g.pastDue).length,
    dateRequests: d.dateRequests.filter((request) => request.status === 'pending').length,
    recentDelays: d.planChanges.filter((change) => change.is_delay && Date.now() - new Date(change.changed_at).getTime() < 14 * 86400000).length,
    noDate: states.filter((s) => s.batches.length === 0).length,
    shipAttention: d.shipments.filter((s) => isOpenShipment(s) && (!s.estimated_arrival_date || !supplierDocsDone(s) || !hasDoc(s, 'bill_of_lading'))).length,
    prices: d.prices.filter((p) => p.proposed_price != null).length,
  };
}

export function navCountsInternal(d: Data): Record<string, number> {
  const c = counts(d);
  return { compra: c.toBuy + c.otherNeeds, pedidos: c.recentDelays + c.dateRequests, envios: c.shipAttention, precios: c.prices };
}

export function InternalApp({ route, go }: { route: string; go: (r: string) => void }) {
  const [base, detalle] = route.split('/');
  switch (base) {
    case 'compra': return <PurchasePlan />;
    case 'pedidos': return detalle ? <OrderPage docNum={Number(detalle)} go={go} /> : <JiulongOrders go={go} />;
    case 'envios': return <InternalShipments />;
    case 'precios': return <PriceReview />;
    case 'usuarios': return <Users />;
    case 'documentos': return <JiulongOrders go={go} />;
    default: return <Inicio go={go} />;
  }
}

const DAY = 86400000;
const daysFrom = (from: string, to: string) => Math.round((new Date(to + 'T12:00:00Z').getTime() - new Date(from + 'T12:00:00Z').getTime()) / DAY);

/** "a", "a y b", "a, b y c" */
const lista = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** Cuántos pedidos hay en cada estado: es lo primero que quiere ver la oficina. */
function estadoPedidos(d: Data): Record<LineStatus, number> {
  const out: Record<LineStatus, number> = { late: 0, nodate: 0, off: 0, ok: 0, shipped: 0 };
  groupByPo(lineStates(d.poLines, d.plans, d.dateRequests)).forEach((g) => { out[orderStatus(g.lines)]++; });
  return out;
}

const PIE: Partial<Record<LineStatus, string>> = {
  late: 'La fecha de Jiulong ya pasó y no ha salido',
  nodate: 'Jiulong todavía no ha dado fecha',
  off: 'Hay fecha, pero es posterior a la pedida',
  ok: 'Con fecha de Jiulong y dentro de plazo',
  shipped: 'Ya ha salido de fábrica',
};
const FILTRO: Record<LineStatus, string> = { late: 'late', nodate: 'nodate', off: 'off', ok: 'pend', shipped: 'all' };

interface Todo { key: string; firma?: string; tone: 'bad' | 'warn' | 'info'; tag: string; ref?: string; title: string; text: string; when?: string | null; actions?: React.ReactNode; go?: string; filtro?: string }

/** "hoy", "ayer", "en 3 días", "hace 5 días" — lo que de verdad dice cuánto corre prisa. */
function cuando(fecha: string | null | undefined, t: string) {
  if (!fecha) return null;
  const d = daysFrom(t, fecha);
  if (d === 0) return 'hoy';
  if (d === 1) return 'mañana';
  if (d === -1) return 'ayer';
  return d > 0 ? `en ${d} días` : `hace ${-d} días`;
}

function Inicio({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const toast = useToast();
  const c = counts(store);
  const t = today();
  const in7 = new Date(Date.now() + 7 * DAY).toISOString().slice(0, 10);
  const planBy = new Map(store.plans.map((plan) => [plan.id, plan]));
  const open = store.shipments.filter(isOpenShipment);
  const states = lineStates(store.poLines, store.plans, store.dateRequests);

  const todos: Todo[] = [];
  store.dateRequests.filter((r) => r.status === 'pending').forEach((r) => {
    const plan = planBy.get(r.plan_id);
    todos.push({
      key: 'd' + r.id, firma: r.requested_date, tone: 'bad', tag: 'CAMBIO DE FECHA', ref: `Pedido ${plan?.sap_po_number ?? ''} · ${plan?.item_code ?? ''}`, when: r.old_date,
      title: `Jiulong pide mover ${plan?.item_code ?? 'la línea'} al ${fmtDate(r.requested_date, 'es-ES')}`,
      text: `Pedíais ${fmtDate(r.old_date, 'es-ES')} (+${daysFrom(r.old_date, r.requested_date)} días)`,
      actions: <>
        <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const x = await store.reviewPlanDateRequest(r, 'accepted'); toast(x.ok ? 'Fecha aceptada.' : x.error, x.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
        <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const x = await store.reviewPlanDateRequest(r, 'rejected'); toast(x.ok ? 'Rechazada. Jiulong ve el aviso.' : x.error, x.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
      </>,
    });
  });
  store.prices.filter((p) => p.proposed_price != null).forEach((p) => {
    const pct = p.current_price && p.proposed_price != null ? ((p.proposed_price - p.current_price) / p.current_price) * 100 : null;
    todos.push({
      key: 'p' + p.id, firma: String(p.proposed_price), tone: 'bad', tag: 'PRECIO', ref: p.item_code, title: `Precio por aprobar · ${p.item_code}`,
      text: p.current_price ? `${money(p.current_price, p.currency)} → ${money(p.proposed_price, p.currency)}${pct !== null ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)} %)` : ''}` : `Pide ${money(p.proposed_price, p.currency)}, sin precio acordado`,
      actions: <>
        <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const x = await store.reviewPrice(p, 'accepted'); toast(x.ok ? 'Precio aceptado.' : x.error, x.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
        <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const x = await store.reviewPrice(p, 'rejected'); toast(x.ok ? 'Rechazado. Jiulong ve el aviso.' : x.error, x.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
      </>,
    });
  });
  // Un solo aviso con todos los envíos a los que les falta algo
  const incompletos = open.map((s) => {
    const departed = Boolean(s.estimated_departure_date && s.estimated_departure_date < t);
    const falta: string[] = [];
    if (departed && (s.status === 'draft' || s.status === 'submitted')) falta.push('salida');
    if (!s.estimated_arrival_date) falta.push('ETA');
    if (departed && !hasDoc(s, 'bill_of_lading')) falta.push('BL');
    return { s, falta };
  }).filter((x) => x.falta.length);
  if (incompletos.length) {
    const cuantos = (tipo: string) => incompletos.filter((x) => x.falta.includes(tipo)).length;
    const resumen = [
      cuantos('ETA') && `${cuantos('ETA')} ETA`,
      cuantos('BL') && `${cuantos('BL')} BL`,
      cuantos('salida') && `${plural(cuantos('salida'), 'salida')} por confirmar`,
    ].filter(Boolean) as string[];
    const nombre = (s: Shipment) => s.invoice_number || s.booking_reference || s.shipment_number || '';
    const primero = [...incompletos].sort((a, b) =>
      String(a.s.estimated_departure_date ?? '9999').localeCompare(String(b.s.estimated_departure_date ?? '9999')))[0];
    todos.push({
      key: 'envios',
      firma: incompletos.map((x) => x.s.id + ':' + x.falta.join('|')).sort().join(','),
      tone: 'warn',
      tag: 'ENVÍOS',
      when: primero.s.estimated_departure_date,
      title: `${plural(incompletos.length, 'envío')} sin completar`,
      text: `Falta ${lista(resumen)}. El más antiguo: ${nombre(primero.s)}${primero.s.estimated_departure_date ? `, salió el ${fmtDate(primero.s.estimated_departure_date, 'es-ES')}` : ''}.`,
      go: 'envios',
    });
  }
  if (c.toBuy) todos.push({ key: 'buy', firma: 'buy:' + c.toBuy, tone: 'info', tag: 'COMPRAR', title: `Hay que pedir ${plural(c.toBuy, 'referencia')}`, text: 'Demanda sin cubrir por stock ni pedidos abiertos.', go: 'compra' });
  if (c.otherNeeds) todos.push({ key: 'other', firma: 'other:' + c.otherNeeds, tone: 'info', tag: 'OTRAS REFERENCIAS', title: `${plural(c.otherNeeds, 'referencia')} con necesidad`, text: 'Tienen demanda sin cubrir y nunca se han pedido a Jiulong: decide a quién se piden.', go: 'compra' });

  // Un solo aviso con todo lo que Jiulong dijo que estaría listo y no ha salido
  const tarde = states
    .flatMap((st) => st.batches.filter((b) => (b.status === 'planned' || b.status === 'ready') && b.planned_ready_date < t).map((b) => ({ st, b })))
    .sort((a, b) => a.b.planned_ready_date.localeCompare(b.b.planned_ready_date));
  if (tarde.length) {
    const prim = tarde[0];
    const uds = tarde.reduce((n, x) => n + Number(x.b.planned_quantity), 0);
    const pedidos = new Set(tarde.map((x) => x.st.line.doc_num)).size;
    todos.push({
      key: 'tarde', firma: `${tarde.length}:${uds}:${prim.b.planned_ready_date}`, tone: 'bad', tag: 'TARDE', when: prim.b.planned_ready_date,
      title: `${plural(tarde.length, 'lote')} con la fecha pasada y sin salir`,
      text: `${fmt(uds)} uds en ${plural(pedidos, 'pedido')}. El más antiguo: ${prim.st.line.item_code} del pedido ${prim.st.line.doc_num}, para el ${fmtDate(prim.b.planned_ready_date, 'es-ES')}.`,
      go: 'pedidos', filtro: 'late',
    });
  }
  // Un solo aviso con todas las líneas sin ninguna fecha
  const sinFecha = states.filter((st) => st.batches.length === 0 && st.line.due_date)
    .sort((a, b) => String(a.line.due_date).localeCompare(String(b.line.due_date)));
  if (sinFecha.length) {
    const prim = sinFecha[0];
    const uds = sinFecha.reduce((n, x) => n + Number(x.line.open_quantity), 0);
    const pedidos = new Set(sinFecha.map((x) => x.line.doc_num)).size;
    todos.push({
      key: 'sinfecha', firma: `${sinFecha.length}:${uds}:${prim.line.due_date}`, tone: 'warn', tag: 'SIN FECHA', when: prim.line.due_date,
      title: `${plural(sinFecha.length, 'línea')} sin fecha de Jiulong`,
      text: `${fmt(uds)} uds en ${plural(pedidos, 'pedido')}. La más antigua: ${prim.line.item_code} del pedido ${prim.line.doc_num}, pedida para el ${fmtDate(prim.line.due_date, 'es-ES')}.`,
      go: 'pedidos', filtro: 'nodate',
    });
  }

  const arriving = open.filter((s) => s.estimated_arrival_date && s.estimated_arrival_date <= in7)
    .sort((a, b) => String(a.estimated_arrival_date).localeCompare(String(b.estimated_arrival_date)));

  const peso: Record<Todo['tone'], number> = { bad: 0, warn: 1, info: 2 };
  todos.sort((a, b) => peso[a.tone] - peso[b.tone] || String(a.when ?? '9999').localeCompare(String(b.when ?? '9999')));

  const orderDate = new Map(store.poLines.map((l) => [l.doc_num, l.order_date]));
  const docNums = [...new Set(store.poLines.map((l) => l.doc_num))];
  const noConf = docNums.filter((n) => !store.confirmations.some((x) => x.sap_po_number === n) && orderDate.get(n) && daysFrom(orderDate.get(n)!, t) > 7);
  const noDate = states.filter((st) => st.remaining > 0);
  const docsMissing = open.filter((s) => !supplierDocsDone(s));
  const lateNotShipped = states.flatMap((st) => st.batches).filter((b) => (b.status === 'planned' || b.status === 'ready') && b.planned_ready_date < t);
  const autoChanges = store.dateRequests.filter((r) => r.auto_accepted && Date.now() - new Date(r.created_at).getTime() < 7 * DAY);

  /** Las tareas agrupadas llevan a Pedidos con su pestaña ya puesta. */
  const abrir = (x: Todo) => { if (x.filtro) sessionStorage.setItem(FILTRO_KEY, x.filtro); go(x.go!); };

  const { visibles, ocultos } = separarQuitados(todos, store.todoDismissals);
  const quitar = async (x: Todo) => { const r = await store.dismissTodo(x.key, firmaDe(x)); if (!r.ok) toast(r.error, 'error'); };

  return (
    <div className="stack-lg">
      <StatusBand es counts={estadoPedidos(store)} hint={PIE} onPick={(k) => { sessionStorage.setItem(FILTRO_KEY, FILTRO[k]); go('pedidos'); }} />
      <section className="card">
        <div className="card-head">
          <div><h3>Por hacer</h3><small className="muted">Lo que depende de vosotros. Se resuelve aquí mismo o con un clic.</small></div>
          <Badge tone={visibles.length ? 'warn' : 'ok'}>{visibles.length ? plural(visibles.length, 'tarea') : 'Todo al día'}</Badge>
        </div>
        {visibles.length ? (
          <ul className="todo-list">
            {visibles.map((x) => (
              <li key={x.key} className={'todo-item ' + x.tone} onClick={x.go ? () => abrir(x) : undefined} style={x.go ? { cursor: 'pointer' } : undefined}>
                <div className="grow">
                  <div className="todo-tag"><b>{x.tag}</b>{x.ref && <span>{x.ref}</span>}</div>
                  <b>{x.title}</b><small>{x.text}</small>
                </div>
                {x.when && <div className="todo-when">{fmtDate(x.when, 'es-ES')}<small>{cuando(x.when, t)}</small></div>}
                <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                  {x.actions ?? (x.go && <button className="btn ghost sm" onClick={() => abrir(x)}>{x.filtro ? 'Ver todos →' : 'Abrir →'}</button>)}
                  <ActionButton className="btn-x" busyText="…" title="Quitar de la lista" onClick={() => quitar(x)}>×</ActionButton>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="muted pad">✓ Nada pendiente por vuestra parte.</p>}
        {ocultos > 0 && (
          <div className="todo-hidden">
            {plural(ocultos, 'aviso')} quitado{ocultos === 1 ? '' : 's'} de la lista
            <ActionButton className="mini-link" busyText="…" onClick={async () => { const r = await store.restoreTodos(); if (!r.ok) toast(r.error, 'error'); }}>Volver a mostrarlos</ActionButton>
          </div>
        )}
      </section>

      <div className="home-grid">
        <section className="card">
          <div className="card-head"><h3>Llega en los próximos 7 días</h3><button className="btn ghost sm" onClick={() => go('envios')}>Envíos</button></div>
          {arriving.length ? (
            <ul className="rows">
              {arriving.map((s) => (
                <li key={s.id} className="row" onClick={() => go('envios')}>
                  <div className="grow"><b>Factura {s.invoice_number || s.booking_reference}</b><small>{fmt(shipmentQty(s))} uds{shipmentRef(s) ? ' · ' + shipmentRef(s) : ''}</small></div>
                  <Badge tone={s.estimated_arrival_date! < t ? 'warn' : 'info'}>{s.estimated_arrival_date! < t ? 'ETA pasada ' : 'ETA '}{fmtDate(s.estimated_arrival_date, 'es-ES')}</Badge>
                </li>
              ))}
            </ul>
          ) : <p className="muted pad">Nada previsto esta semana.</p>}
        </section>

        <section className="card">
          <div className="card-head"><h3>Esperando a Jiulong</h3><button className="btn ghost sm" onClick={() => go('pedidos')}>Pedidos</button></div>
          <ul className="rows">
            <li className="row" onClick={() => go('pedidos')}><div className="grow"><b>{plural(noDate.length, 'línea')} sin fecha confirmada</b><small>Jiulong aún no ha dado fecha de fabricación</small></div><Badge tone={noDate.length ? 'warn' : 'ok'}>{noDate.length || '✓'}</Badge></li>
            <li className="row" onClick={() => go('pedidos')}><div className="grow"><b>{plural(noConf.length, 'pedido')} sin confirmación</b><small>Más de 7 días desde la fecha del pedido</small></div><Badge tone={noConf.length ? 'warn' : 'ok'}>{noConf.length || '✓'}</Badge></li>
            <li className="row" onClick={() => go('pedidos')}><div className="grow"><b>{plural(lateNotShipped.length, 'lote')} con fecha pasada sin enviar</b><small>Jiulong dijo que estaría listo y aún no ha salido</small></div><Badge tone={lateNotShipped.length ? 'bad' : 'ok'}>{lateNotShipped.length || '✓'}</Badge></li>
            <li className="row" onClick={() => go('envios')}><div className="grow"><b>{plural(docsMissing.length, 'envío')} sin factura o packing list</b><small>Documentos que tiene que subir Jiulong</small></div><Badge tone={docsMissing.length ? 'warn' : 'ok'}>{docsMissing.length || '✓'}</Badge></li>
          </ul>
        </section>
      </div>

      {autoChanges.length > 0 && (
        <section className="card">
          <div className="card-head"><div><h3>Fechas aceptadas automáticamente</h3><small className="muted">Últimos 7 días · retrasos de 7 días o menos. Solo informativo.</small></div></div>
          <ul className="rows">
            {autoChanges.map((r) => {
              const plan = planBy.get(r.plan_id);
              return (
                <li key={r.id} className="row" onClick={() => go('pedidos')}>
                  <div className="grow"><b>Pedido {plan?.sap_po_number} · {plan?.item_code}</b><small>{fmtDate(r.old_date, 'es-ES')} → {fmtDate(r.requested_date, 'es-ES')}</small></div>
                  <Badge tone="info">{(() => { const d = daysFrom(r.old_date, r.requested_date); return d > 0 ? `+${d} días` : `${d} días`; })()}</Badge>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
