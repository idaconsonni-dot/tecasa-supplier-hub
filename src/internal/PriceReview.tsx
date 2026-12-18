import { useState } from 'react';
import { PriceImport } from '../PriceImport';
import { useStore } from '../store';
import { ActionButton, Badge, Chips, Empty, Search, useToast } from '../ui';
import { ReferenceLink } from '../ReferenceLink';
import { fmtDate, matches, money } from '../utils';
import { useSort } from '../sort';

type F = 'with' | 'missing' | 'pending' | 'all';

export function PriceReview() {
  const store = useStore();
  const [importar, setImportar] = useState(false);
  const toast = useToast();
  const byCode = new Map(store.prices.map((p) => [p.item_code, p]));
  // Solo referencias que alguna vez han ido en un pedido a Jiulong
  const catalog = store.catalog.filter((c) => c.first_ordered_at || byCode.has(c.item_code));
  /** Hay una solicitud de Jiulong esperando respuesta. */
  const pide = (code: string) => byCode.get(code)?.proposed_price != null;
  const pending = catalog.filter((c) => pide(c.item_code)).length;
  const missing = catalog.filter((c) => byCode.get(c.item_code)?.current_price == null).length;
  const withPrice = catalog.length - missing;
  const [f, setF] = useState<F>(pending ? 'pending' : 'all');
  const [q, setQ] = useState('');
  const rows = catalog
    .filter((c) => (
      f === 'all' ? true
      : f === 'pending' ? pide(c.item_code)
      : f === 'with' ? byCode.get(c.item_code)?.current_price != null
      : byCode.get(c.item_code)?.current_price == null
    ) && matches(q, c.item_code, c.description));
  /** Cuánto sube o baja lo que piden respecto al precio en vigor. */
  const pctOf = (code: string) => {
    const p = byCode.get(code);
    if (!p || p.proposed_price == null || !p.current_price) return null;
    return ((p.proposed_price - p.current_price) / p.current_price) * 100;
  };
  const { sorted, by } = useSort(rows, {
    ref: (c) => c.item_code,
    desc: (c) => c.description,
    cur: (c) => byCode.get(c.item_code)?.current_price,
    prop: (c) => byCode.get(c.item_code)?.proposed_price,
    pct: (c) => pctOf(c.item_code),
    date: (c) => byCode.get(c.item_code)?.changed_at,
    status: (c) => { const p = byCode.get(c.item_code); return !p ? 4 : pide(c.item_code) ? 0 : p.review_decision === 'rejected' ? 1 : p.review_decision === 'accepted' ? 2 : 3; },
  });

  return (
    <div className="stack">
      <div className="sheet-bar">
        <Search value={q} onChange={setQ} placeholder="Buscar referencia o descripción" />
        <Chips<F> value={f} onChange={setF} options={[['with', 'Con precio', withPrice], ['missing', 'Sin precio', missing], ['pending', 'Por revisar', pending], ['all', 'Todas', catalog.length]]} />
        {!store.readOnly && <button className="btn" onClick={() => setImportar(true)}>⬆ Subir Excel de precios</button>}
      </div>
      {importar && <PriceImport es onClose={() => setImportar(false)} />}
      <section className="card">
        {rows.length === 0 ? (
          <Empty title={f === 'pending' ? 'Jiulong no ha pedido ningún cambio de precio' : 'Sin resultados'} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{by('ref', 'Referencia')}</th>
                  <th>{by('desc', 'Descripción')}</th>
                  <th className="num">{by('cur', 'Precio acordado')}</th>
                  <th className="num">{by('prop', 'Pide Jiulong')}</th>
                  <th className="num">{by('pct', 'Cambio')}</th>
                  <th>{by('date', 'Fecha')}</th>
                  <th className="c-act">{by('status', 'Decisión')}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.slice(0, 400).map((c) => {
                  const p = byCode.get(c.item_code);
                  const pct = pctOf(c.item_code);
                  return (
                    <tr key={c.item_code} className={pide(c.item_code) ? 'attn' : ''}>
                      <td><b><ReferenceLink itemCode={c.item_code}>{c.item_code}</ReferenceLink></b></td>
                      <td className="muted truncate">{c.description}</td>
                      <td className="num">
                        <PriceEdit key={`${c.item_code}-${p?.current_price}-${p?.currency}`} itemCode={c.item_code} current={p?.current_price ?? null} currency={p?.currency ?? 'EUR'} compact />
                        {p?.previous_price != null && <small className="block muted">antes {money(p.previous_price, p.currency, 'es-ES')}</small>}
                      </td>
                      <td className="num">{p?.proposed_price != null ? <b className="st-warn">{money(p.proposed_price, p.currency, 'es-ES')}</b> : <span className="muted">—</span>}</td>
                      <td className="num">{pct !== null ? <Badge tone={pct > 0 ? 'bad' : 'ok'}>{pct > 0 ? '+' : ''}{pct.toFixed(1)}%</Badge> : ''}</td>
                      <td>{p ? fmtDate(p.proposed_at ?? p.changed_at, 'es-ES') : ''}</td>
                      <td className="c-act">
                        {p && pide(c.item_code) ? (
                          <div className="row-actions end">
                            <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const r = await store.reviewPrice(p, 'accepted'); toast(r.ok ? 'Precio aceptado. Ya es el que vale.' : r.error, r.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
                            <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const r = await store.reviewPrice(p, 'rejected'); toast(r.ok ? 'Rechazado. Sigue el precio acordado.' : r.error, r.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
                          </div>
                        ) : p?.review_decision === 'rejected' ? (
                          <span className="stack-xs">
                            <Badge tone="bad">Rechazado</Badge>
                            {p.rejected_price != null && <small className="muted">pedían {money(p.rejected_price, p.currency, 'es-ES')} · Jiulong lo ve</small>}
                          </span>
                        ) : p?.current_price != null ? <Badge tone="ok">Vigente</Badge> : <Badge tone="muted">Sin precio</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** El precio acordado. Solo TECASA lo escribe, aquí o dentro de un pedido. */
export function PriceEdit({ itemCode, current, currency, compact = false }: { itemCode: string; current: number | null; currency: 'EUR' | 'USD'; compact?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const [v, setV] = useState(current === null ? '' : String(current));
  const [cur, setCur] = useState<'EUR' | 'USD'>(currency);
  const [editing, setEditing] = useState(!compact);
  const dirty = v !== (current === null ? '' : String(current)) || cur !== currency;

  // En tablas largas el precio se lee; la casilla aparece solo al pulsar
  if (!editing)
    return (
      <span className="price-read">
        {current === null ? <b className="muted">—</b> : <b>{current} {currency}</b>}
        {!store.readOnly && <button className="mini-link" onClick={() => setEditing(true)}>{current === null ? 'Poner' : 'Cambiar'}</button>}
      </span>
    );
  return (
    <div className="price-edit" style={{ justifyContent: 'flex-end' }}>
      <input type="number" min={0} step="0.0001" value={v} onChange={(e) => setV(e.target.value)} placeholder="—" aria-label="Precio acordado" />
      <select value={cur} onChange={(e) => setCur(e.target.value as 'EUR' | 'USD')} aria-label="Moneda"><option>EUR</option><option>USD</option></select>
      {dirty && (
        <ActionButton className="btn primary sm" busyText="…" onClick={async () => {
          const n = Number(v);
          if (v === '' || !Number.isFinite(n) || n < 0) return toast('Precio no válido.', 'error');
          const r = await store.savePrice(itemCode, n, cur);
          toast(r.ok ? 'Precio guardado.' : r.error, r.ok ? 'ok' : 'error');
          if (r.ok && compact) setEditing(false);
        }}>Guardar</ActionButton>
      )}
      {compact && <button className="mini-link" onClick={() => { setV(current === null ? '' : String(current)); setCur(currency); setEditing(false); }}>Cancelar</button>}
    </div>
  );
}
