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
import PLACES_JS from './places.js' with { type: 'text' };
import PLACES_CSS from './places.css' with { type: 'text' };
import { makePlaces } from './places.mjs';
import { staticFile, workbenchRoute, makeShells, watchFolder } from './workbench.mjs';
import { sourcesOf, siteFile, listPorts, testsOf, makeTestRuns } from './workbench-run.mjs';
import { makeDebugger } from './workbench-debug.mjs';

// The page with its timeline (steps-page.js and .css, 27 Oct 2026) put in where it says, so each file stays small.
// The workbench the same way (workbench.js and .css, 26 Nov 2026), then the window's own side of it (workbench-host.js).
// The rail, the Agents board, Review, Git, the hub's pages and ⌘K (places.js and .css, 11 Dec 2026) the same way.
const UI = UI_PAGE.replace('<!--places-->', () => `<style>\n${PLACES_CSS}</style>\n<script>\n${PLACES_JS}</script>`).replace('<!--steps-page-->', () => `<style>\n${STEPS_CSS}</style>\n<script>\n${STEPS_JS}</script>`)
  .replace('<!--workbench-->', () => `<style>\n${WB_CSS}</style>\n<script>\n${WB_ICONS_JS}</script>\n<script>\n${WB_KIT_JS}</script>\n<script>\n${WB_JS}</script>\n${[WB_AI_JS, WB_LANG_JS, WB_TESTS_JS, WB_DEBUG_JS, WB_WEB_JS].map((js) => `<script>\n${js}</script>`).join('\n')}\n<script>\n${WB_HOST_JS}</script>`);
