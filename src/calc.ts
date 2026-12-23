import type { Data } from './store';
import type { Plan, PoLine, Shipment , PlanDateRequest } from './types';
import { addDays, lineKey, today } from './utils';

export function plansByLine(plans: Plan[]) {
  const m = new Map<string, Plan[]>();
  plans.forEach((p) => {
    const k = lineKey(p.sap_doc_entry, p.sap_line_num);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(p);
  });
  return m;
}

export interface LineState {
  line: PoLine;
  batches: Plan[];
  planned: number;
  remaining: number;
  late: boolean; // a batch is later than the SAP date
  pastDue: boolean; // SAP date passed and not everything is in a shipment
  needsDate: boolean;
  /** TECASA ya dio por buena la fecha de Jiulong aunque sea posterior a la pedida. */
  agreed: boolean;
}

export function lineStates(poLines: PoLine[], plans: Plan[], requests: PlanDateRequest[] = []): LineState[] {
  const byLine = plansByLine(plans);
  // Una fecha queda acordada cuando TECASA la acepta, venga de una petición de
  // Jiulong o de un "nos vale" dado desde aquí.
  const aceptadas = new Set(requests.filter((r) => r.status === 'accepted').map((r) => `${r.plan_id}|${r.requested_date}`));
  const t = today();
  return poLines.map((line) => {
    const batches = (byLine.get(lineKey(line.doc_entry, line.line_num)) ?? []).sort((a, b) => a.planned_ready_date.localeCompare(b.planned_ready_date));
    const planned = batches.reduce((s, b) => s + b.planned_quantity, 0);
    const remaining = Math.max(0, line.open_quantity - planned);
    const late = batches.some((b) => line.due_date && b.planned_ready_date > line.due_date);
    const unshipped = batches.some((b) => b.status === 'planned' || b.status === 'ready') || remaining > 0;
    const tardias = batches.filter((b) => line.due_date && b.planned_ready_date > line.due_date);
    const agreed = tardias.length > 0 && tardias.every((b) => aceptadas.has(`${b.id}|${b.planned_ready_date}`));
    return { line, batches, planned, remaining, late, pastDue: Boolean(line.due_date && line.due_date < t && unshipped), needsDate: remaining > 0, agreed };
  });
}

/** Batches whose SAP order line is still open (closed lines have been received). */
export function openLinePlans(d: Pick<Data, 'poLines' | 'plans'>) {
  const open = new Set(d.poLines.map((l) => lineKey(l.doc_entry, l.line_num)));
  return d.plans.filter((p) => open.has(lineKey(p.sap_doc_entry, p.sap_line_num)));
}

export const isShouldBeReady = (p: Plan) => p.status === 'planned' && p.planned_ready_date <= today();
export const isReady = (p: Plan) => p.status === 'ready';
export const shipmentQty = (s: Shipment) => s.shipment_lines.reduce((a, l) => a + l.shipped_quantity, 0);
export const hasDoc = (s: Shipment, type: string) => s.shipment_documents.some((d) => d.document_type === type);
export const supplierDocsDone = (s: Shipment) => hasDoc(s, 'commercial_invoice') && hasDoc(s, 'packing_list');
export const isOpenShipment = (s: Shipment) => !['arrived', 'closed', 'cancelled'].includes(s.status);

/** Allocate stock, then on-time purchases, to each customer line by due date. */
export function coverageRows(d: Data) {
  const relevant = new Map(d.needs.map((n) => [n.item_code, n]));
  const stock: Record<string, number> = {};
  d.needs.forEach((n) => (stock[n.item_code] = n.on_hand));
  const purchases: Record<string, (PoLine & { left: number })[]> = {};
  d.allPoLines.forEach((p) => (purchases[p.item_code] ??= []).push({ ...p, left: p.open_quantity }));
  Object.values(purchases).forEach((a) => a.sort((x, y) => String(x.due_date).localeCompare(String(y.due_date))));
  return d.sales
    .filter((s) => relevant.has(s.item_code))
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    .map((s) => {
      let need = s.open_quantity;
      const fromStock = Math.max(0, Math.min(stock[s.item_code] || 0, need));
      stock[s.item_code] = (stock[s.item_code] || 0) - fromStock;
      need -= fromStock;
      let fromPurchase = 0;
      for (const p of purchases[s.item_code] ?? []) {
        if (need <= 0) break;
        if (p.due_date && s.due_date && p.due_date > s.due_date) continue;
        const used = Math.min(p.left, need);
        p.left -= used;
        fromPurchase += used;
        need -= used;
      }
      return { ...s, fromStock, fromPurchase, shortage: need };
    });
}

