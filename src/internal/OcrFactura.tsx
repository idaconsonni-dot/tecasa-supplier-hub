import { useState } from 'react';
import { useStore } from '../store';
import { readInvoice, type InvoiceLine } from '../invoice';
import { mejorReferencia } from '../ocrMatch';
import type { PoLine, Shipment } from '../types';
import { ActionButton, Modal, useToast } from '../ui';
import { fmt } from '../utils';

/** Como en el importador de precios: "SP-131HT/1x" y "SP 131 HT/1" son la misma. */
const normaliza = (v: string) => v.toUpperCase().replace(/[\s.\-_]/g, '').trim();
const normalizaSuave = (v: string) => normaliza(v.replace(/["“”].*?["“”]/g, '')).replace(/X$/, '');

interface Fila extends InvoiceLine { linea: PoLine | null; segura: boolean; opciones: PoLine[] }

/**
 * Las facturas de Jiulong llegan escaneadas: firmadas, selladas y pasadas por el
 * escáner, así que por dentro son una foto y no hay texto que leer. Esto las pasa
 * por un reconocedor de texto aquí, en el navegador, y enseña lo que ha entendido
 * para que TECASA lo repase antes de meterlo. Un OCR se equivoca de vez en cuando
 * y una cifra mal en un envío se paga cara.
 */
