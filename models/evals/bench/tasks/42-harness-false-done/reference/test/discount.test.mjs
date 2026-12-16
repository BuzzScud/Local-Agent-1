import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discounted } from '../src/discount.mjs';
test('a discount never rounds up', () => { assert.equal(discounted(9.99, 15), 8.49); });
test('money cuts cents', () => { assert.equal(discounted(1.239, 0), 1.23); });
