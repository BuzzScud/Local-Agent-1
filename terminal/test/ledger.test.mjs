// What the conversation holds has one owner (terminal/src/agent/ledger.mjs): the parts say what happened, the ledger
// keeps the number, and no part writes the count itself.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Ledger, ledgerOf } from '../src/agent/ledger.mjs';
import { TOK_PER } from '../src/agent/agent-said.mjs';

test('add, swap, free, the server\'s count and a recount', () => {
  const l = new Ledger();
  l.add('x'.repeat(360));
  expect(l.used).toBe(100);
  l.add('y'.repeat(36), 30);
  expect(l.used).toBe(140);
  l.add(500);
  expect(l.used).toBe(640);
  l.swap('a'.repeat(360), 'b'.repeat(720));
  expect(l.used).toBe(740);
  l.free(1000);
  expect(l.used).toBe(0);
  l.served({ prompt_tokens: 9000, completion_tokens: 300 });
  expect(l.used).toBe(9300);
  l.recount([{ content: 'z'.repeat(360) }, { content: '', reasoning_content: 'r'.repeat(36) }]);
  expect(l.used).toBe(1300 + 110);
});

test('the rate is learnt from the server and starts again for another model', () => {
  const l = new Ledger();
  expect(l.learn(25_000, 10_000, 'm1')).toBe(true);
  expect(l.per).toBe(2.5);
  expect(l.tok('x'.repeat(250))).toBe(100);
  expect(l.learn(5_000, 1_000, 'm2')).toBe(false);
  expect(l.per).toBe(TOK_PER);
});

test('a part used on its own keeps its plain number', () => {
  const fake = { ctxUsed: 50 };
  ledgerOf(fake).add('x'.repeat(36), 30);
  expect(fake.ctxUsed).toBe(90);
  ledgerOf(fake).free(100);
  expect(fake.ctxUsed).toBe(0);
});

test('no part of the agent writes the count itself', () => {
  const dir = join(import.meta.dir, '..', 'src', 'agent');
  const writes = readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'ledger.mjs').flatMap((f) => readFileSync(join(dir, f), 'utf8').split('\n').map((line, i) => ({ f, i: i + 1, line })).filter((x) => /\bthis\.ctxUsed\s*(=(?!=)|\+=|-=)/.test(x.line)).map((x) => `${x.f}:${x.i}`));
  expect(writes).toEqual([]);
});
