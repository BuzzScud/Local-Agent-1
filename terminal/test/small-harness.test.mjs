// The small-model harness (15 Dec 2026): a model's size from its name, the help that follows the size on every server
// (the owner: "agentic coder steers any model we use right? ensure its correct"), failing lines first, the result header,
// the status lines and the looks nudge.
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sizeFromName, modelSizeOf } from '../src/agent/model-size.mjs';
import { abilitiesOf, sizeAbilitiesOf, doneCheckOf } from '../src/agent/abilities.mjs';
import { failuresFirst, firstFailure } from '../src/tools/run.mjs';
import { bashHead } from '../src/agent/tools.mjs';
import { looksOnly, nudgeKind, LOOKS_NUDGE, DONE_HOOKS } from '../src/agent/agent-harness.mjs';
import { Agent, AUTO } from '../src/agent/agent.mjs';
import { MODELS, DEFAULT_MODEL } from '../../models/index.mjs';

test('sizes from the names servers and this Mac give', () => {
  expect(sizeFromName('Qwen3.5 9B')).toEqual({ total: 9, active: 9 });
  expect(sizeFromName('qwen3.5:9b')).toEqual({ total: 9, active: 9 });
  expect(sizeFromName('bonsai-2:27b')).toEqual({ total: 27, active: 27 });
  expect(sizeFromName('Qwen3.6:35B-A3B')).toEqual({ total: 35, active: 3 });
  expect(sizeFromName('gemma-4-12b-it')).toEqual({ total: 12, active: 12 });
  expect(sizeFromName('hearth')).toBe(null);
  expect(sizeFromName('gpt-oss-120b')).toEqual({ total: 120, active: 120 });
  expect(modelSizeOf({ remote: { kind: 'claude', model: 'claude-opus-5-5' } }).claude).toBe(true);
  expect(modelSizeOf({ remote: { model: 'qwen3-coder-next:latest' } }).known).toBe(false);
});

// The five kinds of server Agentic Coder talks to. The same model must get the same help on each.
const KINDS = { local: undefined, ollama: { ollama: true }, openai: { kind: 'openai' }, hearth: { hearth: true }, claude: { kind: 'claude' } };

test('a small model gets the help on every kind of server', () => {
  const nine = { name: 'Qwen3.5 9B', remote: { model: 'qwen3.5:9b' } };
  for (const [kind, ep] of Object.entries(KINDS)) {
    if (kind === 'claude') continue; // a Claude server serves Claude
    const can = { ...abilitiesOf(ep), ...sizeAbilitiesOf(nine, ep) };
    expect([kind, can.small, can.doneCheck, can.statusNote]).toEqual([kind, true, true, true]);
    expect(doneCheckOf(can, 'off')).toBe(true); // never off for a small model
  }
});

test('a big model: help only where chosen, and hearth keeps its done check', () => {
  const big = { name: 'Big 70B', remote: { model: 'big-70b' } };
  for (const [kind, ep] of Object.entries(KINDS)) {
    const can = { ...abilitiesOf(ep), ...sizeAbilitiesOf(kind === 'claude' ? { remote: { kind: 'claude', model: 'claude-opus-5-5' } } : big, ep) };
    expect(can.small).toBe(false);
    expect(doneCheckOf(can, 'auto')).toBe(kind === 'hearth');
    expect(doneCheckOf(can, 'on')).toBe(true);
    expect(doneCheckOf(can, 'off')).toBe(false);
  }
  // A server's own name with no size: small on this Mac and behind hearth's door, not elsewhere.
  expect(sizeAbilitiesOf({ remote: { model: 'hearth' } }, KINDS.hearth).small).toBe(true);
  expect(sizeAbilitiesOf({ remote: { model: 'coder' } }, KINDS.openai).small).toBe(false);
});

test('the help is decided by what the model can do, never by the server, in the code that gives it', () => {
  const src = (f) => readFileSync(join(import.meta.dir, '..', 'src', 'agent', f), 'utf8');
  const harness = src('agent-harness.mjs');
  expect(harness).not.toMatch(/\.hearth\b|kind\s*===|endpointOf|source\s*===/);
  const hook = /hook\(id\) \{[\s\S]*?\n  \}/.exec(src('agent.mjs'))[0];
  expect(hook).toContain('doneCheckOn');
  expect(hook).not.toMatch(/hearth|claude|ollama/);
});

