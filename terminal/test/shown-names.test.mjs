// arie 1.1 shown as arie 1.1 wherever hearth 3.0 is shown as hearth 3.0, and never as qwen (15 Dec 2026, the owner:
// "ensure arie 1.1 has all of the same labels that hearth 3.0 has .. and it doesnt show qwen").
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { SHOWN_NAMES, shownName } from '../../models/index.mjs';
import { sizeOf, modelsWords } from '../src/agent/activity.mjs';
import { hearthWho } from '../src/agent/btw.mjs';

test('the door\'s names are shown as hearth 3.0 and arie 1.1; others stay as they are', () => {
  expect(shownName('bonsai-2.5:27b')).toBe('hearth 3.0');
  for (const n of ['qwen4:35b-a3b', 'arie-1.1', 'arie 1.1', 'ARIE-1.1', 'arie']) expect(shownName(n)).toBe('arie 1.1');
  for (const n of ['bonsai-2:4b', 'hearth', 'claude-opus-5-5', 'qwen3.5:9b']) expect(shownName(n)).toBe(n);
});

test('/btw says arie 1.1 answered, and the end line counts it as arie, not by its size', () => {
  expect(hearthWho('qwen4:35b-a3b')).toBe('arie 1.1');
  expect(hearthWho('bonsai-2:4b')).toBe("hearth's 4b");
  expect(sizeOf('qwen4:35b-a3b')).toBe('arie');
  expect(modelsWords([{ served: 'qwen4:35b-a3b' }, { served: 'qwen4:35b-a3b' }, { served: 'bonsai-2:9b' }])).not.toMatch(/qwen|35b/);
});

test('the window\'s page keeps the same list', () => {
  const page = readFileSync(new URL('../src/window/ui.html', import.meta.url), 'utf8');
  for (const [re, name] of SHOWN_NAMES) expect(page).toContain(`[${re.toString()}, '${name}']`);
});
