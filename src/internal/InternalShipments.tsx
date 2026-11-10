import { useState } from 'react';
import { Field } from '../App';
import { hasDoc, isOpenShipment, shipmentQty, supplierDocsDone } from '../calc';
import { useStore } from '../store';
import type { DocType, Shipment, ShipmentStatus } from '../types';
import { ActionButton, Badge, Chips, Empty, FileSlot, Modal, useToast } from '../ui';
import { checkFile, fmt, fmtDate } from '../utils';

export const statusEs: Record<ShipmentStatus, string> = {
  draft: 'En preparación', submitted: 'Enviado a TECASA', booked: 'Transporte reservado', shipped: 'En tránsito', arrived: 'Recibido', closed: 'Completado', cancelled: 'Cancelado',
};

export function InternalShipments() {
  const store = useStore();
  const open = store.shipments.filter(isOpenShipment);
  const [f, setF] = useState<'open' | 'closed' | 'all'>('open');
  const list = store.shipments.filter((s) => (f === 'all' ? true : f === 'open' ? isOpenShipment(s) : !isOpenShipment(s)));
  return (
    <div className="stack">
      <div className="toolbar card">
        <Chips value={f} onChange={setF} options={[['open', 'Abiertos', open.length], ['closed', 'Cerrados / cancelados', store.shipments.length - open.length], ['all', 'Todos', store.shipments.length]]} />
      </div>
      {list.length === 0 ? <div className="card"><Empty icon="◇" title="No hay envíos" /></div> : list.map((s) => <ShipmentRow key={s.id} s={s} />)}
    </div>
  );
}

