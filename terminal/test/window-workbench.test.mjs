// The workbench in the window's real page (26 Nov 2026; terminal/src/window/workbench.js, workbench-host.js, workbench.mjs):
// the real page from the real window server on a small project, a stand-in app behind it, and a headless Chrome clicked
// and typed into over the DevTools protocol, as window-page.test.mjs does. What must hold: the window opens as it did,
// with the activity bar beside the conversation; Files, Search and Source control answer from the folder; a file opens
// in VS Code's editor part in tabs and side by side; the palette goes to a file and runs a command; a key typed in the
// editor, a pane or the terminal never reaches the app; a save writes the file and a broken one shows under Problems;
// a file something else changed shows in its tab; the terminal pane runs a real command in the folder; and with no
// editor part to load, a file opens in a plain box and saves.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runWindow } from '../src/window/server.mjs';
import { findChrome } from '../src/flows/layoutcheck.mjs';
import { needs } from './needs.mjs';

const STAND_IN = `
import net from 'node:net';
import { readFileSync, appendFileSync, statSync } from 'node:fs';
const note = (m) => appendFileSync(process.env.AUDIT_LOG, JSON.stringify(m) + '\\n');
const s = net.connect(process.env.AGENTIC_WINDOW_SOCK);
let seen = 0;
const say = () => { try { const at = statSync(process.env.AUDIT_STATE).mtimeMs; if (at === seen) return; seen = at; s.write(JSON.stringify({ t: 'state', now: Date.now(), ...JSON.parse(readFileSync(process.env.AUDIT_STATE, 'utf8')) }) + '\\n'); } catch {} };
s.on('connect', () => { s.write(JSON.stringify({ t: 'hi', key: process.env.AGENTIC_WINDOW_KEY }) + '\\n'); say(); setInterval(say, 30); });
s.on('data', () => {});
process.stdin.setRawMode?.(true);
process.stdin.on('data', (d) => note({ from: 'keys', data: String(d) }));
`;
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } });
const META = 4, SHIFT = 8, CTRL = 2;

