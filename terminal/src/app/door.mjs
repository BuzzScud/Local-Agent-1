// The door: another Mac opening this Mac's background sessions (sessions.mjs).
//
// `coding door on` keeps a small listener running on this Mac (started from
// Terminal; a login item brings it back after a restart). It listens only on this Mac's Tailscale
// address, never on the home network or the internet, and lets in only a
// window that gives its key (made here, readable by you only; Tailscale
// already encrypts the way between the Macs). Through it the other Mac can list
// the sessions here, open one, or start a new one. Every frame after the key is
// passed to the session's host unchanged, so a window there works like one here.
//
// On the other Mac, `coding attach <this Mac's name>` asks for the key once and
// keeps it in the Keychain (agentic-coder-remote, account door-<name>).
import net from 'node:net';
import { lookup } from 'node:dns/promises';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, unlinkSync, statSync, openSync, closeSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { HOME, lanAddresses, readKey, saveKey, removeKey } from '../../../models/index.mjs';
import { F, PROTO, BG_DIR, DETACH_LABEL, HELLO_MAX, frame, frameReader, json, listBackground, readRecord, startHost, selfCommand, validName, describe, viewSession, sessionsOn, canHost, OLD_BUN } from './sessions.mjs';
import { recentFolders, saveSettings, loadSettings } from './store.mjs';
import { MAC_NAME } from './jump-box.mjs';
import { convsHere, takeHere, keepHere } from './conv-move.mjs';
import { SYNC_MS, BATCH, throwaway, ownIndex, openHere, sessionsFor, wanted, keepCopy, noteTheirOpen, noteStatus, markLetGo, letGoFile } from './conv-sync.mjs';
import { versionText } from './update.mjs';
import { noted } from '../quiet.mjs';

const home = () => process.env.AGENTIC_HOME ?? HOME;
export const DOOR_PORT = 7790;
const DOOR_LABEL = 'com.agentic-coder.door';
const KEY_FILE = () => join(home(), 'door.key');
const STATE_FILE = () => join(home(), 'door.json');
const PLIST = () => join(homedir(), 'Library', 'LaunchAgents', `${DOOR_LABEL}.plist`);
const keyIdFor = (host) => `door-${String(host).toLowerCase()}`;

