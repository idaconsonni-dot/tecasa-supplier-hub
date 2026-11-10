import type { RouteDef } from '../App';
import { isOpenShipment, isReady, lineStates, openLinePlans, supplierDocsDone } from '../calc';
import type { Data } from '../store';
import { Home } from './Home';
import { ProductionDates } from './ProductionDates';
import { PrepareShipment } from './PrepareShipment';
import { Shipments } from './Shipments';
import { Prices } from './Prices';

export const supplierRoutes: RouteDef[] = [
  { id: 'home', icon: '⌂', label: 'Today', title: 'Today', sub: 'Three simple steps. Start with the first one that has a number.' },
  { id: 'dates', icon: '1', step: 1, label: 'Production dates', title: 'Production dates', sub: 'Tell TECASA when each order line will be ready.' },
  { id: 'ship', icon: '2', step: 2, label: 'Prepare shipment', title: 'Prepare shipment', sub: 'Select the goods that are ready and link them to your invoice.' },
  { id: 'shipments', icon: '3', step: 3, label: 'Shipments & documents', title: 'Shipments & documents', sub: 'Upload the Commercial Invoice and Packing List for each shipment.' },
  { id: 'prices', icon: '€', label: 'Price list', title: 'Price list', sub: 'Keep your unit prices up to date. TECASA reviews every change.' },
];

export function supplierCounts(d: Data) {
  const states = lineStates(d.poLines, d.plans);
  const plans = openLinePlans(d);
  return {
    needDate: states.filter((s) => s.needsDate).length,
    late: states.filter((s) => s.late || s.pastDue).length,
    ready: plans.filter(isReady).length,
    planned: plans.filter((p) => p.status === 'planned').length,
    missingDocs: d.shipments.filter((s) => isOpenShipment(s) && !supplierDocsDone(s)).length,
    missingPrices: Math.max(0, d.catalog.length - d.prices.length),
  };
}

export function navCountsSupplier(d: Data): Record<string, number> {
  const c = supplierCounts(d);
  return { dates: c.needDate, ship: c.ready, shipments: c.missingDocs };
}

export function SupplierApp({ route, go }: { route: string; go: (r: string) => void }) {
  switch (route) {
    case 'dates':
      return <ProductionDates />;
    case 'ship':
      return <PrepareShipment go={go} />;
    case 'shipments':
      return <Shipments />;
    case 'prices':
      return <Prices />;
    default:
      return <Home go={go} />;
  }
}
