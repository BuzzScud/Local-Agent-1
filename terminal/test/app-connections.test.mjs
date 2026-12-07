// /connections in the real window (7 Dec 2026, the owner's pick "B · Like phone widgets"). Their morning: the window
// started on hearth with a key hearth no longer had; the start said "● ready", one note after another said the remote
// "did not answer", and the question offered Try again first, with no way to paste a new key. Here a stand-in service
// that takes only KEY, the window started on it with another key in the (file) keystore.
import { test, expect } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startFakeServer } from './fake-server.mjs';
import { runInPty } from './pty.mjs';
import { T, setup, quit, ON_REMOTE } from './app-setup.mjs';

const KEY = 'test-good-key-0123456789';
const OLD = 'test-old-key-9876543210';
const flat = (t) => t.replace(/\s+/g, ' ');

function startedOn(base, port) {
  const svc = { source: 'openai', address: `http://127.0.0.1:${port}`, port: null, connect: 'http', kind: 'openai', model: 'fake-model', context: 0, key: true, keyEnd: '3210', keyId: 'openai' };
  writeFileSync(join(base, 'home', 'settings.json'), JSON.stringify({ remote: { ...svc, use: true }, remotes: { openai: svc } }));
  writeFileSync(join(base, 'home', 'remote-keys.json'), JSON.stringify({ openai: OLD }), { mode: 0o600 });
}

test('a refused key: the start says not answering, the question says the key and offers a new one first; pasted on its card, it is checked, kept and connects', async () => {
  const { cwd, env, base } = setup();
  const svc = await startFakeServer([{ text: 'Hello on the new key.' }], { key: KEY, props: true });
  startedOn(base, svc.port);
  const r = await runInPty({ cwd, env: { ...env, AGENTIC_REMOTE_KEYSTORE: 'file', AGENTIC_REMOTE_KEY: '' }, args: ['--no-flows'], timeoutMs: 60_000, steps: [
    { wait: 'refused its key', ms: 20_000 }, { sleep: 300 }, { snapshot: 'asked' },
    { key: '1' }, { wait: 'a new key' }, { sleep: 200 }, { snapshot: 'field' },
    { key: 'enter' }, { sleep: 200 }, { snapshot: 'empty' }, // nothing typed: nothing sent
    { key: `\x1b[200~${KEY}\x1b[201~` }, { sleep: 200 }, { snapshot: 'pasted' },
    { key: 'enter' }, { wait: ON_REMOTE, ms: 20_000 }, { sleep: 300 }, { snapshot: 'on' },
    { type: '/connections' }, { key: 'enter' }, { wait: 'Who does what' }, { wait: /Working/, ms: 10_000 }, { sleep: 300 }, { snapshot: 'board' },
    { key: 'esc' }, { sleep: 200 },
    { type: 'hi' }, { key: 'enter' }, { wait: 'Hello on the new key.' },
    ...quit,
  ] });
  await svc.close();
  const s = r.snapshots;
  expect(flat(s.asked)).toMatch(/The service refused its key · 127\.0\.0\.1:\d+/);
  expect(flat(s.asked)).toContain('It answered, so the address is right: only the key is wrong.');
  expect(flat(s.asked)).toMatch(/1\. Paste a new key/);
  expect(flat(s.asked)).toContain('Open /connections');
  expect(s.asked).not.toContain('● ready');
  expect(flat(s.field)).toContain('Service · a new key');
  expect(flat(s.field)).toContain('Refused its key');
  expect(flat(s.empty)).toContain('paste the key, then enter');
  expect(s.pasted).toContain(`${KEY.length} characters`);
  expect(s.pasted).not.toContain(KEY); // only dots and its length
  expect(flat(s.board)).toMatch(/Connections\s+All working/);
  expect(flat(s.board)).toContain('••6789');
  // Kept in the (file) keystore under the service's own id, its end in settings.json, the key itself nowhere else.
  expect(JSON.parse(readFileSync(join(base, 'home', 'remote-keys.json'), 'utf8')).openai).toBe(KEY);
  const settings = readFileSync(join(base, 'home', 'settings.json'), 'utf8');
  expect(settings).not.toContain(KEY);
  expect(JSON.parse(settings).remote).toMatchObject({ source: 'openai', use: true, keyEnd: '6789' });
  expect(svc.seen.some((x) => x.path === '/v1/chat/completions' && x.auth === `Bearer ${KEY}`)).toBe(true);
}, T);

test('/connections opens on the card that needs you; ←→ move, r checks again, esc closes', async () => {
  const { cwd, env, base } = setup();
  const svc = await startFakeServer([], { key: KEY, props: true });
  startedOn(base, svc.port);
  const r = await runInPty({ cwd, env: { ...env, AGENTIC_REMOTE_KEYSTORE: 'file', AGENTIC_REMOTE_KEY: '' }, args: ['--no-flows'], timeoutMs: 60_000, steps: [
    { wait: 'refused its key', ms: 20_000 }, { sleep: 200 }, { key: '4' }, { wait: 'Who does what' }, { wait: /needs you/, ms: 10_000 }, { sleep: 300 }, { snapshot: 'board' },
    { key: 'right' }, { sleep: 200 }, { snapshot: 'right' },
    { key: 'r' }, { sleep: 200 }, { snapshot: 'again' },
    { key: 'esc' }, { sleep: 300 }, { snapshot: 'closed' },
    ...quit,
  ] });
  await svc.close();
  const s = r.snapshots;
  expect(flat(s.board)).toMatch(/Connections\s+1 needs you/);
  expect(flat(s.board)).toContain('Refused its key');
  expect(flat(s.board)).toContain('enter: Paste a new key');
  expect(flat(s.board)).toContain('This Mac');
  expect(flat(s.board)).toContain('↑↓←→ cards · enter opens it or fixes it · r checks again');
  expect(flat(s.again)).toContain('Checking every service again');
  expect(s.closed).not.toContain('Who does what');
}, T);
