import { LATE } from '../config/billing.mjs';
// The late fee on an invoice paid after its due date: a flat part and a part per day late, capped.
export function lateFee(daysLate) {
  if (daysLate <= LATE.graceDays) return 0;
  return Math.min(LATE.flat + LATE.perDay * (daysLate - LATE.graceDays), LATE.cap);
}
