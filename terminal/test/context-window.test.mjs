// The context window changed where it is shown (7 Dec 2026, the owner's pick "A1 · Meter"): the sizes, a service's
// limit (hearth's door: 64k), a size typed, and what the meter says.
import { test, expect } from 'bun:test';
import { limitOf, parseSize, sizeProblem, windowView, windowWords, stepSize, ctxWord, CTX_SIZES } from '../src/app/context-window.mjs';
import { HEARTH_CTX } from '../../models/index.mjs';

test('the limit: hearth’s door, an Ollama model’s own, and none where it is changed elsewhere', () => {
  // 12 Dec 2026 (the owner: "based on hearth"): hearth's limit is its door's own word for the key, 128k when it says nothing
  expect(HEARTH_CTX).toBe(131072);
  expect(limitOf({ source: 'hearth', ollama: { ctx: 262144 } })).toBe(262144);
  expect(limitOf({ source: 'hearth', ollama: { ctx: 65536 } })).toBe(65536);
  expect(limitOf({ source: 'hearth', ollama: { ctx: 131072 } })).toBe(131072);
  expect(limitOf({ source: 'hearth', ollama: {} })).toBe(131072);
  expect(limitOf({ source: 'hearth' })).toBe(131072);
  expect(limitOf({ source: 'openai', ollama: { ctx: 131072 } })).toBe(131072);
  expect(limitOf({ source: 'openai', ollama: {} })).toBe(262144);
  expect(limitOf({ source: 'claude' })).toBe(null);
  expect(limitOf({ source: 'machine' })).toBe(null);
});

test('a size typed: 32k, 48K, 65536; too small, too big, or not a size', () => {
  expect(parseSize('32k')).toBe(32768);
  expect(parseSize(' 48K ')).toBe(49152);
  expect(parseSize('65536')).toBe(65536);
  expect(parseSize('64 k')).toBe(65536);
  expect(parseSize('big')).toBe(null);
  expect(sizeProblem(null, 65536)).toBe('say a size: /context 32k');
  expect(sizeProblem(4096, 65536)).toBe('8k is the least Agentic Coder works in');
  expect(sizeProblem(131072, 65536, 'hearth')).toBe('hearth takes 64k at most');
  expect(sizeProblem(32768, 65536)).toBe(null);
});

test('the meter on hearth at 64k: used, to go before the cleanup, the sizes past its limit not offered', () => {
  const v = windowView({ ctx: 65536, used: 6965, cleanAt: 40550, limit: 65536, service: 'employee.hearth.monster', hearth: true });
  expect(v).toMatchObject({ pct: 11, left: 33585, limit: 65536 });
  expect(v.sizes.map((s) => [s.word, s.ok, s.note, s.on])).toEqual([
    ['16k', true, 'fastest', false], ['32k', true, 'faster', false], ['64k', true, 'hearth’s most', true],
    ['128k', false, 'not on hearth', false], ['256k', false, 'not on hearth', false],
  ]);
  expect(windowWords(v)).toBe('The most hearth takes. Smaller cleans up sooner and reads less each step, so replies start faster.');
  const small = windowView({ ctx: 32768, used: 6965, cleanAt: 25559, limit: 65536, hearth: true });
  expect(windowWords(small)).toBe('Cleans up at 25,559: each step reads less, replies start sooner. 64k is the most hearth takes.');
  // a size of its own is shown in its place
  expect(windowView({ ctx: 49152, used: 0, limit: 65536 }).sizes.map((s) => s.word)).toEqual(['16k', '32k', '48k', '64k', '128k', '256k']);
});

test('the meter on hearth at 128k, its default: every size to 128k can be picked, 256k is past what hearth takes', () => {
  const v = windowView({ ctx: 131072, used: 40776, cleanAt: 114278, limit: 131072, service: 'employee.hearth.monster', hearth: true });
  expect(v).toMatchObject({ pct: 31, left: 73502, limit: 131072 });
  expect(v.sizes.map((s) => [s.word, s.ok, s.note, s.on])).toEqual([
    ['16k', true, 'fastest', false], ['32k', true, 'faster', false], ['64k', true, 'faster', false],
    ['128k', true, 'hearth’s most', true], ['256k', false, 'not on hearth', false],
  ]);
  expect(windowWords(v)).toBe('The most hearth takes. Smaller cleans up sooner and reads less each step, so replies start faster.');
  // 64k picked on a 128k hearth: the way back down, and the words say what 128k is
  expect(windowWords(windowView({ ctx: 65536, used: 0, cleanAt: 58982, limit: 131072, hearth: true }))).toBe('Cleans up at 58,982: each step reads less, replies start sooner. 128k is the most hearth takes.');
  expect(sizeProblem(131072, 131072, 'hearth')).toBe(null);
  expect(sizeProblem(262144, 131072, 'hearth')).toBe('hearth takes 128k at most');
  expect(stepSize(v, 3, 1)).toBe(3); // 256k is past hearth's limit: the cursor stops at 128k
});

test('the cursor steps over the sizes that can be picked, and stops at the ends', () => {
  const v = windowView({ ctx: 65536, used: 0, limit: 65536, hearth: true });
  expect(stepSize(v, 2, 1)).toBe(2); // 128k and 256k are past hearth's limit
  expect(stepSize(v, 2, -1)).toBe(1);
  expect(stepSize(v, 0, -1)).toBe(0);
  expect(CTX_SIZES.map(ctxWord)).toEqual(['16k', '32k', '64k', '128k', '256k']);
});
