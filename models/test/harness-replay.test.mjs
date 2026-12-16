// The harness replay (models/evals/tools/harness-replay.mjs, 16 Dec 2026): a saved conversation's calls through the
// harness, no model. On a small fixture: the looks are counted, the nudge fires once at 8 looks, the status lines are
// counted with the characters they add, and a request starts the count again.
import { test, expect } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-replay-test-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { replay, sum } = await import('../evals/tools/harness-replay.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../index.mjs');

const call = (i, name, args) => ({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
const result = (i, content) => ({ role: 'tool', tool_call_id: `c${i}`, content });

test('a saved conversation through the harness: looks, one nudge at 8, status lines and what they add', () => {
  const messages = [{ role: 'system', content: 'x' }, { role: 'user', content: 'fix the tax in cart.mjs' }];
  for (let i = 0; i < 9; i++) messages.push(call(i, 'Bash', { command: `cat file${i}.mjs` }), result(i, `content ${i}`));
  messages.push(call(9, 'Edit', { path: 'cart.mjs', old_text: 'a', new_text: 'b' }), result(9, 'Edited cart.mjs'));
  messages.push({ role: 'user', content: 'now the docs' }, call(10, 'Read', { path: 'README.md' }), result(10, 'readme'));
  const r = replay(messages, MODELS[DEFAULT_MODEL]);
  expect(r).toMatchObject({ requests: 2, calls: 11, shellLooks: 9, nudges: 1 });
  expect(r.looks).toBe(10);
  expect(r.statusNotes).toBeGreaterThan(0);
  expect(r.addedChars).toBeGreaterThan(0);
  const s = sum([r, r]);
  expect(s).toMatchObject({ conversations: 2, calls: 22, nudges: 2 });
  expect(s.addedShare).toBeGreaterThan(0);
});
