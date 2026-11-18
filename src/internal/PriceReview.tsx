import { useState } from 'react';
import { useStore } from '../store';
import { ActionButton, Badge, Chips, Empty, Search, useToast } from '../ui';
import { ReferenceLink } from '../ReferenceLink';
import { fmtDate, matches, money } from '../utils';

type F = 'pending' | 'all' | 'missing';

export function PriceReview() {
  const store = useStore();
  const toast = useToast();
  const byCode = new Map(store.prices.map((p) => [p.item_code, p]));
  // Only references that have been on a Jiulong order in the app
  const catalog = store.catalog.filter((c) => c.first_ordered_at || byCode.has(c.item_code));
  const isPending = (code: string) => { const p = byCode.get(code); return Boolean(p && p.change_status === 'pending' && p.previous_price !== null); };
  const pending = catalog.filter((c) => isPending(c.item_code)).length;
  const missing = catalog.filter((c) => !byCode.has(c.item_code)).length;
  const [f, setF] = useState<F>(pending ? 'pending' : 'all');
  const [q, setQ] = useState('');
  const rows = store.catalog
    .filter((c) => (f === 'all' || (f === 'pending' ? isPending(c.item_code) : !byCode.has(c.item_code))) && matches(q, c.item_code, c.description))
    .sort((a, b) => Number(isPending(b.item_code)) - Number(isPending(a.item_code)));

  return (
    <div className="stack">
      <div className="sheet-bar">
        <Search value={q} onChange={setQ} placeholder="Buscar referencia o descripción" />
        <Chips<F> value={f} onChange={setF} options={[['pending', 'Por revisar', pending], ['all', 'Todas', catalog.length], ['missing', 'Sin precio', missing]]} />
      </div>
      <section className="card">
        {rows.length === 0 ? (
          <Empty title={f === 'pending' ? 'No hay cambios de precio pendientes' : 'Sin resultados'} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Referencia</th><th>Descripción</th><th className="num">Anterior</th><th className="num">Actual</th><th>Cambio</th><th>Fecha</th><th>Decisión</th></tr></thead>
              <tbody>
                {rows.slice(0, 400).map((c) => {
                  const p = byCode.get(c.item_code);
                  const pct = p?.previous_price ? ((p.current_price - p.previous_price) / p.previous_price) * 100 : null;
                  return (
                    <tr key={c.item_code}>
                      <td><b><ReferenceLink itemCode={c.item_code}>{c.item_code}</ReferenceLink></b></td>
                      <td className="muted truncate">{c.description}</td>
                      <td className="num">{p ? money(p.previous_price, p.currency, 'es-ES') : '—'}</td>
                      <td className="num"><b>{p ? money(p.current_price, p.currency, 'es-ES') : '—'}</b></td>
                      <td>{pct !== null && isPending(c.item_code) ? <Badge tone={pct > 0 ? 'bad' : 'ok'}>{pct > 0 ? '+' : ''}{pct.toFixed(1)}%</Badge> : ''}</td>
                      <td>{p ? fmtDate(p.changed_at, 'es-ES') : ''}</td>
                      <td>
                        {p && isPending(c.item_code) ? (
                          <div className="row-actions">
                            <ActionButton className="btn primary sm" busyText="…" onClick={async () => { const r = await store.reviewPrice(p, 'accepted'); toast(r.ok ? 'Precio aceptado.' : r.error, r.ok ? 'ok' : 'error'); }}>Aceptar</ActionButton>
                            <ActionButton className="btn ghost sm" busyText="…" onClick={async () => { const r = await store.reviewPrice(p, 'rejected'); toast(r.ok ? 'Se mantiene el precio anterior.' : r.error, r.ok ? 'ok' : 'error'); }}>Rechazar</ActionButton>
                          </div>
                        ) : p?.review_decision === 'rejected' ? <Badge tone="bad">Rechazado</Badge> : p?.review_decision === 'accepted' ? <Badge tone="ok">Aceptado</Badge> : p ? <Badge tone="muted">Vigente</Badge> : <Badge tone="muted">Sin precio</Badge>}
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
