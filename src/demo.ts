import type { Data } from './store';
import type { PoLine } from './types';

const addDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

export function demoData(): Data {
  const now = new Date().toISOString();
  const po = (doc_num: number, line_num: number, item_code: string, description: string, due: number, qty: number): PoLine => ({
    doc_entry: doc_num, line_num, doc_num, supplier_code: 'P00010', supplier_name: 'GD Jiulong', item_code, description,
    due_date: addDays(due), order_date: addDays(due - 60), drawing_edition: 'A_20261110', open_quantity: qty, unit_price: null, currency: null, warehouse_code: '01', source_updated_at: now,
  });
  const poLines = [
    po(2620031, 0, 'NT252AR/2', 'Thermostat NT252 adjustable', -4, 8640),
    po(2620031, 1, 'NT253VI', 'Thermostat NT253 violet', 10, 4320),
    po(2620034, 0, 'VC-TS 54 BR/1', 'Safety thermostat 54 brown', 24, 3000),
    po(2620034, 1, 'KT-172', 'Capillary thermostat KT-172', 30, 1200),
    po(2620036, 0, 'NT252AR/2', 'Thermostat NT252 adjustable', 45, 2160),
  ];
  const plan = (id: string, line: PoLine, qty: number, day: number, status: 'planned' | 'ready' | 'selected') => ({
    id, supplier_id: 'demo', sap_doc_entry: line.doc_entry, sap_line_num: line.line_num, sap_po_number: line.doc_num, item_code: line.item_code,
    ordered_open_quantity: line.open_quantity, planned_quantity: qty, planned_ready_date: addDays(day), status, supplier_notes: null, updated_at: now,
  });
  const plans = [
    plan('p1', poLines[0], 4320, -6, 'selected'),
    plan('p2', poLines[0], 4320, -1, 'planned'),
    plan('p3', poLines[1], 4320, 0, 'ready'),
    plan('p4', poLines[2], 1500, 20, 'planned'),
  ];
  return {
    poLines,
    allPoLines: poLines,
    plans,
    dateRequests: [],
    planChanges: [
      {
        id: 1, plan_id: 'p4', supplier_id: 'demo', sap_po_number: 2620034, item_code: 'VC-TS 54 BR/1',
        old_ready_date: addDays(15), new_ready_date: addDays(20), old_quantity: 1500, new_quantity: 1500,
        changed_by: 'demo-user', changed_by_name: 'Jiulong Export', is_delay: true, changed_at: now,
      },
    ],
    shipments: [
      {
        id: 's1', supplier_id: 'demo', shipment_number: 'SHP-DEMO-01', booking_reference: 'JL-2026-1007', invoice_number: 'JL-2026-1007', invoice_date: null, plastic_recycled_kg: null, plastic_non_recycled_kg: null, vessel_name: null, transport_mode: 'sea' as const,
        status: 'draft', estimated_departure_date: addDays(3), estimated_arrival_date: addDays(35), created_at: now,
        received_at: null, sap_receipt_numbers: null,
        shipment_lines: [{ shipped_quantity: 4320, plan_line_id: 'p1', production_plan_lines: { sap_po_number: 2620031, item_code: 'NT252AR/2', planned_quantity: 4320 } }],
        shipment_documents: [{ id: 'd1', document_type: 'commercial_invoice', file_name: 'Invoice JL-2026-1007.pdf', storage_path: '' }],
      },
    ],
    mailDocs: [
      { id: 'md1', file_name: 'CI20261220(BY SEA).pdf', storage_path: '', guessed_type: 'commercial_invoice' as const, guessed_invoice: '20261220', guessed_reference: null, extracted: null, from_address: 'export@gd-jiulong.com', subject: 'CI&PL for PO 2620036', received_at: now, status: 'pending' as const, shipment_id: null, reason: 'Todavía no hay ningún envío con la factura 20261220.' },
      { id: 'md2', file_name: 'TECASA PL(BY SEA).pdf', storage_path: '', guessed_type: 'packing_list' as const, guessed_invoice: '20261220', guessed_reference: null, extracted: null, from_address: 'export@gd-jiulong.com', subject: 'CI&PL for PO 2620036', received_at: now, status: 'pending' as const, shipment_id: null, reason: 'Todavía no hay ningún envío con la factura 20261220.' },
    ],
    mailFindings: [
      { id: 'mf1', graph_id: null, shipment_id: 's1', field: 'estimated_arrival_date', value: addDays(41), status: 'pending', created_at: now },
      { id: 'mf2', graph_id: null, shipment_id: 's1', field: 'vessel_name', value: 'MSC ALTAIR', status: 'pending', created_at: now },
    ],
    prices: [
      { id: 'pr1', supplier_id: 'demo', item_code: 'NT252AR/2', current_price: 1.35, previous_price: null, proposed_price: 1.42, proposed_at: now, currency: 'EUR', change_status: 'pending', review_decision: null, changed_at: now },
      { id: 'pr2', supplier_id: 'demo', item_code: 'NT253VI', current_price: null, previous_price: null, currency: 'EUR', change_status: 'reviewed', review_decision: 'rejected', changed_at: now, rejected_price: 1.25, rejected_at: now },
    ],
    catalog: [
      { supplier_id: 'demo', item_code: 'KT-172', description: 'Capillary thermostat KT-172', drawing_url: null, first_ordered_at: now },
      { supplier_id: 'demo', item_code: 'NT252AR/2', description: 'Thermostat NT252 adjustable', drawing_url: null, first_ordered_at: now },
      { supplier_id: 'demo', item_code: 'NT253VI', description: 'Thermostat NT253 violet', drawing_url: null, first_ordered_at: now },
      { supplier_id: 'demo', item_code: 'VC-TS 54 BR/1', description: 'Safety thermostat 54 brown', drawing_url: null, first_ordered_at: now },
    ],
    confirmations: [],
    orderDocuments: [],
    sales: [
      { doc_entry: 1, line_num: 0, doc_num: 5101, customer_code: 'C001', customer_name: 'Cliente Demo A', item_code: 'NT252AR/2', description: 'Thermostat NT252 adjustable', due_date: addDays(15), open_quantity: 12000, source_updated_at: now },
      { doc_entry: 2, line_num: 0, doc_num: 5102, customer_code: 'C002', customer_name: 'Cliente Demo B', item_code: 'KT-172', description: 'Capillary thermostat KT-172', due_date: addDays(20), open_quantity: 2000, source_updated_at: now },
    ],
    needs: [
      { item_code: 'NT252AR/2', sales_demand: 12000, on_hand: 800, all_open_po: 10800, first_required_date: addDays(15), suggested_purchase_quantity: 400 },
      { item_code: 'KT-172', sales_demand: 2000, on_hand: 200, all_open_po: 1200, first_required_date: addDays(20), suggested_purchase_quantity: 600 },
    ],
    dismissals: [],
    todoDismissals: [],
    notes: [],
    otherNeeds: [
      { item_code: 'SP 121 KU/2', description: 'TERMOSTATO; 145+/-5ºC; 1000 MM', sales_demand: 400, on_hand: 0, all_open_po: 0, first_required_date: addDays(40), customers: 'DEMO CLIENTE, S.A.', suppliers: null, suggested_purchase_quantity: 400 },
    ],
  };
}
