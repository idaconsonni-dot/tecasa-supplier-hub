import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DOCS_BUCKET, JIULONG_SAP_CODE, supabase } from './supabase';
import type { CatalogItem, DocType, Need, PoConfirmation, PoDocument, PoLine, Plan, PlanChange, PlanDateRequest, Price, Profile, SalesLine, Shipment, ShipmentStatus, OtherNeed, Dismissal, OrderNote, MailboxFinding, MailboxDocument, TodoDismissal } from './types';
import { demoData } from './demo';
import { claveLinea, hueco as huecoDeLinea, otrosPedidosCon } from './huecos';

export interface Data {
  poLines: PoLine[]; // Jiulong open PO lines
  allPoLines: PoLine[]; // all suppliers (internal only)
  sales: SalesLine[];
  needs: Need[];
  otherNeeds: OtherNeed[];
  dismissals: Dismissal[];
  notes: OrderNote[];
  plans: Plan[];
  planChanges: PlanChange[];
  dateRequests: PlanDateRequest[];
  shipments: Shipment[];
  prices: Price[];
  catalog: CatalogItem[];
  confirmations: PoConfirmation[];
  orderDocuments: PoDocument[];
  mailFindings: MailboxFinding[];
  mailDocs: MailboxDocument[];
  todoDismissals: TodoDismissal[];
}

const empty: Data = { poLines: [], allPoLines: [], sales: [], needs: [], otherNeeds: [], dismissals: [], notes: [], plans: [], planChanges: [], dateRequests: [], shipments: [], prices: [], catalog: [], confirmations: [], orderDocuments: [], mailFindings: [], mailDocs: [], todoDismissals: [] };

type Result = { ok: true } | { ok: false; error: string };
const ok: Result = { ok: true };
const fail = (error: string): Result => ({ ok: false, error });

interface Store extends Data {
  profile: Profile;
  demo: boolean;
  /** true while an internal user previews the supplier portal (read-only) */
  readOnly: boolean;
  loading: boolean;
  loadedAt: Date | null;
  reload: () => Promise<void>;
  savePlan: (line: PoLine, quantity: number, readyDate: string, planId?: string) => Promise<Result>;
  deletePlan: (planId: string) => Promise<Result>;
  markPlanReady: (planId: string) => Promise<Result>;
  requestPlanDateChange: (plan: Plan, requestedDate: string) => Promise<Result>;
  reviewPlanDateRequest: (request: PlanDateRequest, decision: 'accepted' | 'rejected') => Promise<Result>;
  setDates: (items: { line: PoLine; date: string; planId?: string; quantity: number }[]) => Promise<{ saved: number; failed: number }>;
  /** `newLines` are articles with no ready date yet: a batch is created for them using the shipping date. */
  createShipment: (input: { plans: { id: string; quantity: number }[]; newLines?: { line: PoLine; quantity: number }[]; invoiceNumber: string; etd: string; invoice?: File | null; packing?: File | null }) => Promise<Result>;
  uploadDoc: (shipment: Shipment, type: DocType, file: File) => Promise<Result>;
  uploadConfirmation: (poNumber: number, file: File) => Promise<Result>;
  uploadPoDocument: (poNumber: number, file: File) => Promise<Result>;
  openDoc: (path: string) => Promise<void>;
  /** Baja un documento del almacén para trabajar con él aquí (p. ej. reconocer su texto). */
  downloadDoc: (path: string) => Promise<{ data: Blob | null; error: unknown }>;
  updateShipment: (id: string, patch: Partial<Pick<Shipment, 'booking_reference' | 'invoice_number' | 'invoice_date' | 'plastic_recycled_kg' | 'plastic_non_recycled_kg' | 'vessel_name' | 'transport_mode' | 'estimated_departure_date' | 'estimated_arrival_date' | 'status'>>) => Promise<Result>;
  cancelShipment: (shipment: Shipment) => Promise<Result>;
  /** Mete en un envío los artículos que van en él. */
  addShipmentGoods: (shipmentId: string, items: { line: PoLine; quantity: number }[]) => Promise<Result>;
  /** Saca un artículo del envío. El lote vuelve a estar disponible. */
  removeShipmentGoods: (shipmentId: string, planLineId: string) => Promise<Result>;
  savePrice: (itemCode: string, price: number, currency: 'EUR' | 'USD') => Promise<Result>;
  /** Varios precios de una vez (importación de Excel). Devuelve cuántos se guardaron. */
  savePrices: (rows: { itemCode: string; price: number; currency: 'EUR' | 'USD' }[]) => Promise<Result & { saved?: number }>;
  reviewPrice: (price: Price, decision: 'accepted' | 'rejected') => Promise<Result>;
  addOrderNote: (poNumber: number, body: string) => Promise<Result>;
  markJiulongItem: (itemCode: string, yes: boolean) => Promise<Result>;
  deleteOrderNote: (id: string) => Promise<Result>;
  dismissPurchase: (itemCode: string, quantity: number) => Promise<Result>;
  undismissPurchase: (itemCode: string) => Promise<Result>;
  /** Quita un aviso de la lista de inicio. Vuelve a salir si cambia su contenido. */
  /** Dar por buena la fecha de Jiulong aunque sea posterior a la pedida. */
  acceptPlannedDates: (planIds: string[]) => Promise<Result>;
  dismissTodo: (key: string, fingerprint: string) => Promise<Result>;
  /** Devuelve a la lista todos los avisos quitados. */
  restoreTodos: () => Promise<Result>;
  decideFinding: (finding: MailboxFinding, accept: boolean) => Promise<Result>;
  fileMailDoc: (doc: MailboxDocument, to: { shipmentId: string; type: DocType } | null) => Promise<Result>;
  /** Crea un envío a partir de un documento que llegó por correo y se lo cuelga. */
  shipmentFromMailDoc: (doc: MailboxDocument) => Promise<Result>;
  updateName: (name: string) => Promise<Result>;
  changePassword: (password: string) => Promise<Result>;
}

