// The window server (12 Oct 2026, the owner's picks: Agentic Coder in its own Mac window, Tauri, doing everything
// the terminal does, in the terminal's place). `coding` in a terminal starts it: it runs the real app in a pretend
// terminal (as the keeper does, sessions.mjs), takes what the app draws as data (bridge.mjs, over a socket only
// this user can open), and serves the window's page (ui.html) on this Mac only, at an address with a key nobody
// else has. The window (terminal/app/window/, a Tauri shell) opens that page. Keys and clicks come back the same
// way. Closing the window ends the app as closing its terminal did (it saves first); the app ending closes it.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, chmodSync, openSync, closeSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { homedir } from 'node:os';
import { execFile, spawn } from 'node:child_process';
import UI_PAGE from './ui.html' with { type: 'text' };
import STEPS_JS from './steps-page.js' with { type: 'text' };
import STEPS_CSS from './steps-page.css' with { type: 'text' };
import WB_KIT_JS from './workbench-kit.js' with { type: 'text' };
import WB_JS from './workbench.js' with { type: 'text' };
import WB_CSS from './workbench.css' with { type: 'text' };
import WB_HOST_JS from './workbench-host.js' with { type: 'text' };
import WB_ICONS_JS from './workbench-icons.js' with { type: 'text' };
import WB_AI_JS from './workbench-ai.js' with { type: 'text' };
import WB_LANG_JS from './workbench-lang.js' with { type: 'text' };
import WB_TESTS_JS from './workbench-tests.js' with { type: 'text' };
import WB_DEBUG_JS from './workbench-debug.js' with { type: 'text' };
import WB_WEB_JS from './workbench-web.js' with { type: 'text' };
import { staticFile, workbenchRoute, makeShells, watchFolder } from './workbench.mjs';
import { sourcesOf, siteFile, listPorts, testsOf, makeTestRuns } from './workbench-run.mjs';
import { makeDebugger } from './workbench-debug.mjs';

// The page with its timeline (steps-page.js and .css, 27 Oct 2026) put in where it says, so each file stays small.
// The workbench the same way (workbench.js and .css, 26 Nov 2026), then the window's own side of it (workbench-host.js).
const UI = UI_PAGE.replace('<!--steps-page-->', () => `<style>\n${STEPS_CSS}</style>\n<script>\n${STEPS_JS}</script>`)
  .replace('<!--workbench-->', () => `<style>\n${WB_CSS}</style>\n<script>\n${WB_ICONS_JS}</script>\n<script>\n${WB_KIT_JS}</script>\n<script>\n${WB_JS}</script>\n${[WB_AI_JS, WB_LANG_JS, WB_TESTS_JS, WB_DEBUG_JS, WB_WEB_JS].map((js) => `<script>\n${js}</script>`).join('\n')}\n<script>\n${WB_HOST_JS}</script>`);
import { VtScreen } from './vt.mjs';
import { cellRows, xterm } from './view.mjs';
import { selfCommand } from '../app/sessions.mjs';
import { listSessions } from '../app/store.mjs';
import { rigPixels, trimmed } from '../ui/bot-rig.mjs';
import { HOME } from '../../../models/index.mjs';

