import { Fragment, useMemo, useState } from 'react';
import { groupByPo, lineStates } from '../calc';
import { useStore } from '../store';
import { Badge, Chips, Empty, Search } from '../ui';
import { StatusChip, daysLate, isShipped, orderStatus, statusRank } from '../status';
import { fmt, fmtDate, matches, today } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { useSort } from '../sort';

type F = 'pend' | 'all' | 'requests' | 'changes' | 'late' | 'off' | 'nodate' | 'noconf';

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
    return store.dateRequests.some((r) => r.status === 'pending') ? 'requests' : 'pend';
  });
  const groups = groupByPo(states.filter((s) => matches(q, s.line.doc_num, s.line.item_code, s.line.description)));
  const noDate = (g: (typeof groups)[number]) => g.lines.some((l) => l.batches.length === 0);
  const hasConf = (g: (typeof groups)[number]) => store.confirmations.some((c) => c.sap_po_number === g.doc_num);
  const hasPendingRequest = (g: (typeof groups)[number]) => g.lines.some((line) => line.batches.some((batch) => store.dateRequests.some((request) => request.plan_id === batch.id && request.status === 'pending')));
  const hasChanges = (g: (typeof groups)[number]) => g.lines.some((line) => line.batches.some((batch) => store.planChanges.some((change) => change.plan_id === batch.id)));
  /** Solo cuenta lo que sigue abierto: una línea ya enviada no dice nada de cómo va el pedido. */
  const abiertas = (g: (typeof groups)[number]) => { const x = g.lines.filter((l) => !isShipped(l)); return x.length ? x : g.lines; };
  /** La fecha más tardía que ha dado Jiulong de lo que queda por salir. */
  const lastPlanned = (g: (typeof groups)[number]) => abiertas(g).flatMap((l) => l.batches.map((b) => b.planned_ready_date)).sort().at(-1) ?? null;
  /** Fecha pedida de lo que queda por salir, la más temprana. */
  const primeraPedida = (g: (typeof groups)[number]) => abiertas(g).map((l) => l.line.due_date).filter(Boolean).sort()[0] ?? null;
  /** El peor retraso entre las líneas abiertas, cada una contra su propia fecha pedida. */
  const retrasoDe = (g: (typeof groups)[number]) => Math.max(0, ...abiertas(g).map((l) => daysLate(l.line.due_date, l.batches.map((b) => b.planned_ready_date).sort().at(-1) ?? null)));
  /** Unidades que siguen sin fecha. */
  const sinFechaDe = (g: (typeof groups)[number]) => abiertas(g).reduce((n, l) => n + l.remaining, 0);
  /** La fecha que ya venció sin que saliera la mercancía: es la que pone el pedido en tarde. */
  const vencida = (g: (typeof groups)[number]) => abiertas(g)
    .flatMap((l) => l.batches.filter((b) => b.status === 'planned' || b.status === 'ready').map((b) => b.planned_ready_date))
    .filter((f) => f < today())
    .sort()[0] ?? null;
  const estado = (g: (typeof groups)[number]) => orderStatus(g.lines);
  /** Pendiente = todavía queda algo por salir de fábrica. */
  const pendiente = (g: (typeof groups)[number]) => estado(g) !== 'shipped';

  const cumple = (g: (typeof groups)[number]) =>
    f === 'all' ? true
    : f === 'pend' ? pendiente(g)
    : f === 'requests' ? hasPendingRequest(g)
    : f === 'changes' ? hasChanges(g)
    : f === 'late' ? estado(g) === 'late'
    : f === 'off' ? estado(g) === 'off'
    : f === 'noconf' ? !hasConf(g) && pendiente(g)
    : noDate(g) && pendiente(g);
  const list = groups.filter(cumple);

  const counts: [F, string, number][] = [
    ['requests', 'Fechas por aprobar', groups.filter(hasPendingRequest).length],
    ['pend', 'Pendientes', groups.filter(pendiente).length],
    ['late', 'Tarde', groups.filter((g) => estado(g) === 'late').length],
    ['nodate', 'Sin fecha de Jiulong', groups.filter((g) => noDate(g) && pendiente(g)).length],
    ['off', 'Más tarde de lo pedido', groups.filter((g) => estado(g) === 'off').length],
    ['changes', 'Fechas cambiadas', groups.filter(hasChanges).length],
    ['noconf', 'Sin confirmación', groups.filter((g) => !hasConf(g) && pendiente(g)).length],
    ['all', 'Todos', groups.length],
  ];
  // An empty filter is noise: keep it only if it is the one in use
  const filters = counts.filter(([key, , n]) => n > 0 || key === 'all' || key === 'pend' || key === f);
  const { sorted, by } = useSort(list, {
    order: (g) => g.doc_num, date: (g) => g.lines[0]?.line.order_date, refs: (g) => g.refs.length, units: (g) => g.quantity,
    planned: (g) => (g.quantity ? g.planned / g.quantity : 0), due: (g) => g.first,
    status: (g) => (hasPendingRequest(g) ? -1 : statusRank(estado(g))),
    retraso: (g) => -retrasoDe(g),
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
              <thead><tr><th>{by('order', 'Pedido SAP')}</th><th>{by('date', 'Fecha pedido')}</th><th>{by('refs', 'Referencias')}</th><th className="num">{by('units', 'Unidades')}</th><th>{by('status', 'Estado')}</th><th>{by('due', 'Pedida')}</th><th>{by('planned', 'Jiulong')}</th><th className="num">{by('retraso', 'Retraso')}</th><th className="c-act">Documentos</th></tr></thead>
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
                      <td className="mono fecha-col">{fmtDate(primeraPedida(g), 'es-ES')}</td>
                      <td className="mono fecha-col">{(() => {
                        const plan = lastPlanned(g);
                        const falta = sinFechaDe(g);
                        if (!plan) return <span className="warn-text">Sin fecha</span>;
                        const d = retrasoDe(g);
                        const tarde = estado(g) === 'late';
                        // Si va tarde, lo que importa es la fecha que ya venció, no la más lejana
                        const venc = tarde ? vencida(g) : null;
                        return <>
                          <span className={tarde ? 'bad-text' : d > 0 ? 'warn-text' : ''}>{fmtDate(venc ?? plan, 'es-ES')}</span>
                          {venc && <small className="block bad-text">venció sin salir{venc !== plan ? ` · resto ${fmtDate(plan, 'es-ES')}` : ''}</small>}
                          {falta > 0 && <small className="block warn-text">falta en parte</small>}
                        </>;
                      })()}</td>
                      <td className="num">{(() => { const d = retrasoDe(g); return d ? <b className={estado(g) === 'late' ? 'bad-text' : 'warn-text'}>{`${d} d`}</b> : <span className="muted">—</span>; })()}</td>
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
