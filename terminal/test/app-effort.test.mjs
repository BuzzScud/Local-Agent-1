// End-to-end, the real app in a pseudo-terminal (see app.test.mjs).
// Here: /effort, the panel with the Effort row, the search's rows and the
// limits that move up and down, kept in settings.json. (/increase was folded
// into it on 29 Sep 2026; the Search rows came the same day.)
import { test, expect } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { startFakeServer } from './fake-server.mjs';
import { runInPty, rowChanged } from './pty.mjs';
import { T, setup, quit } from './app-setup.mjs';
import { ENGINE, MODELS, DEFAULT_MODEL } from '../../models/index.mjs';

// The stand-in plays the default model (its file name and its name on screen).
const D = MODELS[DEFAULT_MODEL];
const DN = D.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // its name inside a pattern

const settingsOf = (base) => JSON.parse(readFileSync(join(base, 'home', 'settings.json'), 'utf8'));
// The row the panel's ❯ is on. Each key waits for the screen to show it (pty.mjs `until`), not a fixed 80 ms: on a
// busy Mac two keys 80 ms apart reached the app as one, and the cursor ended a row short (18 Nov 2026).
const at = (row) => new RegExp(`❯ ${row}\\s`);
// Who decides and the three Search rows (Embedder, Retriever, Reranker) sit between Effort and the limits.
const PAST_SEARCH = ['Who decides', 'Embedder', 'Retriever', 'Reranker'].map((row) => ({ key: 'down', until: at(row) }));

// The Thinking cap from auto (14 Dec 2026, "Follow effort") to 8,192: four steps right.
const TO_8K = ['1,024', '2,048', '4,096', '8,192'].map((n) => ({ key: 'right', until: new RegExp(`Thinking cap\\s+◀ ${n} tokens`) }));

test('/effort: Effort and every limit with its cost, ←→ moves one, enter saves it for next time, Reset all puts them back', async () => {
  const { cwd, env, base } = setup();
  const fake = await startFakeServer([]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: 'Welcome' },
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 }, { snapshot: 'panel' },
    // Effort is the first row; down to Tries per fix, up one step (8 → 12), and Steps down one (40 → 20)
    ...PAST_SEARCH, { key: 'down', until: at('Context') }, { key: 'down', until: at('Thinking cap') }, { key: 'down', until: at('Tries per fix') }, { key: 'right', until: /Tries per fix\s+◀ 12\s/ }, { key: 'down', until: at('Steps per request') }, { key: 'left', until: /Steps per request\s+◀ 20\s/ }, { snapshot: 'moved' },
    { key: 'enter' }, { wait: 'Saved:' }, { sleep: 150 }, { snapshot: 'saved' },
    // opened again it shows the saved values; esc keeps them
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 }, { snapshot: 'again' }, { key: 'esc' }, { wait: 'Effort and limits kept as they were' },
    // up from the first row is Reset all
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { key: 'up', until: rowChanged }, { key: 'enter' }, { wait: 'Tries per fix 12 → 8' },
    ...quit,
  ] });
  await fake.close();
  const panel = r.snapshots.panel;
  for (const label of ['Effort and limits', 'Effort', '── Search', 'Embedder', 'Retriever', 'Reranker', '── Limits', 'Context', 'Thinking cap', 'Tries per fix', 'Steps per request', 'Command output', 'Command timeout', 'Trim at', 'Summarize at', 'Look first', 'Reset all']) expect(panel).toContain(label);
  expect(panel).toMatch(/Look first\s+◀ auto\s+▶\s+default · follows Effort: none on Low · answers as soon as it is ready/); // Effort is Low
  expect(panel).toMatch(/Reset all\s+↑↓ choose · ←→ change/); // the keys' hint sits on the Reset all line
  expect(panel).toMatch(/Who decides\s+◀ App\s+▶\s+default · the app sorts, reads ahead and checks, as before/);
  expect(panel).toMatch(/Retriever\s+◀ Meaning\s+▶\s+default · by meaning alone/);
  expect(panel).toMatch(/Reranker\s+◀ Off\s+▶\s+default · the search’s own order/);
  expect(panel).toMatch(/Context\s+◀ auto\s+▶\s+↻ default · 32k, or 16k when memory is short/);
  expect(panel).toMatch(/Effort\s+◀ Low\s+▶\s+default · answers straight away/);
  expect(panel).toMatch(/Thinking cap\s+◀ auto · follows Effort ▶\s+↻ default · High only: not used while Effort is Low/); // Effort is Low
  expect(panel).toMatch(/Tries per fix\s+◀ 8/);
  expect(panel).toContain('↑↓ choose · ←→ change · enter saves · esc cancels · ↻ restarts model');
  expect(r.snapshots.moved).toMatch(/Tries per fix\s+◀ 12\s+▶ •/);
  expect(r.snapshots.moved).toMatch(/Steps per request\s+◀ 20\s+▶ •/);
  expect(r.snapshots.saved).toContain('Saved: Tries per fix 8 → 12 · Steps per request 40 → 20. In use from the next step; kept for next time.');
  expect(r.snapshots.again).toMatch(/Tries per fix\s+◀ 12\s+▶  /); // saved: no • any more
  expect(settingsOf(base).limits).toEqual({});
}, T);

