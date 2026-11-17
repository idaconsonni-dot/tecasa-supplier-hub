import type { RouteDef } from '../App';
import { isOpenShipment, lineStates, supplierDocsDone } from '../calc';
import type { Data } from '../store';
import { Orders } from './Orders';
import { Shipments } from './Shipments';

export const supplierRoutes: RouteDef[] = [
  { id: 'orders', icon: '≡', label: 'Production', title: 'Production', sub: "Accept TECASA's requested ready date or propose another. A reference stays here until its full quantity is confirmed." },
  { id: 'shipments', icon: '◇', label: 'Shipments', title: 'Shipments', sub: 'Confirm what is shipping, the departure date, invoice number, Invoice and Packing List.' },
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
  return <Orders />;
}