// A small shop in git with one change waiting, the real window server on it, and a Chrome on the window's page.
async function openWorkbench() {
  const folder = join(realpathSync(mkdtempSync(join(tmpdir(), 'wbx-page-'))), 'shop');
  mkdirSync(join(folder, 'src'), { recursive: true });
  writeFileSync(join(folder, 'src', 'price.mjs'), 'export const TAX = 0.2;\n\nexport function applyDiscount(price, percent) {\n  return price - price * (percent / 100);\n}\n');
  writeFileSync(join(folder, 'src', 'cart.mjs'), "import { applyDiscount } from './price.mjs';\nexport const cart = (n) => applyDiscount(n, 10);\n");
  writeFileSync(join(folder, 'README.md'), '# Shop\n\nPrices and a cart.\n');
  git(folder, 'init', '-q', '-b', 'main'); git(folder, 'add', '-A'); git(folder, 'commit', '-q', '-m', 'the shop');
  writeFileSync(join(folder, 'src', 'price.mjs'), 'export const TAX = 0.2;\n\nexport function applyDiscount(price, percent) {\n  return Math.max(0, price - price * (percent / 100));\n}\n');
  const work = mkdtempSync(join(tmpdir(), 'wbx-page-run-'));
  const log = join(work, 'got.jsonl'), stateFile = join(work, 'state.json'), standIn = join(work, 'stand-in.mjs');
  writeFileSync(log, ''); writeFileSync(standIn, STAND_IN);
  const items = { u1: { t: 'user', key: 'u1', text: 'never a negative price', cards: [] }, a1: { t: 'text', key: 'a1', text: 'Done.' } };
  writeFileSync(stateFile, JSON.stringify({ order: Object.keys(items), items, mode: 'ask', modelName: 'Stand-in', cwdShort: '~/shop', input: { value: '', cursor: 0 }, placeholder: 'Ask anything', live: { phase: 'idle' }, files: [], todos: [], stats: {} }));
  let url = null;
  const done = runWindow({ folder, open: false, command: [process.execPath, standIn], env: { ...process.env, AUDIT_LOG: log, AUDIT_STATE: stateFile }, onUrl: (u) => { url = u; }, say: () => {}, another: () => {} });
  for (let i = 0; i < 200 && !url; i++) await Bun.sleep(25);
  const chrome = Bun.spawn([findChrome(), '--headless', '--no-sandbox', '--disable-gpu', '--use-gl=swiftshader', '--in-process-gpu', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'wbx-page-chrome-'))}`, '--remote-debugging-port=0', 'about:blank'], { stderr: 'pipe', stdout: 'ignore' });
  let devtools = null;
  const reader = chrome.stderr.getReader();
  for (let text = ''; !devtools;) { const { value, done: end } = await reader.read(); if (end) break; text += new TextDecoder().decode(value); devtools = /DevTools listening on (ws:\S+)/.exec(text)?.[1] ?? null; }
  const ws = new WebSocket(devtools);
  await new Promise((r) => { ws.onopen = r; });
  let seq = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text); };
  const call = (method, params = {}, sessionId) => new Promise((ok, bad) => { const id = ++seq; waiting.set(id, (m) => (m.error ? bad(new Error(m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const on = (m, p) => call(m, p, sessionId);
  await on('Runtime.enable');
  await on('Emulation.setDeviceMetricsOverride', { width: 1500, height: 860, deviceScaleFactor: 1, mobile: false });
  await on('Page.navigate', { url });
  const js = async (expression) => { const r = await on('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  const until = async (expression, ms = 10_000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(expression).catch(() => false)) return true; await Bun.sleep(60); } return false; };
  const click = async (sel, text = null) => {
    const at = await js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})]${text ? `.filter((x) => x.textContent.includes(${JSON.stringify(text)}))` : ''}[0]; if (!e) return null; e.scrollIntoView?.({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + Math.min(r.width / 2, 60), y: r.y + r.height / 2 }; })()`);
    if (!at) throw new Error(`nothing at ${sel} ${text ?? ''}`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await on('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await Bun.sleep(200);
  };
  const type = async (text) => { for (const ch of text) { await on('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch }); await on('Input.dispatchKeyEvent', { type: 'keyUp', key: ch }); } await Bun.sleep(150); };
  const press = async (key, code, modifiers = 0, text) => { await on('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: code, modifiers, ...(text ? { text } : {}) }); await on('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code, modifiers }); await Bun.sleep(200); };
  const typed = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => m.from === 'keys').map((m) => m.data).join('');
  const state = async () => JSON.parse(await js(`JSON.stringify(window.WB.state())`));
  const close = async () => { ws.close(); chrome.kill(); process.emit('SIGTERM'); await Promise.race([done, Bun.sleep(4000)]); };
  await until(`Boolean(window.WB)`);
  // the app's state as the stand-in says it next (it reads the file again when it changes)
  const setState = (more) => { const was = JSON.parse(readFileSync(stateFile, 'utf8')); writeFileSync(stateFile, JSON.stringify({ ...was, ...more })); };
  return { folder, js, until, click, type, press, typed, state, errors, close, setState, on };
}

test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the window opens as it did with the activity bar; Files, tabs side by side, Search, Source control and the palette work on the folder', async () => {
  const p = await openWorkbench();
  try {
    // as before: the conversation has the window, and the workbench is only its bar at the left edge
    expect(await p.state()).toMatchObject({ view: null, panel: null, main: false });
    // the workbench's tools sit in the side bar, under its places, each with its name (6 Dec 2026, "1 · Tidy")
    expect(await p.js(`document.getElementById('body').getBoundingClientRect().width > 1300 && document.querySelector('.wbx-act').parentElement.id === 'rail'`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('.wbx-act button')].slice(0, 3).map((b) => [b.dataset.name, getComputedStyle(b, '::after').content])`)).toEqual([['Files', '"Files"'], ['Find in files', '"Find in files"'], ['Source control', '"Source control"']]);
    // every name whole in its room (in the page's own font), and Source control's count on its icon's corner, not taking the
    // name's room (6 Dec 2026, the real app: "Source c… 1" and "Run and deb…" at 150 px)
    expect(await p.until(`Boolean(document.querySelector('#rail .wbx-badge'))`)).toBe(true);
    expect(await p.js(`(() => { const c = document.createElement('canvas').getContext('2d'); const cut = [...document.querySelectorAll('#rail > .wbx-act button')].filter((b) => { const st = getComputedStyle(b); c.font = st.fontSize + ' ' + st.fontFamily; const room = b.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - b.querySelector('span').getBoundingClientRect().width - parseFloat(st.columnGap); return c.measureText(b.dataset.name).width > room; }).map((b) => b.dataset.name); const i = document.querySelector('#rail .wbx-badge').closest('button').querySelector('span').getBoundingClientRect(), r = document.querySelector('#rail .wbx-badge').getBoundingClientRect(); return { cut, onIcon: r.left < i.right + 4 && r.right > i.left }; })()`)).toEqual({ cut: [], onIcon: true });
    expect(await p.js(`document.getElementById('convo').textContent.includes('never a negative price')`)).toBe(true);
    // Files: the folder's own entries, folders first; a file opens in the editor part, coloured, as a tab
    await p.click('.wbx-act button');
    expect(await p.until(`document.querySelectorAll('.wbx-side-b .wbx-row').length === 2`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('.wbx-side-b .wbx-row .nm')].map((e) => e.textContent)`)).toEqual(['src', 'README.md']);
    // the pane's edge drags (the kit's grip, 6 Dec 2026): 60 px to the right is 60 px wider, it stays when let go, and it is kept
    const edge = await p.js(`(() => { const g = document.querySelector('.wbx-side > .wbx-grip').getBoundingClientRect(); return { x: g.x + g.width / 2, y: g.y + 200, w: document.querySelector('.wbx-side').getBoundingClientRect().width }; })()`);
    await p.on('Input.dispatchMouseEvent', { type: 'mouseMoved', x: edge.x, y: edge.y });
    await p.on('Input.dispatchMouseEvent', { type: 'mousePressed', x: edge.x, y: edge.y, button: 'left', clickCount: 1 });
    await p.on('Input.dispatchMouseEvent', { type: 'mouseMoved', x: edge.x + 60, y: edge.y, button: 'left', buttons: 1 });
    await p.on('Input.dispatchMouseEvent', { type: 'mouseReleased', x: edge.x + 60, y: edge.y, button: 'left', clickCount: 1 });
    expect(await p.js(`Math.round(document.querySelector('.wbx-side').getBoundingClientRect().width)`)).toBe(Math.round(edge.w) + 60);
    expect(await p.js(`document.querySelector('.wbx-side > .wbx-grip').classList.contains('drag')`)).toBe(false);
    await p.click('.wbx-side-b .wbx-row', 'src');
    expect(await p.until(`document.querySelectorAll('.wbx-side-b .wbx-row').length === 4`)).toBe(true);
    expect(await p.js(`document.querySelector('.wbx-side-b .wbx-row .tag.changed')?.textContent`)).toBe('•'); // src holds a change
    await p.click('.wbx-side-b .wbx-row', 'price.mjs');
    expect(await p.until(`window.WB.state().editor && Boolean(document.querySelector('.wbx-ed .monaco-editor'))`, 20_000)).toBe(true);
    // beside an open file the side bar keeps only its icons (52 px), the tools still in it, and the footer of the narrower
    // chat is fitted again: nothing in it runs past its right edge (6 Dec 2026, "1 · Tidy": it was cut, "claud… · Deskt")
    expect(await p.until(`document.getElementById('rail').getBoundingClientRect().width === 52`)).toBe(true);
    expect(await p.js(`(() => { const row = document.querySelector('.modes'); return { tools: document.querySelector('.wbx-act').parentElement.id, fits: row.scrollWidth <= row.clientWidth + 1, top: document.getElementById('top').textContent }; })()`)).toEqual({ tools: 'rail', fits: true, top: '' });
    expect(await p.until(`document.querySelectorAll('.wbx-ed .view-line span[class*="mtk"]').length > 4`)).toBe(true);
    // with a file open the editor has the room and the conversation a column on the right
    expect(await p.js(`(() => { const b = document.getElementById('body').getBoundingClientRect(), m = document.querySelector('.wbx-main').getBoundingClientRect(); return b.width < 720 && m.width > 400 && b.left >= m.right - 2; })()`)).toBe(true);
    await p.click('.wbx-side-b .wbx-row', 'cart.mjs');
    await p.press('\\', 220, META);
    expect((await p.state()).tabs).toEqual([['f:src/price.mjs', 'f:src/cart.mjs'], ['f:src/cart.mjs']]);
    // Search: every file, the match marked; a click opens the file at that line
    await p.press('f', 70, META | SHIFT);
    await p.until(`Boolean(document.querySelector('.wbx-form input'))`);
    await p.type('applyDiscount');
    expect(await p.until(`document.querySelectorAll('.wbx-res .wbx-hit mark').length === 3`)).toBe(true);
    expect(await p.js(`document.querySelector('.wbx-res .wbx-note').textContent`)).toBe('3 results in 2 files');
    await p.click('.wbx-res .wbx-row', 'export function');
    expect(await p.until(`window.monaco.editor.getEditors().some((e) => e.getModel()?.uri.path === '/src/price.mjs' && e.getSelection().startLineNumber === 3 && e.getSelection().startColumn === 17)`)).toBe(true);
    // Source control: the branch, the one change, and its two sides in the diff view
    await p.press('g', 71, CTRL | SHIFT);
    expect(await p.until(`document.querySelectorAll('.wbx-side-b .wbx-row').length === 1 && Boolean(document.querySelector('.wbx-commit'))`)).toBe(true);
    expect(await p.js(`document.querySelector('.wbx-branch').innerText.replace(/\\s+/g, ' ').trim()`)).toBe('main on this computer only');
    await p.click('.wbx-side-b .wbx-row', 'price.mjs');
    expect(await p.until(`Boolean(document.querySelector('.wbx-ed .monaco-diff-editor')) && window.monaco.editor.getModels().some((m) => m.uri.scheme === 'wbx-before' && m.getValue().includes('return price - price'))`)).toBe(true);
    // the palette: a file by a few letters, then a command by its name
    await p.press('p', 80, META);
    await p.until(`Boolean(document.querySelector('.wbx-pal input'))`);
    await p.type('readme');
    expect(await p.js(`document.querySelector('.wbx-pal .it.on .nm').textContent`)).toBe('README.md');
    await p.press('Enter', 13);
    expect(await p.until(`window.WB.state().tabs.flat().includes('f:README.md')`)).toBe(true);
    await p.press('p', 80, META | SHIFT);
    await p.type('close the side');
    await p.press('Enter', 13);
    expect((await p.state()).view).toBe(null);
    // none of it was typed at the app, and nothing threw
    expect(p.typed()).toBe('');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 90_000);

