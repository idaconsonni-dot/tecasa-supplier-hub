import type { RouteDef } from '../App';
import { coverageRows, groupByPo, hasDoc, isOpenShipment, lineStates, shipmentQty, supplierDocsDone, weeklyNeeds } from '../calc';
import { useStore, type Data } from '../store';
import { ActionButton, Badge, useToast } from '../ui';
import { fmt, fmtDate, money, plural, today } from '../utils';
import { PurchasePlan } from './PurchasePlan';
import { JiulongOrders } from './JiulongOrders';
import { InternalShipments, shipmentRef } from './InternalShipments';
import { PriceReview } from './PriceReview';
import { OrderPage } from './OrderPage';
import { orderStatus, statusLabel, type LineStatus } from '../status';
import { FILTRO_KEY } from './JiulongOrders';

export const internalRoutes: RouteDef[] = [
  { id: 'inicio', icon: '⌂', label: 'Inicio', title: 'Hoy', sub: 'Lo que necesita tu atención, de la compra a la llegada.' },
  { id: 'compra', icon: '★', label: 'Compras', title: 'Compras', sub: 'Solo lo que falta pedir. Los retrasos se revisan aparte.' },
  { id: 'pedidos', icon: '≡', label: 'Pedidos', title: 'Pedidos', sub: 'Cada pedido con sus fechas, documentos (PDF y confirmación de Jiulong) y seguimiento.' },
  { id: 'precios', icon: '€', label: 'Precios', title: 'Precios', sub: 'Solicitudes de cambio de precio pendientes de aprobar o rechazar.' },
  { id: 'envios', icon: '◇', label: 'Envíos', title: 'Envíos', sub: 'Salidas, llegadas y documentación de cada envío.' },
];

function counts(d: Data) {
  const states = lineStates(d.poLines, d.plans);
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
    prices: d.prices.filter((p) => p.change_status === 'pending').length,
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
  const conf = new Set(d.confirmations.map((c) => c.sap_po_number));
  const out: Record<LineStatus, number> = { late: 0, risk: 0, new: 0, ok: 0, shipped: 0 };
  groupByPo(lineStates(d.poLines, d.plans)).forEach((g) => { out[orderStatus(g.lines, conf.has(g.doc_num))]++; });
  return out;
}

const BANDA: { key: LineStatus; filtro: string; pie: string }[] = [
  { key: 'late', filtro: 'late', pie: 'Jiulong da una fecha posterior a la pedida' },
  { key: 'risk', filtro: 'risk', pie: 'Sin fecha, o la fecha ya pasó y no ha salido' },
  { key: 'new', filtro: 'noconf', pie: 'Jiulong todavía no ha dicho nada' },
  { key: 'ok', filtro: 'all', pie: 'Con fecha de Jiulong y dentro de plazo' },
  { key: 'shipped', filtro: 'all', pie: 'Ya ha salido de fábrica' },
];

const ICONO: Record<LineStatus, string> = { late: '⏱', risk: '⚠', new: '●', ok: '✓', shipped: '⛴' };

