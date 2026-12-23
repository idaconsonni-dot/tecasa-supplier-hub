import { Fragment, useMemo, useState } from 'react';
import { groupByPo, lineStates } from './calc';
import { useT } from './i18n';
import { OrderDocs } from './OrderDocs';
import { ReferenceLink } from './ReferenceLink';
import { useStore } from './store';
import { Badge, Search } from './ui';
import { fmtDate, matches } from './utils';
import { useSort } from './sort';

const SHOWN = 3;

export function OrderDocuments({ es = false, canUpload = true, canUploadPo = false }: { es?: boolean; canUpload?: boolean; canUploadPo?: boolean }) {
  const store = useStore();
  const t = useT(es);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const groups = useMemo(() => groupByPo(lineStates(store.poLines, store.plans, store.dateRequests)), [store.poLines, store.plans]);
  const hasConf = (n: number) => store.confirmations.some((c) => c.sap_po_number === n);
  const missing = groups.filter((g) => !hasConf(g.doc_num)).length;
  const [f, setF] = useState<'missing' | 'all'>(missing ? 'missing' : 'all');
  const filtered = groups.filter((g) => (f === 'all' || !hasConf(g.doc_num)) && matches(q, g.doc_num, ...g.refs));
  const { sorted: rows, by } = useSort(filtered, {
    order: (g) => g.doc_num,
    date: (g) => g.lines[0]?.line.order_date,
    refs: (g) => g.refs.length,
    status: (g) => (hasConf(g.doc_num) ? 1 : 0),
  }, { key: 'date', dir: -1 });
  const toggle = (n: number) => setOpen((o) => { const x = new Set(o); x.has(n) ? x.delete(n) : x.add(n); return x; });

  return (
    <div className="sheet-page">
      <div className="sheet-bar">
        <div className="seg">
          <button className={f === 'missing' ? 'active' : ''} onClick={() => setF('missing')}>{es ? 'Falta confirmación' : t('Confirmation missing')} <b>{missing}</b></button>
          <button className={f === 'all' ? 'active' : ''} onClick={() => setF('all')}>{es ? 'Todos' : t('All')} <b>{groups.length}</b></button>
        </div>
        <Search value={q} onChange={setQ} placeholder={es ? 'Buscar pedido o referencia' : t('Search order or reference')} />
      </div>
      {rows.length === 0 ? (
        <div className="sheet-empty">{f === 'missing' && !q ? (es ? '✓ Todos los pedidos tienen confirmación.' : t('✓ All orders have a confirmation.')) : es ? 'Sin pedidos' : t('No orders found')}</div>
      ) : (
        <div className="sheet-wrap">
          <table className="sheet">
            <thead>
              <tr>
                <th>{by('order', es ? 'Pedido' : t('Order'))}</th>
                <th>{by('date', es ? 'Fecha pedido' : t('Order date'))}</th>
                <th>{by('refs', es ? 'Referencias' : t('References'))}</th>
                <th>{es ? 'Documentos' : t('Documents')}</th>
                <th>{by('status', es ? 'Estado' : t('Status'))}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => {
                const expanded = open.has(g.doc_num);
                const refs = expanded ? g.refs : g.refs.slice(0, SHOWN);
                const more = g.refs.length - SHOWN;
                const conf = hasConf(g.doc_num);
                return (
                  <Fragment key={g.doc_num}>
                    <tr>
                      <td><b className="doc-po">{g.doc_num}</b></td>
                      <td>{g.lines[0]?.line.order_date ? fmtDate(g.lines[0].line.order_date, es ? 'es-ES' : 'en-GB') : <span className="muted">—</span>}</td>
                      <td className="doc-refs">
                        {refs.map((ref, i) => <Fragment key={ref}>{i > 0 && ', '}<ReferenceLink itemCode={ref}>{ref}</ReferenceLink></Fragment>)}
                        {more > 0 && (
                          <button className="mini-link" onClick={() => toggle(g.doc_num)}>
                            {expanded ? (es ? 'ver menos' : t('show less')) : es ? `+${more} más` : t('+{n} more').replace('{n}', String(more))}
                          </button>
                        )}
                      </td>
                      <td><OrderDocs poNumber={g.doc_num} es={es} canUpload={canUpload} canUploadPo={canUploadPo} /></td>
                      <td><Badge tone={conf ? 'ok' : 'warn'}>{conf ? (es ? 'Confirmado' : t('Confirmed')) : es ? 'Falta confirmación' : t('Confirmation missing')}</Badge></td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
