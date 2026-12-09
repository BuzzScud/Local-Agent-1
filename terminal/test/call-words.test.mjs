// The call the model is writing, read as it comes, and who answers (4 Dec 2026, the owner's picks for the window: the
// words as the model writes them in a card, the details at the chat box, and "ensure the model is always shown as what
// is connected"). call-words.mjs reads a tool call's JSON before it is whole; the bridge sends its words, this step's
// tokens and first word, what is new to read, and the model that answered with its server.
import { test, expect } from 'bun:test';
import net from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { partialStrings, callWords, lastLines, KEEP_LINES } from '../src/window/call-words.mjs';
import { makeBridge } from '../src/window/bridge.mjs';

test('a call cut anywhere: the string fields written so far, the last one up to where it stops', () => {
  const whole = JSON.stringify({ path: 'src/cart.mjs', old_text: 'const a = 1;\nconst b = "two";', new_text: 'const a = 2;\t// é \\ done', replace_all: false, line: 12 });
  // every cut of the whole text reads without throwing, and each field it has is a start of the real one
  const real = JSON.parse(whole);
  for (let i = 0; i <= whole.length; i++) {
    const got = partialStrings(whole.slice(0, i));
    for (const [k, v] of Object.entries(got)) expect(real[k].startsWith(v)).toBe(true);
  }
  expect(partialStrings(whole)).toEqual({ path: 'src/cart.mjs', old_text: real.old_text, new_text: real.new_text });
  // cut inside an escape: the escape is left out, never half read
  const cut = whole.slice(0, whole.indexOf('\\"two') + 1);
  expect(partialStrings(cut).old_text).toBe('const a = 1;\nconst b = ');
  // other values (numbers, lists, objects with strings in them) are passed over
  expect(partialStrings('{"n": 3, "list": ["a", "}"], "o": {"x": "{"}, "command": "bun te')).toEqual({ command: 'bun te' });
  expect(partialStrings('')).toEqual({});
  expect(partialStrings('{"pa')).toEqual({});
});

test('what the card shows of it: an edit\'s old and new lines, a file with its count, a command; each by its last lines', () => {
  const edit = callWords('Edit', '{"path": "models/runtime/remote.mjs", "old_text": "  return res;", "new_text": "  for (let attempt = 1; ; attempt++) {\\n    const res = await fetch(url');
  expect(edit).toEqual({ kind: 'edit', name: 'Edit', path: 'models/runtime/remote.mjs', pathDone: true, old: { lines: 1, text: '  return res;' }, new: { lines: 2, text: '  for (let attempt = 1; ; attempt++) {\n    const res = await fetch(url' } });
  // Claude Code's names for the same fields
  expect(callWords('Edit', '{"file_path": "a.mjs", "old_string": "x", "new_string": "y"}')).toMatchObject({ kind: 'edit', path: 'a.mjs', old: { text: 'x' }, new: { text: 'y' } });
  const file = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n');
  const write = callWords('Write', JSON.stringify({ path: 'test/door.test.mjs', content: file }));
  expect(write.kind).toBe('write');
  expect(write.text.lines).toBe(40);
  expect(write.text.text.split('\n')).toEqual(Array.from({ length: KEEP_LINES }, (_, i) => `line ${40 - KEEP_LINES + i + 1}`));
  expect(callWords('Bash', '{"command": "bun run test ./terminal/test/door')).toEqual({ kind: 'command', name: 'Bash', path: null, pathDone: false, text: { lines: 1, text: 'bun run test ./terminal/test/door' } });
  expect(callWords('Read', '{"path": "README.md"')).toEqual({ kind: 'other', name: 'Read', path: 'README.md', pathDone: true });
  // a very long line is cut from its start, so its newest characters stay
  expect(lastLines('x'.repeat(9000), 14, 4000).text.length).toBe(4000);
  expect(lastLines(null)).toBe(null);
});

