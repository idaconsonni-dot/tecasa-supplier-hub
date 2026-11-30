import { useEffect, useState } from 'react';
import { Field } from '../App';
import { useStore } from '../store';
import { supabase } from '../supabase';
import type { Shipment } from '../types';
import { ActionButton, Modal, useToast } from '../ui';
import { today } from '../utils';
import { CASES, downloadPlasticsPdf } from '../plasticsPdf';
import { shipmentRef } from './InternalShipments';

interface Signer { id: string; full_name: string; dni: string }

/** Declaración de plásticos (Ley 7/2022) de un envío, o de cualquier otra importación. */
export function PlasticsDeclaration({ s, onClose }: { s: Shipment | null; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [signers, setSigners] = useState<Signer[]>([]);
  const [newSigner, setNewSigner] = useState(false);
  const [cases, setCases] = useState<boolean[]>(CASES.map(() => false));
  const [v, setV] = useState({
    reference: s ? shipmentRef(s) : '',
    signerName: '',
    signerDni: '',
    invoiceNumber: s?.invoice_number ?? '',
    invoiceDate: s?.invoice_date ?? '',
    supplierName: s ? 'GD Jiulong' : '',
    recycledKg: s?.plastic_recycled_kg != null ? String(s.plastic_recycled_kg) : '',
    nonRecycledKg: s?.plastic_non_recycled_kg != null ? String(s.plastic_non_recycled_kg) : '',
    place: 'Berango, Vizcaya',
    date: today(),
  });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));

  useEffect(() => {
    supabase.from('declaration_signers').select('id,full_name,dni').eq('active', true).order('full_name').then(({ data }) => {
      const list = (data ?? []) as Signer[];
      setSigners(list);
      if (list[0]) setV((p) => (p.signerName ? p : { ...p, signerName: list[0].full_name, signerDni: list[0].dni }));
      if (!list.length) setNewSigner(true);
    });
  }, []);

  const pickSigner = (id: string) => {
    if (id === 'new') return setNewSigner(true);
    const found = signers.find((x) => x.id === id);
    if (found) {
      setNewSigner(false);
      setV((p) => ({ ...p, signerName: found.full_name, signerDni: found.dni }));
    }
  };

  const generate = async () => {
    if (!v.signerName.trim() || !v.signerDni.trim()) return toast('Falta quién firma la declaración.', 'error');
    if (!v.invoiceNumber.trim()) return toast('Falta el número de factura comercial.', 'error');
    if (newSigner) {
      const { data } = await supabase.from('declaration_signers').insert({ full_name: v.signerName.trim(), dni: v.signerDni.trim().toUpperCase() }).select('id,full_name,dni').single();
      if (data) {
        setSigners((p) => [...p, data as Signer]);
        setNewSigner(false);
      }
    }
    // Lo que se declara queda guardado en el envío, para no volver a teclearlo
    if (s) {
      await store.updateShipment(s.id, {
        invoice_date: v.invoiceDate || null,
        plastic_recycled_kg: v.recycledKg ? Number(v.recycledKg) : null,
        plastic_non_recycled_kg: v.nonRecycledKg ? Number(v.nonRecycledKg) : null,
        ...(v.reference.trim() && v.reference.trim() !== shipmentRef(s) ? { booking_reference: v.reference.trim() } : {}),
      });
    }
    await downloadPlasticsPdf({
      reference: v.reference.trim(),
      signerName: v.signerName.trim(),
      signerDni: v.signerDni.trim().toUpperCase(),
      invoiceNumber: v.invoiceNumber.trim(),
      invoiceDate: v.invoiceDate || null,
      supplierName: v.supplierName.trim(),
      recycledKg: v.recycledKg,
      nonRecycledKg: v.nonRecycledKg,
      cases,
      place: v.place.trim(),
      date: v.date,
    });
    toast('Declaración descargada. Imprímela, sella y firma.', 'ok');
    onClose();
  };

  return (
    <Modal title="Declaración de plásticos" eyebrow={s ? `ENVÍO ${s.invoice_number ?? ''}` : 'LEY 7/2022'} onClose={onClose} wide>
      <div className="stack">
        <div className="grid-2">
          <Field label="Referencia" hint="La del transitario, la que va arriba del impreso"><input value={v.reference} onChange={set('reference')} placeholder="p. ej. PBIO26203698" /></Field>
          <Field label="Proveedor"><input value={v.supplierName} onChange={set('supplierName')} placeholder="Nombre del proveedor en la factura" /></Field>
          <Field label="Factura comercial nº"><input value={v.invoiceNumber} onChange={set('invoiceNumber')} /></Field>
          <Field label="Fecha de la factura"><input type="date" value={v.invoiceDate} onChange={set('invoiceDate')} /></Field>
          <Field label="Plástico NO reciclado (KG netos)"><input type="number" min="0" step="0.01" value={v.nonRecycledKg} onChange={set('nonRecycledKg')} placeholder="0" /></Field>
          <Field label="Plástico reciclado (KG netos)" hint="Solo si adjuntáis el certificado"><input type="number" min="0" step="0.01" value={v.recycledKg} onChange={set('recycledKg')} placeholder="0" /></Field>
        </div>
        <p className="muted small">Si dejas los dos a cero, la declaración sale marcada como que <b>NO</b> contiene plásticos de la Ley 7/2022.</p>

        <div className="grid-2">
          <Field label="Firma">
            {newSigner ? (
              <input value={v.signerName} onChange={set('signerName')} placeholder="Nombre y apellidos" />
            ) : (
              <select value={signers.find((x) => x.full_name === v.signerName)?.id ?? ''} onChange={(e) => pickSigner(e.target.value)}>
                {signers.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
                <option value="new">Otra persona…</option>
              </select>
            )}
          </Field>
          <Field label="DNI">
            <input value={v.signerDni} onChange={set('signerDni')} disabled={!newSigner} placeholder="00000000X" />
          </Field>
          <Field label="Lugar"><input value={v.place} onChange={set('place')} /></Field>
          <Field label="Fecha"><input type="date" value={v.date} onChange={set('date')} /></Field>
        </div>

        <details className="cases">
          <summary>Supuestos del impreso ({cases.filter(Boolean).length} marcados) · normalmente ninguno</summary>
          <ul className="case-list">
            {CASES.map((text, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={cases[i]} onChange={() => setCases((p) => p.map((c, j) => (j === i ? !c : c)))} />
                  <span>{text}</span>
                </label>
              </li>
            ))}
          </ul>
        </details>

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cerrar</button>
          <ActionButton className="btn primary" busyText="Generando…" onClick={generate}>Descargar PDF</ActionButton>
        </div>
      </div>
    </Modal>
  );
}