// The key, one line, readable by you only; made once and kept.
function doorKey({ fresh = false } = {}) {
  const file = KEY_FILE();
  if (!fresh && existsSync(file)) {
    const k = readFileSync(file, 'utf8').split('\n')[0].trim();
    if (k) return k;
  }
  const key = `acd-${randomBytes(24).toString('base64url')}`;
  mkdirSync(home(), { recursive: true });
  writeFileSync(file, `${key}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return key;
}
const same = (a, b) => {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
};

export const readState = () => { try { return JSON.parse(readFileSync(STATE_FILE(), 'utf8')); } catch { return {}; } };
const saveState = (s) => { mkdirSync(home(), { recursive: true }); writeFileSync(STATE_FILE(), `${JSON.stringify(s, null, 2)}\n`, { mode: 0o600 }); };
const tailscaleAddress = (ifaces) => lanAddresses(ifaces).find((a) => a.where === 'Tailscale')?.address ?? null;
// The name the other Mac reaches this one by: Tailscale's name for it (which is
// often not the Mac's own name), else the Mac's own.
function tailscaleName() {
  for (const bin of ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', 'tailscale']) {
    const r = spawnSync(bin, ['status', '--json'], { encoding: 'utf8', timeout: 5000 });
    if (r.status !== 0) continue;
    try { const n = JSON.parse(r.stdout)?.Self?.DNSName?.split('.')[0]; if (n) return n; } catch {}
  }
  return hostname().split('.')[0].toLowerCase();
}
const TAILSCALE = ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', 'tailscale'];
// The Tailscale name of the Mac at an address (what coding attach takes), else the address.
// Asked without stopping the door: other windows are served meanwhile.
function tailscalePeer(addr, { bins = TAILSCALE } = {}) {
  const tryBin = (bin) => new Promise((done) => {
    let out = '';
    let p;
    try { p = spawn(bin, ['status', '--json'], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { done(null); return; }
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 4000);
    p.stdout.on('data', (c) => { out += c; });
    p.on('error', () => { clearTimeout(t); done(null); });
    p.on('close', () => {
      clearTimeout(t);
      try {
        const st = JSON.parse(out);
        const peer = [st.Self, ...Object.values(st.Peer ?? {})].find((x) => (x?.TailscaleIPs ?? []).includes(addr));
        done(peer?.DNSName?.split('.')[0] || null);
      } catch { done(null); }
    });
  });
  return (async () => { for (const b of bins) { const n = await tryBin(b); if (n) return n; } return addr; })();
}
// Tailscale's own status (`tailscale status --json`), read without stopping anything; null when it does
// not answer. AGENTIC_TAILSCALE_STATUS names a file that stands in for it (the tests).
function tailscaleStatus({ bins = TAILSCALE } = {}) {
  if (process.env.AGENTIC_TAILSCALE_STATUS) { try { return Promise.resolve(JSON.parse(readFileSync(process.env.AGENTIC_TAILSCALE_STATUS, 'utf8'))); } catch { return Promise.resolve(null); } }
  const tryBin = (bin) => new Promise((done) => {
    let out = '';
    let p;
    try { p = spawn(bin, ['status', '--json'], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { done(null); return; }
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, 4000);
    p.stdout.on('data', (c) => { out += c; });
    p.on('error', () => { clearTimeout(t); done(null); });
    p.on('close', () => { clearTimeout(t); try { done(JSON.parse(out)); } catch { done(null); } });
  });
  return (async () => { for (const b of bins) { const st = await tryBin(b); if (st) return st; } return null; })();
}
// The other Macs on this Tailscale network, for /jumptomac's box: { self, macs: [{ name, online, lastSeen }] },
// each by the name coding attach takes (its Tailscale name); null when Tailscale does not answer.
export async function tailscaleMacs(opts) {
  const st = await tailscaleStatus(opts);
  if (!st) return null;
  const nameOf = (x) => x?.DNSName?.split('.')[0] || String(x?.HostName ?? '').toLowerCase().replace(/[^a-z0-9.-]+/g, '-');
  const macs = Object.values(st.Peer ?? {}).filter((x) => /^macos$/i.test(x?.OS ?? '')).map((x) => ({ name: nameOf(x), online: Boolean(x.Online), lastSeen: x.LastSeen && !String(x.LastSeen).startsWith('0001') ? x.LastSeen : null })).filter((m) => MAC_NAME.test(m.name));
  return { self: nameOf(st.Self), macs };
}
// The Macs /jumptomac's box lists as saved (settings.json "macs"), the one gone to last first. A Mac gone to
// before the list existed (lastMac) counts as saved.
export function savedMacs(s = loadSettings()) {
  const list = Array.isArray(s.macs) ? s.macs.filter((m) => typeof m === 'string' && MAC_NAME.test(m)) : s.lastMac ? [s.lastMac] : [];
  return s.lastMac && list.includes(s.lastMac) ? [s.lastMac, ...list.filter((m) => m !== s.lastMac)] : list;
}
const saveMac = (host) => saveSettings({ macs: [...new Set([host, ...savedMacs()])] });
export const forgetMac = (host) => saveSettings({ macs: savedMacs().filter((m) => m !== host) });

// What the other Mac is shown of a session (not its socket, process or prompt).
const shown = (s) => ({ name: s.name, folder: s.folder, started: s.started, viewers: s.viewers });
const tilde = (p) => (p === homedir() ? '~' : p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);
// A folder as the other Mac names it (~ is this Mac's home), as a path here.
const untilde = (p) => resolve(homedir(), p === '~' ? '.' : p.startsWith('~/') ? p.slice(2) : p);
// The door never waits on a folder: macOS can keep a look at a folder it guards waiting for an
// answer on this Mac's screen, and a drive that went away can keep one waiting too, which would
// stop every window the door serves. So a folder is looked at off the door's own thread, with a
// time limit; one that does not answer in time counts as not there.
const limited = (promise, ms, fallback) => new Promise((done) => {
  const t = setTimeout(() => done(fallback), ms);
  Promise.resolve(promise).then((v) => { clearTimeout(t); done(v); }, () => { clearTimeout(t); done(fallback); });
});
const there = (folder, ms = 1500) => limited(stat(folder).then((st) => st.isDirectory()), ms, false);
// The folders worked in here, newest first, for the other Mac's "New session in" rows: where
// conversations were had (store.mjs), with this Mac's home as ~. Nothing inside them is read.
export async function doorFolders(max = 5) {
  const found = recentFolders({ dir: join(home(), 'sessions'), max: max * 3, exists: null });
  const ok = await Promise.all(found.map((f) => there(f.folder)));
  return found.filter((_, i) => ok[i]).slice(0, max).map((f) => ({ path: tilde(f.folder), title: f.title, updated: f.updated, convs: f.convs }));
}

// A session another Mac started, or opened while no window here showed it, is shown on this Mac
// too (the owner's pick, 3 Oct 2026: "seeing it both in my terminal and the server 1 terminal"):
// a Terminal window opens on it, set to the other window's size. It only shows the session: the
// size stays the other window's until this one is typed in or resized (AGENTIC_DOOR_WINDOW).
// Closing that window only leaves the session.
export function windowFileText(cmd, name, { cols, rows } = {}, agenticHome = process.env.AGENTIC_HOME) {
  const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
  const size = Number(cols) >= 20 && Number(rows) >= 5 ? `printf '\\033[8;%d;%dt' ${Math.round(rows)} ${Math.round(cols)}\n` : '';
  return `#!/bin/sh
# Opened in Terminal by Agentic Coder's door: another Mac of yours works in this session, and this
# window shows it too. What is typed in either window reaches it; closing this one only leaves.
${size}export AGENTIC_DOOR_WINDOW=1
${agenticHome ? `export AGENTIC_HOME=${q(agenticHome)}\n` : ''}exec ${cmd.map(q).join(' ')} attach ${q(name)}
`;
}
function showHere(name, size) {
  if (process.platform !== 'darwin' || process.env.AGENTIC_NO_OPEN || !validName(name)) return;
  const file = join(BG_DIR(), `${name}.command`);
  try {
    writeFileSync(file, windowFileText(doorCommand(), name, size), { mode: 0o700 });
    chmodSync(file, 0o700);
    // -g: it opens behind whatever is in front on this Mac.
    spawn('/usr/bin/open', ['-g', '-a', 'Terminal', file], { stdio: 'ignore', detached: true }).unref();
    setTimeout(() => { try { unlinkSync(file); } catch {} }, 15_000).unref();
  } catch {}
}

// ---- this Mac's side: the listener --------------------------------------------------------------------

// Wrong keys from one address: after 5 in a minute it is refused for a minute.
export function limiter({ tries = 5, windowMs = 60_000, now = () => Date.now() } = {}) {
  const bad = new Map();
  return {
    blocked(addr) { const b = bad.get(addr); return Boolean(b && b.until > now()); },
    wrong(addr) {
      const t = now();
      const b = bad.get(addr) ?? { times: [], until: 0 };
      b.times = [...b.times.filter((x) => t - x < windowMs), t];
      if (b.times.length >= tries) { b.until = t + windowMs; b.times = []; }
      bad.set(addr, b);
    },
  };
}

// Listens until stopped. host: the address to listen on (Tailscale's; a test
// gives 127.0.0.1). key: what a window must give. startEnv: the environment a
// session started from here gets (the PATH saved by `coding door on`).
// key: a fixed key (a test), else the key file, read at each knock so a new key counts at once.
// mac: this Mac's name, as the other one knows it. peerName(address): the other Mac's.
// show(name, size): opens a window here on a session, and start(...): starts one (a test gives
// its own of both). staleMs: how long a window that checks in may say nothing before it is let go.
// foldersMs: how long the folders' list may take before the list is answered without it.
// The version of Agentic Coder this Mac runs, for the other Mac's list (main, always, 18 Oct 2026): the commit of
// GitHub's main its app was built from, beside the app. The door runs that app (it starts again when the app is
// rebuilt). null: an app from before, which kept none.
export function appVersion(file = join(homedir(), '.agentic-coder', 'app', 'agentic-coder.commit')) {
  try { const commit = readFileSync(file, 'utf8').trim(); return /^[0-9a-f]{40}$/.test(commit) ? { commit } : null; } catch { return null; }
}

// Connections that have not given the key yet, at once: past this, a new one is let go at once (18 Nov 2026: each
// could hold 8 MB for 10 s, and there was no limit to how many).
const UNKNOWN_MAX = 16;
export function openDoor({ host, port = DOOR_PORT, key = null, startEnv = process.env, log = () => {}, mac = '', peerName = tailscalePeer, show = showHere, start = startHost, folders = doorFolders, staleMs = 35_000, foldersMs = 4000, version = appVersion, unknownMax = UNKNOWN_MAX, share: shareOpt = {} }) {
  // Sharing (conv-sync.mjs): whose home is read, which folders are left out, what a poke starts.
  const share = { home: home(), skip: throwaway, onPoke: () => {}, ...shareOpt };
  const recentHere = () => limited(Promise.resolve().then(() => folders()), foldersMs, []);
  const limit = limiter();
  let unknown = 0;
  const server = net.createServer((sock) => {
    const from = sock.remoteAddress ?? '?';
    if (limit.blocked(from) || unknown >= unknownMax) { sock.destroy(); return; }
    unknown++;
    let counted = true;
    const known = () => { if (counted) { counted = false; unknown--; } };
    // Keys go at once (no waiting to fill a packet), and a link that died is noticed by the system too.
    try { sock.setNoDelay(true); sock.setKeepAlive(true, 15_000); } catch {}
    let state = 'hello';
    let piped = null;
    let heard = Date.now();
    let watch = null;
    // Keys typed while a session starts wait for it.
    const waiting = [];
    // A window that says nothing within 10 s is let go.
    const quiet = setTimeout(() => sock.destroy(), 10_000);
    const say = (text, more = {}) => { sock.end(frame(F.NOTE, { text, ...more })); };
    const read = frameReader((kind, body) => {
      // The check-in is answered here, so it works on a session whose host is from before it.
      if (kind === F.PING && (state === 'piped' || state === 'busy')) { sock.write(frame(F.PONG)); return; }
      if (state === 'piped') { piped.write(frame(kind, body)); return; }
      if (state === 'refused') return;
      if (state === 'busy') { if (waiting.length < 1000) waiting.push(frame(kind, body)); return; }
      if (kind !== F.HELLO) { sock.destroy(); return; }
      clearTimeout(quiet);
      // Refused meanwhile (wrong keys on other connections from there): its key is not looked at.
      if (limit.blocked(from)) { sock.destroy(); return; }
      state = 'busy';
      const h = json(body);
      if (!same(h.key ?? '', key ?? doorKey())) {
        state = 'refused';
        limit.wrong(from);
        log(`wrong key from ${from}`);
        // A moment before the answer, so keys cannot be tried quickly.
        setTimeout(() => say('wrong key'), 1000);
        return;
      }
      known();
      if (h.op === 'list') {
        recentHere().then((recent) => { if (!sock.destroyed) sock.end(frame(F.LIST, { v: PROTO, mac, sessions: listBackground().map(shown), folders: recent, last: recent[0] ?? null, app: version() })); });
        return;
      }
      // /resume on the other Mac (conv-move.mjs): the conversations of a folder here, and one of them moved there
      // whole (its copy here is marked with the Mac that took it, by its Tailscale name, never by what it says).
      if (h.op === 'convs') {
        let convs = [];
        try { convs = convsHere(String(h.folder ?? '')); } catch (e) { log(`listing conversations failed: ${e.message}`); }
        sock.end(frame(F.LIST, { v: PROTO, mac, convs }));
        return;
      }
      if (h.op === 'take') {
        Promise.resolve(peerName(from)).catch(() => from).then((who) => {
          const r = takeHere(String(h.id ?? ''), who);
          if (r.session) log(`${who} took the conversation ${h.id}`);
          if (!sock.destroyed) sock.end(r.session ? frame(F.LIST, { v: PROTO, mac, session: r.session, typed: r.typed }) : frame(F.NOTE, { text: r.why }));
        });
        return;
      }
      // Shared conversations (conv-sync.mjs): this Mac's own conversations and the windows open here; the ones asked for,
      // whole; a poke when the other Mac saved one; and one taken over (Ask first's yes there), its window here told first.
      if (h.op === 'sync-list') {
        let convs = [], open = [];
        try { convs = ownIndex(share); open = openHere(share); } catch (e) { log(`listing for sharing failed: ${e.message}`); }
        sock.end(frame(F.LIST, { v: PROTO, mac, convs, open }));
        return;
      }
      if (h.op === 'sync-get') {
        let sessions = [];
        try { sessions = sessionsFor(h.ids, share); } catch (e) { log(`sending for sharing failed: ${e.message}`); }
        sock.end(frame(F.LIST, { v: PROTO, mac, sessions }));
        return;
      }
      if (h.op === 'sync-poke') { sock.end(frame(F.LIST, { v: PROTO, mac })); try { share.onPoke(); } catch {} return; }
      if (h.op === 'let-go') {
        Promise.resolve(peerName(from)).catch(() => from).then(async (who) => {
          const id = String(h.id ?? '');
          // The window that has it open stops saving it first (app-shared.mjs takes the mark), so its last save is the one sent.
          if (openHere(share).includes(id)) {
            markLetGo(id, who, share);
            for (let i = 0; i < 25 && existsSync(letGoFile(id, share.home)); i++) await new Promise((r) => setTimeout(r, 100));
            log(`${who} took over the conversation ${id}`);
          }
          const [got] = sessionsFor([id], share);
          if (!sock.destroyed) sock.end(got ? frame(F.LIST, { v: PROTO, mac, ...got }) : frame(F.NOTE, { text: 'That conversation is not on this Mac.' }));
        });
        return;
      }
      // A window that checks in (PROTO 2) and then says nothing for staleMs has lost its link (its
      // Mac sleeps, the network dropped): it is let go, so the session is no longer drawn at its
      // size or counted as open there. It opens the session again by itself when it is back.
      if (Number(h.v) >= 2) watch = setInterval(() => { if (Date.now() - heard > staleMs) { log(`${from} went quiet; its window was let go`); sock.destroy(); } }, Math.min(5000, Math.max(250, staleMs / 3)));
      const join = async (rec, { window = false } = {}) => {
        const who = await Promise.resolve(peerName(from)).catch(() => from);
        if (sock.destroyed) return; // the window left while its session started
        log(`${who} opened ${rec.name}`);
        piped = net.connect(rec.socket);
        piped.on('connect', () => {
          state = 'piped';
          sock.write(frame(F.NAMED, { name: rec.name, v: PROTO, beats: true, mac }));
          // The window's own hello, without its key; a window from another Mac never owns the session. again: it
          // comes back after a lost link (or only watches): opening it again does not make the session its size.
          piped.write(frame(F.HELLO, { cols: h.cols, rows: h.rows, fresh: Boolean(h.fresh), owner: false, via: 'door', from: who, mac, jumps: Boolean(h.jumps), again: Boolean(h.again) }));
          for (const f of waiting.splice(0)) piped.write(f);
          if (window) { try { show(rec.name, { cols: h.cols, rows: h.rows }); } catch {} }
        });
        // A window too slow to take the screen (16 MB behind) is let go rather than kept in memory, as the host does.
        piped.on('data', (c) => { if (sock.writableLength > 16 * 1024 * 1024) { log(`${who} fell 16 MB behind; its window was let go`); sock.destroy(); } else sock.write(c); });
        piped.on('close', () => sock.end());
        piped.on('error', () => sock.destroy());
        sock.on('close', () => piped.destroy());
      };
      if (h.op === 'attach') {
        const rec = validName(h.name) ? readRecord(h.name) : null;
        if (!rec || !listBackground().some((s) => s.name === rec.name)) { say(`No session called ${h.name ?? ''} here. coding sessions <this Mac> lists them.`, { gone: true }); return; }
        // No window here shows it (sent to the background, or started with --bg): one opens. Not
        // when the same window only comes back after a lost link.
        join(rec, { window: rec.local === 0 && !h.again });
        return;
      }
      if (h.op === 'new') {
        if (!sessionsOn(startEnv)) { say('That Mac cannot keep sessions yet: its Bun is too old (run bun upgrade there).'); return; }
        // Where: the folder named (~ is this Mac's home), the folder of the last conversation here
        // (continued, with -c), or as before the home folder, where the app asks.
        (async () => {
          let folder = homedir();
          let args = [];
          if (h.last) {
            const recent = await recentHere();
            if (!recent.length) { say(`No conversation was had on ${mac || 'that Mac'} yet.`); return; }
            folder = untilde(recent[0].path);
            args = ['-c'];
          } else if (typeof h.folder === 'string' && h.folder.trim()) {
            folder = untilde(h.folder.trim());
            args = ['--folder', folder];
          }
          if (!(await there(folder, 3000))) { say(`No folder ${h.folder ?? folder} on ${mac || 'that Mac'}.`); return; }
          const rec = await start({ folder, args, cols: h.cols, rows: h.rows, env: startEnv });
          h.fresh = true;
          await join(rec, { window: true });
        })().catch((e) => say(`the session did not start: ${e.message}`));
        return;
      }
      say('the door does not know that');
    }, { max: () => (state === 'hello' || state === 'refused' ? HELLO_MAX : Infinity) }); // 4 KB until the key is taken
    sock.on('data', (c) => { heard = Date.now(); try { read(c); } catch { sock.destroy(); } });
    sock.on('error', () => {});
    sock.on('close', () => { known(); clearTimeout(quiet); clearInterval(watch); });
  });
  return new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(port, host, () => res(server));
  });
}

// The door process: started from Terminal by `coding door on` (or `coding door start`), never by
// launchd itself. macOS lets a program reach your Desktop, Documents and Downloads only as the app
// that started it may: a login item's program may not, so a session it started could not open a
// project on the Desktop (measured 3 Oct 2026: the launcher's look at the repo waited for a
// permission no one was there to give). Started from Terminal, the door and every session it
// starts have Terminal's.
export function doorRunning(st = readState()) {
  if (!st.pid) return false;
  try { process.kill(st.pid, 0); } catch (e) { if (e.code !== 'EPERM') return false; }
  const cmd = spawnSync('ps', ['-o', 'command=', '-p', String(st.pid)], { encoding: 'utf8' }).stdout ?? '';
  return /\bdoor run\b/.test(cmd);
}
function spawnDoor() {
  mkdirSync(join(home(), 'logs'), { recursive: true });
  const out = openSync(join(home(), 'logs', 'door.log'), 'a');
  const [bin, ...pre] = doorCommand();
  const child = spawn(bin, [...pre, 'door', 'run'], { detached: true, stdio: ['ignore', out, out], env: process.env });
  child.unref();
  closeSync(out);
  return child.pid;
}

// `coding door run`: waits for Tailscale's address, then listens on it; if the address goes
// (Tailscale off), it waits again. When the app is rebuilt (an update) it starts the new one in
// its place, which keeps Terminal's permissions.
export async function runDoor({ port = readState().port ?? DOOR_PORT } = {}) {
  const st = readState();
  saveState({ ...st, pid: process.pid });
  const startEnv = { ...process.env, ...(st.path ? { PATH: st.path } : {}), ...(st.lang ? { LANG: st.lang } : {}), TERM: 'xterm-256color' };
  const log = (t) => process.stdout.write(`${new Date().toISOString()} ${t}\n`);
  const built = () => { try { return statSync(process.execPath).mtimeMs; } catch { return 0; } };
  const at0 = built();
  const wait = () => new Promise((r) => setTimeout(r, 15_000));
  const again = () => { log('the app was updated; starting the new one'); spawnDoor(); process.exit(0); };
  process.on('SIGTERM', () => process.exit(0));
  for (;;) {
    if (built() !== at0) again();
    const at = tailscaleAddress();
    if (!at) { await wait(); continue; }
    let server;
    const sharing = startSharing({ log });
    try { server = await openDoor({ host: at, port, startEnv, log, mac: tailscaleName(), share: { onPoke: sharing.soon } }); } catch (e) { sharing.stop(); log(`could not listen on ${at}:${port}: ${e.message}`); await wait(); continue; }
    log(`open on ${at}:${port}`);
    while (tailscaleAddress() === at && built() === at0) await wait();
    sharing.stop();
    await new Promise((r) => server.close(r));
    if (built() !== at0) again();
    log(`Tailscale address ${at} gone; closing`);
  }
}

// The login item only brings the door back: at login and every 5 minutes it runs `coding door
// ensure`, which (when the door is on and not running) opens Terminal on door-start.command, so
// the door starts from Terminal again. That window says so, and can be closed.
const START_FILE = () => join(home(), 'door-start.command');
function plistText(cmd) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const logs = join(home(), 'logs', 'door.log');
  const env = process.env.AGENTIC_HOME ? `\n  <key>EnvironmentVariables</key>\n  <dict><key>AGENTIC_HOME</key><string>${esc(process.env.AGENTIC_HOME)}</string></dict>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${DOOR_LABEL}</string>
  <key>ProgramArguments</key>
  <array>${cmd.map((c) => `<string>${esc(c)}</string>`).join('')}</array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>300</integer>
  <key>StandardOutPath</key><string>${esc(logs)}</string>
  <key>StandardErrorPath</key><string>${esc(logs)}</string>${env}
</dict>
</plist>
`;
}
export function startFileText(cmd, agenticHome = process.env.AGENTIC_HOME) {
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  return `#!/bin/sh
# Opened in Terminal by Agentic Coder's login item (com.agentic-coder.door) when the door is on but
# not running: the door starts from Terminal, so the sessions it starts may use your Desktop.
${agenticHome ? `export AGENTIC_HOME=${q(agenticHome)}\n` : ''}${cmd.map(q).join(' ')} door start
exit
`;
}
const launchctl = (...a) => spawnSync('/bin/launchctl', a, { encoding: 'utf8', timeout: 15_000 });
const loaded = () => launchctl('print', `gui/${process.getuid()}/${DOOR_LABEL}`).status === 0;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Taken out, and waited for: a bootstrap right after a bootout fails ("5: Input/output error")
// while the old one is still going away (measured 3 Oct 2026).
async function unloadItem() {
  if (!loaded()) return;
  launchctl('bootout', `gui/${process.getuid()}/${DOOR_LABEL}`);
  for (let i = 0; i < 30 && loaded(); i++) await pause(100);
}
// Put in, a few tries apart. Answers null, or why it did not load.
async function loadItem() {
  let r = null;
  for (let i = 0; i < 5; i++) {
    r = launchctl('bootstrap', `gui/${process.getuid()}`, PLIST());
    if (r.status === 0 || loaded()) return null;
    await pause(500);
  }
  return (r.stderr || r.stdout || '').trim().split('\n')[0];
}
// The app's command: the installed app (it is rebuilt in place by the launcher), or bun with
// cli.jsx while developing.
function doorCommand() {
  const app = join(homedir(), '.agentic-coder', 'app', 'agentic-coder');
  const self = selfCommand();
  return self.length === 1 && existsSync(app) ? [app] : self;
}
function stopDoor(st) {
  if (doorRunning(st)) { try { process.kill(st.pid, 'SIGTERM'); } catch {} }
}

// `coding door [on|off|start|ensure|key|new-key]`. say(text) prints a line. Answers the exit code.
export async function doorCli(args, { say = (t) => process.stdout.write(`${t}\n`) } = {}) {
  const what = args[0] ?? 'status';
  const at = tailscaleAddress();
  const st = readState();
  const port = Number(args[args.indexOf('--port') + 1]) || st.port || DOOR_PORT;
  // The key is shown when it is made (the first coding door on, and new-key) and when asked for (coding door key),
  // never with the door's state: a status typed in a shared or recorded Terminal showed it every time (18 Nov 2026).
  const how = ({ key = false } = {}) => {
    say(`  On your other Mac:  coding attach ${tailscaleName()}`);
    if (key) say(`  It asks once for this key (keep it to yourself):  ${doorKey()}`);
    else say('  It asks once for this Mac\'s door key: coding door key shows it here.');
  };
  const where = () => (at ? ` on ${at}, port ${port}` : ' (waiting for Tailscale)');
  if (what === 'on' || what === 'start') {
    if (!canHost()) { say(`coding door: ${OLD_BUN()}; then coding door on again.`); return 1; }
    if (what === 'start' && !st.on) { say('The door is off. coding door on opens it.'); return 1; }
    if (!at) say('! Tailscale is not on here yet; the door opens as soon as it is.');
    const made = !existsSync(KEY_FILE());
    doorKey();
    // A port or PATH changed with `on` takes a fresh door; `start` keeps a running one. The login
    // item goes first: one from before ran the door itself and holds the port.
    if (what === 'on') { await unloadItem(); stopDoor(st); }
    saveState({ ...readState(), on: true, port, path: process.env.PATH, lang: process.env.LANG });
    if (what === 'on' || !doorRunning()) saveState({ ...readState(), pid: spawnDoor() });
    if (what === 'on') {
      mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
      writeFileSync(START_FILE(), startFileText(doorCommand()), { mode: 0o755 });
      chmodSync(START_FILE(), 0o755);
      writeFileSync(PLIST(), plistText([...doorCommand(), 'door', 'ensure']));
      const why = await loadItem();
      if (why) say(`! The login item did not load (${why}): after a restart, run coding door start.`);
    }
    say(`The door is open${where()}: only your Tailscale devices can reach it, and only with the key.`);
    if (what === 'on') {
      how({ key: made });
      say('  After a restart it comes back by itself (a Terminal window opens to start it). coding door off closes it.');
    }
    return 0;
  }
  if (what === 'ensure') {
    // The login item's check: never starts the door itself (see above), only asks Terminal to.
    if (!st.on || doorRunning(st)) return 0;
    if (!existsSync(START_FILE())) return 0;
    spawnSync('/usr/bin/open', ['-g', '-a', 'Terminal', START_FILE()], { timeout: 15_000 });
    return 0;
  }
  if (what === 'off') {
    stopDoor(st);
    await unloadItem();
    try { unlinkSync(PLIST()); } catch {}
    try { unlinkSync(START_FILE()); } catch {}
    saveState({ ...readState(), on: false, pid: null });
    say('The door is closed. Sessions here keep running; only this Mac can open them.');
    return 0;
  }
  if (what === 'new-key') {
    doorKey({ fresh: true });
    say('A new key: the old one no longer opens the door.');
    how({ key: true });
    return 0;
  }
  if (what === 'key') {
    if (!existsSync(KEY_FILE())) { say('There is no door key yet: coding door on makes one.'); return 1; }
    say(`This Mac's door key (keep it to yourself):  ${doorKey()}`);
    return 0;
  }
  if (what === 'status') {
    const on = st.on && doorRunning(st);
    say(on ? `The door is open${where()}.` : st.on ? 'The door is on but not running. coding door start starts it.' : 'The door is closed. coding door on opens it for your other Macs (over Tailscale, with a key).');
    if (on) how();
    return 0;
  }
  say('coding door: on · off · start · key · new-key (with nothing: whether it is open)');
  return 2;
}

// ---- the other Mac's side: going through the door -------------------------------------------------------

// Where a Mac's name leads: the system looks it up (Tailscale's names). AGENTIC_DOOR_AT
// ("server-1=127.0.0.1") stands in for that in the tests and the preview pages, whose other Mac
// is this one.
// With a port ("server-1=127.0.0.1:50123") when the stand-in door is not on the usual one.
const standIn = (host) => (process.env.AGENTIC_DOOR_AT ?? '').split(',').map((x) => x.split('=')).find(([n]) => n === host)?.[1] ?? '';
const addressOf = (host) => standIn(host).split(':')[0] || host;
const portOf = (host, port) => Number(standIn(host).split(':')[1]) || port;

// Where the key may go (18 Nov 2026, the audit): it travels as it is, so only to an address on your Tailscale
// network (100.64.0.0/10, fd7a:115c:a1e0::/48, encrypted by Tailscale) or this Mac itself, never to whatever a name
// happens to resolve to on another network.
export function keyAddress(addr) {
  const a = String(addr ?? '').toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
  if (net.isIPv4(a)) { const [x, y] = a.split('.').map(Number); return x === 127 || (x === 100 && y >= 64 && y <= 127); }
  if (net.isIPv6(a)) return a === '::1' || a.startsWith('fd7a:115c:a1e0:');
  return false;
}
// The address a Mac's name leads to that the key may go to: a Tailscale one, else an error (code NOT_TAILSCALE).
export async function doorAddress(host, { resolve = (name) => lookup(name, { all: true, verbatim: true }) } = {}) {
  const name = addressOf(host);
  const found = net.isIP(name) ? [name] : (await resolve(name)).map((x) => x.address);
  const at = found.find(keyAddress);
  if (!at) throw Object.assign(new Error(`${host} is not on Tailscale`), { code: 'NOT_TAILSCALE', found });
  return at;
}

// One question through the door, then the answer frame: { kind, body }.
async function ask({ host, port, hello, timeoutMs = 8000 }) {
  const at = await doorAddress(host);
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: at, port: portOf(host, port) });
    let up = false; // connected: a silence after that is the door's, not the way there
    const t = setTimeout(() => { sock.destroy(); reject(Object.assign(new Error('timeout'), up ? { code: 'SILENT' } : {})); }, timeoutMs);
    sock.on('connect', () => { up = true; sock.write(frame(F.HELLO, hello)); });
    const read = frameReader((kind, body) => { clearTimeout(t); sock.destroy(); resolve({ kind, body: json(body) }); });
    sock.on('data', (c) => { try { read(c); } catch (e) { reject(e); } });
    sock.on('error', (e) => { clearTimeout(t); reject(e); });
    sock.on('close', () => { clearTimeout(t); reject(new Error('closed')); });
  });
}

