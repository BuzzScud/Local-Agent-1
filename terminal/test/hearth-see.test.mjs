// What a window on hearth shows and keeps while hearth's 27b works (21 Nov 2026, the owner watching a finance dashboard
// asked of hearth: "why are we only seeing thinking?", then "fix the 3"). It planned for 5 minutes, passed the thinking
// cap and every word of the plan was thrown away; the window said "Writing… 16 words" while it wrote the file; after 5
// quiet minutes the request was stopped mid-file. Their picks: the plan kept for the whole request, 10 minutes of quiet
// on hearth, a big file added to the end in parts, hearth only.
import { test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-hearth-see-home-'));

const { Agent } = await import('../src/agent/agent.mjs');
const { watched } = await import('../src/agent/client.mjs');
const { prepare, parseArgs, HEARTH_WRITE_DEF } = await import('../src/agent/tools.mjs');
const { MODELS, DEFAULT_MODEL, setEndpoint, dropEndpoint } = await import('../../models/index.mjs');
const { fakeOllama } = await import('./fake-ollama.mjs');

const local = MODELS[DEFAULT_MODEL];
let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'agentic-hearth-see-')); });

const drain = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// A reply that starts, goes quiet for `quietMs` (a call being written), then ends.
const quietReply = (quietMs) => async function* (signal) {
  yield { type: 'text', text: 'Let me write the file.' };
  await new Promise((ok, no) => { const t = setTimeout(ok, quietMs); signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true }); });
  yield { type: 'tool', index: 0, name: 'Write', args: '{}' };
  yield { type: 'done' };
};

const saved = {};
beforeEach(() => { for (const k of ['AGENTIC_QUIET_SECS', 'AGENTIC_WHOLE_QUIET_SECS']) saved[k] = process.env[k]; });
afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

test('on hearth a quiet stretch after the answer began waits the longer limit; elsewhere it is a stall', async () => {
  process.env.AGENTIC_QUIET_SECS = '0.2';
  process.env.AGENTIC_WHOLE_QUIET_SECS = '3';
  // hearth (whole): 600 ms of quiet while the call is written is not a stall.
  const evs = await drain(watched(quietReply(600), null, 'hearth', { whole: true }));
  expect(evs.map((e) => e.type)).toEqual(['text', 'tool', 'done']);
  // Any other service: the same quiet stops it, as before.
  const err = await drain(watched(quietReply(600), null, 'The model server')).catch((e) => e);
  expect(err.stalled).toBe(true);
  expect(err.message).toMatch(/The model server sent nothing for 0 s, so the request was stopped/);
  // hearth past its own limit still stops.
  process.env.AGENTIC_WHOLE_QUIET_SECS = '0.3';
  const late = await drain(watched(quietReply(800), null, 'hearth', { whole: true })).catch((e) => e);
  expect(late.stalled).toBe(true);
});

test('the quiet limit on hearth is 10 minutes by default', async () => {
  delete process.env.AGENTIC_WHOLE_QUIET_SECS;
  const src = readFileSync(new URL('../src/agent/client.mjs', import.meta.url), 'utf8');
  expect(src).toContain("secsEnv('AGENTIC_WHOLE_QUIET_SECS', 600)");
  expect(src).toContain('{ whole: Boolean(ep?.hearth) }');
});

