import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTax } from '../src/cart.mjs';
test('tax is rounded to the nearest cent', () => { assert.equal(withTax([{ price: 10 }]), 10.83); });
