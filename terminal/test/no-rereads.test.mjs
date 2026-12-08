// A service reads again everything after an old message the app changed (30 Nov 2026, the owner: "what can we
// optimize on the agentic coder?"; in eleven days on hearth 91 of 108 minutes of reading were text the service had
// read before). The app's own part: when memory filled, older copies were dropped first, and when that freed too
// little the notes were asked for anyway, in a conversation the service then had to read again (275 s and 302 s)
// for notes that started it over; and after an answer it tidied at 60%, long before the room was needed (299 s).
// Now: what a drop would free is counted with nothing changed; too little, and the notes come first on the
// conversation as the service holds it; after an answer on hearth nothing is touched. And a read-again is said, with why.
// From 5 Dec 2026 (the owner's pick "Notes once, early") on hearth the notes came first even when copies would free enough,
// and a long conversation whose tool list changed writes them before the new list is read. Since 7 Dec 2026 night (the
// owner's pick "Keep 64k, smarter cleanup") hearth drops older copies, then old output, and writes notes only when those
// free too little; between messages it tidies the same way once within TIDY_EARLY of the request's line.
import { test, expect } from 'bun:test';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-rereads-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { Agent } = await import('../src/agent/agent.mjs');
const { streamChat } = await import('../src/agent/client.mjs');
const { readAgain, rereadWords } = await import('../src/agent/timing.mjs');
const { BETWEEN_LATE, LATE_AT, TIDY_EARLY } = await import('../src/agent/agent-said.mjs');
const { doneCounts } = await import('../src/app/screen.jsx');
const { MODELS, DEFAULT_MODEL, setEndpoint, dropEndpoint } = await import('../../models/index.mjs');