// What another Mac runs, for coding status and /status: its door's list, asked with the key kept here and never
// asked for, so nothing waits on you. { commit } (null: an app from before 18 Oct 2026, which kept none), or
// { why } when it could not be had.
export async function macVersion(host, { port = DOOR_PORT, timeoutMs = 4000 } = {}) {
  const key = readKey(keyIdFor(host));
  if (!key) return { why: `no key for its door kept here yet (coding sessions ${host} asks for it once)` };
  let r;
  try { r = await ask({ host, port, hello: { key, op: 'list', v: PROTO }, timeoutMs }); } catch (e) { return { why: reachProblem(e, host) }; }
  if (r.kind !== F.LIST) return { why: r.body?.text === 'wrong key' ? `its door did not take the key kept here (coding sessions ${host} asks again)` : String(r.body?.text ?? 'it answered something odd') };
  const c = r.body.app?.commit;
  return { commit: typeof c === 'string' && /^[0-9a-f]{40}$/.test(c) ? c : null };
}

// /resume's rows from the other Macs (conv-move.mjs): each saved Mac's conversations of this folder, asked with the
// key kept here and never asked for, so /resume waits on nobody. [{ host, convs, why? }]
export async function macConvs(folder, { macs = savedMacs(), port = DOOR_PORT, timeoutMs = 4000 } = {}) {
  return Promise.all(macs.map(async (host) => {
    const key = readKey(keyIdFor(host));
    if (!key) return { host, convs: [], why: `no key for ${host}'s door kept here yet (coding sessions ${host} asks for it once)` };
    try {
      const r = await ask({ host, port, hello: { key, op: 'convs', v: PROTO, folder: tilde(folder) }, timeoutMs });
      if (r.kind === F.LIST) return { host, convs: Array.isArray(r.body.convs) ? r.body.convs : [] };
      return { host, convs: [], why: r.body?.text === 'the door does not know that' ? `${host} runs an older Agentic Coder (it updates at its next start)` : String(r.body?.text ?? `${host} answered something odd`) };
    } catch (e) { return { host, convs: [], why: reachProblem(e, host) }; }
  }));
}
// One conversation moved here from that Mac into `folder`: the id it is opened by here. Throws with words for you.
export async function takeFromMac(host, id, folder, { port = DOOR_PORT, timeoutMs = 30_000 } = {}) {
  const key = readKey(keyIdFor(host));
  if (!key) throw new Error(`No key for ${host}'s door is kept here yet: coding sessions ${host} asks for it once.`);
  let r;
  try { r = await ask({ host, port, hello: { key, op: 'take', v: PROTO, id }, timeoutMs }); } catch (e) { throw new Error(reachProblem(e, host)); }
  if (r.kind !== F.LIST) throw new Error(String(r.body?.text ?? `${host} answered something odd`));
  return keepHere(r.body, folder, { from: host });
}