// The plan, kept: the stand-in thinks past the cap when asked to think.
test('on hearth, a reply that thinks past its step\'s cap keeps the thought, acts on it with thinking off, and the next step thinks again', async () => {
  const svc = await fakeOllama({ overthink: 60_000 });
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, thinks: true, model: 'coder:30b', numCtx: 65536, keepAlive: -1, free: true });
  try {
    const a = new Agent({ url: svc.url, model: { ...local, thinkingBudget: 300, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: true, ctx: 65536 });
    const notes = [];
    a.on('note', (e) => notes.push(e.text));
    expect(await a.send('hello')).toBe('done');
    const chats = () => svc.seen.filter((x) => x.path === '/api/chat').map((x) => x.body);
    expect(chats().map((b) => Boolean(b.think))).toEqual([true, false]);
    // The second ask carries what it thought, on the end of the last message (nothing before it read again); on the
    // request's first step it is told to put its plan in TodoWrite.
    const last = String(chats()[1].messages.at(-1).content);
    expect(last).toContain('Your thinking for this step reached its limit');
    expect(last).toContain('write your plan now with TodoWrite');
    expect(last).toContain('Part 0:');
    expect(last.startsWith('hello')).toBe(true);
    expect(notes.some((t) => /Thought to this step's limit .*: the thought is kept, it acts on it now, and it thinks again after the result/.test(t))).toBe(true);
    expect(a.turn.overThought).toBeFalsy();
    // The next step of the same request thinks again (and is held to its own cap again); the kept thought is still there.
    a.messages.push({ role: 'user', content: 'and the chart' });
    await a.generate();
    const all = chats();
    expect(all.map((b) => Boolean(b.think))).toEqual([true, false, true, false]);
    expect(all[2].messages.some((m) => String(m.content).includes('Your thinking for this step reached its limit'))).toBe(true);
    // A later step's kept thought is told to act, not to plan.
    expect(String(all[3].messages.at(-1).content)).toMatch(/Act on it now with your tools; do not think it all over again/);
  } finally { dropEndpoint?.(svc.url); await svc.close?.(); }
});

// 3 Dec 2026 (the owner's pick "Time rules fit hearth"): on hearth the app no longer cuts a step by the clock nor at 1,024
// tokens, and never turns thinking off half-way through a request; hearth's door holds each step's thinking. Until then a
// step cut on a busy server ended hearth's job, and the step asked again read the whole conversation on another server.
test('on hearth a step that thinks slowly is left to finish (no clock, no step cap) and thinking is never turned off half-way; the model\'s budget still guards a runaway', async () => {
  const was = process.env.AGENTIC_HEARTH_THINK_SECS;
  // 4,000 characters of thinking (about 1.1k tokens: past the old 1,024 step cap, under the model's 4,096) written over 30 ms or more.
  const run = async (hearth) => {
    const svc = await fakeOllama({ overthink: 4000 });
    setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth, thinks: true, model: 'coder:30b', numCtx: 65536, keepAlive: -1, free: true });
    try {
      const a = new Agent({ url: svc.url, model: { ...local, thinkingBudget: 4096, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: true, ctx: 65536 });
      const notes = [];
      a.on('note', (e) => notes.push(e.text));
      expect(await a.send('hello')).toBe('done');
      return { a, notes, chats: svc.seen.filter((x) => x.path === '/api/chat').map((x) => x.body) };
    } finally { dropEndpoint?.(svc.url); await svc.close?.(); }
  };
  try {
    // The old switch for the clock does nothing now.
    process.env.AGENTIC_HEARTH_THINK_SECS = '0.004';
    const onHearth = await run(true);
    expect(onHearth.chats.map((b) => Boolean(b.think))).toEqual([true]);
    expect(onHearth.notes.some((t) => /Thought for this step|this step's limit/.test(t))).toBe(false);
    expect((await run(false)).chats.map((b) => Boolean(b.think))).toEqual([true]);
  } finally { if (was === undefined) delete process.env.AGENTIC_HEARTH_THINK_SECS; else process.env.AGENTIC_HEARTH_THINK_SECS = was; }
  // Past half the request's time: thinking stays on on hearth; on another Ollama service it is turned off, as before.
  const svc = await fakeOllama();
  const other = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, thinks: true, model: 'coder:30b', numCtx: 65536, free: true });
  setEndpoint(other.url, { remote: true, kind: 'openai', ollama: true, thinks: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const late = (url) => { const a = new Agent({ url, model: { ...local, thinkingBudget: 4096, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: true, ctx: 65536, thinkBudgetSecs: 10 }); a.requestStarted = Date.now() - 6000; a.turn = { errorsInRow: 0 }; return a; };
    expect(late(svc.url).serviceSteppedDown()).toBe(false);
    expect(late(other.url).serviceSteppedDown()).toBe(true);
  } finally { dropEndpoint?.(svc.url); dropEndpoint?.(other.url); await svc.close?.(); await other.close?.(); }
});

test("the screen's speed for a call still being written is the usual one, never a one-token reply's", async () => {
  const { usualSpeed } = await import('../src/agent/agent-model.mjs');
  expect(usualSpeed([18.2, 17.9, 1_000_000, 18.6])).toBe(18.2);
  expect(usualSpeed([18, 0, 1e6])).toBe(18);
  expect(usualSpeed([])).toBeNull();
  expect(usualSpeed(undefined)).toBeNull();
});

test('a very long plan keeps its start and its newest part', () => {
  const a = new Agent({ url: 'http://127.0.0.1:9', model: local, cwd: dir, system: 'x', memory: false, flows: false, hooks: [] });
  a.messages.push({ role: 'user', content: 'make the page' });
  const plan = `START ${'a'.repeat(30_000)} END`;
  expect(a.keepPlan(plan)).toBe(true);
  const said = a.messages.at(-1).content;
  expect(said).toContain('START');
  expect(said).toContain('END');
  expect(said.length).toBeLessThan(17_000);
  // Nothing to keep, or nowhere to put it.
  expect(a.keepPlan('   ')).toBe(false);
  a.messages.push({ role: 'assistant', content: 'ok' });
  expect(a.keepPlan('a plan')).toBe(false);
});

test('Write adds to the end of a file it wrote or read; never one it has not seen', () => {
  writeFileSync(join(dir, 'page.html'), '<!doctype html>\n<head>\n');
  const seen = { cwd: dir, rulesSet: 'remote', rewrite: () => true };
  const r = prepare('Write', { path: 'page.html', content: '<body>\n<h1>Budget</h1>\n', append: true }, seen);
  expect(r.error).toBeUndefined();
  expect(r.after).toBe('<!doctype html>\n<head>\n<body>\n<h1>Budget</h1>\n');
  expect(r.appended).toBe(true);
  expect(r.created).toBe(false);
  // A part with no line break before it starts on its own line.
  writeFileSync(join(dir, 'b.html'), '<div>');
  expect(prepare('Write', { path: 'b.html', content: '</div>\n', append: 'true' }, seen).after).toBe('<div>\n</div>\n');
  // Unfinished JavaScript in a part is not refused (the file is whole only after its last part).
  writeFileSync(join(dir, 'app.mjs'), 'export function f() {\n');
  expect(prepare('Write', { path: 'app.mjs', content: '  return 1;\n', append: true }, seen).error).toBeUndefined();
  // Not written or read in this conversation: read it first.
  const unseen = prepare('Write', { path: 'page.html', content: 'x', append: true }, { ...seen, rewrite: () => false });
  expect(unseen.error).toMatch(/was not written or read in this conversation. Read it first, then add to its end/);
  // No file yet: the first part makes it.
  const first = prepare('Write', { path: 'new.html', content: '<p>one</p>\n', append: true }, seen);
  expect(first).toMatchObject({ created: true, after: '<p>one</p>\n' });
});

test('append survives the argument cleanup', () => {
  expect(parseArgs('Write', JSON.stringify({ path: 'a.html', content: 'x', append: true }), 'model').args).toMatchObject({ path: 'a.html', content: 'x', append: true });
  expect(parseArgs('Write', JSON.stringify({ path: 'a.html', content: 'x' }), 'model').args.append).toBeUndefined();
});

test("hearth's Write offers append and says to write a big file in parts; every other service's Write is as it was", () => {
  setEndpoint('http://127.0.0.1:59101', { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'hearth', numCtx: 131072, free: true });
  setEndpoint('http://127.0.0.1:59102', { remote: true, kind: 'openai', ollama: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const writeOf = (url) => new Agent({ url, model: { ...local, remote: { model: 'x' } }, cwd: dir, system: 'x', memory: false, flows: false, hooks: [] }).tools().find((t) => t.function.name === 'Write').function;
    const onHearth = writeOf('http://127.0.0.1:59101');
    expect(onHearth).toBe(HEARTH_WRITE_DEF);
    expect(onHearth.parameters.properties.append.type).toBe('boolean');
    expect(onHearth.description).toMatch(/write a file over about 150 lines in parts/);
    const elsewhere = writeOf('http://127.0.0.1:59102');
    expect(elsewhere.parameters.properties.append).toBeUndefined();
    expect(elsewhere.description).toMatch(/^Create a new file\. To change an existing file use Edit instead/);
  } finally { dropEndpoint?.('http://127.0.0.1:59101'); dropEndpoint?.('http://127.0.0.1:59102'); }
});

test('a Write that adds a part runs and says how long the file is now', async () => {
  const svc = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const a = new Agent({ url: svc.url, model: { ...local, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], ctx: 65536 });
    const one = await a.runTool({ id: 'w1', name: 'Write', args: JSON.stringify({ path: 'page.html', content: '<!doctype html>\n<head>\n' }) });
    expect(one.text).toMatch(/^Created page\.html/);
    const two = await a.runTool({ id: 'w2', name: 'Write', args: JSON.stringify({ path: 'page.html', content: '</head>\n<body>Budget</body>\n', append: true }) });
    expect(two.error).toBeFalsy();
    expect(two.text).toMatch(/^Added to the end of page\.html \(\+2 −0 lines; 5 lines now\)/);
    expect(readFileSync(join(dir, 'page.html'), 'utf8')).toBe('<!doctype html>\n<head>\n</head>\n<body>Budget</body>\n');
  } finally { dropEndpoint?.(svc.url); await svc.close?.(); }
});

// 23 Nov 2026: a part sent without append replaces the whole page with that part (write-guard.mjs). On hearth the first
// such Write is turned back and asks whether it meant append; the same Write again runs. Small files and other services
// are as before.
test('on hearth a Write that would cut a page to under half its lines is turned back once; the same Write again runs', async () => {
  const svc = await fakeOllama();
  const other = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'coder:30b', numCtx: 65536, free: true });
  setEndpoint(other.url, { remote: true, kind: 'openai', ollama: true, model: 'coder:30b', numCtx: 65536, free: true });
  const page = `${Array.from({ length: 121 }, (_, i) => `<p>line ${i + 1}</p>`).join('\n')}\n`;
  const part = `${Array.from({ length: 51 }, (_, i) => `<p>part ${i + 1}</p>`).join('\n')}\n`;
  const agentOn = (url) => new Agent({ url, model: { ...local, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], ctx: 65536 });
  try {
    const a = agentOn(svc.url);
    expect((await a.runTool({ id: 'w1', name: 'Write', args: JSON.stringify({ path: 'page.html', content: page }) })).text).toMatch(/^Created page\.html/);
    // The part without append: turned back, nothing written, and it says how to add it to the end.
    const cut = await a.runTool({ id: 'w2', name: 'Write', args: JSON.stringify({ path: 'page.html', content: part }) });
    expect(cut.error).toBe(true);
    expect(cut.text).toBe('Nothing was written: page.html has 121 lines, and this Write without append would replace all of them with these 51. If this is the next part of the file, send it again with append: true, and it is added to the end. If you do mean to replace the whole file with these 51 lines, send the same Write again.');
    expect(readFileSync(join(dir, 'page.html'), 'utf8')).toBe(page);
    // With append it is added to the end.
    expect((await a.runTool({ id: 'w3', name: 'Write', args: JSON.stringify({ path: 'page.html', content: part, append: true }) })).text).toMatch(/^Added to the end of page\.html/);
    expect(readFileSync(join(dir, 'page.html'), 'utf8')).toBe(`${page}${part}`);
    // Meant: the same Write sent again replaces the page.
    expect((await a.runTool({ id: 'w4', name: 'Write', args: JSON.stringify({ path: 'page.html', content: part }) })).error).toBe(true);
    const again = await a.runTool({ id: 'w5', name: 'Write', args: JSON.stringify({ path: 'page.html', content: part }) });
    expect(again.error).toBeFalsy();
    expect(readFileSync(join(dir, 'page.html'), 'utf8')).toBe(part);
    // A small file is rewritten freely.
    await a.runTool({ id: 'w6', name: 'Write', args: JSON.stringify({ path: 'small.html', content: `${Array.from({ length: 30 }, (_, i) => `<p>${i}</p>`).join('\n')}\n` }) });
    expect((await a.runTool({ id: 'w7', name: 'Write', args: JSON.stringify({ path: 'small.html', content: '<p>one</p>\n' }) })).error).toBeFalsy();
    // Another service: as before.
    const b = agentOn(other.url);
    await b.runTool({ id: 'w8', name: 'Write', args: JSON.stringify({ path: 'other.html', content: page }) });
    expect((await b.runTool({ id: 'w9', name: 'Write', args: JSON.stringify({ path: 'other.html', content: part }) })).error).toBeFalsy();
    expect(readFileSync(join(dir, 'other.html'), 'utf8')).toBe(part);
  } finally { dropEndpoint?.(svc.url); dropEndpoint?.(other.url); await svc.close?.(); await other.close?.(); }
});

