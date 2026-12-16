import { roundCents } from './money.mjs';
export const RATE = 0.0825;
export const total = (items) => items.reduce((s, i) => s + i.price, 0);
// The total with tax, to the nearest cent.
export const withTax = (items) => Math.round(total(items) * (1 + RATE) * 100) / 100;
