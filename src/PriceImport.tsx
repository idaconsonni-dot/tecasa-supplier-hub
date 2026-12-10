import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useStore } from './store';
import { ActionButton, Modal, useToast } from './ui';
import { fmt, money } from './utils';

type Celda = string | number | boolean | null;
type Fila = Celda[];

/** El Excel de Jiulong trae "NT 122 AVE", "NT122AVE" o "NT-122-AVE" para lo mismo:
 *  se compara sin espacios, guiones ni puntos. */
const normaliza = (v: unknown) => String(v ?? '').toUpperCase().replace(/[\s.\-_]/g, '').trim();

/** Segunda oportunidad: fuera lo que va entre comillas ("UKCA MARKED") y la X del final
 *  que usamos nosotros y Jiulong no siempre pone. */
const normalizaSuave = (v: unknown) => normaliza(String(v ?? '').replace(/["“”].*?["“”]/g, '')).replace(/X$/, '');

const esNumero = (v: Celda) => typeof v === 'number' ? Number.isFinite(v) : Boolean(v) && Number.isFinite(Number(String(v).replace(',', '.')));
const aNumero = (v: Celda) => typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));

/** La fila de cabecera es la que más textos tiene entre las primeras del Excel. */
function buscaCabecera(filas: Fila[]) {
  let mejor = 0;
  let max = 0;
  filas.slice(0, 10).forEach((fila, i) => {
    const textos = fila.filter((c) => typeof c === 'string' && c.trim().length > 1 && c.trim().length < 40).length;
    if (textos > max) { max = textos; mejor = i; }
  });
  return mejor;
}

const PISTAS_REF = /(model|型号|品号|referencia|reference|item|c[óo]digo|code|tecasa)/i;
const PISTAS_PRECIO = /(new price|price|precio|价格|euro|eur)/i;

interface Props { onClose: () => void; es?: boolean }

