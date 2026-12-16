// arie 1.1 shown as arie 1.1 wherever hearth 3.0 is shown as hearth 3.0, and never as qwen (15 Dec 2026, the owner:
// "ensure arie 1.1 has all of the same labels that hearth 3.0 has .. and it doesnt show qwen").
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SHOWN_NAMES, shownName } from '../../models/index.mjs';
import { sizeOf, modelsWords } from '../src/agent/activity.mjs';
import { hearthWho } from '../src/agent/btw.mjs';

test('the door\'s names are shown as hearth 3.0 and hearth 4.0; others stay as they are', () => {
  expect(shownName('bonsai-2.5:27b')).toBe('hearth 3.0');
  // 16 Dec 2026: the door renamed arie 1.1 to hearth-4.0; every spelling is hearth 4.0
  for (const n of ['qwen4:35b-a3b', 'arie-1.1', 'arie 1.1', 'ARIE-1.1', 'arie', 'hearth-4.0', 'hearth 4.0', 'hearth-4', 'hearth4']) expect(shownName(n)).toBe('hearth 4.0');
  for (const n of ['bonsai-2:4b', 'hearth', 'hearth-4b', 'hearth-9b', 'claude-opus-5-5', 'qwen3.5:9b']) expect(shownName(n)).toBe(n);
});

test('/btw says hearth 4.0 answered, and the end line counts it as hearth 4.0, not by its size', () => {
  expect(hearthWho('qwen4:35b-a3b')).toBe('hearth 4.0');
  expect(hearthWho('bonsai-2:4b')).toBe("hearth's 4b");
  expect(sizeOf('qwen4:35b-a3b')).toBe('hearth 4.0');
  expect(modelsWords([{ served: 'qwen4:35b-a3b' }, { served: 'qwen4:35b-a3b' }, { served: 'bonsai-2:9b' }])).not.toMatch(/qwen|35b/);
});

test('the window\'s page keeps the same list', () => {
  const page = readFileSync(new URL('../src/window/ui.html', import.meta.url), 'utf8');
  for (const [re, name] of SHOWN_NAMES) expect(page).toContain(`[${re.toString()}, '${name}']`);
});

// The to-do's #5 (16 Dec 2026, the owner: "tidy the leftovers"): hearth 4.0 on hearth's server gets every ability hearth 3.0
// has there (they are the server's, not the 27b's), and the end line counts hearth's main models first, by name.
test('hearth 4.0 on hearth gets every hearth ability hearth 3.0 has; the end line names both, the main ones first', async () => {
  const { abilitiesOf } = await import('../src/agent/abilities.mjs');
  const ep = (model) => ({ remote: true, kind: 'openai', ollama: true, hearth: true, hearthSizes: ['hearth-4b', 'hearth-9b'], hearthWindow: 262144, model });
  const three = abilitiesOf(ep('hearth')), four = abilitiesOf(ep('hearth-4.0'));
  expect(four).toEqual(three);
  for (const k of ['holdsTop', 'appendsNotes', 'tidiesLate', 'writesInParts', 'resendsStalls', 'keepsCutThought', 'shortSteps', 'aloneInBypass', 'appInBypass', 'sizes', 'asksBeforePr']) expect([k, four[k]]).toEqual([k, true]);
  expect(sizeOf('hearth')).toBe('hearth 3.0');
  expect(modelsWords([{ served: 'bonsai-2:9b' }, { served: 'qwen4:35b-a3b' }, { served: 'qwen4:35b-a3b' }, { asked: 'hearth' }, { served: 'bonsai-2:4b' }])).toBe('hearth 4.0 2 · hearth 3.0 1 · 9b 1 · 4b 1');
});
