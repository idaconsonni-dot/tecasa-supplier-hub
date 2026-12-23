import { useState } from 'react';
import { useStore } from '../store';
import { otrosPedidosCon } from '../huecos';
import { readInvoice, type InvoiceLine } from '../invoice';
import { mejorReferencia } from '../ocrMatch';
import type { PoLine, Shipment, TransportMode } from '../types';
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
  const [cabecera, setCabecera] = useState<{ numero: string | null; fecha: string | null; incoterm: string | null; puerto: string | null; plastico: number | null; total: number | null; modo: TransportMode | null } | null>(null);
  const [texto, setTexto] = useState('');
  const [fallo, setFallo] = useState('');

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

  /** Más contraste y sin color: el reconocedor acierta bastante más. */
  const realzar = (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const gris = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = gris < 110 ? 0 : gris > 185 ? 255 : (gris - 110) * (255 / 75);
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
  };

  const leer = async () => {
    setPaso('Bajando la factura…');
    const { data: fichero, error } = await store.downloadDoc(path);
    if (error || !fichero) return toast('No se pudo abrir el PDF.', 'error');

    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    const bytes = new Uint8Array(await fichero.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data: bytes }).promise;

    const { createWorker } = await import('tesseract.js');
    setPaso('Preparando el reconocedor…');
    const worker = await createWorker('eng');

    // Dos cosas mandan aquí. El tamaño: a 72 puntos por pulgada el texto de la tabla
    // no se distingue y a 300 sale entero. Y el modo de análisis, que va como número
    // y no como constante: el reconocedor del navegador usa por defecto el 6 ("un
    // solo bloque"), que se come las filas de la tabla y deja la cabecera.
    //   3 = automático · 4 = una columna · 6 = un bloque
    const intentos = [
      { ppp: 300, psm: '3', realce: false, nombre: 'normal' },
      { ppp: 400, psm: '3', realce: false, nombre: 'más grande' },
      { ppp: 300, psm: '4', realce: false, nombre: 'por columnas' },
      { ppp: 300, psm: '3', realce: true, nombre: 'con más contraste' },
    ];
    let todo = '';
    let mejor = { texto: '', falla: Number.MAX_SAFE_INTEGER };
    for (const intento of intentos) {
      // Decirle a qué resolución está la imagen es lo que hace que entienda la tabla:
      // un PNG de canvas no la lleva dentro, y si la estima él (358 en vez de 300) le
      // cuadra mal la rejilla y se salta todas las filas.
      await worker.setParameters({ tessedit_pageseg_mode: intento.psm, user_defined_dpi: String(intento.ppp) } as never);
      todo = '';
      for (let n = 1; n <= Math.min(pdf.numPages, 3); n++) {
        setPaso(`Leyendo la factura (${intento.nombre}${pdf.numPages > 1 ? `, página ${n}` : ''})…`);
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: intento.ppp / 72 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) continue;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        if (intento.realce) realzar(canvas);
        const { data } = await worker.recognize(canvas);
        todo += data.text + '\n';
      }
      // La prueba de que está bien leído es que las líneas sumen el total de la
      // factura. Mientras no cuadre, se sigue probando y se guarda lo que más cerca ande.
      const leido = readInvoice(todo);
      const suma = leido.lines.reduce((a, l) => a + l.quantity, 0);
      const falla = leido.totalQuantity ? Math.abs(leido.totalQuantity - suma) : Number.MAX_SAFE_INTEGER - leido.lines.length;
      if (falla < mejor.falla) mejor = { texto: todo, falla };
      if (leido.totalQuantity && suma === leido.totalQuantity) break;
    }
    await worker.terminate();
    todo = mejor.texto;

    const datos = readInvoice(todo);
    setTexto(todo);
    setCabecera({ numero: datos.invoiceNumber, fecha: datos.invoiceDate, incoterm: datos.incoterm, puerto: datos.portOfLoading, plastico: datos.plasticKg, total: datos.totalQuantity, modo: datos.transportMode });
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
    setFallo('');
    const r = await store.addShipmentGoods(s.id, buenas.map((f) => ({ line: f.linea!, quantity: f.quantity })));
    if (!r.ok) { setFallo(r.error); return toast(r.error, 'error'); }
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
                <p className="bad-text">No se ha entendido ninguna línea de la tabla. La cabecera sí, así que al menos se puede guardar la fecha y el plástico; la mercancía habría que meterla a mano.</p>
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
                        <input className={'merca-cant' + (f.linea && f.quantity > f.linea.open_quantity * 2 ? ' mal' : '')} type="number" min={0} value={f.quantity}
                          onChange={(e) => setFilas(filas.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) } : x))} />
                        {f.linea && f.quantity > f.linea.open_quantity && (
                          // Fabricar de más es normal: se avisa, pero se deja pasar
                          <small className={f.quantity > f.linea.open_quantity * 2 ? 'bad-text block' : 'warn-text block'}>
                            {(() => {
                              const sobra = f.quantity - f.linea!.open_quantity;
                              const otro = otrosPedidosCon(store.poLines, store.plans, f.linea!)[0];
                              return otro
                                ? `${fmt(sobra)} de más → al pedido ${otro.doc_num}`
                                : `${fmt(sobra)} más de lo pedido`;
                            })()}
                            {' · '}
                            <button className="mini-link" onClick={() => setFilas(filas.map((x, j) => j === i ? { ...x, quantity: f.linea!.open_quantity } : x))}>
                              dejar {fmt(f.linea.open_quantity)}
                            </button>
                          </small>
                        )}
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

            {fallo && <p className="bad-text">{fallo}</p>}
            <div className="modal-actions">
              <button className="btn" onClick={onClose}>Cerrar</button>
              {buenas.length ? (
                <ActionButton className="btn primary" busyText="Guardando…" onClick={guardar}>
                  Añadir {buenas.length} línea{buenas.length === 1 ? '' : 's'} al envío
                </ActionButton>
              ) : (cabecera?.fecha || cabecera?.plastico) ? (
                <ActionButton className="btn primary" busyText="Guardando…" onClick={async () => {
                  const patch: Record<string, unknown> = {};
                  if (!s.invoice_date && cabecera.fecha) patch.invoice_date = cabecera.fecha;
                  if (s.plastic_non_recycled_kg == null && cabecera.plastico) patch.plastic_non_recycled_kg = cabecera.plastico;
                  if (!s.transport_mode && cabecera.modo) patch.transport_mode = cabecera.modo;
                  if (!Object.keys(patch).length) return toast('El envío ya tiene esos datos.', 'ok');
                  const r = await store.updateShipment(s.id, patch);
                  toast(r.ok ? 'Guardados la fecha y el plástico de la factura.' : r.error, r.ok ? 'ok' : 'error');
                  if (r.ok) onClose();
                }}>Guardar al menos fecha y plástico</ActionButton>
              ) : null}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