test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a save writes the file and a broken one shows under Problems; a tab follows the disk; a close with changes asks; the commit box keeps its cursor; the terminal runs in the folder', async () => {
  const p = await openWorkbench();
  try {
    await p.js(`window.WB.openFile('src/cart.mjs')`);
    expect(await p.until(`window.WB.state().editor && window.monaco.editor.getModels().some((m) => m.uri.path === '/src/cart.mjs')`, 20_000)).toBe(true);
    // typed in the editor: it is the file's, never the app's; ⌘S writes it and the check says where it broke
    await p.click('.wbx-ed .monaco-editor .view-lines');
    await p.press('End', 35, META);
    await p.type('const broken = (1 + ;');
    expect((await p.state()).dirty).toEqual(['src/cart.mjs']);
    expect(await p.js(`Boolean(document.querySelector('.wbx-tab.on .dot'))`)).toBe(true);
    await p.press('s', 83, META);
    expect(await p.until(`window.WB.state().dirty.length === 0`)).toBe(true);
    expect(readFileSync(join(p.folder, 'src', 'cart.mjs'), 'utf8')).toContain('const broken = (1 + ;');
    await p.press('m', 77, META | SHIFT);
    expect(await p.until(`document.querySelectorAll('.wbx-plist .wbx-row').length === 2`)).toBe(true);
    expect(await p.js(`document.querySelector('.wbx-plist').innerText`)).toMatch(/cart\.mjs[\s\S]*line 3/);
    expect(await p.js(`document.querySelector('.wbx-act .wbx-badge.bad')?.textContent`)).toBe('1');
    // a file the model (or anything else) changes shows in its open tab; with your own changes in it, a bar asks instead
    await p.js(`window.WB.openFile('README.md')`);
    await p.until(`window.monaco.editor.getModels().some((m) => m.uri.path === '/README.md')`);
    writeFileSync(join(p.folder, 'README.md'), '# Shop\n\nChanged by the model.\n');
    expect(await p.until(`window.monaco.editor.getModels().find((m) => m.uri.path === '/README.md').getValue().includes('Changed by the model')`)).toBe(true);
    expect((await p.state()).dirty).toEqual([]);
    await p.js(`(() => { const m = window.monaco.editor.getModels().find((x) => x.uri.path === '/README.md'); m.setValue(m.getValue() + 'mine\\n'); })()`);
    await Bun.sleep(1300);
    writeFileSync(join(p.folder, 'README.md'), '# Shop\n\nChanged again on disk.\n');
    expect(await p.until(`(document.querySelector('.wbx-bar:not([hidden])')?.innerText ?? '').includes('changed on disk')`)).toBe(true);
    expect(await p.js(`window.monaco.editor.getModels().find((m) => m.uri.path === '/README.md').getValue().includes('mine')`)).toBe(true);
    // closing a tab with changes asks in a bar; Cancel keeps it
    await p.click('.wbx-group.focus .wbx-tab.on .x');
    expect(await p.js(`document.querySelector('.wbx-group.focus .wbx-bar').innerText`)).toMatch(/not saved[\s\S]*Save[\s\S]*Don't save[\s\S]*Cancel/);
    await p.click('.wbx-group.focus .wbx-bar .wbx-btn', 'Don\'t save');
    expect((await p.state()).tabs.flat()).not.toContain('f:README.md');
    // the commit box keeps its cursor while files change under the pane, and commits
    await p.press('g', 71, CTRL | SHIFT);
    await p.until(`Boolean(document.querySelector('.wbx-commit textarea'))`);
    await p.click('.wbx-commit textarea');
    await p.type('never ');
    writeFileSync(join(p.folder, 'notes.txt'), 'a file appears while you type\n');
    await p.until(`document.querySelector('.wbx-side-b').innerText.includes('notes.txt')`);
    await p.type('below zero');
    expect(await p.js(`document.querySelector('.wbx-commit textarea').value`)).toBe('never below zero');
    await p.click('.wbx-commit .wbx-btn');
    expect(await p.until(`(document.querySelector('.wbx-say')?.innerText ?? '').includes('Committed')`)).toBe(true);
    expect(git(p.folder, 'log', '--format=%s', '-1').stdout.trim()).toBe('never below zero');
    // the terminal pane: a real shell in the folder (judged by what it wrote: a headless browser draws its rows late)
    await p.press('`', 192, CTRL);
    expect(await p.until(`Boolean(document.querySelector('.wbx-term .xterm'))`, 15_000)).toBe(true);
    await Bun.sleep(900);
    await p.type('echo made > by-the-terminal.txt');
    await p.press('Enter', 13, 0, '\r');
    for (let i = 0; i < 80 && !existsSync(join(p.folder, 'by-the-terminal.txt')); i++) await Bun.sleep(100);
    expect(existsSync(join(p.folder, 'by-the-terminal.txt'))).toBe(true);
    expect(p.typed()).toBe('');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 120_000);

test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: with no editor part to load, a file opens in a plain box, saves, and the rest works the same', async () => {
  const p = await openWorkbench();
  try {
    // a second workbench on the same page, on a made-up host that has no editor part and no terminal
    await p.js(`(() => {
      const files = { 'a.txt': 'one\\ntwo\\n', 'b/c.txt': 'see\\n' };
      window.saved = [];
      const host = { name: 'plain', can: { git: false },
        tree: async (path) => ({ entries: path ? [{ name: 'c.txt', path: 'b/c.txt', dir: false }] : [{ name: 'b', path: 'b', dir: true }, { name: 'a.txt', path: 'a.txt', dir: false }] }),
        files: async () => ({ files: Object.keys(files) }), read: async (path) => (path in files ? { text: files[path], stamp: 's1' } : { error: path + ' is not there.', gone: true }),
        save: async (path, text) => { files[path] = text; window.saved.push([path, text]); return { ok: true, stamp: 's2', problems: [] }; },
        search: async () => ({ hits: [], total: 0, files: 0 }), monaco: async () => null };
      const box = document.createElement('div'); box.id = 'plainwb'; box.style.cssText = 'position:fixed;inset:60px 20px 20px 20px;z-index:50;background:var(--win)'; document.body.append(box);
      window.WB2 = window.Workbench.mount(box, host);
      window.WB2.setView('files');
      window.WB = window.WB2; // the page asks its workbench whose a key is: this one's, for this test
    })()`);
    expect(await p.until(`document.querySelectorAll('#plainwb .wbx-side-b .wbx-row').length === 2`)).toBe(true);
    expect(await p.js(`document.querySelectorAll('#plainwb .wbx-act button').length`)).toBe(3); // no Source control without git
    await p.click('#plainwb .wbx-side-b .wbx-row', 'a.txt');
    expect(await p.until(`document.querySelector('#plainwb .wbx-ed textarea:not([hidden])')?.value === 'one\\ntwo\\n'`)).toBe(true);
    await p.click('#plainwb .wbx-ed textarea');
    await p.type('zero ');
    expect((await p.js(`JSON.stringify(window.WB2.state())`))).toContain('"dirty":["a.txt"]');
    await p.press('s', 83, META);
    expect(await p.until(`window.saved.length === 1`)).toBe(true);
    expect(await p.js(`window.saved[0][1].includes('zero ')`)).toBe(true);
    expect(await p.js(`JSON.parse(JSON.stringify(window.WB2.state())).dirty.length`)).toBe(0);
    expect(await p.js(`[...document.querySelectorAll('#plainwb *')].filter((e) => e.childNodes.length === 1 && e.textContent === 'null').length`)).toBe(0);
    expect(p.typed()).toBe('');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: what the page that holds a workbench can add: a start screen, panels of its own, marks on files being worked on, a line over the editor, buttons in Source control, and a narrow place', async () => {
  const p = await openWorkbench();
  try {
    await p.js(`(() => {
      const files = { 'a.txt': 'one\\n', 'b/c.txt': 'see\\n' };
      window.asked = [];
      const host = { name: 'held', can: { write: false, git: true },
        tree: async (path) => ({ entries: path ? [{ name: 'c.txt', path: 'b/c.txt', dir: false }] : [{ name: 'b', path: 'b', dir: true }, { name: 'a.txt', path: 'a.txt', dir: false }] }),
        files: async () => ({ files: Object.keys(files) }), read: async (path) => ({ text: files[path] ?? '', stamp: 's1' }),
        git: async () => ({ repo: true, branch: 'main', since: 'the start', say: 'Someone else commits here.', asks: [['Ask for a push', () => window.asked.push('push')]], files: [{ path: 'a.txt', code: 'M', status: 'changed', staged: false }] }),
        diff: async () => ({ before: 'zero\\n', after: 'one\\n' }), search: async () => ({ hits: [], total: 0, files: 0 }), monaco: async () => null,
        panels: [{ id: 'extra', title: 'Extra', mount: (box) => { box.textContent = 'the page\\'s own panel'; window.extraUp = (window.extraUp ?? 0) + 1; return { dispose: () => { window.extraGone = true; } }; } }] };
      const make = (id, opts) => { const box = document.createElement('div'); box.id = id; box.style.cssText = 'position:fixed;inset:60px 20px 20px 20px;z-index:50;background:var(--win)'; document.body.append(box); return window.Workbench.mount(box, host, opts); };
      window.WB3 = make('heldwb', { welcome: 'Open a file to begin.' });
      window.WB3.setView('files');
      window.WB = window.WB3;
    })()`);
    // the start screen where the editor would be: the folder's name, the words given, the ways in, and what changed
    expect(await p.until(`document.querySelector('#heldwb .wbx-welcome:not([hidden]) .wbx-wl-h')?.textContent === 'held'`)).toBe(true);
    expect(await p.js(`document.querySelector('#heldwb .wbx-wl-say').textContent`)).toBe('Open a file to begin.');
    expect(await p.until(`[...document.querySelectorAll('#heldwb .wbx-wl .wbx-row .nm')].some((e) => e.textContent === 'a.txt')`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('#heldwb .wbx-wl .wbx-row .nm')].map((e) => e.textContent).slice(0, 2).join('|')`)).toBe('Go to file|Find in files');
    // a file someone else is working on gets a mark, and a closed folder that holds one; they go when the work is done
    await p.js(`window.WB3.touch(['a.txt', 'b/c.txt'], 'the model')`);
    expect(await p.until(`document.querySelectorAll('#heldwb .wbx-side-b .wbx-live').length === 2`)).toBe(true);
    expect(await p.js(`document.querySelector('#heldwb .wbx-side-b .wbx-live').title`)).toBe('the model is working on this now');
    await p.js(`window.WB3.settle()`);
    expect(await p.until(`document.querySelectorAll('#heldwb .wbx-live').length === 0`)).toBe(true);
    // a line over the editor (on the start screen too), its button, and its close
    await p.js(`window.WB3.notice({ text: 'the model changed 1 file', actions: [['Review', () => window.asked.push('review')]] })`);
    expect(await p.js(`document.querySelector('#heldwb .wbx-welcome .wbx-notice .t')?.textContent`)).toBe('the model changed 1 file');
    await p.click('#heldwb .wbx-welcome .wbx-notice .wbx-btn', 'Review');
    await p.click('#heldwb .wbx-side-b .wbx-row', 'a.txt');
    expect(await p.until(`document.querySelector('#heldwb .wbx-main > .wbx-notice:not([hidden]) .t')?.textContent === 'the model changed 1 file'`)).toBe(true);
    expect(await p.js(`document.querySelector('#heldwb .wbx-welcome').hidden`)).toBe(true);
    await p.js(`window.WB3.notice(null)`);
    expect(await p.js(`document.querySelector('#heldwb .wbx-main > .wbx-notice').hidden`)).toBe(true);
    // the page's own panel beside Problems, drawn once and kept, and by name in the palette's list
    await p.js(`window.WB3.togglePanel('extra')`);
    expect(await p.until(`document.querySelector('#heldwb .wbx-extra:not([hidden])')?.textContent === "the page's own panel"`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('#heldwb .wbx-ptab')].map((e) => e.textContent).join('|')`)).toBe('Problems|Extra');
    await p.js(`window.WB3.togglePanel('problems'); window.WB3.togglePanel('extra')`);
    expect(await p.js(`window.extraUp`)).toBe(1);
    expect(await p.js(`window.WB3.commands().some((c) => c.title === 'View: Extra')`)).toBe(true);
    // Source control: the page's own buttons where a commit box would be
    await p.js(`window.WB3.setView('git')`);
    expect(await p.until(`document.querySelector('#heldwb .wbx-asks .wbx-btn')?.textContent === 'Ask for a push'`)).toBe(true);
    await p.click('#heldwb .wbx-asks .wbx-btn');
    expect(await p.js(`window.asked.join('|')`)).toBe('review|push');
    await p.js(`window.WB3.dispose()`);
    expect(await p.js(`window.extraGone`)).toBe(true);
    // a narrow place: the side pane takes it whole, and opening a file puts the pane away
    await p.js(`(() => { document.getElementById('heldwb').remove(); const host = { name: 'narrow', can: { git: false }, tree: async () => ({ entries: [{ name: 'a.txt', path: 'a.txt', dir: false }] }), files: async () => ({ files: ['a.txt'] }), read: async () => ({ text: 'one\\n', stamp: 's1' }), search: async () => ({ hits: [], total: 0, files: 0 }), monaco: async () => null };
      const box = document.createElement('div'); box.id = 'narrowwb'; box.style.cssText = 'position:fixed;left:20px;top:60px;width:380px;height:600px;z-index:50;background:var(--win)'; document.body.append(box);
      window.WB4 = window.Workbench.mount(box, host, { welcome: true, narrow: true }); window.WB4.setView('files'); window.WB = window.WB4; })()`);
    expect(await p.until(`document.querySelectorAll('#narrowwb .wbx-side-b .wbx-row').length === 1`)).toBe(true);
    expect(await p.js(`getComputedStyle(document.querySelector('#narrowwb .wbx-welcome')).display`)).toBe('none');
    expect(await p.js(`document.querySelector('#narrowwb .wbx-side').getBoundingClientRect().width > 300`)).toBe(true);
    await p.click('#narrowwb .wbx-side-b .wbx-row', 'a.txt');
    expect(await p.until(`document.querySelector('#narrowwb .wbx-side').hidden && document.querySelector('#narrowwb .wbx-ed textarea:not([hidden])')?.value === 'one\\n'`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('#heldwb *, #narrowwb *')].filter((e) => e.childNodes.length === 1 && e.textContent === 'null').length`)).toBe(0);
    expect(p.typed()).toBe('');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 4 Dec 2026, the owner's screenshot: the chat's width, dragged in a wider window and saved, left the editor a 100 px
// sliver in a narrower one, its file name, notice and "is not there" drawn over the conversation; and a file the agent
// opened while still writing it kept saying "is not there" once it was written.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a chat width saved in a wider window leaves the editor its room, nothing spills over the chat, and a file opened before it was written is read again', async () => {
  const p = await openWorkbench();
  try {
    await p.js(`window.WB.openFile('src/price.mjs')`);
    expect(await p.until(`document.getElementById('wbrow').classList.contains('ed')`)).toBe(true);
    // a width from a wider window (the window here is 1500 px): the chat stops where the editor's 420 px begin, beside the
    // side bar's 52 px of icons (6 Dec 2026, "1 · Tidy")
    await p.js(`document.getElementById('wbrow').style.setProperty('--chatw', '1400px')`);
    expect(await p.js(`(() => { const b = document.getElementById('body').getBoundingClientRect(), w = document.getElementById('wb').getBoundingClientRect(); return { chat: Math.round(b.width), editor: Math.round(w.width), cut: getComputedStyle(document.getElementById('wb')).overflow }; })()`)).toEqual({ chat: 1028, editor: 420, cut: 'hidden' });
    // a width that fits is kept as dragged
    await p.js(`document.getElementById('wbrow').style.setProperty('--chatw', '600px')`);
    expect(await p.js(`Math.round(document.getElementById('body').getBoundingClientRect().width)`)).toBe(600);
    // the agent edits files: none opens on its own (15 Dec 2026, the owner: "never on its own, only if the user asks or
    // opens it"), and its own notes (.agentic/) never light up or open
    const ai = `window.WB.part('ai')`;
    await p.js(`${ai}.follow({ editing: [{ path: 'src/other.mjs', lines: [1] }, { path: '.agentic/memory/session.md', lines: [1] }], working: true })`);
    await Bun.sleep(600);
    expect(await p.js(`JSON.stringify(window.WB.state().tabs.flat())`)).not.toMatch(/other\.mjs|session\.md/);
    // a new file you opened before the agent wrote it: not there yet; written, the next step reads it again
    await p.js(`window.WB.openFile('src/total.mjs', { focus: false })`);
    await p.js(`${ai}.follow({ editing: [{ path: 'src/total.mjs', lines: [] }], working: true })`);
    expect(await p.until(`[...document.querySelectorAll('.wbx-ed')].some((e) => e.textContent.includes('src/total.mjs is not there.'))`)).toBe(true);
    writeFileSync(join(p.folder, 'src', 'total.mjs'), 'export const total = (xs) => xs.reduce((a, b) => a + b, 0);\n');
    await p.js(`${ai}.follow({ editing: [{ path: 'src/total.mjs', lines: [1] }], working: true })`);
    expect(await p.until(`window.monaco.editor.getModels().some((m) => m.uri.path === '/src/total.mjs' && m.getValue().includes('reduce'))`, 15_000)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('.wbx-ed')].some((e) => !e.hidden && e.offsetParent && e.textContent.includes('is not there'))`)).toBe(false);
    expect(p.typed()).toBe('');
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);