const Ctx = createContext<Store | null>(null);
export const useStore = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error('Store missing');
  return s;
};

const PO_FIELDS = 'doc_entry,line_num,doc_num,supplier_code,supplier_name,item_code,description,due_date,order_date,drawing_edition,open_quantity,unit_price,currency,warehouse_code,source_updated_at';
const num = <T,>(rows: T[] | null, keys: (keyof T)[]) =>
  (rows ?? []).map((r) => {
    const o = { ...r } as Record<string, unknown>;
    keys.forEach((k) => (o[k as string] = o[k as string] === null ? null : Number(o[k as string])));
    return o as T;
  });

async function loadAll(profile: Profile): Promise<Data> {
  const internal = profile.role === 'internal';
  const [po, plans, ships, prices, catalog, sales, needs, otherNeeds, confs, poDocs, changes, dateRequests, dismissals, notes, mailFindings, mailDocs, todoDismissals] = await Promise.all([
    internal
      ? supabase.from('sap_purchase_supply').select(PO_FIELDS).order('due_date', { ascending: true }).limit(5000)
      : supabase.from('sap_purchase_supply').select(PO_FIELDS).eq('supplier_code', JIULONG_SAP_CODE).order('due_date', { ascending: true }).limit(2000),
    supabase
      .from('production_plan_lines')
      .select('id,supplier_id,sap_doc_entry,sap_line_num,sap_po_number,item_code,ordered_open_quantity,planned_quantity,planned_ready_date,status,supplier_notes,updated_at')
      .not('sap_doc_entry', 'is', null)
      .neq('status', 'cancelled')
      .order('planned_ready_date', { ascending: true }),
    supabase
      .from('shipments')
      .select('id,supplier_id,shipment_number,booking_reference,invoice_number,invoice_date,plastic_recycled_kg,plastic_non_recycled_kg,vessel_name,transport_mode,status,estimated_departure_date,estimated_arrival_date,created_at,received_at,sap_receipt_numbers,shipment_lines(shipped_quantity,plan_line_id,production_plan_lines(sap_po_number,item_code,planned_quantity)),shipment_documents(id,document_type,file_name,storage_path,created_at)')
      .order('created_at', { ascending: false }),
    supabase.from('supplier_prices').select('id,supplier_id,item_code,current_price,previous_price,currency,change_status,review_decision,changed_at,rejected_price,rejected_at,proposed_price,proposed_at').order('changed_at', { ascending: false }),
    supabase.from('supplier_catalog').select('supplier_id,item_code,description,drawing_url,first_ordered_at').eq('active', true).order('item_code').limit(2000),
    internal
      ? supabase.from('sap_sales_demand').select('doc_entry,line_num,doc_num,customer_code,customer_name,item_code,description,due_date,open_quantity,source_updated_at').order('due_date', { ascending: true }).limit(5000)
      : Promise.resolve({ data: [] as SalesLine[] }),
    internal
      ? supabase.from('purchase_needs').select('item_code,sales_demand,on_hand,all_open_po,first_required_date,suggested_purchase_quantity,added_manually').limit(2000)
      : Promise.resolve({ data: [] as Need[] }),
    internal
      ? supabase.from('purchase_needs_other').select('item_code,description,sales_demand,on_hand,all_open_po,first_required_date,customers,suppliers,suggested_purchase_quantity').order('first_required_date').limit(500)
      : Promise.resolve({ data: [] as OtherNeed[] }),
    supabase.from('po_confirmations').select('id,supplier_id,sap_po_number,file_name,storage_path,created_at'),
    supabase.from('po_documents').select('id,supplier_id,sap_po_number,file_name,storage_path,created_at'),
    supabase.from('production_plan_changes').select('id,plan_id,supplier_id,sap_po_number,item_code,old_ready_date,new_ready_date,old_quantity,new_quantity,changed_by,changed_by_name,is_delay,changed_at').order('changed_at', { ascending: false }).limit(1000),
    supabase.from('plan_date_requests').select('id,plan_id,supplier_id,old_date,requested_date,status,requested_by,created_at,reviewed_by,reviewed_at,kind,sap_doc_entry,sap_line_num,auto_accepted').order('created_at', { ascending: false }).limit(1000),
    internal
      ? supabase.from('purchase_dismissals').select('item_code,dismissed_quantity,note,dismissed_at').limit(2000)
      : Promise.resolve({ data: [] as Dismissal[] }),
    supabase.from('order_notes').select('id,sap_po_number,body,author_side,author_name,created_at').order('created_at', { ascending: true }).limit(2000),
    internal
      ? supabase.from('mailbox_findings').select('id,graph_id,shipment_id,field,value,status,created_at').eq('status', 'pending').order('created_at', { ascending: false }).limit(500)
      : Promise.resolve({ data: [] as MailboxFinding[] }),
    internal
      ? supabase.from('mailbox_documents').select('id,file_name,storage_path,guessed_type,guessed_invoice,guessed_reference,extracted,from_address,subject,received_at,status,shipment_id,reason').eq('status', 'pending').order('received_at', { ascending: false }).limit(200)
      : Promise.resolve({ data: [] as MailboxDocument[] }),
    supabase.from('todo_dismissals').select('id,scope,todo_key,fingerprint,dismissed_at').limit(500),
  ]);
  const allPoLines = num<PoLine>(po.data as PoLine[] | null, ['open_quantity', 'unit_price', 'doc_entry', 'line_num']);
  return {
    allPoLines,
    poLines: allPoLines.filter((x) => x.supplier_code === JIULONG_SAP_CODE),
    plans: num<Plan>(plans.data as Plan[] | null, ['planned_quantity', 'sap_doc_entry', 'sap_line_num']),
    planChanges: num<PlanChange>(changes.data as PlanChange[] | null, ['id', 'sap_po_number', 'old_quantity', 'new_quantity']),
    dateRequests: (dateRequests.data as PlanDateRequest[] | null) ?? [],
    shipments: ((ships.data as Shipment[] | null) ?? []).map((s) => ({
      ...s,
      shipment_lines: (s.shipment_lines ?? []).map((l) => ({ ...l, shipped_quantity: Number(l.shipped_quantity) })),
      shipment_documents: s.shipment_documents ?? [],
    })),
    prices: num<Price>(prices.data as Price[] | null, ['current_price', 'previous_price', 'rejected_price', 'proposed_price']),
    catalog: (catalog.data as CatalogItem[] | null) ?? [],
    sales: num<SalesLine>(sales.data as SalesLine[] | null, ['open_quantity']),
    confirmations: (confs.data as PoConfirmation[] | null) ?? [],
    orderDocuments: (poDocs.data as PoDocument[] | null) ?? [],
    needs: num<Need>(needs.data as Need[] | null, ['sales_demand', 'on_hand', 'all_open_po', 'suggested_purchase_quantity']),
    otherNeeds: num<OtherNeed>(otherNeeds.data as OtherNeed[] | null, ['sales_demand', 'on_hand', 'all_open_po', 'suggested_purchase_quantity']),
    dismissals: num<Dismissal>(dismissals.data as Dismissal[] | null, ['dismissed_quantity']),
    notes: num<OrderNote>(notes.data as OrderNote[] | null, ['sap_po_number']),
    mailFindings: (mailFindings.data as MailboxFinding[] | null) ?? [],
    mailDocs: (mailDocs.data as MailboxDocument[] | null) ?? [],
    todoDismissals: (todoDismissals.data as TodoDismissal[] | null) ?? [],
  };
}