import { VtScreen } from './vt.mjs';
import { cellRows, xterm } from './view.mjs';
import { selfCommand } from '../app/sessions.mjs';
import { listSessions } from '../app/store.mjs';
import { rigPixels, trimmed } from '../ui/bot-rig.mjs';
import { HOME } from '../../../models/index.mjs';
import { noted } from '../quiet.mjs';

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
  try { mkdirSync(logs, { recursive: true }); out = openSync(join(logs, 'window.log'), 'a'); } catch (e) { noted('server mkdirSync', e); }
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
// A tab's colour (10 Dec 2026, the owner: "red for when there is an error or issue that stops the chat, yellow when it needs
// my attention and green when its done or complete or ready to move on to the next task"; before, 9 Dec, a turn that ended
// unseen flashed red whatever its end). Their picks: red for an error, stuck, the step limit, a model that will not start or
// whose server keeps stopping, and an app that crashed; nothing when you stopped it yourself (esc, or "no"); each flashes
// until you have looked at it (its tab shown, the window in front), then stays, steady, until your next message.
// The request's end line says how it ended (bridge.mjs outcomeOf: its reason and words); a red note with no end (the model
// could not start) is a fault. Each counts once, by its key: seen holds the keys already counted.
export const STOPS = { error: 'Stopped by an error', stuck: 'Stopped: it was stuck', limit: 'Stopped at the step limit' };
export const ALERT_WORDS = { error: 'stopped', needs: 'needs you', done: 'done' };
// → { alert, seen }: alert { kind: error | needs | done, why } or null; prev: the alert so far; was, now: stateOf before and now.
export function alertOf(prev, was, now, outcome, seen = {}) {
  const end = outcome?.end ?? null;
  const fault = outcome?.fault ?? null;
  const next = { end: end?.key ?? seen.end ?? null, fault: fault?.key ?? seen.fault ?? null };
  // a question or a permission waits on you: yellow, until it is answered
  if (now === 'asks') return { alert: prev?.kind === 'needs' ? prev : { kind: 'needs', why: 'Waiting for your answer' }, seen: next };
  // your next message (or your answer) is under way: the colour goes
  if (now === 'work') return { alert: null, seen: next };
  const newEnd = end && end.key !== seen.end ? end : null;
  const newFault = fault && fault.key !== seen.fault ? fault : null;
  if (newEnd) {
    if (STOPS[newEnd.reason]) return { alert: { kind: 'error', why: [newEnd.text || STOPS[newEnd.reason], newEnd.reason === 'error' && fault ? fault.text : null].filter(Boolean).join(': ') }, seen: next };
    if (newEnd.reason === 'done') return { alert: { kind: 'done', why: 'Done: ready for the next task' }, seen: next };
    return { alert: null, seen: next }; // you stopped it (esc, or "no")
  }
  if (newFault) return { alert: { kind: 'error', why: newFault.text }, seen: next };
  // a question answered with no end yet (or closed): its yellow goes; anything else stays as it was
  return { alert: prev?.kind === 'needs' ? null : prev, seen: next };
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
// Sleeping tabs (11 Dec 2026, the redesign's "speed + stability", measured that day: one window with 5 tabs was 5 apps of
// 124–153 MB each, ~770 MB of an 8 GB Mac): a tab not shown, idle AGENTIC_TAB_SLEEP_MIN minutes (20; off or 0: never)
// with nothing waiting on it, saves and ends its app. Its tab stays, "zz"; shown again it wakes, its conversation picked up
// (--resume) by a new app in the same place. Never one that works, asks, has text typed, a panel or a loop open, helpers
// at work, a colour not looked at yet, or a conversation it could not pick up again.
export function sleepMs(env = process.env) {
  const v = String(env.AGENTIC_TAB_SLEEP_MIN ?? '').trim();
  if (/^(off|no|false|never)$/i.test(v)) return 0;
  const n = v === '' ? 20 : Number(v);
  return Number.isFinite(n) && n > 0 ? n * 60_000 : 0;
}
export function canSleep(run, now = Date.now(), ms = sleepMs()) {
  if (!ms || !run || run.asleep || run.dead || run.closing) return false;
  const l = run.st?.last;
  if (!l || stateOf(run) !== 'idle') return false;
  if (l.perm || l.panel || l.full || l.input?.value || l.queued || l.loopsBadge || l.live?.helpers || l.tray?.length) return false;
  if (run.alert && !run.alert.seen) return false;
  if (titleOf(run) !== 'New conversation' && !l.session) return false;
  return now - (run.since ?? now) >= ms;
}
// The last words the model said in a conversation, for the Agents board's card.
export function lastWords(run) {
  const st = run?.st;
  for (const k of [...(st?.order ?? [])].reverse()) { const v = st.items[k]; if (v?.t === 'text' && v.text) return String(v.text).replace(/[*`#>_]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160); }
  return null;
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
  function tabsOf() { return [...runs.values()].map((r) => ({ id: r.id, title: r.asleep ? r.asleep.title : titleOf(r), state: r.asleep ? 'asleep' : r.dead ? 'gone' : stateOf(r), since: r.asleep ? r.asleep.at : r.since, ...(r.asleep ? { asleep: true } : {}), ...(r.alert ? { alert: r.alert.kind, why: r.alert.why, seen: Boolean(r.alert.seen) } : {}) })); }
  // The Agents board's look at every tab (places.mjs /places/agents): asked for each second while the board shows, so the
  // tab strip's message stays small and sent only when a tab changes.
  function agentsOf() {
    return { now: Date.now(), active: active?.id ?? null, sleepMin: SLEEP_MS / 60_000, tabs: [...runs.values()].map((r) => {
      const l = r.st?.last, live = l?.live ?? {};
      return { id: r.id, title: r.asleep ? r.asleep.title : titleOf(r), state: r.asleep ? 'asleep' : r.dead ? 'gone' : stateOf(r), since: r.asleep ? r.asleep.at : r.since, alert: r.alert?.kind ?? null, why: r.alert?.why ?? null,
        model: l?.modelName ?? null, served: l?.served ?? null, mode: l?.mode ?? null, phase: live.phase ?? null, verb: live.verb ?? null, turnStart: live.turnStart ?? null, tokens: live.tokens ?? 0, tps: live.tps ?? null, task: live.task ?? null,
        running: live.running?.label ? `${live.running.label}${live.running.arg ? ` ${live.running.arg}` : ''}`.slice(0, 160) : null, writing: live.writing?.path ?? null, waiting: Boolean(live.waiting),
        asks: l?.perm ? String(l.perm.question || l.perm.title || l.perm.command || l.perm.name || 'a question').slice(0, 160) : null,
        helpers: live.helpers ?? null, loops: l?.loopsBadge ?? null, spend: l?.spend ?? '', ctx: l?.stats ?? null, pid: r.proc?.pid ?? null, last: r.asleep ? null : lastWords(r), canSleep: !r.asleep && r !== active && canSleep(r, Infinity, 1),
        ...workOf(r) };
    }) };
  }
  // The Agents board's lanes (15 Dec 2026, the owner's pick "Design 3 · Lanes+"): what each tab has done so far, from what
  // the window holds already: its to-dos, the files it changed, its tool steps (the newest 6 with their time) and the
  // speeds of its last replies.
  function workOf(r) {
    const l = r.st?.last;
    const todos = l?.todos ?? [], done = (t) => t.status === 'done' || t.status === 'completed';
    const files = (l?.files ?? []).map((f) => ({ name: tilde(f.name ?? ''), add: f.add ?? 0, del: f.del ?? 0 }));
    const tools = Object.values(r.st?.steps ?? {}).filter((s) => s && !['think', 'said', 'note', 'machine'].includes(s.k));
    return {
      todo: todos.length ? { done: todos.filter(done).length, total: todos.length, now: String(todos.find((t) => !done(t))?.text ?? todos.find((t) => !done(t))?.content ?? '').slice(0, 120) || null } : null,
      files: { n: files.length, add: files.reduce((s, f) => s + f.add, 0), del: files.reduce((s, f) => s + f.del, 0), list: files.slice(0, 6) },
      tools: tools.length,
      steps: tools.slice(-6).map((s) => ({ label: String(s.label ?? s.k ?? ''), arg: String(s.path ?? s.arg ?? '').slice(0, 80), ms: s.ms ?? null, err: Boolean(s.err) })),
      speeds: (l?.meter?.speeds ?? []).map((x) => (typeof x === 'number' ? x : x?.tps ?? null)).filter((x) => x != null).slice(-12),
    };
  }
  // Whether any page of this window is in front (each says so: { t: 'focus', on }); a colour that comes while its tab is not
  // the one shown, or while the window is not in front, flashes until it is (alertOf).
  const focusedNow = () => [...clients].some((ws) => ws.data.focused !== false);
  // The shown tab, in front: its colour has been seen (it stops flashing, and stays).
  const markSeen = (run) => { if (run?.alert && !run.alert.seen && run === active && focusedNow()) { run.alert = { ...run.alert, seen: true }; return true; } return false; };
  // A new colour on a tab: seen at once when it is the one in front; red says so on the Mac too (as a question does).
  function setAlert(run, alert) {
    const was = run.alert;
    if (alert && was && alert.kind === was.kind && alert.why === was.why) return;
    run.alert = alert ? { ...alert, seen: false } : null;
    markSeen(run);
    if (alert?.kind === 'error' && !run.alert.seen) noteStop(run);
  }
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
        // the first state of a connection (a start, or the app started again by /update): what it holds already is old news
        if (!run.counted) run.counted = { end: m.outcome?.end?.key ?? null, fault: m.outcome?.fault?.key ?? null };
        else { const a = alertOf(run.alert, run.was, now, m.outcome, run.counted); run.counted = a.seen; setAlert(run, a.alert); }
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
            s.data.app = true; run.appSock = s; st.items = {}; st.order = []; st.steps = {}; st.last = null; run.counted = null;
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
    markSeen(run);
    const h = JSON.stringify(helloOf(run));
    for (const ws of clients) ws.send(h);
    tabsSent = JSON.stringify(tabsOf());
    run.pushScreen();
  }
  // A run ended (its /exit, its tab closed, or the app quit): its tab goes; the window ends with the last one.
  // An app that ended by itself with an error (not closed, not /exit: a crash) keeps its tab, red, saying so, until you
  // close it (10 Dec 2026, the owner's pick: before, its tab went without a word). The window ends once only such tabs are
  // left and you close them, or the window.
  async function runGone(run, code) {
    try { run.bridge.stop(true); } catch {}
    try { rmSync(run.sockPath, { force: true }); } catch {}
    // a tab put to sleep: its app has saved and ended; the tab stays until it is shown (wakeRun) or closed
    if (run.asleep) { run.gone = true; run.vt = null; return; }
    if (!run.closing && code !== 0 && !run.dead) {
      run.dead = { code: code ?? null };
      run.lastCode = code;
      setAlert(run, { kind: 'error', why: `The app stopped by itself (code ${code ?? 'none'}). Close this tab, then /resume it in a new one.` });
      sendAll({ t: 'tabs', tabs: tabsOf(), active: active?.id ?? null });
      pushTabs();
      return;
    }
    // the shown one closed: its neighbour on the right is shown, else the one on its left, as a browser's tabs do
    // (11 Dec 2026: before, the last tab, which once tabs move can be anywhere in the strip)
    const list = [...runs.values()], at = list.indexOf(run);
    runs.delete(run.id);
    // the last app gone: the window ends, unless tabs sleep and the window is not closing, then the one beside it wakes
    const awake = [...runs.values()].filter((r) => !r.asleep);
    if (!awake.length && (closingAll || !runs.size)) { ended = run.lastCode ?? code ?? 0; resolveEnd(ended); return; }
    if (run === active) { const next = list[at + 1] ?? list[at - 1]; if (next?.asleep) wakeRun(next).then(showRun); else showRun(next); }
    pushTabs();
  }
  // A tab to sleep (canSleep): its app saves and ends as a closed tab's does, and what it showed is let go.
  function sleepRun(run) {
    if (!run || run === active || run.asleep || run.dead || run.closing) return false;
    run.asleep = { session: run.st.last?.session ?? null, title: titleOf(run), at: Date.now() };
    run.st = { items: {}, order: [], steps: {}, last: null };
    clearTimeout(asked.get(run.id)); asked.delete(run.id);
    stopApp(run);
    pushTabs();
    return true;
  }
  // A sleeping tab shown: once its app has ended (it saves first), a new app picks its conversation up, in its place.
  function wakeRun(ghost) {
    ghost.waking ??= (async () => {
      if (!ghost.gone) await Promise.race([ghost.proc.exited, Bun.sleep(9000)]);
      if (!runs.has(ghost.id)) return null;
      const order = [...runs.values()];
      const sid = ghost.asleep.session;
      const fresh = makeRun(sid && chatId(sid) ? ['--resume', sid] : []);
      fresh.alert = ghost.alert ?? null;
      runs.clear();
      for (const r of order) runs.set(r === ghost ? fresh.id : r.id, r === ghost ? fresh : r);
      pushTabs();
      return fresh;
    })();
    return ghost.waking;
  }
  // A tab dragged to another place (11 Dec 2026, the owner: "i want to be able to move these around / make sure its
  // natural"): the strip's order is this one, so ⌘1–⌘8, a reload and another page of the window all follow it.
  function moveRun(id, to) {
    const list = [...runs.values()], at = list.findIndex((r) => r.id === id);
    if (at < 0 || !Number.isInteger(to)) return false;
    const [run] = list.splice(at, 1);
    list.splice(Math.max(0, Math.min(list.length, to)), 0, run);
    runs.clear();
    for (const r of list) runs.set(r.id, r);
    return list.indexOf(run) !== at;
  }
  function endRun(run) {
    if (!run) return;
    // a sleeping one's tab: its app has gone already (or is going); the tab goes
    if (run.asleep) { if (!closingAll && run !== active) { runs.delete(run.id); pushTabs(); } return; }
    // a crashed one's tab: closing it is all that is left to do
    if (run.dead) { run.closing = true; runGone(run, run.lastCode); return; }
    if (run.closing) return; run.closing = true;
    stopApp(run);
  }
  // The app's terminal closes (it saves, as a closed Terminal window's does), then a hang-up, then for good.
  function stopApp(run) {
    try { run.proc.terminal.close(); } catch {}
    setTimeout(() => { try { run.proc.kill('SIGHUP'); } catch {} }, 300).unref?.();
    setTimeout(() => { try { run.proc.kill('SIGKILL'); } catch {} }, 8000).unref?.();
  }
  // A conversation that waits on you (a question or a permission open) for ASK_NOTE_MS is said once by the Mac
  // (5 Dec 2026: one waited 9 h 12 min on three questions with nothing to tell you). Off with AGENTIC_WINDOW_NOTIFY=off.
  const asked = new Map(); // run id → timer
  // A conversation that stopped (red) while you were not looking at it: the Mac says so at once, with why (10 Dec 2026).
  function noteStop(run) {
    if (command || env.AGENTIC_WINDOW_NOTIFY === 'off') return;
    execFile('osascript', ['-e', `display notification ${JSON.stringify(`${titleOf(run)}: ${run.alert?.why ?? 'it stopped'}`)} with title "Agentic Coder stopped" sound name "Basso"`], () => {});
  }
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
  const SLEEP_MS = sleepMs(env);
  let closingAll = false;
  active = makeRun();
  // a look every minute (a quarter of the sleep time at most) for a tab to put to sleep
  const sleepTimer = SLEEP_MS ? setInterval(() => { const now = Date.now(); for (const r of [...runs.values()]) if (r !== active && canSleep(r, now, SLEEP_MS)) sleepRun(r); }, Math.max(1000, Math.min(60_000, SLEEP_MS / 4))) : null;
  sleepTimer?.unref?.();
  // The rail's places (places.mjs): the board's data, Review, Git, ⌘K's files and commands, the hub's pages.
  const places = makePlaces({ folder, env, agents: () => agentsOf() });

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
      if (u.pathname.startsWith('/places/')) return places.route(req, u);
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
        // a crashed conversation's tab takes nothing: there is no app to give it to
        if (run?.dead && ['keys', 'paste', 'drop', 'act'].includes(m.t)) return;
        if (m.t === 'keys' && typeof m.data === 'string') run?.proc.terminal.write(m.data);
        else if (m.t === 'paste' && typeof m.text === 'string') run?.proc.terminal.write(`\x1b[200~${m.text}\x1b[201~`);
        else if (m.t === 'drop' && Array.isArray(m.paths) && dropText(m.paths)) run?.proc.terminal.write(`\x1b[200~${dropText(m.paths)}\x1b[201~`);
        // every run takes the window's size, so a tab shown later is drawn for it
        else if (m.t === 'resize') { const c = clamp(m.cols, 80, 320), r = clamp(m.rows, 24, 140); for (const x of runs.values()) if (c !== x.vt.cols || r !== x.vt.rows) { try { x.proc.terminal.resize(c, r); } catch {} x.vt.resize(c, r); } }
        // A click while the app's link is down is kept for it (9 Dec 2026: before, it was dropped without a word).
        else if (m.t === 'act' && run) { const l = `${JSON.stringify(m)}\n`; if (run.appSock) run.appSock.write(l); else { (run.heldActs ??= []).push(l); if (run.heldActs.length > 50) run.heldActs.shift(); } }
        else if (m.t === 'screen') { ws.data.screen = Boolean(m.on); if (m.on) run?.pushScreen(); }
        // a page in front again: the tab it shows has been seen (alertOf)
        else if (m.t === 'focus') { ws.data.focused = Boolean(m.on); if (m.on && markSeen(active)) pushTabs(); }
        // The tab strip: a new conversation (or a saved one, resume), another shown, one closed (it saves, then ends).
        else if (m.t === 'tab') {
          if (m.op === 'new') {
            if (runs.size >= TABS_MAX) { ws.send(JSON.stringify({ t: 'tabs', tabs: tabsOf(), active: active?.id ?? null, why: `${TABS_MAX} conversations are open, the most at once. Close one first.` })); return; }
            if (m.resume != null && !chatId(m.resume)) return;
            showRun(makeRun(m.resume ? ['--resume', m.resume] : []));
            pushTabs();
          } else if (m.op === 'go') { const r = runs.get(Number(m.id)); if (r?.asleep) wakeRun(r).then(showRun); else showRun(r); }
          else if (m.op === 'close') endRun(runs.get(Number(m.id)));
          // from the Agents board: a tab's reply stopped (esc, as typed in it), a tab put to sleep now
          else if (m.op === 'stop') { const r = runs.get(Number(m.id)); if (r && !r.asleep && !r.dead && stateOf(r) === 'work') { try { r.proc.terminal.write('\x1b'); } catch {} } }
          else if (m.op === 'sleep') { const r = runs.get(Number(m.id)); if (r && canSleep(r, Infinity, 1)) sleepRun(r); }
          // moved: every page is told the new order, the page that moved it too (it drew it already; the same order)
          else if (m.op === 'move') { if (moveRun(Number(m.id), Number(m.to))) pushTabs(); }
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
  const endApp = () => { closingAll = true; for (const r of [...runs.values()]) endRun(r); if (![...runs.values()].some((r) => !r.asleep)) resolveEnd(ended ?? 0); };
  win?.exited.then(endApp);
  const stopAll = () => { endApp(); };
  process.on('SIGINT', stopAll); process.on('SIGTERM', stopAll); process.on('SIGHUP', stopAll);

  const code = await allEnded;
  sendAll({ t: 'exit', code });
  await Bun.sleep(150);
  try { win?.kill(); } catch {}
  for (const t of asked.values()) clearTimeout(t);
  clearInterval(sleepTimer);
  shells.closeAll(); watcher.close(); testRuns.stopAll(); debug.stopAll(); places.stop();
  server.stop(true);
  return code ?? 0;
}