// 4 Dec 2026, the owner opened the window's page in Safari on its own and saw an empty frame: with no window server
// behind it, the page says how to start Agentic Coder, and its buttons say the same instead of doing nothing.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: the window page opened on its own says how to start Agentic Coder, and its buttons say so too', async () => {
  const p = await openWorkbench();
  try {
    // served by the window server, as the app opens it: no start card
    expect(await p.js(`Boolean(document.querySelector('.alone'))`)).toBe(false);
    // the page as it is on disk, from a server that is not the window's, with no word in the address (a page from http
    // may not go to a file: address; protocol file: takes the same way in ui.html, ALONE)
    const page = readFileSync(join(import.meta.dir, '..', 'src', 'window', 'ui.html'), 'utf8');
    const plain = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } }) });
    p.later = () => plain.stop(true);
    await p.js(`location.href = 'http://127.0.0.1:${plain.port}/ui.html'`).catch(() => {});
    expect(await p.until(`document.querySelector('.alone h1')?.textContent === 'Start Agentic Coder to use this window'`)).toBe(true);
    expect(await p.js(`document.querySelector('.alone .cmd').textContent.includes('coding')`)).toBe(true);
    await p.click('#pill'); // the title bar's model pill: its menu since 12 Dec 2026 (its Loops button went into the rail, 11 Dec)
    expect(await p.until(`document.getElementById('drops').textContent.includes('type coding in Terminal')`)).toBe(true);
    expect(p.errors).toEqual([]);
  } finally { p.later?.(); await p.close(); }
}, 60_000);