const tok = (x) => Math.round(JSON.stringify(x).length / 3.6);
// A stand-in Ollama that keeps what it read, as a real one does: of each chat it reuses the messages that are the
// same, from the first one on, as the chat before, and says so in its counts. Every chat is kept, with what it held.
function service(script = () => ({ content: 'ok' })) {
  const seen = [];
  let last = [];
  const srv = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    if (req.url !== '/api/chat') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{}'); }
    const now = body.messages.map((m) => JSON.stringify(m));
    let same = 0;
    while (same < now.length && same < last.length && now[same] === last[same]) same++;
    const rec = { body, same, held: last.length, kept: tok(body.messages.slice(0, same)), prompt: tok(body.messages) };
    seen.push(rec);
    last = now;
    const a = script(body, seen.length);
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.write(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: a.content ?? '' }, done: false })}\n`);
    res.end(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: rec.prompt, prompt_eval_cached_count: rec.kept, prompt_eval_duration: 302e9, eval_count: 40, eval_duration: 1e9 })}\n`);
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${srv.address().port}`, seen, close: () => new Promise((d) => { srv.closeAllConnections?.(); srv.close(d); }) })));
}

const local = MODELS[DEFAULT_MODEL];
const remote = { ...local, remote: { model: 'stand-in:27b', here: true } };
const big = (word, lines = 120) => Array.from({ length: lines }, (_, i) => `${word} line ${i + 1} of the file, long enough to count for something`).join('\n');
let n = 0;
const step = (name, args, result) => { const id = `c${++n}`; return [{ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, { role: 'tool', tool_call_id: id, content: result }]; };
function agentWith(steps, { url = 'http://127.0.0.1:1', model = remote, ...extra } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-rereads-'));
  writeFileSync(join(cwd, 'tools.mjs'), 'export const x = 1;\n');
  const a = new Agent({ url, model, cwd, system: 'x', memory: false, flows: false, way: 'model', hooks: [], thinking: false, ctx: 32768, ...extra });
  a.messages.push({ role: 'user', content: 'change tools.mjs' }, ...steps.flat());
  return a;
}
const notesOf = (a) => { const out = []; a.on('note', (e) => out.push(e.text)); return out; };
// Three files read once each, and one small file read twice: the older copy of that one is all there is to drop.
const littleToDrop = () => [
  step('Read', { path: 'tools.mjs' }, `tools.mjs (30 lines):\n${big('first', 30)}`),
  step('Read', { path: 'a.mjs' }, `a.mjs (300 lines):\n${big('a', 300)}`),
  step('Read', { path: 'b.mjs' }, `b.mjs (300 lines):\n${big('b', 300)}`),
  step('Read', { path: 'tools.mjs' }, `tools.mjs (30 lines):\n${big('second', 30)}`),
  step('Read', { path: 'c.mjs' }, `c.mjs (300 lines):\n${big('c', 300)}`),
  step('List', { path: '.' }, 'tools.mjs'),
  step('List', { path: 'src' }, 'nothing'),
];
// One file read three times: two older copies to drop, most of the conversation.
const muchToDrop = () => [
  step('Read', { path: 'tools.mjs' }, `tools.mjs (400 lines):\n${big('first', 400)}`),
  step('Read', { path: 'tools.mjs' }, `tools.mjs (400 lines):\n${big('second', 400)}`),
  step('Read', { path: 'tools.mjs' }, `tools.mjs (400 lines):\n${big('third', 400)}`),
  step('List', { path: '.' }, 'tools.mjs'),
  step('List', { path: 'src' }, 'nothing'),
];
const NOTES = 'I read tools.mjs, a.mjs, b.mjs and c.mjs. The change goes in tools.mjs at line 12, where x is set. Next step: edit tools.mjs.';

test('what the older copies would free is counted with no message changed', () => {
  const a = agentWith(muchToDrop());
  const before = JSON.stringify(a.messages);
  const would = a.dropSuperseded({ dry: true });
  expect(would).toMatchObject({ reads: 2, files: 1 });
  expect(would.freed).toBeGreaterThan(8000);
  expect(JSON.stringify(a.messages)).toBe(before);
  // and the real pass frees exactly that
  expect(a.dropSuperseded()).toEqual(would);
  expect(JSON.stringify(a.messages)).not.toBe(before);
});

test('memory full and the copies free too little: the notes are written in the conversation the service holds, nothing read again', async () => {
  const svc = await service((body) => (/Write your notes now/.test(String(body.messages.at(-1)?.content)) ? { content: NOTES } : { content: 'ok' }));
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, model: 'stand-in:27b', numCtx: 32768, thinks: false, tools: true, free: true });
  try {
    const a = agentWith(littleToDrop(), { url: svc.url });
    const notes = notesOf(a);
    // The service reads the conversation once, as a step sends it.
    for await (const ev of streamChat({ url: a.url, conversation: a.conversation, messages: a.withTurnNotes(a.messages), tools: a.tools(), toolChoice: 'auto', thinking: false, model: a.model, maxTokens: 50 })) if (ev.type === 'done') break;
    const held = svc.seen[0].body.messages;
    expect(a.dropSuperseded({ dry: true }).freed).toBeGreaterThan(300); // there is a copy to drop…
    a.ctxUsed = 29_500; // …and the next reply no longer fits, though notes still do
    await a.fitContext(null, { at: a.roomAt });
    // The notes call: every message the service held, word for word, then the request for the notes.
    const asked = svc.seen[1];
    expect(asked.body.messages.length).toBe(held.length + 1);
    expect(asked.body.messages.slice(0, held.length)).toEqual(held);
    expect(asked.same).toBe(held.length);
    expect(asked.prompt - asked.kept).toBeLessThan(200);
    expect(notes).toContain('Memory full (1): saving notes, then carrying on');
    expect(notes.some((t) => /dropped what it has a newer copy of/.test(t))).toBe(false);
    expect(notes.some((t) => /^Read again/.test(t))).toBe(false);
    // and it carries on from its notes
    expect(String(a.messages.find((m) => m.role === 'assistant').content)).toContain(NOTES);
    expect(a.messages.length).toBeLessThan(8);
  } finally { dropEndpoint(svc.url); await svc.close(); }
});

test('the copies go after all when the notes come out empty, and before old output is emptied; with no notes to come, at once', async () => {
  const a = agentWith(littleToDrop());
  const notes = notesOf(a);
  const order = [];
  a.notesInPlace = async () => { order.push(`notes, copies ${a.dropSuperseded({ dry: true }).freed ? 'still there' : 'gone'}`); return false; };
  a.ctxUsed = 29_500;
  await a.fitContext(null, { at: a.roomAt });
  expect(order).toEqual(['notes, copies still there']);
  const dropped = notes.findIndex((t) => /^Memory: dropped what it has a newer copy of \(1 older read of 1 file\)/.test(t));
  const trimmed = notes.findIndex((t) => /^Trimmed old tool output/.test(t));
  expect(dropped).toBeGreaterThanOrEqual(0);
  expect(trimmed).toBeGreaterThan(dropped);
  expect(a.changedOld).toBe('old tool output was trimmed');
  // When full means trim (no notes), there is nothing to wait for.
  const b = agentWith(littleToDrop(), { whenFull: 'trim' });
  const said = notesOf(b);
  b.notesInPlace = async () => { throw new Error('no notes when full means trim'); };
  b.ctxUsed = 29_500;
  await b.fitContext(null, { at: b.roomAt });
  expect(said.some((t) => /^Memory: dropped what it has a newer copy of/.test(t))).toBe(true);
});

test('copies that free enough go as before, with no notes; the next reply says what was read again, and why', async () => {
  const svc = await service();
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, model: 'stand-in:27b', numCtx: 32768, thinks: false, tools: true, free: true });
  try {
    const a = agentWith(muchToDrop(), { url: svc.url });
    const notes = notesOf(a);
    a.turn = { steps: 3 };
    await a.generate(); // the service holds the conversation
    a.notesInPlace = async () => { throw new Error('no notes when the copies free enough'); };
    a.ctxUsed = 31_000;
    await a.fitContext(null, { at: a.roomAt });
    expect(notes.some((t) => /^Memory: dropped what it has a newer copy of \(2 older reads of 1 file\)/.test(t))).toBe(true);
    expect(a.changedOld).toBe('older copies were dropped');
    await a.generate();
    // Everything after the first dropped copy was read again: said once, with the time and the cause.
    const again = notes.filter((t) => /^Read again/.test(t));
    expect(again.length).toBe(1);
    expect(again[0]).toMatch(/^Read again: about [\d.]+k tokens the service had already read, 302 s \(older copies were dropped\)\.$/);
    expect(a.turn.rereads).toBe(1);
    expect(a.turn.rereadSecs).toBe(302);
    expect(a.changedOld).toBe(null);
    // A step with nothing changed says nothing.
    await a.generate();
    expect(notes.filter((t) => /^Read again/.test(t)).length).toBe(1);
  } finally { dropEndpoint(svc.url); await svc.close(); }
});

// On hearth (7 Dec 2026 night, the owner's pick "Keep 64k, smarter cleanup"; 5 Dec - 7 Dec the notes came first): one
// afternoon at 64k filled up 10 times and trimmed 5, and each set of notes lost the files it had read. Now older copies go
// first, then old output, and the notes only when those free too little.
test('memory full on hearth: older copies first, then old output, and the notes only when those free too little', async () => {
  const HEARTH = 'http://127.0.0.1:3';
  setEndpoint(HEARTH, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'hearth', numCtx: 32768, thinks: false, tools: true });
  try {
    const noNotes = (x) => { x.notesInPlace = async () => { throw new Error('no notes while the copies or the trim free enough'); }; return x; };
    // the copies free enough: they go, and that is all
    const a = noNotes(agentWith(muchToDrop(), { url: HEARTH }));
    const said = notesOf(a);
    a.ctxUsed = 29_500; // the next reply no longer fits
    await a.fitContext(null, { at: a.roomAt });
    expect(said.some((t) => /^Memory: dropped what it has a newer copy of \(2 older reads of 1 file\)/.test(t))).toBe(true);
    expect(said.some((t) => /^Trimmed old tool output/.test(t))).toBe(false);
    // the copies free too little: they go, and old output after them
    const b = noNotes(agentWith(littleToDrop(), { url: HEARTH }));
    const saidB = notesOf(b);
    b.ctxUsed = 29_500;
    await b.fitContext(null, { at: b.roomAt });
    expect(saidB.some((t) => /^Memory: dropped what it has a newer copy of/.test(t))).toBe(true);
    expect(saidB.some((t) => /^Trimmed old tool output to save memory/.test(t))).toBe(true);
    expect(b.messages.some((m) => String(m.content).startsWith('[older output removed to save space: a.mjs'))).toBe(true);
    // nothing old to free (the request's own start is most of it): the notes
    const c = agentWith([step('List', { path: '.' }, 'tools.mjs'), step('List', { path: 'src' }, 'nothing')], { url: HEARTH });
    let notes = 0;
    c.notesInPlace = async () => { notes++; return true; };
    c.ctxUsed = 29_500;
    await c.fitContext(null, { at: c.roomAt });
    expect(notes).toBe(1);
  } finally { dropEndpoint(HEARTH); }
});

// 4 Dec 2026, 15:56: MCP servers joined a conversation on hearth (16 tools to 87); the step read all 99k tokens again (282 s),
// then memory filled and the notes started it over at 25k. Now a long conversation writes its notes first, on the top the
// server still holds, and only they are read with the new list.
test('the tool list changed on hearth mid-conversation: a long one writes its notes first on the top the server holds', async () => {
  const svc = await service((body) => (/Write your notes now/.test(String(body.messages.at(-1)?.content)) ? { content: NOTES } : { content: 'ok' }));
  setEndpoint(svc.url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'hearth', numCtx: 32768, thinks: false, tools: true, free: true });
  const extra = { type: 'function', function: { name: 'mcp__shop__get_ticket', description: 'A ticket.', parameters: { type: 'object', properties: {} } } };
  try {
    const a = agentWith(muchToDrop(), { url: svc.url });
    const said = notesOf(a);
    a.turn = { steps: 1, diffs: '' };
    await a.generate(); // the server holds the conversation, with the list as it was
    const held = svc.seen.at(-1).body;
    // what mcpTake keeps when the list changes (agent-mcp.mjs), and the new list
    a.topBefore = { system: { role: 'system', content: a.lastSent.sys }, tools: a.lastAsk.tools };
    const before = a.tools();
    a.tools = () => [...before, extra];
    a.messages.push({ role: 'user', content: 'and now look up ticket 7 in the shop' });
    a.ctxUsed = 28_000; // over 20k more than a restart from notes (about 5k here)
    await a.fitContext(null, { at: a.roomAt });
    const notesAsk = svc.seen.at(-1);
    expect(String(notesAsk.body.messages.at(-1).content)).toMatch(/Write your notes now/);
    expect(notesAsk.body.tools).toEqual(held.tools);
    expect(notesAsk.same).toBe(held.messages.length);
    expect(said).toContain('The tool list changed: saving notes first, so the server reads only them with the new list');
    expect(String(a.messages.find((m) => m.role === 'assistant').content)).toContain(NOTES);
    expect(a.messages.some((m) => m.content === 'and now look up ticket 7 in the shop')).toBe(true);
    expect(a.topBefore).toBe(null);
    // A short conversation: no notes; its next step reads it once with the new list, as before.
    const b = agentWith(littleToDrop(), { url: svc.url });
    b.topBefore = { system: b.messages[0], tools: [] };
    const asked = svc.seen.length;
    const was = JSON.stringify(b.messages);
    b.ctxUsed = 3000;
    await b.fitContext(null, { at: b.roomAt });
    expect(svc.seen.length).toBe(asked);
    expect(JSON.stringify(b.messages)).toBe(was);
    expect(b.topBefore).toBe(null);
  } finally { dropEndpoint(svc.url); await svc.close(); }
});

test('after an answer on hearth: nothing until TIDY_EARLY under the line, then copies and old output, never notes; elsewhere as before', async () => {
  const untouched = async (a) => { const before = JSON.stringify(a.messages); await a.tidyBetween(); return JSON.stringify(a.messages) === before; };
  const HEARTH = 'http://127.0.0.1:2';
  setEndpoint(HEARTH, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'hearth', numCtx: 32768, thinks: false, tools: true });
  const agentWithHearth = (steps, o = {}) => agentWith(steps, { url: HEARTH, ...o });
  const asked = (a) => { a.notesInPlace = async () => { throw new Error('no notes between messages'); }; a.compact = async () => { throw new Error('no summary between messages'); }; return a; };
  // 66% full, with copies to drop: it tidied here before (from 60%); the room is not needed yet.
  const early = asked(agentWithHearth(muchToDrop()));
  const cap = early.cleanCap;
  early.ctxUsed = Math.round(cap * 0.66);
  expect(await untouched(early)).toBe(true);
  // Within TIDY_EARLY of the request's line, and the copies free enough: they go now, while you read (7 Dec 2026 night;
  // from 5 Dec they stayed for the next request's notes).
  const near = LATE_AT - TIDY_EARLY + 0.04;
  expect(near).toBeLessThan(LATE_AT - BETWEEN_LATE);
  const late = asked(agentWithHearth(muchToDrop()));
  const said = notesOf(late);
  late.ctxUsed = Math.round(cap * near);
  expect(await untouched(late)).toBe(false);
  expect(said.some((t) => /^Memory: dropped what it has a newer copy of .*between messages/.test(t))).toBe(true);
  // ... and the copies free too little: old output goes after them; never notes or a summary (asked throws)
  const little = asked(agentWithHearth(littleToDrop()));
  const saidL = notesOf(little);
  little.ctxUsed = Math.round(cap * near);
  expect(await untouched(little)).toBe(false);
  expect(saidL.some((t) => /^Trimmed old tool output to save memory .*between messages/.test(t))).toBe(true);
  dropEndpoint(HEARTH);
  // Another service, and a model on this Mac, tidy from 60%, as before (one Ollama service reads it while you read).
  const service1 = asked(agentWith(muchToDrop()));
  service1.ctxUsed = Math.round(32768 * 0.66);
  expect(await untouched(service1)).toBe(false);
  const here = asked(agentWith(muchToDrop(), { model: local }));
  here.ctxUsed = Math.round(32768 * 0.66);
  expect(await untouched(here)).toBe(false);
});

test('a read-again is counted only past what was new, and named by its cause', () => {
  // an ordinary step: all but the new text reused
  expect(readAgain({ kept: 50_000, prompt: 52_000, fresh: 1_900 })).toBe(0);
  // a big new result is new, not read again
  expect(readAgain({ kept: 50_000, prompt: 70_000, fresh: 19_000 })).toBe(0);
  // a thought kept at the thinking cap comes back as text, under the floor
  expect(readAgain({ kept: 50_000, prompt: 54_500, fresh: 0 })).toBe(0);
  // hearth, 27 Nov 2026: 34.1k of 82.7k reused for a request for notes
  expect(readAgain({ kept: 34_100, prompt: 82_700, fresh: 100 })).toBe(48_500);
  // no counts from the service: nothing said
  expect(readAgain({ kept: undefined, prompt: 82_700 })).toBe(0);
  expect(rereadWords(0)).toBeUndefined();
  expect(rereadWords(1, 48)).toBe('read again 1× (48 s)');
  expect(rereadWords(2, 577)).toBe('read again 2× (10 min)');
  expect(rereadWords(1, 0)).toBe('read again 1×');
  expect(doneCounts({ steps: 9, reread: rereadWords(2, 577) })).toBe(' · 9 steps · read again 2× (10 min)');

  const a = agentWith([]);
  const notes = notesOf(a);
  a.turn = {};
  const big1 = { known: true, fresh: 100, kept: 0, prompt: 60_000, readSecs: 200 };
  // the first reply of a conversation, or after a restart from notes, is read whole and not said
  expect(a.noteReadAgain({ ...big1, known: false, door: 'pontus' })).toBe(0);
  a.noteReadAgain({ ...big1, door: 'poseidon-seats' });
  a.noteReadAgain({ ...big1, door: 'poseidon-seats' });
  a.noteReadAgain({ ...big1, change: { why: 'the tool list changed', top: true } });
  a.changedOld = 'older copies were dropped';
  a.noteReadAgain({ ...big1, change: { why: 'a note with your request changed', top: false } });
  a.noteReadAgain({ ...big1, change: { why: 'a note with your request changed', top: false } });
  expect(notes.map((t) => /\((.*)\)\.$/.exec(t)[1])).toEqual([
    'another server answered: poseidon-seats, not pontus',
    'the service no longer held this conversation',
    'the tool list changed',
    'older copies were dropped',
    'a note with your request changed',
  ]);
  expect(a.turn.rereads).toBe(5);
});
