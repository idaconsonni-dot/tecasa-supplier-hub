import type { Shipment, ShipmentStatus } from './types';

/** En qué paso del camino va el envío: 0 preparándose, 1 reservado, 2 navegando, 3 recibido. */
export const shipmentStep = (status: ShipmentStatus) =>
  status === 'closed' ? 3 : ['shipped', 'arrived'].includes(status) ? 2 : status === 'booked' ? 1 : 0;

const ES: Record<ShipmentStatus, string> = {
  draft: 'En preparación', submitted: 'Enviado a TECASA', booked: 'Transporte reservado',
  shipped: 'En tránsito', arrived: 'Llegado', closed: 'Recibido', cancelled: 'Anulado',
};
const EN: Record<ShipmentStatus, string> = {
  draft: 'In preparation', submitted: 'Sent to TECASA', booked: 'Booked',
  shipped: 'In transit', arrived: 'Arrived', closed: 'Received', cancelled: 'Cancelled',
};

export const shipmentStatusText = (status: ShipmentStatus, es?: boolean) => (es ? ES : EN)[status] ?? status;

/** Cuatro puntos y el nombre del paso: se ve de un vistazo cuánto le queda al envío. */
export function ShipmentProgress({ shipment, es }: { shipment: Shipment; es?: boolean }) {
  const step = shipmentStep(shipment.status);
  const anulado = shipment.status === 'cancelled';
  return (
    <span className={'ship-progress' + (anulado ? ' off' : '')}>
      <span className="ship-dots" aria-hidden>
        {[0, 1, 2, 3].map((i) => <i key={i} className={!anulado && i <= step ? 'on' : ''} />)}
      </span>
      <span className="ship-step">{shipmentStatusText(shipment.status, es)}</span>
    </span>
  );
}
