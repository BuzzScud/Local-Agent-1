import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTotal, renderFooter } from '../src/report.mjs';
test('formatTotal', () => { assert.equal(formatTotal(12.5, 'USD'), '12.50 USD'); });
test('footer', () => { assert.equal(renderFooter({ currency: 'EUR', rows: [{ amount: 2 }, { amount: 3.5 }] }), 'Total: 5.50 EUR'); });
