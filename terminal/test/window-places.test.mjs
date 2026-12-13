// The window's places and its speed round (11 Dec 2026, the owner's picks for the window's redesign): what Review, Git and
// ⌘K read and do on a real repo (places.mjs), and sleeping tabs (server.mjs sleepRun / wakeRun): a tab not shown and idle
// gives its app back, keeps its place in the strip, and wakes when shown.
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync } from 'node:child_process';
import { parseDiff, remoteWeb, statusCount, fileScore, reviewOf, reviewAct, gitOf, filesOf, loopsNow } from '../src/window/places.mjs';
import { runWindow, sleepMs, canSleep } from '../src/window/server.mjs';

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'places-'));
  const sh = (c) => String(execSync(c, { cwd: dir, stdio: 'pipe' }));
  sh('git init -q && git config user.email t@example.com && git config user.name t');
  writeFileSync(join(dir, 'cart.mjs'), 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\n');
  writeFileSync(join(dir, 'gone.txt'), 'old\n');
  sh('git add . && git commit -qm first');
  return { dir, sh };
};

test('Review reads a repo hunk by hunk, keeps, unkeeps and undoes one, moves a new file out, and undoes all with a copy', async () => {
  const { dir, sh } = repo();
  writeFileSync(join(dir, 'cart.mjs'), 'a\nB\nc\nd\ne\nf\ng\nh\ni\nJ\nk\nl\n');
  sh('rm gone.txt');
  writeFileSync(join(dir, 'fresh.txt'), 'one\ntwo\n');
  let r = await reviewOf(dir);
  expect(r).toMatchObject({ repo: true, files: 3, add: 5, del: 3 });
  const cart = r.changed.find((f) => f.path === 'cart.mjs');
  expect(cart.hunks.map((h) => [h.add, h.del])).toEqual([[1, 1], [2, 1]]);
  expect(r.changed.find((f) => f.path === 'gone.txt').status).toBe('D');
  expect(r.fresh).toEqual([expect.objectContaining({ path: 'fresh.txt', status: '?', add: 2, lines: ['+one', '+two'] })]);
  // keep the first hunk: staged; unkeep: back
  expect(await reviewAct(dir, { op: 'keep', path: 'cart.mjs', hunk: cart.hunks[0].id })).toEqual({ ok: true });
  expect(sh('git diff --cached --numstat')).toBe('1\t1\tcart.mjs\n');
  r = await reviewOf(dir);
  expect(r.kept[0].hunks.length).toBe(1);
  expect(await reviewAct(dir, { op: 'unkeep', path: 'cart.mjs', hunk: r.kept[0].hunks[0].id })).toEqual({ ok: true });
  expect(sh('git diff --cached --numstat')).toBe('');
  // undo the second hunk only: J and l go, B stays; its patch is kept first
  expect(await reviewAct(dir, { op: 'undo', path: 'cart.mjs', hunk: cart.hunks[1].id })).toEqual({ ok: true });
  expect(readFileSync(join(dir, 'cart.mjs'), 'utf8')).toBe('a\nB\nc\nd\ne\nf\ng\nh\ni\nj\nk\n');
  // a hunk that is not there any more: said, nothing done
  expect(await reviewAct(dir, { op: 'undo', path: 'cart.mjs', hunk: cart.hunks[1].id })).toMatchObject({ ok: false, stale: true });
  expect(await reviewAct(dir, { op: 'undo', path: '../outside', hunk: 'x' })).toMatchObject({ ok: false });
  // keep the new file, then undo all: the tracked changes go back, the kept file stays, a copy of what went is kept
  expect(await reviewAct(dir, { op: 'keep-file', path: 'fresh.txt' })).toEqual({ ok: true });
  writeFileSync(join(dir, 'other.txt'), 'x\n');
  const all = await reviewAct(dir, { op: 'undo-all' });
  expect(all.ok).toBe(true);
  expect(readFileSync(join(dir, 'cart.mjs'), 'utf8')).toBe('a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\n');
  expect(existsSync(join(dir, 'gone.txt'))).toBe(true);
  expect(existsSync(join(dir, 'other.txt'))).toBe(false);
  expect(existsSync(join(dir, 'fresh.txt'))).toBe(true);
  const saved = all.saved.replace(/^~/, process.env.HOME);
  expect(readFileSync(join(saved, 'changes.patch'), 'utf8')).toContain('-b\n+B');
  expect(readFileSync(join(saved, 'new files', 'other.txt'), 'utf8')).toBe('x\n');
  // undo-file moves a new file out, never deletes it
  writeFileSync(join(dir, 'more.txt'), 'y\n');
  const mv = await reviewAct(dir, { op: 'undo-file', path: 'more.txt' });
  expect([mv.ok, existsSync(join(dir, 'more.txt'))]).toEqual([true, false]);
  expect(await reviewOf(mkdtempSync(join(tmpdir(), 'nogit-')))).toMatchObject({ repo: false });
});

