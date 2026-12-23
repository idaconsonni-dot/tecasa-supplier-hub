import { useMemo } from 'react';
import { groupByPo, lineStates, type LineState } from '../calc';
import { useStore } from '../store';
import { ActionButton, Badge, Empty, useToast } from '../ui';
import { ReferenceLink } from '../ReferenceLink';
import { PriceEdit } from './PriceReview';
import { DrawingEdition } from '../DrawingEdition';
import { OrderDocs } from '../OrderDocs';
import { OrderNotes } from '../OrderNotes';
import { StatusChip, lineStatus, orderStatus } from '../status';
import { fmt, fmtDate, fmtDateTime, money, today } from '../utils';

const dias = (from: string | null, to: string | null) => (from && to ? Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) : 0);
export const ultimaFecha = (s: LineState) => s.batches.map((b) => b.planned_ready_date).sort().at(-1) ?? null;

/** Ficha completa de un pedido: sus líneas con fechas a la izquierda, y a la derecha
 *  envíos, documentos, lo que solo ve TECASA y las notas. */
/** El precio acordado de la referencia, editable aquí mismo. */
function PrecioLinea({ itemCode }: { itemCode: string }) {
  const store = useStore();
  const p = store.prices.find((x) => x.item_code === itemCode);
  return (
    <b>
      <PriceEdit key={`${itemCode}-${p?.current_price}-${p?.currency}`} itemCode={itemCode} current={p?.current_price ?? null} currency={p?.currency ?? 'EUR'} compact />
      {p?.proposed_price != null && <a href="#/precios" className="mini-link block">Jiulong pide {p.proposed_price} {p.currency}</a>}
    </b>
  );
}