// ── Sharing (conv-sync.mjs) ───────────────────────────────────────────────────────────────────────────────────────────
const older = (r, host) => (r.body?.text === 'the door does not know that' ? `${host} runs an older Agentic Coder (it updates at its next start)` : String(r.body?.text ?? `${host} answered something odd`));
// The other Mac's new conversations kept here, and the windows open there noted. { host, copied, both } or { host, why }.
export async function pullFrom(host, { port = DOOR_PORT, home: h = home(), timeoutMs = 8000, names } = {}) {
  const key = readKey(keyIdFor(host));
  if (!key) { const why = `no key for ${host}'s door kept here yet (coding sessions ${host} asks for it once)`; noteStatus(host, { ok: false, why }, { home: h }); return { host, why }; }
  let nm = names;
  if (nm === undefined) { try { nm = loadSettings().macNames ?? null; } catch { nm = null; } }
  try {
    const r = await ask({ host, port, hello: { key, op: 'sync-list', v: PROTO }, timeoutMs });
    if (r.kind !== F.LIST) throw Object.assign(new Error(older(r, host)), { said: true });
    noteTheirOpen(host, r.body.open, { home: h });
    const plan = wanted(r.body.convs, { home: h });
    let copied = 0, both = 0;
    while (plan.length) {
      const batch = [];
      let size = 0;
      // At most 100 ids an ask: a door takes 4 KB (HELLO_MAX) before the key is checked.
      while (plan.length && batch.length < 100 && (!batch.length || size + (plan[0].size ?? 0) <= BATCH)) { const p = plan.shift(); batch.push(p); size += p.size ?? 0; }
      const g = await ask({ host, port, hello: { key, op: 'sync-get', v: PROTO, ids: batch.map((p) => p.id) }, timeoutMs: 60_000 });
      if (g.kind !== F.LIST) throw Object.assign(new Error(older(g, host)), { said: true });
      const how = new Map(batch.map((p) => [p.id, p.how]));
      for (const it of g.body.sessions ?? []) {
        try { const k = keepCopy(it, host, how.get(it.session?.id) ?? 'new', { home: h, names: nm }); if (k === 'kept') copied++; else if (k === 'both') both++; } catch {}
      }
    }
    noteStatus(host, { ok: true, why: null }, { home: h });
    return { host, copied, both };
  } catch (e) { const why = e.said ? e.message : reachProblem(e, host); noteStatus(host, { ok: false, why }, { home: h }); return { host, why }; }
}
export const pullAll = async ({ macs = savedMacs(), ...o } = {}) => { const out = []; for (const host of macs) out.push(await pullFrom(host, o)); return out; };