const APP_NAME = 'Agentic Coder Window.app';
// What /pic answers a picture as (media.mjs isImage's kinds the window's browser draws).
const PIC_TYPE = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.heif': 'image/heif', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.bmp': 'image/bmp' };
// The window's program: AGENTIC_WINDOW_APP, else the one `bun run window` installs, else a build of it here.
export function windowApp(env = process.env) {
  const tries = [env.AGENTIC_WINDOW_APP, join(HOME, 'app', APP_NAME, 'Contents', 'MacOS', 'agentic-coder-window'), join(HOME, 'build', 'window-target', 'release', 'agentic-coder-window')];
  return tries.find((p) => p && existsSync(p)) ?? null;
}
// A key compared in the same time whatever it holds (18 Nov 2026: `!==` stops at the first letter that differs).
export const sameKey = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
// A window that reads its page's address (with the key) from AGENTIC_WINDOW_URL, which no other account sees, instead
// of --url, which `ps` shows to every account on the Mac: build.sh marks it in its Info.plist (AgenticURLFromEnv) when
// main.rs reads it. An older window still gets --url.
export function urlFromEnv(exe) {
  try { return /<key>AgenticURLFromEnv<\/key>\s*<true\/>/.test(readFileSync(join(exe, '..', '..', 'Info.plist'), 'utf8')); } catch { return false; }
}
// `coding` in a terminal opens the window, unless: --terminal, -p, --bg, AGENTIC_WINDOW=off, over SSH or in tmux
// (no window to open there), not a Mac, the tests, or no window built.
export function windowWanted(opts = {}, env = process.env) {
  if (opts.terminal || opts.print || opts.bg) return false;
  if (/^(off|0|no|false|terminal)$/i.test(String(env.AGENTIC_WINDOW ?? ''))) return false;
  if (env.SSH_CONNECTION || env.SSH_TTY || env.TMUX || env.NODE_ENV === 'test') return false;
  if (process.platform !== 'darwin') return false;
  return Boolean(windowApp(env));
}
// `coding` in a terminal (14 Oct 2026, the owner's pick: the window lets Terminal go): the window starts as
// `coding window` in a session of its own (detached), so closing that Terminal leaves it open. What it prints
// goes to ~/.agentic-coder/logs/window.log. Returns the command it started.
export function openWindowFree({ folder = process.cwd(), args = [], env = process.env, run = spawn } = {}) {
  const cmd = [...selfCommand(), 'window', '--folder', folder, ...args.filter((a) => a !== '--terminal')];
  const logs = join(HOME, 'logs');
  let out = 'ignore';
  try { mkdirSync(logs, { recursive: true }); out = openSync(join(logs, 'window.log'), 'a'); } catch {}
  const child = run(cmd[0], cmd.slice(1), { cwd: folder, env, detached: true, stdio: ['ignore', out, out] });
  child.unref?.();
  if (typeof out === 'number') try { closeSync(out); } catch {}
  return cmd;
}
// What runs in the pretend terminal: the installed `coding` (so /update restarts it there), else this program.
function appCommand(args, env) {
  if (env.AGENTIC_LAUNCHER && existsSync(env.AGENTIC_LAUNCHER)) return [env.AGENTIC_LAUNCHER, ...args];
  const launcher = join(homedir(), '.local', 'bin', 'coding');
  if (process.execPath === join(homedir(), '.agentic-coder', 'app', 'agentic-coder') && existsSync(launcher)) return [launcher, ...args];
  return [...selfCommand(), ...args];
}
// Files dropped on the window (main.rs hands the page their paths): typed as Terminal types a drop, each path
// with its spaces and marks escaped by \ and a space after, so the app makes each one a chip (app/attach.mjs).
export const dropText = (paths) => paths.filter((p) => typeof p === 'string' && p).map((p) => `${p.replace(/[\s!"#$&'()*,;<>?[\\\]^`{|}~=]/g, '\\$&')} `).join('');
// Another window, a program of its own (19 Nov 2026, the owner: "open more than 1 chat and use more than
// 1 agentic coder at a time"): `coding window --folder <at>` started detached, so this window closing leaves it open.
function openAnother(at, args, env) {
  const [cmd, ...rest] = appCommand(['window', '--folder', at, ...args], env);
  const child = spawn(cmd, rest, { cwd: at, env: { ...env, AGENTIC_WINDOW_DETACH: '1' }, detached: true, stdio: 'ignore' });
  child.on('error', () => {}); // a program that cannot start must not take this window down with it
  child.unref();
}
// A saved conversation's id as the Chats list gives it: letters, digits, . _ -, never a leading - (not an option).
const chatId = (id) => typeof id === 'string' && /^[A-Za-z0-9._][A-Za-z0-9._-]{0,159}$/.test(id);
const tilde = (p) => String(p ?? '').replace(homedir(), '~');
const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.round(Number(n) || a)));
const bot = (pose) => trimmed(rigPixels(pose)).px.map((row) => row.map((c) => (c == null ? null : xterm(c))));
const BOT = { ready: bot({ size: 'full', state: 'ready' }), work: bot({ size: 'full', state: 'ready', arms: 'type', armPhase: 0.5, eyes: 'half', look: { x: 0, y: 1 } }), happy: bot({ size: 'full', state: 'ready', arms: 'up', eyes: 'happy' }) };

// The tab strip (5 Dec 2026, design 1 · Tabs on top): at most TABS_MAX conversations in one window; one that waits on you
// is said by the Mac after ASK_NOTE_MS. 8 since 9 Dec 2026 (the owner: "allow more than 4 conversations? i want up to 8").
export const TABS_MAX = 8;
// Done and not looked at (9 Dec 2026, the owner: "when the chat / conversation is done, to blink or flash red to show me it needs
// my attention"): a turn that ends (work → idle) while its tab isn't the one shown, or while the window isn't in front, marks it
// done until it's shown in a window in front. → whether it's done now.
export function doneOf(was, now, { shown = false, focused = true, done = false } = {}) {
  if (now === 'work' || now === 'asks') return false;
  if (shown && focused) return false;
  return done || (was === 'work' && now === 'idle');
}
export const ASK_NOTE_MS = 30e3;
// What a run is doing, from the app's last state: asks (a question or a permission waits on you), work (a turn under way),
// starting (nothing said yet), else idle.
export function stateOf(run) {
  const l = run?.st?.last;
  if (!l) return 'starting';
  if (l.perm) return 'asks';
  if (l.live && l.live.phase && l.live.phase !== 'idle') return 'work';
  return 'idle';
}
// The window's own arguments for another tab: the same, without the conversation the first tab resumed.
export function withoutResume(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) { if (args[i] === '--resume') { i++; continue; } if (/^--resume=/.test(args[i])) continue; out.push(args[i]); }
  return out;
}
// A tab's title: the conversation's first message, else "New conversation".
export function titleOf(run) {
  const st = run?.st;
  for (const k of st?.order ?? []) { const v = st.items[k]; if (v?.t === 'user' && v.text) return String(v.text).replace(/\s+/g, ' ').trim().slice(0, 60); }
  return 'New conversation';
}

// One window on one folder. Resolves with the last conversation's exit code once every one has ended.
export async function runWindow({ folder = process.cwd(), args = [], env = process.env, open = true, port = 0, cols = 140, rows = 44, onUrl = null, say = (t) => process.stdout.write(t), command = null, another = (at, more) => openAnother(at, more, env) } = {}) {
  const key = randomBytes(18).toString('hex');
  const dir = join(HOME, 'window');
  mkdirSync(dir, { recursive: true, mode: 0o700 });

  // Up to TABS_MAX conversations in one window (5 Dec 2026, the owner's pick "1 · Tabs on top": a tab for each, ⌘1–⌘8,
  // one that waits on you in amber). Each is a run: the real app in its own pretend terminal, with its own bridge socket,
  // key and kept state. The page sees the active run as it saw the one app before (hello, state, reset, screen), and every
  // run in short as the tab strip (tabsOf). The first run keeps the socket's old name (<pid>.sock).
  const clients = new Set();
  const sendAll = (m) => { const s = JSON.stringify(m); for (const ws of clients) ws.send(s); };
  const runs = new Map(); // id → run
  let active = null; // the run the page shows
  let nextId = 1;
  let ended = null; // the exit code of the last run, once every run has ended
  let resolveEnd = null;
  const allEnded = new Promise((r) => { resolveEnd = r; });
  const childBase = { ...env, AGENTIC_WINDOW_CHILD: '1', AGENTIC_SESSIONS: 'off', TERM: env.TERM && env.TERM !== 'dumb' ? env.TERM : 'xterm-256color' };
  delete childBase.AGENTIC_IN_HOST;
  const helloOf = (run) => ({ t: 'hello', state: run.st.last ? { ...run.st.last, items: run.st.items, order: run.st.order, steps: run.st.steps } : null, folder: tilde(folder), cols: run.vt.cols, rows: run.vt.rows, bot: BOT, tabs: tabsOf(), active: run.id });
  let tabsSent = '';
  const pushTabs = () => { const t = tabsOf(); const j = JSON.stringify(t); if (j === tabsSent) return; tabsSent = j; sendAll({ t: 'tabs', tabs: t, active: active?.id ?? null }); noteAsks(t); };
  function tabsOf() { return [...runs.values()].map((r) => ({ id: r.id, title: titleOf(r), state: stateOf(r), since: r.since, ...(r.done ? { done: true } : {}) })); }
  // Whether any page of this window is in front (each says so: { t: 'focus', on }); a turn ending unseen marks its tab done.
  const focusedNow = () => [...clients].some((ws) => ws.data.focused !== false);
  function makeRun(more = []) {
    const id = nextId++;
    const sockPath = join(dir, id === 1 ? `${process.pid}.sock` : `${process.pid}-${id}.sock`);
    try { rmSync(sockPath, { force: true }); } catch {}
    // What the app said last, whole, for a page that opens, reloads or switches to it now.
    const st = { items: {}, order: [], steps: {}, last: null };
    // The app's side (bridge.mjs): one line of JSON per state; a new connection is the app started again (/update).
    // Only a connection whose first line is this run's key is the app (14 Oct 2026): a test's copy of the app that
    // had the socket in its environment connected too, and the window dropped the conversation for that copy's drawing.
    const appKey = randomBytes(18).toString('hex');
    const run = { id, st, appKey, sockPath, appSock: null, proc: null, vt: null, screenTimer: null, since: Date.now(), was: 'starting' };
    const onLine = (line) => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.t === 'state') {
        Object.assign(st.items, m.items);
        if (m.order) { st.order = m.order; const keep = new Set(m.order); for (const k of Object.keys(st.items)) if (!keep.has(k)) delete st.items[k]; }
        // the timeline's steps (bridge.mjs stepsOf): kept for a page that opens later, the newest 4,000
        if (m.steps) { Object.assign(st.steps, m.steps); const ks = Object.keys(st.steps); if (ks.length > 4000) for (const k of ks.slice(0, ks.length - 4000)) delete st.steps[k]; }
        const { items, order, steps, ...rest } = m;
        st.last = rest;
        const now = stateOf(run);
        run.done = doneOf(run.was, now, { shown: run === active, focused: focusedNow(), done: run.done });
        if (now !== run.was) { run.was = now; run.since = Date.now(); }
      }
      if (run === active) sendAll(m);
      pushTabs();
    };
    run.bridge = Bun.listen({
      unix: sockPath,
      socket: {
        open(s) { s.data = { inbox: '', app: false }; },
        data(s, d) {
          s.data.inbox += Buffer.from(d).toString('utf8');
          let i;
          while ((i = s.data.inbox.indexOf('\n')) >= 0) {
            const l = s.data.inbox.slice(0, i); s.data.inbox = s.data.inbox.slice(i + 1);
            if (s.data.app) { if (s === run.appSock) onLine(l); continue; }
            let m; try { m = JSON.parse(l); } catch { m = null; }
            if (m?.t !== 'hi' || !sameKey(m.key, appKey)) { s.end(); return; }
            s.data.app = true; run.appSock = s; st.items = {}; st.order = []; st.steps = {}; st.last = null;
            // clicks that came while the app's link was down (bridge.mjs dials again), sent now it is back
            for (const l of (run.heldActs ?? []).splice(0)) s.write(l);
            if (run === active) sendAll({ t: 'reset' });
          }
        },
        close(s) { if (s === run.appSock) run.appSock = null; },
      },
    });
    try { chmodSync(sockPath, 0o600); } catch {}
    // The app, in a pretend terminal; what it draws is also kept as a screen (vt.mjs) for what the window has no view of.
    const size = active?.vt ? [active.vt.cols, active.vt.rows] : [cols, rows];
    run.vt = new VtScreen(size[0], size[1], { reply: (x) => { try { run.proc?.terminal?.write(x); } catch {} } });
    run.pushScreen = () => {
      if (run !== active || run.screenTimer || ![...clients].some((ws) => ws.data.screen)) return;
      run.screenTimer = setTimeout(() => {
        run.screenTimer = null;
        const m = JSON.stringify({ t: 'screen', rows: cellRows(run.vt.cells()), cols: run.vt.cols, nrows: run.vt.rows, cursor: { x: run.vt.x, y: run.vt.y, on: run.vt.cursorOn } });
        for (const ws of clients) if (ws.data.screen) ws.send(m);
      }, 50);
    };
    // command: what runs in the pretend terminal instead of the app (the tests' stand-in).
    run.proc = Bun.spawn(command ?? appCommand([...(id === 1 ? args : withoutResume(args)).filter((a) => a !== '--terminal'), ...more], env), {
      cwd: folder, env: { ...childBase, AGENTIC_WINDOW_SOCK: sockPath, AGENTIC_WINDOW_KEY: appKey },
      terminal: { cols: size[0], rows: size[1], data(_t, bytes) { run.vt.write(bytes); run.pushScreen(); } },
    });
    runs.set(id, run);
    run.proc.exited.then((code) => runGone(run, code));
    return run;
  }
  // Show another run: the page is told it all again, as a page that opens now is.
  function showRun(run) {
    if (!run || !runs.has(run.id)) return;
    active = run;
    if (focusedNow()) run.done = false;
    const h = JSON.stringify(helloOf(run));
    for (const ws of clients) ws.send(h);
    tabsSent = JSON.stringify(tabsOf());
    run.pushScreen();
  }
  // A run ended (its /exit, its tab closed, or the app quit): its tab goes; the window ends with the last one.
  async function runGone(run, code) {
    runs.delete(run.id);
    try { run.bridge.stop(true); } catch {}
    try { rmSync(run.sockPath, { force: true }); } catch {}
    if (!runs.size) { ended = code ?? 0; resolveEnd(ended); return; }
    if (run === active) showRun([...runs.values()].at(-1));
    pushTabs();
  }
  function endRun(run) {
    if (!run || run.closing) return; run.closing = true;
    try { run.proc.terminal.close(); } catch {}
    setTimeout(() => { try { run.proc.kill('SIGHUP'); } catch {} }, 300).unref?.();
    setTimeout(() => { try { run.proc.kill('SIGKILL'); } catch {} }, 8000).unref?.();
  }
  // A conversation that waits on you (a question or a permission open) for ASK_NOTE_MS is said once by the Mac
  // (5 Dec 2026: one waited 9 h 12 min on three questions with nothing to tell you). Off with AGENTIC_WINDOW_NOTIFY=off.
  const asked = new Map(); // run id → timer
  function noteAsks(tabs) {
    for (const t of tabs) {
      if (t.state === 'asks' && !asked.has(t.id)) {
        if (command || env.AGENTIC_WINDOW_NOTIFY === 'off') { asked.set(t.id, null); continue; }
        asked.set(t.id, setTimeout(() => {
          const r = runs.get(t.id);
          if (r && stateOf(r) === 'asks') execFile('osascript', ['-e', `display notification ${JSON.stringify(`${titleOf(r)} is waiting for your answer`)} with title "Agentic Coder needs you" sound name "Glass"`], () => {});
        }, ASK_NOTE_MS));
      } else if (t.state !== 'asks' && asked.has(t.id)) { clearTimeout(asked.get(t.id)); asked.delete(t.id); }
    }
  }
  active = makeRun();

  // The workbench (workbench.mjs): the terminal pane's shells, each closed with the page that opened it, and a note to
  // the page when files change under the folder (the model's edits show in the tree and the open tabs).
  const shells = makeShells({ folder, env, data: (id, text) => sendAll({ t: 'wbx-term', id, data: text }), ended: (id, code) => sendAll({ t: 'wbx-term', id, ended: true, code }) });
  const watcher = watchFolder(folder, (paths) => sendAll({ t: 'wbx-fs', paths }));
  // The workbench's tests and debugger (workbench-run.mjs, workbench-debug.mjs): what they print and do goes to every page.
  const testRuns = makeTestRuns({ folder, env, send: sendAll });
  const debug = makeDebugger({ folder, env, send: sendAll });
  // The browser preview's own key: a page of the folder shown in the workbench gets this one in its address, never the
  // window's (with which the page could drive the conversation).
  const siteKey = randomBytes(18).toString('hex');

  // The window's page and its line to the app: this Mac only, and only with the key.
  const server = Bun.serve({
    hostname: '127.0.0.1', port,
    fetch(req, srv) {
      const u = new URL(req.url);
      // The editor's and the terminal's own files (two packages anyone can download): by their address alone, since
      // their loaders ask for them without the key. Nothing of the folder or the conversation is under these.
      if (req.method === 'GET' || req.method === 'HEAD') { const f = staticFile(u.pathname); if (f) return new Response(req.method === 'HEAD' ? null : Bun.file(f.file), { headers: { 'content-type': f.type, 'cache-control': 'max-age=3600' } }); }
      if (u.pathname.startsWith('/wb/site/') && req.method === 'GET') {
        const [, , , k, ...rest] = u.pathname.split('/');
        return sameKey(k, siteKey) ? siteFile(folder, rest.join('/')) : new Response('Not here.', { status: 403 });
      }
      if (!sameKey(u.searchParams.get('t'), key)) return new Response('Not here.', { status: 403 });
      if (u.pathname === '/wb/sources') return Response.json(sourcesOf(folder, u.searchParams.getAll('near').filter((p) => p && p.length < 500).slice(0, 20)), { headers: { 'cache-control': 'no-store' } });
      if (u.pathname === '/wb/tests') return Response.json(testsOf(folder), { headers: { 'cache-control': 'no-store' } });
      if (u.pathname === '/wb/ports') return Response.json({ ports: listPorts({ not: [server.port] }) });
      if (u.pathname === '/wb/site-key') return Response.json({ base: `/wb/site/${siteKey}/` });
      if (u.pathname.startsWith('/wb/')) return workbenchRoute(req, u, folder, { home: HOME });
      if (u.pathname === '/ws') return srv.upgrade(req, { data: { screen: false } }) ? undefined : new Response('Not here.', { status: 400 });
      if (u.pathname === '/') return new Response(UI, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
      if (u.pathname === '/sessions') { let list = []; try { list = listSessions(folder).slice(0, 200); } catch {} return Response.json(list); }
      if (u.pathname === '/pic') {
        // A picture in the prompt's tray or in a message you sent (bridge.mjs trayOf, view.mjs picsOf): only a file the
        // app named there, never any other path.
        const f = u.searchParams.get('f') ?? '';
        const named = [...runs.values()].some(({ st }) => (st.last?.tray ?? []).some((x) => x.file === f) || Object.values(st.items).some((v) => v?.pics?.some((p) => p.file === f)));
        if (!named || !existsSync(f)) return new Response('Not here.', { status: 404 });
        return new Response(Bun.file(f), { headers: { 'content-type': PIC_TYPE[extname(f).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' } }); // a copy's name can come back after the week's clean-up: never an old picture
      }
      if (u.pathname === '/reveal') { execFile('open', [folder]); return Response.json({ ok: true }); }
      if (u.pathname === '/other-folder') {
        // A folder picked in the Mac's own dialog, then a window of its own on it.
        return new Promise((resolve) => execFile('osascript', ['-e', 'POSIX path of (choose folder with prompt "Open Agentic Coder in which folder?")'], (err, out) => {
          const at = String(out ?? '').trim();
          if (err || !at) return resolve(Response.json({ ok: false }));
          another(at, []);
          resolve(Response.json({ ok: true, folder: tilde(at) }));
        }));
      }
      if (u.pathname === '/new-window') {
        // Another window on this folder, beside this one: a new conversation, or a saved one (?resume=<id>).
        const id = u.searchParams.get('resume');
        if (id != null && !chatId(id)) return Response.json({ ok: false }, { status: 400 });
        try { another(folder, id ? ['--resume', id] : []); } catch { return Response.json({ ok: false }, { status: 500 }); }
        return Response.json({ ok: true, folder: tilde(folder) });
      }
      return new Response('Not here.', { status: 404 });
    },
    websocket: {
      open(ws) {
        clients.add(ws);
        ws.send(JSON.stringify(helloOf(active)));
      },
      message(ws, raw) {
        let m; try { m = JSON.parse(String(raw)); } catch { return; }
        const run = active;
        if (m.t === 'keys' && typeof m.data === 'string') run?.proc.terminal.write(m.data);
        else if (m.t === 'paste' && typeof m.text === 'string') run?.proc.terminal.write(`\x1b[200~${m.text}\x1b[201~`);
        else if (m.t === 'drop' && Array.isArray(m.paths) && dropText(m.paths)) run?.proc.terminal.write(`\x1b[200~${dropText(m.paths)}\x1b[201~`);
        // every run takes the window's size, so a tab shown later is drawn for it
        else if (m.t === 'resize') { const c = clamp(m.cols, 80, 320), r = clamp(m.rows, 24, 140); for (const x of runs.values()) if (c !== x.vt.cols || r !== x.vt.rows) { try { x.proc.terminal.resize(c, r); } catch {} x.vt.resize(c, r); } }
        // A click while the app's link is down is kept for it (9 Dec 2026: before, it was dropped without a word).
        else if (m.t === 'act' && run) { const l = `${JSON.stringify(m)}\n`; if (run.appSock) run.appSock.write(l); else { (run.heldActs ??= []).push(l); if (run.heldActs.length > 50) run.heldActs.shift(); } }
        else if (m.t === 'screen') { ws.data.screen = Boolean(m.on); if (m.on) run?.pushScreen(); }
        // a page in front again: the tab it shows has been seen (doneOf)
        else if (m.t === 'focus') { ws.data.focused = Boolean(m.on); if (m.on && active?.done) { active.done = false; pushTabs(); } }
        // The tab strip: a new conversation (or a saved one, resume), another shown, one closed (it saves, then ends).
        else if (m.t === 'tab') {
          if (m.op === 'new') {
            if (runs.size >= TABS_MAX) { ws.send(JSON.stringify({ t: 'tabs', tabs: tabsOf(), active: active?.id ?? null, why: `${TABS_MAX} conversations are open, the most at once. Close one first.` })); return; }
            if (m.resume != null && !chatId(m.resume)) return;
            showRun(makeRun(m.resume ? ['--resume', m.resume] : []));
            pushTabs();
          } else if (m.op === 'go') showRun(runs.get(Number(m.id)));
          else if (m.op === 'close') endRun(runs.get(Number(m.id)));
        }
        else if (m.t === 'wbx-term' && typeof m.id === 'string' && /^t[a-z0-9]{1,12}$/.test(m.id)) {
          if (m.op === 'open') { const r = shells.open(m.id, { cols: m.cols, rows: m.rows }); if (r.ok) (ws.data.terms ??= new Set()).add(m.id); else ws.send(JSON.stringify({ t: 'wbx-term', id: m.id, why: r.why })); }
          else if (!ws.data.terms?.has(m.id)) return;
          else if (m.op === 'data' && typeof m.data === 'string') shells.write(m.id, m.data);
          else if (m.op === 'resize') shells.resize(m.id, m.cols, m.rows);
          else if (m.op === 'close') { shells.close(m.id); ws.data.terms.delete(m.id); }
        }
        else if (m.t === 'wbx-test' && typeof m.id === 'string' && /^r[a-z0-9]{1,12}$/.test(m.id)) {
          if (m.op === 'run') { const r = testRuns.run({ id: m.id, path: typeof m.path === 'string' ? m.path : null, name: typeof m.name === 'string' ? m.name : null }); if (!r.ok) ws.send(JSON.stringify({ t: 'wbx-test', id: m.id, why: r.why })); }
          else if (m.op === 'stop') testRuns.stop(m.id);
        }
        else if (m.t === 'wbx-dbg' && typeof m.id === 'string' && /^d[a-z0-9]{1,12}$/.test(m.id)) {
          if (m.op === 'start') { const r = debug.start({ id: m.id, path: m.path, runtime: m.runtime, bps: m.bps && typeof m.bps === 'object' ? m.bps : {} }); ws.send(JSON.stringify({ t: 'wbx-dbg', id: m.id, op: 'begun', ...r })); }
          else if (m.op === 'stop') debug.stop(m.id);
          else if (m.op === 'cmd') debug.cmd({ ...(m.args ?? {}), id: m.id, op: m.cmd, req: m.req ?? null });
        }
      },
      close(ws) { clients.delete(ws); for (const id of ws.data.terms ?? []) shells.close(id); },
    },
  });
  const url = `http://127.0.0.1:${server.port}/?t=${key}`;
  onUrl?.(url);

  // The window itself. Closing it ends the app as closing its terminal did: it saves, then ends.
  let win = null;
  if (open) {
    const exe = windowApp(env);
    const title = ['--title', `Agentic Coder — ${tilde(folder)}`];
    if (exe) win = urlFromEnv(exe) ? Bun.spawn([exe, ...title], { env: { ...process.env, AGENTIC_WINDOW_URL: url }, stdio: ['ignore', 'ignore', 'ignore'] }) : Bun.spawn([exe, '--url', url, ...title], { stdio: ['ignore', 'ignore', 'ignore'] });
    else execFile('open', [url]);
    say(`Agentic Coder is open in its own window (${tilde(folder)}). Closing it quits. \`coding --terminal\` runs it here instead.\n`);
  }
  // Closing the window ends every conversation in it, as closing its terminal did: each saves, then ends.
  const endApp = () => { for (const r of runs.values()) endRun(r); };
  win?.exited.then(endApp);
  const stopAll = () => { endApp(); };
  process.on('SIGINT', stopAll); process.on('SIGTERM', stopAll); process.on('SIGHUP', stopAll);

  const code = await allEnded;
  sendAll({ t: 'exit', code });
  await Bun.sleep(150);
  try { win?.kill(); } catch {}
  for (const t of asked.values()) clearTimeout(t);
  shells.closeAll(); watcher.close(); testRuns.stopAll(); debug.stopAll();
  server.stop(true);
  return code ?? 0;
}