export function OrderPage({ docNum, go }: { docNum: number; go: (r: string) => void }) {
  const store = useStore();
  const toast = useToast();
  const states = useMemo(() => lineStates(store.poLines, store.plans, store.dateRequests), [store.poLines, store.plans, store.dateRequests]);
  const group = groupByPo(states).find((g) => g.doc_num === docNum);

  if (!group) return (
    <div className="stack">
      <button className="mini-link strong" onClick={() => go('pedidos')}>← Todos los pedidos</button>
      <Empty title={`No encuentro el pedido ${docNum}`} />
    </div>
  );

  const first = group.lines[0].line;
  const confirmado = store.confirmations.some((c) => c.sap_po_number === docNum);
  const planIds = new Set(group.lines.flatMap((l) => l.batches.map((b) => b.id)));
  const pendientes = store.dateRequests.filter((r) => r.status === 'pending' && planIds.has(r.plan_id));
  const envios = store.shipments.filter((s) => s.shipment_lines.some((l) => planIds.has(l.plan_line_id) || l.production_plan_lines?.sap_po_number === docNum));
  const faltan = group.quantity - group.planned;
  const valor = group.lines.reduce((t, l) => t + (l.line.unit_price ?? 0) * l.line.open_quantity, 0);
  const moneda = first.currency?.trim() || 'EUR';
  const refs = new Set(group.refs);
  const necesidad = store.sales.filter((v) => refs.has(v.item_code) && v.due_date).map((v) => v.due_date!).sort()[0] ?? null;

  return (
    <div className="opage">
      <button className="mini-link strong volver" onClick={() => go('pedidos')}>← Todos los pedidos</button>

      <header className="opage-head">
        <div className="side-eyebrow">PEDIDO DE COMPRA · {first.supplier_name ?? 'Jiulong'}{first.supplier_code ? ` (${first.supplier_code})` : ''}</div>
        <h1>Pedido {docNum} <StatusChip es status={orderStatus(group.lines)} /></h1>
        <div className="opage-facts">
          <span><small>Fecha del pedido</small><b>{first.order_date ? fmtDate(first.order_date, 'es-ES') : 'Pendiente de SAP'}</b></span>
          <span><small>Líneas</small><b>{group.lines.length}</b></span>
          <span><small>Unidades</small><b>{fmt(group.quantity)}</b></span>
          <span><small>Sin fecha</small><b className={faltan > 0 ? 'bad-text' : ''}>{faltan > 0 ? fmt(faltan) : '—'}</b></span>
          <span><small>Confirmación</small><b className={confirmado ? '' : 'bad-text'}>{confirmado ? 'Recibida' : 'Falta'}</b></span>
        </div>
      </header>

      {pendientes.length > 0 && (
        <p className="alert warn">⏳ {pendientes.length === 1 ? 'Hay 1 fecha esperando tu decisión' : `Hay ${pendientes.length} fechas esperando tu decisión`} · están marcadas abajo.</p>
      )}

      <div className="opage-body">
        <section className="stack">
          <div className="opage-bar">
            <h3>Líneas y fechas de fabricación</h3>
          </div>
          {group.lines.map((s, i) => {
            const planned = ultimaFecha(s);
            const retraso = s.line.due_date && planned && planned > s.line.due_date ? dias(s.line.due_date, planned) : 0;
            const enEnvio = envios.filter((e) => e.shipment_lines.some((l) => s.batches.some((b) => b.id === l.plan_line_id)));
            return (
              <article className="oline" key={s.line.line_num}>
                <div className="oline-top">
                  <span className="side-eyebrow">L{i + 1} · {fmt(s.line.open_quantity)} uds</span>
                  <StatusChip es status={lineStatus(s)} />
                </div>
                <div className="oline-ref">
                  <b><ReferenceLink itemCode={s.line.item_code}>{s.line.item_code}</ReferenceLink></b>
                  <DrawingEdition es value={s.line.drawing_edition} />
                  <small>{s.line.description}</small>
                </div>
                <div className="oline-foot">
                  <span><small>Fecha pedida</small><b>{fmtDate(s.line.due_date, 'es-ES')}</b></span>
                  <span><small>Fecha de Jiulong</small><b className={retraso ? 'bad-text' : ''}>{planned ? fmtDate(planned, 'es-ES') : 'Sin fecha'}{retraso ? ` (+${retraso} d)` : ''}</b></span>
                  <span><small>Lo necesita un cliente</small><b>{necesidad ? fmtDate(necesidad, 'es-ES') : '—'}</b></span>
                  <span><small>Envíos</small><b>{enEnvio.length ? enEnvio.map((e) => e.invoice_number || e.shipment_number).join(', ') : 'Sin reservar'}</b></span>
                  <span>
                    <small>Precio acordado</small>
                    <PrecioLinea itemCode={s.line.item_code} />
                  </span>
                </div>

                {s.batches.length > 1 && (
                  <ul className="oline-lotes">
                    {s.batches.map((b) => (
                      <li key={b.id}>
                        <b className="mono">{fmt(b.planned_quantity)}</b> uds · {fmtDate(b.planned_ready_date, 'es-ES')}
                        {b.status === 'planned' && b.planned_ready_date <= today() && <Badge tone="warn">debería estar listo</Badge>}
                        {b.status === 'ready' && <Badge tone="ok">listo para enviar</Badge>}
                        {b.status === 'selected' && <Badge tone="info">en envío</Badge>}
                      </li>
                    ))}
                  </ul>
                )}

                {s.batches.map((b) => {
                  const req = pendientes.find((r) => r.plan_id === b.id);
                  if (!req) return null;
                  return (
                    <div className="date-request-review" key={b.id}>
                      <div>
                        <b>{req.kind === 'initial' ? 'Jiulong propone otra fecha' : 'Jiulong solicita cambiar la fecha'}</b>
                        <span>{req.kind === 'initial' ? 'Pedíais ' : ''}{fmtDate(req.old_date, 'es-ES')} → {fmtDate(req.requested_date, 'es-ES')} ({dias(req.old_date, req.requested_date) > 0 ? '+' : ''}{dias(req.old_date, req.requested_date)} días)</span>
                      </div>
                      <div className="row-actions">
                        <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const r = await store.reviewPlanDateRequest(req, 'accepted'); toast(r.ok ? 'Nueva fecha aceptada.' : r.error, r.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
                        <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const r = await store.reviewPlanDateRequest(req, 'rejected'); toast(r.ok ? 'Rechazada: se mantiene vuestra fecha.' : r.error, r.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
                      </div>
                    </div>
                  );
                })}

                {store.planChanges.filter((c) => s.batches.some((b) => b.id === c.plan_id)).map((c) => (
                  <div className={'internal-date-change ' + (c.is_delay ? 'delayed' : 'advanced')} key={c.id}>
                    <b>{c.is_delay ? 'Retrasada' : 'Fecha cambiada'}:</b> {fmtDate(c.old_ready_date, 'es-ES')} → {fmtDate(c.new_ready_date, 'es-ES')}
                    <small>{c.changed_by_name || 'Sistema'} · {new Date(c.changed_at).toLocaleString('es-ES')}</small>
                  </div>
                ))}
              </article>
            );
          })}
        </section>

        <aside className="stack">
          <section className="card">
            <div className="card-head"><h3>Envíos</h3><Badge tone={envios.length ? 'info' : 'warn'}>{envios.length}</Badge></div>
            {envios.length ? (
              <ul className="rows">
                {envios.map((e) => (
                  <li className="row" key={e.id} onClick={() => go('envios')}>
                    <div className="grow"><b>{e.invoice_number || e.shipment_number}</b><small>{e.estimated_arrival_date ? 'Llega ' + fmtDate(e.estimated_arrival_date, 'es-ES') : 'Sin ETA'}</small></div>
                  </li>
                ))}
              </ul>
            ) : <p className="muted pad">Todavía no hay ningún envío con mercancía de este pedido.</p>}
          </section>

          <section className="card">
            <div className="card-head"><h3>Documentos</h3></div>
            <div className="pad"><OrderDocs poNumber={docNum} es canUploadPo /></div>
          </section>

          <section className="card interno">
            <div className="card-head"><h3>Interno</h3><Badge tone="info">Solo TECASA</Badge></div>
            <div className="interno-grid">
              <span><small>Coste unitario</small><b>{first.unit_price ? money(first.unit_price, moneda, 'es-ES') : 'Sin precio en SAP'}</b></span>
              <span><small>Valor del pedido</small><b>{valor ? money(valor, moneda, 'es-ES') : '—'}</b></span>
              <span><small>Lo necesita un cliente</small><b>{necesidad ? fmtDate(necesidad, 'es-ES') : 'Sin demanda abierta'}</b></span>
              <span><small>Almacén</small><b>{first.warehouse_code ?? '—'}</b></span>
              <span><small>Última lectura de SAP</small><b>{fmtDateTime(first.source_updated_at, 'es-ES')}</b></span>
            </div>
          </section>

          <section className="card"><OrderNotes poNumber={docNum} es /></section>
        </aside>
      </div>
    </div>
  );
}
