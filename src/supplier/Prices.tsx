import { useState } from 'react';
import { PriceImport } from '../PriceImport';
import { useStore } from '../store';
import type { CatalogItem, Price } from '../types';
import { ActionButton, Badge, Chips, Empty, Search, useToast } from '../ui';
import { RejectedNotice, isRejected } from '../RejectedNotice';
import { ReferenceLink } from '../ReferenceLink';
import { matches, money } from '../utils';
import { useSort } from '../sort';

type Filter = 'all' | 'missing' | 'pending' | 'rejected';

export function Prices() {
  const store = useStore();
  const [importar, setImportar] = useState(false);
  const [q, setQ] = useState('');
  const byCode = new Map(store.prices.map((p) => [p.item_code, p]));
  // Only references that have been on a Jiulong order in the app
  const catalog = store.catalog.filter((c) => c.first_ordered_at || byCode.has(c.item_code));
  const missing = catalog.filter((c) => {
    const price = byCode.get(c.item_code);
    return price?.current_price == null && price?.change_status !== 'pending';
  }).length;
  const rejected = catalog.filter((c) => isRejected(byCode.get(c.item_code))).length;
  const pending = store.prices.filter((p) => p.change_status === 'pending').length;
  const [filter, setFilter] = useState<Filter>('all');
  const rows = catalog.filter((c) => {
    const p = byCode.get(c.item_code);
    if (filter === 'missing' && (p?.current_price != null || p?.change_status === 'pending')) return false;
    if (filter === 'rejected' && !isRejected(p)) return false;
    if (filter === 'pending' && !(p?.change_status === 'pending')) return false;
    return matches(q, c.item_code, c.description);
  });
  const statusRank = (code: string) => { const p = byCode.get(code); return !p || p.current_price === null ? 0 : isRejected(p) ? 1 : p.change_status === 'pending' ? 2 : 3; };
  const { sorted, by } = useSort(rows, {
    ref: (c) => c.item_code,
    desc: (c) => c.description,
    price: (c) => byCode.get(c.item_code)?.current_price,
    status: (c) => statusRank(c.item_code),
  });

  return (
    <div className="stack">
      {importar && <PriceImport onClose={() => setImportar(false)} />}
      <div className="sheet-bar">
        <Search value={q} onChange={setQ} placeholder="Search reference or description" />
        <Chips<Filter> value={filter} onChange={setFilter} options={[['all', 'All', catalog.length], ['missing', 'No price yet', missing], ['pending', 'In review', pending], ['rejected', 'Change rejected', rejected]]} />
        {!store.readOnly && <button className="btn" onClick={() => setImportar(true)}>⬆ Upload price Excel</button>}
      </div>
      <section className="card">
        {rows.length === 0 ? (
          <Empty icon="⌕" title="Nothing to show" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>{by('ref', 'Reference')}</th><th>{by('desc', 'Description')}</th><th>{by('price', 'Agreed price')}</th><th>{by('status', 'Status')}</th><th>Proposal</th></tr>
              </thead>
              <tbody>
                {sorted.slice(0, 400).map((c) => <PriceRow key={c.item_code} item={c} price={byCode.get(c.item_code)} />)}
              </tbody>
            </table>
            {rows.length > 400 && <p className="muted pad small">Showing 400 of {rows.length}. Use the search to find a reference.</p>}
          </div>
        )}
      </section>
    </div>
  );
}

function PriceRow({ item, price }: { item: CatalogItem; price?: Price }) {
  const store = useStore();
  const toast = useToast();
  const base = price?.current_price !== null && price?.current_price !== undefined ? String(price.current_price) : '';
  const [value, setValue] = useState(base);
  const [cur, setCur] = useState<'EUR' | 'USD'>(price?.currency ?? 'EUR');
  const dirty = value !== base || cur !== (price?.currency ?? 'EUR');
  const waiting = price?.change_status === 'pending';
  const agreed = waiting ? price?.previous_price : price?.current_price;
  const agreedCurrency = waiting ? undefined : price?.currency;
  const [editing, setEditing] = useState(false);

  return (
    <tr className={isRejected(price) ? 'attn' : ''}>
      <td><b><ReferenceLink itemCode={item.item_code}>{item.item_code}</ReferenceLink></b></td>
      <td className="muted truncate">{item.description}</td>
      <td>{agreed == null ? '—' : agreedCurrency ? money(agreed, agreedCurrency) : String(agreed)}</td>
      <td>{waiting ? <span className="stack-xs"><Badge tone="warn">In review</Badge><small>{money(price?.current_price, price?.currency)} proposed</small></span>
        : isRejected(price) ? <span className="stack-xs"><Badge tone="bad">Change rejected</Badge>{price && <RejectedNotice price={price} compact />}</span>
        : agreed == null ? <Badge tone="muted">No price yet</Badge>
        : <Badge tone="ok">Agreed</Badge>}</td>
      <td>
        {editing ? <div className="price-edit">
          <input type="number" inputMode="decimal" min={0} step="0.0001" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.0000" aria-label="Proposed unit price" />
          <select aria-label="Currency" value={cur} onChange={(e) => setCur(e.target.value as 'EUR' | 'USD')}>
            <option>EUR</option>
            <option>USD</option>
          </select>
          {dirty && (
            <ActionButton
              className="btn primary sm"
              busyText="…"
              disabled={store.readOnly}
              onClick={async () => {
                const n = Number(value);
                if (value === '' || !Number.isFinite(n) || n < 0) return toast('Enter a valid price.', 'error');
                const r = await store.savePrice(item.item_code, n, cur);
                toast(r.ok ? 'Sent to TECASA for approval.' : r.error, r.ok ? 'ok' : 'error');
                if (r.ok) setEditing(false);
              }}
            >
              Send to TECASA
            </ActionButton>
          )}
          <button className="mini-link" onClick={() => setEditing(false)}>Cancel</button>
        </div> : !store.readOnly && !waiting && <button className="btn sm" onClick={() => { setValue(base); setCur(price?.currency ?? 'EUR'); setEditing(true); }}>Propose price →</button>}
      </td>
    </tr>
  );
}
