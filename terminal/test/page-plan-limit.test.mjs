// The page plan's time limit (agent-pages.mjs pageBrief, BRIEF_MAX_MS; 16 Dec 2026). On the M2 that evening hearth 4.0 shared
// Poseidon with two 200k Cline chats, wrote the six-line plan at 3 words a second, and held the real work back 147 s with only
// "planning the page" on screen. Past the limit the plan is skipped in a line and the work starts. Fake servers only.
import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-plan-limit-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { Agent } = await import('../src/agent/agent.mjs');
const { BRIEF_MAX_MS } = await import('../src/agent/agent-pages.mjs');
const { BRIEF_SYSTEM } = await import('../src/agent/design.mjs');
const { startFakeServer } = await import('./fake-server.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../../models/index.mjs');

const PLAN = { text: 'Main thing: the figure\nSize: a card 380 px wide, centred\nParts: title, figure, change\nLook: the theme\nStates: none\nPhone: full width' };
const route = (j) => (j.messages?.[0]?.content === BRIEF_SYSTEM ? PLAN : null);

async function planWith(delayMs, limitMs) {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-plan-limit-'));
  const fake = await startFakeServer([], { route, delayMs, chunk: 6 });
  const keep = { b: process.env.AGENTIC_DESIGN_BRIEF, m: process.env.AGENTIC_DESIGN_BRIEF_MS };
  process.env.AGENTIC_DESIGN_BRIEF = 'on';
  process.env.AGENTIC_DESIGN_BRIEF_MS = String(limitMs);
  const notes = [];
  const agent = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd, system: 'test', thinking: false, ctx: 32768, mode: 'edits', flows: false, verify: false, checkIns: false, ask: async () => ({ choice: 'yes' }) });
  agent.on('note', (e) => notes.push(e.text));
  const t0 = Date.now();
  try {
    const brief = await agent.pageBrief('make a dashboard page', '', new AbortController().signal);
    return { brief, notes, ms: Date.now() - t0 };
  } finally {
    for (const [k, v] of [['AGENTIC_DESIGN_BRIEF', keep.b], ['AGENTIC_DESIGN_BRIEF_MS', keep.m]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await fake.close();
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('a page plan that takes too long is skipped in a line, and the work goes on', async () => {
  // ~25 pieces at 300 ms each: ~7.5 s of writing, against a 1 s limit
  const r = await planWith(300, 1000);
  expect(r.brief).toBeNull();
  expect(r.ms).toBeLessThan(4000);
  expect(r.notes.at(-1)).toMatch(/^Page plan skipped: the model took over 1 s \(a busy server\), so the work starts without it\.$/);
}, 20_000);

test('a page plan in time is kept as before', async () => {
  const r = await planWith(2, 5000);
  expect(r.brief).toContain('Main thing: the figure');
  expect(r.notes.at(-1)).toMatch(/^Page plan \([\d.]+ s\): Main thing: the figure · /);
}, 20_000);

test('the Stop button still stops it as a stop, not a skip', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-plan-limit-'));
  const fake = await startFakeServer([], { route, delayMs: 300, chunk: 6 });
  process.env.AGENTIC_DESIGN_BRIEF = 'on';
  const agent = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd, system: 'test', thinking: false, ctx: 32768, mode: 'edits', flows: false, verify: false, checkIns: false, ask: async () => ({ choice: 'yes' }) });
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 300);
  try {
    await expect(agent.pageBrief('make a dashboard page', '', stop.signal)).rejects.toBeDefined();
  } finally {
    delete process.env.AGENTIC_DESIGN_BRIEF;
    await fake.close();
    rmSync(cwd, { recursive: true, force: true });
  }
}, 20_000);

test('the limit is 25 s unless set', () => {
  const keep = process.env.AGENTIC_DESIGN_BRIEF_MS;
  delete process.env.AGENTIC_DESIGN_BRIEF_MS;
  expect(BRIEF_MAX_MS()).toBe(25_000);
  process.env.AGENTIC_DESIGN_BRIEF_MS = '40000';
  expect(BRIEF_MAX_MS()).toBe(40_000);
  if (keep === undefined) delete process.env.AGENTIC_DESIGN_BRIEF_MS; else process.env.AGENTIC_DESIGN_BRIEF_MS = keep;
});
