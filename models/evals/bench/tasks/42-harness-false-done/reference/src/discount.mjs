import { roundCents } from './money.mjs';
export const discounted = (price, pct) => roundCents(price * (1 - pct / 100));