/** Sube el Excel de precios del proveedor, enseña qué cambia y guarda solo lo que se marque. */
export function PriceImport({ onClose, es }: Props) {
  const store = useStore();
  const toast = useToast();
  const t = (a: string, b: string) => (es ? a : b);

  const [nombre, setNombre] = useState('');
  const [hojas, setHojas] = useState<string[]>([]);
  const [libro, setLibro] = useState<XLSX.WorkBook | null>(null);
  const [hoja, setHoja] = useState('');
  const [cabecera, setCabecera] = useState(0);
  const [colRef, setColRef] = useState(-1);
  const [colPrecio, setColPrecio] = useState(-1);
  const [moneda, setMoneda] = useState<'EUR' | 'USD'>('EUR');
  const [quitados, setQuitados] = useState<Set<number>>(new Set());

  /** Todas las referencias que conocemos, por su forma normalizada. */
  const conocidas = useMemo(() => {
    const exactas = new Map<string, string>();
    const suaves = new Map<string, string>();
    [...store.catalog.map((c) => c.item_code), ...store.poLines.map((l) => l.item_code), ...store.allPoLines.map((l) => l.item_code), ...store.prices.map((p) => p.item_code)]
      .filter(Boolean)
      .forEach((code) => {
        exactas.set(normaliza(code), code);
        const suave = normalizaSuave(code);
        if (!suaves.has(suave)) suaves.set(suave, code);
      });
    return {
      has: (v: unknown) => exactas.has(normaliza(v)) || suaves.has(normalizaSuave(v)),
      get: (v: unknown) => exactas.get(normaliza(v)) ?? suaves.get(normalizaSuave(v)),
    };
  }, [store.catalog, store.poLines, store.allPoLines, store.prices]);

  const filas: Fila[] = useMemo(() => {
    if (!libro || !hoja) return [];
    return XLSX.utils.sheet_to_json<Fila>(libro.Sheets[hoja], { header: 1, raw: true, defval: null });
  }, [libro, hoja]);

  const cabeceras = filas[cabecera] ?? [];

  const abrir = async (file: File) => {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    setLibro(wb);
    setHojas(wb.SheetNames);
    setNombre(file.name);
    elegirHoja(wb, wb.SheetNames[0]);
  };

  /** Al cambiar de hoja se vuelven a adivinar la cabecera y las dos columnas. */
  const elegirHoja = (wb: XLSX.WorkBook, nombreHoja: string) => {
    setHoja(nombreHoja);
    setQuitados(new Set());
    const f = XLSX.utils.sheet_to_json<Fila>(wb.Sheets[nombreHoja], { header: 1, raw: true, defval: null });
    const cab = buscaCabecera(f);
    setCabecera(cab);
    const titulos = (f[cab] ?? []).map((c) => String(c ?? ''));
    const datos = f.slice(cab + 1);

    // Referencia: la columna cuyo título lo sugiere y que más referencias nuestras acierta
    let ref = -1;
    let aciertos = -1;
    titulos.forEach((titulo, i) => {
      const matches = datos.filter((fila) => conocidas.has(normaliza(fila[i]))).length;
      const puntos = matches * 10 + (PISTAS_REF.test(titulo) ? 5 : 0);
      if (matches > 0 && puntos > aciertos) { aciertos = puntos; ref = i; }
    });
    if (ref < 0) ref = titulos.findIndex((titulo) => PISTAS_REF.test(titulo));
    setColRef(ref);

    // Precio: de las columnas con números, la última cuyo título hable de precio
    const candidatas = titulos.map((titulo, i) => ({ titulo, i }))
      .filter(({ i }) => datos.filter((fila) => esNumero(fila[i])).length >= Math.max(3, datos.length * 0.2));
    const conNombre = candidatas.filter(({ titulo }) => PISTAS_PRECIO.test(titulo));
    setColPrecio((conNombre.at(-1) ?? candidatas.at(-1))?.i ?? -1);
  };

  /** Lo que haría la importación, fila a fila. */
  const lineas = useMemo(() => {
    if (colRef < 0 || colPrecio < 0) return [];
    return filas.slice(cabecera + 1).map((fila, i) => {
      const bruto = String(fila[colRef] ?? '').trim();
      const code = conocidas.get(normaliza(bruto));
      const precio = esNumero(fila[colPrecio]) ? Math.round(aNumero(fila[colPrecio]) * 10000) / 10000 : null;
      const actual = code ? store.prices.find((p) => p.item_code === code) : undefined;
      return { i, bruto, code, precio, antes: actual?.current_price ?? null, monedaAntes: actual?.currency };
    }).filter((x) => x.bruto && x.precio !== null);
  }, [filas, cabecera, colRef, colPrecio, conocidas, store.prices]);

  const encontradas = lineas.filter((x) => x.code);
  const cambian = encontradas.filter((x) => x.antes === null || Math.abs((x.antes ?? 0) - (x.precio ?? 0)) > 0.00005);
  const sinCambio = encontradas.length - cambian.length;
  const desconocidas = lineas.filter((x) => !x.code);
  const aGuardar = cambian.filter((x) => !quitados.has(x.i));

  const guardar = async () => {
    const r = await store.savePrices(aGuardar.map((x) => ({ itemCode: x.code!, price: x.precio!, currency: moneda })));
    if (!r.ok) return toast(r.error, 'error');
    toast(t(`${fmt(r.saved ?? 0)} precios guardados.`, `${fmt(r.saved ?? 0)} prices saved.`), 'ok');
    onClose();
  };

  return (
    <Modal title={t('Subir precios desde Excel', 'Upload prices from Excel')} onClose={onClose} wide>
      <div className="stack">
        <label className="field">
          <span>{t('Archivo (.xls o .xlsx)', 'File (.xls or .xlsx)')}</span>
          <input type="file" accept=".xls,.xlsx,.csv" onChange={(e) => e.target.files?.[0] && abrir(e.target.files[0])} />
        </label>

        {libro && (
          <>
            <p className="muted">{nombre} · {t('hojas', 'sheets')}: {hojas.length}</p>
            <div className="imp-opts">
              <label className="field">
                <span>{t('Hoja', 'Sheet')}</span>
                <select value={hoja} onChange={(e) => elegirHoja(libro, e.target.value)}>
                  {hojas.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
              <label className="field">
                <span>{t('Fila de cabecera', 'Header row')}</span>
                <select value={cabecera} onChange={(e) => setCabecera(Number(e.target.value))}>
                  {filas.slice(0, 10).map((_, i) => <option key={i} value={i}>{t('Fila', 'Row')} {i + 1}</option>)}
                </select>
              </label>
              <label className="field">
                <span>{t('Columna de la referencia', 'Reference column')}</span>
                <select value={colRef} onChange={(e) => setColRef(Number(e.target.value))}>
                  <option value={-1}>—</option>
                  {cabeceras.map((c, i) => <option key={i} value={i}>{String(c ?? '').slice(0, 40) || `(${t('columna', 'column')} ${i + 1})`}</option>)}
                </select>
              </label>
              <label className="field">
                <span>{t('Columna del precio', 'Price column')}</span>
                <select value={colPrecio} onChange={(e) => setColPrecio(Number(e.target.value))}>
                  <option value={-1}>—</option>
                  {cabeceras.map((c, i) => <option key={i} value={i}>{String(c ?? '').slice(0, 40) || `(${t('columna', 'column')} ${i + 1})`}</option>)}
                </select>
              </label>
              <label className="field">
                <span>{t('Moneda', 'Currency')}</span>
                <select value={moneda} onChange={(e) => setMoneda(e.target.value as 'EUR' | 'USD')}><option>EUR</option><option>USD</option></select>
              </label>
            </div>

            <p className="imp-resumen">
              <b>{fmt(cambian.length)}</b> {t('precios cambian', 'prices change')}
              {sinCambio > 0 && <> · {fmt(sinCambio)} {t('ya estaban igual', 'already the same')}</>}
              {desconocidas.length > 0 && <> · <span className="warn-text">{fmt(desconocidas.length)} {t('referencias que no son nuestras', 'references we do not have')}</span></>}
            </p>

            {cambian.length > 0 && (
              <div className="table-wrap imp-tabla">
                <table className="table">
                  <thead><tr>
                    <th />
                    <th>{t('En el Excel', 'In the file')}</th>
                    <th>{t('Nuestra referencia', 'Our reference')}</th>
                    <th className="num">{t('Precio actual', 'Current price')}</th>
                    <th className="num">{t('Precio nuevo', 'New price')}</th>
                    <th className="num">{t('Cambio', 'Change')}</th>
                  </tr></thead>
                  <tbody>
                    {cambian.map((x) => {
                      const dif = x.antes !== null && x.antes > 0 ? ((x.precio! - x.antes) / x.antes) * 100 : null;
                      return (
                        <tr key={x.i} className={quitados.has(x.i) ? 'dim' : ''}>
                          <td><input type="checkbox" checked={!quitados.has(x.i)} onChange={(e) => {
                            const s = new Set(quitados);
                            if (e.target.checked) s.delete(x.i); else s.add(x.i);
                            setQuitados(s);
                          }} /></td>
                          <td className="mono">{x.bruto}</td>
                          <td><b>{x.code}</b></td>
                          <td className="num">{x.antes !== null ? money(x.antes, x.monedaAntes ?? moneda, 'es-ES') : <span className="muted">{t('sin precio', 'no price')}</span>}</td>
                          <td className="num"><b>{money(x.precio, moneda, 'es-ES')}</b></td>
                          <td className="num">{dif === null ? '—' : <span className={dif > 0 ? 'bad-text' : 'ok-text'}>{dif > 0 ? '+' : ''}{dif.toFixed(1)} %</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {desconocidas.length > 0 && (
              <details className="imp-otras">
                <summary>{fmt(desconocidas.length)} {t('referencias del Excel que no están en nuestro catálogo', 'references in the file that are not in our catalogue')}</summary>
                <p className="mono">{desconocidas.slice(0, 60).map((x) => x.bruto).join(' · ')}{desconocidas.length > 60 ? ' …' : ''}</p>
              </details>
            )}

            <div className="row-actions">
              <ActionButton className="btn primary" busyText={t('Guardando…', 'Saving…')} disabled={aGuardar.length === 0} onClick={guardar}>
                {t(`Guardar ${fmt(aGuardar.length)} precios`, `Save ${fmt(aGuardar.length)} prices`)}
              </ActionButton>
              <button className="btn ghost" onClick={onClose}>{t('Cancelar', 'Cancel')}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