// The thinking meter on hearth (3 Dec 2026): the model's own budget, as on any Ollama service (until then 1,600 for a
// request's first step and 1,024 for the others); a budget under it wins.
test('on hearth every step\'s thinking meter is the model\'s budget, as elsewhere; a smaller budget wins', async () => {
  const svc = await fakeOllama();
  const other = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, thinks: true, model: 'coder:30b', numCtx: 65536, free: true });
  setEndpoint(other.url, { remote: true, kind: 'openai', ollama: true, thinks: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const caps = (a) => { const out = []; a.on('waiting', (e) => out.push(e.thinkCap)); return out; };
    const a = new Agent({ url: svc.url, model: { ...local, thinkingBudget: 4096, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: true, ctx: 65536 });
    const seen = caps(a);
    await a.send('hello');
    a.messages.push({ role: 'user', content: 'and more' });
    await a.generate();
    expect(seen.slice(0, 1)).toEqual([4096]);
    expect(seen.at(-1)).toBe(4096);
    const small = new Agent({ url: svc.url, model: { ...local, thinkingBudget: 512, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: true, ctx: 65536 });
    const s2 = caps(small);
    await small.send('hello');
    expect(s2[0]).toBe(512);
    const b = new Agent({ url: other.url, model: { ...local, thinkingBudget: 4096, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: true, ctx: 65536 });
    const s3 = caps(b);
    await b.send('hello');
    expect(s3[0]).toBe(4096);
  } finally { dropEndpoint?.(svc.url); dropEndpoint?.(other.url); await svc.close?.(); await other.close?.(); }
});

test('on hearth each request of yours goes with the short-steps note; nowhere else', async () => {
  const { HEARTH_STEPS_NOTE } = await import('../src/agent/agent-notes.mjs');
  expect(HEARTH_STEPS_NOTE).toMatch(/^How to work here: in short steps\. Think only about your next step/);
  expect(HEARTH_STEPS_NOTE).toMatch(/Never draft a file's contents or a whole design in your thinking/);
  expect(HEARTH_STEPS_NOTE).toMatch(/first write a short plan with TodoWrite/);
  const svc = await fakeOllama();
  const other = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'coder:30b', numCtx: 65536, free: true });
  setEndpoint(other.url, { remote: true, kind: 'openai', ollama: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const sent = async (url) => {
      const a = new Agent({ url, model: { ...local, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], ctx: 65536 });
      await a.send('make the page');
      await a.send('and a second one');
      return a;
    };
    await sent(svc.url);
    const onHearth = svc.seen.filter((x) => x.path === '/api/chat').map((x) => x.body);
    // The first request, and the follow-up: each carries it, on the request itself (the prompt above never moves).
    for (const b of onHearth) expect(b.messages.filter((m) => String(m.content).includes(HEARTH_STEPS_NOTE)).length).toBeGreaterThanOrEqual(1);
    expect(String(onHearth[0].messages[0].content)).not.toContain(HEARTH_STEPS_NOTE);
    await sent(other.url);
    for (const b of other.seen.filter((x) => x.path === '/api/chat').map((x) => x.body)) expect(b.messages.some((m) => String(m.content).includes(HEARTH_STEPS_NOTE))).toBe(false);
  } finally { dropEndpoint?.(svc.url); dropEndpoint?.(other.url); await svc.close?.(); await other.close?.(); }
});

test('each step says about how long reading what is new takes, at the service\'s usual reading speed', async () => {
  const svc = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const a = new Agent({ url: svc.url, model: { ...local, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], ctx: 65536 });
    const reads = [];
    a.on('waiting', (e) => reads.push(e.readSecs));
    await a.send('hello');
    expect(reads[0]).toBeNull(); // no reading speed known yet
    a.stats.pps = 100;
    a.messages.push({ role: 'user', content: 'x'.repeat(3600) }); // about 1,000 tokens new
    await a.generate();
    expect(reads.at(-1)).toBeGreaterThan(9);
    expect(reads.at(-1)).toBeLessThan(13);
  } finally { dropEndpoint?.(svc.url); await svc.close?.(); }
});

test('"desktop/x.html" written from the Desktop is the Desktop itself, not a folder named desktop in it', async () => {
  const { desktopDefault } = await import('../src/agent/tools.mjs');
  const home = mkdtempSync(join(tmpdir(), 'agentic-home-'));
  const desk = join(home, 'Desktop');
  (await import('node:fs')).mkdirSync(desk, { recursive: true });
  const req = 'make a finance dashboard and download it to my desktop';
  expect(desktopDefault('desktop/finance-dashboard.html', { cwd: desk, home, request: req })).toEqual({ to: join(desk, 'finance-dashboard.html') });
  expect(desktopDefault('Desktop/finance-dashboard.html', { cwd: desk, home, request: req })).toEqual({ to: join(desk, 'finance-dashboard.html') });
  // Even once such a folder exists (the one the bug made), unless the request names it.
  (await import('node:fs')).mkdirSync(join(desk, 'desktop'), { recursive: true });
  expect(desktopDefault('desktop/a.html', { cwd: desk, home, request: req })).toEqual({ to: join(desk, 'a.html') });
  expect(desktopDefault('desktop/a.html', { cwd: desk, home, request: 'put it in Desktop/desktop/a.html' })).toBeNull();
  // A plain name, or another folder, from the Desktop: as before.
  expect(desktopDefault('page.html', { cwd: desk, home, request: req })).toBeNull();
  expect(desktopDefault('notes/page.html', { cwd: desk, home, request: req })).toBeNull();
});

// Reply length on hearth (12 Dec 2026, the owner: replies were cut off again and again at the old 3,000 past the thinking):
// auto is the service room, 32k, as on any Ollama service, never past what the context has left; your own still wins.
test('on hearth a reply on auto gets the service room, 32k, as elsewhere; your own Reply length still wins', async () => {
  const mod = await import('../src/agent/agent-model.mjs');
  expect(mod.HEARTH_REPLY_ROOM).toBeUndefined();
  const svc = await fakeOllama();
  const other = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, thinks: true, model: 'coder:30b', numCtx: 131072, free: true });
  setEndpoint(other.url, { remote: true, kind: 'openai', ollama: true, thinks: true, model: 'coder:30b', numCtx: 131072, free: true });
  try {
    const mk = (url, more = {}) => new Agent({ url, model: { ...local, thinkingBudget: 4096, remote: { model: 'coder:30b', ollama: true }, ...more }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], thinking: true, ctx: 131072 });
    const a = mk(svc.url);
    await a.send('hello');
    const sent = () => svc.seen.filter((x) => x.path === '/api/chat').map((x) => x.body.options.num_predict);
    expect(sent()[0]).toBe(32768); // auto: 32k, thinking and answer together
    a.messages.push({ role: 'user', content: 'more' });
    a.thinking = false;
    await a.generate();
    expect(sent().at(-1)).toBe(32768); // no thinking: the same room
    // Your own Reply length wins, smaller or bigger.
    const b = mk(svc.url, { replyTokens: 2048 });
    await b.send('hello');
    expect(sent().at(-1)).toBe(2048);
    const d = mk(svc.url, { replyTokens: 65536 });
    await d.send('hello');
    expect(sent().at(-1)).toBe(65536);
    // Any other Ollama service: the same, as before.
    const c = mk(other.url);
    await c.send('hello');
    expect(other.seen.filter((x) => x.path === '/api/chat')[0].body.options.num_predict).toBe(32768);
  } finally { dropEndpoint?.(svc.url); dropEndpoint?.(other.url); await svc.close?.(); await other.close?.(); }
});