// The door's sharing: every SYNC_MS, and 1.5 s after a poke, each saved Mac's new conversations are kept here. One
// line in the door's log for what was kept, and one when a Mac's answer changes (not reached, back).
export function startSharing({ log = () => {}, every = SYNC_MS, pull = pullAll } = {}) {
  let busy = false, soonT = null, stopped = false;
  const last = new Map();
  const run = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      for (const r of await pull()) {
        if ((r.why ?? null) !== (last.get(r.host) ?? null)) log(r.why ? `sharing with ${r.host}: ${r.why}` : `sharing with ${r.host}: answering`);
        else if (r.copied || r.both) log(`sharing with ${r.host}: ${r.copied} kept${r.both ? `, ${r.both} kept beside ours (both went on)` : ''}`);
        last.set(r.host, r.why ?? null);
      }
    } catch (e) { log(`sharing failed: ${e.message}`); }
    busy = false;
  };
  const t = setInterval(run, every); t.unref?.();
  const first = setTimeout(run, 3000); first.unref?.();
  return { run, soon: () => { if (!soonT && !stopped) { soonT = setTimeout(() => { soonT = null; run(); }, 1500); soonT.unref?.(); } }, stop: () => { stopped = true; clearInterval(t); clearTimeout(first); clearTimeout(soonT); } };
}

