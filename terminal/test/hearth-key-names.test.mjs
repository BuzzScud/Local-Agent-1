// "update memory" on arie 1.1 (15 Dec 2026, the owner's to-do #1): with a key made for arie 1.1 and hearth's small models, every
// memory save (a side job) asked hearth's door for its 27b, "hearth", and the door answered 404 "This key is for arie 1.1 and
// hearth's small models" after every answer. A stand-in for that door: it lists only what the key may use and refuses the rest,
// as the live door does. What is checked: one name for arie, side jobs asking only for what the key lists (or the
// conversation's own model), a real save going through, and plain words when the door still says no.
import { test, expect, afterAll } from 'bun:test';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectRemote, endpointOf, dropEndpoint, hearthList, keyListRefusal, pickHearthModel, findHearthModel, remoteModel, DEFAULT_REMOTE } from '../../models/index.mjs';
import { streamChat } from '../src/agent/client.mjs';
import { Agent } from '../src/agent/agent.mjs';
import { saveLessons } from '../src/agent/lessons.mjs';
import { memoryDirs, readFacts } from '../src/agent/facts.mjs';

const drain = async (it) => { const out = []; for await (const e of it) out.push(e); return out; };
const KEY = 'hk_test-key-names-0123456789abcdef';
const fold = (n) => String(n).trim().toLowerCase().replace(/:latest$/, '').replace(/[\s/_]+/g, '-').replace(/@.*$/, '');
const REFUSAL = "This key is for arie 1.1 and hearth's small models. Ask for arie-1.1, hearth-2b, hearth-4b, hearth-9b.";

// listed: what /v1/models gives this key. Any asked name it covers is taken ("arie 1.1" too: the door folds); a list is taken
// when one name in it is. refuseAll: the door says no to everything (a key changed since Connect). answer: the reply's text.
function door({ listed = ['arie-1.1', 'hearth-4b'], refuseAll = false, answer = 'Done.' } = {}) {
  const seen = [];
  const s = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const json = (code, j) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.headers.authorization !== `Bearer ${KEY}`) return json(401, { error: "That key isn't one of hearth's." });
    const p = req.url.replace(/^\/door/, '');
    if (p === '/api/version') return json(200, { version: '0.40.0' });
    if (p === '/v1/models') return json(200, { object: 'list', data: listed.map((id) => ({ id, object: 'model', owned_by: 'hearth' })) });
    if (p === '/api/tags') return json(200, { models: listed.map((name) => ({ name, model: name, size: 0, digest: '', details: { format: 'gguf', family: '', parameter_size: '' } })) });
    if (p === '/api/ps') return json(200, { models: listed.map((name) => ({ name, model: name, size: 0, digest: '', context_length: 65536 })) });
    if (p === '/api/show') return json(200, { details: {}, model_info: { 'general.context_length': 65536 }, capabilities: ['completion', 'tools', 'thinking'] });
    if (p === '/api/chat') {
      const body = JSON.parse(b || '{}');
      seen.push({ model: body.model, side: req.headers['x-hearth-job'] ?? null });
      const takes = !refuseAll && String(body.model).split(',').some((n) => listed.map(fold).includes(fold(n)));
      if (!takes) return json(404, { error: REFUSAL });
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      res.write(`${JSON.stringify({ model: 'qwen4:35b-a3b', message: { role: 'assistant', content: answer }, done: false })}\n`);
      res.end(`${JSON.stringify({ model: 'qwen4:35b-a3b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 2 })}\n`);
      return;
    }
    json(404, { error: 'Not found.' });
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok({ base: `http://127.0.0.1:${s.address().port}/door`, seen, close: () => new Promise((d) => { s.closeAllConnections?.(); s.close(d); }) })));
}
const open = [];
afterAll(async () => { for (const d of open) await d.close(); });
const arieRemote = (base, model = 'arie 1.1') => ({ ...DEFAULT_REMOTE, source: 'hearth', kind: 'openai', connect: 'http', address: `${base}/v1`, model, key: true, keyEnd: 'cdef', keyId: 'hearth' });
// The agent's own side-job choice (agent.mjs sideUse), on a connection like the window's.
const sideOf = (url) => {
  const me = { url, isHelper: false, router: null, helperJobs: {}, subagents: true, conversation: 'c1' };
  for (const k of ['hearthUse', 'onHearth', 'helperUse', 'btwUse', 'sideUse', 'profileUse']) me[k] = Agent.prototype[k].bind(me);
  return me;
};

test("hearth 4.0's spellings are one model: the window's name finds the door's, old or new", () => {
  expect(pickHearthModel(['hearth', 'arie-1.1', 'hearth-4b'], 'arie 1.1')).toBe('arie-1.1');
  expect(pickHearthModel(['arie-1.1', 'hearth-4b'], 'qwen4:35b-a3b')).toBe('arie-1.1');
  // 16 Dec 2026: the door says hearth-4.0 now, and a window still set to "arie 1.1" finds it (it fell back to hearth's 27b)
  const live = ['hearth', 'hearth-4.0', 'hearth-4b', 'hearth-9b'];
  for (const n of ['arie 1.1', 'arie', 'qwen4:35b-a3b', 'hearth 4.0', 'hearth-4.0']) expect(pickHearthModel(live, n)).toBe('hearth-4.0');
  expect(pickHearthModel(live, 'arie 1.1@poseidon-seats')).toBe('hearth-4.0@poseidon-seats');
  // hearth's own names as before
  expect(pickHearthModel(live, 'hearth')).toBe('hearth');
  expect(pickHearthModel(live, '')).toBe('hearth');
  // not on the list: nothing found (Connect says so instead of switching)
  expect(findHearthModel(['hearth', 'hearth-9b'], 'hearth 4.0')).toBe(null);
});

