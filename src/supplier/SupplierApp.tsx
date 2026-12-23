import type { RouteDef } from '../App';
import { isOpenShipment, lineStates, supplierDocsDone } from '../calc';
import type { Data } from '../store';
import { Orders } from './Orders';
import { Home } from './Home';
import { Shipments } from './Shipments';
import { Prices } from './Prices';

export const supplierRoutes: RouteDef[] = [
  { id: 'home', icon: '⌂', label: 'Home', title: 'Home', sub: 'What needs your attention today.' },
  { id: 'orders', icon: '≡', label: 'Orders', title: 'Orders', sub: 'Everything about each order in one place: PDF, your confirmation, ready dates and prices. Then ship the goods.' },
  { id: 'prices', icon: '€', label: 'Prices', title: 'Prices', sub: 'Request a price change. TECASA must approve it before it becomes valid.' },
  { id: 'shipments', icon: '◇', label: 'Shipments', title: 'Shipments', sub: 'Confirm what is shipping, the departure date, invoice number, Invoice and Packing List.' },
];

export function navCountsSupplier(d: Data): Record<string, number> {
  const states = lineStates(d.poLines, d.plans, d.dateRequests);
  return {
    orders: states.filter((s) => s.needsDate).length,
    prices: d.prices.filter((p) => p.proposed_price == null && p.rejected_price !== null && p.rejected_price !== undefined).length,
    shipments: d.shipments.filter((s) => isOpenShipment(s) && !supplierDocsDone(s)).length,
  };
}

export function SupplierApp({ route, go }: { route: string; go: (r: string) => void }) {
  if (route === 'home') return <Home go={go} />;
  if (route === 'shipments') return <Shipments />;
  if (route === 'prices') return <Prices />;
  return <Orders />;
}
