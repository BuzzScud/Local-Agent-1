// End-to-end, the real app in a pseudo-terminal with `--way model`: the model decides (agent/way.mjs).
// What you see: no line saying how the request was sorted, nothing read before the model's first
// word, both files read in one reply, the answer; /effort shows Who decides on Model, and /hooks
// lists the app's checks. Four start on (next-step, tests, stuck, said-done).
import { test, expect } from 'bun:test';
import { startFakeServer } from './fake-server.mjs';
import { runInPty } from './pty.mjs';
import { T, setup, quit } from './app-setup.mjs';

test('--way model: no sorting line, the model reads two files in one reply, /effort and /hooks say so', async () => {
  const { cwd, env } = setup();
  const fake = await startFakeServer([
    { tools: [{ name: 'Read', args: { path: 'export.mjs' } }, { name: 'Read', args: { path: 'export.test.mjs' } }] },
    { text: 'toCsv in export.mjs makes the CSV: a header row, then one line per trade. main() calls it; the tests check both.' },
  ]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--way', 'model'], steps: [
    { wait: '? for shortcuts' }, { type: "Which function makes the CSV in this project? Don't change any files." }, { key: 'enter' },
    { wait: 'toCsv in export.mjs makes the CSV' }, { sleep: 300 }, { snapshot: 'answer' },
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 200 }, { snapshot: 'effort' }, { key: 'esc' }, { sleep: 300 },
    { type: '/hooks' }, { key: 'enter' }, { wait: 'Hooks ·' }, { sleep: 200 }, { snapshot: 'hooks' },
    ...quit,
  ] });
  await fake.close();
  if (process.env.AGENTIC_SNAPSHOTS) (await import('node:fs')).writeFileSync(process.env.AGENTIC_SNAPSHOTS, JSON.stringify(r.snapshots, null, 1));
  const a = r.snapshots.answer;
  expect(a).not.toContain('┊'); // the line under the request that says how it was sorted
  expect(a).not.toContain('Sorted as');
  expect(a).toMatch(/Read\s+export\.mjs, export\.test\.mjs/); // two reads in a row are one row (Tight rail, 8 Oct 2026)
  expect(a).not.toContain('Read first'); // nothing read ahead
  // One request for the reads, one for the answer: nothing sorted it first.
  const chats = fake.requests.filter((q) => q.stream && q.messages);
  expect(chats.length).toBe(2);
  expect(chats[0].messages.map((m) => m.role)).toEqual(['system', 'user']);
  expect(r.snapshots.effort).toMatch(/Who decides\s+◀ Model\s+▶\s+it sorts, looks and saves for itself, like Claude Code/);
  expect(r.snapshots.hooks).toMatch(/Hooks · 16 of 23 on while the model decides/); // Done check, Cases have tests and Case review joined Model (4 and 5 Oct 2026), Empty reply (3 Dec 2026)
  expect(r.snapshots.hooks).toMatch(/1\s+on\s+Empty reply/);
  expect(r.snapshots.hooks).toMatch(/3\s+off\s+Already there/);
  expect(r.snapshots.hooks).toMatch(/on\s+Tests after a change/);
  expect(r.snapshots.hooks).toMatch(/on\s+Said done, nothing changed/);
}, T);
