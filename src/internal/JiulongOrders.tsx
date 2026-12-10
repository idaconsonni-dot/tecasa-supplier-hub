import { Fragment, useMemo, useState } from 'react';
import { groupByPo, lineStates } from '../calc';
import { useStore } from '../store';
import { Badge, Chips, Empty, Search } from '../ui';
import { DateRail, RailLegend, StatusChip, daysLate, orderStatus, railScale, statusRank } from '../status';
import { fmt, fmtDate, matches } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { useSort } from '../sort';

type F = 'all' | 'requests' | 'changes' | 'late' | 'risk' | 'nodate' | 'noconf';

/** Inicio deja aquí el estado que quiere ver al pulsar una de sus cifras. */
export const FILTRO_KEY = 'pedidos-filtro';

export function JiulongOrders({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const states = useMemo(() => lineStates(store.poLines, store.plans), [store.poLines, store.plans]);
  const [q, setQ] = useState('');
  const [f, setF] = useState<F>(() => {
    const desde = sessionStorage.getItem(FILTRO_KEY);
    sessionStorage.removeItem(FILTRO_KEY);
    if (desde) return desde as F;
    return store.dateRequests.some((r) => r.status === 'pending') ? 'requests' : 'all';
  });
  const groups = groupByPo(states.filter((s) => matches(q, s.line.doc_num, s.line.item_code, s.line.description)));
  const noDate = (g: (typeof groups)[number]) => g.lines.some((l) => l.batches.length === 0);
  const hasConf = (g: (typeof groups)[number]) => store.confirmations.some((c) => c.sap_po_number === g.doc_num);
  const hasPendingRequest = (g: (typeof groups)[number]) => g.lines.some((line) => line.batches.some((batch) => store.dateRequests.some((request) => request.plan_id === batch.id && request.status === 'pending')));
  const hasChanges = (g: (typeof groups)[number]) => g.lines.some((line) => line.batches.some((batch) => store.planChanges.some((change) => change.plan_id === batch.id)));
  /** La fecha más tardía que ha dado Jiulong en el pedido: es la que marca cuándo estará todo. */
  const lastPlanned = (g: (typeof groups)[number]) => g.lines.flatMap((l) => l.batches.map((b) => b.planned_ready_date)).sort().at(-1) ?? null;
  const estado = (g: (typeof groups)[number]) => orderStatus(g.lines, hasConf(g));

  const cumple = (g: (typeof groups)[number]) =>
    f === 'all' ? true
    : f === 'requests' ? hasPendingRequest(g)
    : f === 'changes' ? hasChanges(g)
    : f === 'late' ? estado(g) === 'late'
    : f === 'risk' ? estado(g) === 'risk'
    : f === 'noconf' ? !hasConf(g)
    : noDate(g);
  const list = groups.filter(cumple);

  const counts: [F, string, number][] = [
    ['requests', 'Fechas por aprobar', groups.filter(hasPendingRequest).length],
    ['all', 'Todos', groups.length],
    ['late', 'Tarde', groups.filter((g) => estado(g) === 'late').length],
    ['risk', 'En riesgo', groups.filter((g) => estado(g) === 'risk').length],
    ['nodate', 'Sin fecha de Jiulong', groups.filter(noDate).length],
    ['noconf', 'Sin confirmación', groups.filter((g) => !hasConf(g)).length],
    ['changes', 'Fechas cambiadas', groups.filter(hasChanges).length],
  ];
  // An empty filter is noise: keep it only if it is the one in use
  const filters = counts.filter(([key, , n]) => n > 0 || key === 'all' || key === f);
  const escala = railScale(list.flatMap((g) => [g.first, lastPlanned(g)]));
  const { sorted, by } = useSort(list, {
    order: (g) => g.doc_num, date: (g) => g.lines[0]?.line.order_date, refs: (g) => g.refs.length, units: (g) => g.quantity,
    planned: (g) => (g.quantity ? g.planned / g.quantity : 0), due: (g) => g.first,
    status: (g) => (hasPendingRequest(g) ? -1 : statusRank(estado(g))),
    retraso: (g) => -daysLate(g.first, lastPlanned(g)),
  });
  return (
    <div className="stack">
      <div className="sheet-bar">
        <Search value={q} onChange={setQ} placeholder="Buscar pedido o referencia" />
        <Chips<F> value={f} onChange={setF} options={filters} />
        <RailLegend es />
      </div>
      <section className="card">
        {list.length === 0 ? (
          <Empty title="Sin pedidos" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{by('order', 'Pedido SAP')}</th><th>{by('date', 'Fecha pedido')}</th><th>{by('refs', 'Referencias')}</th><th className="num">{by('units', 'Unidades')}</th><th>{by('status', 'Estado')}</th><th>{by('due', 'Pedida')}</th><th>{by('planned', 'Jiulong')}</th><th className="num">{by('retraso', 'Retraso')}</th><th>Fechas</th><th className="c-act">Documentos</th></tr></thead>
              <tbody>
                {sorted.map((g) => (
                  <Fragment key={g.doc_num}>
                    <tr className="clickable" onClick={() => go('pedidos/' + g.doc_num)}>
                      <td><b>{g.doc_num}</b></td>
                      <td>{g.lines[0]?.line.order_date ? fmtDate(g.lines[0].line.order_date, 'es-ES') : <small className="muted">Pendiente de SAP</small>}</td>
                      <td className="clientes" title={g.refs.join(', ')}>
                        <small>{g.refs[0]}{g.refs.length > 1 ? ` +${g.refs.length - 1}` : ''}</small>
                      </td>
                      <td className="num">{fmt(g.quantity)}</td>
                      <td className="estado">
                        <StatusChip es status={estado(g)} />
                        {hasPendingRequest(g) && <Badge tone="bad">Por aprobar</Badge>}
                      </td>
                      <td className="mono fecha-col">{fmtDate(g.first, 'es-ES')}</td>
                      <td className="mono fecha-col">{(() => {
                        const plan = lastPlanned(g);
                        if (!plan) return <span className="bad-text">Sin fecha</span>;
                        const d = g.first ? Math.round((new Date(plan).getTime() - new Date(g.first).getTime()) / 86400000) : 0;
                        return <>
                          <span className={d > 0 ? 'bad-text' : ''}>{fmtDate(plan, 'es-ES')}</span>
                          {g.planned < g.quantity && <small className="block warn-text">falta en parte</small>}
                        </>;
                      })()}</td>
                      <td className="num">{(() => { const d = daysLate(g.first, lastPlanned(g)); return d ? <b className="bad-text">{`${d} d`}</b> : <span className="muted">—</span>; })()}</td>
                      <td><DateRail es due={g.first} planned={lastPlanned(g)} scale={escala} /></td>
                      <td className="c-act" onClick={(e) => e.stopPropagation()}><OrderDocs poNumber={g.doc_num} es compact /></td>
                    </tr>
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