test('a file cut off at the limit on hearth is built in parts with Write and append; elsewhere with Edit, as before', async () => {
  const { emptyCutNote, cutCallNote, keptWriteNote } = await import('../src/agent/agent-said.mjs');
  expect(emptyCutNote({ append: true })).toMatch(/Then add each next part with Write and append: true, in order, each up to about 150 lines, until the file is whole/);
  expect(emptyCutNote()).toMatch(/Then add one section at a time with Edit/);
  expect(cutCallNote('Write', 'page.html', { append: true })).toMatch(/First Write page\.html with its first part only/);
  expect(keptWriteNote('page.html', { content: 'a\nb\nc', lines: 3 }, { append: true })).toMatch(/Carry on from line 4: add the rest with Write and append: true/);
  expect(keptWriteNote('page.html', { content: 'a\nb\nc', lines: 3 })).toMatch(/add the rest with Edit, old_text = those last lines/);
  // On a stand-in hearth whose first reply is cut with nothing arrived: the next ask says to add parts to the end.
  const svc = await fakeOllama({ cutFirst: true });
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const a = new Agent({ url: svc.url, model: { ...local, remote: { model: 'coder:30b', ollama: true } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], ctx: 65536 });
    const notes = [];
    a.on('note', (e) => notes.push(e.text));
    await a.send('make the dashboard page');
    const chats = svc.seen.filter((x) => x.path === '/api/chat').map((x) => x.body);
    expect(chats.length).toBeGreaterThanOrEqual(2);
    expect(chats[1].messages.some((m) => /add each next part with Write and append: true/.test(String(m.content)))).toBe(true);
    expect(notes.some((t) => /nothing of it arrived, most likely a file too long for one reply: asked it to build the file in parts/.test(t))).toBe(true);
  } finally { dropEndpoint?.(svc.url); await svc.close?.(); }
});

