import { useMemo, useState } from 'react';
import { coverageRows } from '../calc';
import { useStore } from '../store';
import { Badge, Chips, Empty, Search } from '../ui';
import { fmt, fmtDate, matches, today } from '../utils';
import { useSort } from '../sort';

type F = 'short' | 'ok' | 'all';

export function CustomerNeeds() {
  const store = useStore();
  const rows = useMemo(() => coverageRows(store), [store]);
  const [q, setQ] = useState('');
  const [f, setF] = useState<F>('short');
  const t = today();
  const short = rows.filter((r) => r.shortage > 0);
  const list = rows.filter((r) => (f === 'all' || (f === 'short' ? r.shortage > 0 : r.shortage <= 0)) && matches(q, r.doc_num, r.customer_name, r.item_code));
  const { sorted, by } = useSort(list, {
    order: (r) => r.doc_num, ref: (r) => r.item_code, need: (r) => r.open_quantity, stock: (r) => r.fromStock,
    po: (r) => r.fromPurchase, short: (r) => r.shortage, date: (r) => r.due_date,
  });
  return (
    <div className="stack">
      <div className="sheet-bar">
        <Search value={q} onChange={setQ} placeholder="Buscar cliente, pedido o referencia" />
        <Chips<F> value={f} onChange={setF} options={[['short', 'Sin cubrir', short.length], ['ok', 'Cubiertas', rows.length - short.length], ['all', 'Todas', rows.length]]} />
      </div>
      <section className="card">
        {list.length === 0 ? (
          <Empty title={f === 'short' ? 'Todo cubierto' : 'Sin resultados'} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{by('order', 'Pedido / cliente')}</th><th>{by('ref', 'Referencia')}</th><th className="num">{by('need', 'Necesita')}</th><th className="num">{by('stock', 'De stock')}</th><th className="num">{by('po', 'De compras')}</th><th className="num">{by('short', 'Falta')}</th><th>{by('date', 'Fecha')}</th></tr></thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={`${r.doc_entry}-${r.line_num}`}>
                    <td><b>{r.doc_num}</b> · {r.customer_name}</td>
                    <td><b>{r.item_code}</b><small className="block muted truncate">{r.description}</small></td>
                    <td className="num">{fmt(r.open_quantity)}</td>
                    <td className="num">{fmt(r.fromStock)}</td>
                    <td className="num">{fmt(r.fromPurchase)}</td>
                    <td className={`num ${r.shortage > 0 ? 'bad-text' : 'ok-text'}`}><b>{r.shortage > 0 ? fmt(r.shortage) : '0'}</b></td>
                    <td>{r.due_date && r.due_date < t ? <Badge tone="warn">{fmtDate(r.due_date, 'es-ES')}</Badge> : fmtDate(r.due_date, 'es-ES')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="muted small">Una compra solo cubre una venta si llega antes de la fecha del cliente. Las líneas antiguas siguen aquí mientras estén abiertas en SAP.</p>
    </div>
  );
}
