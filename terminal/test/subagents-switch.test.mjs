// The sub agents switch (4 Dec 2026, the owner: "can we make a toggle on agentic coder, that is named "sub agents" so when
// we toggle it on or off, hearth knows to use sub agents to help with the work or not?"). Their picks: "A · App hands work
// out" (helpers search first, side by side, before the 27b's first step; several Agent calls in one reply run together;
// a nudge after looks of its own in a row), the pill beside the mode, "As many as are free", OFF stops only the helpers.
// A pretend hearth door here: the main model is "hearth" (a helper asks for it too, as a side job); every request is kept with its
// headers and when it ran, so a test can say who ran beside whom.
import { test, expect, beforeEach } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-subagents-switch-home-'));

const { Agent } = await import('../src/agent/agent.mjs');
const { SUBAGENTS_OFF, SUBAGENTS_TIP, HEARTH_HELPERS_NOTE, HEARTH_HELPERS_OFF_NOTE } = await import('../src/agent/agent-notes.mjs');
const { MODELS, DEFAULT_MODEL, setEndpoint, dropEndpoint } = await import('../../models/index.mjs');

const local = MODELS[DEFAULT_MODEL];
let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agentic-subagents-switch-'));
  for (const f of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) writeFileSync(join(dir, f), `the file ${f}\n`);
});

