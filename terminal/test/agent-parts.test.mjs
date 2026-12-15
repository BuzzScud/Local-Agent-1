// The Agent is one object built from part files (agent.mjs mixes them in), so any part can change any field. This test
// is the warning the architecture audit of 14 Dec 2026 asked for: a field written from more than one part must be listed
// here with why, so a new crossing is a choice someone made, not an accident. agent.mjs itself (the front: the
// constructor and reset) may write every field. What the conversation holds is the ledger's alone (ledger.test.mjs).
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// field → the parts that may write it, and why.
const SHARED = {
  busy: { parts: ['agent-memory', 'agent-model', 'agent-start', 'agent-work'], why: 'a reply, a memory save or the warm-up is running' },
  carried: { parts: ['agent-notes', 'agent-step', 'agent-work', 'small-pack'], why: 'what a focused path hands the step-by-step way, taken once' },
  changedOld: { parts: ['agent-model', 'agent-room'], why: 'a cleanup changed old text; the next reply says why it was read again' },
  claudeCame: { parts: ['agent-memory', 'agent-work'], why: 'per message: Claude\'s notes came with the request' },
  claudeSaid: { parts: ['agent-memory', 'agent-work'], why: 'per message: what of Claude\'s notes was said' },
  desktopAsked: { parts: ['agent-notes', 'agent-step'], why: 'the Desktop question asked once a conversation' },
  keptWrite: { parts: ['agent-lost-writes', 'agent-room', 'agent-step'], why: 'a cut Write kept in parts, until it is whole' },
  lastHelpers: { parts: ['agent-read', 'agent-work'], why: 'per message: what the helpers brought (/helpers)' },
  mapGiven: { parts: ['agent-read', 'agent-room', 'agent-step'], why: 'the code map given once, again after a cleanup took it' },
  sortShown: { parts: ['agent-read', 'agent-work'], why: 'per message: the sort line shown once' },
  todos: { parts: ['agent-room', 'agent-step'], why: 'the plan, kept through a restart from notes' },
  topBefore: { parts: ['agent-mcp', 'agent-room'], why: 'the prompt top the server held before the tool list changed' },
  turn: { parts: ['agent-room', 'agent-work'], why: 'the message\'s working state, carried through a restart from notes' },
};

test('a field written from more than one part is one of the shared ones, by those parts only', () => {
  const dir = join(import.meta.dir, '..', 'src', 'agent');
  const writers = {};
  for (const f of readdirSync(dir).filter((n) => (n.startsWith('agent-') || n === 'small-pack.mjs') && n.endsWith('.mjs'))) {
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/\bthis\.([a-zA-Z_]+)\s*(?:=(?!=)|\+=|-=|\|\|=|\?\?=|\+\+|--)/g)) (writers[m[1]] ??= new Set()).add(f.replace('.mjs', ''));
  }
  const crossing = Object.fromEntries(Object.entries(writers).filter(([, s]) => s.size > 1).map(([k, s]) => [k, [...s].sort()]));
  const unlisted = Object.keys(crossing).filter((k) => !SHARED[k]);
  expect(unlisted).toEqual([]);
  for (const [k, parts] of Object.entries(crossing)) expect(SHARED[k].parts.filter((p) => parts.includes(p)).length).toBe(parts.length);
  // A field no longer crossing comes off the list.
  expect(Object.keys(SHARED).filter((k) => !crossing[k])).toEqual([]);
});
