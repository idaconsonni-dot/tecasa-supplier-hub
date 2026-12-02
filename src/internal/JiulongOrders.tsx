import { Fragment, useMemo, useState } from 'react';
import { groupByPo, lineStates } from '../calc';
import { useStore } from '../store';
import { ActionButton, Badge, Chips, Empty, Progress, Search, useToast } from '../ui';
import { ReferenceLink } from '../ReferenceLink';
import { DrawingEdition } from '../DrawingEdition';
import { fmt, fmtDate, matches } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { OrderNotes } from '../OrderNotes';
import { useSort } from '../sort';

type F = 'all' | 'requests' | 'changes' | 'late' | 'nodate' | 'noconf';
const daysBetween = (from: string | null, to: string | null) => from && to ? Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) : 0;

export function JiulongOrders() {
  const store = useStore();
  const toast = useToast();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const [q, setQ] = useState('');
  const [f, setF] = useState<F>(store.dateRequests.some((r) => r.status === 'pending') ? 'requests' : 'all');
  const [open, setOpen] = useState<number | null>(null);
  const groups = groupByPo(states.filter((s) => matches(q, s.line.doc_num, s.line.item_code, s.line.description)));
  const noDate = (g: (typeof groups)[number]) => g.lines.some((l) => l.batches.length === 0);
  const hasConf = (g: (typeof groups)[number]) => store.confirmations.some((c) => c.sap_po_number === g.doc_num);
  const hasPendingRequest = (g: (typeof groups)[number]) => g.lines.some((line) => line.batches.some((batch) => store.dateRequests.some((request) => request.plan_id === batch.id && request.status === 'pending')));
  const hasChanges = (g: (typeof groups)[number]) => g.lines.some((line) => line.batches.some((batch) => store.planChanges.some((change) => change.plan_id === batch.id)));
  const list = groups.filter((g) => f === 'all' || (f === 'requests' ? hasPendingRequest(g) : f === 'changes' ? hasChanges(g) : f === 'late' ? g.late || g.pastDue : f === 'noconf' ? !hasConf(g) : noDate(g)));

  const counts: [F, string, number][] = [
    ['requests', 'Fechas por aprobar', groups.filter(hasPendingRequest).length],
    ['all', 'Todos', groups.length],
    ['nodate', 'Sin fecha de Jiulong', groups.filter(noDate).length],
    ['late', 'Con retraso', groups.filter((g) => g.late || g.pastDue).length],
    ['noconf', 'Sin confirmación', groups.filter((g) => !hasConf(g)).length],
    ['changes', 'Fechas cambiadas', groups.filter(hasChanges).length],
  ];
  // An empty filter is noise: keep it only if it is the one in use
  const filters = counts.filter(([key, , n]) => n > 0 || key === 'all' || key === f);

  const statusRank = (g: (typeof groups)[number]) => (hasPendingRequest(g) ? 0 : noDate(g) ? 1 : g.pastDue ? 2 : g.late ? 3 : 4);
  const { sorted, by } = useSort(list, {
    order: (g) => g.doc_num, date: (g) => g.lines[0]?.line.order_date, refs: (g) => g.refs.length, units: (g) => g.quantity,
    planned: (g) => (g.quantity ? g.planned / g.quantity : 0), due: (g) => g.first, status: statusRank,
  });
  return (
    <div className="stack">
      <div className="sheet-bar">
        <Search value={q} onChange={setQ} placeholder="Buscar pedido o referencia" />
        <Chips<F> value={f} onChange={setF} options={filters} />
      </div>
      <section className="card">
        {list.length === 0 ? (
          <Empty title="Sin pedidos" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{by('order', 'Pedido SAP')}</th><th>{by('date', 'Fecha pedido')}</th><th>{by('refs', 'Referencias')}</th><th className="num">{by('units', 'Unidades')}</th><th>{by('planned', 'Planificado por Jiulong')}</th><th>{by('due', 'Fecha solicitada')}</th><th>{by('status', 'Estado')}</th><th>Documentos</th></tr></thead>
              <tbody>
                {sorted.map((g) => (
                  <Fragment key={g.doc_num}>
                    <tr className="clickable" onClick={() => setOpen(open === g.doc_num ? null : g.doc_num)}>
                      <td><b>{open === g.doc_num ? '▾' : '▸'} {g.doc_num}</b></td>
                      <td>{g.lines[0]?.line.order_date ? fmtDate(g.lines[0].line.order_date, 'es-ES') : <small className="muted">Pendiente de SAP</small>}</td>
                      <td className="clientes" title={g.refs.join(', ')}>
                        <small>{g.refs[0]}{g.refs.length > 1 ? ` +${g.refs.length - 1}` : ''}</small>
                      </td>
                      <td className="num">{fmt(g.quantity)}</td>
                      <td style={{ minWidth: 140 }}>
                        {g.planned >= g.quantity
                          ? <small className="ok-text">✓ Todo con fecha</small>
                          : <><small>{fmt(g.planned)} de {fmt(g.quantity)}</small><Progress value={g.planned} max={g.quantity} /></>}
                      </td>
                      <td className={g.pastDue ? 'bad-text' : ''}>{fmtDate(g.first, 'es-ES')}{g.last !== g.first && <small className="block muted">a {fmtDate(g.last, 'es-ES')}</small>}</td>
                      <td>{hasPendingRequest(g)
                        ? <Badge tone="bad">Fecha por aprobar</Badge>
                        : noDate(g)
                          ? <Badge tone="warn">{g.planned > 0 ? 'Falta fecha en parte' : 'Sin fecha de Jiulong'}</Badge>
                          : g.late ? <Badge tone="info">Fecha más tarde de la pedida</Badge> : <Badge tone="ok">Fecha aceptada</Badge>}</td>
                      <td><OrderDocs poNumber={g.doc_num} es compact /></td>
                    </tr>
                    {(open === g.doc_num || f === 'requests') && (
                      <tr className="detail-row">
                        <td colSpan={8}>
                          <table className="table compact">
                            <thead><tr><th>Referencia</th><th className="num">Abierto</th><th>Fecha solicitada</th><th>Respuesta de Jiulong</th></tr></thead>
                            <tbody>
                              {g.lines.map((s) => (
                                <tr key={s.line.line_num}>
                                  <td title={s.line.description ?? ''}><b><ReferenceLink itemCode={s.line.item_code}>{s.line.item_code}</ReferenceLink></b> <DrawingEdition es value={s.line.drawing_edition} /></td>
                                  <td className="num">{fmt(s.line.open_quantity)}</td>
                                  <td>{fmtDate(s.line.due_date, 'es-ES')}</td>
                                  <td>
                                    {s.batches.length === 0 ? <span className="muted">Sin fecha</span> : s.batches.map((b) => {
                                      const changes = store.planChanges.filter((change) => change.plan_id === b.id);
                                      const request = store.dateRequests.find((item) => item.plan_id === b.id && item.status === 'pending');
                                      return (
                                        <div className="internal-batch" key={b.id}>
                                          <div className={s.line.due_date && b.planned_ready_date > s.line.due_date ? 'bad-text' : ''}>
                                            {fmt(b.planned_quantity)} uds · {fmtDate(b.planned_ready_date, 'es-ES')} {s.line.due_date === b.planned_ready_date ? <Badge tone="ok">aceptada</Badge> : <Badge tone="info">cambiada</Badge>} {b.status === 'planned' && b.planned_ready_date <= new Date().toISOString().slice(0, 10) && <Badge tone="warn">debería estar listo</Badge>} {b.status === 'ready' && <Badge tone="ok">listo para enviar</Badge>} {b.status === 'selected' && <Badge tone="info">en envío</Badge>}
                                          </div>
                                          {request && (
                                            <div className="date-request-review">
                                              <div><b>{request.kind === 'initial' ? 'Jiulong propone otra fecha' : 'Jiulong solicita cambiar la fecha'}</b><span>{request.kind === 'initial' ? 'Pedíais ' : ''}{fmtDate(request.old_date, 'es-ES')} → {fmtDate(request.requested_date, 'es-ES')} ({daysBetween(request.old_date, request.requested_date) > 0 ? '+' : ''}{daysBetween(request.old_date, request.requested_date)} días)</span></div>
                                              <div className="row-actions">
                                                <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const r = await store.reviewPlanDateRequest(request, 'accepted'); toast(r.ok ? 'Nueva fecha aceptada.' : r.error, r.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
                                                <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const r = await store.reviewPlanDateRequest(request, 'rejected'); toast(r.ok ? (request.kind === 'initial' ? 'Rechazada: se mantiene vuestra fecha y Jiulong ve el aviso.' : 'Solicitud rechazada; se mantiene la fecha anterior.') : r.error, r.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
                                              </div>
                                            </div>
                                          )}
                                          {changes.map((change) => {
                                            const days = daysBetween(change.old_ready_date, change.new_ready_date);
                                            return (
                                              <div className={'internal-date-change ' + (change.is_delay ? 'delayed' : 'advanced')} key={change.id}>
                                                <b>{change.is_delay ? 'Retrasada' : 'Fecha cambiada'}:</b> {fmtDate(change.old_ready_date, 'es-ES')} → {fmtDate(change.new_ready_date, 'es-ES')}
                                                {days !== 0 && <span> ({days > 0 ? '+' + days : days} días)</span>}
                                                <small>{change.changed_by_name || 'Sistema'} · {new Date(change.changed_at).toLocaleString('es-ES')}</small>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      );
                                    })}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        
                          <div className="detail-docs"><OrderDocs poNumber={g.doc_num} es canUploadPo /></div>
                          <OrderNotes poNumber={g.doc_num} es />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