test('the bridge sends the call\'s words, this step\'s tokens and first word, what is new to read, and who answered while that model is in use', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'call-words-'));
  const path = join(dir, 'b.sock');
  const lines = [];
  const srv = net.createServer((s) => { let buf = ''; s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } }); });
  await new Promise((r) => srv.listen(path, r));
  const bridge = makeBridge(path, 'k');
  const self = {};
  const app = { items: [], input: { value: '', cursor: 0 }, mode: 'auto', modelName: 'hearth', width: 100, columns: 100, rows: 30, stepsView: { steps: 'grouped', open: new Set() } };
  const next = async (a) => { const n = lines.length; bridge.publish(a, self); const got = () => lines.slice(n).find((l) => l.t === 'state'); for (let i = 0; i < 80 && !got(); i++) await Bun.sleep(25); return got(); };
  try {
    const served = { model: 'hearth 3.0', door: 'poseidon', at: 1 };
    const live = { phase: 'working', turnStart: 1, stepStart: 1000, firstTokenAt: 1700, tokens: 418, streamTokens: 95, readTok: 5100, served, writing: { name: 'Edit', args: '{"path": "models/runtime/remote.mjs", "old_text": "a", "new_text": "b\\nc', tokens: 20 } };
    let s = await next({ ...app, live });
    expect(s.live).toMatchObject({ stepTokens: 95, firstTokenAt: 1700, readTok: 5100, writing: { path: 'models/runtime/remote.mjs', name: 'Edit', tokens: 20, words: { kind: 'edit', old: { text: 'a' }, new: { lines: 2, text: 'b\nc' } } } });
    expect(s.served).toEqual(served);
    // the reply over (the live state idle): still the model that answered, while it is the one asked for
    s = await next({ ...app, live: { phase: 'idle' } });
    expect(s.served).toEqual(served);
    // another model picked (/model, /remote): not said any more
    s = await next({ ...app, modelName: 'claude-opus-5-5', live: { phase: 'idle' } });
    expect(s.served).toBe(null);
  } finally { bridge.close(); srv.close(); }
});

// hearth's door, its server sending what is new of a call's arguments as they are written (`hearth_call` {index, name, more} on
// its lines: the seats gateway, version 18, hearth PR #2035): each piece is a preview (onWriting), never a call; the call itself still comes whole, once.
// The door's headers name who answers (onServed) before the first word.
test('on hearth: a call\'s pieces as it is written go to onWriting, the whole call is the one call, and the door says who answers at once', async () => {
  const { streamChat } = await import('../src/agent/client.mjs');
  const { setEndpoint, dropEndpoint } = await import('../../models/index.mjs');
  const args = JSON.stringify({ path: 'src/cart.mjs', old_text: 'Math.floor', new_text: 'Math.round' });
  const line = (o) => JSON.stringify({ model: 'hearth 3.0', created_at: '2026-12-04T20:00:00Z', done: false, message: { role: 'assistant', content: '' }, ...o }) + '\n';
  const body = [
    line({ message: { role: 'assistant', content: 'Fixing it.' } }),
    line({ hearth_call: { index: 0, name: 'Edit', more: args.slice(0, 20) } }),
    line({ hearth_call: { index: 0, name: 'Edit', more: args.slice(20, 62) } }),
    line({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'Edit', arguments: JSON.parse(args) } }] } }),
    JSON.stringify({ model: 'hearth 3.0', done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 30 }) + '\n',
  ].join('');
  const svc = Bun.serve({ port: 0, fetch: () => new Response(body, { headers: { 'content-type': 'application/x-ndjson', 'x-hearth-model': 'hearth 3.0', 'x-hearth-door': 'poseidon' } }) });
  const url = `http://127.0.0.1:${svc.port}`;
  setEndpoint(url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'hearth', numCtx: 65536, free: true });
  try {
    const seen = [], wrote = [], served = [];
    for await (const ev of streamChat({ url, conversation: 'c1', messages: [{ role: 'user', content: 'fix it' }], tools: [], onWriting: (c) => wrote.push(c), onServed: (s) => served.push({ ...s, before: seen.length }) })) seen.push(ev);
    expect(served).toEqual([{ model: 'hearth 3.0', door: 'poseidon', before: 0 }]);
    expect(wrote).toEqual([{ name: 'Edit', args: args.slice(0, 20) }, { name: 'Edit', args: args.slice(0, 62) }]);
    expect(seen.filter((e) => e.type === 'tool')).toEqual([expect.objectContaining({ name: 'Edit', args })]);
    expect(seen.filter((e) => e.type === 'text').map((e) => e.text).join('')).toBe('Fixing it.');
    // the pieces read as the card shows them
    expect(callWords(wrote[1].name, wrote[1].args)).toMatchObject({ kind: 'edit', path: 'src/cart.mjs', old: { text: 'Math.floor' }, new: { text: 'Mat' } });
  } finally { dropEndpoint(url); svc.stop(); }
});

