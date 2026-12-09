// The question box that "looks frozen" (9 Dec 2026, the owner: after a while away, a click on hearth's question did
// nothing). Four ways it could: the app's link to the window closed for good (bridge.mjs), a click lost while the window
// reconnected (ui.html, window-page.test.mjs), a click counted from an old screen (app-ask.mjs askClick), and a second
// question taking the first one's place (app-agent.mjs askLineOf).
import { test, expect } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { makeBridge } from '../src/window/bridge.mjs';
import { askState, askKey, askClick } from '../src/app/app-ask.mjs';
import { askLineOf } from '../src/app/app-agent.mjs';
import { pickerKeysPart } from '../src/app/keys-pickers.mjs';
import { askedQuestions } from '../src/agent/questions.mjs';

const wait = async (ok, ms = 3000) => { for (let t = 0; t < ms && !ok(); t += 25) await Bun.sleep(25); return ok(); };

test("the app's link to the window comes back by itself, with the whole screen again and the window's clicks heard", async () => {
  process.env.AGENTIC_WINDOW_REDIAL_MS = '50';
  const path = join(mkdtempSync(join(tmpdir(), 'frozen-box-')), 'b.sock');
  const conns = [];
  const srv = net.createServer((s) => { const c = { s, lines: [] }; conns.push(c); let buf = ''; s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { c.lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } }); });
  await new Promise((r) => srv.listen(path, r));
  const bridge = makeBridge(path, 'k');
  const picked = [];
  const self = { permPick: (m) => picked.push(m), toggleGroup: () => {} };
  const app = { items: [{ key: 'u1', type: 'user', text: 'hi', cards: [] }], live: { phase: 'idle' }, input: { value: '', cursor: 0 }, mode: 'auto', width: 100, columns: 100, rows: 30, stepsView: { steps: 'grouped', open: new Set() } };
  bridge.publish(app, self);
  expect(await wait(() => conns[0]?.lines.length >= 2)).toBe(true);
  expect(conns[0].lines[1].items).toHaveProperty('u1');
  // the window server drops the link (its end, a restart): before, the app never dialled again and every redraw waited for ever
  conns[0].s.destroy();
  await Bun.sleep(30);
  bridge.publish({ ...app, input: { value: 'typed while down', cursor: 16 } }, self);
  expect(await wait(() => conns[1]?.lines.length >= 2)).toBe(true);
  expect(conns[1].lines[0]).toEqual({ t: 'hi', key: 'k' });
  const st = conns[1].lines.find((l) => l.t === 'state');
  // the whole screen, not only what changed since the last state the old link carried
  expect(st.items).toHaveProperty('u1');
  expect(st.order).toEqual(['u1']);
  expect(st.input.value).toBe('typed while down');
  expect(bridge.open).toBe(true);
  // a click from the window on the new link reaches the question
  conns[1].s.write(`${JSON.stringify({ t: 'act', do: 'pick', id: 'q1', at: 0, row: 1 })}\n`);
  expect(await wait(() => picked.length === 1)).toBe(true);
  expect(picked[0]).toMatchObject({ id: 'q1', at: 0, row: 1 });
  bridge.close();
  srv.close();
  delete process.env.AGENTIC_WINDOW_REDIAL_MS;
});

const twoQuestions = () => {
  const questions = askedQuestions({ question: 'Which repo?', options: ['Local-Agent-1', 'hearth-agent'], more: [{ header: 'Parts', question: 'Which parts?', options: ['Tests', 'Docs'], several: true }] });
  return { name: 'Ask', id: 'q1', args: { questions } };
};

test('a click picks the row clicked whatever row the box was on, ticks a question you tick, and only goes to the row you type into', () => {
  const req = twoQuestions();
  let box = askState(req);
  box = askKey(req, box, '', { downArrow: true }).box; // the keyboard left it on row 1 (the window may not know)
  // the first question, row 0: answered, and on to the second
  let r = askClick(req, box, { at: 0, row: 0 });
  expect(r.box.tabs[0].answer).toBe('Local-Agent-1');
  expect(r.box.at).toBe(1);
  // the second may have several: a click ticks
  r = askClick(req, r.box, { at: 1, row: 1 });
  expect(r.box.tabs[1].ticked).toEqual([1]);
  expect(r.done).toBeUndefined();
  // the row you type into is only gone to
  const typeRow = r.box.tabs[1].options.length - 1;
  const t = askClick(req, r.box, { at: 1, row: typeRow });
  expect(t.box.tabs[1].selected).toBe(typeRow);
  expect(t.done).toBeUndefined();
  // a row that is not there does nothing
  expect(askClick(req, r.box, { at: 1, row: 9 }).box).toBe(r.box);
  // one question: the click is the answer
  const one = { name: 'Ask', id: 'q2', args: { question: 'Go on?', options: ['Yes', 'No'] } };
  expect(askClick(one, askState(one), { at: 0, row: 1 }).done).toEqual({ choice: 'answer', text: 'No' });
});

test('a second question waits for the first instead of taking its place; esc or the turn ending says no to the ones waiting', () => {
  const shown = [];
  const line = askLineOf((p) => shown.push(p));
  const got = [];
  const entry = (name) => { const e = { req: { name } }; e.resolve = (a) => { if (line.open === e) line.open = null; got.push([name, a.choice]); line.next(); }; return e; };
  const a = entry('Ask'), b = entry('Bash'), c = entry('McpProject');
  line.push(a);
  line.push(b);
  expect(shown.map((p) => p.req.name)).toEqual(['Ask']); // before: Bash's question took the box, and Ask's never came back
  a.resolve({ choice: 'answer' });
  expect(shown.map((p) => p.req.name)).toEqual(['Ask', 'Bash']);
  line.push(c);
  line.drop();
  expect(got).toEqual([['Ask', 'answer'], ['McpProject', 'no']]);
  line.cleared();
  expect(line.open).toBeNull();
  const d = entry('Ask');
  line.push(d);
  expect(shown.at(-1)).toBe(d);
});

test("the window's click answers the question open now, and a click drawn for another question does nothing", () => {
  const req = { name: 'Ask', id: 'q2', args: { question: 'Go on?', options: ['Yes', 'No'] } };
  const said = [];
  const cur = { perm: { req, ask: askState(req), options: [], selected: 0, resolve: (a) => said.push(a) } };
  const self = { S: { current: cur }, setPerm: (p) => { cur.perm = p; }, flash: () => {}, setPlaceholder: () => {}, interrupt: () => {} };
  const { permPick } = pickerKeysPart(self);
  expect(permPick({ id: 'old', at: 0, row: 0 })).toBe(false);
  expect(said).toEqual([]);
  expect(permPick({ id: 'q2', at: 0, row: 0 })).toBe(true);
  expect(said).toEqual([{ choice: 'answer', text: 'Yes' }]);
  expect(cur.perm).toBeNull();
  // a permission's choices: the row clicked, as its number key
  const bash = { name: 'Bash', id: 'b1', args: { command: 'ls' } };
  cur.perm = { req: bash, options: [{ label: 'Yes', choice: 'yes' }, { label: 'No', choice: 'no' }], selected: 0, resolve: (a) => said.push(a) };
  expect(permPick({ id: 'b1', row: 1 })).toBe(true);
  expect(said.at(-1)).toEqual({ choice: 'no' });
});
