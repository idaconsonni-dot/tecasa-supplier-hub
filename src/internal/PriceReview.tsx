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
  // Only references that have been on a Jiulong order in the app
  const catalog = store.catalog.filter((c) => c.first_ordered_at || byCode.has(c.item_code));
  const isPending = (code: string) => { const p = byCode.get(code); return p?.change_status === 'pending'; };
  const pending = catalog.filter((c) => isPending(c.item_code)).length;
  const missing = catalog.filter((c) => !byCode.has(c.item_code)).length;
  const withPrice = catalog.length - missing;
  const [f, setF] = useState<F>(pending ? 'pending' : 'all');
  const [q, setQ] = useState('');
  const rows = store.catalog
    .filter((c) => (
      f === 'all' ? true
      : f === 'pending' ? isPending(c.item_code)
      : f === 'with' ? byCode.has(c.item_code)
      : !byCode.has(c.item_code)
    ) && matches(q, c.item_code, c.description))
    .sort((a, b) => Number(isPending(b.item_code)) - Number(isPending(a.item_code)));
  const pctOf = (code: string) => { const p = byCode.get(code); return p?.previous_price && p.current_price !== null ? ((p.current_price - p.previous_price) / p.previous_price) * 100 : null; };
  const { sorted, by } = useSort(rows, {
    ref: (c) => c.item_code,
    desc: (c) => c.description,
    prev: (c) => byCode.get(c.item_code)?.previous_price,
    cur: (c) => byCode.get(c.item_code)?.current_price,
    pct: (c) => pctOf(c.item_code),
    date: (c) => byCode.get(c.item_code)?.changed_at,
    status: (c) => { const p = byCode.get(c.item_code); return !p ? 4 : isPending(c.item_code) ? 0 : p.review_decision === 'rejected' ? 1 : p.review_decision === 'accepted' ? 2 : 3; },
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
          <Empty title={f === 'pending' ? 'No hay cambios de precio pendientes' : 'Sin resultados'} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{by('ref', 'Referencia')}</th><th>{by('desc', 'Descripción')}</th><th className="num">{by('prev', 'Anterior')}</th><th className="num">{by('cur', 'Actual / propuesto')}</th><th>{by('pct', 'Cambio')}</th><th>{by('date', 'Fecha')}</th><th>{by('status', 'Decisión')}</th></tr></thead>
              <tbody>
                {sorted.slice(0, 400).map((c) => {
                  const p = byCode.get(c.item_code);
                  const pct = p?.previous_price && p.current_price !== null ? ((p.current_price - p.previous_price) / p.previous_price) * 100 : null;
                  return (
                    <tr key={c.item_code} className={isPending(c.item_code) ? 'attn' : ''}>
                      <td><b><ReferenceLink itemCode={c.item_code}>{c.item_code}</ReferenceLink></b></td>
                      <td className="muted truncate">{c.description}</td>
                      <td className="num">{p ? money(p.previous_price, p.currency, 'es-ES') : '—'}</td>
                      <td className="num">{isPending(c.item_code) ? <b className="st-warn">{money(p!.current_price, p!.currency, 'es-ES')}</b> : <PriceEdit key={`${c.item_code}-${p?.current_price}-${p?.currency}`} itemCode={c.item_code} current={p?.current_price ?? null} currency={p?.currency ?? 'EUR'} />}</td>
                      <td>{pct !== null && isPending(c.item_code) ? <Badge tone={pct > 0 ? 'bad' : 'ok'}>{pct > 0 ? '+' : ''}{pct.toFixed(1)}%</Badge> : ''}</td>
                      <td>{p ? fmtDate(p.changed_at, 'es-ES') : ''}</td>
                      <td>
                        {p && isPending(c.item_code) ? (
                          <div className="row-actions">
                            <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const r = await store.reviewPrice(p, 'accepted'); toast(r.ok ? 'Precio aceptado.' : r.error, r.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
                            <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const r = await store.reviewPrice(p, 'rejected'); toast(r.ok ? 'Se mantiene el precio anterior.' : r.error, r.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
                          </div>
                        ) : p?.review_decision === 'rejected' ? <span className="stack-xs"><Badge tone="bad">Rechazado</Badge>{p.rejected_price != null && <small className="muted">pedían {money(p.rejected_price, p.currency, 'es-ES')} · Jiulong lo ve</small>}</span> : p?.review_decision === 'accepted' ? <Badge tone="ok">Aceptado</Badge> : p ? <Badge tone="muted">Vigente</Badge> : <Badge tone="muted">Sin precio</Badge>}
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
        <button className="mini-link" onClick={() => setEditing(true)}>{current === null ? 'Poner' : 'Cambiar'}</button>
      </span>
    );
  return (
    <div className="price-edit" style={{ justifyContent: 'flex-end' }}>
      <input type="number" min={0} step="0.0001" value={v} onChange={(e) => setV(e.target.value)} placeholder="—" />
      <select value={cur} onChange={(e) => setCur(e.target.value as 'EUR' | 'USD')}><option>EUR</option><option>USD</option></select>
      {dirty && (
        <ActionButton className="btn primary sm" busyText="…" onClick={async () => {
          const n = Number(v);
          if (v === '' || !Number.isFinite(n) || n < 0) return toast('Precio no válido.', 'error');
          const r = await store.savePrice(itemCode, n, cur);
          toast(r.ok ? 'Precio guardado. El anterior queda visible.' : r.error, r.ok ? 'ok' : 'error');
        }}>Guardar</ActionButton>
      )}
    </div>
  );
}
