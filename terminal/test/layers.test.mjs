// The terminal's inner layers (the architecture audit of 14 Dec 2026): shared/ holds what two layers both need and imports
// nothing of the app; the agent never reaches into the screen (app/, window/, web/); the tools never reach into the agent or the screen.
// Only the outer seam (terminal/ ↔ models/) was tested before (two-parts.test.mjs).
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dir, '..', 'src');
const importsIn = (dir) => readdirSync(join(SRC, dir)).filter((f) => /\.(mjs|jsx)$/.test(f)).flatMap((f) =>
  [...readFileSync(join(SRC, dir, f), 'utf8').matchAll(/^\s*(?:import|export)\s[^;]*?from\s+'(\.\.\/[a-z]+)\//gm)].map((m) => `${dir}/${f} → ${m[1].slice(3)}`));

test('shared/ imports nothing of the app', () => {
  expect(importsIn('shared').filter((x) => !/→ (shared)$/.test(x))).toEqual([]);
});

test('the agent never imports the screen (app/, window/, web/)', () => {
  expect(importsIn('agent').filter((x) => /→ (app|window|web)$/.test(x))).toEqual([]);
});

test('the tools never import the agent or the screen', () => {
  // (The browser tool takes Chrome's finder from flows/layoutcheck.mjs, which imports nothing of the app.)
  expect(importsIn('tools').filter((x) => /→ (agent|app|window|web)$/.test(x))).toEqual([]);
});