// main(body, n): the 27b's answer to its n-th request ({ content, tool_calls }); helpers answer after `helperMs`.
async function fakeDoor({ main, helperMs = 250 } = {}) {
  const seen = [];
  let mainN = 0;
  let inFlight = 0;
  let most = 0;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url !== '/api/chat') return json(req.url === '/api/version' ? { version: '0.40.0' } : {});
    // The conversation's own step: hearth by name, not a side job. Since 11 Dec 2026 (487a765, "only hearth 3.0") a
    // helper asks for hearth too, as a side job (X-Hearth-Job: side), where it had asked for hearth-4b.
    const isMain = body.model === 'hearth' && req.headers['x-hearth-job'] !== 'side';
    const tools = (body.tools ?? []).map((t) => t.function?.name);
    const rec = { model: body.model, main: isMain, headers: { ...req.headers }, tools, messages: body.messages, start: Date.now(), end: null };
    seen.push(rec);
    let answer;
    if (isMain) answer = main(body, ++mainN) ?? { content: 'Done.' };
    else {
      // a helper (it has tools) or a side job: each one waits, so ones that overlap show it
      const helper = tools.length > 0;
      if (helper) { inFlight++; most = Math.max(most, inFlight); }
      await new Promise((r) => setTimeout(r, helper ? helperMs : 5));
      if (helper) inFlight--;
      answer = { content: helper ? 'Found it: a.txt:1 `the file a.txt`.' : 'ok' };
    }
    rec.end = Date.now();
    const message = { role: 'assistant', content: answer.content ?? '', ...(answer.tool_calls ? { tool_calls: answer.tool_calls.map(([name, args]) => ({ function: { name, arguments: args } })) } : {}) };
    if (!body.stream) return json({ model: body.model, message, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 5 });
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.write(`${JSON.stringify({ model: body.model, message, done: false })}\n`);
    res.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, prompt_eval_duration: 1e6, eval_count: 5, eval_duration: 1e6 })}\n`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, seen, most: () => most, close: () => new Promise((r) => server.close(r)) };
}

// An agent on that door, as Agentic Coder talks to hearth: an Ollama door with its sizes, the model decides.
const onDoor = (url, { hearth = true, sizes = true, model = 'hearth', subagents = true } = {}) => {
  setEndpoint(url, { remote: true, kind: 'openai', ollama: true, hearth, ...(hearth ? { hearthSizes: sizes ? ['hearth-2b', 'hearth-4b', 'hearth-9b'] : [] } : {}), thinks: true, tools: true, model, numCtx: 131072, free: true });
  return new Agent({ url, model: { ...local, remote: { model } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: false, ctx: 131072, subagents });
};
const names = (a) => a.ownTools().map((t) => t.function?.name ?? t.name);

test('on hearth the Agent tool stays in the list whichever way the switch goes, so a flip never moves the list; agentsOn follows the switch at once', () => {
  const url = 'http://127.0.0.1:9/sub-a';
  try {
    const a = onDoor(url);
    expect(names(a)).toContain('Agent');
    expect([a.agentsOffered(), a.agentsOn()]).toEqual([true, true]);
    a.subagents = false;
    expect(names(a)).toContain('Agent'); // the same list: hearth does not read the conversation again
    expect([a.agentsOffered(), a.agentsOn()]).toEqual([true, false]);
    // a conversation started with the switch off still has the tool on hearth, and turning it on works at the next step
    const b = onDoor('http://127.0.0.1:9/sub-b', { subagents: false });
    expect(names(b)).toContain('Agent');
    b.subagents = true;
    expect(b.agentsOn()).toBe(true);
  } finally { dropEndpoint?.(url); dropEndpoint?.('http://127.0.0.1:9/sub-b'); }
});

test('off hearth the tool list follows the switch only at a new conversation; a call made while it is off is refused at once', async () => {
  const url = 'http://127.0.0.1:9/sub-c';
  try {
    const a = onDoor(url, { hearth: false });
    expect(names(a)).toContain('Agent'); // the model decides: offered, as before
    a.subagents = false;
    expect(names(a)).toContain('Agent'); // this conversation keeps its tools
    a.conversation = 'a new one';
    expect(names(a)).not.toContain('Agent'); // the next one starts without
    a.subagents = true;
    expect(names(a)).not.toContain('Agent'); // and keeps that until the one after
    a.conversation = 'another';
    expect(names(a)).toContain('Agent');
    a.subagents = false;
    const r = await a.runHelper('h1', { kind: 'explore', description: 'look', prompt: 'find x' }, { label: 'Agent', arg: '' });
    expect(r).toMatchObject({ error: true, text: SUBAGENTS_OFF });
  } finally { dropEndpoint?.(url); }
});

test('switch on: a request for work sends three helpers before the 27b\'s first step, side by side, each a side job; the 27b reads their reports', async () => {
  const door = await fakeDoor({ main: () => ({ content: 'Done: nothing needed changing.' }) });
  try {
    const a = onDoor(door.url);
    const notes = [];
    a.on('note', (e) => notes.push(e.text));
    await a.send('fix the size check in shared/agent.mjs');
    const helpers = door.seen.filter((x) => !x.main && x.tools.length);
    const first = door.seen.find((x) => x.main);
    expect(helpers.length).toBeGreaterThanOrEqual(3);
    expect(door.most()).toBeGreaterThanOrEqual(3); // all three at once, not one after another
    for (const h of helpers) { expect(h.headers['x-hearth-job']).toBe('side'); expect(h.headers['x-hearth-subagents']).toBeUndefined(); }
    expect(helpers.every((h) => h.end <= first.start)).toBe(true); // before the 27b's first step
    const handed = first.messages.find((m) => m.role === 'assistant' && m.tool_calls?.length === 3);
    expect(handed.tool_calls.map((c) => JSON.parse(typeof c.function.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function.arguments)).description)).toEqual(['where it is', 'its tests', 'what depends on it']);
    expect(first.messages.filter((m) => m.role === 'tool' && /Found it: a\.txt:1/.test(String(m.content))).length).toBe(3);
    expect(first.headers['x-hearth-subagents']).toBe('on');
    expect(first.headers['x-hearth-job']).toBeUndefined(); // the conversation's own step is no side job
    expect(notes.some((t) => /Sub agents on: 3 helpers search first, side by side/.test(t))).toBe(true);
    // the request's note says to use them
    expect(first.messages.some((m) => String(m.content).includes(HEARTH_HELPERS_NOTE.trim()))).toBe(true);
  } finally { dropEndpoint?.(door.url); await door.close(); }
});

test('switch on: a question sends two (where it is, what depends on it); small talk and a run held on one server send none', async () => {
  const door = await fakeDoor({ main: () => ({ content: 'It is in a.txt.' }) });
  try {
    const a = onDoor(door.url);
    await a.send('where is the size check defined in the code?');
    const first = door.seen.find((x) => x.main);
    const handed = first.messages.find((m) => m.role === 'assistant' && m.tool_calls?.some((c) => c.function?.name === 'Agent'));
    expect(handed.tool_calls.length).toBe(2);
    expect(door.most()).toBe(2);
    const before = door.seen.length;
    await a.send('thanks, that is all for now');
    expect(door.seen.slice(before).filter((x) => !x.main && x.tools.length)).toHaveLength(0);
  } finally { dropEndpoint?.(door.url); await door.close(); }
  const held = await fakeDoor({ main: () => ({ content: 'Done.' }) });
  try {
    setEndpoint(held.url, { remote: true, kind: 'openai', ollama: true, hearth: true, hearthSizes: ['hearth-2b', 'hearth-4b', 'hearth-9b'], thinks: true, tools: true, model: 'hearth@poseidon', numCtx: 131072, free: true });
    const a = new Agent({ url: held.url, model: { ...local, remote: { model: 'hearth@poseidon' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: false, ctx: 131072 });
    expect(await a.sendHelpersFirst('fix the size check in shared/agent.mjs', null)).toBe(false);
  } finally { dropEndpoint?.(held.url); await held.close(); }
});

test('switch off: no helpers are sent, an Agent call is refused with SUBAGENTS_OFF, the note says so, the header says off, the tools stay the same', async () => {
  const door = await fakeDoor({ main: (body, n) => (n === 1 ? { tool_calls: [['Agent', { kind: 'explore', description: 'look', prompt: 'find the size check' }]] } : { content: 'Done.' }) });
  try {
    const a = onDoor(door.url);
    a.subagents = false;
    await a.send('fix the size check in shared/agent.mjs');
    expect(door.seen.filter((x) => !x.main && x.tools.length)).toHaveLength(0);
    const mains = door.seen.filter((x) => x.main);
    expect(mains.every((x) => x.headers['x-hearth-subagents'] === 'off')).toBe(true);
    expect(mains[1].messages.some((m) => m.role === 'tool' && String(m.content) === SUBAGENTS_OFF)).toBe(true);
    expect(mains[0].messages.some((m) => String(m.content).includes(HEARTH_HELPERS_OFF_NOTE.trim()))).toBe(true);
    expect(mains.every((x) => x.tools.join() === mains[0].tools.join() && x.tools.includes('Agent'))).toBe(true);
  } finally { dropEndpoint?.(door.url); await door.close(); }
});

test('switch on: two Agent calls in one reply run side by side on hearth (they ran one after the other before)', async () => {
  const door = await fakeDoor({ main: (body, n) => (n === 1 ? { tool_calls: [['Agent', { kind: 'explore', description: 'one', prompt: 'find one' }], ['Agent', { kind: 'explore', description: 'two', prompt: 'find two' }]] } : { content: 'Both found.' }) });
  try {
    const a = onDoor(door.url);
    a.sendHelpersFirst = async () => false; // only the model's own two calls here
    await a.send('tell me two things');
    expect(door.seen.filter((x) => !x.main && x.tools.length).length).toBeGreaterThanOrEqual(2);
    expect(door.most()).toBe(2);
  } finally { dropEndpoint?.(door.url); await door.close(); }
});

test('switch on: the third look of its own in a row ends with the line to hand the rest to helpers; off, it does not', async () => {
  const reads = (body, n) => (n <= 3 ? { tool_calls: [['Read', { path: ['a.txt', 'b.txt', 'c.txt'][n - 1] }]] } : { content: 'They say what their names say.' });
  for (const on of [true, false]) {
    const door = await fakeDoor({ main: reads });
    try {
      const a = onDoor(door.url, { subagents: on });
      a.sendHelpersFirst = async () => false;
      await a.send('tell me what the three notes say');
      const last = door.seen.filter((x) => x.main).at(3);
      const tips = last.messages.filter((m) => m.role === 'tool' && String(m.content).includes(SUBAGENTS_TIP.trim()));
      expect(tips.length).toBe(on ? 1 : 0);
      if (on) expect(String(tips[0].content)).toContain('the file c.txt'); // on the third, not before
    } finally { dropEndpoint?.(door.url); await door.close(); }
  }
});

// The real window: /subagents off and on say what they do and are kept in settings.json; the /settings row shows it and
// its enter flips it; /subagents alone still opens /profiles (app-profiles.test.mjs).
test('the real window: /subagents off and on, kept in settings.json; the Sub agents row of /settings shows it and enter flips it', async () => {
  const { readFileSync } = await import('node:fs');
  const { startFakeServer } = await import('./fake-server.mjs');
  const { runInPty, rowChanged } = await import('./pty.mjs');
  const { setup, quitTyped } = await import('./app-setup.mjs');
  const { cwd, env } = setup();
  const fake = await startFakeServer([]);
  const saved = () => { try { return JSON.parse(readFileSync(join(env.AGENTIC_HOME, 'settings.json'), 'utf8')).subagents; } catch { return undefined; } };
  const seen = {};
  const r = await runInPty({ cwd, env, args: ['--url', fake.url, '--no-flows'], steps: [
    { wait: '? for shortcuts' },
    { type: '/subagents off' }, { key: 'enter' }, { wait: 'Sub agents off' }, { sleep: 150 }, { fn: () => { seen.off = saved(); } },
    { type: '/settings' }, { key: 'enter' }, { wait: 'enter opens it' }, { sleep: 150 }, { snapshot: 'menu' },
    ...Array.from({ length: 5 }, () => ({ key: 'down', until: rowChanged })), { snapshot: 'row' }, { key: 'enter' }, { wait: 'Sub agents on' }, { sleep: 150 },
    { fn: () => { seen.on = saved(); } },
    ...quitTyped,
  ] });
  await fake.close();
  expect(seen).toEqual({ off: false, on: true });
  expect(r.snapshots.menu).toMatch(/Sub agents\s+off\s/);
  expect(r.snapshots.row).toMatch(/❯ Sub agents\s+off\s/);
  expect(r.snapshots.row).toContain('searches handed to helpers on smaller models');
}, 60_000);