// After a save here, the other Macs are told, so they keep it within seconds. One poke every POKE_MS at most; nothing
// waits on it, and a Mac that does not answer is not said.
const POKE_MS = 4000;
let pokedAt = 0, pokeTimer = null;
const pokeKeys = new Map();
export function pokeMacs({ port = DOOR_PORT } = {}) {
  if (pokeTimer || process.env.AGENTIC_OTHER_MACS === 'off') return;
  pokeTimer = setTimeout(() => {
    pokeTimer = null;
    pokedAt = Date.now();
    let macs = [];
    try { macs = savedMacs(); } catch {}
    for (const host of macs) {
      let k = pokeKeys.get(host);
      if (!k || Date.now() - k.at > 300_000) { k = { key: readKey(keyIdFor(host)), at: Date.now() }; pokeKeys.set(host, k); }
      if (k.key) ask({ host, port, hello: { key: k.key, op: 'sync-poke', v: PROTO }, timeoutMs: 3000 }).catch(() => {});
    }
  }, Math.max(0, pokedAt + POKE_MS - Date.now()));
  pokeTimer.unref?.();
}

// Ask first's yes: the other Mac's window lets the conversation go (stops saving it, says where it went) and its last
// save is kept here; if both went on while apart, both are kept (keepCopy's clash). Throws with words for you.
export async function letGoFromMac(host, id, { port = DOOR_PORT, timeoutMs = 20_000 } = {}) {
  const key = readKey(keyIdFor(host));
  if (!key) throw new Error(`no key for ${host}'s door is kept here yet`);
  let r;
  try { r = await ask({ host, port, hello: { key, op: 'let-go', v: PROTO, id }, timeoutMs }); } catch (e) { throw new Error(reachProblem(e, host)); }
  if (r.kind !== F.LIST) throw new Error(older(r, host));
  let names = null;
  try { names = loadSettings().macNames ?? null; } catch {}
  return keepCopy(r.body, host, 'clash', { names });
}

