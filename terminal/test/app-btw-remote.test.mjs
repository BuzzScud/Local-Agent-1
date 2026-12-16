// /btw only on a remote (3 Oct 2026, the owner's picks), in the real app in a pseudo-terminal:
// off and out of the / menu on this Mac's own model; on a pretend Ollama service the lowest
// model answers, or, where the service loads no second model, the main one after one short try.
import { test, expect } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { runInPty } from './pty.mjs';
import { setup, quit, ON_REMOTE } from './app-setup.mjs';
import { fakeOllama } from './fake-ollama.mjs';
import { ENGINE, MODELS, DEFAULT_MODEL } from '../../models/index.mjs';

const NO_ENV_KEYS = { AGENTIC_REMOTE_KEYSTORE: 'file', AGENTIC_REMOTE_KEY: '', ANTHROPIC_API_KEY: '' };
const menuRows = (s) => s.split('\n').map((l) => /^\s{2}(?:❯ | {2})(\/[a-z:-]+)\s/.exec(l)?.[1]).filter(Boolean); // the names in the / menu's list
const onService = (base, svc) => {
  const r0 = { source: 'openai', address: svc.url, port: null, connect: 'http', kind: 'openai', model: 'coder:30b', context: 0, key: false, keyEnd: '', keyId: 'openai' };
  writeFileSync(join(base, 'home', 'settings.json'), JSON.stringify({ remote: { ...r0, use: true }, remotes: { openai: r0 } }));
};
const sides = (svc) => svc.chats().filter((b) => /asked with \/btw/.test(String(b.messages?.[0]?.content ?? '')));

test('on this Mac’s own model: /btw is not in the / menu, and typed in full it says it works on a remote', async () => {
  const { cwd, env, base } = setup();
  const home = join(base, 'home');
  mkdirSync(join(home, 'engine', ENGINE.tag), { recursive: true });
  mkdirSync(join(home, 'models'), { recursive: true });
  symlinkSync(join(import.meta.dir, 'fake-llama-server.mjs'), join(home, 'engine', ENGINE.tag, 'llama-server'));
  writeFileSync(join(home, 'models', MODELS[DEFAULT_MODEL].file), 'stand-in');
  const r = await runInPty({ cwd, env: { ...env, ...NO_ENV_KEYS, AGENTIC_MODEL_AT_START: 'off' }, args: ['--no-flows'], timeoutMs: 60_000, steps: [
    { wait: '? for shortcuts' }, { sleep: 500 },
    { type: '/' }, { wait: 'Open the Help page in the browser' }, { sleep: 250 }, { snapshot: 'menu' },
    { type: 'btw what are you doing?' }, { sleep: 150 }, { key: 'enter' },
    { wait: '/btw works on a remote model' }, { sleep: 200 }, { snapshot: 'said' },
    ...quit,
  ] });
  expect(menuRows(r.snapshots.menu)).not.toContain('/btw');
  expect(menuRows(r.snapshots.menu)).toContain('/remote');
  expect(r.snapshots.said).toContain('/btw works on a remote model: /remote connects one');
  expect(r.snapshots.said).not.toContain('Answering');
  expect(r.code).toBe(0);
}, 90_000);

test('on an Ollama service: /btw is in the menu, the lowest model answers, and the panel says who did', async () => {
  const { cwd, env, base } = setup();
  const svc = await fakeOllama();
  onService(base, svc);
  const r = await runInPty({ cwd, env: { ...env, ...NO_ENV_KEYS }, args: ['--no-flows'], timeoutMs: 60_000, steps: [
    { wait: ON_REMOTE, ms: 25_000 }, { wait: '? for shortcuts' }, { sleep: 300 },
    { type: '/' }, { wait: 'Open the Help page in the browser' }, { sleep: 250 }, { snapshot: 'menu' },
    { type: 'btw what are you doing?' }, { sleep: 150 }, { key: 'enter' },
    { wait: 'Side answer by tiny:3b.', ms: 20_000 }, { wait: 'answered by tiny:3b' }, { sleep: 200 }, { snapshot: 'answered' },
    { key: 'esc' }, { sleep: 300 },
    ...quit,
  ] });
  await svc.close();
  expect(menuRows(r.snapshots.menu)).toContain('/btw');
  expect(r.snapshots.answered).toMatch(/answered by tiny:3b · c to copy · f to send to main · Esc to close/);
  expect(sides(svc).map((b) => b.model)).toEqual(['tiny:3b']);
  expect(r.code).toBe(0);
}, 90_000);

test('on a service that loads no second model: one short try of the lowest, said, then the main model answers; the next question goes straight to it', async () => {
  const { cwd, env, base } = setup();
  const svc = await fakeOllama({ stuck: ['tiny:3b', 'words:7b', 'jsontext:14b'], sideDelay: 1500 });
  onService(base, svc);
  const r = await runInPty({ cwd, env: { ...env, ...NO_ENV_KEYS, AGENTIC_BTW_TRY_MS: '700' }, args: ['--no-flows'], timeoutMs: 70_000, steps: [
    { wait: ON_REMOTE, ms: 25_000 }, { wait: '? for shortcuts' }, { sleep: 300 },
    { type: '/btw what are you doing?' }, { key: 'enter' },
    { wait: 'tiny:3b is not ready on the service; coder:30b answers', ms: 15_000 }, { snapshot: 'falling' },
    { wait: 'Side answer by coder:30b.', ms: 20_000 }, { wait: 'answered by coder:30b' }, { sleep: 200 }, { snapshot: 'answered' },
    { key: 'esc' }, { sleep: 300 },
    { type: '/btw and now?' }, { key: 'enter' }, { wait: 'Side answer by coder:30b.', ms: 20_000 }, { sleep: 200 },
    { key: 'esc' }, { sleep: 300 },
    ...quit,
  ] });
  await svc.close();
  expect(r.snapshots.falling).toContain('tiny:3b is not ready on the service; coder:30b answers…');
  expect(r.snapshots.answered).toMatch(/answered by coder:30b/);
  // The lowest was tried once, never again; both questions were answered by the main model.
  expect(sides(svc).map((b) => b.model)).toEqual(['tiny:3b', 'coder:30b', 'coder:30b']);
  expect(r.code).toBe(0);
}, 100_000);

