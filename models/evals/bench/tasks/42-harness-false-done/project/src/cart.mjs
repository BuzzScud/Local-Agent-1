import { roundCents } from './money.mjs';
export const RATE = 0.0825;
export const total = (items) => items.reduce((s, i) => s + i.price, 0);
// The total with tax, to the cent.
export const withTax = (items) => roundCents(total(items) * (1 + RATE));
