import type { RouteDef } from '../App';
import { isOpenShipment, lineStates, supplierDocsDone } from '../calc';
import type { Data } from '../store';
import { Orders } from './Orders';
import { Home } from './Home';
import { Shipments } from './Shipments';
import { Prices } from './Prices';
import { OrderDocuments } from '../OrderDocuments';

export const supplierRoutes: RouteDef[] = [
  { id: 'home', icon: '⌂', label: 'Home', title: 'Home', sub: 'What needs your attention today.' },
  { id: 'orders', icon: '≡', label: 'Production', title: 'Production', sub: "Accept TECASA's requested ready date or propose another. A reference stays here until its full quantity is confirmed." },
  { id: 'prices', icon: '€', label: 'Prices', title: 'Prices', sub: 'Request a price change. TECASA must approve it before it becomes valid.' },
  { id: 'documents', icon: '▤', label: 'Order documents', title: 'Order documents', sub: 'TECASA purchase orders and your order confirmations, together in one place.' },
  { id: 'shipments', icon: '◇', label: 'Shipments', title: 'Shipments', sub: 'Confirm what is shipping, the departure date, invoice number, Invoice and Packing List.' },
];

export function navCountsSupplier(d: Data): Record<string, number> {
  const states = lineStates(d.poLines, d.plans);
  return {
    orders: states.filter((s) => s.needsDate).length,
    prices: d.prices.filter((p) => p.change_status !== 'pending' && p.rejected_price !== null && p.rejected_price !== undefined).length,
    documents: d.poLines.filter((line, i, rows) => rows.findIndex((x) => x.doc_num === line.doc_num) === i && !d.confirmations.some((c) => c.sap_po_number === line.doc_num)).length,
    shipments: d.shipments.filter((s) => isOpenShipment(s) && !supplierDocsDone(s)).length,
  };
}

export function SupplierApp({ route, go }: { route: string; go: (r: string) => void }) {
  if (route === 'home') return <Home go={go} />;
  if (route === 'shipments') return <Shipments />;
  if (route === 'prices') return <Prices />;
  if (route === 'documents') return <OrderDocuments />;
  return <Orders />;
}
