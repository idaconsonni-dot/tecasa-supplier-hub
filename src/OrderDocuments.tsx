import { useMemo, useState } from 'react';
import { groupByPo, lineStates } from './calc';
import { OrderDocs } from './OrderDocs';
import { ReferenceLink } from './ReferenceLink';
import { useStore } from './store';
import { Badge, Empty, Search } from './ui';
import { fmtDate, matches } from './utils';

export function OrderDocuments({ es = false, canUpload = true, canUploadPo = false }: { es?: boolean; canUpload?: boolean; canUploadPo?: boolean }) {
  const store = useStore();
  const [q, setQ] = useState('');
  const groups = useMemo(() => groupByPo(lineStates(store.poLines, store.plans)), [store.poLines, store.plans]);
  const rows = groups.filter((g) => matches(q, g.doc_num, ...g.refs));
  return (
    <div className="stack">
      <section className="documents-intro">
        <div>
          <span className="eyebrow">{es ? 'DOCUMENTOS DE PEDIDOS' : 'ORDER DOCUMENTS'}</span>
          <h2>{es ? 'Pedidos y confirmaciones' : 'Orders and confirmations'}</h2>
          <p>{es ? 'El PDF enviado a Jiulong y su confirmación quedan juntos y guardados por pedido.' : 'The TECASA purchase order and your confirmation are stored together by order.'}</p>
        </div>
        <Search value={q} onChange={setQ} placeholder={es ? 'Buscar pedido o referencia' : 'Search order or reference'} />
      </section>
      {rows.length === 0 ? <Empty title={es ? 'Sin pedidos' : 'No orders found'} /> : (
        <div className="document-order-list">
          {rows.map((g) => {
            const conf = store.confirmations.find((c) => c.sap_po_number === g.doc_num);
            return (
              <section className="document-order-card" key={g.doc_num}>
                <header>
                  <div><small>{es ? 'PEDIDO SAP' : 'SAP ORDER'}</small><h3>{g.doc_num}</h3></div>
                  <div><small>{es ? 'FECHA DEL PEDIDO' : 'ORDER DATE'}</small><b>{g.lines[0]?.line.order_date ? fmtDate(g.lines[0].line.order_date, es ? 'es-ES' : 'en-GB') : es ? 'Pendiente de SAP' : 'Pending SAP sync'}</b></div>
                  <Badge tone={conf ? 'ok' : 'warn'}>{conf ? (es ? 'Confirmación recibida' : 'Confirmation received') : (es ? 'Falta confirmación' : 'Confirmation missing')}</Badge>
                </header>
                <div className="document-order-body">
                  <div className="document-references">
                    <small>{es ? 'REFERENCIAS' : 'REFERENCES'}</small>
                    <div>{g.refs.map((ref) => <ReferenceLink key={ref} itemCode={ref}>{ref}</ReferenceLink>)}</div>
                  </div>
                  <OrderDocs poNumber={g.doc_num} es={es} canUpload={canUpload} canUploadPo={canUploadPo} />
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
