import type { LineState, PoGroup } from '../calc';
import { useStore } from '../store';
import { ActionButton, Badge, useToast } from '../ui';
import { ReferenceLink } from '../ReferenceLink';
import { DrawingEdition } from '../DrawingEdition';
import { OrderDocs } from '../OrderDocs';
import { OrderNotes } from '../OrderNotes';
import { DateRail, StatusChip, lineStatus, orderStatus } from '../status';
import { fmt, fmtDate, today } from '../utils';

const days = (from: string | null, to: string | null) => (from && to ? Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) : 0);
const lastPlanned = (s: LineState) => s.batches.map((b) => b.planned_ready_date).sort().at(-1) ?? null;

/** Ficha de un pedido: la cabecera, cada línea con su carril de fechas, los documentos y las notas. */
export function OrderSheet({ group, confirmed }: { group: PoGroup; confirmed: boolean }) {
  const store = useStore();
  const toast = useToast();
  const faltan = group.quantity - group.planned;

  return (
    <div className="osheet">
      <div className="osheet-head">
        <div className="osheet-id">
          <small>PEDIDO SAP</small>
          <b>{group.doc_num}</b>
        </div>
        <div className="osheet-facts">
          <span><small>Fecha del pedido</small><b>{group.lines[0]?.line.order_date ? fmtDate(group.lines[0].line.order_date, 'es-ES') : 'Pendiente de SAP'}</b></span>
          <span><small>Referencias</small><b>{group.refs.length}</b></span>
          <span><small>Unidades</small><b>{fmt(group.quantity)}</b></span>
          <span><small>Sin fecha</small><b className={faltan > 0 ? 'bad-text' : ''}>{faltan > 0 ? fmt(faltan) : '—'}</b></span>
          <span><small>Estado</small><StatusChip es status={orderStatus(group.lines, confirmed)} /></span>
        </div>
      </div>

      <div className="osheet-grid">
        <div className="osheet-row osheet-labels">
          <span>Referencia</span>
          <span className="num">Abierto</span>
          <span>Pedida → Jiulong</span>
          <span>Estado</span>
          <span>Fechas de Jiulong</span>
        </div>
        {group.lines.map((s) => (
          <div className="osheet-row" key={s.line.line_num}>
            <span className="osheet-ref">
              <b><ReferenceLink itemCode={s.line.item_code}>{s.line.item_code}</ReferenceLink></b>
              {s.line.drawing_edition && <span className="osheet-ed"><DrawingEdition es value={s.line.drawing_edition} /></span>}
              <small title={s.line.description ?? ''}>{s.line.description}</small>
            </span>
            <span className="num mono">{fmt(s.line.open_quantity)}</span>
            <span><DateRail es big due={s.line.due_date} planned={lastPlanned(s)} /></span>
            <span className="estado"><StatusChip es status={lineStatus(s, confirmed)} /></span>
            <span className="osheet-plans">
              {s.batches.length === 0 ? (
                <small className="muted">Jiulong aún no ha dado fecha</small>
              ) : (
                s.batches.map((b) => {
                  const request = store.dateRequests.find((r) => r.plan_id === b.id && r.status === 'pending');
                  const changes = store.planChanges.filter((c) => c.plan_id === b.id);
                  return (
                    <div className="internal-batch" key={b.id}>
                      <div className={'osheet-plan' + (s.line.due_date && b.planned_ready_date > s.line.due_date ? ' bad-text' : '')}>
                        <b className="mono">{fmt(b.planned_quantity)}</b> uds · {fmtDate(b.planned_ready_date, 'es-ES')}
                      </div>
                      <div className="osheet-tags">
                        {s.line.due_date === b.planned_ready_date ? <Badge tone="ok">aceptada</Badge> : <Badge tone="info">cambiada</Badge>}
                        {b.status === 'planned' && b.planned_ready_date <= today() && <Badge tone="warn">debería estar listo</Badge>}
                        {b.status === 'ready' && <Badge tone="ok">listo para enviar</Badge>}
                        {b.status === 'selected' && <Badge tone="info">en envío</Badge>}
                      </div>
                      {request && (
                        <div className="date-request-review">
                          <div>
                            <b>{request.kind === 'initial' ? 'Jiulong propone otra fecha' : 'Jiulong solicita cambiar la fecha'}</b>
                            <span>{request.kind === 'initial' ? 'Pedíais ' : ''}{fmtDate(request.old_date, 'es-ES')} → {fmtDate(request.requested_date, 'es-ES')} ({days(request.old_date, request.requested_date) > 0 ? '+' : ''}{days(request.old_date, request.requested_date)} días)</span>
                          </div>
                          <div className="row-actions">
                            <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const r = await store.reviewPlanDateRequest(request, 'accepted'); toast(r.ok ? 'Nueva fecha aceptada.' : r.error, r.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
                            <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const r = await store.reviewPlanDateRequest(request, 'rejected'); toast(r.ok ? (request.kind === 'initial' ? 'Rechazada: se mantiene vuestra fecha y Jiulong ve el aviso.' : 'Solicitud rechazada; se mantiene la fecha anterior.') : r.error, r.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
                          </div>
                        </div>
                      )}
                      {changes.map((c) => (
                        <div className={'internal-date-change ' + (c.is_delay ? 'delayed' : 'advanced')} key={c.id}>
                          <b>{c.is_delay ? 'Retrasada' : 'Fecha cambiada'}:</b> {fmtDate(c.old_ready_date, 'es-ES')} → {fmtDate(c.new_ready_date, 'es-ES')}
                          {days(c.old_ready_date, c.new_ready_date) !== 0 && <span> ({days(c.old_ready_date, c.new_ready_date) > 0 ? '+' : ''}{days(c.old_ready_date, c.new_ready_date)} días)</span>}
                          <small>{c.changed_by_name || 'Sistema'} · {new Date(c.changed_at).toLocaleString('es-ES')}</small>
                        </div>
                      ))}
                    </div>
                  );
                })
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="osheet-foot"><OrderDocs poNumber={group.doc_num} es canUploadPo /></div>
      <OrderNotes poNumber={group.doc_num} es />
    </div>
  );
}
