// End-to-end, the real app in a pseudo-terminal (see app.test.mjs): /archive puts a conversation away after a yes,
// /archived brings it back, /delete asks with No first (store.mjs archiveSession, restoreSession, deleteSession).
import { test, expect } from 'bun:test';
import { startFakeServer } from './fake-server.mjs';
import { runInPty } from './pty.mjs';
import { setup, quit } from './app-setup.mjs';

test('/archive asks, then puts the conversation away; /archived brings it back; /delete asks with No first', async () => {
  const { cwd, env } = setup();
  const fake = await startFakeServer([{ text: 'First answer.' }]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], timeoutMs: 60_000, steps: [
    { wait: '? for shortcuts' },
    { type: 'hello there' }, { key: 'enter' }, { wait: 'First answer.' }, { waitGone: 'esc to interrupt' }, { sleep: 400 },
    { type: '/archive' }, { key: 'enter' }, { wait: 'Archive a conversation' }, { snapshot: 'picker' },
    { key: 'enter' }, { wait: 'Archive it' }, { snapshot: 'ask' }, { key: 'enter' },
    { wait: 'and /archived brings it back' }, { sleep: 300 },
    { type: '/archived' }, { key: 'enter' }, { wait: 'Archived conversations' }, { snapshot: 'archived' },
    { key: 'enter' }, { wait: 'from the archive.' }, { sleep: 300 },
    { type: '/delete' }, { key: 'enter' }, { wait: 'Delete a conversation' }, { key: 'enter' }, { wait: 'Delete it' }, { snapshot: 'delete' },
    { key: 'enter' }, { wait: '/delete asks again any time' },
    ...quit,
  ] });
  await fake.close();
  expect(r.snapshots.picker).toContain('hello there');
  expect(r.snapshots.ask).toMatch(/Archive “[^”]*”\?/);
  expect(r.snapshots.archived).toContain('hello there');
  expect(r.text).toContain('Brought back');
  // delete's own default is No: enter leaves it
  expect(r.snapshots.delete).toContain('No, leave it');
  expect(r.text).not.toContain('Gone for good.');
  expect(r.code).toBe(0);
}, 90_000);
