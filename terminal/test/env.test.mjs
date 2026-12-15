// The list of switches (terminal/src/env.mjs) and the code agree: every AGENTIC_* name the terminal's code names is
// in the list, and every name in the list is still named somewhere in the code.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SWITCHES, switchesSet, switchesLine } from '../src/env.mjs';

const SRC = join(import.meta.dir, '..', 'src');
function filesIn(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? filesIn(p) : /\.(mjs|jsx|js)$/.test(n) && n !== 'env.mjs' ? [p] : [];
  });
}
const named = new Set(filesIn(SRC).flatMap((f) => readFileSync(f, 'utf8').match(/\bAGENTIC_[A-Z0-9_]+\b/g) ?? []));

test('every switch the code names is in the list', () => {
  const missing = [...named].filter((n) => !SWITCHES[n]).sort();
  expect(missing).toEqual([]);
});

test('every switch in the list is still named in the code', () => {
  const gone = Object.keys(SWITCHES).filter((n) => !named.has(n)).sort();
  expect(gone).toEqual([]);
});

test('each switch says who it is for and what it does', () => {
  for (const [name, s] of Object.entries(SWITCHES)) {
    expect(['you', 'process', 'tests', 'old']).toContain(s.for);
    expect(s.about.length).toBeGreaterThan(5);
    expect(name).toMatch(/^AGENTIC_[A-Z0-9_]+$/);
  }
});

test('the switches set are listed, a key is never shown whole, and /status names only yours', () => {
  const env = { AGENTIC_LEAN: 'on', AGENTIC_SEARCH_KEY: 'abcdef123456', AGENTIC_HOME: '/tmp/x', AGENTIC_MADE_UP: '1', PATH: '/bin' };
  const set = switchesSet(env);
  expect(set.map((s) => s.name)).toEqual(['AGENTIC_HOME', 'AGENTIC_LEAN', 'AGENTIC_MADE_UP', 'AGENTIC_SEARCH_KEY']);
  expect(set.find((s) => s.name === 'AGENTIC_SEARCH_KEY').value).toBe('abcd…');
  expect(set.find((s) => s.name === 'AGENTIC_MADE_UP').for).toBe('unknown');
  expect(switchesLine(env)).toBe('AGENTIC_LEAN=on · AGENTIC_MADE_UP=1 · AGENTIC_SEARCH_KEY=abcd…');
  expect(switchesLine({ AGENTIC_HOME: '/tmp/x' })).toBe(null);
});
