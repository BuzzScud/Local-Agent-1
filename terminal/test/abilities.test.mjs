// What each kind of server can do (terminal/src/agent/abilities.mjs): the agent asks these, never which server it is.
// Each answer is what the core did by kind before 14 Dec 2026, so a server's behaviour is unchanged.
import { test, expect } from 'bun:test';
import { abilitiesOf, canOf } from '../src/agent/abilities.mjs';

test('hearth: the top held, notes on the end, late tidy, its window, parts, resends, its sizes', () => {
  const c = abilitiesOf({ hearth: true, ollama: true, hearthWindow: 65536, hearthSizes: ['hearth-4b'] });
  expect(c).toMatchObject({ kind: 'hearth', holdsTop: true, appendsNotes: true, tidiesLate: true, window: 65536, writesInParts: true, resendsStalls: true, keepsCutThought: true, sizes: true, readsPictures: true, appStepsDownThinking: false, warmsHelpers: false, sideJobsThink: false, mcpFamily: 'hearth' });
  expect(abilitiesOf({ hearth: true, hearthSizes: [] }).sizes).toBe(false);
});

test('Ollama, Claude, another service and this Mac keep what they did', () => {
  expect(abilitiesOf({ ollama: true, kind: 'ollama' })).toMatchObject({ kind: 'ollama', holdsTop: false, appStepsDownThinking: true, warmsHelpers: true, sideJobsThink: true, window: null, readsPictures: false });
  expect(abilitiesOf({ kind: 'claude' })).toMatchObject({ kind: 'claude', holdsTop: false, mcpFamily: 'claude', aloneInBypass: false, readsPictures: false });
  expect(abilitiesOf({ kind: 'openai' })).toMatchObject({ kind: 'openai', holdsTop: false, mcpFamily: 'other', readsPictures: false });
  expect(abilitiesOf(undefined)).toMatchObject({ kind: 'local', holdsTop: false, writesInParts: false, readsPictures: false });
});

test('an agent answers for itself; a part on its own is read from its url', () => {
  expect(canOf({ can: () => ({ kind: 'x' }) }).kind).toBe('x');
  expect(canOf({}).kind).toBe('local');
});