test('a lean agent with a small model keeps the done check, and only it', () => {
  const agent = new Agent({ url: 'http://127.0.0.1:1', model: MODELS[DEFAULT_MODEL], cwd: '/tmp', system: 'x', lean: true });
  for (const id of DONE_HOOKS) expect(agent.hook(id)).toBe(true);
  for (const id of ['checkin', 'stuck', 'next-step', 'layout']) expect(agent.hook(id)).toBe(false);
});

test('failing lines come first in a long run', () => {
  const lines = [];
  for (let i = 0; i < 150; i++) lines.push(`✓ case ${i} [1ms]`);
  lines.push('✗ cart total adds tax [3ms]', 'error: expect(received).toBe(expected)', '  Expected: 108', '  Received: 100');
  for (let i = 150; i < 300; i++) lines.push(`✓ case ${i} [1ms]`);
  lines.push(' 299 pass', ' 1 fail');
  const r = failuresFirst(lines, 80);
  expect(r.failures).toBe(true);
  expect(r.lines.length).toBeLessThanOrEqual(84);
  expect(r.lines.slice(0, 8).join('\n')).toContain('✗ cart total adds tax');
  expect(r.lines.join('\n')).toContain('Received: 100');
  expect(r.lines.at(-1)).toBe(' 1 fail');
  expect(firstFailure(lines.join('\n'))).toBe('✗ cart total adds tax [3ms]');
  // No failure: the first and last halves, as before.
  const plain = Array.from({ length: 200 }, (_, i) => `line ${i}`);
  expect(failuresFirst(plain, 80).lines[40]).toBe('… 120 lines cut …');
});

test('the header says the exit code first', () => {
  expect(bashHead({ code: 1, lines: ['a', 'b'], total: 812, failuresFirst: true }, '4 s')).toBe('[exit 1 · 4 s · 812 lines, failing lines first]\n');
  expect(bashHead({ code: 0, lines: ['ok'], total: 1 }, '0 s')).toBe('');
  expect(bashHead({ code: 0, lines: ['a', '… 700 lines cut …', 'b'], total: 702 }, '3 s')).toBe('[exit 0 · 3 s · 702 lines, the start and the end shown]\n');
  expect(bashHead({ code: 2, lines: [], total: 0 }, '0 s')).toBe('[exit 2 · 0 s · no output]\n');
  expect(bashHead({ code: null, timedOut: true, lines: ['x'] }, '120 s')).toBe('[stopped at its time limit · 120 s · 1 line]\n');
});

test('shell commands that only look', () => {
  for (const c of ['cat src/a.mjs', "sed -n '1,80p' x.js", 'grep -rn foo src | head -20', 'cd app && ls -la', 'wc -l *.mjs', 'find . -name "*.ts"'])
    expect([c, looksOnly(c)]).toEqual([c, true]);
  for (const c of ['bun test', 'cat a > b', "sed -i 's/a/b/' x", 'npm run build', 'git status', 'cat x | python3 -'])
    expect([c, looksOnly(c)]).toEqual([c, false]);
});

test('looks are counted, nudged at the eighth, and a change starts the count again', () => {
  const agent = new Agent({ url: 'http://127.0.0.1:1', model: MODELS[DEFAULT_MODEL], cwd: '/tmp', system: 'x' });
  agent.turn = { request: 'fix the tax in the cart', steps: 0 };
  const call = (name, args) => ({ id: 'c', name, args: JSON.stringify(args) });
  const adds = [];
  for (let i = 0; i < LOOKS_NUDGE; i++) adds.push(agent.observeResult(call(i % 2 ? 'Read' : 'Bash', i % 2 ? { path: 'cart.mjs', offset: i } : { command: 'cat cart.mjs' }), { text: 'x' }));
  expect(adds.at(-1)).toContain(`${LOOKS_NUDGE} looks since the last change`);
  expect(adds.slice(0, -1).some((a) => a.includes('looks since the last change, and'))).toBe(false);
  const t = agent.tallyNow();
  expect([t.looks, t.shellLooks, t.readsPaged, t.nudges.looks]).toEqual([8, 4, 3, 1]);
  const after = agent.observeResult(call('Edit', { path: 'cart.mjs', old_text: 'a', new_text: 'b' }), { text: 'Edited cart.mjs' });
  expect(after).toContain('[Where things stand');
  expect(after).toContain('- Changed: cart.mjs');
  expect(after).toContain('- Looks since the last change: 0');
  const tested = agent.observeResult(call('Bash', { command: 'bun test ./cart.test.mjs' }), { text: '✗ adds tax\nerror: expected 108', error: true });
  expect(tested).toContain('- Last test: bun test ./cart.test.mjs → FAILED: ✗ adds tax');
});