test('/effort with a server given by --url: a new thinking cap is saved, and it says to restart that server', async () => {
  const { cwd, env, base } = setup();
  const fake = await startFakeServer([]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: 'Welcome' },
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' },
    ...PAST_SEARCH, { key: 'down', until: at('Context') }, { key: 'down', until: at('Thinking cap') }, ...TO_8K, { key: 'enter' }, { wait: 'restart it yourself' },
    ...quit,
  ] });
  await fake.close();
  expect(r.text).toContain('Saved: Thinking cap auto · follows Effort → 8,192 tokens.');
  expect(settingsOf(base).limits).toEqual({ thinking: 8192 });
}, T);

test('/effort: High and two limits save with ONE enter; the Thinking cap wakes up on High and the note names the new cap', async () => {
  const { cwd, env, base } = setup();
  const fake = await startFakeServer([{ text: 'Hi.' }]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: 'Welcome' },
    { type: '/effort' }, { key: 'enter' }, { wait: 'moves a row' }, { sleep: 150 }, { snapshot: 'low' },
    // Effort → High (Thinking cap stops being dimmed), Thinking cap → 8,192, Tries → 12
    { key: 'right', until: /❯ Effort\s+◀ High/ }, { snapshot: 'high', has: ['up to ~5 min per think'] },
    ...PAST_SEARCH, { key: 'down', until: at('Context') }, { key: 'down', until: at('Thinking cap') }, ...TO_8K, { key: 'down', until: at('Tries per fix') }, { key: 'right', until: /Tries per fix\s+◀ 12\s/ }, { snapshot: 'moved' },
    { key: 'enter' }, { wait: 'restart it yourself' },
    { type: 'hi' }, { key: 'enter' }, { wait: 'Hi.' },
    ...quit,
  ] });
  await fake.close();
  expect(r.snapshots.low).toMatch(/Thinking cap\s+◀ auto · follows Effort ▶\s+↻ default · High only: not used while Effort is Low/);
  expect(r.snapshots.high).toMatch(/❯ Effort\s+◀ High\s+▶ •\s+thinks first/);
  expect(r.snapshots.high).toMatch(/Thinking cap\s+◀ auto · follows Effort ▶\s+↻ default · Medium 4,096 · High 8,192 tokens/);
  expect(r.snapshots.moved).toMatch(/Tries per fix\s+◀ 12\s+▶ •/);
  expect(r.text).toContain('Effort is high: it thinks first; stopped at 8,192 tokens.'); // the cap saved in the same enter
  expect(r.text).toContain('Saved: Thinking cap auto · follows Effort → 8,192 tokens · Tries per fix 8 → 12.');
  const saved = settingsOf(base);
  expect([saved.thinking, saved.effort]).toEqual([true, 'high']);
  expect(saved.limits).toEqual({ thinking: 8192, tries: 12 });
  expect(fake.requests.find((q) => q.stream && q.tools).chat_template_kwargs).toEqual({ enable_thinking: true, reasoning_effort: 'high' });
}, T);

test('Reset all puts Effort back to its default too, and Effort alone saves without a "Saved:" limits note', async () => {
  const { cwd, env, base } = setup();
  writeFileSync(join(base, 'home', 'settings.json'), JSON.stringify({ thinking: true, effort: 'high', limits: { tries: 16 } }));
  const fake = await startFakeServer([]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: 'Welcome' },
    // saved High + 16 tries → Reset all
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 }, { snapshot: 'saved' },
    { key: 'up', until: rowChanged }, { key: 'enter' }, { wait: 'Tries per fix 16 → 8' }, { sleep: 150 },
    // Effort alone: Low → High, no limit touched
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 }, { key: 'right', until: /❯ Effort\s+◀ High/ }, { key: 'enter' }, { wait: 'Effort is high' }, { sleep: 200 },
    // nothing changed
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 }, { key: 'enter' }, { wait: 'Effort and limits unchanged' },
    ...quit,
  ] });
  await fake.close();
  expect(r.snapshots.saved).toMatch(/❯ Effort\s+◀ High\s+▶\s+thinks first/);
  expect(r.snapshots.saved).toMatch(/Tries per fix\s+◀ 16\s+▶/);
  expect(r.text).toContain('Effort is low: it answers straight away'); // Reset all
  expect(r.text).not.toContain('Saved: Effort'); // Effort is said in its own note, not as a limit
  expect(r.text).toContain('Effort is high: it thinks first');
  const saved = settingsOf(base);
  expect([saved.thinking, saved.effort]).toEqual([true, 'high']);
  expect(saved.limits).toEqual({});
}, T);