// 3 Dec 2026, the owner: "there shouldnt be a limit on the time it takes to do things": hearth runs a request until it is done.
test('a window on hearth starts with no step limit; another service keeps its own', async () => {
  const { remoteModel, HEARTH_STEPS } = await import('../../models/index.mjs');
  const { LIMITS } = await import('../src/app/limits.mjs');
  expect(HEARTH_STEPS).toBe(0);
  const steps = LIMITS.find((l) => l.id === 'steps');
  const onHearth = remoteModel({ source: 'hearth', kind: 'openai', address: 'https://employee.hearth.monster/door/v1', model: 'hearth' }, { model: 'hearth' });
  expect(onHearth.startSteps).toBe(0);
  expect(steps.def(onHearth)).toBe(0);
  expect(steps.show(steps.def(onHearth))).toBe('no limit');
  expect(steps.steps(onHearth)).toEqual([0, 20, 40, 60, 80, 120, 200, 300]);
  const elsewhere = remoteModel({ source: 'openai', kind: 'openai', address: 'http://127.0.0.1:9', model: 'qwen3:8b' }, { model: 'qwen3:8b' });
  expect(elsewhere.startSteps).toBeUndefined();
  expect(steps.def(elsewhere)).toBe(40);
  expect(steps.steps(elsewhere)).toEqual([20, 40, 60, 80, 120]);
});

