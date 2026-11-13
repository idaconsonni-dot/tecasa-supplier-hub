import { useRef, useState } from 'react';
import { downloadPoPdf } from './poPdf';
import { useStore } from './store';
import { useToast } from './ui';
import { checkFile, fmtDate } from './utils';

/** "Download PO" + order confirmation upload/view for one SAP purchase order. */
export function OrderDocs({ poNumber, es, canUpload = true }: { poNumber: number; es?: boolean; canUpload?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'pdf' | 'up' | null>(null);
  const conf = store.confirmations.find((c) => c.sap_po_number === poNumber);
  const upload = canUpload && !store.readOnly;

  const pdf = async () => {
    setBusy('pdf');
    try {
      await downloadPoPdf(poNumber, store.poLines.filter((l) => l.doc_num === poNumber));
    } catch {
      toast(es ? 'No se pudo generar el PDF.' : 'The PDF could not be created.', 'error');
    }
    setBusy(null);
  };

  const take = async (f?: File) => {
    if (!f) return;
    const err = checkFile(f);
    if (err) return toast(err, 'error');
    setBusy('up');
    const r = await store.uploadConfirmation(poNumber, f);
    setBusy(null);
    toast(r.ok ? 'Order confirmation uploaded. Thank you!' : r.error, r.ok ? 'ok' : 'error');
  };

  return (
    <span className="order-docs" onClick={(e) => e.stopPropagation()}>
      <button className="od-btn" onClick={pdf} disabled={busy === 'pdf'} title={es ? 'Descargar el pedido en PDF (inglés)' : 'Download this purchase order as PDF'}>
        {busy === 'pdf' ? '…' : '⬇'} {es ? 'Pedido PDF' : 'Order PDF'}
      </button>
      {busy === 'up' ? (
        <span className="od-btn muted">{es ? 'Subiendo…' : 'Uploading…'}</span>
      ) : conf ? (
        <>
          <button className="od-btn ok" onClick={() => store.openDoc(conf.storage_path)} title={`${conf.file_name} · ${fmtDate(conf.created_at)}`}>
            ✓ {es ? 'Confirmación' : 'Confirmation'}
          </button>
          {upload && <button className="mini-link" onClick={() => input.current?.click()}>{es ? 'cambiar' : 'replace'}</button>}
        </>
      ) : upload ? (
        <button className="od-btn todo" onClick={() => input.current?.click()} title="Upload your order confirmation / proforma invoice">
          ＋ Upload confirmation
        </button>
      ) : (
        <span className="od-btn none">{es ? 'Sin confirmación' : 'No confirmation'}</span>
      )}
      <input ref={input} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
    </span>
  );
}
