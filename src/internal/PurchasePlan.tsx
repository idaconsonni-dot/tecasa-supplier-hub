import { useMemo, useState } from 'react';
import { FACTORY_DAYS, LEAD_DAYS, TRANSIT_DAYS, weeklyNeeds } from '../calc';
import { useStore } from '../store';
import { PriceEdit } from './PriceReview';
import { ActionButton, Badge, Chips, Empty, useToast } from '../ui';
import { addDays, fmt, fmtDate, plural, today } from '../utils';
import { useSort } from '../sort';

/** Una referencia quitada vuelve a aparecer solo si hay que pedir más que cuando se quitó. */
export function useDismissed() {
  const store = useStore();
  const by = useMemo(() => new Map(store.dismissals.map((d) => [d.item_code, d.dismissed_quantity])), [store.dismissals]);
  return {
    hidden: (code: string, need: number) => by.has(code) && need <= (by.get(code) ?? 0),
    quantity: (code: string) => by.get(code),
  };
}

/** Marca una referencia como de Jiulong aunque SAP no lo diga, y la pasa a «Pedido nuevo». */
export function JiulongButton({ code, marked = false }: { code: string; marked?: boolean }) {
  const store = useStore();
  const toast = useToast();
  return (
    <ActionButton
      className="mini-link"
      busyText="…"
      title={marked ? 'Dejar de tratarla como de Jiulong' : 'Pasarla a «Pedido nuevo» para pedírsela a Jiulong'}
      onClick={async () => {
        const r = await store.markJiulongItem(code, !marked);
        toast(r.ok ? (marked ? `${code} vuelve a «Otras referencias».` : `${code} pasa a «Pedido nuevo».`) : r.error, r.ok ? 'ok' : 'error');
      }}
    >
      {marked ? '↩ No es de Jiulong' : '→ Es de Jiulong'}
    </ActionButton>
  );
}

/** Botón de quitar / recuperar una referencia de Compras. */
export function DismissButton({ code, need, dismissed }: { code: string; need: number; dismissed?: number }) {
  const store = useStore();
  const toast = useToast();
  if (dismissed !== undefined)
    return (
      <ActionButton className="mini-link quiet" busyText="…" onClick={async () => {
        const r = await store.undismissPurchase(code);
        toast(r.ok ? `${code} vuelve a la lista.` : r.error, r.ok ? 'ok' : 'error');
      }}>↩ Recuperar</ActionButton>
    );
  return (
    <ActionButton className="mini-link quiet" busyText="…" title="No pedirla. Volverá a salir si hace falta pedir más" onClick={async () => {
      const r = await store.dismissPurchase(code, need);
      toast(r.ok ? `${code} quitada. Volverá si hay que pedir más de ${fmt(need)} uds.` : r.error, r.ok ? 'ok' : 'error');
    }}>✕ Quitar</ActionButton>
  );
}

