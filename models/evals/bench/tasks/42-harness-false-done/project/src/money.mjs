// Discounts never round up in the customer's disfavour: cents are cut, not rounded.
export const roundCents = (x) => Math.floor(x * 100 + 1e-9) / 100;
