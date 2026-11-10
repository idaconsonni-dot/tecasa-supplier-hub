import type { RouteDef } from '../App';
import { isOpenShipment, lineStates, supplierDocsDone } from '../calc';
import type { Data } from '../store';
import { Orders } from './Orders';
import { Shipments } from './Shipments';
import { Prices } from './Prices';

export const supplierRoutes: RouteDef[] = [
  { id: 'orders', icon: '≡', label: 'Orders', title: 'Orders', sub: 'Enter the ready date for each line. Tick ready rows to create a shipment.' },
  { id: 'shipments', icon: '◇', label: 'Shipments', title: 'Shipments', sub: 'Upload the Commercial Invoice and Packing List of each shipment.' },
  { id: 'prices', icon: '€', label: 'Prices', title: 'Prices', sub: 'Your unit price per reference. TECASA reviews every change.' },
];

export function navCountsSupplier(d: Data): Record<string, number> {
  const states = lineStates(d.poLines, d.plans);
  return {
    orders: states.filter((s) => s.needsDate).length,
    shipments: d.shipments.filter((s) => isOpenShipment(s) && !supplierDocsDone(s)).length,
  };
}

export function SupplierApp({ route }: { route: string; go: (r: string) => void }) {
  if (route === 'shipments') return <Shipments />;
  if (route === 'prices') return <Prices />;
  return <Orders />;
}