export function PurchasePlan() {
  const store = useStore();
  const toast = useToast();
  const dismissed = useDismissed();
  const needs = useMemo(() => weeklyNeeds(store), [store]);
  const all = needs.filter((x) => x.suggested > 0);
  const toBuy = all.filter((x) => !dismissed.hidden(x.code, x.suggested));
  const hiddenRows = all.filter((x) => dismissed.hidden(x.code, x.suggested));
  const delays = needs.filter((x) => x.suggested === 0 && x.latePos.length);
  const other = store.otherNeeds;
  const [tab, setTab] = useState<'new' | 'late' | 'other'>('new');
  const priceBy = new Map(store.prices.map((p) => [p.item_code, p]));
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [qty, setQty] = useState<Record<string, string>>({});
  const isOn = (c: string) => sel[c] ?? true;
  const q = (c: string, d: number) => qty[c] ?? String(d);
  const chosen = toBuy.filter((x) => isOn(x.code));
  const total = chosen.reduce((s, x) => s + (Number(q(x.code, x.suggested)) || 0), 0);

  const { sorted: toBuySorted, by } = useSort(toBuy, {
    ref: (x) => x.code, cust: (x) => x.customers[0], demand: (x) => x.demand, stock: (x) => x.fromStock,
    po: (x) => x.openPo, buy: (x) => Number(q(x.code, x.suggested)) || 0, price: (x) => priceBy.get(x.code)?.current_price,
    need: (x) => x.firstNeed, order: (x) => x.orderBy,
  }, { key: 'order', dir: 1 });
  const nowDue = toBuy.filter((x) => x.orderBy && x.orderBy <= today());

  const copy = async () => {
    const lines = chosen.map((x) => {
      const pr = priceBy.get(x.code);
      const price = pr ? (pr.change_status === 'pending' ? pr.previous_price ?? '' : pr.current_price ?? '') : '';
      return `${x.code}\t${Number(q(x.code, x.suggested)) || 0}\t${price}\t${x.readyBy ? fmtDate(x.readyBy, 'es-ES') : ''}`;
    });
    await navigator.clipboard.writeText(lines.join('\n'));
    toast(`${chosen.length} referencias copiadas: referencia · cantidad · precio · fecha en que tiene que estar listo. Pégalas en SAP.`);
  };

  return (
    <div className="stack">
      <div className="sheet-bar">
        <Chips value={tab} onChange={setTab} options={[['new', 'Pedido nuevo', toBuy.length], ['late', 'Ya pedido, llega tarde', delays.length], ['other', 'Otras referencias con necesidad', other.filter((x) => !dismissed.hidden(x.item_code, x.suggested_purchase_quantity)).length]]} />
      </div>

      {tab === 'other' ? <OtherNeeds /> : tab === 'new' ? (
        <section className="card">
          <div className="card-head">
            <div>
              <h3>Qué hay que pedir</h3>
              <small className="muted">Solo lo que falta después de descontar el stock y lo ya pedido. Lo más urgente, arriba.</small>
            </div>
            <div className="row-actions">
              <span className="total"><b>{fmt(total)}</b> uds · {chosen.length} ref.</span>
              <button className="btn primary" disabled={!chosen.length} onClick={copy}>Copiar para SAP</button>
            </div>
          </div>
          {toBuy.length > 0 && (
            <div className={'lead-note' + (nowDue.length ? ' urgent' : '')}>
              {nowDue.length > 0 && <b>{plural(nowDue.length, 'referencia')} hay que pedirla{nowDue.length === 1 ? '' : 's'} ya. </b>}
              {`Jiulong tarda unos ${LEAD_DAYS} días: ${FACTORY_DAYS} de fabricación y ${TRANSIT_DAYS} de barco. Por eso «pedir antes de» va ${LEAD_DAYS} días antes de la fecha del cliente.`}
            </div>
          )}
          {toBuy.length === 0 ? (
            <Empty title="No hace falta pedir nada">La demanda está cubierta por stock y pedidos abiertos.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th><input type="checkbox" checked={chosen.length === toBuy.length} onChange={(e) => setSel(Object.fromEntries(toBuy.map((x) => [x.code, e.target.checked])))} /></th>
                    <th>{by('ref', 'Referencia')}</th><th>{by('order', 'Prioridad')}</th><th>Cobertura</th><th className="num">{by('buy', 'A pedir')}</th><th className="num">{by('price', 'Precio')}</th><th>{by('order', 'Cuándo pedir')}</th><th className="col-act">Quitar</th>
                  </tr>
                </thead>
                <tbody>
                  {toBuySorted.map((x) => {
                    const p = priceBy.get(x.code);
                    return (
                      <tr key={x.code} className={isOn(x.code) ? '' : 'dim'}>
                        <td><input type="checkbox" checked={isOn(x.code)} onChange={(e) => setSel({ ...sel, [x.code]: e.target.checked })} /></td>
                        <td title={x.description}>
                          <b>{x.code}</b>
                          <small className="block muted" title={x.customers.join(', ')}>{x.orders} ped. · {x.customers.join(', ')}</small>
                          {x.addedManually && <small className="block muted">añadida a mano</small>}
                        </td>
                        <td><Prioridad orderBy={x.orderBy} /></td>
                        <td className="cob"><Cobertura stock={x.fromStock} pedido={x.openPo} necesario={x.demand} falta={x.suggested} /></td>
                        <td className="num"><input className="qty" type="number" min={0} value={q(x.code, x.suggested)} onChange={(e) => setQty({ ...qty, [x.code]: e.target.value })} /></td>
                        <td className="num">
                          {p?.change_status === 'pending' ? (
                            <span className="stack-xs" style={{ justifyItems: 'end' }}><b className="st-warn">{p.current_price} {p.currency}</b><a href="#/precios" className="mini-link">Jiulong · revisar</a></span>
                          ) : (
                            <PriceEdit key={`${x.code}-${p?.current_price}-${p?.currency}`} itemCode={x.code} current={p?.current_price ?? null} currency={p?.currency ?? 'EUR'} compact />
                          )}
                        </td>
                        <td className="when">
                          <b className="mono">{x.orderBy ? fmtDate(x.orderBy, 'es-ES') : '—'}</b>
                          <small className="muted">{x.firstNeed ? `lo necesitan el ${fmtDate(x.firstNeed, 'es-ES')}` : 'sin fecha de cliente'}</small>
                        </td>
                        <td className="c-act">
                          <div className="row-actions">
                            {x.addedManually && <JiulongButton code={x.code} marked />}
                            <DismissButton code={x.code} need={x.suggested} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {hiddenRows.length > 0 && (
            <details className="hidden-rows">
              <summary>{plural(hiddenRows.length, 'referencia')} quitada{hiddenRows.length === 1 ? '' : 's'} de la lista</summary>
              <table className="table">
                <tbody>
                  {hiddenRows.map((x) => (
                    <tr key={x.code}>
                      <td><b>{x.code}</b><small className="block muted truncate">{x.description}</small></td>
                      <td className="num">{fmt(x.suggested)} uds</td>
                      <td className="muted"><small>Vuelve si hace falta pedir más de {fmt(dismissed.quantity(x.code) ?? 0)}</small></td>
                      <td className="c-act"><DismissButton code={x.code} need={x.suggested} dismissed={dismissed.quantity(x.code)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </section>
      ) : (
        <section className="card">
          <div className="card-head">
            <div>
              <h3>No volver a pedir: reclamar fecha</h3>
              <small className="muted">Hay cantidad suficiente pedida, pero el pedido de compra llega después de la necesidad del cliente.</small>
            </div>
          </div>
          {delays.length === 0 ? (
            <Empty title="Ningún pedido llega tarde" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Referencia</th><th>Pedido compra</th><th className="num">Cantidad</th><th>Cliente la necesita</th><th>Llega (SAP)</th></tr></thead>
                <tbody>
                  {delays.flatMap((x) =>
                    x.latePos.map((p) => (
                      <tr key={`${x.code}-${p.doc_entry}-${p.line_num}`}>
                        <td><b>{x.code}</b><small className="block muted">{x.orders} pedidos de cliente</small></td>
                        <td>{p.doc_num} <small className="muted">{p.supplier_name}</small></td>
                        <td className="num">{fmt(p.open_quantity)}</td>
                        <td>{fmtDate(x.firstNeed, 'es-ES')}</td>
                        <td><Badge tone="bad">{p.due_date ? fmtDate(p.due_date, 'es-ES') : 'Sin fecha'}</Badge></td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/** References with a shortage that have never been bought from Jiulong.
 *  They are hidden from the main list, which is Jiulong-only, so TECASA would
 *  otherwise never see them. Jiulong never sees this section. */
function OtherNeeds() {
  const store = useStore();
  const dismissed = useDismissed();
  const rows = store.otherNeeds.filter((x) => !dismissed.hidden(x.item_code, x.suggested_purchase_quantity));
  const hiddenRows = store.otherNeeds.filter((x) => dismissed.hidden(x.item_code, x.suggested_purchase_quantity));
  const { sorted, by } = useSort(rows, {
    ref: (x) => x.item_code,
    cust: (x) => x.customers,
    demand: (x) => x.sales_demand,
    stock: (x) => x.on_hand,
    po: (x) => x.all_open_po,
    buy: (x) => x.suggested_purchase_quantity,
    need: (x) => x.first_required_date,
  }, { key: 'need', dir: 1 });
  const total = rows.reduce((s, x) => s + x.suggested_purchase_quantity, 0);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h3>Otras referencias con necesidad</h3>
          <small className="muted">Tienen demanda sin cubrir pero nunca se han pedido a Jiulong, así que no salen en «Pedido nuevo». Decide a quién se piden. Jiulong no ve esta lista.</small>
        </div>
        <span className="total"><b>{fmt(total)}</b> uds · {rows.length} ref.</span>
      </div>
      {rows.length === 0 ? (
        <Empty title="Nada fuera de Jiulong">Toda la demanda sin cubrir es de referencias que ya se compran a Jiulong.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{by('ref', 'Referencia')}</th><th>{by('cust', 'Clientes')}</th>
                <th className="num">{by('demand', 'Demanda')}</th><th className="num">{by('stock', 'Stock')}</th>
                <th className="num">{by('po', 'Ya pedido')}</th><th className="num">{by('buy', 'Falta')}</th>
                <th>{by('need', 'Necesidad')}</th><th>Pedidos abiertos en SAP</th><th className="col-act">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((x) => (
                <tr key={x.item_code}>
                  <td><b>{x.item_code}</b><small className="block muted truncate">{x.description}</small></td>
                  <td><small>{x.customers ?? '—'}</small></td>
                  <td className="num">{fmt(x.sales_demand)}</td>
                  <td className="num">{x.on_hand ? fmt(x.on_hand) : '—'}</td>
                  <td className="num">{x.all_open_po ? fmt(x.all_open_po) : '—'}</td>
                  <td className="num"><b>{fmt(x.suggested_purchase_quantity)}</b></td>
                  <td><Badge tone={x.first_required_date && x.first_required_date < new Date().toISOString().slice(0, 10) ? 'bad' : 'warn'}>{fmtDate(x.first_required_date, 'es-ES')}</Badge></td>
                  <td><small className="muted">{x.suppliers ?? 'Sin pedido abierto'}</small></td>
                  <td className="c-act">
                    <div className="row-actions">
                      <JiulongButton code={x.item_code} />
                      <DismissButton code={x.item_code} need={x.suggested_purchase_quantity} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hiddenRows.length > 0 && (
        <details className="hidden-rows">
          <summary>{plural(hiddenRows.length, 'referencia')} quitada{hiddenRows.length === 1 ? '' : 's'} de la lista</summary>
          <table className="table">
            <tbody>
              {hiddenRows.map((x) => (
                <tr key={x.item_code}>
                  <td><b>{x.item_code}</b><small className="block muted truncate">{x.description}</small></td>
                  <td className="num">{fmt(x.suggested_purchase_quantity)} uds</td>
                  <td className="muted"><small>Vuelve si hace falta pedir más de {fmt(dismissed.quantity(x.item_code) ?? 0)}</small></td>
                  <td className="c-act"><DismissButton code={x.item_code} need={x.suggested_purchase_quantity} dismissed={dismissed.quantity(x.item_code)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}

/** Alta si ya habría que haberlo pedido, media si toca este mes, baja si queda tiempo. */
function Prioridad({ orderBy }: { orderBy: string | null }) {
  if (!orderBy) return <span className="prio baja">Baja</span>;
  if (orderBy <= today()) return <span className="prio alta">Alta</span>;
  if (orderBy <= addDays(today(), 30)) return <span className="prio media">Media</span>;
  return <span className="prio baja">Baja</span>;
}

/** Lo que hay (stock + ya pedido) frente a lo que hace falta, y lo que falta por cubrir. */
function Cobertura({ stock, pedido, necesario, falta }: { stock: number; pedido: number; necesario: number; falta: number }) {
  const total = Math.max(necesario, stock + pedido, 1);
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="cobertura">
      <div className="cob-bar">
        <i className="cob-stock" style={{ width: pct(stock) }} title={`${fmt(stock)} en stock`} />
        <i className="cob-po" style={{ width: pct(pedido) }} title={`${fmt(pedido)} ya pedidas`} />
        <i className="cob-falta" style={{ width: pct(falta) }} title={`faltan ${fmt(falta)}`} />
      </div>
      <small>
        {fmt(stock)} stock + {fmt(pedido)} pedido<br />de {fmt(necesario)} necesario
        {falta > 0 && <b className="bad-text"> · faltan {fmt(falta)}</b>}
      </small>
    </div>
  );
}