// A Mac that takes the connection and then says nothing (3 Oct 2026, the first try between two
// Macs: minutes of it, then it answered at once): what holds it is on that Mac's screen.
export const SILENT = (host) => `${host} took the connection but did not answer. Look at its screen: macOS may be asking there whether Agentic Coder may accept incoming connections (Allow), or about a folder. Then try again.`;
// In plain words, why the door could not be reached.
export function reachProblem(e, host) {
  if (e.code === 'SILENT') return SILENT(host);
  if (e.code === 'NOT_TAILSCALE') return `${host} is at ${(e.found ?? []).join(', ') || 'an address'}, which is not on your Tailscale network, so its door key was not sent there. Is Tailscale on here? (tailscale status lists the names its Macs go by)`;
  if (e.code === 'ECONNREFUSED') return `${host} answered, but its door is closed. On ${host}, run: coding door on`;
  if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') return `No Mac called ${host} was found. Is Tailscale on here? (tailscale status lists the names)`;
  if (e.message === 'timeout' || e.code === 'ETIMEDOUT' || e.code === 'EHOSTUNREACH') return `${host} did not answer. Is it awake, with Tailscale on?`;
  return `Could not reach ${host}: ${e.message}`;
}

// A key typed without showing it (show: a line typed in plain sight, a folder's path). Read with
// 'readable' and read(), never paused (pick.mjs says why).
async function typeKey(prompt, { input = process.stdin, output = process.stderr, show = false } = {}) {
  output.write(prompt);
  if (!input.isTTY) return null;
  input.setRawMode(true);
  return new Promise((resolve) => {
    let k = '';
    let over = false;
    const on = () => {
      let c;
      while (!over && (c = input.read()) !== null) {
        for (const ch of Buffer.from(c).toString('utf8')) {
          if (ch === '\r' || ch === '\n') { done(k.trim()); return; }
          if (ch === '\x03' || ch === '\x1b') { done(null); return; }
          if (ch === '\x7f') { if (show && k) output.write('\b \b'); k = k.slice(0, -1); continue; }
          if (ch >= ' ') { k += ch; if (show) output.write(ch); }
        }
      }
    };
    const done = (v) => { over = true; input.off('readable', on); input.setRawMode(false); output.write('\n'); resolve(v || null); };
    input.on('readable', on);
  });
}

// The list of the other Mac's sessions, asking for its key the first time (and
// again when the one kept no longer opens it). Answers { sessions, key } or
// throws an Error whose message is meant for the person.
async function remoteList({ host, port = DOOR_PORT, askKey = typeKey }) {
  const id = keyIdFor(host);
  let key = readKey(id);
  for (let tries = 0; tries < 3; tries++) {
    if (!key) {
      key = await askKey(`The key for ${host}'s door (on ${host}: coding door key shows it): `);
      if (!key) throw new Error('No key given; nothing was opened.');
    }
    let r;
    try { r = await ask({ host, port, hello: { key, op: 'list', v: PROTO } }); } catch (e) { throw new Error(reachProblem(e, host)); }
    if (r.kind === F.LIST) {
      if (readKey(id) !== key) { try { saveKey(key, id, `Agentic Coder door (${host})`); } catch {} }
      // v: what that Mac's door speaks (none: an app from before folders and the check-in). app: the commit of main
      // its app was built from (none: from before 18 Oct 2026).
      return { sessions: r.body.sessions ?? [], key, v: Number(r.body.v) || 1, folders: r.body.folders ?? [], last: r.body.last ?? null, app: r.body.app ?? null };
    }
    if (r.body?.text === 'wrong key') {
      if (readKey(id) === key) removeKey(id);
      process.stderr.write(`That key does not open ${host}'s door.\n`);
      key = null;
      continue;
    }
    throw new Error(r.body?.text ?? `${host} answered something odd`);
  }
  throw new Error('Three wrong keys; nothing was opened.');
}