// 9 Dec 2026 (hearth's doormove.mjs): hearth's door moved the reply to a faster server mid-answer; its line says where, once, and
// the words go on as one answer.
test("a reply hearth moved to a faster server mid-answer: the server it is on now is said once, and the words go on", async () => {
  const { streamChat } = await import('../src/agent/client.mjs');
  const { setEndpoint, dropEndpoint } = await import('../../models/index.mjs');
  const line = (o) => JSON.stringify({ model: 'hearth 3.0', done: false, ...o }) + '\n';
  const moving = { from: 'poseidon-seats', to: 'oceanus-seats', name: 'Oceanus-seats' };
  const body = [
    line({ message: { role: 'assistant', content: 'The fix ' } }),
    line({ message: { role: 'assistant', content: '' }, hearth: { moving } }),
    line({ message: { role: 'assistant', content: '' }, hearth: { moving } }),
    line({ message: { role: 'assistant', content: 'is here.' } }),
    JSON.stringify({ model: 'hearth 3.0', done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 3 }) + '\n',
  ].join('');
  const svc = Bun.serve({ port: 0, fetch: () => new Response(body, { headers: { 'content-type': 'application/x-ndjson', 'x-hearth-model': 'hearth 3.0', 'x-hearth-door': 'poseidon-seats' } }) });
  const url = `http://127.0.0.1:${svc.port}`;
  setEndpoint(url, { remote: true, kind: 'openai', ollama: true, hearth: true, model: 'hearth', numCtx: 65536, free: true });
  try {
    const seen = [], served = [];
    for await (const ev of streamChat({ url, conversation: 'c1', messages: [{ role: 'user', content: 'fix it' }], tools: [], onServed: (s) => served.push(s) })) seen.push(ev);
    expect(served).toEqual([{ model: 'hearth 3.0', door: 'poseidon-seats' }, { model: 'hearth 3.0', door: 'oceanus-seats', moved: moving }]);
    expect(seen.filter((e) => e.type === 'text').map((e) => e.text).join('')).toBe('The fix is here.');
  } finally { dropEndpoint(url); svc.stop(); }
});

// 5 Dec 2026 (the owner's screenshot): the window's editor opened "termin", "workbench-" and "window-workbench.test" as the model
// typed them, each a tab saying "is not there". A path is whole only once its closing quote has come.
test('a path is whole only once its closing quote has come, under every name a tool gives it', () => {
  for (const [args, path, whole] of [
    ['{"path": "termin', 'termin', false],
    ['{"path": "terminal/test/window-workbench.test', 'terminal/test/window-workbench.test', false],
    ['{"path": "terminal/test/window-workbench.test.mjs"', 'terminal/test/window-workbench.test.mjs', true],
    ['{"file_path": "a.mjs", "old_string": "x', 'a.mjs', true],
    ['{"filePath": "src/wo', 'src/wo', false],
    ['{"content": "hello', null, false],
  ]) {
    const w = callWords('Write', args);
    expect([w.path, w.pathDone]).toEqual([path, whole]);
  }
  const open = new Set();
  expect(partialStrings('{"path": "a.mjs", "content": "hi', open)).toEqual({ path: 'a.mjs', content: 'hi' });
  expect([...open]).toEqual(['content']);
});
