// /context in the real window (7 Dec 2026, the owner's pick "A1 · Meter"), on a stand-in Ollama service: the meter and
// the sizes, ← and enter change the window at once (kept for the model, the footer follows), /context 48k sets one typed.
import { test, expect } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInPty } from './pty.mjs';
import { T, setup, quit, ON_REMOTE } from './app-setup.mjs';
import { fakeOllama } from './fake-ollama.mjs';

const settingsOf = (base) => JSON.parse(readFileSync(join(base, 'home', 'settings.json'), 'utf8'));
const flat = (t) => t.replace(/\s+/g, ' ');

test('/context: the meter and the sizes; ← then enter changes the window for the model; /context 48k sets one typed', async () => {
  const { cwd, env, base } = setup();
  const svc = await fakeOllama();
  const r0 = { source: 'openai', address: svc.url, port: null, connect: 'http', kind: 'openai', model: 'coder:30b', context: 0, contexts: { 'coder:30b': 65536 }, key: false, keyEnd: '', keyId: 'openai' };
  writeFileSync(join(base, 'home', 'settings.json'), JSON.stringify({ remote: { ...r0, use: true }, remotes: { openai: r0 } }));
  let after32 = null;
  const r = await runInPty({ cwd, env: { ...env, AGENTIC_REMOTE_KEYSTORE: 'file', AGENTIC_REMOTE_KEY: '' }, args: ['--no-flows'], timeoutMs: 60_000, steps: [
    { wait: ON_REMOTE, ms: 20_000 }, { sleep: 400 },
    { type: '/context' }, { key: 'enter' }, { wait: 'Context window' }, { sleep: 300 }, { snapshot: 'open' },
    { key: 'left' }, { sleep: 200 }, { snapshot: 'moved' },
    { key: 'enter' }, { wait: /Context window 64k → 32k/ }, { sleep: 300 }, { snapshot: 'changed' },
    { fn: () => { after32 = settingsOf(base); } },
    { type: '/context 48k' }, { key: 'enter' }, { wait: /32k → 48k/ }, { sleep: 300 }, { snapshot: 'typed' },
    { type: '/context 1k' }, { key: 'enter' }, { wait: /stays 48k/ }, { sleep: 200 }, { snapshot: 'small' },
    ...quit,
  ] });
  await svc.close();
  const s = r.snapshots;
  expect(flat(s.open)).toMatch(/Context window · \S+ \d+% /);
  expect(flat(s.open)).toContain('cleans up at');
  expect(flat(s.open)).toMatch(/Window 16k │ 32k │ 64k │ 128k │ 256k/);
  expect(flat(s.open)).toContain('←→ size · enter changes it');
  expect(flat(s.moved)).toContain('32k: faster');
  expect(flat(s.changed)).toContain('Context window 64k → 32k for coder:30b: kept for it, and the next request uses it');
  expect(s.changed).not.toContain('←→ size'); // the panel closed
  expect(after32.remote.contexts['coder:30b']).toBe(32768);
  expect(after32.remotes.openai.contexts['coder:30b']).toBe(32768);
  expect(flat(s.typed)).toContain('Context window 32k → 48k for coder:30b');
  expect(settingsOf(base).remote.contexts['coder:30b']).toBe(49152);
  expect(flat(s.small)).toContain('The context window stays 48k: 8k is the least Agentic Coder works in.');
}, T);
