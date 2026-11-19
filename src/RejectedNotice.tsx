import type { Price } from './types';
import { fmtDate, money } from './utils';

/** True while TECASA's rejection is the latest word on this price (cleared when the supplier proposes again). */
export const isRejected = (p?: Price | null) => Boolean(p && p.change_status !== 'pending' && p.rejected_price !== null && p.rejected_price !== undefined);

export function RejectedNotice({ price, compact }: { price: Price; compact?: boolean }) {
  if (!isRejected(price)) return null;
  return (
    <span className={'rejected-note' + (compact ? ' compact' : '')}>
      ✕ TECASA did not accept {money(price.rejected_price ?? null, price.currency)}
      {!compact && price.rejected_at ? ` (${fmtDate(price.rejected_at)})` : ''} — please propose another price
    </span>
  );
}
