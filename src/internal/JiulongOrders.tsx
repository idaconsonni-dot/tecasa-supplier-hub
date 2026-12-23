import { Fragment, useMemo, useState } from 'react';
import { groupByPo, lineStates } from '../calc';
import { useStore } from '../store';
import { ActionButton, Badge, Chips, Empty, Search, useToast } from '../ui';
import { StatusChip, daysLate, isShipped, lineStatus, orderStatus, statusRank, type LineStatus } from '../status';
import { fmt, fmtDate, matches, plural, today } from '../utils';
import { OrderDocs } from '../OrderDocs';
import { useSort } from '../sort';

type F = 'pend' | 'all' | 'requests' | 'changes' | 'late' | 'off' | 'nodate' | 'noconf';

/** Inicio deja aquí el estado que quiere ver al pulsar una de sus cifras. */
export const FILTRO_KEY = 'pedidos-filtro';

export function JiulongOrders({ go }: { go: (r: string) => void }) {
  const store = useStore();
  const toast = useToast();
  const states = useMemo(() => lineStates(store.poLines, store.plans, store.dateRequests), [store.poLines, store.plans, store.dateRequests]);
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
  /** Unidades de cada estado, para pintar de un vistazo cómo va el pedido. */
  const reparto = (g: (typeof groups)[number]) => {
    const r: Record<LineStatus, number> = { late: 0, off: 0, nodate: 0, ok: 0, shipped: 0 };
    g.lines.forEach((l) => { r[lineStatus(l)] += Number(l.line.open_quantity); });
    return r;
  };
  /** Lo que urge primero: lo vencido, luego lo que viene antes, y al final lo enviado. */
  const urgencia = (g: (typeof groups)[number]) => {
    const peso: Record<LineStatus, number> = { late: 0, off: 1, nodate: 2, ok: 3, shipped: 4 };
    return [peso[estado(g)], vencida(g) ?? primeraPedida(g) ?? '9999'] as const;
  };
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
  /** Dar por buenas las fechas de un pedido que llegan más tarde de lo pedido. */
  const aceptar = async (g: (typeof groups)[number]) => {
    const ids = g.lines
      .filter((l) => lineStatus(l) === 'off')
      .flatMap((l) => l.batches.filter((b) => l.line.due_date && b.planned_ready_date > l.line.due_date).map((b) => b.id));
    const r = await store.acceptPlannedDates(ids);
    if (!r.ok) toast(r.error, 'error');
  };

  const porUrgencia = [...list].sort((a, b) => {
    const [pa, fa] = urgencia(a); const [pb, fb] = urgencia(b);
    return pa - pb || String(fa).localeCompare(String(fb));
  });
  const { sorted, by } = useSort(porUrgencia, {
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
              <thead><tr><th>{by('order', 'Pedido')}</th><th>{by('refs', 'Mercancía')}</th><th>{by('status', 'Cómo va')}</th><th>{by('due', 'Fechas')}</th><th className="c-act">Docs</th></tr></thead>
              <tbody>
                {sorted.map((g) => (
                  <Fragment key={g.doc_num}>
                    <tr className="clickable" onClick={() => go('pedidos/' + g.doc_num)}>
                      <td>
                        <b className="ped-num">{g.doc_num}</b>
                        <small className="block muted">{g.lines[0]?.line.order_date ? fmtDate(g.lines[0].line.order_date, 'es-ES') : 'Pendiente de SAP'}</small>
                      </td>
                      <td title={g.refs.join(', ')}>
                        <span className="ped-ref">{g.refs[0]}{g.refs.length > 1 ? ` +${g.refs.length - 1}` : ''}</span>
                        <small className="block muted">{fmt(g.quantity)} uds</small>
                      </td>
                      <td className="estado">
                        {(() => {
                          const r = reparto(g);
                          const total = Object.values(r).reduce((n, x) => n + x, 0) || 1;
                          const trozos: [LineStatus, string][] = [['late', 'Tarde'], ['off', 'Más tarde de lo pedido'], ['nodate', 'Sin fecha'], ['ok', 'En plazo'], ['shipped', 'Enviado']];
                          const cuantas = (st: LineStatus) => g.lines.filter((l) => lineStatus(l) === st).length;
                          const peor = estado(g);
                          return <>
                            <div className="barra-estado" title={trozos.filter(([k]) => r[k] > 0).map(([k, t]) => `${t}: ${fmt(r[k])} uds`).join(' · ')}>
                              {trozos.map(([k]) => r[k] > 0 && <i key={k} className={'tr-' + k} style={{ width: `${(r[k] / total) * 100}%` }} />)}
                            </div>
                            <div className="estado-linea">
                              <StatusChip es status={peor} />
                              <small className="muted">{cuantas(peor)} de {plural(g.lines.length, 'línea')}</small>
                              {hasPendingRequest(g) && <Badge tone="bad">Por aprobar</Badge>}
                              {peor === 'off' && (
                                <span onClick={(e) => e.stopPropagation()}>
                                  <ActionButton className="mini-link" busyText="…" onClick={() => aceptar(g)}>nos vale</ActionButton>
                                </span>
                              )}
                            </div>
                          </>;
                        })()}
                      </td>
                      <td className="fechas-col">{(() => {
                        const plan = lastPlanned(g);
                        const falta = sinFechaDe(g);
                        const d = retrasoDe(g);
                        const tarde = estado(g) === 'late';
                        const venc = tarde ? vencida(g) : null;
                        return <>
                          <span className="mono">
                            {fmtDate(primeraPedida(g), 'es-ES')}
                            <span className="flecha">→</span>
                            {plan
                              ? <b className={tarde ? 'bad-text' : d > 0 ? 'warn-text' : 'ok-text'}>{fmtDate(venc ?? plan, 'es-ES')}</b>
                              : <b className="warn-text">sin fecha</b>}
                          </span>
                          <small className="block">
                            {tarde && <span className="bad-text">{d ? `${d} días tarde` : 'venció sin salir'}</span>}
                            {!tarde && d > 0 && (estado(g) === 'off'
                              ? <span className="warn-text">{d} días más tarde de lo pedido</span>
                              : <span className="muted">fecha acordada</span>)}
                            {!tarde && d === 0 && plan && !falta && <span className="muted">en plazo</span>}
                            {falta > 0 && <span className="warn-text">{tarde || d > 0 ? ' · ' : ''}faltan {fmt(falta)} uds por fechar</span>}
                          </small>
                        </>;
                      })()}</td>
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