/** Plazos medidos con los datos de SAP de Jiulong:
 *  del pedido a la fecha que da Jiulong, 65 días de mediana (47 líneas);
 *  del pedido a la entrada en almacén, 92 días de mediana (16 líneas recibidas).
 *  Se redondea a 60 de fabricación + 30 de barco. */
export const FACTORY_DAYS = 60;
export const TRANSIT_DAYS = 30;
export const LEAD_DAYS = FACTORY_DAYS + TRANSIT_DAYS;

export function weeklyNeeds(d: Data) {
  const coverage = coverageRows(d);
  const byNeed = new Map(d.needs.map((n) => [n.item_code, n]));
  const codes = [...new Set(coverage.filter((x) => x.shortage > 0).map((x) => x.item_code))];
  return codes
    .map((code) => {
      const sales = d.sales.filter((x) => x.item_code === code);
      const pos = d.allPoLines.filter((x) => x.item_code === code);
      const demand = sales.reduce((s, x) => s + x.open_quantity, 0);
      const onHand = byNeed.get(code)?.on_hand ?? 0;
      const openPo = pos.reduce((s, x) => s + x.open_quantity, 0);
      const firstNeed = sales.map((x) => x.due_date).filter(Boolean).sort()[0] ?? null;
      return {
        code,
        description: sales[0]?.description ?? '',
        demand,
        fromStock: Math.min(onHand, demand),
        openPo,
        suggested: Math.max(0, demand - onHand - openPo),
        firstNeed,
        orders: new Set(sales.map((x) => x.doc_num)).size,
        addedManually: Boolean(byNeed.get(code)?.added_manually),
        // cuándo hay que lanzar el pedido y para cuándo tiene que estar listo en fábrica
        orderBy: firstNeed ? addDays(firstNeed, -LEAD_DAYS) : null,
        readyBy: firstNeed ? addDays(firstNeed, -TRANSIT_DAYS) : null,
        customers: [...new Set(sales.map((x) => x.customer_name).filter(Boolean))] as string[],
        latePos: pos.filter((p) => !p.due_date || (firstNeed && p.due_date > firstNeed)),
      };
    })
    .sort((a, b) => String(a.firstNeed).localeCompare(String(b.firstNeed)));
}

export interface PoGroup {
  doc_num: number;
  first: string | null;
  last: string | null;
  quantity: number;
  planned: number;
  lines: LineState[];
  refs: string[];
  late: boolean;
  pastDue: boolean;
}

export function groupByPo(states: LineState[]): PoGroup[] {
  const m = new Map<number, PoGroup>();
  states.forEach((s) => {
    const g = m.get(s.line.doc_num) ?? { doc_num: s.line.doc_num, first: s.line.due_date, last: s.line.due_date, quantity: 0, planned: 0, lines: [], refs: [], late: false, pastDue: false };
    g.quantity += s.line.open_quantity;
    g.planned += s.planned;
    g.lines.push(s);
    if (!g.refs.includes(s.line.item_code)) g.refs.push(s.line.item_code);
    if (s.line.due_date && (!g.first || s.line.due_date < g.first)) g.first = s.line.due_date;
    if (s.line.due_date && (!g.last || s.line.due_date > g.last)) g.last = s.line.due_date;
    g.late ||= s.late;
    g.pastDue ||= s.pastDue;
    m.set(s.line.doc_num, g);
  });
  return [...m.values()].sort((a, b) => String(a.first).localeCompare(String(b.first)));
}