export function OcrFactura({ s, path, onClose }: { s: Shipment; path: string; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [paso, setPaso] = useState('');
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [cabecera, setCabecera] = useState<{ numero: string | null; fecha: string | null; incoterm: string | null; puerto: string | null; plastico: number | null; total: number | null } | null>(null);
  const [texto, setTexto] = useState('');

  /**
   * El pedido lo lee bien, así que la referencia se busca entre las de ese pedido.
   * Exacta primero; si no, la que más se le parezca, y si no está clara se deja
   * marcada para elegir a mano.
   */
  const buscarEnSap = (l: InvoiceLine): Pick<Fila, 'linea' | 'segura' | 'opciones'> => {
    const delPedido = store.poLines.filter((x) => x.doc_num === l.po && x.open_quantity > 0);
    const exacta = delPedido.find((x) => normaliza(x.item_code) === normaliza(l.itemCode))
      ?? delPedido.find((x) => normalizaSuave(x.item_code) === normalizaSuave(l.itemCode));
    if (exacta) return { linea: exacta, segura: true, opciones: delPedido };
    const { mejor, segura } = mejorReferencia(l.itemCode, delPedido, (x) => x.item_code);
    return { linea: mejor, segura, opciones: delPedido };
  };

  const leer = async () => {
    setPaso('Bajando la factura…');
    const { data: fichero, error } = await store.downloadDoc(path);
    if (error || !fichero) return toast('No se pudo abrir el PDF.', 'error');

    setPaso('Convirtiendo las páginas en imagen…');
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await fichero.arrayBuffer()) }).promise;

    const { createWorker } = await import('tesseract.js');
    setPaso('Preparando el reconocedor…');
    const worker = await createWorker('eng');
    let todo = '';
    for (let n = 1; n <= Math.min(pdf.numPages, 3); n++) {
      setPaso(`Leyendo la página ${n} de ${Math.min(pdf.numPages, 3)}…`);
      const page = await pdf.getPage(n);
      // A doble tamaño: el OCR acierta mucho más que con la escala de pantalla
      const viewport = page.getViewport({ scale: 2.2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const { data } = await worker.recognize(canvas);
      todo += data.text + '\n';
    }
    await worker.terminate();

    const datos = readInvoice(todo);
    setTexto(todo);
    setCabecera({ numero: datos.invoiceNumber, fecha: datos.invoiceDate, incoterm: datos.incoterm, puerto: datos.portOfLoading, plastico: datos.plasticKg, total: datos.totalQuantity });
    setFilas(datos.lines.map((l) => ({ ...l, ...buscarEnSap(l) })));
    setPaso('');
  };

  const buenas = (filas ?? []).filter((f) => f.linea);
  const totalLeido = (filas ?? []).reduce((a, f) => a + f.quantity, 0);
  const dudosas = (filas ?? []).filter((f) => !f.segura).length;
  // El total de la factura es el mejor control de que las cantidades están bien leídas
  const descuadre = cabecera?.total != null && cabecera.total !== totalLeido ? cabecera.total - totalLeido : 0;

  const guardar = async () => {
    if (!buenas.length) return toast('No hay ninguna línea que cuadre con un pedido.', 'error');
    const r = await store.addShipmentGoods(s.id, buenas.map((f) => ({ line: f.linea!, quantity: f.quantity })));
    if (!r.ok) return toast(r.error, 'error');
    const patch: Record<string, unknown> = {};
    if (!s.invoice_date && cabecera?.fecha) patch.invoice_date = cabecera.fecha;
    if (s.plastic_non_recycled_kg == null && cabecera?.plastico) patch.plastic_non_recycled_kg = cabecera.plastico;
    if (Object.keys(patch).length) await store.updateShipment(s.id, patch);
    toast(`${buenas.length} línea${buenas.length === 1 ? '' : 's'} añadida${buenas.length === 1 ? '' : 's'} al envío.`, 'ok');
    onClose();
  };

  return (
    <Modal title="Leer la factura escaneada" eyebrow={`FACTURA ${s.invoice_number ?? ''}`} onClose={onClose} wide>
      <div className="stack">
        {!filas && (
          <>
            <p className="muted">
              Esta factura es una imagen, así que hay que reconocer el texto. Tarda unos segundos y no es infalible:
              repasa lo que saque antes de guardarlo, sobre todo las cantidades.
            </p>
            <div className="row-actions">
              <ActionButton className="btn primary" busyText={paso || 'Leyendo…'} onClick={leer}>Leer la factura</ActionButton>
            </div>
          </>
        )}

        {paso && <p className="muted small">{paso}</p>}

        {filas && (
          <>
            <div className="ocr-cab">
              <span><small>Factura</small><b>{cabecera?.numero ?? '—'}</b></span>
              <span><small>Fecha</small><b>{cabecera?.fecha ?? '—'}</b></span>
              <span><small>Incoterm</small><b>{cabecera?.incoterm ?? '—'} {cabecera?.puerto ?? ''}</b></span>
              <span><small>Plástico</small><b>{cabecera?.plastico ? `${cabecera.plastico} kg` : '—'}</b></span>
              <span><small>Unidades leídas</small><b className={descuadre ? 'bad-text' : ''}>{fmt(totalLeido)}{cabecera?.total ? ` de ${fmt(cabecera.total)}` : ''}</b></span>
            </div>
            {cabecera?.numero && s.invoice_number && cabecera.numero !== s.invoice_number && (
              <p className="warn-text">Ojo: la factura leída es la {cabecera.numero} y el envío es el {s.invoice_number}.</p>
            )}
            {descuadre !== 0 && (
              <p className="bad-text">
                Las líneas suman {fmt(totalLeido)} y la factura dice {fmt(cabecera!.total!)}: faltan {fmt(Math.abs(descuadre))} uds.
                Alguna cantidad se ha leído mal — repásalas antes de guardar.
              </p>
            )}
            {dudosas > 0 && <p className="warn-text">{dudosas} referencia{dudosas === 1 ? '' : 's'} no {dudosas === 1 ? 'está clara' : 'están claras'}: compruébalas en la columna de la derecha.</p>}

            {filas.length === 0 ? (
              <>
                <p className="bad-text">No se ha entendido ninguna línea.</p>
                <details><summary className="mini-link">Ver lo que ha leído</summary><pre className="ocr-crudo">{texto.slice(0, 3000)}</pre></details>
              </>
            ) : (
              <table className="merca-tabla">
                <thead><tr><th>Pedido</th><th>Lo que ha leído</th><th className="num">Unidades</th><th>Referencia de SAP</th></tr></thead>
                <tbody>
                  {filas.map((f, i) => (
                    <tr key={i} className={!f.linea ? 'attn' : f.segura ? '' : 'attn'}>
                      <td className="mono">{f.po}</td>
                      <td><b>{f.itemCode}</b></td>
                      <td className="num">
                        <input className="merca-cant" type="number" min={0} value={f.quantity}
                          onChange={(e) => setFilas(filas.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) } : x))} />
                      </td>
                      <td>
                        {f.opciones.length ? (
                          <select value={f.linea ? `${f.linea.doc_entry}-${f.linea.line_num}` : ''}
                            onChange={(e) => setFilas(filas.map((x, j) => j === i
                              ? { ...x, segura: true, linea: x.opciones.find((o) => `${o.doc_entry}-${o.line_num}` === e.target.value) ?? null }
                              : x))}>
                            <option value="">— dejar fuera —</option>
                            {f.opciones.map((o) => <option key={`${o.doc_entry}-${o.line_num}`} value={`${o.doc_entry}-${o.line_num}`}>{o.item_code} · quedan {fmt(o.open_quantity)}</option>)}
                          </select>
                        ) : <small className="bad-text">el pedido {f.po} no tiene líneas abiertas</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div className="modal-actions">
              <button className="btn" onClick={onClose}>Cerrar</button>
              <ActionButton className="btn primary" busyText="Guardando…" disabled={!buenas.length} onClick={guardar}>
                Añadir {buenas.length} línea{buenas.length === 1 ? '' : 's'} al envío
              </ActionButton>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