export function StoreProvider({ profile, demo, readOnly, children }: { profile: Profile; demo: boolean; readOnly: boolean; children: ReactNode }) {
  const [data, setData] = useState<Data>(demo ? demoData() : empty);
  const [loading, setLoading] = useState(!demo);
  const [loadedAt, setLoadedAt] = useState<Date | null>(demo ? new Date() : null);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const reload = useCallback(async () => {
    if (demo) return;
    setLoading(true);
    try {
      setData(await loadAll(profileRef.current));
      setLoadedAt(new Date());
    } finally {
      setLoading(false);
    }
  }, [demo]);

  useEffect(() => {
    reload();
    if (demo) return;
    const t = setInterval(reload, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [reload, demo]);

  const blocked = (): Result | null => {
    if (demo) return fail('Changes are disabled in the demo.');
    if (readOnly) return fail('Preview only — changes are disabled.');
    return null;
  };

  const store = useMemo<Store>(() => {
    const p = profile;
    const userId = p.user_id;

    const savePlan: Store['savePlan'] = async (line, quantity, readyDate, planId) => {
      const b = blocked();
      if (b) return b;
      const payload = {
        supplier_id: p.supplier_id,
        sap_doc_entry: line.doc_entry,
        sap_line_num: line.line_num,
        sap_po_number: line.doc_num,
        item_code: line.item_code,
        ordered_open_quantity: line.open_quantity,
        planned_quantity: quantity,
        planned_ready_date: readyDate,
        status: 'planned',
        created_by: userId,
      };
      const { error } = planId
        ? await supabase.from('production_plan_lines').update(payload).eq('id', planId)
        : await supabase.from('production_plan_lines').insert(payload);
      if (error) return fail(error.message.includes('exceed') ? `The total cannot be more than ${line.open_quantity} open units.` : error.message.includes('no longer open') ? 'This SAP order line is no longer open.' : 'The batch could not be saved.');
      await reload();
      return ok;
    };

    const markPlanReady: Store['markPlanReady'] = async (planId) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('production_plan_lines').update({ status: 'ready', updated_at: new Date().toISOString() }).eq('id', planId).eq('status', 'planned');
      if (error) return fail('The batch could not be marked as ready.');
      await reload();
      return ok;
    };

    const requestPlanDateChange: Store['requestPlanDateChange'] = async (plan, requestedDate) => {
      const b = blocked();
      if (b) return b;
      if (!p.supplier_id) return fail('This account is not linked to a supplier.');
      const { error } = await supabase.from('plan_date_requests').insert({
        plan_id: plan.id, supplier_id: p.supplier_id, old_date: plan.planned_ready_date,
        requested_date: requestedDate, requested_by: userId,
      });
      if (error) return fail(error.message.includes('duplicate') ? 'A date change request is already waiting for TECASA.' : 'The date change request could not be sent.');
      await reload();
      return ok;
    };

    const reviewPlanDateRequest: Store['reviewPlanDateRequest'] = async (request, decision) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('plan_date_requests').update({
        status: decision, reviewed_by: userId, reviewed_at: new Date().toISOString(),
      }).eq('id', request.id).eq('status', 'pending');
      if (error) return fail('The request could not be reviewed.');
      await reload();
      return ok;
    };

    const setDates: Store['setDates'] = async (items) => {
      if (demo || readOnly) return { saved: 0, failed: items.length };
      const row = (it: (typeof items)[number]) => ({
        supplier_id: p.supplier_id, sap_doc_entry: it.line.doc_entry, sap_line_num: it.line.line_num, sap_po_number: it.line.doc_num,
        item_code: it.line.item_code, ordered_open_quantity: it.line.open_quantity, planned_quantity: it.quantity,
        planned_ready_date: it.date, status: 'planned', created_by: userId,
      });
      let saved = 0, failed = 0;
      const inserts = items.filter((i) => !i.planId);
      if (inserts.length) {
        const { error } = await supabase.from('production_plan_lines').insert(inserts.map(row));
        if (error) {
          for (const it of inserts) { const r = await supabase.from('production_plan_lines').insert(row(it)); r.error ? failed++ : saved++; }
        } else saved += inserts.length;
      }
      for (const it of items.filter((i) => i.planId)) {
        const { error } = await supabase.from('production_plan_lines').update(row(it)).eq('id', it.planId!);
        error ? failed++ : saved++;
      }
      await reload();
      return { saved, failed };
    };

    const deletePlan: Store['deletePlan'] = async (planId) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('production_plan_lines').delete().eq('id', planId).eq('status', 'planned');
      if (error) return fail('The batch could not be removed.');
      await reload();
      return ok;
    };

    const putFile = async (shipment: { id: string; supplier_id: string }, type: DocType, file: File) => {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'pdf';
      const path = `${shipment.supplier_id}/${shipment.id}/${type}-${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(DOCS_BUCKET).upload(path, file, { contentType: file.type || undefined });
      return error ? null : path;
    };

    const uploadDoc: Store['uploadDoc'] = async (shipment, type, file) => {
      if (demo) return fail('Changes are disabled in the demo.');
      if (readOnly) return fail('Preview only — changes are disabled.');
      const old = shipment.shipment_documents.filter((d) => d.document_type === type).at(-1);
      const path = await putFile(shipment, type, file);
      if (!path) return fail('The file could not be uploaded.');
      const row = { shipment_id: shipment.id, document_type: type, file_name: file.name, storage_path: path, uploaded_by: userId };
      const { error } = old ? await supabase.from('shipment_documents').update(row).eq('id', old.id) : await supabase.from('shipment_documents').insert(row);
      if (error) {
        await supabase.storage.from(DOCS_BUCKET).remove([path]);
        return fail('The document could not be saved.');
      }
      if (old?.storage_path) await supabase.storage.from(DOCS_BUCKET).remove([old.storage_path]);
      await reload();
      return ok;
    };

    const uploadConfirmation: Store['uploadConfirmation'] = async (poNumber, file) => {
      const b = blocked();
      if (b) return b;
      // TECASA accounts have no supplier of their own, so fall back to the order's supplier
      const supplierId = p.supplier_id || data.catalog[0]?.supplier_id || data.confirmations[0]?.supplier_id || data.orderDocuments[0]?.supplier_id;
      if (!supplierId) return fail('No supplier is linked to this order.');
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'pdf';
      const path = `${supplierId}/po-confirmations/${poNumber}-${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage.from(DOCS_BUCKET).upload(path, file, { contentType: file.type || undefined });
      if (upErr) return fail('The file could not be uploaded.');
      const old = data.confirmations.find((c) => c.sap_po_number === poNumber);
      const row = { supplier_id: supplierId, sap_po_number: poNumber, file_name: file.name, storage_path: path, uploaded_by: userId, created_at: new Date().toISOString() };
      const { error } = old ? await supabase.from('po_confirmations').update(row).eq('id', old.id) : await supabase.from('po_confirmations').insert(row);
      if (error) {
        await supabase.storage.from(DOCS_BUCKET).remove([path]);
        return fail('The confirmation could not be saved.');
      }
      if (old) await supabase.storage.from(DOCS_BUCKET).remove([old.storage_path]);
      await reload();
      return ok;
    };

    const uploadPoDocument: Store['uploadPoDocument'] = async (poNumber, file) => {
      const b = blocked();
      if (b) return b;
      const supplierId = data.catalog[0]?.supplier_id || data.confirmations[0]?.supplier_id || data.orderDocuments[0]?.supplier_id;
      if (!supplierId) return fail('No supplier is linked to this order.');
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'pdf';
      const path = `${supplierId}/purchase-orders/${poNumber}-${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from(DOCS_BUCKET).upload(path, file, { contentType: file.type || undefined });
      if (uploadError) return fail('The purchase order PDF could not be uploaded.');
      const old = data.orderDocuments.find((doc) => doc.sap_po_number === poNumber);
      const row = { supplier_id: supplierId, sap_po_number: poNumber, file_name: file.name, storage_path: path, uploaded_by: userId };
      const { error } = old ? await supabase.from('po_documents').update(row).eq('id', old.id) : await supabase.from('po_documents').insert(row);
      if (error) {
        await supabase.storage.from(DOCS_BUCKET).remove([path]);
        return fail('The purchase order PDF could not be saved.');
      }
      if (old?.storage_path) await supabase.storage.from(DOCS_BUCKET).remove([old.storage_path]);
      await reload();
      return ok;
    };

    const createShipment: Store['createShipment'] = async ({ plans, newLines = [], invoiceNumber, etd, invoice, packing }) => {
      const b = blocked();
      if (b) return b;
      if (!p.supplier_id) return fail('This account is not linked to a supplier.');
      // Articles without a ready date: create the batch now, dated as the shipping date
      let extra: { id: string; planned_quantity: number }[] = [];
      if (newLines.length) {
        const { data: made, error: planErr } = await supabase
          .from('production_plan_lines')
          .insert(newLines.map(({ line, quantity }) => ({
            supplier_id: p.supplier_id, sap_doc_entry: line.doc_entry, sap_line_num: line.line_num, sap_po_number: line.doc_num,
            item_code: line.item_code, ordered_open_quantity: line.open_quantity, planned_quantity: quantity,
            // 'selected' from the start: the goods are already leaving, so this needs no date approval
            planned_ready_date: etd, status: 'selected', created_by: userId,
          })))
          .select('id,planned_quantity');
        if (planErr || !made) return fail('The ready date of the new articles could not be saved.');
        extra = made.map((x) => ({ id: x.id as string, planned_quantity: Number(x.planned_quantity) }));
      }
      const number = `SHP-${etd.replaceAll('-', '')}-${Date.now().toString().slice(-4)}`;
      const { data: s, error } = await supabase
        .from('shipments')
        .insert({ shipment_number: number, supplier_id: p.supplier_id, estimated_departure_date: etd, booking_reference: invoiceNumber, invoice_number: invoiceNumber, created_by: userId })
        .select('id,supplier_id')
        .single();
      if (error || !s) return fail('The shipment could not be created.');
      // Si solo sale parte de una tanda, se parte en dos: lo que sale y lo que se queda con su misma fecha
      const split: { id: string; planned_quantity: number }[] = [];
      for (const want of plans) {
        const plan = data.plans.find((x) => x.id === want.id);
        if (!plan) continue;
        if (want.quantity >= plan.planned_quantity) { split.push({ id: plan.id, planned_quantity: plan.planned_quantity }); continue; }
        const rest = plan.planned_quantity - want.quantity;
        const { error: cutErr } = await supabase.from('production_plan_lines').update({ planned_quantity: rest }).eq('id', plan.id);
        if (cutErr) return fail('The part that is leaving could not be separated.');
        const { data: part, error: partErr } = await supabase
          .from('production_plan_lines')
          .insert({
            supplier_id: plan.supplier_id, sap_doc_entry: plan.sap_doc_entry, sap_line_num: plan.sap_line_num,
            sap_po_number: plan.sap_po_number, item_code: plan.item_code, ordered_open_quantity: plan.ordered_open_quantity,
            planned_quantity: want.quantity, planned_ready_date: plan.planned_ready_date, status: 'selected', created_by: userId,
          })
          .select('id,planned_quantity')
          .single();
        if (partErr || !part) {
          await supabase.from('production_plan_lines').update({ planned_quantity: plan.planned_quantity }).eq('id', plan.id);
          return fail('The part that is leaving could not be separated.');
        }
        split.push({ id: part.id as string, planned_quantity: Number(part.planned_quantity) });
      }
      const chosen = [...split, ...extra];
      const { error: lineErr } = await supabase.from('shipment_lines').insert(chosen.map((x) => ({ shipment_id: s.id, plan_line_id: x.id, shipped_quantity: x.planned_quantity })));
      if (lineErr) return fail('The shipment was created but its goods could not be linked. Please contact TECASA.');
      await supabase.from('production_plan_lines').update({ status: 'selected' }).in('id', chosen.map((x) => x.id));
      let missed = 0;
      for (const [file, type] of [[invoice, 'commercial_invoice'], [packing, 'packing_list']] as const) {
        if (!file) continue;
        const path = await putFile(s, type, file);
        if (!path) { missed++; continue; }
        const { error: docErr } = await supabase.from('shipment_documents').insert({ shipment_id: s.id, document_type: type, file_name: file.name, storage_path: path, uploaded_by: userId });
        if (docErr) missed++;
      }
      await reload();
      return missed ? fail('Shipment created, but a document failed to upload. Add it again in Shipments.') : ok;
    };

    const downloadDoc: Store['downloadDoc'] = async (path) => await supabase.storage.from(DOCS_BUCKET).download(path);

    const openDoc: Store['openDoc'] = async (path) => {
      const w = window.open('', '_blank');
      const { data: signed } = await supabase.storage.from(DOCS_BUCKET).createSignedUrl(path, 300);
      if (signed?.signedUrl && w) w.location.href = signed.signedUrl;
      else w?.close();
    };

    const updateShipment: Store['updateShipment'] = async (id, patch) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('shipments').update(patch).eq('id', id);
      if (error) return fail('The shipment could not be updated.');
      await reload();
      return ok;
    };

    const cancelShipment: Store['cancelShipment'] = async (shipment) => {
      const b = blocked();
      if (b) return b;
      const planIds = shipment.shipment_lines.map((l) => l.plan_line_id);
      const { error } = await supabase.from('shipments').update({ status: 'cancelled' as ShipmentStatus }).eq('id', shipment.id);
      if (error) return fail('No se pudo cancelar el envío.');
      await supabase.from('shipment_lines').delete().eq('shipment_id', shipment.id);
      if (planIds.length) await supabase.from('production_plan_lines').update({ status: 'planned' }).in('id', planIds);
      await reload();
      return ok;
    };

    const addShipmentGoods: Store['addShipmentGoods'] = async (shipmentId, items) => {
      const b = blocked();
      if (b) return b;
      const envio = data.shipments.find((x) => x.id === shipmentId);
      if (!envio) return fail('No se encontró el envío.');
      const buenos = items.filter((x) => x.quantity > 0);
      if (!buenos.length) return fail('Pon cuántas unidades van.');

      // Lo que ya está metido en algún envío no se puede volver a meter
      const comprometidos = new Set(data.shipments.flatMap((x) => x.shipment_lines.map((l) => l.plan_line_id)));
      const fecha = envio.estimated_departure_date ?? new Date().toISOString().slice(0, 10);
      const aEnganchar: { id: string; cantidad: number }[] = [];
      // Lo que se va creando en esta misma pasada, para no contar dos veces el hueco
      const nuevos = new Map<string, number>();
      const clave = claveLinea;
      const hueco = (l: PoLine) => huecoDeLinea(data.plans, l, nuevos.get(clave(l)) ?? 0);
      const crearLote = async (l: PoLine, cantidad: number) => {
        const { data: creado, error } = await supabase.from('production_plan_lines')
          .insert({
            supplier_id: envio.supplier_id, sap_doc_entry: l.doc_entry, sap_line_num: l.line_num,
            sap_po_number: l.doc_num, item_code: l.item_code, ordered_open_quantity: l.open_quantity,
            planned_quantity: cantidad, planned_ready_date: fecha, status: 'selected', created_by: userId,
          })
          .select('id')
          .single();
        if (error || !creado) return null;
        nuevos.set(clave(l), (nuevos.get(clave(l)) ?? 0) + cantidad);
        return creado.id as string;
      };

      for (const { line, quantity } of buenos) {
        // Esa mercancía ya suele estar planificada por el proveedor: se usan sus lotes
        // en vez de crear otros, que es lo que la base de datos no deja (no se puede
        // planificar más de lo que queda abierto en el pedido de SAP).
        // Vale cualquier lote que no esté ya metido en un envío, incluidos los que
        // quedaron marcados como reservados sin llegar a salir en ninguno. Primero los
        // de la misma línea de SAP, y luego los de la misma referencia en ese pedido:
        // una referencia puede ir en dos líneas del mismo pedido, con fechas distintas,
        // y la factura no dice en cuál de las dos está.
        const mismaLinea = (p: Plan) => p.sap_doc_entry === line.doc_entry && p.sap_line_num === line.line_num;
        const mismaReferencia = (p: Plan) => p.sap_po_number === line.doc_num && p.item_code === line.item_code;
        const libres = data.plans
          .filter((p) => (mismaLinea(p) || mismaReferencia(p))
            && p.status !== 'shipped' && p.status !== 'cancelled' && !comprometidos.has(p.id))
          .sort((a, c) => (Number(mismaLinea(c)) - Number(mismaLinea(a))) || a.planned_ready_date.localeCompare(c.planned_ready_date));

        let falta = quantity;
        for (const plan of libres) {
          if (falta <= 0) break;
          const tiene = Number(plan.planned_quantity);
          if (tiene <= falta) {
            aEnganchar.push({ id: plan.id, cantidad: tiene });
            comprometidos.add(plan.id);
            falta -= tiene;
            continue;
          }
          // Solo sale una parte: el lote se parte en dos y el resto se queda esperando
          const resto = tiene - falta;
          const { error: e1 } = await supabase.from('production_plan_lines').update({ planned_quantity: resto }).eq('id', plan.id);
          if (e1) return fail(`${line.item_code}: no se pudo separar ${falta} de las ${tiene} uds del lote — ${e1.message}`);
          const { data: parte, error: e2 } = await supabase.from('production_plan_lines')
            .insert({
              supplier_id: plan.supplier_id, sap_doc_entry: plan.sap_doc_entry, sap_line_num: plan.sap_line_num,
              sap_po_number: plan.sap_po_number, item_code: plan.item_code, ordered_open_quantity: plan.ordered_open_quantity,
              planned_quantity: falta, planned_ready_date: plan.planned_ready_date, status: 'selected', created_by: userId,
            })
            .select('id')
            .single();
          if (e2 || !parte) {
            await supabase.from('production_plan_lines').update({ planned_quantity: tiene }).eq('id', plan.id);
            return fail(`${line.item_code}: no se pudo separar ${falta} de las ${tiene} uds del lote — ${e2?.message ?? 'rechazado'}`);
          }
          aEnganchar.push({ id: parte.id as string, cantidad: falta });
          falta = 0;
        }

        // Lo que no estuviera planificado se crea ahora. Si la fábrica ha hecho más
        // unidades de las que quedaban en esta línea y hay otro pedido abierto con la
        // misma referencia, lo de más se descuenta de aquel en vez de quedarse aquí:
        // lo que ya ha salido de fábrica no hay que volver a pedirlo.
        if (falta > 0) {
          const otras = otrosPedidosCon(data.poLines, data.plans, line).filter((l) => hueco(l) > 0);

          for (const destino of [line, ...otras]) {
            if (falta <= 0) break;
            const cuantas = Math.min(falta, hueco(destino));
            if (cuantas <= 0) continue;
            const id = await crearLote(destino, cuantas);
            if (!id) return fail(`${line.item_code}: no se pudieron añadir ${cuantas} uds al pedido ${destino.doc_num}.`);
            aEnganchar.push({ id, cantidad: cuantas });
            falta -= cuantas;
          }

          // No queda sitio en ningún pedido abierto: se apunta de más en esta línea
          if (falta > 0) {
            const id = await crearLote(line, falta);
            if (!id) return fail(`${line.item_code}: no se pudieron añadir ${falta} uds — la base de datos lo rechazó.`);
            aEnganchar.push({ id, cantidad: falta });
            falta = 0;
          }
        }
      }

      const { error } = await supabase.from('shipment_lines')
        .insert(aEnganchar.map((x) => ({ shipment_id: shipmentId, plan_line_id: x.id, shipped_quantity: x.cantidad })));
      if (error) return fail('No se pudieron enganchar al envío: ' + error.message);
      await supabase.from('production_plan_lines').update({ status: 'selected' }).in('id', aEnganchar.map((x) => x.id));
      await reload();
      return ok;
    };

    const removeShipmentGoods: Store['removeShipmentGoods'] = async (shipmentId, planLineId) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('shipment_lines').delete().eq('shipment_id', shipmentId).eq('plan_line_id', planLineId);
      if (error) return fail('No se pudo quitar del envío.');
      // El lote vuelve a estar disponible para otro envío
      await supabase.from('production_plan_lines').update({ status: 'ready' }).eq('id', planLineId);
      await reload();
      return ok;
    };

    const savePrice: Store['savePrice'] = async (itemCode, price, currency) => {
      const b = blocked();
      if (b) return b;
      const existing = data.prices.find((x) => x.item_code === itemCode);
      const supplierId = p.supplier_id ?? existing?.supplier_id ?? data.catalog.find((c) => c.item_code === itemCode)?.supplier_id ?? data.catalog[0]?.supplier_id;
      if (!supplierId) return fail('No se encontró el proveedor de esta referencia.');
      // TECASA pone el precio que vale; el proveedor solo solicita uno.
      const payload: Record<string, unknown> = p.role === 'internal'
        ? {
            supplier_id: supplierId, item_code: itemCode, current_price: price, currency, changed_by: userId,
            previous_price: existing?.current_price ?? null, changed_at: new Date().toISOString(),
            proposed_price: null, proposed_at: null, change_status: 'reviewed', review_decision: null,
            rejected_price: null, rejected_at: null,
          }
        : { supplier_id: supplierId, item_code: itemCode, proposed_price: price, currency, changed_by: userId, change_status: 'pending' };
      const { error } = existing
        ? await supabase.from('supplier_prices').update(payload).eq('id', existing.id)
        : await supabase.from('supplier_prices').insert(payload);
      if (error) return fail(p.role === 'internal' ? 'No se pudo guardar el precio.' : 'The price could not be sent.');
      await reload();
      return ok;
    };

    /** Importación: un solo viaje para todas las filas, y una recarga al final. */
    const savePrices: Store['savePrices'] = async (rows) => {
      const b = blocked();
      if (b) return b;
      if (!rows.length) return { ...ok, saved: 0 };
      const payload = rows.map((r) => {
        const existing = data.prices.find((x) => x.item_code === r.itemCode);
        const supplierId = p.supplier_id ?? existing?.supplier_id ?? data.catalog.find((c) => c.item_code === r.itemCode)?.supplier_id ?? data.catalog[0]?.supplier_id;
        const fila: Record<string, unknown> = p.role === 'internal'
          ? { supplier_id: supplierId, item_code: r.itemCode, current_price: r.price, currency: r.currency, changed_by: userId, previous_price: existing?.current_price ?? null, proposed_price: null, change_status: 'reviewed' }
          : { supplier_id: supplierId, item_code: r.itemCode, proposed_price: r.price, currency: r.currency, changed_by: userId, change_status: 'pending' };
        return fila;
      }).filter((x) => x.supplier_id);
      if (!payload.length) return fail('No se encontró el proveedor de estas referencias.');
      const { error } = await supabase.from('supplier_prices').upsert(payload, { onConflict: 'supplier_id,item_code' });
      if (error) return fail('No se pudieron guardar los precios: ' + error.message);
      await reload();
      return { ...ok, saved: payload.length };
    };

    const reviewPrice: Store['reviewPrice'] = async (price, decision) => {
      const b = blocked();
      if (b) return b;
      const now = new Date().toISOString();
      const pedido = price.proposed_price ?? null;
      const fila: Record<string, unknown> = decision === 'accepted'
        // Lo que pedía Jiulong pasa a ser el precio en vigor; el de antes queda a la vista.
        ? { current_price: pedido, previous_price: price.current_price, changed_at: now,
            proposed_price: null, proposed_at: null, change_status: 'reviewed', review_decision: 'accepted',
            reviewed_at: now, rejected_price: null, rejected_at: null }
        // El precio en vigor no se toca. Queda constancia de lo que pedían, que Jiulong ve.
        : { proposed_price: null, proposed_at: null, change_status: 'reviewed', review_decision: 'rejected',
            reviewed_at: now, rejected_price: pedido, rejected_at: now };
      const { error } = await supabase.from('supplier_prices').update(fila).eq('id', price.id);
      if (error) return fail('No se pudo guardar la decisión.');
      await reload();
      return ok;
    };

    const addOrderNote: Store['addOrderNote'] = async (poNumber, body) => {
      const b = blocked();
      if (b) return b;
      const p = profileRef.current;
      const supplierId = p.supplier_id || data.catalog[0]?.supplier_id;
      if (!supplierId) return fail('No supplier is linked to this order.');
      const { error } = await supabase.from('order_notes').insert({
        sap_po_number: poNumber, supplier_id: supplierId, body: body.trim(),
        author_side: p.role === 'internal' ? 'tecasa' : 'supplier',
        author_name: p.full_name, created_by: p.user_id,
      });
      if (error) return fail('No se pudo guardar la nota.');
      await reload();
      return ok;
    };

    const deleteOrderNote: Store['deleteOrderNote'] = async (id) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('order_notes').delete().eq('id', id);
      if (error) return fail('No se pudo borrar la nota.');
      await reload();
      return ok;
    };

    const markJiulongItem: Store['markJiulongItem'] = async (itemCode, yes) => {
      const b = blocked();
      if (b) return b;
      const { error } = yes
        ? await supabase.from('jiulong_manual_items').upsert({ item_code: itemCode, added_by: profileRef.current.user_id }, { onConflict: 'item_code' })
        : await supabase.from('jiulong_manual_items').delete().eq('item_code', itemCode);
      if (error) return fail('No se pudo cambiar el proveedor de la referencia.');
      await reload();
      return ok;
    };

    const dismissPurchase: Store['dismissPurchase'] = async (itemCode, quantity) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('purchase_dismissals')
        .upsert({ item_code: itemCode, dismissed_quantity: quantity, dismissed_by: profileRef.current.user_id }, { onConflict: 'item_code' });
      if (error) return fail('No se pudo quitar la referencia.');
      await reload();
      return ok;
    };

    const scopeActual = () => (profileRef.current.role === 'internal' ? 'tecasa' : profileRef.current.supplier_id ?? '');

    const acceptPlannedDates: Store['acceptPlannedDates'] = async (planIds) => {
      const b = blocked();
      if (b) return b;
      const lotes = data.plans.filter((p) => planIds.includes(p.id));
      if (!lotes.length) return fail('No se encontraron los lotes.');
      // Queda escrito como lo que es: de la fecha que pedimos pasamos a dar por buena
      // la de Jiulong. Las dos fechas tienen que ser distintas.
      const pedida = (p: Plan) => data.poLines
        .find((l) => l.doc_entry === p.sap_doc_entry && l.line_num === p.sap_line_num)?.due_date ?? null;
      const buenos = lotes.filter((p) => pedida(p) && pedida(p) !== p.planned_ready_date);
      if (!buenos.length) return fail('Esas fechas ya coinciden con las pedidas.');
      const { error } = await supabase.from('plan_date_requests').insert(buenos.map((p) => ({
        plan_id: p.id, supplier_id: p.supplier_id, old_date: pedida(p),
        requested_date: p.planned_ready_date, status: 'accepted', kind: 'initial',
        sap_doc_entry: p.sap_doc_entry, sap_line_num: p.sap_line_num,
        reviewed_by: profileRef.current.user_id, reviewed_at: new Date().toISOString(),
      })));
      if (error) return fail('No se pudo guardar: ' + error.message);
      await reload();
      return ok;
    };

    const dismissTodo: Store['dismissTodo'] = async (key, fingerprint) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('todo_dismissals')
        .upsert({ scope: scopeActual(), todo_key: key, fingerprint, dismissed_by: profileRef.current.user_id }, { onConflict: 'scope,todo_key' });
      if (error) return fail('No se pudo quitar el aviso.');
      await reload();
      return ok;
    };

    const restoreTodos: Store['restoreTodos'] = async () => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('todo_dismissals').delete().eq('scope', scopeActual());
      if (error) return fail('No se pudieron recuperar los avisos.');
      await reload();
      return ok;
    };

    const undismissPurchase: Store['undismissPurchase'] = async (itemCode) => {
      const b = blocked();
      if (b) return b;
      const { error } = await supabase.from('purchase_dismissals').delete().eq('item_code', itemCode);
      if (error) return fail('No se pudo recuperar la referencia.');
      await reload();
      return ok;
    };

    /** Acepta lo que la app ha leído en un correo del transitario, o lo descarta. */
    const decideFinding: Store['decideFinding'] = async (finding, accept) => {
      const b = blocked();
      if (b) return b;
      if (accept) {
        const { error } = await supabase.from('shipments').update({ [finding.field]: finding.value }).eq('id', finding.shipment_id);
        if (error) return fail('No se pudo guardar en el envío.');
      }
      const { error } = await supabase.from('mailbox_findings')
        .update({ status: accept ? 'applied' : 'dismissed', decided_at: new Date().toISOString(), decided_by: userId })
        .eq('id', finding.id);
      if (error) return fail('No se pudo guardar la decisión.');
      await reload();
      return ok;
    };

    /** Cuelga de un envío un PDF que llegó por correo, o lo descarta. El fichero ya está guardado. */
    const fileMailDoc: Store['fileMailDoc'] = async (doc, to) => {
      const b = blocked();
      if (b) return b;
      if (to) {
        const old = data.shipments.find((s) => s.id === to.shipmentId)?.shipment_documents.filter((d) => d.document_type === to.type).at(-1);
        const row = { shipment_id: to.shipmentId, document_type: to.type, file_name: doc.file_name, storage_path: doc.storage_path, uploaded_by: userId };
        const { error } = old ? await supabase.from('shipment_documents').update(row).eq('id', old.id) : await supabase.from('shipment_documents').insert(row);
        if (error) return fail('No se pudo colgar el documento del envío.');
      }
      const { error } = await supabase.from('mailbox_documents')
        .update({ status: to ? 'filed' : 'dismissed', shipment_id: to?.shipmentId ?? null, decided_at: new Date().toISOString(), decided_by: userId })
        .eq('id', doc.id);
      if (error) return fail('No se pudo guardar la decisión.');
      await reload();
      return ok;
    };

    /** El envío todavía no existía: se crea con lo que dice el nombre del fichero. */
    const shipmentFromMailDoc: Store['shipmentFromMailDoc'] = async (doc) => {
      const b = blocked();
      if (b) return b;
      const supplierId = p.supplier_id ?? data.shipments[0]?.supplier_id ?? data.catalog[0]?.supplier_id;
      if (!supplierId) return fail('No se encontró el proveedor.');
      const hoy = new Date().toISOString().slice(0, 10);
      const numero = `SHP-${hoy.replaceAll('-', '')}-${Date.now().toString().slice(-4)}`;
      const { data: s, error } = await supabase
        .from('shipments')
        .insert({
          shipment_number: numero, supplier_id: supplierId, status: 'draft', created_by: userId,
          invoice_number: doc.extracted?.invoiceNumber ?? doc.guessed_invoice,
          booking_reference: doc.guessed_reference ?? doc.guessed_invoice,
          // Lo que diga la factura por dentro
          invoice_date: doc.extracted?.invoiceDate ?? null,
          incoterm: doc.extracted?.incoterm ?? null,
          transport_mode: doc.extracted?.transportMode ?? null,
          port_of_loading: doc.extracted?.portOfLoading ?? null,
        })
        .select('id')
        .single();
      if (error || !s) return fail('No se pudo crear el envío.');
      return fileMailDoc(doc, { shipmentId: s.id as string, type: (doc.guessed_type ?? 'commercial_invoice') as DocType });
    };

    const updateName: Store['updateName'] = async (name) => {
      if (demo) return fail('Changes are disabled in the demo.');
      const { error } = await supabase.from('profiles').update({ full_name: name }).eq('user_id', userId);
      if (error) return fail('The name could not be updated.');
      p.full_name = name;
      return ok;
    };

    const changePassword: Store['changePassword'] = async (password) => {
      if (demo) return fail('Changes are disabled in the demo.');
      const { error } = await supabase.auth.updateUser({ password });
      return error ? fail(error.message) : ok;
    };

    return { ...data, profile: p, demo, readOnly, loading, loadedAt, reload, savePlan, deletePlan, markPlanReady, requestPlanDateChange, reviewPlanDateRequest, setDates, createShipment, uploadDoc, uploadConfirmation, uploadPoDocument, openDoc, downloadDoc, updateShipment, cancelShipment, addShipmentGoods, removeShipmentGoods, decideFinding, fileMailDoc, shipmentFromMailDoc, savePrice, savePrices, reviewPrice, addOrderNote, deleteOrderNote, markJiulongItem, dismissPurchase, undismissPurchase, acceptPlannedDates, dismissTodo, restoreTodos, updateName, changePassword };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, profile, demo, readOnly, loading, loadedAt, reload]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
