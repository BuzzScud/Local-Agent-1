// hearth room check (models/evals/tools/hearth-room-check.mjs, the Arena → hearth room check, 7 Dec 2026): its place in the
// Arena, its parts on made-up records, and its results page from a made-up run (the real one reads the owner's own record).
import { test, expect } from 'bun:test';
import { RUN_TESTS } from '../evals/run-tests.mjs';
import { measures, growthOf, replay, doorRate, readAgain, thinkCut, OLD_LINE, DOOR_LINE } from '../evals/tools/hearth-room-check.mjs';
import { roomPage } from '../evals/tools/hearth-room-check-page.mjs';

const step = (over) => ({ model: 'hearth', who: 'conversation', pid: 7, secs: 40, readMs: 2000, writeMs: 30000, wroteTok: 750, thinkTok: 500, door: 'neptune', end: 'tool_calls', ...over });

test('the hearth room check is in the Arena, a check of no model with its own line in the record', () => {
  expect(RUN_TESTS.find((t) => t.id === 'hearth-room')).toMatchObject({ name: 'hearth room check', script: 'models/evals/tools/hearth-room-check.mjs', total: 4, model: false, record: { kind: 'other', name: '^hearth room check$' } });
});

test('a whole read again, a cut step, and the measures of a conversation', () => {
  expect(readAgain(step({ reused: 'reused 0 of 52.8k' }))).toBe(true);
  expect(readAgain(step({ reused: 'reused 52.1k of 52.8k' }))).toBe(false);
  expect(readAgain(step({ reused: 'reused 0 of 2.0k' }))).toBe(false); // short: a new conversation, not a read again
  expect(thinkCut({ end: 'stopped', secs: 190 })).toBe(true);
  expect(thinkCut({ end: 'stopped', secs: 55 })).toBe(false); // a stop of yours
  const m = measures([step({ reused: 'reused 0 of 50.0k', readMs: 120000 }), step({ reused: 'reused 49.0k of 51.0k' }), { model: 'hearth', who: 'conversation', end: 'stopped', secs: 180 }]);
  expect(m).toMatchObject({ steps: 3, again: 1, cuts: 1, servers: { neptune: 2 } });
  expect(m.tps).toBeCloseTo(25, 5);
  expect(m.againMinutes).toBeCloseTo(2, 5);
  expect(m.cutMinutes).toBeCloseTo(3, 5);
});

test('the replay: a lower line with notes reads again more than the door\'s line with old output trimmed', () => {
  // grows 4k a step from 20k to 60k, starts over at 21k (notes), grows again
  const sizes = [20000, 24000, 28000, 32000, 36000, 40000, 44000, 48000, 52000, 56000, 60000, 21000, 25000, 29000];
  const g = growthOf(sizes.map((promptTok) => ({ promptTok })));
  expect(g.usual).toBe(4000);
  expect(g.rises.length).toBe(13);
  expect(g.rises.every((x) => x === 4000)).toBe(true); // the fall at a cleanup counts as the usual rise
  const was = replay(g, { line: OLD_LINE * 0.95 - 6144, restart: 21000 });
  const now = replay(g, { line: Math.floor(DOOR_LINE / 1.1), trimTo: 25000 });
  expect(was.cleanups).toBeGreaterThan(now.cleanups);
  expect(now.reread).toBeLessThan(was.reread);
  expect(now.most).toBeLessThanOrEqual(Math.floor(DOOR_LINE / 1.1));
  // the door's rate from a refusal in the record, and 1.1 with none
  expect(doorRate([{ pid: 1, promptTok: 53384 }, { pid: 1, error: 'That prompt is about 66,036 tokens with its reply' }])).toBeCloseTo((66036 - 4096) / 53384, 5);
  expect(doorRate([{ pid: 1, promptTok: 1000 }])).toBe(1.1);
});

test('its page has both sides with the direction beside each measure, and the replay', () => {
  const side = measures([step({ reused: 'reused 0 of 50.0k' }), step({})]);
  const summary = {
    name: 'hearth room check', code: 'abc1234', pid: 5695, since: '2026-12-08T03:00:00.000Z', checks: 3, of: 3, passed: 3, pass: true, stopped: false,
    before: side, after: null, afterSteps: 0, label: 'This run', sub: '7 Dec 22:30 · abc1234', page: 'tests/agentic-coder-hearth-room-2026-12-07-2230.html',
    replay: { was: { cleanups: 30, reread: 630000, most: 36000 }, now: { cleanups: 20, reread: 500000, most: 54000 }, oldLine: 36659, newLine: 54923, restart: 21000, rate: 1.1, usual: 4000, steps: 150 },
  };
  const rows = ['reread', 'door', 'cut'].map((id) => ({ id, name: id, ok: true, detail: 'ok', secs: 0 }));
  const html = roomPage({ summary, rows, prev: null, raw: ['models/evals/results/hearth-room-x'] });
  expect(html).toContain('<title>hearth room check</title>');
  for (const k of ['Before and after', 'Replay', 'Whole reads again', 'lower is faster', 'higher is faster', 'none yet', '630k', '500k', 'neptune 2', 'No step of yours on hearth since']) expect(html).toContain(k);
});
