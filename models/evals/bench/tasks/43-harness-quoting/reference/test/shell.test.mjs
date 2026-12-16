import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shellQuote } from '../src/quote.mjs';
test('shellQuote', () => { assert.equal(shellQuote(`it's a "test" \\ of C:\\path\\n`), `'it'\\''s a "test" \\ of C:\\path\\n'`); });
