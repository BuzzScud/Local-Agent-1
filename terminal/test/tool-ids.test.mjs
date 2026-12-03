// Tool calls' ids, one each (3 Dec 2026, tool-ids.mjs). hearth's seat gateway numbers every reply's calls from 0, so a
// 47-minute run on hearth held `call_0` 59 times in 77 calls: the memory's tidy took 30 outputs of different commands for
// older runs of the last one and removed them, and the Claude API refuses a conversation whose tool_use ids repeat.
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-ids-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { freshIds, pairedResults, uniqueIds } = await import('../src/agent/tool-ids.mjs');
const { Agent } = await import('../src/agent/agent.mjs');
const { claudeParams } = await import('../src/agent/claude.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../../models/index.mjs');

const local = MODELS[DEFAULT_MODEL];
const remote = { ...local, remote: { kind: 'openai', label: 'the service', ollama: '0.12.0' } };
const big = (word, lines = 60) => Array.from({ length: lines }, (_, i) => `${word} line ${i + 1}, long enough to count for something`).join('\n');
// A step as hearth's seats sent it: every call named call_0.
const step = (command, result) => [
  { role: 'assistant', content: '', tool_calls: [{ id: 'call_0', type: 'function', function: { name: 'Bash', arguments: JSON.stringify({ command }) } }] },
  { role: 'tool', tool_call_id: 'call_0', content: result },
];

test('freshIds: a missing or repeated id gets a new one; one the conversation has not used is kept', () => {
  const messages = [{ role: 'assistant', tool_calls: [{ id: 'call_0' }, { id: 'toolu_1' }] }];
  const calls = freshIds([{ id: 'call_0', name: 'Bash' }, { id: 'call_7', name: 'Read' }, { name: 'List' }, { id: 'call_7', name: 'Search' }], messages);
  const ids = calls.map((c) => c.id);
  expect(ids[0]).not.toBe('call_0');
  expect(ids[1]).toBe('call_7');
  expect(ids[2]).toMatch(/^call_/);
  expect(ids[3]).not.toBe('call_7');
  expect(new Set([...ids, 'call_0', 'toolu_1']).size).toBe(6);
});

test('pairedResults pairs each result with its own call by order, whatever the ids; uniqueIds sends every id once', () => {
  const messages = [{ role: 'user', content: 'go' }, ...step('grep -n a x.mjs', 'one'), ...step('grep -n b y.mjs', 'two')];
  const paired = pairedResults(messages);
  expect(JSON.parse(paired.get(messages[2]).call.function.arguments).command).toBe('grep -n a x.mjs');
  expect(JSON.parse(paired.get(messages[4]).call.function.arguments).command).toBe('grep -n b y.mjs');
  const u = uniqueIds(messages);
  expect(u[1].tool_calls[0].id).toBe('call_0');
  expect(u[3].tool_calls[0].id).not.toBe('call_0');
  expect(u[2].tool_call_id).toBe('call_0');
  expect(u[4].tool_call_id).toBe(u[3].tool_calls[0].id);
  expect(messages[3].tool_calls[0].id).toBe('call_0'); // the stored conversation is left as it was
  expect(uniqueIds([{ role: 'user', content: 'x' }])).toEqual([{ role: 'user', content: 'x' }]);
});

test('the memory\'s tidy on a conversation where every call is call_0: different commands stay, only an older run of the same one goes', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-ids-'));
  writeFileSync(join(cwd, 'x.mjs'), 'export const x = 1;\n');
  const a = new Agent({ url: 'http://127.0.0.1:1', model: remote, cwd, system: 'x', memory: false, flows: false, way: 'model', hooks: [], thinking: false, ctx: 32768 });
  a.messages.push({ role: 'user', content: 'find it' },
    ...step('grep -rn "toolsOnDemand" src', big('found toolsOnDemand')),
    ...step('grep -rn "MoreTools" src', big('found MoreTools')),
    ...step('grep -rn "screen" src/app-remote.mjs', big('screen run one')),
    ...step('grep -rn "screen" src/app-remote.mjs', big('screen run two')),
    ...step('ls src', 'x.mjs'),
    ...step('pwd', cwd));
  const d = a.dropSuperseded();
  expect(d.runs).toBe(1); // before: every output but the newest two, 4 of them, as "runs of" the last command
  const outs = a.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  expect(outs[0]).toContain('found toolsOnDemand line 60');
  expect(outs[1]).toContain('found MoreTools line 60');
  expect(outs[2]).toBe('[older output removed to save space: an earlier run of grep -rn "screen" src/app-remote.mjs; its newest run is further down]');
  expect(outs[3]).toContain('screen run two line 60');
});

test('the Claude API gets every tool_use id once, each result answering its own call', () => {
  const messages = [{ role: 'user', content: 'go' }, ...step('grep -n a x.mjs', 'one'), ...step('grep -n b y.mjs', 'two')];
  const p = claudeParams({ model: { id: 'claude-opus-5-5', remote: { kind: 'claude', model: 'claude-opus-5-5' } }, messages, tools: [], maxTokens: 1000 });
  const uses = p.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_use').map((b) => b.id);
  const results = p.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id);
  expect(uses.length).toBe(2);
  expect(new Set(uses).size).toBe(2);
  expect(results).toEqual(uses);
});