test('Git reads the branch and its commits without a remote; ⌘K finds files; the small parts', async () => {
  const { dir } = repo();
  const g = await gitOf(dir);
  expect(g).toMatchObject({ repo: true, upstream: null, ahead: 0, behind: 0, dirty: 0, remote: null, prs: null });
  expect(g.commits.map((c) => c.subject)).toEqual(['first']);
  expect((await filesOf(dir, 'crt'))[0]).toBe('cart.mjs');
  expect(await filesOf(dir, 'zzzz')).toEqual([]);
  expect(remoteWeb('git@github.com:BuzzScud/Local-Agent-1.git')).toEqual({ host: 'github.com', owner: 'BuzzScud', repo: 'Local-Agent-1', web: 'https://github.com/BuzzScud/Local-Agent-1' });
  expect(remoteWeb('ssh://git@gitea.example.com:2222/team/app.git')).toMatchObject({ host: 'gitea.example.com', web: 'https://gitea.example.com/team/app' });
  expect(remoteWeb('https://gitea.example.com:3000/team/app')).toMatchObject({ host: 'gitea.example.com:3000', owner: 'team', repo: 'app' });
  expect(remoteWeb('not a remote')).toBe(null);
  expect(statusCount(' M a\0R  new\0old\0?? b\0')).toBe(3);
  expect(fileScore('src/cart.mjs', 'cart') > fileScore('src/cartography/x.mjs', 'cart')).toBe(true);
  expect(fileScore('a.mjs', 'zq')).toBe(-1);
  expect(parseDiff('diff --git a/x b/x\nindex 1..2 100644\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n')[0]).toMatchObject({ path: 'x', add: 1, del: 1, hunks: [{ head: '@@ -1 +1 @@', lines: ['-a', '+b'] }] });
  expect(loopsNow(mkdtempSync(join(tmpdir(), 'noloops-')))).toEqual([]);
});

test('sleeping tabs: when, and never one that works, asks, has text typed, or cannot be picked up again', () => {
  expect(sleepMs({})).toBe(20 * 60_000);
  expect(sleepMs({ AGENTIC_TAB_SLEEP_MIN: 'off' })).toBe(0);
  expect(sleepMs({ AGENTIC_TAB_SLEEP_MIN: '5' })).toBe(300_000);
  const run = (last, more = {}) => ({ since: 0, st: { items: { u: { t: 'user', text: 'fix it' } }, order: ['u'], last: { live: { phase: 'idle' }, input: { value: '' }, session: 's1', ...last } }, ...more });
  expect(canSleep(run({}), 60_000, 60_000)).toBe(true);
  expect(canSleep(run({}), 59_000, 60_000)).toBe(false);
  expect(canSleep(run({}), 60_000, 0)).toBe(false);
  for (const bad of [{ live: { phase: 'working' } }, { perm: { id: 1 } }, { input: { value: 'half typed' } }, { panel: {} }, { loopsBadge: '1 loop' }, { session: null }])
    expect([bad, canSleep(run(bad), 60_000, 60_000)]).toEqual([bad, false]);
  expect(canSleep(run({}, { alert: { kind: 'done', seen: false } }), 60_000, 60_000)).toBe(false);
  expect(canSleep(run({}, { alert: { kind: 'done', seen: true } }), 60_000, 60_000)).toBe(true);
});

