export type Role = 'internal' | 'supplier';

export interface Profile {
  user_id: string;
  full_name: string;
  role: Role;
  supplier_id: string | null;
}

/** Open purchase order line in SAP (sap_purchase_supply). */
export interface PoLine {
  doc_entry: number;
  line_num: number;
  doc_num: number;
  supplier_code: string | null;
  supplier_name: string | null;
  item_code: string;
  description: string | null;
  due_date: string | null;
  order_date: string | null;
  /** SAP POR1.U_STEC_EDP: latest drawing edition for this line */
  drawing_edition?: string | null;
  open_quantity: number;
  unit_price: number | null;
  currency: string | null;
  warehouse_code: string | null;
  source_updated_at: string;
}

export interface SalesLine {
  doc_entry: number;
  line_num: number;
  doc_num: number;
  customer_code: string | null;
  customer_name: string | null;
  item_code: string;
  description: string | null;
  due_date: string | null;
  open_quantity: number;
  source_updated_at: string;
}

export type PlanStatus = 'planned' | 'ready' | 'selected' | 'shipped' | 'cancelled';

/** Production batch entered by the supplier for one SAP PO line. */
export interface Plan {
  id: string;
  supplier_id: string | null;
  sap_doc_entry: number;
  sap_line_num: number;
  sap_po_number: number | null;
  item_code: string | null;
  ordered_open_quantity: number | null;
  planned_quantity: number;
  planned_ready_date: string;
  status: PlanStatus;
  supplier_notes: string | null;
  updated_at: string;
}

export interface PlanDateRequest {
  id: string;
  plan_id: string;
  supplier_id: string;
  old_date: string;
  requested_date: string;
  status: 'pending' | 'accepted' | 'rejected';
  requested_by: string;
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  /** 'initial' = first confirmation later than TECASA's date; 'change' = change of a confirmed date */
  kind?: 'initial' | 'change';
  /** Delay of at most 7 days after TECASA's date: accepted without review */
  auto_accepted?: boolean;
  sap_doc_entry?: number | null;
  sap_line_num?: number | null;
}

export interface PlanChange {
  id: number;
  plan_id: string;
  supplier_id: string | null;
  sap_po_number: number | null;
  item_code: string | null;
  old_ready_date: string | null;
  new_ready_date: string | null;
  old_quantity: number | null;
  new_quantity: number | null;
  changed_by: string | null;
  changed_by_name: string | null;
  is_delay: boolean;
  changed_at: string;
}

export type ShipmentStatus = 'draft' | 'submitted' | 'booked' | 'shipped' | 'arrived' | 'closed' | 'cancelled';
export type DocType = 'commercial_invoice' | 'packing_list' | 'bill_of_lading' | 'other';

export interface ShipmentDoc {
  id: string;
  document_type: DocType;
  file_name: string;
  storage_path: string;
  created_at?: string;
}

export interface ShipmentLine {
  shipped_quantity: number;
  plan_line_id: string;
  production_plan_lines: { sap_po_number: number | null; item_code: string | null; planned_quantity: number } | null;
}

export type TransportMode = 'sea' | 'air' | 'courier' | 'road';

export interface Shipment {
  id: string;
  supplier_id: string;
  shipment_number: string;
  booking_reference: string | null;
  invoice_number: string | null;
  /** Fecha de la factura comercial, para la declaración de plásticos */
  invoice_date: string | null;
  plastic_recycled_kg: number | null;
  plastic_non_recycled_kg: number | null;
  vessel_name: string | null;
  /** Cómo viaja: barco, avión, courier o carretera. Lo pone quien lo sepa primero. */
  transport_mode: TransportMode | null;
  status: ShipmentStatus;
  estimated_departure_date: string | null;
  estimated_arrival_date: string | null;
  created_at: string;
  /** Date of the last SAP goods receipt, set by the SAP sync */
  received_at: string | null;
  /** SAP goods receipt numbers for this shipment, set by the SAP sync */
  sap_receipt_numbers: string | null;
  shipment_lines: ShipmentLine[];
  shipment_documents: ShipmentDoc[];
}

