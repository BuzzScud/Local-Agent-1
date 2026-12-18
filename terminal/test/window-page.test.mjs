// The window's page in a real browser (15 Oct 2026, the window audit, docs/private/window-audit-2026-10-15/): the real
// page (src/window/ui.html) from the real window server (server.mjs), a stand-in app behind it, and a headless Chrome
// clicked and typed into over the DevTools protocol. What the audit found broken: the search box typed backwards (made
// anew at each letter, its caret at the start), rows that looked clickable did nothing, and every redraw rebuilt the
// whole conversation (17 ms on 1,050 items while an answer streamed, and a selection in an earlier answer was lost).
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runWindow } from '../src/window/server.mjs';
import { meterOf, modelNowOf, effortWords, askBoxOf } from '../src/window/bridge.mjs';
import { askState, askKey } from '../src/app/app-ask.mjs';
import { askedQuestions } from '../src/agent/questions.mjs';
import { viewItem, heldView, stepView } from '../src/window/view.mjs';
import { printedOf } from '../src/app/screen.jsx';
import { knownOf } from '../src/app/start.jsx';
import { saveSession } from '../src/app/store.mjs';
import { findChrome } from '../src/flows/layoutcheck.mjs';
import { needs } from './needs.mjs';

// The stand-in app: says the state in AUDIT_STATE whenever that file changes, and writes down every key typed into its
// terminal and every action the window sends it.
const STAND_IN = `
import net from 'node:net';
import { readFileSync, appendFileSync, statSync } from 'node:fs';
const note = (m) => appendFileSync(process.env.AUDIT_LOG, JSON.stringify(m) + '\\n');
const s = net.connect(process.env.AGENTIC_WINDOW_SOCK);
let seen = 0, inbox = '';
const say = () => { try { const at = statSync(process.env.AUDIT_STATE).mtimeMs; if (at === seen) return; seen = at; s.write(JSON.stringify({ t: 'state', now: Date.now(), ...JSON.parse(readFileSync(process.env.AUDIT_STATE, 'utf8')) }) + '\\n'); } catch {} };
s.on('connect', () => { s.write(JSON.stringify({ t: 'hi', key: process.env.AGENTIC_WINDOW_KEY }) + '\\n'); say(); setInterval(say, 30); });
s.on('data', (d) => { inbox += d; let i; while ((i = inbox.indexOf('\\n')) >= 0) { const l = inbox.slice(0, i); inbox = inbox.slice(i + 1); try { note({ from: 'socket', ...JSON.parse(l) }); } catch {} } });
process.stdin.setRawMode?.(true);
process.stdin.on('data', (d) => note({ from: 'keys', data: String(d) }));
`;

async function openPage() {
  const folder = mkdtempSync(join(tmpdir(), 'window-page-'));
  const log = join(folder, 'got.jsonl'), stateFile = join(folder, 'state.json'), standIn = join(folder, 'stand-in.mjs');
  writeFileSync(log, '');
  writeFileSync(standIn, STAND_IN);
  saveSession(folder, 'conv-tax', { title: 'Fix the tax rounding in checkout', messages: [{ role: 'user', content: 'a' }] });
  saveSession(folder, 'conv-docs', { title: 'Write the README install steps', messages: [{ role: 'user', content: 'a' }] });
  let n = 0;
  const say = async (st) => { writeFileSync(stateFile, JSON.stringify({ ...st, n: ++n })); await Bun.sleep(150); };
  let url = null;
  // Another window asked for (+ New, ⌘N, a chat's ↗) is written down here, never opened.
  const opened = [];
  const done = runWindow({ folder, open: false, command: [process.execPath, standIn], env: { ...process.env, AUDIT_LOG: log, AUDIT_STATE: stateFile }, onUrl: (u) => { url = u; }, say: () => {}, another: (at, more) => opened.push([at, more]) });
  for (let i = 0; i < 200 && !url; i++) await Bun.sleep(25);
  // The graphics chip in the browser's own process: a sandboxed run has no GPU process of its own.
  const chrome = Bun.spawn([findChrome(), '--headless', '--no-sandbox', '--disable-gpu', '--use-gl=swiftshader', '--in-process-gpu', '--single-process', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'window-page-chrome-'))}`, '--remote-debugging-port=0', 'about:blank'], { stderr: 'pipe', stdout: 'ignore' });
  let devtools = null;
  const reader = chrome.stderr.getReader();
  for (let text = ''; !devtools;) { const { value, done: end } = await reader.read(); if (end) break; text += new TextDecoder().decode(value); devtools = /DevTools listening on (ws:\S+)/.exec(text)?.[1] ?? null; }
  const ws = new WebSocket(devtools);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description); };
  const call = (method, params = {}, sessionId) => new Promise((ok, bad) => { const id = ++seq; waiting.set(id, (m) => (m.error ? bad(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const on = (m, p) => call(m, p, sessionId);
  await on('Runtime.enable');
  await on('Emulation.setDeviceMetricsOverride', { width: 1340, height: 860, deviceScaleFactor: 1, mobile: false });
  await on('Page.navigate', { url });
  const js = async (expression) => (await on('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  for (let i = 0; i < 80 && !(await js(`Boolean(document.getElementById('tb'))`)); i++) await Bun.sleep(50);
  const click = async (sel, nth = 0) => {
    const at = await js(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${nth}]; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!at) throw new Error(`nothing at ${sel}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await on('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await Bun.sleep(250);
  };
  const type = async (text) => { for (const ch of text) { await on('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch }); await on('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); } await Bun.sleep(200); };
  const press = async (key, code, shift = false) => { for (const t of ['rawKeyDown', 'keyUp']) await on('Input.dispatchKeyEvent', { type: t, key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 }); await Bun.sleep(150); };
  const got = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const close = async () => { ws.close(); chrome.kill(); writeFileSync(stateFile, '{}'); process.emit('SIGTERM'); await done; };
  return { say, js, click, type, press, on, got, errors, close, folder, opened };
}

const items = {
  u1: { t: 'user', key: 'u1', text: 'why does checkout round 19.995 down?', cards: [] },
  a1: { t: 'text', key: 'a1', text: 'It rounds with **Math.floor**, so 19.995 becomes 19.99.' },
  d1: { t: 'done', key: 'd1', past: 'Worked', secs: 41, at: 0, usd: 0, steps: 2 },
};
const base = { order: Object.keys(items), items, mode: 'ask', modelName: 'Stand-in', cwdShort: '~/project', input: { value: '', cursor: 0 }, placeholder: 'Ask anything', live: { phase: 'idle' }, files: [{ name: 'cart.mjs', add: 3, del: 1 }], todos: [{ text: 'Fix roundCents', status: 'in_progress' }], stats: {} };