function Banda({ go, d }: { go: (r: string) => void; d: Data }) {
  const n = estadoPedidos(d);
  const total = BANDA.reduce((t, x) => t + n[x.key], 0) || 1;
  return (
    <section className="band">
      <div className="band-bar" role="img" aria-label="Reparto de los pedidos por estado">
        {BANDA.filter((x) => n[x.key] > 0).map((x) => (
          <i key={x.key} className={'band-seg ' + x.key} style={{ width: `${(n[x.key] / total) * 100}%` }} title={`${n[x.key]} ${statusLabel(x.key, true)}`} />
        ))}
      </div>
      <div className="band-keys">
        {BANDA.map((x) => (
          <button key={x.key} className={'band-key ' + x.key} onClick={() => { sessionStorage.setItem(FILTRO_KEY, x.filtro); go('pedidos'); }} title={x.pie}>
            <i aria-hidden>{ICONO[x.key]}</i>
            <b className="mono">{n[x.key]}</b>
            <span>{statusLabel(x.key, true)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

interface Todo { key: string; tone: 'bad' | 'warn' | 'info'; tag: string; ref?: string; title: string; text: string; when?: string | null; actions?: React.ReactNode; go?: string }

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
  const states = lineStates(store.poLines, store.plans);

  const todos: Todo[] = [];
  store.dateRequests.filter((r) => r.status === 'pending').forEach((r) => {
    const plan = planBy.get(r.plan_id);
    todos.push({
      key: 'd' + r.id, tone: 'bad', tag: 'CAMBIO DE FECHA', ref: `Pedido ${plan?.sap_po_number ?? ''} · ${plan?.item_code ?? ''}`, when: r.old_date,
      title: `Jiulong pide mover ${plan?.item_code ?? 'la línea'} al ${fmtDate(r.requested_date, 'es-ES')}`,
      text: `Pedíais ${fmtDate(r.old_date, 'es-ES')} (+${daysFrom(r.old_date, r.requested_date)} días)`,
      actions: <>
        <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const x = await store.reviewPlanDateRequest(r, 'accepted'); toast(x.ok ? 'Fecha aceptada.' : x.error, x.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
        <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const x = await store.reviewPlanDateRequest(r, 'rejected'); toast(x.ok ? 'Rechazada. Jiulong ve el aviso.' : x.error, x.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
      </>,
    });
  });
  store.prices.filter((p) => p.change_status === 'pending').forEach((p) => {
    const pct = p.previous_price && p.current_price !== null ? ((p.current_price - p.previous_price) / p.previous_price) * 100 : null;
    todos.push({
      key: 'p' + p.id, tone: 'bad', tag: 'PRECIO', ref: p.item_code, title: `Precio por aprobar · ${p.item_code}`,
      text: p.previous_price ? `${money(p.previous_price, p.currency)} → ${money(p.current_price, p.currency)}${pct !== null ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)} %)` : ''}` : `Precio nuevo: ${money(p.current_price, p.currency)}`,
      actions: <>
        <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const x = await store.reviewPrice(p, 'accepted'); toast(x.ok ? 'Precio aceptado.' : x.error, x.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
        <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const x = await store.reviewPrice(p, 'rejected'); toast(x.ok ? 'Rechazado. Jiulong ve el aviso.' : x.error, x.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
      </>,
    });
  });
  // Un aviso por envío, no uno por cosa que le falte
  open.forEach((s) => {
    const name = `Envío ${s.invoice_number || s.booking_reference || s.shipment_number || ''}`.trim();
    const departed = Boolean(s.estimated_departure_date && s.estimated_departure_date < t);
    const falta: string[] = [];
    const porque: string[] = [];
    if (departed && (s.status === 'draft' || s.status === 'submitted')) {
      falta.push('confirmar la salida');
      porque.push(`Salida prevista ${fmtDate(s.estimated_departure_date, 'es-ES')}: confirma la reserva o actualiza el estado.`);
    }
    if (!s.estimated_arrival_date) falta.push('la ETA');
    if (departed && !hasDoc(s, 'bill_of_lading')) falta.push('el BL');
    if (!falta.length) return;
    const pendiente = falta.filter((x) => x !== 'confirmar la salida');
    if (pendiente.length) porque.push(`Pon ${lista(pendiente)}.`);
    todos.push({
      key: 's' + s.id,
      tone: 'warn',
      tag: 'ENVÍO',
      ref: name,
      when: s.estimated_arrival_date,
      title: `${falta.length > 1 ? 'Faltan' : 'Falta'} ${lista(falta)}`,
      text: porque.join(' '),
      go: 'envios',
    });
  });
  if (c.toBuy) todos.push({ key: 'buy', tone: 'info', tag: 'COMPRAR', title: `Hay que pedir ${plural(c.toBuy, 'referencia')}`, text: 'Demanda sin cubrir por stock ni pedidos abiertos.', go: 'compra' });
  if (c.otherNeeds) todos.push({ key: 'other', tone: 'info', tag: 'OTRAS REFERENCIAS', title: `${plural(c.otherNeeds, 'referencia')} con necesidad`, text: 'Tienen demanda sin cubrir y nunca se han pedido a Jiulong: decide a quién se piden.', go: 'compra' });

  // Lo que Jiulong dijo que estaría listo y no ha salido, de lo más antiguo a lo más nuevo
  states.forEach((st) => st.batches.filter((b) => (b.status === 'planned' || b.status === 'ready') && b.planned_ready_date < t).forEach((b) => {
    todos.push({
      key: 'l' + b.id, tone: 'bad', tag: 'TARDE', ref: `Pedido ${st.line.doc_num} · ${st.line.item_code}`, when: b.planned_ready_date,
      title: `${fmt(b.planned_quantity)} uds de ${st.line.item_code} tenían que estar listas`,
      text: `Jiulong puso el ${fmtDate(b.planned_ready_date, 'es-ES')} y todavía no ha salido.`,
      go: 'pedidos/' + st.line.doc_num,
    });
  }));
  // Líneas sin ninguna fecha, empezando por las que antes se piden
  states.filter((st) => st.batches.length === 0 && st.line.due_date).sort((a, b) => String(a.line.due_date).localeCompare(String(b.line.due_date))).slice(0, 6).forEach((st) => {
    todos.push({
      key: 'n' + st.line.doc_entry + '-' + st.line.line_num, tone: 'warn', tag: 'SIN FECHA', ref: `Pedido ${st.line.doc_num} · ${st.line.item_code}`, when: st.line.due_date,
      title: `Jiulong no ha dado fecha para ${st.line.item_code}`,
      text: `${fmt(st.line.open_quantity)} uds pedidas para el ${fmtDate(st.line.due_date, 'es-ES')}.`,
      go: 'pedidos/' + st.line.doc_num,
    });
  });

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

  return (
    <div className="stack-lg">
      <Banda go={go} d={store} />
      <section className="card">
        <div className="card-head">
          <div><h3>Por hacer</h3><small className="muted">Lo que depende de vosotros. Se resuelve aquí mismo o con un clic.</small></div>
          <Badge tone={todos.length ? 'warn' : 'ok'}>{todos.length ? plural(todos.length, 'tarea') : 'Todo al día'}</Badge>
        </div>
        {todos.length ? (
          <ul className="todo-list">
            {todos.map((x) => (
              <li key={x.key} className={'todo-item ' + x.tone} onClick={x.go ? () => go(x.go!) : undefined} style={x.go ? { cursor: 'pointer' } : undefined}>
                <div className="grow">
                  <div className="todo-tag"><b>{x.tag}</b>{x.ref && <span>{x.ref}</span>}</div>
                  <b>{x.title}</b><small>{x.text}</small>
                </div>
                {x.when && <div className="todo-when">{fmtDate(x.when, 'es-ES')}<small>{cuando(x.when, t)}</small></div>}
                <div className="row-actions" onClick={(e) => e.stopPropagation()}>{x.actions ?? (x.go && <button className="btn ghost sm" onClick={() => go(x.go!)}>Abrir →</button>)}</div>
              </li>
            ))}
          </ul>
        ) : <p className="muted pad">✓ Nada pendiente por vuestra parte.</p>}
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
