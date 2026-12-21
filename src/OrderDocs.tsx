import { useRef, useState } from 'react';
import { downloadPoPdf } from './poPdf';
import { useStore } from './store';
import { useToast } from './ui';
import { checkFile, fmtDate } from './utils';

/** Stored TECASA order PDF + supplier order confirmation for one SAP purchase order. */
export function OrderDocs({ poNumber, es, canUpload = true, canUploadPo = false, compact = false }: { poNumber: number; es?: boolean; canUpload?: boolean; canUploadPo?: boolean; compact?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const confirmationInput = useRef<HTMLInputElement>(null);
  const poInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'pdf' | 'po' | 'up' | null>(null);
  const conf = store.confirmations.find((c) => c.sap_po_number === poNumber);
  const poDoc = store.orderDocuments.find((d) => d.sap_po_number === poNumber);
  const uploadConfirmation = canUpload && !store.readOnly;
  const uploadPo = canUploadPo && !store.readOnly;

  const pdf = async () => {
    setBusy('pdf');
    try {
      if (poDoc) await store.openDoc(poDoc.storage_path);
      else await downloadPoPdf(poNumber, store.poLines.filter((l) => l.doc_num === poNumber), store.prices);
    } catch (error) {
      console.error('PDF del pedido ' + poNumber, error);
      // Si lo que ha fallado es traerse el generador, la pestaña lleva abierta desde otra versión
      const viejo = error instanceof Error && /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(error.message);
      if (viejo) {
        toast(es ? 'La página estaba desactualizada. Recargando…' : 'This page was out of date. Reloading…', 'error');
        setTimeout(() => window.location.reload(), 1200);
        return;
      }
      toast(es ? 'No se pudo abrir el PDF.' : 'The PDF could not be opened.', 'error');
    }
    setBusy(null);
  };

  const takeConfirmation = async (f?: File) => {
    if (!f) return;
    const err = checkFile(f);
    if (err) return toast(err, 'error');
    setBusy('up');
    const r = await store.uploadConfirmation(poNumber, f);
    setBusy(null);
    toast(r.ok ? (es ? 'Confirmación guardada.' : 'Order confirmation uploaded. Thank you!') : r.error, r.ok ? 'ok' : 'error');
  };

  const takePo = async (f?: File) => {
    if (!f) return;
    const err = checkFile(f);
    if (err) return toast(err, 'error');
    setBusy('po');
    const r = await store.uploadPoDocument(poNumber, f);
    setBusy(null);
    toast(r.ok ? 'Pedido PDF guardado.' : r.error, r.ok ? 'ok' : 'error');
  };

  // One short line for dense tables: the PDF plus a confirmation tick
  if (compact) {
    return (
      <span className="order-docs compact" onClick={(e) => e.stopPropagation()}>
        <button className={`od-btn ${poDoc ? 'ok' : ''}`} onClick={pdf} disabled={busy === 'pdf'} title={poDoc ? `${poDoc.file_name} · ${fmtDate(poDoc.created_at)}` : (es ? 'Generar pedido desde SAP' : 'Generate order from SAP')}>
          {busy === 'pdf' ? '…' : poDoc ? '✓' : '⬇'} PDF
        </button>
        {busy === 'up' || busy === 'po' ? <span className="od-btn muted">…</span> : conf ? (
          <button className="od-btn ok" onClick={() => store.openDoc(conf.storage_path)} title={`${es ? 'Confirmación de Jiulong' : 'Order confirmation'}: ${conf.file_name} · ${fmtDate(conf.created_at)}`}>✓ Conf.</button>
        ) : uploadConfirmation ? (
          <button className="od-btn none" onClick={() => confirmationInput.current?.click()} title={es ? 'Subir la confirmación que os mandó Jiulong' : 'Upload the order confirmation'}>↑ Conf.</button>
        ) : (
          <span className="od-btn none" title={es ? 'Jiulong no ha subido su confirmación de pedido' : 'No order confirmation yet'}>— Conf.</span>
        )}
        <input ref={poInput} type="file" hidden accept=".pdf" onChange={(e) => { takePo(e.target.files?.[0]); e.target.value = ''; }} />
        <input ref={confirmationInput} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { takeConfirmation(e.target.files?.[0]); e.target.value = ''; }} />
      </span>
    );
  }

  return (
    <span className="order-docs" onClick={(e) => e.stopPropagation()}>
      <button className={`od-btn ${poDoc ? 'ok' : ''}`} onClick={pdf} disabled={busy === 'pdf'} title={poDoc ? `${poDoc.file_name} · ${fmtDate(poDoc.created_at)}` : (es ? 'Generar pedido desde SAP' : 'Generate order from SAP')}>
        {busy === 'pdf' ? '…' : poDoc ? '✓' : '⬇'} {es ? 'Pedido PDF' : 'Order PDF'}
      </button>
      {uploadPo && <button className="mini-link" onClick={() => poInput.current?.click()}>{poDoc ? 'cambiar PDF' : 'subir PDF'}</button>}
      {busy === 'up' ? (
        <span className="od-btn muted">{es ? 'Subiendo…' : 'Uploading…'}</span>
      ) : conf ? (
        <>
          <button className="od-btn ok" onClick={() => store.openDoc(conf.storage_path)} title={`${conf.file_name} · ${fmtDate(conf.created_at)}`}>
            ✓ {es ? 'Confirmación' : 'Confirmation'}
          </button>
          {uploadConfirmation && <button className="mini-link" onClick={() => confirmationInput.current?.click()}>{es ? 'cambiar' : 'replace'}</button>}
        </>
      ) : uploadConfirmation ? (
        <button className="od-btn todo" onClick={() => confirmationInput.current?.click()} title="Upload your order confirmation / proforma invoice">
          ＋ {es ? 'Subir confirmación' : 'Upload confirmation'}
        </button>
      ) : (
        <span className="od-btn none">{es ? 'Sin confirmación' : 'No confirmation'}</span>
      )}
      <input ref={poInput} type="file" hidden accept=".pdf" onChange={(e) => { takePo(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={confirmationInput} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { takeConfirmation(e.target.files?.[0]); e.target.value = ''; }} />
    </span>
  );
}