test("a side job asks for the 9b when the key lists it, then the conversation's own model; never a name the key lacks", () => {
  const key = ['hearth', 'hearth-4.0', 'hearth-4b', 'hearth-9b'];
  // the memory save, a summary, a second opinion
  expect(hearthList('hearth-2b', ['hearth-4b', 'hearth-9b'], { ids: key, own: 'hearth-4.0' })).toBe('hearth-9b,hearth-4.0');
  // a key without the 9b: the conversation's own model only
  expect(hearthList('hearth-9b', ['hearth-4b'], { ids: ['hearth-4.0', 'hearth-4b'], own: 'hearth-4.0' })).toBe('hearth-4.0');
  // the door has the 9b but this key doesn't list it
  expect(hearthList('hearth-2b', ['hearth-9b'], { ids: ['hearth-4.0'], own: 'hearth-4.0' })).toBe('hearth-4.0');
  // /btw's list keeps what the key has, then the conversation's own model
  expect(hearthList('hearth-4b,hearth-9b', [], { ids: key, own: 'hearth-4.0' })).toBe('hearth-4b,hearth-9b,hearth-4.0');
  expect(hearthList('hearth-4b,hearth-9b', [], { ids: ['hearth-4.0', 'hearth-4b'], own: 'hearth-4.0' })).toBe('hearth-4b,hearth-4.0');
  expect(hearthList('hearth@poseidon-seats', [], { ids: ['hearth'], own: 'hearth' })).toBe('hearth@poseidon-seats');
  // the conversation's own name under another spelling is on the key
  expect(hearthList('arie 1.1', [], { ids: key, own: 'arie 1.1' })).toBe('arie 1.1');
  // no list from Connect (a door from before, a test)
  expect(hearthList('hearth-4b,hearth-9b', [])).toBe('hearth-4b,hearth-9b');
});

test('Connect says a model the key lacks in plain words, never runs another one in its place', async () => {
  const d = await door({ listed: ['hearth', 'hearth-4b', 'hearth-9b'] });
  open.push(d);
  await expect(connectRemote(arieRemote(d.base, 'hearth 4.0'), { key: KEY })).rejects.toThrow(/this key has no hearth 4\.0: it lists hearth, hearth-4b, hearth-9b/);
  // nothing was asked of the door's models in its place
  expect(d.seen).toEqual([]);
});

test('"update memory" on arie 1.1 with a key for arie and the small models: the save goes through, on a model the key has', async () => {
  const d = await door({ answer: JSON.stringify({ add: [{ kind: 'project', text: 'Tests run with bun run test.', turn: 1 }], drop: [] }) });
  open.push(d);
  const c = await connectRemote(arieRemote(d.base), { key: KEY });
  try {
    const ep = endpointOf(c.url);
    expect(ep.model).toBe('arie-1.1');
    expect(ep.hearthIds).toEqual(['arie-1.1', 'hearth-4b']);
    const me = sideOf(c.url);
    expect(me.sideUse()?.model).toBe('hearth-9b'); // the 4b is gone (16 Dec 2026); this key lists no 9b, so the save goes on the conversation's own model (below)
    const home = mkdtempSync(join(tmpdir(), 'agentic-keynames-'));
    const repo = join(home, 'work', 'repo');
    mkdirSync(join(repo, '.git'), { recursive: true });
    const model = remoteModel(arieRemote(d.base), c.info);
    const lessons = [{ at: '2026-12-15T20:00:00.000Z', request: 'run the tests', kind: 'fix', reason: 'done', outcome: 'passed', files: [], check: { cmd: 'bun run test', ok: true }, tries: [], findings: [], asked: [], warnings: [], summary: null, recalled: [] }];
    const out = await saveLessons({ url: c.url, model, use: me.sideUse(), cwd: repo, home, lessons, messages: [{ role: 'user', content: 'run the tests' }, { role: 'assistant', content: 'bun run test: all pass.' }], why: 'update memory', request: 'update memory' });
    // the door was asked for arie (the conversation's own), never for hearth's 27b, and it was a side job
    expect(d.seen.map((r) => r.model)).toEqual(['arie-1.1']);
    expect(d.seen[0].side).toBe('side');
    expect(out.added.map((f) => f.text)).toEqual(['Tests run with bun run test.']);
    expect(readFacts(memoryDirs(repo, home).project).map((f) => f.text)).toEqual(['Tests run with bun run test.']);
  } finally { c.stop(); }
});

test("the door still says no (the key changed since Connect): plain words, not the door's raw 404", async () => {
  expect(keyListRefusal(404, JSON.stringify({ error: REFUSAL }), 'hearth')).toBe("this key can't use hearth; it can use arie-1.1, hearth-2b, hearth-4b, hearth-9b · /remote changes the key");
  expect(keyListRefusal(404, JSON.stringify({ error: 'Not found.' }), 'hearth')).toBeNull();
  expect(keyListRefusal(503, JSON.stringify({ error: REFUSAL }), 'hearth')).toBeNull();
  const d = await door({ refuseAll: true });
  open.push(d);
  const c = await connectRemote(arieRemote(d.base), { key: KEY });
  try {
    const model = remoteModel(arieRemote(d.base), c.info);
    const err = await drain(streamChat({ url: c.url, messages: [{ role: 'user', content: 'sum it up' }], thinking: false, model, sampling: {}, maxTokens: 100, use: sideOf(c.url).sideUse(), what: 'a summary' })).then(() => null, (e) => e);
    expect(err?.message).toBe("this key can't use arie-1.1; it can use arie-1.1, hearth-2b, hearth-4b, hearth-9b · /remote changes the key");
    expect(err?.message).not.toContain('{"error"');
  } finally { c.stop(); dropEndpoint(c.url); }
});