test('/increase is gone: not in the "/" menu, and typing it is an unknown command; /effort is the one place', async () => {
  const { cwd, env } = setup();
  const fake = await startFakeServer([]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: 'Welcome' },
    { type: '/in' }, { sleep: 250 }, { snapshot: 'menu' },
    { type: 'crease' }, { key: 'enter' }, { wait: 'Unknown command /increase' },
    ...quit,
  ] });
  await fake.close();
  expect(r.snapshots.menu).toMatch(/\/init\s/); // the "/in" list still has /init…
  expect(r.snapshots.menu).not.toContain('/increase'); // …and not /increase
  expect(r.text).toContain('Unknown command /increase. /settings has the ones not in the / menu, and /help lists them all.');
}, T);

test('saved limits are read at start: /stats lists them', async () => {
  const { cwd, env, base } = setup();
  writeFileSync(join(base, 'home', 'settings.json'), JSON.stringify({ limits: { tries: 16, steps: 80 } }));
  const fake = await startFakeServer([]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: 'Welcome' }, { type: '/stats' }, { key: 'enter' }, { wait: '/effort moves them' },
    ...quit,
  ] });
  await fake.close();
  expect(r.text).toContain('context auto · thinking cap auto · follows Effort · 16 tries · 80 steps · /effort moves them');
}, T);

// The tests below count the stand-in server's starts (its FAKE_LLAMA_ARGS list). On a busy Mac another
// test's server takes the port in the moment of a start; the app then moves to the next port
// (models/runtime/server.mjs), and each try that found its port taken was counted as a restart (3 Oct
// 2026: "Expected length: 1, Received length: 3"). The stand-in notes a start once it has its port.
test('the stand-in server notes a start only once it has its port: a try that found the port taken is not a start', async () => {
  const argsFile = join(mkdtempSync(join(tmpdir(), 'agentic-standin-')), 'server-args.jsonl');
  const standIn = join(import.meta.dir, 'fake-llama-server.mjs');
  const env = { ...process.env, FAKE_LLAMA_ARGS: argsFile };
  const holder = createServer();
  await new Promise((ok) => holder.listen(0, '127.0.0.1', ok));
  const port = String(holder.address().port);
  const taken = spawnSync(standIn, ['--port', port], { env, timeout: 20_000 });
  expect(taken.status).toBeGreaterThan(0); // it could not listen, and exits as the real server does
  expect(existsSync(argsFile)).toBe(false);
  await new Promise((ok) => holder.close(ok));
  const child = spawn(standIn, ['--port', port], { env, stdio: 'ignore' });
  try {
    for (let i = 0; i < 200 && !existsSync(argsFile); i++) await new Promise((r) => setTimeout(r, 50));
    expect(readFileSync(argsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l))).toEqual([['--port', port]]);
  } finally { child.kill(); }
}, 40_000);

