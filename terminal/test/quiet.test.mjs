// Errors kept instead of swallowed (terminal/src/quiet.mjs): a real error is a line, a missing file or a stop is not,
// the file moves aside past its size, and the count reads the last day.
import { test, expect } from 'bun:test';
import { mkdtempSync, readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { noted, notedAs, quietCount, QUIET_MAX } from '../src/quiet.mjs';

const home = () => mkdtempSync(join(tmpdir(), 'quiet-'));

test('a real error is kept; a missing file and a stop are not', () => {
  const h = home();
  expect(noted('facts write', Object.assign(new Error('no room'), { code: 'ENOSPC' }), { home: h })).toBe(true);
  expect(noted('facts read', Object.assign(new Error('gone'), { code: 'ENOENT' }), { home: h })).toBe(false);
  expect(noted('reply', Object.assign(new Error('stopped'), { name: 'AbortError' }), { home: h })).toBe(false);
  const lines = readFileSync(join(h, 'logs', 'errors.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ where: 'facts write', error: 'no room', code: 'ENOSPC', pid: process.pid });
  expect(quietCount({ home: h })).toEqual({ count: 1, last: 'facts write: no room' });
});

test('notedAs keeps the line and gives back the old value', async () => {
  const h = home();
  const before = process.env.AGENTIC_HOME;
  process.env.AGENTIC_HOME = h;
  try {
    expect(await Promise.reject(new Error('save failed')).catch(notedAs('autosave save', null))).toBe(null);
    expect(quietCount({ home: h }).last).toBe('autosave save: save failed');
  } finally { if (before === undefined) delete process.env.AGENTIC_HOME; else process.env.AGENTIC_HOME = before; }
});

test('past its size the file moves aside; old lines are not counted', () => {
  const h = home();
  mkdirSync(join(h, 'logs'), { recursive: true });
  const old = JSON.stringify({ at: '2020-01-01T00:00:00.000Z', where: 'x', error: 'old' });
  writeFileSync(join(h, 'logs', 'errors.jsonl'), `${old}\n`.repeat(Math.ceil(QUIET_MAX / old.length) + 1));
  noted('rewind run', new Error('git failed'), { home: h });
  expect(existsSync(join(h, 'logs', 'errors.1.jsonl'))).toBe(true);
  expect(quietCount({ home: h })).toEqual({ count: 1, last: 'rewind run: git failed' });
  expect(quietCount({ home: home() })).toEqual({ count: 0, last: null });
});