// The rows under the other Mac's sessions: a new session in a folder worked in there (four at
// most, then its home), one in a folder you type, and its last conversation carried on. A door
// from before folders (v 1) starts one in its home folder only, as it did.
export function newRows({ host, v, folders = [], last = null }) {
  if (v < 2) return [{ text: `Start a new session on ${host}`, hello: { op: 'new' } }];
  const rows = folders.filter((f) => f.path !== '~').slice(0, 4).map((f) => ({ text: `New session in ${f.path}`, hello: { op: 'new', folder: f.path } }));
  rows.push({ text: 'New session in ~ (home)', hello: { op: 'new', folder: '~' } });
  rows.push({ text: 'New session in… (type a folder)', type: true, hello: { op: 'new' } });
  if (last) rows.push({ text: `Continue the last conversation there (${last.path}${last.title ? ` · ${String(last.title).slice(0, 40)}` : ''})`, hello: { op: 'new', last: true } });
  return rows;
}

// `coding attach <host> [name]` and `coding sessions <host>`: through the door.
export async function attachRemote({ host, name, port = DOOR_PORT, pick, listOnly = false, askSave = false, say = (t) => process.stdout.write(`${t}\n`), typeLine = (p) => typeKey(p, { show: true }), beatMs, retryMs }) {
  const { sessions, key, v, folders, last, app } = await remoteList({ host, port });
  // Its Tailscale address, looked up once: every connection after the list goes there (the key only ever does).
  const at = await doorAddress(host).catch((e) => { throw new Error(reachProblem(e, host)); });
  // Which Agentic Coder it runs, against GitHub's main as this Mac knows it.
  const runs = await versionText(typeof app?.commit === 'string' && /^[0-9a-f]{40}$/.test(app.commit) ? app.commit : null).catch(() => null);
  if (listOnly) {
    if (runs) say(`${host} runs ${runs}.`);
    if (!sessions.length) say(`Nothing is running on ${host}. coding attach ${host} starts a session there.`);
    for (const s of sessions) say(`  ${describe(s, Date.now(), { mac: false })}`);
    return 0;
  }
  // A Mac reached for the first time (its door took the key): asked once whether /jumptomac's box keeps
  // it (the owner's pick, 3 Oct 2026; a jump only, not coding attach). The list is written out first, so
  // the Mac gone to last no longer counts as saved by itself once you said no.
  if (pick && askSave) {
    try {
      const s = loadSettings();
      if (!Array.isArray(s.macs)) saveSettings({ macs: savedMacs(s) });
      if (!savedMacs().includes(host)) {
        const i = await pick([`Save ${host}: /jumptomac lists it from now on`, 'Not now'], `${host} answered. Keep it in /jumptomac's list?`);
        if (i === 0) saveMac(host);
      }
    } catch (e) { noted('door saveSettings', e); }
  }
  // The Mac gone to last: first in /jumptomac's box.
  try { saveSettings({ lastMac: host }); } catch (e) { noted('door saveSettings', e); }
  let hello = { op: 'attach', name };
  if (!name) {
    const fresh = newRows({ host, v, folders, last });
    const rows = [...sessions.map((s) => describe(s, Date.now(), { mac: false })), ...fresh.map((r) => r.text)];
    // A rule between what runs there and what can be started.
    const i = await pick(rows, `Sessions on ${host}${runs ? ` · runs ${runs}` : ''}`, { rule: sessions.length ? sessions.length : -1 });
    if (i === null) return 0;
    if (i < sessions.length) hello = { op: 'attach', name: sessions[i].name };
    else {
      const row = fresh[i - sessions.length];
      hello = { ...row.hello };
      if (row.type) {
        const folder = await typeLine(`Folder on ${host} (~ is its home): `);
        if (!folder) return 0;
        hello.folder = folder;
      }
    }
    if (v < 2) process.stderr.write(`\x1b[2m${host} runs an older Agentic Coder: update it there (git pull, then coding) to pick a folder or carry on a conversation.\x1b[0m\n`);
  }
  // Keys go at once, and a dead link is noticed by the system too; the window's own check-in is faster.
  const connect = () => { const s = net.connect({ host: at, port: portOf(host, port) }); try { s.setNoDelay(true); s.setKeepAlive(true, 15_000); } catch {} return s; };
  return viewJumping({
    name: hello.name ?? `a new session on ${host}`, where: host,
    connect,
    hello: { key, v: PROTO, ...hello },
    // After a lost link: the same session, by the name the door gave it.
    again: (n) => ({ key, v: PROTO, op: 'attach', name: n, again: true }),
    silent: SILENT(host),
    ...(beatMs ? { beatMs } : {}), ...(retryMs ? { retryMs } : {}),
  }, { pick, say: (t) => process.stderr.write(`${t}\n`) });
}

// A window that can jump (/jumptomac, typed in the app it shows): it leaves that session running,
// shows the other Mac's sessions (the same menu as coding attach <mac>), and when that one is left
// (ctrl+b) or ends, comes back to the session it jumped from. view: viewSession's own words.
export async function viewJumping(view, { pick, say = (t) => process.stderr.write(`${t}\n`) } = {}) {
  let now = { ...view, jumps: true };
  for (;;) {
    const r = await viewSession(now);
    if (!r || typeof r !== 'object') return r;
    // A clear window for the other Mac's menu (what the app drew is drawn again on the way back).
    say(`\x1b[H\x1b[2J\x1b[2m  Jumping to ${r.jump}. ${r.name} keeps running; ${DETACH_LABEL} there comes back to it.\x1b[0m\n`);
    try { await attachRemote({ host: r.jump, pick, askSave: true }); } catch (e) { say(e.message); await new Promise((res) => setTimeout(res, 2500)); }
    // Back: the same session, which draws itself again; on another Mac, with no second window opened there.
    now = { ...now, name: r.name, fresh: false, hello: now.again ? now.again(r.name) : now.hello };
  }
}