test('/effort on a server Agentic Coder started: a new context and thinking cap restart it with both, and the window stays', async () => {
  const { cwd, env, base } = setup();
  const home = join(base, 'home');
  mkdirSync(join(home, 'engine', ENGINE.tag), { recursive: true });
  mkdirSync(join(home, 'models'), { recursive: true });
  symlinkSync(join(import.meta.dir, 'fake-llama-server.mjs'), join(home, 'engine', ENGINE.tag, 'llama-server'));
  writeFileSync(join(home, 'models', D.file), 'stand-in');
  const argsFile = join(base, 'server-args.jsonl');
  const r = await runInPty({ cwd, env: { ...env, FAKE_LLAMA_ARGS: argsFile }, args: ['--no-flows'], timeoutMs: 120_000, steps: [
    { wait: '? for shortcuts', ms: 45_000 }, { wait: ' · effort ', ms: 60_000 }, // ready: a restart is refused while the model still starts
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' },
    // Effort stays; Context auto → 16k → 32k → 64k; Thinking cap auto → 8,192 (four steps: 1,024, 2,048, 4,096, 8,192)
    ...PAST_SEARCH, { key: 'down', until: at('Context') }, { key: 'right', until: rowChanged }, { key: 'right', until: rowChanged }, { key: 'right', until: rowChanged }, { key: 'down', until: at('Thinking cap') }, ...TO_8K,
    { key: 'enter' }, { wait: `Restarting ${D.name}` },
    { wait: 'restarted: context 64k · thinking cap 8,192 tokens', ms: 45_000 },
    { type: 'hello' }, { key: 'enter' }, { wait: 'Hello from the stand-in model.', ms: 45_000 },
    ...quit,
  ] });
  const starts = readFileSync(argsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const val = (a, flag) => a[a.indexOf(flag) + 1];
  expect(starts).toHaveLength(2);
  expect(val(starts[0], '--reasoning-budget')).toBe('8192'); // auto: High's, twice the model's own (serverBudget)
  expect(val(starts[1], '-c')).toBe('65536');
  expect(val(starts[1], '--reasoning-budget')).toBe('8192');
  expect(r.text).toContain(`Saved: Context auto → 64k · Thinking cap auto · follows Effort → 8,192 tokens. Restarting ${D.name} for it`);
  expect(settingsOf(base).limits).toEqual({ context: 65536, thinking: 8192 });
}, 150_000);

test('/effort while a reply is running: a change that needs a restart is refused and NOTHING changes, Effort included; when idle the same change saves', async () => {
  const { cwd, env, base } = setup();
  const home = join(base, 'home');
  mkdirSync(join(home, 'engine', ENGINE.tag), { recursive: true });
  mkdirSync(join(home, 'models'), { recursive: true });
  symlinkSync(join(import.meta.dir, 'fake-llama-server.mjs'), join(home, 'engine', ENGINE.tag, 'llama-server'));
  writeFileSync(join(home, 'models', D.file), 'stand-in');
  const argsFile = join(base, 'server-args.jsonl');
  const r = await runInPty({ cwd, env: { ...env, FAKE_LLAMA_ARGS: argsFile, FAKE_LLAMA_REPLY_MS: '9000' }, args: ['--no-flows'], timeoutMs: 150_000, steps: [
    { wait: '? for shortcuts', ms: 45_000 }, { wait: ' · effort ', ms: 60_000 }, // ready: a prompt now goes out, not into the queue
    // the reply is held open for 9 s; /effort runs at once, even now
    { type: 'hello' }, { key: 'enter' }, { sleep: 1500 },
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 },
    // Effort → High, Context auto → 16k (a restart), enter
    { key: 'right', until: /❯ Effort\s+◀ High/ }, ...PAST_SEARCH, { key: 'down', until: at('Context') }, { key: 'right', until: rowChanged },
    { key: 'enter' }, { wait: 'Nothing was changed' },
    { wait: 'Hello from the stand-in model.', ms: 30_000 }, { sleep: 500 },
    // idle now: the same change saves, and the server restarts once
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 },
    { key: 'right', until: /❯ Effort\s+◀ High/ }, ...PAST_SEARCH, { key: 'down', until: at('Context') }, { key: 'right', until: rowChanged },
    { key: 'enter' }, { wait: `Restarting ${D.name}` },
    { wait: 'restarted: context 16k', ms: 45_000 },
    ...quit,
  ] });
  const starts = readFileSync(argsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const refused = r.text.indexOf('Nothing was changed');
  expect(refused).toBeGreaterThan(-1);
  expect(r.text).toContain('Agentic Coder is in the middle of a reply. Let it finish (or press esc), then save again in /effort. Nothing was changed.');
  // nothing was said as saved before the refusal, and the server was not restarted for it
  expect(r.text.slice(0, refused)).not.toContain('Effort is high');
  expect(r.text.slice(0, refused)).not.toContain('Saved:');
  expect(r.text.slice(refused)).toContain('Effort is high: it thinks first');
  expect(r.text.slice(refused)).toContain('Saved: Context auto → 16k.');
  expect(starts).toHaveLength(2); // the first start, and the one restart after the second save
  expect(starts[1][starts[1].indexOf('-c') + 1]).toBe('16384');
  const saved = settingsOf(base);
  expect([saved.thinking, saved.effort]).toEqual([true, 'high']);
  expect(saved.limits).toEqual({ context: 16384 });
}, 150_000);

