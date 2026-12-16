import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dq } from '../src/quote.mjs';
test('dq', () => { assert.equal(dq('a b'), '"a b"'); });
