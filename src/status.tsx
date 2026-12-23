import type { LineState } from './calc';
import { fmtDate, today } from './utils';

/** Estado de una línea de pedido, en el orden que manda. */
export type LineStatus = 'shipped' | 'nodate' | 'late' | 'off' | 'ok';

/** Una línea está enviada cuando SAP ya la cerró, o cuando todo lo planificado salió en un envío. */
export const isShipped = (state: LineState) =>
  state.line.open_quantity <= 0 ||
  (state.remaining === 0 && state.batches.length > 0 && state.batches.every((p) => p.status !== 'planned' && p.status !== 'ready'));

export function lineStatus(state: LineState): LineStatus {
  if (isShipped(state)) return 'shipped';
  const planned = state.batches.map((p) => p.planned_ready_date).sort().at(-1) ?? null;
  const due = state.line.due_date ?? null;
  // Mientras quede algo sin fecha, lo que hace falta es la fecha.
  if (state.remaining > 0 || !planned) return 'nodate';
  const inShipment = state.batches.every((p) => p.status !== 'planned' && p.status !== 'ready');
  // Tarde = la fecha que dio Jiulong ya pasó y la mercancía no ha salido.
  if (planned < today() && !inShipment) return 'late';
  // Más tarde de lo pedido = hay fecha, todavía no ha llegado, pero es posterior a
  // la pedida. Si TECASA ya la dio por buena, deja de avisar: es la fecha acordada.
  if (due && planned > due && !state.agreed) return 'off';
  return 'ok';
}

const ORDER: LineStatus[] = ['late', 'nodate', 'off', 'ok', 'shipped'];

/** El estado de un pedido es el peor de sus líneas. */
export function orderStatus(lines: LineState[]): LineStatus {
  const all = lines.map((l) => lineStatus(l));
  return ORDER.find((s) => all.includes(s)) ?? 'ok';
}

export const statusRank = (s: LineStatus) => ORDER.indexOf(s);

const LABEL: Record<LineStatus, { es: string; en: string; icon: string; cls: string }> = {
  late: { es: 'Tarde', en: 'Late', icon: '⏱', cls: 'st-late' },
  nodate: { es: 'Sin fecha', en: 'No date', icon: '●', cls: 'st-new' },
  off: { es: 'Más tarde de lo pedido', en: 'Later than asked', icon: '⚠', cls: 'st-risk' },
  ok: { es: 'En plazo', en: 'On time', icon: '✓', cls: 'st-ok' },
  shipped: { es: 'Enviado', en: 'Shipped', icon: '⛴', cls: 'st-shipped' },
};

export function StatusChip({ status, es }: { status: LineStatus; es?: boolean }) {
  const l = LABEL[status];
  return <span className={`st ${l.cls}`}><span aria-hidden>{l.icon}</span>{es ? l.es : l.en}</span>;
}

export const statusLabel = (s: LineStatus, es?: boolean) => (es ? LABEL[s].es : LABEL[s].en);

/** Días de retraso de la fecha planificada respecto a la pedida. */
export const daysLate = (due: string | null | undefined, planned: string | null) => {
  if (!due || !planned || planned <= due) return 0;
  return Math.round((new Date(planned).getTime() - new Date(due).getTime()) / 86400000);
};

/** La etiqueta va centrada en su marca, pero sin salirse del carril. */
const inside = (pct: string) => `${Math.min(Math.max(parseFloat(pct), 17), 83)}%`;

interface RailProps { due: string | null | undefined; planned: string | null; need?: string | null; big?: boolean; es?: boolean; scale?: RailScale }

/** Escala común a varias filas: así un retraso de 45 días se ve cuatro veces más largo que uno de 10. */
export interface RailScale { from: number; to: number }
const MS = (d: string) => new Date(d + 'T12:00:00Z').getTime();

/** Calcula una escala única para una lista de pedidos, con un poco de margen a los lados. */
export function railScale(rows: (string | null | undefined)[]): RailScale | undefined {
  const ms = rows.filter(Boolean).map((d) => MS(d as string));
  ms.push(MS(today()));
  const lo = Math.min(...ms);
  const hi = Math.max(...ms);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi === lo) return undefined;
  const pad = (hi - lo) * 0.06;
  return { from: lo - pad, to: hi + pad };
}