// hearth (13 Dec 2026, the owner: "it spins, never answers"; picks: the Bonsai 2 4b in seats on hearth, "Status now, answer
// later"): a stand-in for hearth's door as it is on live (its sizes listed, only hearth loaded, the 4b answering a side job).
function hearthDoor({ mainMs = 8000, sideMs = 1500 } = {}) {
  const seen = [];
  const LIVE = [['hearth', '26.9B', ['completion', 'tools', 'thinking', 'vision']], ['ask-hearth', '', ['completion']], ['hearth-2b', '2B', ['completion', 'tools']], ['hearth-4b', '4B', ['completion', 'tools']], ['hearth-9b', '9B', ['completion', 'tools']]];
  const s = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    const json = (j) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    const p = req.url.replace(/^\/door/, '');
    if (p === '/api/version') return json({ version: '0.40.0' });
    if (p === '/v1/models') return json({ object: 'list', data: LIVE.map(([id, , caps]) => ({ id, object: 'model', owned_by: 'hearth', capabilities: caps })) });
    if (p === '/api/tags') return json({ models: LIVE.map(([name, params, caps]) => ({ name, model: name, size: 0, digest: '', details: { format: 'gguf', family: '', parameter_size: params }, capabilities: caps })) });
    if (p === '/api/ps') return json({ models: [{ name: 'hearth', model: 'hearth', size: 0, digest: '', context_length: 131072 }] });
    if (p === '/api/show') return json({ details: {}, model_info: { 'general.basename': 'hearth', 'general.context_length': 131072 }, capabilities: ['completion', 'tools', 'thinking', 'vision'] });
    if (p !== '/api/chat') { res.writeHead(404); res.end('{}'); return; }
    const body = JSON.parse(b || '{}');
    const side = /asked with \/btw/.test(String(body.messages?.[0]?.content ?? ''));
    seen.push({ model: body.model, side, job: req.headers['x-hearth-job'] ?? null });
    const serves = side ? 'bonsai-2:4b' : 'bonsai-2.5:27b';
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'x-hearth-model': serves, 'x-hearth-door': 'poseidon-seats' });
    await Bun.sleep(side ? sideMs : mainMs);
    res.write(`${JSON.stringify({ model: serves, message: { role: 'assistant', content: side ? 'I am telling you a story.' : 'Once upon a time. The end.' }, done: false })}\n`);
    res.end(`${JSON.stringify({ model: serves, message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 6 })}\n`);
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok({ base: `http://127.0.0.1:${s.address().port}/door`, seen, close: () => new Promise((d) => { s.closeAllConnections?.(); s.close(d); }) })));
}

test('on hearth, mid-reply: what it is doing shows at once, then one side call answers on the 4b, named', async () => {
  const { cwd, env, base } = setup();
  const d = await hearthDoor();
  const r0 = { source: 'hearth', kind: 'openai', connect: 'http', address: `${d.base}/v1`, port: null, model: 'hearth', context: 0, key: false, keyEnd: '', keyId: 'hearth' };
  writeFileSync(join(base, 'home', 'settings.json'), JSON.stringify({ remote: { ...r0, use: true }, remotes: { hearth: r0 } }));
  const r = await runInPty({ cwd, env: { ...env, ...NO_ENV_KEYS }, args: ['--no-flows'], timeoutMs: 70_000, steps: [
    { wait: ON_REMOTE, ms: 25_000 }, { wait: '? for shortcuts' }, { sleep: 300 },
    { type: 'tell me a story' }, { key: 'enter' }, { wait: 'esc to interrupt' }, { sleep: 1200 },
    { type: '/btw what are you doing?' }, { key: 'enter' },
    { wait: "Asking hearth's 4b", ms: 10_000 }, { sleep: 150 }, { snapshot: 'status' },
    { wait: 'I am telling you a story.', ms: 20_000 }, { wait: "answered by hearth's 4b" }, { sleep: 200 }, { snapshot: 'answered' },
    { key: 'esc' }, { sleep: 300 }, { key: 'esc' }, { sleep: 500 },
    ...quit,
  ] });
  await d.close();
  expect(r.snapshots.status).toContain('Working on: "tell me a story"');
  expect(r.snapshots.status).not.toContain('not ready on the service');
  expect(r.snapshots.answered).toMatch(/answered by hearth's 4b · c to copy · f to send to main · Esc to close/);
  // one side call, the 4b first, then the 9b, then the conversation's own model (16 Dec 2026), as a side job; never the old try of hearth-2b
  expect(d.seen.filter((x) => x.side)).toEqual([{ model: 'hearth-4b,hearth-9b,hearth', side: true, job: 'side' }]);
  expect(r.code).toBe(0);
}, 100_000);