export interface Price {
  id: string;
  supplier_id: string;
  item_code: string;
  /** null when TECASA rejected the supplier's first price */
  current_price: number | null;
  previous_price: number | null;
  currency: 'EUR' | 'USD';
  change_status: 'pending' | 'reviewed';
  review_decision: 'accepted' | 'rejected' | null;
  changed_at: string;
  /** Lo que pide el proveedor. No es el precio en vigor hasta que TECASA lo acepta. */
  proposed_price?: number | null;
  proposed_at?: string | null;
  /** Price TECASA did not accept; shown to the supplier until they propose a new one */
  rejected_price?: number | null;
  rejected_at?: string | null;
}

export interface CatalogItem {
  supplier_id: string;
  item_code: string;
  description: string | null;
  drawing_url: string | null;
  /** Set the first time the reference appears on a Jiulong order; only these get a price. */
  first_ordered_at?: string | null;
}

export interface Need {
  item_code: string;
  sales_demand: number;
  on_hand: number;
  all_open_po: number;
  first_required_date: string | null;
  suggested_purchase_quantity: number;
  /** Marcada a mano como de Jiulong, aunque SAP no lo diga */
  added_manually?: boolean;
}

/** Reference with a shortage that has never been bought from Jiulong (internal only). */
export interface OtherNeed {
  item_code: string;
  description: string | null;
  sales_demand: number;
  on_hand: number;
  all_open_po: number;
  first_required_date: string | null;
  customers: string | null;
  suppliers: string | null;
  suggested_purchase_quantity: number;
}

/** Referencia que TECASA ha quitado de Compras. Vuelve a salir si hay que pedir más de lo quitado. */
export interface Dismissal {
  item_code: string;
  dismissed_quantity: number;
  note: string | null;
  dismissed_at: string;
}

/** Aviso que alguien ha quitado de la lista de inicio. Vuelve si cambian los datos que lo originan. */
export interface TodoDismissal {
  id: string;
  scope: string;
  todo_key: string;
  fingerprint: string;
  dismissed_at: string;
}

/** Nota de un pedido. La escriben TECASA o Jiulong y la ven los dos. */
export interface OrderNote {
  id: string;
  sap_po_number: number;
  body: string;
  author_side: 'tecasa' | 'supplier';
  author_name: string | null;
  created_at: string;
}

export interface PoDocument {
  id: string;
  supplier_id: string;
  sap_po_number: number;
  file_name: string;
  storage_path: string;
  created_at: string;
}

export interface PoConfirmation {
  id: string;
  supplier_id: string;
  sap_po_number: number;
  file_name: string;
  storage_path: string;
  created_at: string;
}

/** Lo que la app ha sacado de un correo del transitario y espera que TECASA confirme. */
export interface MailboxFinding {
  id: string;
  graph_id: string | null;
  shipment_id: string;
  field: 'estimated_departure_date' | 'estimated_arrival_date' | 'vessel_name';
  value: string;
  status: 'pending' | 'applied' | 'dismissed';
  created_at: string;
}

/** Un PDF que ha llegado por correo y todavía no está colgado de ningún envío. */
export interface MailboxDocument {
  id: string;
  file_name: string;
  storage_path: string;
  guessed_type: DocType | null;
  guessed_invoice: string | null;
  guessed_reference: string | null;
  /** Lo que pone dentro del PDF de la factura, cuando se ha podido leer. */
  extracted: {
    invoiceNumber: string | null; invoiceDate: string | null; incoterm: string | null;
    portOfLoading: string | null; currency: 'EUR' | 'USD' | null; totalQuantity: number | null;
    transportMode: TransportMode | null;
    lines: { po: number; itemCode: string; quantity: number; unitPrice: number | null }[];
  } | null;
  from_address: string | null;
  subject: string | null;
  received_at: string;
  status: 'pending' | 'filed' | 'dismissed';
  shipment_id: string | null;
  reason: string | null;
}