test('the app\'s notes are counted by kind', () => {
  expect(nudgeKind(`${AUTO} The tests fail (output above).`)).toBe('tests-failed');
  expect(nudgeKind(`${AUTO} The service could not read the tool call in your last reply`)).toBe('bad-call');
});

test('a second bad call in a row brings the call written out to copy', () => {
  const agent = new Agent({ url: 'http://127.0.0.1:1', model: MODELS[DEFAULT_MODEL], cwd: '/tmp', system: 'x' });
  agent.turn = { request: 'x', steps: 0 };
  expect(agent.badCallShape('Edit')).toBe('');
  const shape = agent.badCallShape('Edit');
  expect(shape).toContain('Edit {"path": "<');
  expect(shape).toContain('"old_text": "<');
  expect(agent.tallyNow().repairs['shape-shown']).toBe(1);
  // A call that worked starts the count again.
  agent.observeResult({ id: 'c', name: 'Read', args: '{"path":"a.mjs"}' }, { text: 'a' });
  expect(agent.badCallShape('Edit')).toBe('');
});

test('Done is held to what ran: after a change, a check must pass after it', () => {
  process.env.AGENTIC_DONE_TOOL = 'on';
  try {
    const agent = new Agent({ url: 'http://127.0.0.1:1', model: MODELS[DEFAULT_MODEL], cwd: '/tmp', system: 'x' });
    agent.turn = { request: 'fix the tax', steps: 0 };
    expect(agent.tools().some((t) => t.function.name === 'Done')).toBe(true);
    const call = (name, args) => ({ id: 'c', name, args: JSON.stringify(args) });
    agent.observeResult(call('Bash', { command: 'npm test' }), { text: 'ok' });
    agent.observeResult(call('Edit', { path: 'cart.mjs', old_text: 'a', new_text: 'b' }), { text: 'Edited' });
    const early = agent.doneCall(call('Done', { summary: 'Fixed it.', checks: ['npm test'] }));
    expect(early.error).toBe(true);
    expect(early.text).toContain('no command has passed since your last change');
    expect(agent.doneCall(call('Done', { summary: 'Fixed it.', checks: ['npm run nothing'] })).text).toContain('was not run in this request');
    agent.observeResult(call('Bash', { command: 'npm  test' }), { text: '✗ x', error: true });
    expect(agent.doneCall(call('Done', { summary: 'Fixed.', checks: ['npm test'] })).text).toContain('failed the last time it ran');
    agent.observeResult(call('Bash', { command: 'npm test' }), { text: 'ok' });
    const ok = agent.doneCall(call('Done', { summary: 'Fixed the tax.', checks: ['npm test'] }));
    expect([ok.error, ok.stop, ok.doneSummary]).toEqual([undefined, 'done', 'Fixed the tax.']);
    expect(agent.tallyNow().nudges['done-refused']).toBe(3);
  } finally { delete process.env.AGENTIC_DONE_TOOL; }
});

test('an edit by line numbers is held to the file as it was read', async () => {
  const { mkdtempSync, writeFileSync: w, readFileSync: r } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'lines-'));
  w(join(dir, 'a.mjs'), 'const a = 1;\nconst b = 2;\nconst c = 3;\n');
  process.env.AGENTIC_EDIT_FORMAT = 'lines';
  try {
    const agent = new Agent({ url: 'http://127.0.0.1:1', model: MODELS[DEFAULT_MODEL], cwd: dir, system: 'x', mode: 'bypass' });
    agent.turn = { request: 'change b', steps: 0, reads: new Map(), diffs: '', outlined: new Set(), searches: [] };
    const edit = { id: 'e', name: 'Edit', args: JSON.stringify({ path: 'a.mjs', from_line: 2, to_line: 2, new_text: 'const b = 20;' }) };
    expect((await agent.runTool(edit, undefined)).text).toContain('Read a.mjs first');
    const read = await agent.runTool({ id: 'r', name: 'Read', args: JSON.stringify({ path: 'a.mjs' }) }, undefined);
    expect(read.text).toContain('    2\tconst b = 2;');
    expect((await agent.runTool(edit, undefined)).error).toBeFalsy();
    expect(r(join(dir, 'a.mjs'), 'utf8')).toBe('const a = 1;\nconst b = 20;\nconst c = 3;\n');
    // The numbers may have moved: read again first.
    expect((await agent.runTool({ ...edit, args: JSON.stringify({ path: 'a.mjs', from_line: 3, new_text: 'const c = 30;' }) }, undefined)).text).toContain('Read a.mjs first');
  } finally { delete process.env.AGENTIC_EDIT_FORMAT; }
});
