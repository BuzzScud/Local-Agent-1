// The agent's event feed (terminal/src/agent/feed.mjs): every event the agent emits is in it, each line is versioned data
// (no functions, a picture as its size), and a reader takes back only the feed's own lines.
import { test, expect } from 'bun:test';
import { readdirSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { FEED_TYPES, FEED_VERSION, attachFeed, feedLine, readFeedLine, feedData } from '../src/agent/feed.mjs';
import { Agent } from '../src/agent/agent.mjs';
import { systemPrompt } from '../src/agent/prompt.mjs';
import { MODELS, DEFAULT_MODEL } from '../../models/index.mjs';
import { startFakeServer } from './fake-server.mjs';

test('every event the agent emits is in the feed', () => {
  const dir = join(import.meta.dir, '..', 'src', 'agent');
  const emitted = new Set();
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs'))) for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/this\.emit\('([a-z-]+)'/g)) emitted.add(m[1]);
  expect([...emitted].filter((t) => !FEED_TYPES.includes(t)).sort()).toEqual([]);
});

test('a line is versioned data: functions out, a picture as its size, a Set as a list, a loop cut', () => {
  const ev = { id: 'x', run: () => 1, images: [{ mime: 'image/png', data: 'A'.repeat(5000) }], files: new Set(['a.js']) };
  ev.self = ev;
  const o = JSON.parse(feedLine('tool', ev, 7));
  expect(o).toEqual({ v: FEED_VERSION, t: 'tool', at: 7, id: 'x', images: [{ mime: 'image/png', dataBytes: 5000 }], files: ['a.js'] });
  expect(feedData(new Error('no'))).toEqual({ error: 'no' });
  expect(readFeedLine(feedLine('note', { text: 'hi' }))).toMatchObject({ t: 'note', text: 'hi' });
  expect(readFeedLine('{"t":"tool"}')).toBe(null);
  expect(readFeedLine('not json')).toBe(null);
});

test('a whole turn on a stand-in model, as the feed tells it', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'feed-'));
  writeFileSync(join(cwd, 'a.js'), 'export const a = 1;\n');
  const fake = await startFakeServer([{ tool: { name: 'Read', args: { path: 'a.js' } } }, { text: 'a is 1.' }]);
  const agent = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd, system: systemPrompt({ cwd, git: 'test' }), thinking: false, mode: 'edits', flows: false, way: 'model', ask: async () => ({ choice: 'yes' }) });
  const lines = [];
  const stop = attachFeed(agent, (l) => lines.push(l));
  await agent.send('what is a?');
  stop();
  await fake.close();
  const evs = lines.map(readFeedLine);
  expect(evs.every(Boolean)).toBe(true);
  const types = evs.map((e) => e.t);
  expect(types[0]).toBe('turn-start');
  expect(types).toContain('tool');
  expect(evs.find((e) => e.t === 'tool' && e.name === 'Read')).toBeTruthy();
  expect(evs.findLast((e) => e.t === 'assistant')).toMatchObject({ text: 'a is 1.', final: true });
  expect(types).toContain('turn-end');
  const n = lines.length;
  agent.emit('note', { text: 'after' });
  expect(lines.length).toBe(n); // stopped
});

test('attachFeed takes every type and lets go of each', () => {
  const e = new EventEmitter();
  const got = [];
  const stop = attachFeed(e, (l) => got.push(readFeedLine(l).t));
  for (const t of FEED_TYPES) e.emit(t, {});
  expect(got).toEqual(FEED_TYPES);
  stop();
  expect(FEED_TYPES.every((t) => e.listenerCount(t) === 0)).toBe(true);
});

test('coding -p --events: the feed on stdout, one line an event, the answer on stderr', async () => {
  const { spawn } = await import('node:child_process');
  const { realpathSync, mkdirSync } = await import('node:fs');
  const { seedTrust } = await import('./app-setup.mjs');
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'feed-cli-')));
  const cwd = join(base, 'p');
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(cwd, 'a.js'), 'export const a = 1;\n');
  seedTrust(base, cwd);
  const fake = await startFakeServer([{ tool: { name: 'Read', args: { path: 'a.js' } } }, { text: 'a is 1.' }]);
  try {
    const cli = join(import.meta.dir, '..', 'src', 'cli.jsx');
    const child = spawn(process.execPath, [cli, '-p', '--yes', '--no-flows', '--events', '--url', fake.url, 'what is a?'], { cwd, env: { ...process.env, AGENTIC_HOME: join(base, 'home'), AGENTIC_NO_UPDATE: '1', AGENTIC_MEMORY_SAVE: 'off' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    await new Promise((r) => child.on('exit', r));
    const lines = out.trim().split('\n');
    const evs = lines.map(readFeedLine);
    expect(evs.every(Boolean)).toBe(true);
    expect(evs.some((e) => e.t === 'tool' && e.name === 'Read')).toBe(true);
    expect(evs.findLast((e) => e.t === 'assistant')).toMatchObject({ text: 'a is 1.' });
    expect(err).toContain('a is 1.');
  } finally { await fake.close(); }
}, 60_000);
