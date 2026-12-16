// /btw on hearth (13 Dec 2026, the owner: "when i type btw … it doesnt work anymore", then "it spins, never answers"; picks:
// the Bonsai 2 4b in seats on hearth, the full fix, "Status now, answer later"). Before, a side question there went the
// Ollama way: hearth-2b (gone since 10 Dec) was tried for 8 s, in fact on the 27b, thrown away and asked again, and the
// panel never said hearth's line was full. Now: one call, a side job, to the 4b else the 27b; the door's waiting line
// shown; who answered named; and what Agentic Coder is doing shown at once, with no model.
import { test, expect, afterAll } from 'bun:test';
import { createServer } from 'node:http';

const { setEndpoint, dropEndpoint, HEARTH_BTW, HEARTH_BTW_CTX } = await import('../../models/index.mjs');
const { askAside, statusNow, hearthWho, HEARTH_SIDE_COPY } = await import('../src/agent/btw.mjs');

// hearth's door as it is on live: the sizes listed, the 4b in seats. waitFirst: a line saying why it waits, first.
function door({ waitFirst = false, serves = 'bonsai-2:4b' } = {}) {
  const seen = [];
  const s = createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    if (req.url.replace(/^\/door/, '') !== '/api/chat') { res.writeHead(404); res.end('{}'); return; }
    const body = JSON.parse(b || '{}');
    seen.push({ body, job: req.headers['x-hearth-job'] ?? null });
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'x-hearth-model': serves, 'x-hearth-door': 'poseidon-seats' });
    if (waitFirst) res.write(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: false, hearth: { waiting: 'every seat is answering', ahead: 1 } })}\n`);
    res.write(`${JSON.stringify({ model: serves, message: { role: 'assistant', content: 'I am running the tests.' }, done: false })}\n`);
    res.end(`${JSON.stringify({ model: serves, message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 6 })}\n`);
  });
  return new Promise((ok) => s.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/door`, seen, close: () => new Promise((d) => { s.closeAllConnections?.(); s.close(d); }) })));
}
const open = [];
afterAll(async () => { for (const d of open) { dropEndpoint(d.url); await d.close(); } });
const onHearth = (url) => setEndpoint(url, { remote: true, kind: 'openai', ollama: true, hearth: true, hearthSizes: ['hearth-2b', 'hearth-4b', 'hearth-9b'], model: 'hearth', numCtx: 131072, thinks: true, tools: true, label: 'hearth' });

// A long conversation, so the copy has to be cut.
const long = Array.from({ length: 60 }, (_, i) => [
  { role: 'assistant', content: `Step ${i}: reading the shop.`, tool_calls: [{ function: { name: 'Read', arguments: JSON.stringify({ path: `src/part${i}.mjs` }) } }] },
  { role: 'tool', content: 'x'.repeat(1200) },
]).flat();
const agentOn = (url, more = {}) => ({
  url, model: { id: 'remote', name: 'hearth', sampling: {} }, ctx: 131072, ctxUsed: 90_000, busy: true, thinking: true, todos: [],
  messages: [{ role: 'system', content: 'S' }, { role: 'user', content: 'fix the shipping test' }, ...long],
  ...more,
});
const remote = { kind: 'openai', ollama: true, main: 'hearth', mainName: 'hearth', models: [], picked: null, memo: {} };

test('on hearth: one call, a side job, to the 4b else the 9b (16 Dec 2026: never the 27b), no thinking, at the 4b seat\'s window, a short copy; who answered named', async () => {
  const d = await door(); open.push(d); onHearth(d.url);
  const notes = [];
  const r = await askAside({ agent: agentOn(d.url), question: 'what are you doing?', remote, onNote: (t) => notes.push(t) });
  expect(r).toMatchObject({ text: 'I am running the tests.', who: "hearth's 4b" });
  expect(d.seen).toHaveLength(1);
  const [{ body, job }] = d.seen;
  expect(body.model).toBe(`${HEARTH_BTW},hearth`); // the 9b, else the conversation's own model (16 Dec 2026: the 4b is gone)
  expect(HEARTH_BTW).toBe('hearth-9b');
  expect(job).toBe('side');
  expect(body.think).toBe(false);
  expect(body.options.num_ctx).toBe(HEARTH_BTW_CTX);
  expect(body.keep_alive).toBeUndefined();
  // the copy is cut to HEARTH_SIDE_COPY tokens (3.6 characters a token), the newest parts kept
  const chars = body.messages.reduce((n, m) => n + m.content.length, 0);
  expect(chars / 3.6).toBeLessThanOrEqual(HEARTH_SIDE_COPY);
  expect(body.messages.at(-1).content).toContain('src/part59.mjs');
  expect(body.messages.at(-1).content).not.toContain('src/part0.mjs');
  // said once, never the old try of a lowest model
  expect(notes).toEqual(["Asking hearth's 4b…"]);
});

test('on hearth: the door\'s waiting line is said while no answer has come, and the 27b answering is "hearth"', async () => {
  const d = await door({ waitFirst: true, serves: 'bonsai-2.5:27b' }); open.push(d); onHearth(d.url);
  const notes = [];
  const r = await askAside({ agent: agentOn(d.url), question: 'eta?', remote, onNote: (t) => notes.push(t) });
  expect(r.who).toBe('hearth');
  expect(notes).toEqual(["Asking hearth's 4b…", 'Waiting for a free seat on hearth · 1 ahead: every seat is answering']);
  expect(d.seen).toHaveLength(1);
});

test('who answered on hearth, by the model its door names', () => {
  expect(hearthWho('bonsai-2:4b')).toBe("hearth's 4b");
  expect(hearthWho('bonsai-2:4b-q2_0')).toBe("hearth's 4b");
  expect(hearthWho('bonsai-2.5:27b')).toBe('hearth');
  expect(hearthWho(undefined)).toBe('hearth');
});

test('the status shown at once: the request, how long, what it does now, its last steps and its to-do list; idle says so', () => {
  const messages = [
    { role: 'system', content: 'S' },
    { role: 'user', content: 'finish the Command Center build' },
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'Read', arguments: '{"path":"src/a.mjs"}' } }, { function: { name: 'Edit', arguments: '{"path":"src/b.mjs"}' } }] },
    { role: 'tool', content: 'ok' },
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'Bash', arguments: '{"command":"bun test"}' } }] },
  ];
  const now = 1_000_000;
  const busy = statusNow({ busy: true, live: { phase: 'working', turnStart: now - 95_000, running: { label: 'Bash', arg: 'bun test' } }, messages, now,
    todos: [{ status: 'done', text: 'read' }, { status: 'in_progress', text: 'run the tests' }, { status: 'pending', text: 'commit' }] });
  expect(busy).toEqual([
    'Working on: "finish the Command Center build" · 1m 35s',
    'Now: running Bash(bun test)',
    'Last steps (3 so far): Read(src/a.mjs) → Edit(src/b.mjs) → Bash(bun test)',
    'To-do: 1 of 3 done · doing: run the tests',
  ]);
  expect(statusNow({ busy: false, messages, now })).toEqual(['Idle: waiting for your next message.', 'Last request: "finish the Command Center build"']);
  expect(statusNow({ busy: false, messages: [], now })).toEqual(['Idle: waiting for your next message.']);
});