// "Try another server" in the window (16 Dec 2026, the owner: the screen looked frozen while hearth read): before the first
// word, on hearth the step is stopped and sent again, and hearth's door picks the server (auto route); once a step.
test('on hearth a step asked to go elsewhere before its first word is sent again, with a line saying so', async () => {
  let let_go;
  const hold = { model: 'coder:30b', until: new Promise((ok) => { let_go = ok; }) };
  const svc = await fakeOllama({ hold });
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const a = new Agent({ url: svc.url, model: { ...local, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], ctx: 65536 });
    const waits = [], notes = [];
    a.on('waiting', (e) => waits.push(e.elsewhere));
    a.on('note', (e) => notes.push(e.text));
    const sent = a.send('hello');
    for (let i = 0; i < 100 && !a.sendElsewhere; i++) await pause(20);
    expect(waits[0]).toBe('hearth');
    expect(a.sendElsewhere()).toBe(true);
    let_go();
    await sent;
    expect(notes.some((t) => /Sent this step again at your word; hearth picks the server/.test(t))).toBe(true);
    expect(svc.chats().filter((b) => b.stream).length).toBeGreaterThanOrEqual(2);
    // the second try offers no second go, and once it is over nothing is left to press
    expect(waits[1]).toBe(null);
    expect(a.sendElsewhere).toBe(null);
  } finally { dropEndpoint?.(svc.url); await svc.close?.(); }
});

// The speed a server read at is kept, so the next session's first step has a reading time (16 Dec 2026).
test('the first step of a new window on a server read before gets a reading time from last session\'s speed', async () => {
  const svc = await fakeOllama();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'coder:30b', numCtx: 65536, free: true });
  try {
    const make = () => new Agent({ url: svc.url, model: { ...local, remote: { model: 'coder:30b' } }, cwd: dir, system: 'x', memory: false, flows: false, mode: 'bypass', way: 'model', hooks: [], ctx: 65536 });
    await make().send('hello'); // the fake reads 900 tokens in 1 s: 900 a second, kept
    const b = make(), seen = [];
    b.on('waiting', (e) => seen.push(e));
    await b.send('hello again');
    expect(seen[0].readSaved).toBe(true);
    expect(seen[0].readSecs).toBeGreaterThan(0);
  } finally { dropEndpoint?.(svc.url); await svc.close?.(); }
});
