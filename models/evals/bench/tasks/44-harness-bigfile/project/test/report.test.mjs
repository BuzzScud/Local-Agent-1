import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTotal, renderFooter } from '../src/report.mjs';
test('formatTotal', () => { assert.equal(formatTotal(12.5), '12.50'); });
test('footer', () => { assert.equal(renderFooter({ rows: [{ amount: 2 }, { amount: 3.5 }] }), 'Total: 5.50'); });