// 5 Dec 2026 (the owner's screenshot of a narrow window): the editor followed a path the model was still typing ("termin",
// "workbench-", a test file without its .mjs), each a tab saying "is not there", kept at every start, on six rows of tabs
// that left the file no room. Now a path is followed once whole, a kept tab whose file is gone closes itself, and the tabs
// are one row that scrolls sideways.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: a path still being typed opens nothing, a kept tab whose file is gone closes itself, and the tabs stay on one row in a narrow window', async () => {
  const p = await openWorkbench();
  try {
    const tabNames = `JSON.stringify(window.WB.state().tabs.flat())`;
    // the model writing a call: its path half typed, then whole
    p.setState({ live: { phase: 'working', writing: { path: 'src/to', pathDone: false, name: 'Write', tokens: 3 } } });
    await Bun.sleep(900);
    expect(await p.js(tabNames)).not.toContain('src/to');
    // whole, it still opens nothing on its own (15 Dec 2026)
    p.setState({ live: { phase: 'working', writing: { path: 'src/price.mjs', pathDone: true, name: 'Edit', tokens: 9 } } });
    await Bun.sleep(900);
    expect(await p.js(tabNames)).not.toContain('src/price.mjs');
    expect(await p.js(tabNames)).not.toContain('src/to"');
    // a tab kept from last time whose file is gone: closed by itself, no "is not there" left
    await p.js(`window.WB.openFile('src/gone-since.mjs', { dropGone: true, focus: false })`);
    expect(await p.until(`!window.WB.state().tabs.flat().includes('f:src/gone-since.mjs')`)).toBe(true);
    expect(await p.js(`[...document.querySelectorAll('.wbx-tab')].some((t) => t.textContent.includes('gone-since'))`)).toBe(false);
    // a narrow window with many tabs: one row that scrolls, the shown tab in view, the file with its room
    for (let i = 1; i <= 12; i++) writeFileSync(join(p.folder, 'src', `part-${i}-with-a-long-name.mjs`), `export const part${i} = ${i};\n`);
    await p.on('Emulation.setDeviceMetricsOverride', { width: 760, height: 860, deviceScaleFactor: 1, mobile: false });
    for (let i = 1; i <= 12; i++) await p.js(`window.WB.openFile('src/part-${i}-with-a-long-name.mjs')`);
    expect(await p.until(`[...document.querySelectorAll('.wbx-tab')].filter((t) => t.offsetParent).length >= 12`)).toBe(true);
    const bar = await p.js(`(() => { const t = document.querySelector('.wbx-group.focus .wbx-tabs') ?? document.querySelector('.wbx-tabs'); const on = t.querySelector('.wbx-tab.on').getBoundingClientRect(), r = t.getBoundingClientRect(); return { rows: new Set([...t.querySelectorAll('.wbx-tab')].map((x) => Math.round(x.getBoundingClientRect().top))).size, scrolls: t.scrollWidth > t.clientWidth, onInView: on.left >= r.left - 1 && on.right <= r.right + 1, ed: Math.round(document.querySelector('.wbx-group.focus .wbx-ed').getBoundingClientRect().height) }; })()`);
    expect(bar.rows).toBe(1);
    expect(bar.scrolls).toBe(true);
    expect(bar.onInView).toBe(true);
    expect(bar.ed).toBeGreaterThan(500);
    // under 640 px the file wraps its lines and has no minimap, so no line runs out of sight (15 Dec 2026)
    await p.on('Emulation.setDeviceMetricsOverride', { width: 600, height: 860, deviceScaleFactor: 1, mobile: false });
    expect(await p.until(`(() => { const e = window.monaco.editor.getEditors().find((x) => x.getModel() && x.getLayoutInfo().width > 0 && x.getLayoutInfo().width < 640); return Boolean(e) && e.getOption(window.monaco.editor.EditorOption.wordWrap) === 'on' && !e.getOption(window.monaco.editor.EditorOption.minimap).enabled; })()`)).toBe(true);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 90_000);

