// A routine step thinks briefly (10 Dec 2026, ROUTINE_THINK): the first step of a message and a step after a tool failed
// think up to the model's cap; a step after tools that landed thinks up to ROUTINE_THINK. AGENTIC_THINK=old keeps the old way.
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { Agent } = await import('../src/agent/agent.mjs');
const { ROUTINE_THINK } = await import('../src/agent/agent-said.mjs');
const { startFakeServer } = await import('./fake-server.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../../models/index.mjs');

const model = { ...MODELS[DEFAULT_MODEL], thinkingBudget: 2048 };

async function capsFor(effort = 'medium') {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-routine-'));
  writeFileSync(join(cwd, 'a.txt'), 'one\n');
  writeFileSync(join(cwd, 'b.txt'), 'two\n');
  const fake = await startFakeServer([
    { tool: { name: 'Read', args: { path: 'a.txt' } } }, // step 0: the message's first step
    { tool: { name: 'Read', args: { path: 'missing.txt' } } }, // step 1: after a Read that landed
    { tool: { name: 'Read', args: { path: 'b.txt' } } }, // step 2: after a Read that failed
    { text: 'Done.' }, // step 3: after a Read that landed
  ]);
  const a = new Agent({ url: fake.url, model, cwd, system: 's', thinking: true, effort, ctx: 131072, memory: false, flows: false, way: 'model', hooks: [], confirmPlan: false, mode: 'edits' });
  const caps = [];
  a.on('waiting', (w) => caps.push(w.thinkCap));
  try { await a.send('read the files'); } finally { await fake.close(); }
  return { caps, sent: fake.requests.map((r) => r.thinking_budget_tokens) };
}

test('the first step and a step after a failed tool think fully; routine steps think up to ROUTINE_THINK', async () => {
  const { caps, sent } = await capsFor();
  expect(caps.slice(0, 4)).toEqual([2048, ROUTINE_THINK, 2048, ROUTINE_THINK]);
  expect(sent[1]).toBe(ROUTINE_THINK);
  expect(sent[3]).toBe(ROUTINE_THINK);
  expect(sent[0] ?? 2048).toBe(2048);
});

// 14 Dec 2026 (the owner's pick "Follow effort"): High thinks up to twice the model's own budget, Medium its own; the
// server's cap is High's (serverBudget), so a Medium step sends its own cap with the request.
test('the full cap follows Effort: Medium the model\'s own, High twice it', async () => {
  const medium = await capsFor('medium');
  const high = await capsFor('high');
  expect([medium.caps[0], high.caps[0]]).toEqual([2048, 4096]);
  expect(medium.sent[0]).toBe(2048);
  expect(high.sent[0]).toBeUndefined();
});

test('AGENTIC_THINK=old keeps the full cap on every step', async () => {
  process.env.AGENTIC_THINK = 'old';
  try {
    const { caps } = await capsFor();
    expect(caps.slice(0, 4).every((c) => c === 2048)).toBe(true);
  } finally { delete process.env.AGENTIC_THINK; }
});
