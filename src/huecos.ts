import type { Plan, PoLine } from './types';

export const claveLinea = (l: Pick<PoLine, 'doc_entry' | 'line_num'>) => `${l.doc_entry}-${l.line_num}`;

/** Unidades de una línea de SAP que todavía no están planificadas. */
export function hueco(plans: Plan[], l: PoLine, yaPuesto = 0) {
  const planificado = plans
    .filter((p) => p.sap_doc_entry === l.doc_entry && p.sap_line_num === l.line_num && p.status !== 'cancelled')
    .reduce((n, p) => n + Number(p.planned_quantity), 0);
  return Math.max(0, Number(l.open_quantity) - planificado - yaPuesto);
}

/**
 * Otros pedidos abiertos con la misma referencia donde cabe lo que la fábrica
 * ha hecho de más, del más antiguo al más nuevo.
 */
export function otrosPedidosCon(poLines: PoLine[], plans: Plan[], l: PoLine) {
  return poLines
    .filter((o) => o.item_code === l.item_code && claveLinea(o) !== claveLinea(l) && hueco(plans, o) > 0)
    .sort((a, b) => String(a.due_date ?? '9999').localeCompare(String(b.due_date ?? '9999')));
}