/** Carril de fechas: pedida (rectángulo), planificada (punto), hoy (línea naranja), necesidad interna (rombo). */
export function DateRail({ due, planned, need, big, es, scale }: RailProps) {
  const t = today();
  const dates = [due, planned, need, t].filter(Boolean) as string[];
  if (!dates.length) return <div className={'rail' + (big ? ' big' : '')}><div className="rail-line" /></div>;
  const ms = MS;
  const lo = Math.min(...dates.map(ms));
  const hi = Math.max(...dates.map(ms));
  const pad = Math.max((hi - lo) * 0.12, 86400000);
  const from = scale ? scale.from : lo - pad;
  const to = scale ? scale.to : hi + pad;
  const at = (d: string) => `${Math.min(Math.max(((ms(d) - from) / (to - from)) * 100, 0), 100).toFixed(2)}%`;
  const late = Boolean(due && planned && planned > due);
  const span = due && planned ? { left: at(planned < due ? planned : due), width: `calc(${at(planned > due ? planned : due)} - ${at(planned < due ? planned : due)})` } : null;

  return (
    <div className={'rail' + (big ? ' big' : '')}>
      <div className="rail-line" />
      {span && <div className={'rail-span ' + (late ? 'late' : 'ok')} style={span} />}
      <div className="rail-today" style={{ left: at(t) }} title={es ? 'Hoy' : 'Today'} />
      {need && <div className="rail-need" style={{ left: at(need) }} title={es ? 'Fecha que necesita TECASA' : 'TECASA internal need'} />}
      {due && <div className="rail-req" style={{ left: at(due) }} title={(es ? 'Fecha pedida ' : 'Requested ') + fmtDate(due, es ? 'es-ES' : 'en-GB')} />}
      <div
        className={'rail-dot' + (planned ? (late ? ' late' : '') : ' none')}
        style={{ left: planned ? at(planned) : '92%' }}
        title={planned ? (es ? 'Fecha de Jiulong ' : 'Planned ') + fmtDate(planned, es ? 'es-ES' : 'en-GB') : es ? 'Sin fecha' : 'No plan'}
      />
      {big && due && (
        <div className="rail-label" style={{ left: inside(at(due)), top: 38 }}>{es ? 'PEDIDA' : 'REQUESTED'}<b>{fmtDate(due, es ? 'es-ES' : 'en-GB')}</b></div>
      )}
      {big && (
        <div className="rail-label" style={{ left: inside(planned ? at(planned) : '92%'), top: 0 }}>
          {planned ? (es ? 'JIULONG' : 'PLANNED') : es ? 'SIN FECHA' : 'NO PLAN'}
          {planned && <b>{fmtDate(planned, es ? 'es-ES' : 'en-GB')}</b>}
        </div>
      )}
    </div>
  );
}

const BAND_ORDER: LineStatus[] = ['late', 'nodate', 'off', 'ok', 'shipped'];
const BAND_CLS: Record<LineStatus, string> = { late: 'late', nodate: 'new', off: 'risk', ok: 'ok', shipped: 'shipped' };

/** Cuántos pedidos hay en cada estado, pintados como una sola cinta. */
export function StatusBand({ counts, es, onPick, hint }: { counts: Record<LineStatus, number>; es?: boolean; onPick?: (s: LineStatus) => void; hint?: Partial<Record<LineStatus, string>> }) {
  const total = BAND_ORDER.reduce((t, k) => t + counts[k], 0) || 1;
  return (
    <section className="band">
      <div className="band-bar" role="img" aria-label={es ? 'Reparto de los pedidos por estado' : 'Orders by status'}>
        {BAND_ORDER.filter((k) => counts[k] > 0).map((k) => (
          <i key={k} className={'band-seg ' + BAND_CLS[k]} style={{ width: `${(counts[k] / total) * 100}%` }} title={`${counts[k]} ${statusLabel(k, es)}`} />
        ))}
      </div>
      <div className="band-keys">
        {BAND_ORDER.map((k) => (
          <button key={k} className={'band-key ' + BAND_CLS[k]} onClick={() => onPick?.(k)} title={hint?.[k]} disabled={!onPick}>
            <i aria-hidden>{LABEL[k].icon}</i>
            <b className="mono">{counts[k]}</b>
            <span>{statusLabel(k, es)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** El estado de cada pedido, contado. */
export function countOrders(groups: { lines: LineState[]; doc_num: number }[]) {
  const out: Record<LineStatus, number> = { late: 0, nodate: 0, off: 0, ok: 0, shipped: 0 };
  groups.forEach((g) => { out[orderStatus(g.lines)]++; });
  return out;
}

export function RailLegend({ es, need }: { es?: boolean; need?: boolean }) {
  return (
    <div className="rail-legend">
      <span><i className="k-req" />{es ? 'Pedida' : 'Requested'}</span>
      <span><i className="k-plan" />{es ? 'Jiulong' : 'Planned'}</span>
      <span><i className="k-late" />{es ? 'Retraso' : 'Delay'}</span>
      <span><i className="k-today" />{es ? 'Hoy' : 'Today'}</span>
      {need && <span><i className="k-need" />{es ? 'Lo necesita un cliente' : 'Internal need'}</span>}
    </div>
  );
}
