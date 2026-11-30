import { useEffect, useState } from 'react';
import { Field } from '../App';
import { useStore } from '../store';
import { supabase } from '../supabase';
import type { Shipment } from '../types';
import { ActionButton, Modal, useToast } from '../ui';
import { today } from '../utils';
import { CASES, downloadPlasticsPdf } from '../plasticsPdf';
import { downloadGasesPdf } from '../gasesPdf';
import { shipmentRef } from './InternalShipments';

interface Signer { id: string; full_name: string; dni: string }

/** Declaraciones que acompañan a una importación: plásticos (Ley 7/2022) y gases fluorados (UE 2024/573). */
export function Declarations({ s, onClose }: { s: Shipment | null; onClose: () => void }) {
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
    if (id === 'new') {
      setNewSigner(true);
      return setV((p) => ({ ...p, signerName: '', signerDni: '' }));
    }
    const found = signers.find((x) => x.id === id);
    if (found) {
      setNewSigner(false);
      setV((p) => ({ ...p, signerName: found.full_name, signerDni: found.dni }));
    }
  };

  /** Comprueba lo común a las dos declaraciones y guarda al firmante nuevo. */
  const prepare = async () => {
    if (!v.signerName.trim() || !v.signerDni.trim()) {
      toast('Falta quién firma la declaración.', 'error');
      return false;
    }
    if (!v.invoiceNumber.trim()) {
      toast('Falta el número de factura comercial.', 'error');
      return false;
    }
    if (newSigner) {
      const { data } = await supabase.from('declaration_signers').insert({ full_name: v.signerName.trim(), dni: v.signerDni.trim().toUpperCase() }).select('id,full_name,dni').single();
      if (data) {
        setSigners((p) => [...p, data as Signer]);
        setNewSigner(false);
      }
    }
    return true;
  };

  const plastics = async () => {
    if (!(await prepare())) return;
    // Lo declarado queda guardado en el envío, para no volver a teclearlo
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
    toast('Declaración de plásticos descargada. Imprímela, sella y firma.', 'ok');
  };

  const gases = async () => {
    if (!(await prepare())) return;
    if (s && v.invoiceDate && v.invoiceDate !== s.invoice_date) await store.updateShipment(s.id, { invoice_date: v.invoiceDate });
    await downloadGasesPdf({
      signerName: v.signerName.trim(),
      signerDni: v.signerDni.trim().toUpperCase(),
      invoiceNumber: v.invoiceNumber.trim(),
      invoiceDate: v.invoiceDate || null,
      place: v.place.trim(),
      date: v.date,
    });
    toast('Certificado de gases fluorados descargado. Imprímelo, sella y firma.', 'ok');
  };

  return (
    <Modal title="Declaraciones para aduana" eyebrow={s ? `ENVÍO ${s.invoice_number ?? ''}` : 'IMPORTACIÓN'} onClose={onClose} wide>
      <div className="stack">
        <div className="grid-2">
          <Field label="Factura comercial nº"><input value={v.invoiceNumber} onChange={set('invoiceNumber')} /></Field>
          <Field label="Fecha de la factura"><input type="date" value={v.invoiceDate} onChange={set('invoiceDate')} /></Field>
          <Field label="Firma">
            {newSigner ? (
              <input value={v.signerName} onChange={set('signerName')} placeholder="Nombre y apellidos" autoFocus />
            ) : (
              <select value={signers.find((x) => x.full_name === v.signerName)?.id ?? ''} onChange={(e) => pickSigner(e.target.value)}>
                {signers.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
                <option value="new">Otra persona…</option>
              </select>
            )}
          </Field>
          <Field label="DNI"><input value={v.signerDni} onChange={set('signerDni')} disabled={!newSigner} placeholder="00000000X" /></Field>
          <Field label="Lugar"><input value={v.place} onChange={set('place')} /></Field>
          <Field label="Fecha"><input type="date" value={v.date} onChange={set('date')} /></Field>
        </div>

        <section className="decl">
          <h4>Plásticos · Ley 7/2022</h4>
          <div className="grid-2">
            <Field label="Referencia" hint="La del transitario, la que va arriba del impreso"><input value={v.reference} onChange={set('reference')} placeholder="p. ej. PBIO26203698" /></Field>
            <Field label="Proveedor"><input value={v.supplierName} onChange={set('supplierName')} placeholder="Nombre del proveedor en la factura" /></Field>
            <Field label="Plástico NO reciclado (KG netos)"><input type="number" min="0" step="0.01" value={v.nonRecycledKg} onChange={set('nonRecycledKg')} placeholder="0" /></Field>
            <Field label="Plástico reciclado (KG netos)" hint="Solo si adjuntáis el certificado"><input type="number" min="0" step="0.01" value={v.recycledKg} onChange={set('recycledKg')} placeholder="0" /></Field>
          </div>
          <p className="muted small">Si dejas los dos a cero, el impreso sale marcado <b>NO</b> contiene plásticos.</p>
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
          <ActionButton className="btn primary" busyText="Generando…" onClick={plastics}>Declaración de plásticos (PDF)</ActionButton>
        </section>

        <section className="decl">
          <h4>Gases fluorados · Reglamento UE 2024/573</h4>
          <p className="muted small">Certifica que la mercancía de esa factura no contiene gases fluorados de efecto invernadero. No necesita más datos.</p>
          <ActionButton className="btn primary" busyText="Generando…" onClick={gases}>Certificado de gases fluorados (PDF)</ActionButton>
        </section>

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </Modal>
  );
}