// A stand-in app: says a conversation with a saved id, idle, and ends on the terminal's hang-up.
const STAND_IN = `
import net from 'node:net';
const s = net.connect(process.env.AGENTIC_WINDOW_SOCK);
s.on('connect', () => { s.write(JSON.stringify({ t: 'hi', key: process.env.AGENTIC_WINDOW_KEY }) + '\\n'); s.write(JSON.stringify({ t: 'state', now: Date.now(), order: ['u1'], items: { u1: { t: 'user', key: 'u1', text: 'tab of pid ' + process.pid } }, live: { phase: 'idle' }, input: { value: '' }, session: 'sess-' + process.pid }) + '\\n'); });
s.on('error', () => {});
process.stdin.on('data', () => {});
setInterval(() => {}, 1000);
`;
test('a tab not shown falls asleep (its app ends, its tab stays), the Agents board says so, and shown again it wakes in its place', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'window-sleep-'));
  const stand = join(dir, 'stand-in.mjs');
  writeFileSync(stand, STAND_IN);
  let url = null;
  const done = runWindow({ folder: dir, open: false, command: [process.execPath, stand], env: { ...process.env, AGENTIC_TAB_SLEEP_MIN: '0.01', AGENTIC_WINDOW_NOTIFY: 'off' }, onUrl: (u) => { url = u; }, say: () => {}, another: () => {} });
  for (let i = 0; i < 80 && !url; i++) await Bun.sleep(25);
  const ws = new WebSocket(url.replace('http://', 'ws://').replace('/?', '/ws?'));
  const tabs = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.tabs) tabs.push(m); };
  await new Promise((r) => { ws.onopen = r; });
  const last = () => tabs.at(-1);
  const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await Bun.sleep(50); } return false; };
  expect(await until(() => last()?.tabs?.[0]?.state === 'idle')).toBe(true);
  ws.send(JSON.stringify({ t: 'tab', op: 'new' }));
  expect(await until(() => last()?.tabs?.length === 2 && last().active === 2 && last().tabs[1].state === 'idle')).toBe(true);
  // tab 1, not shown and idle past 0.6 s: asleep, its title kept
  expect(await until(() => last().tabs[0].asleep === true)).toBe(true);
  expect(last().tabs[0]).toMatchObject({ id: 1, state: 'asleep', asleep: true });
  expect(last().tabs[0].title).toStartWith('tab of pid ');
  const board = await (await fetch(url.replace('/?', '/places/agents?'))).json();
  expect(board.tabs.map((t) => t.state)).toEqual(['asleep', 'idle']);
  expect((await fetch(url.split('?')[0] + 'places/agents')).status).toBe(403);
  // shown again: a new app in its place, the strip's order kept
  ws.send(JSON.stringify({ t: 'tab', op: 'go', id: 1 }));
  expect(await until(() => last().tabs.length === 2 && !last().tabs[0].asleep && last().tabs[0].id === 3 && last().active === 3)).toBe(true);
  expect(last().tabs.map((t) => t.id)).toEqual([3, 2]);
  // closing a sleeping tab takes it away at once
  ws.send(JSON.stringify({ t: 'tab', op: 'sleep', id: 2 }));
  expect(await until(() => last().tabs[1]?.asleep === true, 4000)).toBe(true);
  ws.send(JSON.stringify({ t: 'tab', op: 'close', id: 2 }));
  expect(await until(() => last().tabs.length === 1)).toBe(true);
  process.emit('SIGTERM');
  await Promise.race([done, Bun.sleep(10_000)]);
  ws.close();
}, 40_000);

test('the Command Center: one rail entry in the place of the Set up and Lab sections, its page on the hub, the ten still reachable from ⌘K and its cards', async () => {
  const src = readFileSync(join(import.meta.dir, '..', 'src', 'window', 'places.js'), 'utf8');
  const rail = src.slice(src.indexOf('const RAIL = ['), src.indexOf('const MOVED = ['));
  expect(rail).toContain("{ id: 'p:command', ic: 'cmd', tx: 'Command Center'");
  expect(rail).not.toContain("sec: 'Set up'");
  expect(rail).not.toContain("sec: 'Lab'");
  for (const id of ['p:profiles', 'p:instructions', 'p:harness', 'p:remote', 'p:arena', 'p:flow', 'p:builder', 'p:bonsai', 'p:hub', "'/connections'"]) expect(rail).not.toContain(id);
  const moved = src.slice(src.indexOf('const MOVED = ['), src.indexOf('const END = ['));
  for (const id of ['p:profiles', 'p:instructions', 'p:harness', 'p:remote', 'p:arena', 'p:flow', 'p:builder', 'p:bonsai', 'p:hub', "'/connections'"]) expect(moved).toContain(id);
  expect(src).toContain('[...RAIL, ...MOVED, ...END]'); // ⌘K
  // its badge: the page's count of cards that need attention, and the page opened unseen at the start
  expect(rail).toContain("badge: 'command'");
  expect(src).toContain("command: [PL.cmdWarn || '', 'amber']");
  expect(src).toContain("openPage('command', el)");
  expect(src).toMatch(/command: \['Command Center', /); // its own PAGES entry, so whyOf works
  const { PAGES } = await import('../src/window/places.mjs');
  expect(PAGES.command).toBe('/command');
  const { CARDS } = await import('../src/app/command-hub.mjs');
  // each card opens the place its old rail entry opened
  expect(CARDS.map((c) => c.place)).toEqual(['/connections', 'p:profiles', 'p:instructions', 'p:harness', 'p:remote', 'p:arena', 'p:flow', 'p:builder', 'p:bonsai', 'p:hub']);
});