test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the search box types in order and finds; a row that looks clickable does something; a streamed answer keeps the rest of the conversation as it was', async () => {
  const p = await openPage();
  try {
    await p.say(base);
    // Search (⌘K's palette since 11 Dec 2026): "tax" stays "tax" and finds the one conversation; a click on it opens it.
    await p.click('[data-act="find"]');
    await p.type('tax');
    expect(await p.js(`document.getElementById('fq').value`)).toBe('tax');
    expect(await p.js(`[...document.querySelectorAll('.pal [data-resume]')].map((e) => e.dataset.resume)`)).toEqual(['conv-tax']);
    await p.click('.pal [data-resume]');
    expect(await p.js(`Boolean(document.getElementById('palscrim'))`)).toBe(false);
    expect(p.got().filter((m) => m.from === 'socket')).toContainEqual({ from: 'socket', t: 'act', do: 'resume', id: 'conv-tax' });
    // The side bar: every row with a hand opens something; the files and to-dos are lists to read.
    await p.click('[data-act="side"]');
    for (let i = 0; i < 40 && (await p.js(`document.querySelectorAll('#side [data-resume]').length`)) < 2; i++) await Bun.sleep(50);
    const rows = await p.js(`[...document.querySelectorAll('#side .row')].map((e) => ({ t: e.textContent.slice(0, 30), hand: getComputedStyle(e).cursor === 'pointer', does: Boolean(e.dataset.resume || e.dataset.act) }))`);
    expect(rows.map((r) => r.t)).toEqual(['Write the README install steps', 'Fix the tax rounding in checko', '✎ cart.mjs+3 −1', '◐Fix roundCents']);
    expect(rows.filter((r) => r.hand !== r.does)).toEqual([]);
    // More than one chat at a time (19 Nov 2026): a chat's ↗ opens it in a window of its own, this one keeps its own
    // (no resume here), and the side bar closes; + New opens a new chat in another window, not /clear here.
    const resumesBefore = p.got().filter((m) => m.do === 'resume').length;
    await p.click('#side [data-newwin]', 1);
    for (let i = 0; i < 40 && !p.opened.length; i++) await Bun.sleep(50);
    expect(p.opened).toEqual([[p.folder, ['--resume', 'conv-tax']]]);
    expect(p.got().filter((m) => m.do === 'resume').length).toBe(resumesBefore);
    expect(await p.js(`document.getElementById('side').classList.contains('open')`)).toBe(false);
    await p.click('[data-act="find"]');
    await p.click('.pal [data-act="newwin"]');
    for (let i = 0; i < 40 && p.opened.length < 2; i++) await Bun.sleep(50);
    expect(p.opened[1]).toEqual([p.folder, []]);
    expect(p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('')).not.toContain('/clear');
    // A streamed answer: the earlier items keep their elements (and a selection in them); the new words come in.
    await p.js(`(() => { window.__first = document.querySelector('.reply'); const r = document.createRange(); r.selectNodeContents(window.__first); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
    for (const text of ['The', 'The rounding', 'The rounding happens in roundCents.']) await p.say({ ...base, items: {}, live: { phase: 'working', turnStart: Date.now(), tokens: 3, text } });
    expect(await p.js(`document.querySelector('.reply') === window.__first && String(getSelection()).includes('Math.floor')`)).toBe(true);
    expect(await p.js(`document.querySelector('.ch7.live .tail7').textContent`)).toContain('The rounding happens in roundCents.');
    // The answer done: it comes as an item, the part under way goes.
    await p.say({ ...base, order: [...base.order, 'a2'], items: { a2: { t: 'text', key: 'a2', text: 'The rounding happens in roundCents.' } } });
    expect(await p.js(`[document.querySelectorAll('#items .reply').length, document.querySelectorAll('.ch7.live').length, document.getElementById('live').textContent]`)).toEqual([2, 0, '']);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);
// Another session, another tab (17 Dec 2026, the owner: "when i go to the other session, i see this and have to jump to
// the convo"): shown another tab whose conversation is already loaded, the page kept the old scroll — mid-conversation,
// with "Jump to the latest" to press. Now a conversation shown opens at its latest.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: switching to another tab, or back, opens the conversation at its latest', async () => {
  const p = await openPage();
  try {
    // A long conversation: its top is far from its bottom.
    const many = {}, order = [];
    for (let i = 0; i < 30; i++) {
      order.push('u' + i, 'a' + i);
      many['u' + i] = { t: 'user', key: 'u' + i, text: 'Question number ' + i + ' about the checkout rounding?', cards: [] };
      many['a' + i] = { t: 'text', key: 'a' + i, text: 'Answer number ' + i + '. It rounds with **Math.floor**, so 19.995 becomes 19.99, and the line under it says why that is right for money.' };
    }
    await p.say({ ...base, order, items: many });
    const pos = () => p.js(`(() => { const c = document.getElementById('convo'); return { top: Math.round(c.scrollTop), max: Math.round(c.scrollHeight - c.clientHeight), back: !document.getElementById('back').hidden }; })()`);
    const atLatest = async (what) => {
      for (let i = 0; i < 40 && (await pos()).back; i++) await Bun.sleep(50);
      const at = await pos();
      expect(at.max, what + ': the conversation is tall enough to scroll').toBeGreaterThan(0);
      expect(at.back, what + ': no "Jump to the latest" to press').toBe(false);
      expect(at.max - at.top, what + ': at the bottom').toBeLessThan(40);
    };
    // Opened at its latest: no Jump button.
    await atLatest('the window opens');
    // Scrolled up to read an earlier answer: the button comes, as before.
    await p.js(`document.getElementById('convo').scrollTop = 0`);
    await Bun.sleep(200);
    expect((await pos()).back).toBe(true);
    // Another tab, its conversation loaded: shown, it opens at its latest — not where the scroll was left.
    await p.click('[data-act="newtab"]');
    for (let i = 0; i < 80 && (await p.js(`document.querySelectorAll('.ctab').length`)) < 2; i++) await Bun.sleep(50);
    for (let i = 0; i < 80 && (await p.js(`document.querySelectorAll('#items .reply').length`)) < 2; i++) await Bun.sleep(50);
    await p.js(`document.getElementById('convo').scrollTop = 0`);
    await Bun.sleep(200);
    expect((await pos()).back).toBe(true);
    await p.click('.ctab[data-tab="1"]');
    await atLatest('tab 1 shown again');
    // And the other way: scrolled up here, the tab shown next opens at its latest too.
    await p.js(`document.getElementById('convo').scrollTop = 0`);
    await Bun.sleep(200);
    expect((await pos()).back).toBe(true);
    await p.click('.ctab[data-tab="2"]');
    await atLatest('tab 2 shown');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The reader's place holds while a part rolls up above them (17 Dec 2026, the owner: "it keeps jumping up and down").
// The page's own anchorOf/restoreAnchor are used: the element under the top edge is remembered, the fold happens (a
// part closing on its own 10 s after it ended), and the scroll is put back so the reader looks at the same row.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: what the reader is looking at does not move when a part above rolls up', async () => {
  const p = await openPage();
  try {
    // a long conversation, then the reader scrolls to a fixed place in it
    const many = {}, order = [];
    for (let i = 0; i < 30; i++) {
      order.push('u' + i, 'a' + i);
      many['u' + i] = { t: 'user', key: 'u' + i, text: 'Question number ' + i + ' about the checkout rounding?', cards: [] };
      many['a' + i] = { t: 'text', key: 'a' + i, text: 'Answer number ' + i + '. It rounds with **Math.floor**, so 19.995 becomes 19.99, and the line under it says why that is right for money.' };
    }
    await p.say({ ...base, order, items: many });
    await Bun.sleep(300);
    await p.js(`(() => { const c = document.getElementById('convo'); c.scrollTop = Math.round(c.scrollHeight / 2); })()`);
    await Bun.sleep(300);
    // the page's own anchor: the row under the top edge and where it sits
    const probe = () => p.js(`(() => { const c = document.getElementById('convo'); const a = anchorOf(c); return a ? { key: a.el.dataset.k ?? '', y: Math.round(a.y), top: Math.round(c.scrollTop) } : null; })()`);
    const before = await probe();
    expect(before).not.toBeNull();
    // a redraw that takes height out above the reader: the conversation is drawn again with the top items gone from
    // view is not the case here — instead the same draw runs while a box above folds (the fold takes 3 s after an
    // answer ends; this conversation's answers ended long ago, so any fold due happens now)
    await p.say({ ...base, order, items: many });
    await Bun.sleep(4000);
    const after = await probe();
    console.log('anchor before', JSON.stringify(before), 'after', JSON.stringify(after));
    // the row under the top edge is the same row, at the same place: the reader was not moved
    expect(after.key).toBe(before.key);
    expect(Math.abs(after.y - before.y)).toBeLessThan(2);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);


// The status line written again keeps the conversation where it was (17 Dec 2026, the owner's screen recording: "the
// chat ui is jumping"). In the window's WebKit each status write (four times a second while it works) pulled a
// conversation pinned to its bottom up 18 px until the next draw pinned it back. Chrome does not do that by itself, so
// here the status line's write moves the scroll the way WebKit did, through the page's own putStatus: pinned, it stays
// pinned; scrolled up, it stays where the reader left it.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the status line written again never moves the conversation', async () => {
  const p = await openPage();
  try {
    const many = {}, order = [];
    for (let i = 0; i < 20; i++) {
      order.push('u' + i, 'a' + i);
      many['u' + i] = { t: 'user', key: 'u' + i, text: 'Question number ' + i + ' about the checkout rounding?', cards: [] };
      many['a' + i] = { t: 'text', key: 'a' + i, text: 'Answer number ' + i + '. It rounds with **Math.floor**, so 19.995 becomes 19.99.' };
    }
    await p.say({ ...base, order, items: many, live: { phase: 'working', turnStart: Date.now(), tokens: 5, thinking: 'Reading the cart.' } });
    await Bun.sleep(400);
    // WebKit's move, made by hand: the status line's write scrolls the conversation up 18 px
    const write = (n) => p.js(`(() => {
      const c = document.getElementById('convo');
      const was = window.put;
      window.put = (id, html) => { const r = was(id, html); if (id === 'status') c.scrollTop -= 18; return r; };
      try { putStatus('<div class="ln one"><span class="g ac">Thinking</span><span class="g">${n} tokens</span></div>'); } finally { window.put = was; }
      return { gap: Math.round(c.scrollHeight - c.clientHeight - c.scrollTop), top: Math.round(c.scrollTop) };
    })()`);
    // pinned to the bottom: still at the bottom after each write
    for (let n = 1; n <= 3; n++) expect((await write(n)).gap).toBe(0);
    // scrolled up to read: the place holds
    const at = await p.js(`(() => { const c = document.getElementById('convo'); c.scrollTop = 200; return Math.round(c.scrollTop); })()`);
    expect((await write(9)).top).toBe(at);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The keyboard and the Mac's reduce-motion setting (15 Oct 2026, the window audit): the search results and the side
// bar's conversations could only be clicked, and the bar's shine, the caret and the spinner moved whatever the Mac said.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: Enter and Tab work in the search box and the side bar, the row you are on shows a ring, and reduce motion stills the window', async () => {
  const p = await openPage();
  try {
    await p.say({ ...base, input: { value: 'hi', cursor: 2 } });
    const resumes = () => p.got().filter((m) => m.from === 'socket' && m.do === 'resume').map((m) => m.id);
    // Enter in the box opens the first match.
    await p.click('[data-act="find"]');
    await p.type('readme');
    for (let i = 0; i < 40 && !(await p.js(`Boolean(document.querySelector('.pal [data-resume]'))`)); i++) await Bun.sleep(50);
    await p.press('Enter', 13);
    expect(resumes()).toEqual(['conv-docs']);
    expect(p.got().filter((m) => m.from === 'keys' && m.data === '\r')).toEqual([]);
    // In the side bar: Tab from the box goes to the first conversation, which shows a ring; Tab again to the next, and
    // Enter opens it. None of these keys reach the app.
    await p.click('[data-act="side"]');
    for (let i = 0; i < 40 && (await p.js(`document.querySelectorAll('#side [data-resume]').length`)) < 2; i++) await Bun.sleep(50);
    await p.js(`document.getElementById('sq').focus()`);
    await p.press('Tab', 9);
    expect(await p.js(`[document.activeElement.dataset.resume, getComputedStyle(document.activeElement).outlineStyle]`)).toEqual(['conv-docs', 'solid']);
    await p.press('Tab', 9);
    expect(await p.js(`document.activeElement.dataset.resume`)).toBe('conv-tax');
    await p.press('Enter', 13);
    expect(resumes()).toEqual(['conv-docs', 'conv-tax']);
    expect(p.got().filter((m) => m.from === 'keys')).toEqual([]);
    // Closed, the side bar is out of Tab's reach; outside the panels Tab goes to the app again.
    expect(await p.js(`document.getElementById('side').inert`)).toBe(true);
    await p.press('Tab', 9);
    expect(p.got().filter((m) => m.from === 'keys').map((m) => m.data)).toEqual(['\t']);
    // Reduce motion: the caret holds still, and the spinner is one still mark (Claude Code's ✻ since 19 Nov 2026).
    expect(await p.js(`getComputedStyle(document.querySelector('.caret')).animationName`)).toBe('blink');
    await p.on('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await p.say({ ...base, input: { value: 'hi', cursor: 2 }, live: { phase: 'working', turnStart: Date.now(), tokens: 3, text: '' } });
    expect(await p.js(`getComputedStyle(document.querySelector('.caret')).animationName`)).toBe('none');
    const marks = [];
    for (let i = 0; i < 4; i++) { marks.push(await p.js(`document.querySelector('.ac')?.textContent.slice(0, 1)`)); await Bun.sleep(300); }
    expect(new Set(marks)).toEqual(new Set(['✻']));
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// What the UI sweep of 19 Oct 2026 found in the window (the real app in this page, on a stand-in service): a reply stopped
// with esc ended "for 1s · done" as if it had finished, a message sent while a reply worked showed nowhere, and the line
// under the title named the mode by its id ("ask"). The end items are the bridge's own (view.mjs viewItem).
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a stopped reply says why, a message sent while it works shows as queued, and the mode has its name', async () => {
  const p = await openPage();
  try {
    const stopped = viewItem({ type: 'done', key: 'd2', reason: 'interrupted', text: 'Interrupted · What should Agentic Coder do instead?', secs: 1.2, at: Date.now() });
    const limit = viewItem({ type: 'done', key: 'd3', reason: 'limit', text: 'Stopped at the step limit', secs: 30, at: Date.now() });
    await p.say({ ...base, order: [...base.order, 'd2', 'd3'], items: { ...items, d2: stopped, d3: limit } });
    const ends = await p.js(`[...document.querySelectorAll('#items .endline')].map((e) => e.textContent)`);
    expect(ends).toHaveLength(3);
    expect(ends[0]).toContain('Worked for 41s');
    expect(ends[1]).toContain('■Interrupted · What should Agentic Coder do instead?');
    expect(ends[1]).not.toContain(' for ');
    expect(ends[2]).toContain('Stopped at the step limit · 30s');
    // no header over a conversation (6 Dec 2026, "1 · Tidy"): the footer's button names the mode
    expect(await p.js(`[document.getElementById('top').textContent, document.querySelector('.modes .modeb').textContent]`)).toEqual(['', 'manual: asks before each change ▾']);
    // While it works, a message sent waits for the next step, and the status line says so.
    await p.say({ ...base, live: { phase: 'working', turnStart: Date.now(), tokens: 3 }, queued: 'also check the README' });
    expect(await p.js(`document.getElementById('status').textContent`)).toContain('⏵ Queued: also check the README');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The new home and the conversation in boxes (5 Dec 2026, the owner's picks): the chat box between the greeting and the
// quick starts, a quick start typing its words into it, the chats to pick up and this folder's facts; then your message
// in a box, the model's answer in another, and a reply's steps in one box with a ✓ a row.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the new home puts the chat box in the middle, a quick start types into it, and a reply\'s steps share one box', async () => {
  const p = await openPage();
  try {
    const recent = [{ id: 'conv-tax', title: 'Fix the tax rounding in checkout', updated: new Date(Date.now() - 3 * 3600e3).toISOString(), turns: 4 }];
    await p.say({ ...base, order: [], items: {}, hold: true, start: { model: 'Stand-in', cwd: '~/project', git: 'branch main, 2 changed files', recent, convs: 1, memory: { you: 5, project: 12 } } });
    const home = await p.js(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { order: r('.home').bottom <= r('#pframe').top && r('#pframe').bottom <= r('.hstarts').top, centered: Math.abs(r('#pframe').left - r('.hgrid').left) < 2, starts: [...document.querySelectorAll('.hstart')].map((b) => b.textContent), chats: [...document.querySelectorAll('.hses .t')].map((e) => e.textContent), facts: [...document.querySelectorAll('.hfact')].map((e) => e.textContent), sideways: document.documentElement.scrollWidth > innerWidth }; })()`);
    expect(home).toEqual({ order: true, centered: true, starts: ['Fix a bug', 'Write tests', 'Refactor a file', 'Explain this project', 'Review my changes', 'Make a page'], chats: ['Fix the tax rounding in checkout'], facts: ['Gitmain2 changed files', 'Memory12 facts about this folder5 facts about you', 'Chats1 chat here⌘B lists them all'], sideways: false });
    await p.click('.hstart', 1);
    expect(p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('')).toBe('Write tests for ');
    // the conversation: your message right, the answer left, each a box; the steps in one box, a ✓ a row
    await p.say({ ...base, ...turnState(turnRaw(Date.now() - 60_000), false) });
    const convo = await p.js(`(() => { const you = document.querySelector('.you').getBoundingClientRect(), c = document.getElementById('convo').getBoundingClientRect(); const boxes = [...document.querySelectorAll('#items > .ch7')].map((e) => getComputedStyle(e).backgroundColor); return { right: c.right - you.right < 30, home: document.getElementById('body').classList.contains('homepage'), oneBox: new Set(boxes).size === 1 && boxes.length > 0, marks: [...new Set([...document.querySelectorAll('#items .l7[data-r7] .b7')].map((b) => b.textContent))] }; })()`);
    // a mark says how a step went: • done, ◦ a thought, ✗ failed (14 Dec 2026: colour and a ✓ only where they say something)
    expect(convo).toEqual({ right: true, home: false, oneBox: true, marks: ['•', '◦', '✗'] });
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The bottom of the window (19 Nov 2026, the owner: "clean up the bottom area … hide all of the buttons in the bypass button
// and if we want to change the mode, its a pop up menu"; their pick "A · Claude Code"): the prompt in a box with no paste
// hint and an arrow for Send, one row under it with the mode as its only button, and a pop-up that picks a mode by a
// click, a number or the arrows and enter. shift+tab still goes to the app, which cycles all but Bypass.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the box and one row under it; the mode button opens a pop-up that picks by click, number and arrows', async () => {
  const p = await openPage();
  try {
    await p.say({ ...base, mode: 'bypass' });
    const row = () => p.js(`(() => { const r = document.querySelector('.modes'); return { text: r.textContent, buttons: r.querySelectorAll('button').length, mode: r.querySelector('.modeb').className }; })()`);
    // the sub agents switch beside the mode (4 Dec 2026): on unless the app says off
    // at rest Ready is this row's (14 Dec 2026, the chat redesign), each thing said once; shift+tab is the button's tip
    expect(await row()).toEqual({ text: 'Ready·bypass permissions ▾·⑂sub agents onStand-in·~/project', buttons: 2, mode: 'modeb bypass' });
    expect(await p.js(`[document.getElementById('prompt').textContent, document.querySelector('.send').title]`)).toEqual(['❯Ask anything', 'Send ⏎']);
    const modes = () => p.got().filter((m) => m.from === 'socket' && m.do === 'mode').map((m) => m.mode);
    const pop = () => p.js(`(() => { const m = document.getElementById('mpop'); return m ? [...m.querySelectorAll('.it')].map((i) => i.querySelector('.l').textContent + (i.querySelector('.c').textContent ? ' ✓' : '') + (i.classList.contains('cur') ? ' <' : '')) : null; })()`);
    // a click opens it over the button, the mode now ticked and the keys' place on it; a number picks and closes it
    await p.click('[data-act="modes"]');
    expect(await pop()).toEqual(['Manual', 'Accept edits', 'Plan', 'Auto', 'Bypass permissions ✓ <']);
    expect(await p.js(`(() => { const m = document.getElementById('mpop').getBoundingClientRect(), b = document.querySelector('.modeb').getBoundingClientRect(); return m.bottom <= b.top && m.left >= 0 && m.top >= 0; })()`)).toBe(true);
    await p.press('2', 50);
    expect([modes(), await pop()]).toEqual([['edits'], null]);
    // the arrows and enter
    await p.say({ ...base, mode: 'edits' });
    await p.click('[data-act="modes"]');
    expect((await pop())[1]).toBe('Accept edits ✓ <');
    await p.press('ArrowDown', 40);
    await p.press('ArrowDown', 40);
    expect((await pop())[3]).toBe('Auto <');
    await p.press('Enter', 13);
    expect(modes()).toEqual(['edits', 'auto']);
    // a click on a mode; esc and a click outside close it with nothing sent; picking the mode it is in sends nothing
    await p.click('[data-act="modes"]');
    await p.click('#mpop [data-mode="plan"]');
    expect(modes()).toEqual(['edits', 'auto', 'plan']);
    await p.click('[data-act="modes"]');
    await p.press('Escape', 27);
    expect(await pop()).toBe(null);
    await p.click('[data-act="modes"]');
    await p.click('#items');
    expect(await pop()).toBe(null);
    await p.click('[data-act="modes"]');
    await p.click('#mpop [data-mode="edits"]');
    expect(modes()).toEqual(['edits', 'auto', 'plan']);
    // the sub agents pill: a click sends the other state, and the app's answer redraws it
    const subs = () => p.got().filter((m) => m.from === 'socket' && m.do === 'subagents').map((m) => m.on);
    await p.click('[data-act="subagents"]');
    expect(subs()).toEqual([false]);
    await p.say({ ...base, mode: 'edits', subagents: false });
    expect(await p.js(`[document.querySelector('.subb').textContent, document.querySelector('.subb').className, document.querySelector('.subb').getAttribute('aria-checked')]`)).toEqual(['⑂sub agents off', 'subb', 'false']);
    await p.click('[data-act="subagents"]');
    expect(subs()).toEqual([false, true]);
    // none of those keys reached the app; with the pop-up shut shift+tab does
    expect(p.got().filter((m) => m.from === 'keys')).toEqual([]);
    await p.press('Tab', 9, true);
    expect(p.got().filter((m) => m.from === 'keys').map((m) => m.data)).toEqual(['\x1b[Z']);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// A press held as long as a person holds one (19 Oct 2026, the UI sweep): the part under way is drawn again with each
// state while the thinking streams, so a box pressed was gone by the release and 0 of 8 clicks opened or closed it. The
// line under way shows or hides what streams on the press (27 Oct 2026, the timeline: steps-page.js).
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: what streams shows and hides on a press of the line under way, held while the thinking streams', async () => {
  const p = await openPage();
  try {
    let n = 0, on = true;
    const think = () => ({ ...base, order: [], items: {}, live: { phase: 'working', turnStart: Date.now(), tokens: n, thinking: Array.from({ length: 6 + n }, (_, i) => `Thought line ${i}`).join('\n') } });
    await p.say(think());
    const streaming = (async () => { while (on) { n++; await p.say(think()); } })();
    const shown = () => p.js(`Boolean(document.querySelector('.ch7.live .tail7'))`);
    const press = async () => {
      const at = await p.js(`(() => { const r = document.querySelector('[data-tail7]').getBoundingClientRect(); return { x: r.x + 30, y: r.y + r.height / 2 }; })()`);
      await p.on('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
      await p.on('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await Bun.sleep(400); // two states or more arrive while it is held
      await p.on('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
      await Bun.sleep(200);
    };
    expect(await shown()).toBe(true);
    await press();
    expect([await shown(), await p.js(`localStorage.getItem('think-open')`)]).toEqual([false, '0']);
    await press();
    expect([await shown(), await p.js(`localStorage.getItem('think-open')`)]).toEqual([true, '1']);
    on = false;
    await streaming;
    expect(p.got()).toEqual([]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The Usage card on the Claude API (19 Nov 2026, the owner): a Change API key button runs /remote key, which opens
// the form of the service in use typing in its key row.
// Since 19 Nov 2026 (the owner: "remove the balance overall from the agentic coder") the pill shows only at the cap.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the Usage card’s Change API key runs /remote key', async () => {
  const p = await openPage();
  try {
    const usage = { spent: 27.68, cap: null, resetsOn: Date.UTC(2026, 11, 1), month: 'November', today: 15.28, window: 0.55, last14: Array(14).fill(0), modelName: 'Opus 5.5', capped: true };
    await p.say({ ...base, usage });
    await p.click('[data-act="usage"]');
    expect(await p.js(`[...document.querySelectorAll('#ucard button')].map((b) => b.textContent)`)).toEqual(['Open /usage', 'Change API key']);
    await p.click('#ucard [data-run="/remote key"]');
    expect(p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('')).toContain('/remote key\r');
    expect(await p.js(`Boolean(document.getElementById('ucard'))`)).toBe(false); // the card closes
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 19 Nov 2026, the owner: "i just changed the api key but my $ amount stayed the same". The open card follows the
// account of the key in use: a new key's is checked, then its own month shows, the older dollars named. And later that
// day, on "$168.88 left of $200": "remove the balance overall": no dollars beside the model, only "paused" at the cap.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: no dollars beside the model; the open Usage card follows a new API key’s own account', async () => {
  const p = await openPage();
  try {
    const old = { spent: 42.1, cap: null, resetsOn: Date.UTC(2026, 11, 1), month: 'November', today: 29.7, window: 0, last14: Array(14).fill(0), modelName: 'Opus 5.5', account: null };
    await p.say({ ...base, usage: old });
    expect(await p.js(`document.querySelector('.upill')`)).toBeNull(); // no pill, no dollars, below the cap
    expect(await p.js(`document.querySelector('.tb').textContent`)).not.toMatch(/\$|left of/);
    await p.say({ ...base, usage: { ...old, capped: true } });
    expect(await p.js(`document.querySelector('.upill').textContent`)).toBe('paused');
    await p.click('[data-act="usage"]');
    expect(await p.js(`document.getElementById('ucard').textContent`)).not.toContain('account:');
    await p.say({ ...base, usage: { ...old, capped: true, spent: 0, today: 0, account: { pending: true, orgEnd: null, earlier: 0 } } });
    expect(await p.js(`document.getElementById('ucard').textContent`)).toContain('checking which account the new key belongs to');
    await p.say({ ...base, usage: { ...old, capped: true, spent: 1.25, today: 1.25, account: { pending: false, orgEnd: '2222', earlier: 42.1 } } });
    const card = await p.js(`document.getElementById('ucard').textContent`);
    expect(card).toContain('$1.25 spent');
    expect(card).toContain('organization …2222');
    expect(card).toContain('$42.10 earlier this month came before keys were told apart: not counted');
    expect(card).not.toMatch(/ left of|balance|your limit/);
    expect(await p.js(`document.querySelector('.upill').textContent`)).toBe('paused');
    expect(await p.js(`document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 19 Nov 2026, the owner: "can we add a feature to add multiple api keys? adding a small info box to the left of the api
// to say what acct name it is?" The account box left of the model, its list of keys, and what each part sends.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the account box left of the model names the key in use; its list switches, names, adds and removes', async () => {
  const p = await openPage();
  try {
    const keys = [
      { n: 1, id: 'claude', name: 'Personal', end: 'FwAA', orgEnd: '284a', month: 1.66, inUse: true, checking: false },
      { n: 2, id: 'claude-2', name: 'Work', end: '9Qk2', orgEnd: 'c0de', month: 0, inUse: false, checking: false },
    ];
    const usage = { spent: 1.66, cap: null, resetsOn: Date.UTC(2026, 11, 1), month: 'November', today: 1.66, window: 0, last14: Array(14).fill(0), modelName: 'Opus 5.5', account: { pending: false, orgEnd: '284a', earlier: 60.01, name: 'Personal', own: false }, keys };
    const sent = () => p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    await p.say({ ...base, usage });
    // the box: left of the middle's pills, the name and the account's end (17 Dec 2026, the model's pill moved into
    // the model menu: the usage pill is the middle's now)
    expect(await p.js(`document.querySelector('#aslot .abox').textContent`)).toBe('Personal…284a▾');
    expect(await p.js(`Boolean(document.getElementById('pill'))`)).toBe(false); // the middle pill moved into the model menu
    // the box sits left of the middle's model button (18 Dec 2026: the usage pill shows only at the cap, so the middle
    // is the account box, the model's button and whatever the usage says)
    const at = await p.js(`(() => { const a = document.querySelector('#aslot .abox').getBoundingClientRect(), m = document.getElementById('mbtn').getBoundingClientRect(); return { boxRight: a.right, pillLeft: m.left, top: Math.abs((a.top + a.bottom) / 2 - (m.top + m.bottom) / 2) }; })()`);
    expect(at.boxRight).toBeLessThanOrEqual(at.pillLeft);
    expect(at.top).toBeLessThan(1);
    // its list: a row a key, the one in use ticked, never a key, the month of each account
    await p.click('#aslot .abox');
    expect(await p.js(`[...document.querySelectorAll('#kpop [data-kuse]')].map((r) => r.textContent)`)).toEqual(['✓Personal$1.66key ••••FwAAaccount …284aName', 'Work$0.00key ••••9Qk2account …c0deNameRemove']);
    expect(await p.js(`document.getElementById('kpop').textContent`)).toContain('$60.01 from earlier this month came before keys were told apart: not counted.');
    const pop = await p.js(`(() => { const k = document.getElementById('kpop').getBoundingClientRect(), a = document.querySelector('#aslot .abox').getBoundingClientRect(); return { left: k.left, boxLeft: a.left, top: k.top, boxBottom: a.bottom, right: k.right, w: innerWidth }; })()`);
    expect(pop.left).toBe(pop.boxLeft);
    expect(pop.top).toBeGreaterThan(pop.boxBottom);
    expect(pop.right).toBeLessThanOrEqual(pop.w);
    // a row switches (the app asks which windows); the one in use does nothing
    await p.click('#kpop [data-kuse="claude"]');
    expect(sent()).not.toContain('/key use');
    await p.click('#aslot .abox');
    await p.click('#kpop [data-kuse="claude-2"]');
    expect(sent()).toContain('/key use claude-2\r');
    expect(await p.js(`Boolean(document.getElementById('kpop'))`)).toBe(false);
    // Name: typed in its row, enter sends it; esc leaves it as it was
    await p.click('#aslot .abox');
    await p.click('#kpop [data-kname="claude"]');
    expect(await p.js(`document.activeElement.id`)).toBe('krn');
    await p.js(`(() => { const i = document.getElementById('krn'); i.value = 'Home'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await p.say({ ...base, usage: { ...usage, today: 1.67 } }); // the app's state changes while it is typed: the name stays
    expect(await p.js(`document.getElementById('krn')?.value`)).toBe('Home');
    await p.press('Enter', 13);
    expect(sent()).toContain('/key name claude Home\r');
    // Add another key and Remove: the app's own row and question (the page never holds a key)
    await p.click('#aslot .abox');
    await p.click('#kpop [data-kadd]');
    expect(sent()).toContain('/key add\r');
    await p.click('#aslot .abox');
    await p.click('#kpop [data-kdel="claude-2"]');
    expect(sent()).toContain('/key remove claude-2\r');
    // esc closes the list; a click outside too
    await p.click('#aslot .abox');
    await p.press('Escape', 27);
    expect(await p.js(`Boolean(document.getElementById('kpop'))`)).toBe(false);
    // a new key being checked: amber, "checking…"
    await p.say({ ...base, usage: { ...usage, account: { ...usage.account, pending: true }, keys: [keys[0], { ...keys[1], inUse: true, checking: true }].map((k, i) => (i === 0 ? { ...k, inUse: false } : k)) } });
    expect(await p.js(`document.querySelector('#aslot .abox').className`)).toContain('checking');
    expect(await p.js(`document.querySelector('#aslot .abox').textContent`)).toBe('Workchecking…▾');
    // down to the narrowest window (900 wide, main.rs): nothing overlaps, nothing scrolls sideways (the buttons' words
    // go first, then the box's account end, then its name gets shorter)
    await p.say({ ...base, usage });
    for (const width of [1340, 1000, 900]) {
      await p.on('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: false });
      await p.js(`fitBar()`);
      await Bun.sleep(150);
      const fit = await p.js(`(() => { const L = document.querySelector('.tb .l').lastElementChild.getBoundingClientRect(), R = document.querySelector('.tb .r').firstElementChild.getBoundingClientRect(), a = document.querySelector('#aslot .abox').getBoundingClientRect(), u = document.querySelector('#uslot > *')?.getBoundingClientRect(); return { gapLeft: a.left - L.right, gapRight: u ? R.left - u.right : null, sideways: document.documentElement.scrollWidth > innerWidth }; })()`);
      expect({ width, ...fit, cls: await p.js(`document.getElementById('tb').className`) }).toEqual({ width, gapLeft: expect.any(Number), gapRight: expect.any(Number), sideways: false, cls: expect.any(String) });
      expect([width, fit.gapLeft >= 8, fit.gapRight >= 8]).toEqual([width, true, true]);
    }
    // off the Claude API (no keys): no box
    await p.say({ ...base, usage: null });
    expect(await p.js(`document.getElementById('aslot').textContent`)).toBe('');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 20 Nov 2026, the owner: "can we add the ability to switch to a hearth api key here? … does it automatically have its
// tools?", picked "Add it, and bring hearth's tools". hearth's key in the same list: a row that switches to it, its tools
// (which its key does not bring) a row that signs in, and on hearth the box names it and the list goes back to Claude.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the account list switches to hearth\'s key and brings its tools; on hearth the box says so and goes back to Claude', async () => {
  const p = await openPage();
  try {
    const keys = [{ n: 1, id: 'claude', name: 'Personal', end: 'FwAA', orgEnd: '284a', month: 1.66, inUse: true, checking: false }];
    const usage = { spent: 1.66, cap: null, resetsOn: Date.UTC(2026, 11, 1), month: 'November', today: 1.66, window: 0, last14: Array(14).fill(0), modelName: 'Opus 5.5', account: { pending: false, orgEnd: '284a', earlier: 0, name: 'Personal', own: false }, keys };
    const sent = () => p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    // on Claude, no hearth key yet: Add hearth's API, Bring hearth's tools
    await p.say({ ...base, usage, acct: { on: false, hearth: null, tools: null, claude: { name: 'Personal', end: 'FwAA' } } });
    await p.click('#aslot .abox');
    expect(await p.js(`[...document.querySelectorAll('#kpop .add')].map((b) => b.textContent)`)).toEqual(['＋ Add hearth’s API', '＋ Bring hearth’s tools', '＋ Add a Claude API key']);
    await p.click('#kpop [data-ktools]');
    expect(sent()).toContain('/remote hearth tools\r');
    // its key saved: a row of the list, by its last four, that switches to it
    await p.say({ ...base, usage, acct: { on: false, hearth: { end: 'h9Zq' }, tools: null, claude: { name: 'Personal', end: 'FwAA' } } });
    await p.click('#aslot .abox');
    expect(await p.js(`document.querySelector('#kpop .it[data-khearth]').textContent`)).toBe('hearthmodelkey ••••h9Zqhearth’s API');
    await p.click('#kpop .it[data-khearth]');
    expect(sent()).toContain('/remote hearth\r');
    // on hearth, with its 57 tools: the box names it; the list ticks it, counts its tools and goes back to Claude
    await p.say({ ...base, usage: null, acct: { on: true, hearth: { end: 'h9Zq' }, tools: { name: 'hearth', state: 'connected', count: 57 }, claude: { name: 'Personal', end: 'FwAA' } } });
    expect(await p.js(`document.querySelector('#aslot .abox').textContent`)).toBe('hearth••••h9Zq▾');
    await p.click('#aslot .abox');
    expect(await p.js(`document.querySelector('#kpop .hd').textContent`)).toBe('API keys · 2 of 3click one to switch');
    expect(await p.js(`document.querySelector('#kpop .it[data-khearth]').getAttribute('aria-checked')`)).toBe('true');
    expect(await p.js(`document.querySelector('#kpop .kt').textContent`)).toBe('hearth’s tools · 57 tools here');
    expect(await p.js(`document.querySelector('#kpop [data-ktools]')`)).toBe(null);
    // the one in use does nothing; Claude's row goes back
    const before = sent();
    await p.click('#kpop .it[data-khearth]');
    expect(sent()).toBe(before);
    await p.click('#aslot .abox');
    await p.click('#kpop [data-kclaude]');
    expect(sent()).toContain('/remote claude\r');
    // nothing scrolls sideways, at the narrowest window too
    await p.on('Emulation.setDeviceMetricsOverride', { width: 900, height: 860, deviceScaleFactor: 1, mobile: false });
    await p.click('#aslot .abox');
    expect(await p.js(`(() => { const k = document.getElementById('kpop').getBoundingClientRect(); return { sideways: document.documentElement.scrollWidth > innerWidth, inside: k.right <= innerWidth }; })()`)).toEqual({ sideways: false, inside: true });
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The window's first seconds on a model on the service (18 Oct 2026, the owner, from pictures of the real window taken
// as it opened): it said Ready with a green dot for the ~12 s the model was still loading there, "ctx 17% of 32k" until
// it jumped to "2% of 256k", and "on effort". The states are the bridge's own (meterOf, modelNowOf, effortWords with start.jsx knownOf).
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a model still loading on the service is not Ready, shows no context size yet, and says thinking on', async () => {
  const p = await openPage();
  try {
    const name = 'Qwen3.6:35B-A3B', where = '203.0.113.9:60009';
    const at = (state, more = {}) => {
      const app = { modelState: { remote: true, state, name, where, gb: state === 'loading' ? 26.1 : null }, ctx: state === 'on' ? 262144 : 32768, stats: { ctxUsed: 5571 }, ...more };
      return { ...base, order: [], items: {}, hold: true, modelName: `${name} · ${where}`, start: { model: `${name} · ${where}`, effort: effortWords(knownOf({ effort: state === 'connecting' ? 'high' : 'on', svc: app.modelState }).effort), cwd: '~/project', recent: [] }, meter: meterOf(app), model: modelNowOf(app.modelState) };
    };
    const seen = () => p.js(`({ status: document.getElementById('status').textContent, dot: document.querySelector('#mdrop #pilldot')?.className ?? null, pill: document.getElementById('uslot').textContent, sub: document.querySelector('.home .sub').textContent })`);
    // The model's dot lives in the model menu's head now (17 Dec 2026, the owner: the middle pill moved into the menu):
    // the menu is opened to read it.
    const openMenu = async () => { if (!await p.js(`Boolean(document.getElementById('mdrop'))`)) await p.click('[data-act="modelmenu"]'); };
    const closeMenu = async () => { if (await p.js(`Boolean(document.getElementById('mdrop'))`)) await p.press('Escape', 27); };
    // Connecting: no effort yet (the levels are a stand-in's until the service answers)
    await p.say(at('connecting'));
    await openMenu();
    expect(await seen()).toMatchObject({ status: expect.stringContaining(`Connecting to ${where}…`), dot: 'dot busy', pill: 'ctx once loaded', sub: `in ~/project · ${name} · ${where}` });
    await closeMenu();
    // Loading on the service: not Ready, what you type waits, no size until the service says it
    await p.say(at('loading'));
    await openMenu();
    let s = await seen();
    expect(s).toMatchObject({ dot: 'dot busy', pill: 'ctx once loaded', sub: `in ~/project · ${name} · ${where} · thinking on` });
    expect(s.status).toContain(`Loading ${name} on the service · 26.1 GB…`);
    expect(s.status).toContain('You can type now: it sends once the model has loaded');
    expect(s.status).not.toContain('Ready');
    await closeMenu();
    await p.click('[data-act="usage"]');
    expect(await p.js(`document.getElementById('ucard').textContent`)).toContain('its size shows once the model has loaded on the service');
    await p.click('[data-act="usage"]');
    // A message typed meanwhile: queued, and says what it waits for
    await p.say({ ...at('loading'), queued: 'fix the tax rounding' });
    expect((await seen()).status).toContain('⏵ Queued: fix the tax rounding · sends once the model has loaded on the service');
    // Loaded: the size the service runs it at with its GPU, the pill's dot plain; home has no "Ready" row over the box
    // (6 Dec 2026, "1 · Tidy": the greeting names the model), so nothing says it is still loading
    await p.say(at('on', { server: { loaded: true, size: 26.1e9, vram: 26.1e9, gpuPct: 100, until: null, ms: 40 } }));
    await openMenu();
    s = await seen();
    expect(s).toMatchObject({ dot: 'dot', pill: 'ctx 2% of 256kGPU 26.1 GB', sub: `in ~/project · ${name} · ${where} · thinking on`, status: '' });
    expect(await p.js(`document.getElementById('status').hidden`)).toBe(true);
    // A service that says neither the size nor the GPU's share (hearth's door, 25 Nov 2026: "GPU null%"): nothing for it
    await p.say(at('on', { server: { loaded: true, size: null, vram: null, gpuPct: null, until: null, ms: 40 } }));
    expect((await seen()).pill).toBe('ctx 2% of 256k');
    await closeMenu();
    await p.click('[data-act="usage"]');
    expect(await p.js(`document.getElementById('ucard').textContent`)).not.toContain('null');
    await p.click('[data-act="usage"]');
    // The service gone: said, not Ready
    await p.say(at('down'));
    await openMenu();
    expect(await seen()).toMatchObject({ status: expect.stringContaining(`${where} is not answering · /connections`), dot: 'dot off' });
    await closeMenu();
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The model's questions in the window (19 Nov 2026, the owner: "i also cant select the answer correctly"): four questions
// showed as one "Type something…" row, and a click counted its arrows from row 0, not from the row the box was on.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the model\'s questions show a tab each with their choices, and a click picks the choice clicked from the row the box is on', async () => {
  const p = await openPage();
  try {
    const questions = askedQuestions({
      question: 'What bothers you most?', options: [{ label: 'Hard to follow', about: 'Steps blur together' }, { label: 'Too cluttered' }, { label: 'Changes hard to read' }],
      more: [{ header: 'Look', question: 'What feel?', options: ['Calm', 'Dense'] }, { header: 'Parts', question: 'Which parts?', options: ['Top bar', 'Prompt'], several: true }],
    });
    const req = { name: 'Ask', args: { questions } };
    let box = askState(req);
    for (let i = 0; i < 2; i++) box = askKey(req, box, '', { downArrow: true }).box; // the keyboard left it on row 2
    const ask = (b) => ({ ...base, perm: { name: 'Ask', options: [], selected: 0, box: askBoxOf(b) } });
    await p.say(ask(box));
    const keysSent = () => p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    expect(await p.js(`[...document.querySelectorAll('.atab')].map((e) => e.textContent)`)).toEqual(['Question 1', 'Look', 'Parts', 'Submit']);
    expect(await p.js(`document.querySelector('.perm .q').textContent`)).toBe('What bothers you most?');
    expect(await p.js(`[...document.querySelectorAll('.aopt .lb')].map((e) => e.textContent)`)).toEqual(['Hard to follow', 'Too cluttered', 'Changes hard to read']);
    expect(await p.js(`document.querySelector('.aopt .ab').textContent`)).toBe('Steps blur together');
    expect(await p.js(`document.querySelector('.aopt.on').dataset.aopt`)).toBe('2');
    // A card of its own (16 Dec 2026, the owner's pick "B · Its own card"; "ensure all text is uniform, aligned correctly"):
    // one header line; the marks in one column; the title, the question, the answers and the keys on one left edge; the
    // chat's sizes only (the question 14, an answer 13, its note and the keys 12)
    expect(await p.js(`document.querySelector('.perm .ah').textContent`)).toBe('?Agentic Coder asks· 1 of 3needs your answer');
    expect(await p.js(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), mid = (s) => Math.round(r(s).left + r(s).width / 2); return { marks: [...new Set([mid('.perm .ah .am'), ...[...document.querySelectorAll('.aopt .mk')].map((m) => Math.round(m.getBoundingClientRect().left + m.getBoundingClientRect().width / 2))])].length, edge: [...new Set(['.perm .ah .at', '.perm .q', '.aopt .lb', '.perm .aacts .keys'].map((s) => Math.round(r(s).left)))].length, sizes: ['.perm .q', '.aopt .lb', '.aopt .ab', '.perm .aacts .keys'].map((s) => getComputedStyle(document.querySelector(s)).fontSize) }; })()`)).toEqual({ marks: 1, edge: 1, sizes: ['14px', '13px', '12px', '12px'] });
    // A click names the question and the row (9 Dec 2026, the owner: "clicks did nothing"): before, it was ↑/↓ counted
    // from this window's last screen, then Enter, and an old screen made the count wrong. No keys go now.
    const picks = () => p.got().filter((m) => m.from === 'socket' && m.t === 'act' && m.do === 'pick').map(({ at: a, row, tab }) => ({ at: a, row, tab }));
    await p.click('[data-aopt="0"]');
    expect(picks()).toEqual([{ at: 0, row: 0, tab: undefined }]);
    // The box on the third question (several may be ticked): a click names that row, a tab its question
    box = { ...box, at: 2 };
    await p.say(ask(box));
    expect(await p.js(`[...document.querySelectorAll('.aopt .mk')].map((e) => e.textContent)`)).toEqual(['☐', '☐', '✎']);
    await p.click('[data-aopt="1"]');
    await p.click('[data-atab="0"]');
    expect(picks().slice(1)).toEqual([{ at: 2, row: 1, tab: undefined }, { at: undefined, row: undefined, tab: 0 }]);
    expect(keysSent()).toBe('');
    // The link to the app drops (the Mac slept): a click is held with a bar saying so, and sent when the link is back
    await p.js(`(ws.onclose = null, ws.close(), S.down = true, downBar(), setTimeout(connect, 700), true)`);
    await Bun.sleep(100);
    await p.click('[data-aopt="0"]');
    expect(await p.js(`document.getElementById('downbar')?.textContent ?? null`)).toBe('Reconnecting… your answer goes the moment it is back');
    for (let i = 0; i < 40 && picks().length < 4; i++) await Bun.sleep(50);
    expect(picks()[3]).toEqual({ at: 2, row: 0, tab: undefined });
    expect(await p.js(`document.getElementById('downbar')`)).toBeNull();
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The reply as the bridge sends it (view.mjs viewItem, heldView, stepView over the app's own grouping): its items, the part
// under way and every step. The turn: a line, a plan that moves from its first to-do to its second, a read, a thought, an
// edit and a test run.
const todosAt = (now) => ({ kind: 'todos', items: [{ text: 'Find the bug', status: now === 0 ? 'in_progress' : 'done' }, { text: 'Fix and test it', status: now === 1 ? 'in_progress' : 'pending' }] });
const turnRaw = (t0) => [
  { key: 'u2', type: 'user', text: 'fix the rounding', cards: [] },
  { key: 't1', rail: true, type: 'text', text: 'Looking at the cart first.', at: t0 + 1000 },
  { key: 'p1', rail: true, type: 'tool', label: 'TodoWrite', arg: '2 to-dos', view: todosAt(0), at: t0 + 2000, ms: 3 },
  { key: 'r1', rail: true, type: 'tool', label: 'Read', arg: 'cart.mjs', view: { kind: 'read', lines: 2, total: 2, content: 'export const total = (x) =>\n  Math.floor(x * 100) / 100;' }, at: t0 + 3000, ms: 4 },
  { key: 'k1', rail: true, type: 'thinking', text: 'It floors. It should round.', secs: 2.5, tokens: 12, at: t0 + 4000 },
  { key: 'p2', rail: true, type: 'tool', label: 'TodoWrite', arg: '2 to-dos', view: todosAt(1), at: t0 + 7000, ms: 2 },
  { key: 'e1', rail: true, type: 'tool', label: 'Update', arg: 'cart.mjs', view: { kind: 'diff', path: 'cart.mjs', hunk: [{ type: '-', text: '  Math.floor(x * 100) / 100;', oldNo: 2 }, { type: '+', text: '  Math.round(x * 100) / 100;', newNo: 2 }] }, at: t0 + 8000, ms: 5 },
  { key: 'b1', rail: true, type: 'tool', label: 'Bash', arg: 'bun test', view: { kind: 'bash', code: 1, lines: ['cart.test.mjs:', '(pass) rounds', '(fail) totals', '', ' 4 pass', ' 1 fail'] }, at: t0 + 9000, ms: 900 },
];
const turnState = (raw, working) => {
  const ctx = { plan: null, raws: new Map() };
  const { printed, held } = printedOf(raw, working, { steps: 'grouped', open: new Set() });
  const views = printed.map((it) => viewItem(it, ctx)).filter((v) => v && v.t !== 'skip');
  const live = working ? heldView(held, ctx) : null;
  return { order: views.map((v) => v.key), items: Object.fromEntries(views.map((v) => [v.key, v])), held: live, steps: Object.fromEntries([...ctx.raws].map(([k, x]) => [k, stepView(x)])) };
};
// Each part as drawn (14 Dec 2026, "1 · Steps box, answer under it"): its head (▸ a to-do, ⏺ the model's line), under way or
// folded, its rows (the step's name or the model's words | what it was on | what it came to, or after ⎿), what is open. The step under way
// is the spinner line, read on its own (LIVE).
const PARTS = `[...document.querySelectorAll('#items .ch7')].map((el) => { const h = el.querySelector('.hd7:not(.none)'); return { title: h ? (h.querySelector('.ti.plan') ? '▸ ' : '⏺ ') + h.querySelector('.ti').textContent.trim() : '', live: el.classList.contains('live'), shut: el.classList.contains('shut'), lines: [...el.querySelectorAll('.tl7 > .s7 > .l7:not(.live)')].map((l) => { const sub = l.nextElementSibling?.classList.contains('sub7') ? l.nextElementSibling.querySelector('.v').textContent : l.querySelector('.rs7')?.textContent ?? ''; return [l.querySelector('.nm, .sy').textContent, l.querySelector('.ar')?.textContent ?? '', sub].join(' | '); }), open: el.querySelectorAll('.det7').length }; })`;
const LIVE = `(() => { const l = document.querySelector('.ch7.live .l7.live'); return l ? [l.querySelector('.vb').textContent, l.querySelector('.ar')?.textContent ?? '', l.querySelector('.mt').textContent] : null; })()`;
// The strip at the chat box (4 Dec 2026, the owner: "combine it at the chat box"): its rows, and the bar over the reply's steps.
// The strip over the chat box, its parts joined by " | " (16 Dec 2026, "One line": the verb, its numbers, the to-do, the clock, esc).
const STRIP = `[...document.querySelectorAll('#pframe.on #status .ln')].map((l) => [...l.children].map((c) => c.textContent.trim()).filter(Boolean).join(' | '))`;
const BAR = `[...document.querySelectorAll('.th8')].map((b) => b.textContent)`;

// The reply under way in parts (27 Oct 2026, the owner's pick "7 · Smooth" after five rounds, and "keep everything here,
// not in the bottom chat box"): each part a box with every step on a line, the part under way says what it does now; a
// line opens in place and a finished part folds, in the page alone (18 Oct 2026, the owner: "when i click on the dropdown
// or the boxes to expand or collapse, it doesnt work"), and what is new slides in while the rest keeps its elements.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the reply under way in parts, a step opens in place, a finished part folds, and the next state keeps both', async () => {
  const p = await openPage();
  try {
    const t0 = Date.now() - 60_000, raw = turnRaw(t0);
    const at = (n, live) => ({ ...base, ...turnState(raw.slice(0, n), true), live: { phase: 'working', turnStart: t0, stepStart: Date.now() - 2000, tokens: 3, ...live } });
    await p.say(at(7, { running: { label: 'Bash', arg: 'bun test' } }));
    // the plan named each part; the model's line stays as its first line; a thought is a faint row of its own (14 Dec
    // 2026); the part under way ends with the step under way
    expect(await p.js(PARTS)).toEqual([
      { title: '▸ Find the bug', live: false, shut: false, open: 0, lines: ['Looking at the cart first. |  | ', 'Planned |  | 2 to-dos · 0 done', 'Read | cart.mjs | 2 lines', 'Thought | It floors. | '] },
      { title: '▸ Fix and test it', live: true, shut: false, open: 0, lines: ['Planned |  | 2 to-dos · 1 done', 'Edited | cart.mjs | +1 −1'] },
    ]);
    // when each step started from the turn's start and how long it took, in its tip (the model's line has neither); how
    // long each took, always in sight on its right (4 Dec 2026, the owner's pick "times shown, not on hover")
    expect(await p.js(`[...document.querySelectorAll('.ch7')[0].querySelectorAll('.tl7 .l7')].map((l) => l.title)`)).toEqual(['', '0:02 · 0.0 s', '0:03 · 0.0 s', '0:04 · 2.5 s']);
    expect(await p.js(`[...document.querySelectorAll('.ch7')[0].querySelectorAll('.tl7 .l7 .du')].map((d) => [d.textContent, getComputedStyle(d).opacity])`)).toEqual([['0.0 s', '1'], ['0.0 s', '1'], ['2.5 s', '1']]);
    // the card's line: what it does now and for how long this step; the command under it; the turn's counts on the bar
    // over the steps and in the strip at the chat box, with how to stop it
    const live = await p.js(LIVE);
    expect(live).toEqual(['Testing…', 'bun test', expect.stringMatching(/^\d+\.\d s$/)]);
    expect(await p.js(`document.querySelector('.ch7.live .cd7 .cmd7').textContent`)).toBe('bun test');
    expect(await p.js(BAR)).toEqual([expect.stringMatching(/^4 tool calls·1:0\dOpen all·Close all$/)]);
    const strip = await p.js(STRIP);
    expect(strip[0]).toMatch(/^. Testing \| running 0:0\d \| 3 tokens \| .*1:0\d \| · \| esc to interrupt$/);
    // one line: who answers is the row under the box's, never the strip's too
    expect(strip).toHaveLength(1);
    expect(strip[0]).not.toContain('Stand-in');
    expect(await p.js(`document.getElementById('modes').textContent`)).toContain('Stand-in');
    // a thought's row opens to the whole of it on a press, and closes again
    await p.click('[data-r7="k1"]');
    expect(await p.js(`document.querySelector('[data-k="k1"] .det7').innerText`)).toBe('It floors. It should round.');
    await p.click('[data-r7="k1"]');
    expect(await p.js(`document.querySelector('[data-k="k1"] .det7')`)).toBe(null);
    // A line opens in place: the file as read; a change with its line numbers and Copy inside its box.
    await p.click('[data-r7="r1"]');
    expect(await p.js(`document.querySelector('.ch7 .det7 .out').innerText`)).toBe('export const total = (x) =>\n  Math.floor(x * 100) / 100;');
    await p.click('[data-r7="e1"]');
    expect(await p.js(`(() => { const d = document.querySelector('.ch7.live .det7'); return [[...d.querySelectorAll('.diff > div')].map((r) => r.className + ' ' + r.querySelector('.n').textContent), Boolean(d.querySelector('.cpw > .diff + .cp7'))]; })()`)).toEqual([['del 2', 'add 2'], true]);
    // A finished part folds by its title.
    await p.click('[data-o7="p:p1"]');
    expect((await p.js(PARTS))[0]).toMatchObject({ shut: true, open: 1 });
    await p.js(`document.querySelector('[data-k="e1"]').__kept = 1`);
    // The next state: the test run done, the next reply thinking. What was open or folded stays; the new line slides in.
    await p.say(at(8, { thinking: 'Two of them fail on the totals.', thinkStart: Date.now() - 1500 }));
    const now = await p.js(PARTS);
    expect(now[0]).toMatchObject({ shut: true, open: 1 });
    expect(now[1].lines).toEqual(['Planned |  | 2 to-dos · 1 done', 'Edited | cart.mjs | +1 −1', 'Ran | bun test | 1 failed']);
    expect(await p.js(LIVE)).toEqual(['Thinking…', '', expect.stringMatching(/^\d+\.\d s$/)]);
    expect((await p.js(BAR))[0]).toMatch(/^5 tool calls·/);
    expect(now[1].open).toBe(1);
    expect(await p.js(`[document.querySelector('[data-k="e1"]').__kept, document.querySelector('[data-k="b1"]').classList.contains('enter7'), document.querySelector('[data-k="e1"]').classList.contains('enter7')]`)).toEqual([1, true, false]);
    // Unfolded again by its title; nothing went to the app: no keys, no actions.
    await p.click('[data-o7="p:p1"]');
    expect((await p.js(PARTS))[0].shut).toBe(false);
    expect(p.got()).toEqual([]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// A finished part rolls up by itself 10 s after it was drawn finished (16 Dec 2026, the owner: "after each row is built and
// written, close it after 10 seconds automatically, so it doesnt say open", then their pick "1 · Roll up"); the part under
// way stays open, and so does a part with a step opened by hand. The page's clock is moved on 11 s rather than waited for.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a finished part rolls up 10 s after it ended; the part under way and one opened by hand stay open', async () => {
  const p = await openPage();
  try {
    const t0 = Date.now() - 60_000, raw = turnRaw(t0);
    const at = (n) => ({ ...base, ...turnState(raw.slice(0, n), true), live: { phase: 'working', turnStart: t0, stepStart: Date.now() - 2000, tokens: 3, running: { label: 'Bash', arg: 'bun test' } } });
    await p.say(at(7));
    const shut = async () => (await p.js(PARTS)).map((x) => [x.live, x.shut]);
    expect(await shut()).toEqual([[false, false], [true, false]]);
    // rolled up: its rows slide up under its head (the bottom row stays last in sight), its head and step count kept
    expect(await p.js(`getComputedStyle(document.querySelector('.ch7 .in7')).justifyContent`)).toBe('flex-end');
    await p.js(`(() => { const n = Date.now.bind(Date); Date.now = () => n() + 11_000; })()`);
    for (let i = 0; i < 20 && (await shut())[0][1] === false; i++) await Bun.sleep(100);
    expect(await shut()).toEqual([[false, true], [true, false]]);
    expect((await p.js(PARTS))[0].title).toBe('▸ Find the bug');
    // opened by hand: it stays open however long it waits
    await p.click('[data-o7="p:p1"]');
    expect(await shut()).toEqual([[false, false], [true, false]]);
    await p.js(`(() => { const n = Date.now; Date.now = () => n() + 11_000; })()`);
    await Bun.sleep(600);
    expect(await shut()).toEqual([[false, false], [true, false]]);
    expect(p.got()).toEqual([]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// A reply done (27 Oct 2026, the owner's picks): a web search shows its query and its sources ("show lines during web
// search, sources"), an answer that pastes a whole file folds to its first lines, Copy is only inside a box ("ONLY KEEP
// IT INSIDE OF THE CODE BOX"), and the end line counts tool calls, not the model's replies.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a web search with its sources, a pasted file folded, Copy inside boxes, and the end line in tool calls', async () => {
  const p = await openPage();
  try {
    // ended just now, so its box is still open (it folds 3 s after a reply ends, window-look.test.mjs)
    const t0 = Date.now() - 9000;
    const sources = Array.from({ length: 6 }, (_, i) => ({ title: `Bun 1.3 notes, part ${i + 1}`, url: `https://www.site${i + 1}.example/bun`, age: i ? null : '2 days ago' }));
    const file = '```html\n' + Array.from({ length: 40 }, (_, i) => `<p>line ${i + 1}</p>`).join('\n') + '\n```';
    const raw = [
      { key: 'u2', type: 'user', text: 'what is new in bun 1.3? and make me a page', cards: [] },
      { key: 'w1', rail: true, type: 'tool', label: 'WebSearch', arg: '"bun 1.3"', view: { kind: 'websearch', count: 6, service: 'Anthropic', query: 'bun 1.3', sources }, at: t0 + 1000, ms: 1200 },
      { key: 'r1', rail: true, type: 'tool', label: 'Read', arg: 'index.html', view: { kind: 'read', lines: 2, total: 2, content: '<p>a</p>\n<p>b</p>' }, at: t0 + 3000, ms: 4 },
      { key: 'a2', rail: true, type: 'text', text: `Here it is:\n\n${file}` },
      { key: 'd2', rail: true, type: 'done', reason: 'done', past: 'Baked', secs: 9, at: t0 + 9000, steps: 1, calls: 2 },
    ];
    await p.say({ ...base, ...turnState(raw, false) });
    expect((await p.js(PARTS))[0].lines).toEqual(['Web search | “bun 1.3” | 6 sources', 'Read | index.html | 2 lines']);
    // the times from the turn's start, as its end line gives it (as they read while it worked)
    expect(await p.js(`[...document.querySelectorAll('.l7')].map((e) => e.title)`)).toEqual(['0:01 · 1.2 s', '0:03 · 0.0 s']);
    const srcs = () => p.js(`[...document.querySelectorAll('.src7')].map((a) => a.querySelector('.host').textContent + ' ' + a.getAttribute('href'))`);
    expect(await srcs()).toEqual([1, 2, 3, 4].map((i) => `site${i}.example https://www.site${i}.example/bun`));
    expect(await p.js(`document.querySelector('.src7 .age').textContent`)).toBe('2 days ago');
    expect(await p.js(`document.querySelector('.srcmore').textContent`)).toBe('+ 2 more sources');
    await p.click('.srcmore');
    expect((await srcs()).length).toBe(6);
    expect(await p.js(`document.querySelector('.srcmore').textContent`)).toBe('Show fewer');
    // the pasted file: folded to its first lines, opened by its button; Copy in its code box and nowhere beside the message
    const reply = () => p.js(`(() => { const r = document.querySelector('.reply7'); return { open: r.classList.contains('open'), button: r.querySelector('.more7').textContent, h: Math.round(r.querySelector('.rb').getBoundingClientRect().height) }; })()`);
    const shut = await reply();
    expect(shut).toMatchObject({ open: false, button: 'Show all · 44 lines' });
    await p.click('[data-fold7]');
    const open = await reply();
    expect(open).toMatchObject({ open: true, button: 'Show less' });
    expect(open.h).toBeGreaterThan(shut.h * 2);
    expect(await p.js(`[...document.querySelectorAll('.cp7')].map((b) => b.parentElement.firstElementChild.tagName)`)).toEqual(['PRE']);
    // the box's bar: the reply's tool calls, not its replies; its foot when it was done (14 Dec 2026: no end line under a box)
    expect((await p.js(BAR)).at(-1)).toMatch(/^2 tool calls·9s/);
    const end = await p.js(`[...document.querySelectorAll('#items .bf7')].at(-1).textContent`);
    expect(end).toMatch(/^done \d/);
    expect(end).not.toContain('step');
    expect(await p.js(`document.querySelectorAll('#items .endline').length`)).toBe(0);
    expect(p.got()).toEqual([]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The thinking as it streams (18 Oct 2026, the owner, with three pictures: "fix the thinking too, it moves the whole
// page"; 27 Oct 2026, "NOW EVERUTHING LOOKS CUT OFF"): what streams grows with its text up to ten whole lines (five until
// the card of 4 Dec 2026), its newest at the bottom, and nothing above it moves.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: what streams is ten whole lines at most, its newest in, and nothing above it moves', async () => {
  const p = await openPage();
  try {
    const turnStart = Date.now();
    const at = async (thinking) => {
      await p.say({ ...base, live: { phase: 'working', turnStart, tokens: 50, thinking } });
      return p.js(`(() => { const t = document.querySelector('.ch7.live .tail7'), inner = t.firstElementChild; const r = t.getBoundingClientRect(), last = inner.getBoundingClientRect(), lh = parseFloat(getComputedStyle(t).lineHeight); const you = document.querySelector('.you, .user, [data-key="u1"]'); return { h: Math.round(r.height), lines: r.height / lh, hidden: (last.height - r.height) / lh, lastIn: last.bottom <= r.bottom + 1, head: Math.round(document.querySelector('.ch7.live .l7.live').getBoundingClientRect().top), status: !document.getElementById('status').hidden && Boolean(document.querySelector('#pframe.on > #status')), you: you ? Math.round(you.getBoundingClientRect().top) : null }; })()`);
    };
    const short = await at('The user wants the totals.');
    const long = await at(Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the thinking, about the totals and the rounding in checkout.`).join('\n'));
    const longer = await at(Array.from({ length: 220 }, (_, i) => `Step ${i + 1}: and more.`).join('\n'));
    expect(short.lines).toBeCloseTo(1, 1);
    for (const r of [long, longer]) {
      expect(r.lines).toBeCloseTo(10, 1);
      expect(Math.abs(r.hidden - Math.round(r.hidden))).toBeLessThan(0.05); // the lines cut off above are whole lines
      expect(r.h).toBe(long.h);
      expect(r.head).toBe(short.head);
      expect(r.you).toBe(short.you);
      expect(r.lastIn).toBe(true);
      expect(r.status).toBe(true); // the details at the chat box, in its frame, while it works
    }
    expect(await p.js(`document.querySelector('.ch7.live .tail7').textContent.includes('Step 220: and more.')`)).toBe(true);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The thinking, then the answer as it comes (18 Oct 2026, the owner: "put thinking in a box, i can expand and collapse
// too?"; 27 Oct 2026, the timeline): the line under way says Thinking with its time bar, a press hides what streams and
// that holds for the next reply; the answer as it comes takes the same place, the line then says Writing.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the thinking, then the answer as it comes, under the line under way, hidden by a press and kept so for the next reply', async () => {
  const p = await openPage();
  try {
    const box = () => p.js(`(() => { const part = document.querySelector('.ch7.live'); if (!part) return null; const l = part.querySelector('[data-tail7]'), t = part.querySelector('.tail7'); return { tag: l.querySelector('.vb').textContent, said: [...document.querySelectorAll('#status .ln > .g:not(.ac)')].map((g) => g.textContent.trim()).join(' | '), tail: t ? t.textContent : null, mono: Boolean(t?.classList.contains('w')), h: Math.round(part.getBoundingClientRect().height) }; })()`);
    const lines = (n) => Array.from({ length: n }, (_, i) => `Line ${i + 1} of the thinking.`).join('\n');
    let turnStart = Date.now();
    await p.say({ ...base, live: { phase: 'working', turnStart, stepStart: Date.now() - 4000, firstTokenAt: Date.now() - 3200, tokens: 50, stepTokens: 20, tps: 5, thinking: lines(3), thinkTokens: 20, thinkStart: Date.now() - 4000 } });
    const open = await box();
    expect(open).toMatchObject({ tag: 'Thinking…', said: '20 this step · 50 tokens | 5 tok/s | first word 0.8 s', mono: false });
    expect(open.tail).toContain('Line 3 of the thinking.');
    await p.click('[data-tail7]');
    const shut = await box();
    expect(shut).toMatchObject({ tag: 'Thinking…', tail: null });
    expect(shut.h).toBeLessThan(open.h);
    // Hidden, the part stays one height as the thinking grows.
    await p.say({ ...base, live: { phase: 'working', turnStart, tokens: 90, thinking: lines(40) } });
    expect(await box()).toMatchObject({ tail: null, h: shut.h });
    // The next reply starts hidden too; a press shows it again.
    turnStart += 60_000;
    await p.say({ ...base, live: { phase: 'working', turnStart, tokens: 5, thinking: 'A new thought.' } });
    expect(await box()).toMatchObject({ tag: 'Thinking…', tail: null });
    await p.click('[data-tail7]');
    expect((await box()).tail).toContain('A new thought.');
    // The answer as it comes, the thought still there until the reply ends: Writing, its words counted, in the same place.
    await p.say({ ...base, live: { phase: 'working', turnStart, tokens: 9, stepTokens: 4, thinking: 'A new thought.', text: 'Here it is.', textStart: Date.now() } });
    expect(await box()).toMatchObject({ tag: 'Writing…', said: expect.stringMatching(/^4 this step · 9 tokens/), mono: true, tail: 'Here it is.' });
    const css = Array.from({ length: 60 }, (_, i) => `.part-${i + 1} { padding: ${i}px; }`).join('\n');
    await p.say({ ...base, live: { phase: 'working', turnStart, tokens: 900, text: css } });
    expect(await p.js(`(() => { const t = document.querySelector('.ch7.live .tail7'), last = t.firstElementChild.getBoundingClientRect(); return t.textContent.includes('.part-60 { padding: 59px; }') && last.bottom <= t.getBoundingClientRect().bottom + 1; })()`)).toBe(true);
    await p.click('[data-tail7]');
    expect(await box()).toMatchObject({ tag: 'Writing…', tail: null });
    expect(p.got()).toEqual([]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// hearth sends a tool call in one piece once it is written (21 Nov 2026: a dashboard file written for 5 minutes read
// "Writing… 16 words" the whole time). After 15 s of quiet the line says it is writing its next step, with about how
// much is written at the last reply's speed; before that, and on a service that streams its calls, it is as it was.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a call hearth is still writing says so, with about how much is written', async () => {
  const p = await openPage();
  try {
    const turnStart = Date.now() - 300_000;
    const said = { phase: 'working', turnStart, tokens: 30, text: 'Let me write the dashboard file.', textStart: Date.now() - 201_000 };
    // 200 s quiet at 18 tokens a second: about 3.6k written.
    await p.say({ ...base, live: { ...said, whole: true, lastTokenAt: Date.now() - 200_000, wholeTps: 18 } });
    const EST = `document.querySelector('.ch7.live .est7')?.textContent ?? null`;
    const live = await p.js(LIVE);
    expect(live).toEqual(['Writing its next step…', 'sent in one piece when it is done', expect.stringMatching(/^3m 2\ds$/)]);
    expect(await p.js(EST)).toBe('hearth sends a call whole once it is written: about 3.6k tokens so far, at its last reply’s 18 a second');
    expect(await p.js(`document.querySelector('.ch7.live .tail7')?.textContent ?? null`)).toBe('Let me write the dashboard file.');
    expect((await p.js(STRIP))[0]).toMatch(/~3\.6k this step · 30 tokens \| ~18 tok\/s/);
    // Past the most this step may write (its room: 3k on hearth), the time is a slow or busy server's (25 Nov 2026, the
    // owner's screenshot: "6m 38s · about 12.4k tokens so far"); under it, the guess as before.
    await p.say({ ...base, live: { ...said, whole: true, lastTokenAt: Date.now() - 398_000, wholeTps: 31, room: 3000 } });
    expect([(await p.js(LIVE))[2], await p.js(EST)]).toEqual([expect.stringMatching(/^6m 3\ds$/), 'hearth sends a call whole once it is written: slower than its last reply: the server is slow or busy (this step writes 3.0k tokens at most)']);
    await p.say({ ...base, live: { ...said, whole: true, lastTokenAt: Date.now() - 200_000, wholeTps: 18, room: 6000 } });
    expect(await p.js(EST)).toContain('about 3.6k tokens so far');
    // No speed known yet: the time alone, and its size once it lands.
    await p.say({ ...base, live: { ...said, whole: true, lastTokenAt: Date.now() - 40_000, wholeTps: null } });
    expect([(await p.js(LIVE))[2], await p.js(EST)]).toEqual([expect.stringMatching(/^4\d s$/), 'hearth sends a call whole once it is written: its size shows once it lands']);
    // Under 15 s of quiet, or a service that streams its calls: the answer's own line.
    await p.say({ ...base, live: { ...said, whole: true, lastTokenAt: Date.now() - 5_000, wholeTps: 18 } });
    expect((await p.js(LIVE))[0]).toBe('Writing…');
    await p.say({ ...base, live: { ...said, whole: false, lastTokenAt: Date.now() - 200_000, wholeTps: 18 } });
    expect((await p.js(LIVE))[0]).toBe('Writing…');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// A reply with no words before its call (thinking off) sends nothing at all until the call is whole (21 Nov 2026: a
// dashboard written for 11 minutes read "Waiting… for the model to read what is new" the whole time). Once reading what is
// new should be done, and 15 s more, the line says it is writing; not before, and not while it waits in hearth's line.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a step that has sent nothing past its reading time says it is writing its next step', async () => {
  const p = await openPage();
  try {
    const turnStart = Date.now() - 600_000;
    const step = (more) => ({ ...base, live: { phase: 'working', turnStart, tokens: 30, waiting: true, whole: true, wholeTps: 9, ...more } });
    // Read for about 5 s, then 120 s of nothing: writing, about 1.1k tokens at 9 a second.
    await p.say(step({ stepStart: Date.now() - 125_000, readSecs: 5 }));
    const live = await p.js(LIVE);
    expect(live).toEqual(['Writing its next step…', 'sent in one piece when it is done', expect.stringMatching(/^2m 0\ds$/)]);
    expect(await p.js(`document.querySelector('.ch7.live .est7').textContent`)).toContain('about 1.1k tokens so far');
    // Inside its reading time: reading, how much and about how long, on the line; how far and how long left at the chat box.
    await p.say(step({ stepStart: Date.now() - 2_000, readSecs: 5, readTok: 5100 }));
    expect((await p.js(LIVE)).slice(0, 2)).toEqual(['Reading…', '5.1k tokens of new text · about 5 s']);
    expect((await p.js(STRIP))[0]).toMatch(/^. Reading \| 2\.\dk of 5\.1k tokens \| about [34] s left \|/);
    // Past it (and 15 s more not yet): still reading, the strip says how long it usually takes; never a bare "Waiting…".
    await p.say(step({ stepStart: Date.now() - 12_000, readSecs: 5, readTok: 5100 }));
    expect((await p.js(LIVE)).slice(0, 2)).toEqual(['Reading…', '5.1k tokens of new text · about 5 s']);
    expect((await p.js(STRIP))[0]).toContain('usually 5 s');
    expect(await p.js(`document.querySelector('#status .ln.warn')`)).toBe(null);
    expect(await p.js(`document.querySelector('.ch7.live .warn7')`)).toBe(null);
    // Waiting in hearth's line: says so, and why at the chat box; no reading speed known, or a service that streams its
    // calls: as before.
    await p.say(step({ stepStart: Date.now() - 125_000, readSecs: 5, queued: 'Poseidon is busy' }));
    expect((await p.js(LIVE)).slice(0, 2)).toEqual(['Waiting in line…', 'Poseidon is busy']);
    expect((await p.js(STRIP))[0]).toContain('in line · Poseidon is busy');
    await p.say(step({ stepStart: Date.now() - 125_000, readSecs: null }));
    expect((await p.js(LIVE))[0]).toBe('Reading…');
    await p.say(step({ stepStart: Date.now() - 125_000, readSecs: 5, whole: false }));
    expect((await p.js(LIVE))[0]).toBe('Reading…');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// What it does while nothing has come (16 Dec 2026, the owner: "can we change the ui to include what its actually doing?
// instead of it looking like its frozen?"): the steps to its first word, why it reads so much, where its time comes from,
// a beat while the request is open, and past its usual time a warning with Esc and another server, which goes to the app.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a long read says what it reads, why, and offers another server past its usual time', async () => {
  const p = await openPage();
  try {
    const turnStart = Date.now() - 60_000;
    const step = (more) => ({ ...base, live: { phase: 'working', turnStart, tokens: 30, waiting: true, whole: false, ...more } });
    const card = `(() => { const c = document.querySelector('.ch7.live .cd7'); return c ? { stages: c.querySelector('.stg7')?.textContent ?? null, est: [...c.querySelectorAll('.est7')].map((e) => e.textContent), warn: c.querySelector('.warn7')?.textContent ?? null, button: c.querySelector('[data-else7]')?.textContent ?? null, beat: Boolean(c.querySelector('.hb7')) } : null; })()`;
    // The first step of a session, its time from last session's speed, the whole conversation read.
    await p.say(step({ stepStart: Date.now() - 3_000, readSecs: 13, readTok: 42_000, readSaved: true, readAll: true, wasQueued: true }));
    expect((await p.js(LIVE)).slice(0, 2)).toEqual(['Reading…', '42.0k tokens of conversation · about 13 s']);
    let c = await p.js(card);
    expect(c.stages).toBe('✓ In line›Reading›Writing');
    expect(c.est).toEqual(['The whole conversation: the first step on this server since it opened.', 'Time from this server’s reading speed last session.']);
    expect(c.warn).toBe(null);
    expect(c.beat).toBe(true);
    // Why it reads again, when the app knows.
    await p.say(step({ stepStart: Date.now() - 3_000, readSecs: 19, readTok: 61_000, readWhy: 'the tool list changed' }));
    expect((await p.js(card)).est).toEqual(['It reads more than the new lines: the tool list changed.']);
    // Past its usual time and 15 s more, on hearth: the warning, Esc, and "Try another server"; pressed, it goes to the app.
    await p.say(step({ stepStart: Date.now() - 45_000, readSecs: 12, readTok: 42_000, elsewhere: 'hearth' }));
    c = await p.js(card);
    expect(c.warn).toMatch(/^⚠ Taking longer than usual: 4\d s, usually about 12 s · Esc stops it · Try another server$/);
    expect(c.button).toBe('Try another server');
    await p.js(`document.querySelector('[data-else7]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))`);
    await new Promise((r) => setTimeout(r, 300));
    const sent = () => p.got().filter((m) => m.from === 'socket' && m.t === 'act' && m.do === 'elsewhere').length;
    expect(sent()).toBe(1);
    // The strip over the box says it too (16 Dec 2026, "One line"): amber, how long it usually takes, the same button.
    expect((await p.js(STRIP))[0]).toMatch(/^. Reading \| 41\.6k of 42\.0k tokens \| slower than usual · usually 12 s \| Try another server \| .*1:0\d \| · \| esc to interrupt$/);
    expect(await p.js(`Boolean(document.querySelector('#status .ln.warn'))`)).toBe(true);
    await p.js(`document.querySelector('#status [data-else7]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))`);
    await new Promise((r) => setTimeout(r, 300));
    expect(sent()).toBe(2);
    // With a profile's backup it says so; with neither, Esc only.
    await p.say(step({ stepStart: Date.now() - 45_000, readSecs: 12, readTok: 42_000, elsewhere: 'backup' }));
    expect((await p.js(card)).button).toBe('Send to the backup server');
    await p.say(step({ stepStart: Date.now() - 45_000, readSecs: 12, readTok: 42_000 }));
    c = await p.js(card);
    expect(c.button).toBe(null);
    expect(c.warn).toContain('Esc stops it');
    expect(await p.js(`document.querySelector('#status [data-else7]')`)).toBe(null);
    expect((await p.js(STRIP))[0]).toContain('slower than usual · usually 12 s');
    // No speed known at all: says so, and warns after a minute.
    await p.say(step({ stepStart: Date.now() - 20_000, readSecs: null, readTok: 9_000 }));
    c = await p.js(card);
    expect(c.est).toEqual(['No reading speed known for this server yet: it shows after this reply.']);
    expect(c.warn).toBe(null);
    expect((await p.js(STRIP))[0]).toContain('Reading | 9.0k tokens | no usual time yet');
    await p.say(step({ stepStart: Date.now() - 70_000, readSecs: null, readTok: 9_000 }));
    expect((await p.js(card)).warn).toMatch(/^⚠ Taking longer than usual: 1m 1\ds · Esc stops it$/);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// A picture you attach shows in the window (19 Nov 2026, the owner: "when i attach a screenshot or image, it shows in
// the agentic coder"): the prompt's tray draws each picture as itself over the box (the window server serves only the
// files the app named), a click shows it full size and esc closes it, a sent message shows its pictures, and ⌘V of a
// copied screenshot goes to the app as ctrl+v (its own key for the clipboard's picture) while text still pastes as text.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: an attached picture shows over the box and in the sent message, opens full size, and ⌘V of a picture goes as ctrl+v', async () => {
  const p = await openPage();
  try {
    // a real PNG, 2×2 red, and one the app never named
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
    const shot = join(p.folder, 'Screenshot 2026-11-19 at 9.41.07 AM.png'), other = join(p.folder, 'secret.png');
    writeFileSync(shot, png); writeFileSync(other, png);
    const tray = [{ n: 1, token: '[Image #1]', kind: 'image', name: 'Screenshot 9.41 AM', size: '2×2 · 75 B', file: shot }, { n: 2, token: '[PDF #2]', kind: 'pdf', name: 'invoice.pdf', size: 'PDF · 1 page · 9 KB', file: null }];
    await p.say({ ...base, input: { value: 'what is wrong here? [Image #1] [PDF #2] ', cursor: 40 }, tray });
    for (let i = 0; i < 40 && !(await p.js(`document.querySelector('#tray .pic img')?.complete && document.querySelector('#tray .pic img').naturalWidth > 0`)); i++) await Bun.sleep(50);
    expect(await p.js(`[...document.querySelectorAll('#tray .tcard')].map((c) => c.textContent)`)).toEqual(['[Image #1]Screenshot 9.41 AM2×2 · 75 B', 'PDF[PDF #2]invoice.pdfPDF · 1 page · 9 KB']);
    expect(await p.js(`document.querySelector('#tray .pic img').naturalWidth`)).toBe(2);
    // only what the app named is served
    expect(await p.js(`fetch('/pic?t=' + T + '&f=' + encodeURIComponent(${JSON.stringify(other)})).then((r) => r.status)`)).toBe(404);
    expect(await p.js(`fetch('/pic?f=' + encodeURIComponent(${JSON.stringify(shot)})).then((r) => r.status)`)).toBe(403);
    // typing draws the box again, never the tray's pictures
    await p.js(`window.__img = document.querySelector('#tray .pic img')`);
    await p.say({ ...base, input: { value: 'what is wrong here? [Image #1] [PDF #2] x', cursor: 41 }, tray });
    expect(await p.js(`document.querySelector('#tray .pic img') === window.__img`)).toBe(true);
    // a click: full size; esc closes it and nothing goes to the app
    const keysBefore = p.got().filter((m) => m.from === 'keys').length;
    await p.click('#tray .pic');
    expect(await p.js(`Boolean(document.querySelector('#picfull img'))`)).toBe(true);
    await p.press('Escape', 27);
    expect(await p.js(`Boolean(document.getElementById('picfull'))`)).toBe(false);
    expect(p.got().filter((m) => m.from === 'keys').length).toBe(keysBefore);
    // ⌘V of a copied screenshot: ctrl+v to the app; text: as text
    await p.js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' })); dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
    await p.js(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'hello'); dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
    await Bun.sleep(300);
    const typed = p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    expect(typed).toContain('\x16');
    expect(typed).toContain('\x1b[200~hello\x1b[201~');
    expect(typed).not.toContain('image.png');
    // sent: the message shows its picture; the box's tray is gone
    const u2 = { t: 'user', key: 'u2', text: 'what is wrong here? [Image #1]', cards: ['▣ [Image #1] Screenshot 9.41 AM · 2×2 · 75 B'], pics: [{ n: 1, file: shot, name: 'shot.png' }] };
    await p.say({ ...base, order: [...base.order, 'u2'], items: { u2 }, input: { value: '', cursor: 0 }, tray: [] });
    for (let i = 0; i < 40 && !(await p.js(`document.querySelector('.you .pics .pic img')?.naturalWidth > 0`)); i++) await Bun.sleep(50);
    expect(await p.js(`document.querySelector('.you .pics .pic img').naturalWidth`)).toBe(2);
    expect(await p.js(`document.querySelectorAll('#tray').length`)).toBe(0);
    // nothing makes the window scroll sideways
    expect(await p.js(`document.documentElement.scrollWidth <= innerWidth`)).toBe(true);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// The step under way as a card and the details at the chat box (4 Dec 2026, the owner's picks: "Inline card (Claude
// Code)", the words as the model writes them, every detail, "combine it at the chat box", times shown and every row opened
// and closed, "ensure the model is always shown as what is connected"). The bridge's call words (call-words.mjs callWords).
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the card shows a call as it is written, the strip at the chat box says who answers with the context and the to-do, and Open all opens every line', async () => {
  const p = await openPage();
  try {
    const t0 = Date.now() - 60_000, raw = turnRaw(t0);
    // what hearth's door really sends: the model's file name, which the window shows as hearth 3.0
    const served = { model: 'bonsai-2.5:27b', door: 'poseidon', at: Date.now() };
    const edit = { kind: 'edit', name: 'Edit', path: 'cart.mjs', old: { lines: 1, text: '  Math.floor(x * 100) / 100;' }, new: { lines: 2, text: '  // round, not floor\n  Math.round(x * 100' } };
    const at = (writing, more = {}) => ({ ...base, ...turnState(raw.slice(0, 7), true), served, stats: { ctx: 131072, ctxUsed: 58982 }, todos: [{ text: 'Find the bug', status: 'done' }, { text: 'Fix and test it', status: 'in_progress' }], live: { phase: 'working', turnStart: t0, stepStart: Date.now() - 3000, firstTokenAt: Date.now() - 2300, tokens: 418, stepTokens: 30, tps: 41, writing }, ...more });
    await p.say(at({ name: 'Edit', path: 'cart.mjs', tokens: 30, words: edit }));
    // the card: what it does and on what, its time; the edit's old line, then its new ones as they come
    expect(await p.js(LIVE)).toEqual(['Editing…', 'cart.mjs', expect.stringMatching(/^\d\.\d s$/)]);
    const rows = () => p.js(`[...document.querySelectorAll('.ch7.live .code7.diff > div')].map((r) => [r.className, r.querySelector('.n').textContent, r.querySelector('.t').textContent])`);
    expect(await rows()).toEqual([['del', '', '  Math.floor(x * 100) / 100;'], ['add', '', '  // round, not floor'], ['add', '', '  Math.round(x * 100']]);
    // the strip in the chat box's frame: this step, the request, the speed and the first word; who answers on which
    // server, how full the context is, the to-do under way
    const strip = await p.js(STRIP);
    expect(strip).toEqual([expect.stringMatching(/^. Editing \| 30 this step · 418 tokens \| 41 tok\/s \| first word 0\.7 s \| ☒☐Fix and test it2 of 2 \| 1:0\d \| · \| esc to interrupt$/)]);
    // who answers is the row under the box's, the context the title bar's pill (16 Dec 2026, "One line")
    expect(await p.js(`document.getElementById('modes').textContent`)).toMatch(/hearth 3\.0.*on Poseidon/);
    expect(await p.js(`document.getElementById('uslot').textContent`)).toContain('ctx 45% of 128k');
    // a narrow column (the editor open beside it): the bar, the speed line and the to-do go first, then the numbers;
    // the verb, the clock and esc stay, and nothing is cut
    const kept = (w) => p.js(`(() => { const f = document.getElementById('pframe'); f.style.width = '${w}px'; const l = document.querySelector('#status .ln'); const shown = (e) => getComputedStyle(e).display === 'none' ? '' : [...e.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : shown(n))).join(''); const r = [...l.children].map((c) => shown(c).trim()).filter(Boolean).join(' | '); return { r, cut: l.scrollWidth > l.clientWidth + 1 }; })()`);
    expect(await kept(640)).toEqual({ r: expect.stringMatching(/^. Editing \| 30 this step · 418 tokens \| 41 tok\/s \| 1:0\d \| · \| esc to interrupt$/), cut: false });
    expect(await kept(420)).toEqual({ r: expect.stringMatching(/^. Editing \| 1:0\d \| · \| esc$/), cut: false });
    await p.js(`document.getElementById('pframe').style.width = ''`);
    expect(await p.js(`document.querySelector('#pframe.on > #bottom > #prompt') !== null`)).toBe(true);
    // the model that is connected, where the window names it, and what was asked for in the model menu's head
    // (17 Dec 2026, the owner: the middle pill moved into the model menu)
    expect(await p.js(`document.querySelector('.modes .mn').textContent`)).toBe('hearth 3.0');
    await p.click('[data-act="modelmenu"]');
    expect(await p.js(`[document.getElementById('pillname').textContent, document.getElementById('pill').title]`)).toEqual(['hearth 3.0', 'Asked for Stand-in · answered by hearth 3.0 on Poseidon']);
    await p.press('Escape', 27);
    // a new file: its newest lines with their numbers
    const file = Array.from({ length: 14 }, (_, i) => `line ${27 + i}`).join('\n');
    await p.say(at({ name: 'Write', path: 'test/cart.test.mjs', tokens: 300, words: { kind: 'write', name: 'Write', path: 'test/cart.test.mjs', text: { lines: 40, text: file } } }));
    expect((await p.js(LIVE)).slice(0, 2)).toEqual(['Writing…', 'cart.test.mjs']);
    expect((await rows()).map((r) => r[1])).toEqual(['31', '32', '33', '34', '35', '36', '37', '38', '39', '40']);
    // Open all opens every line of the reply's steps (the group's too); Close all closes them
    await p.say(at(null, { live: { phase: 'idle' } }));
    await p.say({ ...base, ...turnState(raw, false), served });
    const open = () => p.js(`[document.querySelectorAll('#items .l7[data-r7]').length, document.querySelectorAll('#items .l7.op').length, document.querySelectorAll('#items .det7').length]`);
    expect((await open()).slice(1)).toEqual([0, 0]);
    await p.click('[data-all7="open"]');
    const [lines, opened, details] = await open();
    expect([opened, details]).toEqual([lines, lines]);
    await p.click('[data-all7="close"]');
    expect((await open()).slice(1)).toEqual([0, 0]);
    // the reply over: no strip at rest (14 Dec 2026), the line under the box says who answered; another model picked: its
    // own name again
    expect(await p.js(STRIP)).toEqual([]);
    expect(await p.js(`document.querySelector('.modes').textContent`)).toContain('hearth 3.0\u00a0on Poseidon·~/project');
    await p.say({ ...base, ...turnState(raw, false), served: null, modelName: 'claude-opus-5-5' });
    await p.click('[data-act="modelmenu"]');
    expect(await p.js(`document.getElementById('pillname').textContent`)).toBe('claude-opus-5-5');
    await p.press('Escape', 27);
    expect(p.got()).toEqual([]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 8 Dec 2026, the owner, with a screenshot of the strip reading "Explore… request 9:32 | running 0:00 0 tokens" and the bar
// "0 steps · 9:32" while an explore helper (the app's search first, on hearth) took its 30th step: "i see no progress // or
// is it working?". Their pick: while helpers work, the strip shows their time, steps and tokens; the bar counts their steps.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: while helpers work the strip shows their time, steps and tokens and the bar their steps; after them, as before', async () => {
  const p = await openPage();
  try {
    const t0 = Date.now() - 572_000, ask = [{ key: 'u2', type: 'user', text: 'run its tests', cards: [] }];
    const running = { label: 'Explore', arg: 'its tests, handed to a helper first · 30 steps · Read(~/project/src)' };
    const helper = (n, more = {}) => ({ kind: 'Explore', started: t0 + 1000, steps: 30, tokens: 12400, last: 'Read(~/project/src)', lastAt: Date.now() - 4000, ...more, ...n });
    // the screenshot's state: helpers sent before the conversation's first reply, so no step of its own has started
    const at = (raw, live) => ({ ...base, ...turnState(raw, true), live: { phase: 'working', turnStart: t0, stepStart: null, tokens: 0, waiting: true, ...live } });
    await p.say(at(ask, { running, helpers: [helper()] }));
    let strip = await p.js(STRIP);
    expect(strip[0]).toMatch(/^. Explore \| helper 9:3\d \| 30 steps \| 12\.4k tokens \| Read\(~\/project\/src\) \| .*9:3\d \| · \| esc to interrupt$/);
    expect(strip[0]).not.toContain('running');
    expect(await p.js(BAR)).toEqual([expect.stringMatching(/^0 tool calls·30 helper steps·9:3\dOpen all·Close all$/)]);
    expect(await p.js(LIVE)).toEqual(['Explore…', running.arg, expect.stringMatching(/^9m 3\ds$/)]);
    // three side by side, the first ended: between the others' steps the card and the strip name the step that came last,
    // not "Waiting… for the model"; the ended one is a step of the reply's own
    const ended = { key: 'x1', rail: true, type: 'tool', label: 'Explore', arg: 'where it is, handed to a helper first', view: { kind: 'agent', steps: 12, secs: 300, reason: 'done', content: 'found it' }, at: t0 + 2000, ms: 300_000 };
    await p.say(at([...ask, ended], { running: null, helpers: [helper({ steps: 31, tokens: 13000, lastAt: Date.now() - 9000 }), helper({ steps: 14, tokens: 7100, last: 'Search(cart.test)', lastAt: Date.now() - 2000, started: t0 + 1500 })] }));
    strip = await p.js(STRIP);
    expect(strip[0]).toMatch(/^. Explore \| 2 helpers 9:3\d \| 45 steps \| 20\.1k tokens \| Search\(cart\.test\) \| .*9:3\d \| · \| esc to interrupt$/);
    expect(await p.js(LIVE)).toEqual(['Explore…', 'Search(cart.test)', expect.stringMatching(/^9m 3\ds$/)]);
    expect(await p.js(BAR)).toEqual([expect.stringMatching(/^1 tool call·45 helper steps·9:3\dOpen all·Close all$/)]);
    // the helpers done (or one in the background, which the conversation does not wait for: bridge.mjs leaves it out): a
    // command of the conversation's own shows as before, its time from when its step began
    await p.say(at([...ask, ended], { running: { label: 'Bash', arg: 'bun test' }, stepStart: Date.now() - 5000, tokens: 420, helpers: null }));
    strip = await p.js(STRIP);
    expect(strip[0]).toMatch(/^. Testing \| running 0:0\d \| 420 tokens \| .*9:3\d \| · \| esc to interrupt$/);
    expect(strip[0]).not.toContain('helper');
    expect(await p.js(BAR)).toEqual([expect.stringMatching(/^1 tool call·9:3\dOpen all·Close all$/)]);
    expect(p.got()).toEqual([]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 7 Dec 2026, the owner's pick "B · Like phone widgets": /connections in the window is a page of real cards (bridge.mjs
// sends the board as data), the one that needs you red with its fix; a click opens a card or its fix, and the key field
// is a real field whose key goes once, with Enter or Check & save, never drawn back.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: /connections is cards; the refused key’s fix and the key field send what the app needs', async () => {
  const p = await openPage();
  try {
    const cards = [
      { id: 'hearth', group: 'model', title: 'hearth', tag: '••8CfY', state: 'bad', big: 'Refused its key', line: 'employee.hearth.monster · hearth', says: 'Reached in 101 ms, but the API key was not accepted', hint: 'It answered, so the address is right: only the key is wrong.', fix: { label: 'Paste a new key', kind: 'key', at: 'hearth → Tools → API → Keys' }, jobs: ['Main conversation', '/btw'], inUse: true },
      { id: 'claude', group: 'model', title: 'Claude API', tag: '••FwAA', state: 'ok', big: 'Working', line: 'api.anthropic.com · claude-opus-5-5', says: 'answered in 240 ms', fix: null, jobs: [], inUse: false },
      { id: 'mcp:hearth', group: 'tools', title: 'hearth', tag: 'MCP', state: 'ok', big: '58 tools', line: 'employee.hearth.monster', says: '45 only read · 13 may change things · each asks first', fix: null, jobs: [], inUse: false },
    ];
    const jobs = [{ id: 'main', label: 'Main conversation', service: 'hearth', model: 'hearth' }, { id: 'btw', label: '/btw', service: 'hearth', model: 'hearth-2b' }];
    const board = { cards, jobs, sum: { bad: 1, ok: 2, off: 0, busy: 0, unknown: 0 }, index: 0, view: 'board', keyFor: null, typed: 0, note: null };
    await p.say({ ...base, panel: { kind: 'connections', rows: [], board } });
    expect(await p.js(`[...document.querySelectorAll('.ccard .nm')].map((e) => e.textContent)`)).toEqual(['hearth', 'Claude API', 'hearth']);
    expect(await p.js(`document.querySelector('.cboard .chd .sum').textContent`)).toBe('1 needs you · 2 working');
    expect(await p.js(`document.querySelector('.ccard.bad .big').textContent`)).toBe('Refused its key');
    expect(await p.js(`document.querySelector('.ccard.on')?.dataset.ccard`)).toBe('hearth');
    expect(await p.js(`document.querySelector('.cjobs').textContent`)).toContain('Main conversation · hearth, /btw · hearth-2b');
    await p.click('[data-cfix="hearth"]');
    await p.click('[data-ccard="claude"]');
    await p.click('[data-cact="conn-check"]');
    // The key field: what is typed stays in the field (and out of the page's state); Enter sends it once.
    await p.say({ ...base, panel: { kind: 'connections', rows: [], board: { ...board, view: 'key', keyFor: 'hearth' } } });
    expect(await p.js(`document.querySelector('.ckeyf .where').textContent`)).toContain('hearth → Tools → API → Keys');
    expect(await p.js(`document.activeElement?.id`)).toBe('ckey');
    await p.type('hk_test_0123456789');
    await p.say({ ...base, panel: { kind: 'connections', rows: [], board: { ...board, view: 'key', keyFor: 'hearth', note: 'still here' } } });
    expect(await p.js(`document.getElementById('ckey').value`)).toBe('hk_test_0123456789'); // a new state keeps it
    await p.press('Enter', 13);
    await Bun.sleep(200);
    const acts = p.got().filter((m) => m.from === 'socket' && m.t === 'act').map(({ from, t, ...m }) => m);
    expect(acts).toEqual([
      { do: 'conn-card', id: 'hearth', open: true },
      { do: 'conn-card', id: 'claude', open: true },
      { do: 'conn-check' },
      { do: 'conn-key', key: 'hk_test_0123456789' },
    ]);
    // nothing typed in the field reached the app as keys
    expect(p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('')).not.toContain('hk_test');
    expect(await p.js(`document.getElementById('ckey').value`)).toBe('');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 7 Dec 2026, the owner's pick "A1 · Meter": the ctx pop-up changes the context window. The meter (used, where it cleans
// up, the service's limit) and the sizes; a click on one sends it; a size past the limit is crossed and sends nothing.
// 12 Dec 2026 (the owner: "raise it to 131 as the default now / ensure i can change it here fully, based on hearth"): hearth
// at 128k by default, every size to 128k picked with a click; and a key hearth holds at 64k still shows 64k as its most.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the ctx pop-up shows the window’s meter and changes it with a click', async () => {
  const p = await openPage();
  try {
    const { windowView } = await import('../src/app/context-window.mjs');
    const sizes = async () => p.js(`[...document.querySelectorAll('.cwseg button')].map((b) => [b.firstChild.textContent, b.disabled, b.className])`);
    const show = async (ctx, limit, used, cleanAt) => {
      const win = windowView({ ctx, used, cleanAt, limit, service: 'employee.hearth.monster', hearth: true });
      const meter = { remote: true, state: 'on', name: 'hearth', where: 'employee.hearth.monster', ctx, ctxUsed: used, pct: win.pct, ctxWord: win.sizes.find((x) => x.on)?.word, win };
      await p.say({ ...base, meter });
    };
    // hearth's default, 128k: every size to it can be picked, 256k is past what hearth takes
    await show(131072, 131072, 40776, 114278);
    await p.click('[data-act="usage"]');
    const card = await p.js(`document.getElementById('ucard').textContent`);
    expect(card).toContain('31%');
    expect(card).toContain('40,776 of 131,072 tokens');
    expect(card).toContain('73,502 to go');
    expect(card).toContain('hearth’s limit 128k');
    expect(card).toContain('The most hearth takes.');
    expect(await sizes()).toEqual([['16k', false, ''], ['32k', false, ''], ['64k', false, ''], ['128k', false, 'on'], ['256k', true, '']]);
    await p.click('[data-ctxset="262144"]'); // crossed out: nothing
    await p.click('[data-ctxset="131072"]'); // the one in use: nothing
    await p.click('[data-ctxset="65536"]'); // down to 64k: sent
    let acts = p.got().filter((m) => m.from === 'socket' && m.t === 'act').map(({ from, t, ...m }) => m);
    expect(acts).toEqual([{ do: 'ctx-set', n: 65536 }]);
    // a key hearth holds at 64k: its door says 65,536, so 64k is the most and 128k is crossed out
    await show(65536, 65536, 6965, 40550);
    expect(await sizes()).toEqual([['16k', false, ''], ['32k', false, ''], ['64k', false, 'on'], ['128k', true, ''], ['256k', true, '']]);
    expect(await p.js(`document.getElementById('ucard').textContent`)).toContain('hearth’s limit 64k');
    await p.click('[data-ctxset="131072"]'); // crossed out: nothing more
    await p.click('[data-ctxset="32768"]');
    acts = p.got().filter((m) => m.from === 'socket' && m.t === 'act').map(({ from, t, ...m }) => m);
    expect(acts).toEqual([{ do: 'ctx-set', n: 65536 }, { do: 'ctx-set', n: 32768 }]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 11 Dec 2026, the owner: "i want to be able to move these around / make sure its natural". A tab dragged along the strip in
// a real browser, its path recorded frame by frame: it lifts only past 4 px (a press that does not move is a click), keeps
// the same place under the pointer all the way, the others slide aside one by one, and it lands with no jump; the order
// is the server's after (⌘ numbers follow), the moved tab is shown; esc puts one back; ⌃⇧PageUp moves the shown one.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a tab drags to another place naturally, and the order holds', async () => {
  const p = await openPage();
  try {
    await p.say(base);
    await p.click('[data-act="newtab"]');
    await p.click('[data-act="newtab"]');
    const ids = () => p.js(`[...document.querySelectorAll('.ctab')].map((t) => Number(t.dataset.tab))`);
    for (let i = 0; i < 80 && (await ids()).length < 3; i++) await Bun.sleep(50);
    expect(await ids()).toEqual([1, 2, 3]);
    const box = (i) => p.js(`(() => { const r = document.querySelectorAll('.ctab')[${i}].getBoundingClientRect(); return { l: r.left, r: r.right, y: r.top + r.height / 2, w: r.width }; })()`);
    const shown = () => p.js(`Number(document.querySelector('.ctab.on')?.dataset.tab)`);
    const mouse = (type, x, y) => p.on('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    // a press that moves 2 px is still a click: tab 1 shown, nothing lifted
    const b0 = await box(0);
    await mouse('mouseMoved', b0.l + 40, b0.y); await mouse('mousePressed', b0.l + 40, b0.y);
    await mouse('mouseMoved', b0.l + 42, b0.y);
    expect(await p.js(`Boolean(document.querySelector('.ctab.lift'))`)).toBe(false);
    await mouse('mouseReleased', b0.l + 42, b0.y); await Bun.sleep(300);
    expect(await shown()).toBe(1);
    expect(await ids()).toEqual([1, 2, 3]);
    // Tab 1 dragged past tab 3's middle, 6 px a frame, the page sampling every frame (rAF) the lifted tab's left edge and
    // the others' places.
    await p.js(`(() => { window.__path = []; const go = () => { const ts = [...document.querySelectorAll('.ctab')]; window.__path.push({ at: performance.now(), lifted: document.querySelector('.ctab.lift')?.getBoundingClientRect().left ?? null, lefts: ts.map((t) => t.getBoundingClientRect().left), ids: ts.map((t) => Number(t.dataset.tab)) }); if (window.__path.length < 2000) requestAnimationFrame(go); }; requestAnimationFrame(go); })()`);
    const b2 = await box(2);
    const grab = b0.l + 40;
    await mouse('mousePressed', grab, b0.y);
    const follow = [];
    const end = grab + (b2.l - b0.l) + 12; // a little past where it is held, at the strip's end
    for (let x = grab; x <= end; x += 6) {
      await mouse('mouseMoved', x, b0.y);
      const left = await p.js(`document.querySelector('.ctab.lift')?.getBoundingClientRect().left ?? null`);
      if (left != null) follow.push(left - x);
    }
    expect(follow.length).toBeGreaterThan(10);
    // the same place under the pointer every step (held inside the strip at its end only)
    const held = follow.slice(0, -3);
    expect(Math.max(...held) - Math.min(...held)).toBeLessThan(1);
    expect(Math.abs(held[0] - (b0.l - grab))).toBeLessThan(1);
    // the two it passed have slid left by its width (their transition ends within a few frames)
    await Bun.sleep(300);
    const slid = await p.js(`[...document.querySelectorAll('.ctab')].map((t) => t.style.transform)`);
    expect(slid[1]).toMatch(/^translateX\(-\d/);
    expect(slid[2]).toMatch(/^translateX\(-\d/);
    const before = await p.js(`document.querySelector('.ctab.lift').getBoundingClientRect().left`);
    await mouse('mouseReleased', end, b0.y);
    await Bun.sleep(700);
    const path = await p.js(`window.__path.splice(0)`);
    expect(await ids()).toEqual([2, 3, 1]);
    expect(await shown()).toBe(1);
    // landing: from where it was let go to its new slot, never a jump of more than 40 px in one frame, and where it
    // ends drawn again is where it glided to
    const landed = path.filter((f) => f.at > 0);
    const glide = landed.map((f) => (f.ids[0] === 1 ? f.lefts[0] : f.ids.indexOf(1) >= 0 ? f.lefts[f.ids.indexOf(1)] : null)).filter((v) => v != null);
    let jump = 0;
    for (let i = 1; i < glide.length; i++) jump = Math.max(jump, Math.abs(glide[i] - glide[i - 1]));
    expect(jump).toBeLessThan(Math.max(40, Math.abs(before - (await box(2)).l) / 2 + 1));
    expect(Math.abs(glide.at(-1) - (await box(2)).l)).toBeLessThan(1);
    // the server keeps it: ⌘1 is tab 2 now, and the moved tab says ⌘3
    expect(await p.js(`document.querySelectorAll('.ctab')[2].querySelector('.k').textContent`)).toBe('⌘3');
    await Bun.sleep(300);
    expect(await ids()).toEqual([2, 3, 1]);
    // esc while dragging puts it back
    const c0 = await box(0);
    await mouse('mouseMoved', c0.l + 30, c0.y); await mouse('mousePressed', c0.l + 30, c0.y);
    for (let x = c0.l + 30; x < c0.l + 30 + c0.w * 1.6; x += 8) await mouse('mouseMoved', x, c0.y);
    expect(await p.js(`Boolean(document.querySelector('.ctab.lift'))`)).toBe(true);
    await p.press('Escape', 27);
    await mouse('mouseReleased', c0.l + 30 + c0.w * 1.6, c0.y);
    await Bun.sleep(500);
    expect(await ids()).toEqual([2, 3, 1]);
    // ⌃⇧PageUp: the shown tab (1, at the end) one place to the left
    for (const t of ['rawKeyDown', 'keyUp']) await p.on('Input.dispatchKeyEvent', { type: t, key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33, modifiers: 2 | 8 });
    await Bun.sleep(400);
    expect(await ids()).toEqual([2, 1, 3]);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 90_000);

// The redesign (11 Dec 2026, the owner's picks: one rail + tabs on top, the pages inside the window, Agents, Review, Git and
// ⌘K): each place opens from the rail over the chat, a tab click is the chat again; Review keeps and undoes a hunk in the
// real repo; the keys are not the conversation's while a place is in front; ⌘B folds the rail to icons.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the rail opens Agents, Review, Git and a hub page over the chat; Review keeps and undoes a hunk; ⌘K finds places; ⌘B folds the rail', async () => {
  const p = await openPage();
  const { execSync } = await import('node:child_process');
  const sh = (c) => String(execSync(c, { cwd: p.folder, stdio: 'pipe' }));
  sh('git init -q && git config user.email t@example.com && git config user.name t && printf "a\\nb\\nc\\nd\\ne\\nf\\ng\\nh\\ni\\nj\\nk\\n" > cart.mjs && git add cart.mjs && git commit -qm first');
  sh('printf "a\\nB\\nc\\nd\\ne\\nf\\ng\\nh\\ni\\nJ\\nk\\n" > cart.mjs && printf "new\\n" > fresh.txt');
  const until = async (expr) => { for (let i = 0; i < 80; i++) { if (await p.js(expr)) return true; await Bun.sleep(60); } return false; };
  try {
    await p.say(base);
    // the slim title bar: the model, and ⌘K on the right; its old buttons are gone
    expect(await p.js(`[document.getElementById('tb').getBoundingClientRect().height, document.querySelectorAll('#tb .bb').length, Boolean(document.querySelector('#tb .kbtn'))]`)).toEqual([44, 0, true]);
    // Agents: a card for the one tab, shown
    await p.click('[data-place="agents"]');
    expect(await until(`document.querySelectorAll('#agboard .agc').length === 1`)).toBe(true);
    expect(await p.js(`[document.getElementById('pview').hidden, document.querySelector('#agboard .agc .s').textContent.split(' · ')[0], document.querySelector('[data-place="agents"]').classList.contains('on')]`)).toEqual([false, 'shown', true]);
    // the keys are not the conversation's while a place is in front; esc is the chat again
    await p.type('zz');
    expect(p.got().filter((m) => m.from === 'keys')).toEqual([]);
    await p.press('Escape', 27);
    expect(await p.js(`document.getElementById('pview').hidden`)).toBe(true);
    // Review: the two hunks and the new file; Keep stages the first, Undo puts the second back (a copy kept first)
    await p.click('[data-place="review"]');
    expect(await until(`document.querySelectorAll('.hunk [data-rvkeep]').length === 2`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('[data-rvfile]')].map((e) => e.dataset.rvfile)`)).toEqual(['cart.mjs', 'fresh.txt', 'got.jsonl', 'stand-in.mjs', 'state.json']);
    await p.click('[data-rvkeep]');
    expect(await until(`document.querySelectorAll('.hunk.kept').length === 1`)).toBe(true);
    expect(sh('git diff --cached --numstat')).toBe('1\t1\tcart.mjs\n');
    await p.click('[data-rvundo]');
    expect(await until(`document.querySelectorAll('[data-rvundo]').length === 0`)).toBe(true);
    expect(sh('cat cart.mjs').split('\n').slice(0, 11).join('')).toBe('aBcdefghijk');
    expect(sh(`ls "$AGENTIC_HOME/window/undone" 2>/dev/null || ls ${JSON.stringify(process.env.AGENTIC_HOME ?? '')}/window/undone`).trim().length > 0).toBe(true);
    // Commit… goes to the conversation as a message (the app's own checks hold), and the chat is shown
    await p.click('[data-rv="commit"]');
    expect(p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('')).toContain('Commit the changes I kept');
    expect(await p.js(`document.getElementById('pview').hidden`)).toBe(true);
    // Git: the branch and its commit, no remote
    await p.click('[data-place="git"]');
    expect(await until(`Boolean(document.querySelector('.branch b'))`)).toBe(true);
    expect(await p.js(`[document.querySelector('.branch b').textContent.length > 0, document.querySelector('.box.wide .li .lt').textContent]`)).toEqual([true, 'first']);
    // a hub page inside the window
    await p.click('[data-place="p:memory"]');
    expect(await until(`/\\/memory$/.test(document.querySelector('.pframe-page')?.src ?? '')`)).toBe(true);
    // a tab click is the chat again
    await p.click('[data-tab]');
    expect(await p.js(`[document.getElementById('pview').hidden, document.querySelector('[data-place="chat"]').classList.contains('on')]`)).toEqual([true, true]);
    // ⌘K finds a place: "agen" first is Agents, enter opens it
    await p.click('[data-act="find"]');
    await p.type('agen');
    expect(await p.js(`document.querySelector('.pal .o.on .ow').textContent`)).toBe('Agents');
    await p.press('Enter', 13);
    expect(await p.js(`[Boolean(document.getElementById('palscrim')), document.getElementById('pview').hidden]`)).toEqual([false, false]);
    // ⌘B: icons only, kept; again: the names
    await p.on('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'b', code: 'KeyB', windowsVirtualKeyCode: 66, modifiers: 4 });
    await p.on('Input.dispatchKeyEvent', { type: 'keyUp', key: 'b', code: 'KeyB', windowsVirtualKeyCode: 66, modifiers: 4 });
    expect(await until(`document.getElementById('rail').getBoundingClientRect().width === 52`)).toBe(true);
    expect(await p.js(`localStorage.getItem('rail-folded')`)).toBe('1');
    // the fold you make glides: its width sampled every frame goes one way only, over several frames, to 188
    const path = await p.js(`new Promise((done) => { const w = []; const rail = document.getElementById('rail'); document.querySelector('[data-act="fold"]').click(); const t0 = performance.now(); const tick = () => { w.push(Math.round(rail.getBoundingClientRect().width)); if (performance.now() - t0 < 400) requestAnimationFrame(tick); else done(w); }; requestAnimationFrame(tick); })`);
    expect(path.at(-1)).toBe(188);
    expect(path.every((w, i) => i === 0 || w >= path[i - 1])).toBe(true);
    expect(new Set(path.filter((w) => w > 52 && w < 188)).size).toBeGreaterThanOrEqual(4);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 90_000);

// 14 Dec 2026 (the owner: "update the agentic coder ui too, so i can choose between api or a local model on the mac"):
// 16 Dec 2026, the Agentic Coder to-do's #3 (the owner's picks: 3 keys in total, any mix of hearth and Claude; at 3, "+ Add"
// asks which to swap out; /model and /connections whole inside the top pop-up with ← back).
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: every key in one list, 3 at most, a 4th swaps one out; on hearth a Claude key switches back on it', async () => {
  const p = await openPage();
  try {
    const sent = () => p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    const claudeKeys = [{ id: 'claude', name: 'Personal', end: 'FwAA', saved: true }, { id: 'claude-2', name: 'Work', end: '9Qk2', saved: false }];
    const acct = { on: true, hearth: { end: 'h9Zq' }, tools: { name: 'hearth', state: 'connected', count: 57 }, claude: { name: 'Personal', end: 'FwAA' }, claudeKeys };
    await p.say({ ...base, usage: null, acct });
    await p.click('#aslot .abox');
    // on hearth: hearth's row, then BOTH Claude keys (before, only the saved one), 3 of 3
    expect(await p.js(`document.querySelector('#kpop .hd').textContent`)).toBe('API keys · 3 of 3click one to switch');
    expect(await p.js(`[...document.querySelectorAll('#kpop [data-kuse]')].map((r) => r.querySelector('.l').textContent)`)).toEqual(['Personal', 'Work']);
    expect(await p.js(`document.querySelector('#kpop .it[data-khearth]').getAttribute('aria-checked')`)).toBe('true');
    // the saved one can't be removed; the other can
    expect(await p.js(`[...document.querySelectorAll('#kpop [data-kdel]')].map((b) => b.dataset.kdel)`)).toEqual(['claude-2']);
    // a Claude key from hearth: it becomes the Claude API's key, then the window goes back to the Claude API
    await p.click('#kpop [data-kuse="claude-2"]');
    expect(sent()).toContain('/key use claude-2\r/remote claude\r');
    // at 3, Add asks which to swap out: only a key not in use and not the saved one
    await p.click('#aslot .abox');
    expect(await p.js(`document.querySelector('#kpop [data-kadd]')`)).toBe(null);
    await p.click('#kpop [data-kswap]');
    expect(await p.js(`document.querySelector('#kpop .hd').textContent`)).toBe('API keys · 3 of 3pick one to swap out');
    expect(await p.js(`[...document.querySelectorAll('#kpop [data-kswapout]')].map((r) => r.dataset.kswapout)`)).toEqual(['claude-2']);
    // ← Back goes back to the list
    await p.click('#kpop [data-kswapback]');
    expect(await p.js(`Boolean(document.querySelector('#kpop [data-kswap]'))`)).toBe(true);
    await p.click('#kpop [data-kswap]');
    await p.click('#kpop [data-kswapout="claude-2"]');
    expect(sent()).toContain('/key remove claude-2\r');
    expect(sent()).not.toContain('/key add');
    // once the app has removed it (the question answered there), the new key's row opens: on the Claude API first
    await p.say({ ...base, usage: null, acct: { ...acct, claudeKeys: [claudeKeys[0]] } });
    await Bun.sleep(100);
    expect(sent()).toMatch(/\/key remove claude-2\r.*\/remote claude\r\/key add\r$/s);
    // under 3: "+ Add a Claude API key" (from hearth: the Claude API first)
    await p.click('#aslot .abox');
    expect(await p.js(`document.querySelector('#kpop .hd').textContent`)).toBe('API keys · 2 of 3click one to switch');
    await p.click('#kpop [data-kadd]');
    expect(sent()).toMatch(/\/remote claude\r\/key add\r$/);
    // on the Claude API with 2 keys and hearth's: one list of 3, the month beside each Claude key
    const keys = [
      { n: 1, id: 'claude', name: 'Personal', end: 'FwAA', orgEnd: '284a', month: 1.66, inUse: true, checking: false },
      { n: 2, id: 'claude-2', name: 'Work', end: '9Qk2', orgEnd: 'c0de', month: 0, inUse: false, checking: false },
    ];
    const usage = { spent: 1.66, cap: null, resetsOn: Date.UTC(2026, 11, 1), month: 'November', today: 1.66, window: 0, last14: Array(14).fill(0), modelName: 'Opus 5.5', account: { pending: false, orgEnd: '284a', earlier: 0, name: 'Personal', own: false }, keys };
    await p.say({ ...base, usage, acct: { ...acct, on: false } });
    await p.click('#aslot .abox');
    expect(await p.js(`document.querySelector('#kpop .hd').textContent`)).toBe('API keys · 3 of 3click one to switch');
    expect(await p.js(`[...document.querySelectorAll('#kpop [data-kuse]')].map((r) => r.querySelector('.m').textContent)`)).toEqual(['$1.66', '$0.00']);
    expect(await p.js(`Boolean(document.querySelector('#kpop [data-kswap]'))`)).toBe(true);
    await p.press('Escape', 27);
    await p.on('Emulation.setDeviceMetricsOverride', { width: 900, height: 860, deviceScaleFactor: 1, mobile: false });
    await p.click('#aslot .abox');
    expect(await p.js(`(() => { const k = document.getElementById('kpop').getBoundingClientRect(); return { sideways: document.documentElement.scrollWidth > innerWidth, inside: k.right <= innerWidth }; })()`)).toEqual({ sideways: false, inside: true });
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: /model and /connections open whole inside the model pop-up, with ← Back; the prompt stays below', async () => {
  const p = await openPage();
  try {
    const sent = () => p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    const models = [{ id: 'hearth', word: 'hearth', name: 'hearth', where: 'employee.hearth.monster', on: true }];
    await p.say({ ...base, models, local: [], efforts: [], effortLevel: null });
    // the menu opens from the model's button in the title bar's middle (18 Dec 2026, the owner: the middle pill moved into the menu)
    await p.click('[data-act="modelmenu"]');
    await p.click('#mdrop [data-run="/model"]');
    // the command went, and the pop-up stays open
    expect(sent()).toContain('/model\r');
    expect(await p.js(`Boolean(document.getElementById('mdrop'))`)).toBe(true);
    // the app's panel arrives: drawn inside the pop-up, not in the prompt's place
    const rows = ['Pick a model', '❯ hearth 4.0   employee.hearth.monster', '  hearth 3.0   employee.hearth.monster'].map((t) => [[t, null, null, 0]]);
    await p.say({ ...base, models, local: [], efforts: [], effortLevel: null, panel: { kind: 'model', rows } });
    expect(await p.js(`document.querySelector('#mdrop.mpanel .hd').textContent`)).toContain('Every model and its settings');
    expect(await p.js(`document.querySelector('#mdrop.mpanel #panel').textContent`)).toContain('hearth 4.0');
    expect(await p.js(`document.querySelectorAll('#panel').length`)).toBe(1);
    expect(await p.js(`Boolean(document.querySelector('#bottom #panel'))`)).toBe(false);
    // inside the window, taller than the menu
    expect(await p.js(`(() => { const r = document.getElementById('mdrop').getBoundingClientRect(); return r.right <= innerWidth && r.bottom <= innerHeight && r.width > 400; })()`)).toBe(true);
    // ← Back: esc to the app (its panel closes), the menu again
    await p.click('#mdrop [data-mback]');
    expect(sent().endsWith('\x1b')).toBe(true);
    await p.say({ ...base, models, local: [], efforts: [], effortLevel: null });
    expect(await p.js(`Boolean(document.querySelector('#mdrop [data-run="/connections"]'))`)).toBe(true);
    // /connections the same way; esc goes back one level, then closes
    await p.click('#mdrop [data-run="/connections"]');
    expect(sent()).toContain('/connections\r');
    await p.say({ ...base, models, local: [], efforts: [], effortLevel: null, panel: { kind: 'connections', rows: ['Connections', '  hearth · connected'].map((t) => [[t, null, null, 0]]) } });
    expect(await p.js(`document.querySelector('#mdrop.mpanel .hd').textContent`)).toContain('Connections');
    await p.press('Escape', 27);
    expect(sent().endsWith('\x1b')).toBe(true);
    await p.say({ ...base, models, local: [], efforts: [], effortLevel: null });
    expect(await p.js(`Boolean(document.querySelector('#mdrop:not(.mpanel)'))`)).toBe(true);
    await p.press('Escape', 27);
    expect(await p.js(`Boolean(document.getElementById('mdrop'))`)).toBe(false);
    // a model picked in the panel closes it in the app: the pop-up closes with it
    await p.click('[data-act="modelmenu"]');
    await p.click('#mdrop [data-run="/model"]');
    await p.say({ ...base, models, local: [], efforts: [], effortLevel: null, panel: { kind: 'model', rows } });
    await p.say({ ...base, models, local: [], efforts: [], effortLevel: null });
    await Bun.sleep(50);
    expect(await p.js(`Boolean(document.getElementById('mdrop'))`)).toBe(false);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 14 Dec 2026 (the owner: "update the agentic coder ui too, so i can choose between api or a local model on the mac"),
// redone 16 Dec 2026 as one quick switcher (the owner's picks "1 · Full redesign", one list in two groups, Get, design
// "B", "ensure everything is aligned, centred"): Services then This Mac in one list, ✓ on the one in use, each row's
// place, state and speed; typing filters, esc clears then closes; Get runs /model <id> get; ←→ change the effort and
// the button says it; every part starts and ends the same distance from the menu's edges.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the model menu is one list of services and this Mac\'s models, filtered by typing, with Get and the effort, all aligned', async () => {
  const p = await openPage();
  try {
    const models = [{ id: 'hearth', word: 'hearth', name: 'hearth-4.0', where: 'employee.hearth.monster', on: true, st: 'online', ms: 420, ctx: '256k' }, { id: 'claude', word: 'claude', name: 'claude-opus-5-5', where: 'Claude API', on: false, ctx: '1M' }];
    const local = [
      { id: 'bonsai25', name: 'Bonsai 2.5 27B', by: 'Prism ML', gb: '7.5 GB', ready: true, write: 13.8, read: 53, on: false, setup: null },
      { id: 'qwen', name: 'Qwen3.5 9B', by: 'Qwen', gb: '6.9 GB', ready: false, write: 18.1, read: 190, on: false, setup: 'coding setup --model qwen' },
    ];
    const efforts = [{ id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }];
    await p.say({ ...base, modelName: 'hearth-4.0', models, local, efforts, effortLevel: 'high' });
    const sent = () => p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    const rows = () => p.js(`[...document.querySelectorAll('#mdrop .it')].map((i) => i.querySelector('.l').textContent + (i.getAttribute('aria-checked') === 'true' ? ' ✓' : ''))`);
    const text = (sel) => p.js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`);
    // the menu's head: the model's pill, moved here from the title bar's middle (17 Dec 2026, the owner)
    expect(await p.js(`document.getElementById('pill')`)).toBe(null);
    await p.click('[data-act="modelmenu"]');
    expect(await p.js(`document.querySelector('#mdrop #pill').textContent.replace(/\\s+/g, ' ').trim()`)).toBe('hearth 4.0· High▾');
    // one list: the groups in order, every model, the one in use ticked and the cursor on it
    expect(await p.js(`[...document.querySelectorAll('#mdrop .grp')].map((g) => g.firstChild.textContent)`)).toEqual(['Services', 'This Mac']);
    expect(await rows()).toEqual(['hearth-4.0 ✓', 'claude-opus-5-5', 'Bonsai 2.5 27B', 'Qwen3.5 9B']);
    expect(await p.js(`document.querySelector('#mdrop .it.cur')?.dataset.model`)).toBe('hearth');
    expect(await p.js(`Boolean(document.querySelector('#mdrop [data-model="hearth"] .c svg')) && !document.querySelector('#mdrop [data-model="claude"] .c svg')`)).toBe(true);
    // each row's place, state and speed: hearth online, its first word's wait; Claude not asked yet; this Mac's speed; Get
    expect(await text('#mdrop [data-model="hearth"] .d')).toBe('employee.hearth.monster · 256k context');
    expect(await p.js(`document.querySelector('#mdrop [data-model="hearth"] .d .dot').className`)).toBe('dot');
    expect(await text('#mdrop [data-model="hearth"] .w')).toBe('420 ms');
    expect(await p.js(`[document.querySelector('#mdrop [data-model="claude"] .d').textContent, Boolean(document.querySelector('#mdrop [data-model="claude"] .d .dot'))]`)).toEqual(['Claude API · 1M context', false]);
    expect(await text('#mdrop [data-local="bonsai25"] .w')).toBe('13.8 tok/s');
    expect(await text('#mdrop [data-local="qwen"] .d')).toBe('not on this Mac · 6.9 GB');
    expect(await text('#mdrop [data-local="qwen"] .get')).toBe('Get');
    // aligned: under the model's button and centred on it (18 Dec 2026: the menu hangs under the middle's button); the
    // same inset on the left and the right of every part; each row's icon, text, speed and tick on one middle line; the speeds in one column
    const lay = await p.js(`(() => {
      const R = (e) => e.getBoundingClientRect(), m = document.getElementById('mdrop'), mr = R(m), b = R(document.getElementById('mbtn')), r1 = (v) => Math.round(v);
      const centre = (e) => r1((R(e).top + R(e).bottom) / 2);
      return { under: mr.top >= b.bottom, centred: Math.abs((mr.left + mr.right) / 2 - (b.left + b.right) / 2) < 2,
        lefts: [m.querySelector('.mq svg'), m.querySelector('.it .ic'), m.querySelector('.dock .k'), m.querySelector('.ft a')].map((e) => r1(R(e).left - mr.left)),
        rights: [m.querySelector('kbd'), m.querySelector('.dock .seg'), m.querySelector('.ft .keys')].map((e) => r1(mr.right - R(e).right)),
        rows: [...m.querySelectorAll('.it')].every((it) => new Set([it, it.querySelector('.ic'), it.querySelector('.tx'), it.querySelector('.w, .get'), it.querySelector('.c')].map(centre)).size === 1),
        speeds: new Set([...m.querySelectorAll('.it .w, .it .get')].map((e) => r1(R(e).right))).size };
    })()`);
    expect(lay).toEqual({ under: true, centred: true, lefts: [15, 15, 15, 15], rights: [15, 15, 15], rows: true, speeds: 1 });
    // typing filters (no field takes the keys: they go nowhere else), backspace takes one off, esc clears, then closes
    await p.type('bon');
    expect([await text('#mdrop .mq .qt'), await rows()]).toEqual(['bon', ['Bonsai 2.5 27B']]);
    await p.press('Backspace', 8);
    expect(await text('#mdrop .mq .qt')).toBe('bo');
    await p.type('x');
    expect(await text('#mdrop .none')).toBe('No model matches “box”');
    await p.press('Escape', 27);
    expect([await text('#mdrop .mq .qt'), (await rows()).length]).toEqual(['Switch model…', 4]);
    expect(sent()).toBe('');
    // ←→: the effort, and the menu's head with it
    await p.press('ArrowLeft', 37);
    expect(sent()).toBe('/effort medium\r');
    expect(await p.js(`document.querySelector('#mdrop #pilleff').textContent`)).toBe('· Medium');
    expect(await p.js(`document.querySelector('#mdrop [data-effort="medium"]').classList.contains('on')`)).toBe(true);
    // Get: /model qwen get, the menu closed
    await p.click('#mdrop [data-local="qwen"] .get');
    expect([sent(), await p.js(`Boolean(document.getElementById('mdrop'))`)]).toEqual(['/effort medium\r/model qwen get\r', false]);
    // while it is got: the row says so and has no Get
    await p.say({ ...base, modelName: 'hearth-4.0', models, local: local.map((m) => (m.id === 'qwen' ? { ...m, getting: true } : m)), efforts, effortLevel: 'medium' });
    await p.click('[data-act="modelmenu"]');
    expect([await text('#mdrop [data-local="qwen"] .d'), await text('#mdrop [data-local="qwen"] .w'), await p.js(`Boolean(document.querySelector('#mdrop .get'))`)]).toEqual(['setting up on this Mac… · 6.9 GB', 'getting…', false]);
    // ↓ and enter: a model on this Mac is picked with /model <id>
    await p.press('ArrowDown', 40);
    await p.press('ArrowDown', 40);
    await p.press('Enter', 13);
    expect([sent().endsWith('/model bonsai25\r'), await p.js(`Boolean(document.getElementById('mdrop'))`)]).toEqual([true, false]);
    // on Bonsai: the tick moves there; enter on the one in use sends nothing
    const before = sent();
    await p.say({ ...base, modelName: 'Bonsai 2.5 27B', models: models.map((m) => ({ ...m, on: false, st: undefined })), local: local.map((m) => ({ ...m, on: m.id === 'bonsai25' })), efforts, effortLevel: 'medium' });
    await p.click('[data-act="modelmenu"]');
    expect(await rows()).toEqual(['hearth-4.0', 'claude-opus-5-5', 'Bonsai 2.5 27B ✓', 'Qwen3.5 9B']);
    await p.press('Enter', 13);
    expect(sent()).toBe(before);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 90_000);

// 12 Dec 2026 (the owner: "when i click on the middle button, i want it to bring up a dropdown menu too" and "make it so
// the 2 agentic coders share conversations"): the model button opens a menu of the saved models and the efforts, a pick
// typed as /remote and /effort are; the Chats list tags the other Mac's conversations, says it is shared, and asks first
// before taking over one open in a window there.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the model button opens its menu, and a pick runs /remote or /effort; the other Mac\'s chats are tagged and one open there asks first', async () => {
  const p = await openPage();
  const { noteTheirOpen } = await import('../src/app/conv-sync.mjs');
  try {
    saveSession(p.folder, 'conv-m2', { title: 'Fix the login page', messages: [{ role: 'user', content: 'a' }], mac: 'M2' });
    noteTheirOpen('M2', ['conv-tax']);
    const models = [{ id: 'hearth', word: 'hearth', name: 'hearth', where: 'employee.hearth.monster', on: true }, { id: 'claude', word: 'claude', name: 'claude-opus-5-5', where: 'Claude API', on: false }];
    await p.say({ ...base, models, efforts: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High' }], effortLevel: 'high', shared: { with: 'M2', me: 'M4', ok: true, why: null } });
    const sent = () => p.got().filter((m) => m.from === 'keys').map((m) => m.data).join('');
    const menu = () => p.js(`(() => { const m = document.getElementById('mdrop'); return m ? [...m.querySelectorAll('[data-model]')].map((i) => i.querySelector('.l').textContent + (i.getAttribute('aria-checked') === 'true' ? ' ✓' : '')) : null; })()`);
    expect(await menu()).toBe(null);
    await p.click('[data-act="modelmenu"]');
    expect(await menu()).toEqual(['hearth ✓', 'claude-opus-5-5']);
    // it hangs under the model's button, centred on it (18 Dec 2026: the menu's anchor is the middle's button)
    expect(await p.js(`(() => { const m = document.getElementById('mdrop').getBoundingClientRect(), b = document.getElementById('mbtn').getBoundingClientRect(); return m.top >= b.bottom && Math.abs((m.left + m.right) / 2 - (b.left + b.right) / 2) < 2; })()`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('#mdrop [data-effort]')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : ''))`)).toEqual(['Low', 'High*']);
    await p.click('[data-model="claude"]');
    expect([sent(), await menu()]).toEqual(['/remote claude\r', null]);
    // the one in use changes nothing; an effort is run and the menu stays
    await p.click('[data-act="modelmenu"]');
    await p.click('[data-model="hearth"]');
    expect(sent()).toBe('/remote claude\r');
    await p.click('[data-act="modelmenu"]');
    await p.click('[data-effort="low"]');
    expect(sent()).toBe('/remote claude\r/effort low\r');
    expect(await p.js(`document.querySelector('#mdrop [data-effort="low"]').classList.contains('on')`)).toBe(true);
    await p.press('Escape', 27);
    expect(await menu()).toBe(null);
    // the Chats list: shared with M2, M2's tagged, the one open there marked; a click on it asks first, Cancel does nothing
    await p.click('[data-act="side"]');
    expect(await p.js(`document.querySelector('.side .shared').textContent`)).toBe('Shared with M2 · up to date');
    const rows = () => p.js(`[...document.querySelectorAll('.side .row[data-resume]')].map((r) => r.dataset.resume + ':' + (r.querySelector('.mtag')?.textContent ?? ''))`);
    expect((await rows()).sort()).toEqual(['conv-docs:', 'conv-m2:M2', 'conv-tax:● open on M2']);
    await p.click('.side .row[data-openon]');
    expect(await p.js(`document.querySelector('.take h3').textContent`)).toBe('Open on M2 right now');
    expect(await p.js(`document.querySelector('.take').textContent.includes('says it continued on M4')`)).toBe(true);
    const resumes = () => p.got().filter((m) => m.from === 'socket' && m.do === 'resume').map((m) => `${m.id}${m.takeOver ? ' take' : ''}`);
    await p.click('[data-take="no"]');
    expect([resumes(), await p.js(`Boolean(document.querySelector('.take'))`)]).toEqual([[], false]);
    await p.click('.side .row[data-openon]');
    await p.click('[data-take="yes"]');
    expect(resumes()).toEqual(['conv-tax take']);
    // M2's own (not open there) simply opens
    await p.click('[data-act="side"]');
    await p.click('.side .row[data-resume="conv-m2"]');
    expect(resumes()).toEqual(['conv-tax take', 'conv-m2']);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 90_000);

// The prompt box as a text field (17 Dec 2026, the owner: "when i type stuff in here i cant go back … let me click
// anywhere and have it start from there … when i highlight text in the chat field, can you copy to clipboard?"): a click
// in the box says the place it landed on (act cursor), and a highlight anywhere in the chat copies itself (act copy).
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a click in the prompt box puts the cursor there, and a highlight copies itself', async () => {
  const p = await openPage();
  try {
    await p.say({ ...base, input: { value: 'fix the tax rounding now', cursor: 26 } });
    const acts = () => p.got().filter((m) => m.from === 'socket' && m.t === 'act').map(({ from, t, ...m }) => m);
    // A click on "tax" (the 5th letter, 0-based 4) says where it landed; the caret span and the Send button are not text.
    const at = await p.js(`(() => { const t = document.querySelector('.prompt .t'), w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const i = n.textContent.indexOf('tax'); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.collapse(true); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2 }; } } return null; })()`);
    expect(at).not.toBeNull();
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.on('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await Bun.sleep(200);
    expect(acts().filter((m) => m.do === 'cursor')).toEqual([{ do: 'cursor', at: 8 }]);
    // A click past the last letter lands at the end; a click on the hint or the caret is not the text either.
    const end = await p.js(`(() => { const t = document.querySelector('.prompt .t'), r = t.getBoundingClientRect(); return { x: r.x + r.width - 4, y: r.y + r.height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.on('Input.dispatchMouseEvent', { type, x: end.x, y: end.y, button: 'left', clickCount: 1 });
    await Bun.sleep(200);
    expect(acts().filter((m) => m.do === 'cursor').map((m) => m.at)).toEqual([8, 24]);
    // A highlight in the conversation copies itself: the words go to the app as act copy, and a note says so.
    const word = await p.js(`(() => { const el = [...document.querySelectorAll('#convo *')].find((e) => e.children.length === 0 && e.textContent.includes('Math.floor')); const r = document.createRange(); const n = [...el.childNodes].find((c) => c.nodeType === 3 && c.textContent.includes('Math.floor')); r.setStart(n, n.textContent.indexOf('Math.floor')); r.setEnd(n, n.textContent.indexOf('Math.floor') + 'Math.floor'.length); const b = r.getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, text: r.toString() }; })()`);
    expect(word.text).toBe('Math.floor');
    for (const type of ['mouseMoved', 'mousePressed', 'mouseMoved', 'mouseReleased']) await p.on('Input.dispatchMouseEvent', { type, x: word.x, y: word.y, button: 'left', clickCount: 1 });
    await p.js(`(() => { const el = [...document.querySelectorAll('#convo *')].find((e) => e.children.length === 0 && e.textContent.includes('Math.floor')); const n = [...el.childNodes].find((c) => c.nodeType === 3 && c.textContent.includes('Math.floor')); const r = document.createRange(); r.setStart(n, n.textContent.indexOf('Math.floor')); r.setEnd(n, n.textContent.indexOf('Math.floor') + 'Math.floor'.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; })()`);
    for (let i = 0; i < 40 && !acts().some((m) => m.do === 'copy'); i++) await Bun.sleep(50);
    expect(acts().filter((m) => m.do === 'copy')).toEqual([{ do: 'copy', text: 'Math.floor' }]);
    expect(await p.js(`document.querySelector('.toast')?.textContent`)).toBe('copied 10 chars to clipboard');
    // A click that clears the highlight copies nothing more.
    const before = acts().filter((m) => m.do === 'copy').length;
    await p.click('[data-act="side"]');
    await Bun.sleep(400);
    expect(acts().filter((m) => m.do === 'copy').length).toBe(before);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);
