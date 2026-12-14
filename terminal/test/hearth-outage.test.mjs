// hearth away mid-task (13 Dec 2026, the M2): hearth's staff agent froze and restarted 8:41-9:01 PM EST. The step sent at
// 8:42 was lost with it, the window waited 10 quiet minutes and the task ended "Stopped by an error" after 68 minutes of
// work; the calls after it met hearth's front door ("hearth isn't answering right now", a 503 after 150 s) and gave up
// after five tries. Now a quiet step on hearth is sent again once hearth answers, and hearth's outage is waited out.
import { test, expect } from 'bun:test';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-hearth-outage-home-'));

const { Agent } = await import('../src/agent/agent.mjs');
const { waitForHearth } = await import('../src/agent/client.mjs');
const { withBusyRetry, isHearthDown } = await import('../src/agent/busy.mjs');
const { MODELS, DEFAULT_MODEL, setEndpoint, dropEndpoint } = await import('../../models/index.mjs');

const local = MODELS[DEFAULT_MODEL];
const DOWN = JSON.stringify({ error: "hearth isn't answering right now. Try again in a moment." });
const saved = {};
const ENV = { AGENTIC_FIRST_WORD_SECS: '0.6', AGENTIC_QUIET_SECS: '0.6', AGENTIC_WHOLE_QUIET_SECS: '0.6', AGENTIC_HEARTH_LOOK_MS: '50', AGENTIC_BUSY_WAITS: '0.05,0.05,0.05,0.05' };
for (const [k, v] of Object.entries(ENV)) { saved[k] = process.env[k]; process.env[k] = v; }
process.on('exit', () => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

const sse = (res, text) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`);
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
  res.end('data: [DONE]\n\n');
};
// A stand-in hearth door: `posts` decides each chat request ('hang' | 'down' | text), `models` each look at /v1/models.
const door = async ({ posts, models = () => 200 }) => {
  let n = 0, looks = 0;
  const open = new Set();
  const s = createServer(async (req, res) => {
    for await (const _ of req);
    if (req.method === 'GET' && req.url.endsWith('/v1/models')) {
      const st = models(++looks);
      res.writeHead(st, { 'content-type': 'application/json' });
      res.end(st === 200 ? JSON.stringify({ data: [{ id: 'hearth' }] }) : DOWN);
      return;
    }
    const what = posts[n++] ?? 'Done.';
    if (what === 'hang') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(': hello\n\n'); open.add(res); return; }
    if (what === 'down') { res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '0' }); res.end(DOWN); return; }
    sse(res, what);
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${s.address().port}`;
  setEndpoint(url, { remote: true, kind: 'openai', hearth: true, model: 'hearth', label: 'hearth', free: true });
  return { url, posts: () => n, looks: () => looks, close: () => { for (const r of open) r.destroy(); s.closeAllConnections?.(); s.close(); dropEndpoint(url); } };
};
const agentOn = (url) => {
  const a = new Agent({ url, model: { ...local, remote: { model: 'hearth', source: 'hearth' } }, cwd: mkdtempSync(join(tmpdir(), 'agentic-hearth-outage-')), system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: false, ctx: 65536 });
  const notes = [];
  a.on('note', (n) => notes.push(n));
  return { a, notes };
};

test('a step hearth went quiet on is sent again once hearth answers, after waiting while it was away', async () => {
  const d = await door({ posts: ['hang', 'Back again.'], models: (k) => (k <= 2 ? 503 : 200) });
  try {
    const { a, notes } = agentOn(d.url);
    expect(await a.send('hello')).toBe('done');
    expect(d.posts()).toBe(2);
    expect(d.looks()).toBe(3);
    expect(notes.some((n) => /sent nothing for .*Checking hearth, then sending this step again/.test(n.text))).toBe(true);
    expect(notes.some((n) => /hearth isn't answering \(it may be restarting\)/.test(n.text))).toBe(true);
    expect(notes.some((n) => n.tone === 'error')).toBe(false);
  } finally { d.close(); }
});

test('a step quiet while hearth answered is sent again twice at most, then ends in the error as before', async () => {
  const d = await door({ posts: ['hang', 'hang', 'hang', 'never asked for'] });
  try {
    const { a, notes } = agentOn(d.url);
    expect(await a.send('hello')).toBe('error');
    expect(d.posts()).toBe(3);
    expect(notes.find((n) => n.tone === 'error')?.text).toMatch(/sent nothing for/);
  } finally { d.close(); }
});

test("hearth's \"isn't answering\" 503 is waited out on hearth without using up the tries", async () => {
  const d = await door({ posts: ['down', 'down', 'down', 'down', 'down', 'down', 'down', 'Back.'] });
  try {
    const { a, notes } = agentOn(d.url);
    expect(await a.send('hello')).toBe('done');
    expect(d.posts()).toBe(8);
    expect(notes.filter((n) => /this step waits for it and goes as soon as it is back/.test(n.text)).length).toBe(7);
    expect(notes.some((n) => /try \d+ of/.test(n.text))).toBe(false);
  } finally { d.close(); }
});

test('the outage rule is hearth-only: a plain busy 503 still stops after its tries', async () => {
  const busy = Object.assign(new Error('remote model server 503: overloaded'), { status: 503 });
  const down = Object.assign(new Error(`remote model server (employee.hearth.monster) 503: ${DOWN}`), { status: 503 });
  expect(isHearthDown(down)).toBe(true);
  expect(isHearthDown(busy)).toBe(false);
  let calls = 0;
  const make = async function* () { calls++; throw busy; };
  const evs = [];
  await expect((async () => { for await (const e of withBusyRetry(make, { key: `k${Math.random()}`, waits: [0.01], tries: 3, outage: isHearthDown })) evs.push(e); })()).rejects.toThrow(/stayed busy/);
  expect(calls).toBe(3);
  expect(evs.every((e) => !e.outage)).toBe(true);
});

test('waitForHearth stops with Esc while hearth is away', async () => {
  const ac = new AbortController();
  let looks = 0;
  setTimeout(() => ac.abort(), 120);
  expect(await waitForHearth('http://x', ac.signal, { everyMs: 20, answers: async () => { looks++; return false; } })).toBe(false);
  expect(looks).toBeGreaterThan(1);
});