// 16 Dec 2026, the owner's screenshots of a wide window and the window plan's audit: in a wide window the conversation, the
// chat box and the status line share one centred column; under 1000 px the chat no longer takes the rail's 52 px from
// the editor; an open Explorer keeps the code itself 420 px; a dragged width comes back once there is room again.
test.skipIf(needs('chrome', findChrome) || needs('ci-browser'))('in a real browser: one centred column in a wide window, and the editor keeps 420 px of code at every width', async () => {
  const p = await openWorkbench();
  const size = (width) => p.on('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: false });
  const edges = `(() => { const r = (s) => document.querySelector(s)?.getBoundingClientRect(), b = r('#body'), i = r('#items'), f = r('#pframe'), m = r('#modes .modes');
    return { items: Math.round(i.width), frame: Math.round(f.width), left: Math.round(i.left - f.left), right: Math.round(i.right - f.right), modes: Math.round(m.left - f.left), even: Math.round((i.left - b.left) - (b.right - 8 - i.right)) }; })()`;
  try {
    expect(await p.until(`Boolean(document.getElementById('pframe')) && !document.getElementById('body').classList.contains('homepage')`)).toBe(true);
    // a wide window: the same 1060 px column for the conversation and the chat box, both edges, the spare room on both sides
    await size(2400);
    expect(await p.until(`document.getElementById('items').getBoundingClientRect().width === 1060`)).toBe(true);
    expect(await p.js(edges)).toEqual({ items: 1060, frame: 1060, left: 0, right: 0, modes: 0, even: 0 });
    // a window narrower than the column: the whole width, as before
    await size(1100);
    expect(await p.until(`document.getElementById('items').getBoundingClientRect().width < 1060`)).toBe(true);
    expect(await p.js(`(() => { const e = ${edges}; return { left: e.left, right: e.right, same: e.items === e.frame }; })()`)).toEqual({ left: 0, right: 0, same: true });
    // a file open in a 900 px window (the smallest the window goes) with a wide chat saved: the editor keeps 420 px
    await size(900);
    await p.js(`window.WB.openFile('src/price.mjs')`);
    expect(await p.until(`document.getElementById('wbrow').classList.contains('ed')`)).toBe(true);
    await p.js(`document.getElementById('wbrow').style.setProperty('--chatw', '1400px')`);
    const at900 = await p.js(`({ chat: Math.round(document.getElementById('body').getBoundingClientRect().width), editor: Math.round(document.getElementById('wb').getBoundingClientRect().width) })`);
    expect(at900.editor).toBeGreaterThanOrEqual(420);
    expect(at900.chat).toBeGreaterThanOrEqual(360);
    // the Explorer open beside it in a wider window: the code itself keeps 420 px, the Explorer is not counted in them
    await size(1500);
    await p.js(`window.WB.setView('files')`);
    expect(await p.until(`!document.querySelector('#wb .wbx-side').hidden`)).toBe(true);
    expect(await p.js(`Math.round(document.querySelector('#wb .wbx-main').getBoundingClientRect().width)`)).toBeGreaterThanOrEqual(420);
    // a width that fits again is the width as dragged
    await p.js(`window.WB.setView(null)`);
    await p.js(`document.getElementById('wbrow').style.setProperty('--chatw', '600px')`);
    expect(await p.until(`Math.round(document.getElementById('body').getBoundingClientRect().width) === 600`)).toBe(true);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
}, 60_000);