test('/effort while the model is still starting: a Context change is refused and NOTHING changes, and a message queued meanwhile still gets its reply', async () => {
  const { cwd, env, base } = setup();
  const home = join(base, 'home');
  mkdirSync(join(home, 'engine', ENGINE.tag), { recursive: true });
  mkdirSync(join(home, 'models'), { recursive: true });
  symlinkSync(join(import.meta.dir, 'fake-llama-server.mjs'), join(home, 'engine', ENGINE.tag, 'llama-server'));
  writeFileSync(join(home, 'models', D.file), 'stand-in');
  const argsFile = join(base, 'server-args.jsonl');
  // the stand-in takes 9 s to load, so the start-up window is long enough to act inside it
  const r = await runInPty({ cwd, env: { ...env, FAKE_LLAMA_ARGS: argsFile, FAKE_LLAMA_LOAD_MS: '9000' }, args: ['--no-flows'], timeoutMs: 120_000, steps: [
    { wait: '? for shortcuts', ms: 45_000 }, // the welcome shows this at once; the model is still loading
    { type: 'hello' }, { key: 'enter' }, { sleep: 600 }, // queued: "sends as soon as the model is ready"
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 },
    // Effort → High, Context auto → 16k (a restart), enter
    { key: 'right', until: /❯ Effort\s+◀ High/ }, ...PAST_SEARCH, { key: 'down', until: at('Context') }, { key: 'right', until: rowChanged },
    { key: 'enter' }, { wait: 'Nothing was changed' },
    // the queued message goes to the model that is still there (before, it went to the one just stopped)
    { wait: 'Hello from the stand-in model.', ms: 60_000 },
    ...quit,
  ] });
  const starts = readFileSync(argsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  expect(r.text).toContain('Agentic Coder is still starting. Wait until it is ready, then save again in /effort. Nothing was changed.');
  expect(r.text).not.toContain('Unable to connect');
  expect(r.text).not.toContain('Effort is high'); // Effort was part of the refused save
  expect(r.text).not.toContain('Saved:');
  expect(starts).toHaveLength(1); // no restart
  let saved = {};
  try { saved = settingsOf(base); } catch {}
  expect(saved.effort).toBeUndefined();
  expect(saved.thinking).toBeUndefined();
  expect(saved.limits ?? {}).toEqual({});
}, 150_000);


test('/effort Search rows: Retriever and Reranker save with one enter, no restart; a reranker not on this Mac says how to get it; /stats lists them', async () => {
  const { cwd, env, base } = setup();
  const fake = await startFakeServer([]);
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: 'Welcome' },
    { type: '/effort' }, { key: 'enter' }, { wait: 'Reset all' }, { sleep: 150 },
    // Effort → Who decides → Embedder → Retriever: Hybrid; → Reranker: Qwen3 0.6B
    ...PAST_SEARCH.slice(0, 3), { key: 'right', until: /Retriever\s+◀ Hybrid/ }, { key: 'down', until: at('Reranker') }, { key: 'right', until: /Reranker\s+◀ Qwen3 0\.6B/ }, { snapshot: 'moved' },
    { key: 'enter' }, { wait: 'Saved:' }, { sleep: 200 },
    { type: '/stats' }, { key: 'enter' }, { wait: 'retriever hybrid' },
    ...quit,
  ] });
  await fake.close();
  expect(r.snapshots.moved).toMatch(/Retriever\s+◀ Hybrid\s+▶ •\s+meaning \+ words, merged \(RRF\)/);
  expect(r.snapshots.moved).toMatch(/❯ Reranker\s+◀ Qwen3 0\.6B\s+▶ •/);
  expect(r.text).toContain('Saved: Retriever Meaning → Hybrid · Reranker Off → Qwen3 0.6B. In use from the next step; kept for next time.');
  expect(r.text).not.toContain('Restarting'); // the search needs no restart
  expect(r.text).toContain('Qwen3-Reranker 0.6B is not on this Mac yet, so the reranker stays off: run coding setup (639 MB), then save it again in /effort.');
  expect(r.text).toMatch(/embedder (BGE-M3|Off) · retriever hybrid · reranker Qwen3 0\.6B/);
  expect(settingsOf(base).limits).toEqual({ retriever: 'hybrid', reranker: 'qwen3-reranker-0.6b' });
  // the panel fits a 24-row window with room to spare (at the window's height the screen redraws whole on every key)
  const lines = r.snapshots.moved.split('\n');
  const top = lines.findIndex((l) => l.includes('Effort and limits'));
  const bottom = lines.findIndex((l, i) => i > top && l.includes('↑↓ choose'));
  expect(bottom - top + 1 + 2).toBeLessThanOrEqual(22); // with its two border lines
}, T);