function ShipmentRow({ s }: { s: Shipment }) {
  const store = useStore();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const doc = (t: DocType) => s.shipment_documents.filter((d) => d.document_type === t).at(-1);
  const view = (t: DocType) => { const d = doc(t); return d?.storage_path ? () => store.openDoc(d.storage_path) : undefined; };
  const missing = [!s.estimated_arrival_date && 'ETA', !hasDoc(s, 'commercial_invoice') && 'factura', !hasDoc(s, 'packing_list') && 'packing list', !hasDoc(s, 'bill_of_lading') && 'BL'].filter(Boolean) as string[];
  const open = isOpenShipment(s);
  return (
    <article className={`card shipment ${open && missing.length ? 'attention' : ''}`}>
      <header className="shipment-head">
        <div>
          <small>FACTURA JIULONG</small>
          <h3>{s.invoice_number || s.booking_reference || s.shipment_number}</h3>
        </div>
        <div className="badges">
          {open && missing.length > 0 && <Badge tone="warn">Falta: {missing.join(', ')}</Badge>}
          {open && missing.length === 0 && <Badge tone="ok">Completo</Badge>}
          <Badge tone={s.status === 'cancelled' ? 'bad' : 'info'}>{statusEs[s.status]}</Badge>
          {open && <button className="btn primary sm" onClick={() => setEdit(true)}>Completar envío</button>}
        </div>
      </header>
      <div className="facts">
        <span><small>Unidades</small><b>{fmt(shipmentQty(s))}</b></span>
        <span><small>Salida (ETD)</small><b>{fmtDate(s.estimated_departure_date, 'es-ES')}</b></span>
        <span><small>Llegada (ETA)</small><b>{s.estimated_arrival_date ? fmtDate(s.estimated_arrival_date, 'es-ES') : <em className="bad-text">Sin ETA</em>}</b></span>
        <span><small>Buque / transporte</small><b>{s.vessel_name || '—'}</b></span>
        <span><small>Docs Jiulong</small><b>{supplierDocsDone(s) ? '✓' : 'Pendientes'}</b></span>
      </div>
      <div className="docs">
        <FileSlot es label="Commercial Invoice" fileName={doc('commercial_invoice')?.file_name} onView={view('commercial_invoice')} hint="Lo sube Jiulong" />
        <FileSlot es label="Packing List" fileName={doc('packing_list')?.file_name} onView={view('packing_list')} hint="Lo sube Jiulong" />
        <FileSlot
          es
          label="Bill of Lading"
          fileName={doc('bill_of_lading')?.file_name}
          onView={view('bill_of_lading')}
          hint="Súbelo tú"
          onFile={async (f) => {
            const err = checkFile(f);
            if (err) return toast('Usa un PDF, JPG o PNG de menos de 10 MB.', 'error');
            const r = await store.uploadDoc(s, 'bill_of_lading', f);
            toast(r.ok ? 'BL subido.' : r.error, r.ok ? 'ok' : 'error');
          }}
        />
      </div>
      <details className="goods">
        <summary>Artículos del envío ({s.shipment_lines.length})</summary>
        <table className="table compact">
          <thead><tr><th>Referencia</th><th>Pedido SAP</th><th className="num">Unidades</th></tr></thead>
          <tbody>
            {s.shipment_lines.map((l) => (
              <tr key={l.plan_line_id}><td><b>{l.production_plan_lines?.item_code ?? '—'}</b></td><td>{l.production_plan_lines?.sap_po_number ?? '—'}</td><td className="num">{fmt(l.shipped_quantity)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
      {edit && <EditDialog s={s} onClose={() => setEdit(false)} />}
    </article>
  );
}

function EditDialog({ s, onClose }: { s: Shipment; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [v, setV] = useState({
    invoice_number: s.invoice_number ?? '',
    estimated_departure_date: s.estimated_departure_date ?? '',
    estimated_arrival_date: s.estimated_arrival_date ?? '',
    vessel_name: s.vessel_name ?? '',
    status: s.status,
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const save = async () => {
    if (!v.invoice_number.trim() || !v.estimated_departure_date) return toast('Factura y fecha de salida son obligatorias.', 'error');
    const r = await store.updateShipment(s.id, {
      invoice_number: v.invoice_number.trim(),
      booking_reference: v.invoice_number.trim(),
      estimated_departure_date: v.estimated_departure_date,
      estimated_arrival_date: v.estimated_arrival_date || null,
      vessel_name: v.vessel_name.trim() || null,
      status: v.status as ShipmentStatus,
    });
    toast(r.ok ? 'Envío actualizado. Jiulong ya lo ve.' : r.error, r.ok ? 'ok' : 'error');
    if (r.ok) onClose();
  };
  return (
    <Modal title="Completar envío" eyebrow={`FACTURA ${s.invoice_number ?? ''}`} onClose={onClose} wide>
      <div className="stack">
        <div className="grid-2">
          <Field label="Número de factura"><input value={v.invoice_number} onChange={set('invoice_number')} /></Field>
          <Field label="Estado">
            <select value={v.status} onChange={set('status')}>
              {(['draft', 'booked', 'shipped', 'arrived', 'closed'] as ShipmentStatus[]).map((k) => <option key={k} value={k}>{statusEs[k]}</option>)}
            </select>
          </Field>
          <Field label="Salida (ETD)"><input type="date" value={v.estimated_departure_date} onChange={set('estimated_departure_date')} /></Field>
          <Field label="Llegada estimada (ETA)"><input type="date" value={v.estimated_arrival_date} onChange={set('estimated_arrival_date')} /></Field>
        </div>
        <Field label="Buque / transporte"><input value={v.vessel_name} onChange={set('vessel_name')} placeholder="p. ej. MSC Anna / contenedor" /></Field>
        <div className="modal-actions spread">
          <ActionButton
            className="btn danger-ghost"
            busyText="Cancelando…"
            onClick={async () => {
              if (!confirm('¿Cancelar este envío? Los lotes vuelven a estar disponibles para que Jiulong los envíe de nuevo.')) return;
              const r = await store.cancelShipment(s);
              toast(r.ok ? 'Envío cancelado. Lotes liberados.' : r.error, r.ok ? 'ok' : 'error');
              if (r.ok) onClose();
            }}
          >
            Cancelar envío
          </ActionButton>
          <div className="row-actions">
            <button className="btn ghost" onClick={onClose}>Cerrar</button>
            <ActionButton className="btn primary" busyText="Guardando…" onClick={save}>Guardar</ActionButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
