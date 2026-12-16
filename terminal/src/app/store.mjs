// Settings, saved sessions and prompt history, all under ~/.agentic-coder.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, appendFileSync, existsSync, statSync, openSync, readSync, fstatSync, closeSync, renameSync, copyFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { HOME, DEFAULT_MODEL, sourceOf } from '../../../models/index.mjs';
import { isTrusted } from './trust.mjs';
import { startModeFor } from './perm-store.mjs';
import { DONT_ASK, modeOf } from '../agent/permissions.mjs';
import { noted } from '../quiet.mjs';

const SETTINGS = join(HOME, 'settings.json');
export const SETTINGS_FILE = SETTINGS;
const DEFAULTS = { thinking: null, model: DEFAULT_MODEL };

// A trusted folder may set these in <folder>/.agentic/settings.json; they
// win over the global file, and what you type on the command line wins
// over both. Anything else in the file is ignored.
// memory: false turns the memory off (nothing brought back, nothing saved).
const FOLDER_KEYS = ['mode', 'effort', 'memory'];

function folderSettings(cwd) {
  if (!cwd || !isTrusted(cwd)) return {};
  let raw;
  try { raw = JSON.parse(readFileSync(join(cwd, '.agentic', 'settings.json'), 'utf8')); } catch { return {}; }
  const out = {};
  for (const k of FOLDER_KEYS) if (raw[k] !== undefined) out[k] = raw[k];
  if (typeof out.effort === 'string') {
    // The level names: low answers straight away (no thinking).
    out.effort = out.effort.toLowerCase().replace(/^off$/, 'low').replace(/^xhigh$/, 'high');
    out.thinking = out.effort !== 'low';
    if (out.effort === 'low') delete out.effort;
  }
  if (out.mode && !['ask', 'edits', 'plan'].includes(out.mode)) delete out.mode;
  if (out.memory !== undefined && typeof out.memory !== 'boolean') delete out.memory;
  if (Object.keys(out).length) out.fromFolder = Object.keys(out).filter((k) => k !== 'fromFolder');
  return out;
}

// settings.json as it is on disk: { data, broken } (as perm-store.mjs readState): its content, or {} and why it
// could not be read. No file, or an empty one, is not broken. A file that cannot be read is never written over
// (saveSettings): a typo in it must not wipe your services, keys and limits with the defaults.
export function readSettingsFile() {
  let raw;
  try { raw = readFileSync(SETTINGS, 'utf8'); } catch (e) { return { data: {}, broken: e.code === 'ENOENT' ? null : e.message }; }
  if (!raw.trim()) return { data: {}, broken: null };
  try {
    const d = JSON.parse(raw);
    return d && typeof d === 'object' && !Array.isArray(d) ? { data: d, broken: null } : { data: {}, broken: 'it is not a JSON object' };
  } catch (e) { return { data: {}, broken: e.message }; }
}
// A file of yours that cannot be read (settings.json, trust.json) is copied aside once a version (backups/<kind>: one
// copy each, not one a save, which would push your good copies out). true when this version is new.
const brokenSeen = new Map(); // file → its size and time when it was copied
const brokenCopies = new Map(); // file → the copy
export function keepBroken(file = SETTINGS, kind = 'settings') {
  let mark = null;
  try { const st = statSync(file); mark = `${st.size}:${st.mtimeMs}`; } catch { return false; }
  if (brokenSeen.get(file) === mark) return false;
  brokenSeen.set(file, mark);
  brokenCopies.set(file, keepCopy(file, kind));
  return true;
}
// tell: said when a save is refused for a version of settings.json the window has not said yet.
let tell = null;
export const onSettingsRefused = (fn) => { tell = fn; };
// What to tell you when settings.json cannot be read (the window says it as it opens; its copy is kept then), else null.
export function settingsProblem() {
  const { broken } = readSettingsFile();
  if (!broken) return null;
  keepBroken();
  const copy = brokenCopies.get(SETTINGS);
  return `${SETTINGS.replace(homedir(), '~')} cannot be read (${broken}), so this window uses the defaults and saves nothing to it: fix or delete it, then start again.${copy ? ` A copy is kept in ${copy.replace(homedir(), '~')}.` : ''}`;
}

// hearth's old 64k, saved (12 Dec 2026, the owner, on the M4 after it updated to 128k: "the context still shows 64k /
// its the actual ui / or code"): from 7 Dec hearth was held at 65,536 and that size was saved for it ("contexts":
// { hearth: 65536 }, on the M4 by hand that day), and a size saved for a model wins over the default, so a Mac that
// updated to the 128k default (HEARTH_CTX) still showed 64k. Once (hearthCtx: 2, kept with the next save), a saved
// 65,536 for hearth on its own service is let go, so the default and the door's own word decide; a size picked after
// this (the ctx pop-up, /context) is kept as picked, 64k included.
export const HEARTH_CTX_STEP = 2;
const OLD_HEARTH_CTX = 65_536;
export function forgetOldHearthCtx(data) {
  if (!data || typeof data !== 'object' || Number(data.hearthCtx) >= HEARTH_CTX_STEP) return data;
  const drop = (r) => {
    if (!r || sourceOf(r) !== 'hearth' || Number(r.contexts?.hearth) !== OLD_HEARTH_CTX) return r;
    const { hearth: _old, ...contexts } = r.contexts;
    return { ...r, contexts };
  };
  const out = { ...data, hearthCtx: HEARTH_CTX_STEP };
  if (data.remote) out.remote = drop(data.remote);
  if (data.remotes?.hearth) out.remotes = { ...data.remotes, hearth: drop(data.remotes.hearth) };
  return out;
}

// hearth's window is its door's word (14 Dec 2026, the owner, on "an unverified declared context": the M2 had saved
// 131,072 by hand for hearth on 12 Dec while the door said 200,000 for its keys; their pick "Always the door's").
// Once (hearthDoor: 1, kept with the next save), any size saved for hearth on its own service is let go, so the
// connection plans for what the door says this key can use (models/runtime/remote.mjs connectRemote). A size picked
// after this (the ctx pop-up, /context) is kept as picked.
export const HEARTH_DOOR_STEP = 1;
export function hearthCtxFromDoor(data) {
  if (!data || typeof data !== 'object' || Number(data.hearthDoor) >= HEARTH_DOOR_STEP) return data;
  const drop = (r) => {
    if (!r || sourceOf(r) !== 'hearth' || !r.contexts || !('hearth' in r.contexts)) return r;
    const { hearth: _old, ...contexts } = r.contexts;
    return { ...r, contexts };
  };
  const out = { ...data, hearthDoor: HEARTH_DOOR_STEP };
  if (data.remote) out.remote = drop(data.remote);
  if (data.remotes?.hearth) out.remotes = { ...data.remotes, hearth: drop(data.remotes.hearth) };
  return out;
}

// The thinking cap follows Effort (14 Dec 2026, the owner's pick "Follow effort"): a Thinking cap saved before
// (limits.thinking: the M2 had 4,096) is let go once (thinkAuto: 1, kept with the next save), so the model's own
// budget scaled by the effort decides (models/registry.mjs effortBudget). A cap picked in /effort after this is
// kept as picked, fixed.
export const THINK_AUTO_STEP = 1;
export function thinkingFollowsEffort(data) {
  if (!data || typeof data !== 'object' || Number(data.thinkAuto) >= THINK_AUTO_STEP) return data;
  const out = { ...data, thinkAuto: THINK_AUTO_STEP };
  if (data.limits && typeof data.limits === 'object' && 'thinking' in data.limits) {
    const { thinking: _old, ...limits } = data.limits;
    out.limits = limits;
  }
  return out;
}

// A service's own settings for its models (tuned: Reply length, Effort and the rest, app-model.mjs setOwn) are
// kept twice: in its set-up (remotes[source]) and in the copy for the next start (remote), and the app reads the
// copy (limits.mjs ownOf). Its set-up is the one every save keeps (saveService, saveUse), so the copy follows it
// (13 Dec 2026: the M2's Reply length was cleared in remotes.hearth by hand and stayed 4,096 in remote, so a big
// Write was cut at 4,096 tokens the next morning). A service with no set-up saved keeps its copy as it is.
export function followServiceTuned(data) {
  const r = data?.remote;
  const saved = r && typeof r === 'object' ? data.remotes?.[sourceOf(r)] : null;
  if (!saved || !('tuned' in saved) || JSON.stringify(saved.tuned) === JSON.stringify(r.tuned)) return data;
  return { ...data, remote: { ...r, tuned: saved.tuned } };
}

export function loadSettings(cwd) {
  const global = { ...DEFAULTS, ...followServiceTuned(thinkingFollowsEffort(hearthCtxFromDoor(forgetOldHearthCtx(readSettingsFile().data)))) };
  // The start-up mode saved with /permissions (its folder's, else everywhere's)
  // wins over the older settings files; modeFrom says which it was.
  const saved = cwd ? startModeFor(cwd) : null;
  return { ...global, ...folderSettings(cwd), ...(saved ? { mode: saved.mode, modeFrom: saved.where } : {}) };
}
// The mode a window starts in: --mode; else the start-up mode saved with /permissions or a trusted
// folder's own; else the one the last window was left in (lastMode, kept by the window as it
// changes; 4 Oct 2026, the owner's ask: "when we close it or exit, can it remember the mode?",
// Bypass included); else the older settings.json "mode"; else Manual. { mode, from } with from
// 'flag', 'saved', 'last' or 'default'. AGENTIC_LAST_MODE=off: the last one is not used (the tests).
export const keepsLastMode = () => !['off', '0', 'false'].includes(String(process.env.AGENTIC_LAST_MODE ?? 'on').toLowerCase());
export function firstMode(asked, settings = {}) {
  // Don't ask (--mode dontask) is for runs with nobody there (coding -p, loops): a window starts in Manual instead.
  if (asked && modeOf(asked) && modeOf(asked) !== DONT_ASK) return { mode: modeOf(asked), from: 'flag' };
  if ((settings.modeFrom || settings.fromFolder?.includes('mode')) && modeOf(settings.mode)) return { mode: modeOf(settings.mode), from: 'saved' };
  if (keepsLastMode() && modeOf(settings.lastMode)) return { mode: modeOf(settings.lastMode), from: 'last' };
  return { mode: modeOf(settings.mode) ?? 'ask', from: 'default' };
}

// patch: what changes, or a function given the file as it is now that answers it (a change worked out from what
// another window saved a moment ago, not from what this one read when it opened). The file is read and written under
// a short lock and written whole through a file beside it, so two windows saving together never lose one's change
// and a window reading it never sees half of it (12 Oct 2026, the owner's ask: "i keep having to add the other
// service address and the claude api in"). When your services change, the file before is kept (`keepCopy`).
// A file that cannot be read (readSettingsFile) is left as it is: a copy is kept aside and nothing is written; the
// change holds for this window only (the answer is what it would have saved), and the window says so (settingsProblem
// as it opens, `tell` when a save is refused for a version it has not said).
export function saveSettings(patch) {
  mkdirSync(HOME, { recursive: true });
  return withLock(SETTINGS, () => {
    const file = readSettingsFile();
    const now = loadSettings();
    const next = { ...now, ...(typeof patch === 'function' ? patch(now) : patch) };
    delete next.fromFolder;
    delete next.modeFrom;
    if (file.broken) {
      if (keepBroken()) { try { tell?.(settingsProblem()); } catch {} }
      return next;
    }
    if (existsSync(SETTINGS) && servicesOf(now) !== servicesOf(next)) keepCopy(SETTINGS, 'settings');
    writeWhole(SETTINGS, `${JSON.stringify(next, null, 2)}\n`);
    return next;
  });
}
const servicesOf = (s) => JSON.stringify([s.remote ?? null, s.remotes ?? null]);

// One service's set-up changed (its model, a model's context or own settings): `change` is given the file's copy,
// as another window may have saved since, and every other service stays as the file has it. The one in use for the
// next start (remote) follows when it is that service, or is `remote` when given (this window's pick).
export function saveService(source, change, { remote = null } = {}) {
  return saveSettings((now) => ({
    ...(remote ? { remote } : now.remote && sourceOf(now.remote) === source ? { remote: change(now.remote) } : {}),
    ...(now.remotes?.[source] ? { remotes: { ...now.remotes, [source]: change(now.remotes[source]) } } : {}),
  }));
}

// The service in use for the next start (remote), switched on or off: its set-up as the file has it now (an address
// or key saved in another window since stays), this window's model, and `use`. more: other settings saved with it.
export function saveUse(r, use, more = {}) {
  return saveSettings((now) => {
    const saved = now.remotes?.[sourceOf(r)] ?? {};
    return { ...more, remote: { ...r, ...saved, ...(r.model ? { model: r.model } : {}), use } };
  });
}

// A file written whole: a copy beside it, then moved over it in one step.
export function writeWhole(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

// A short lock beside a file, for a read and a write that must not cross another process's: taken with an
// exclusive create, given up by the code that holds it; one older than LOCK_STALE_MS was left by a process that
// ended and is taken over; after LOCK_WAIT_MS the save goes on without it rather than hang a window.
const LOCK_WAIT_MS = 1000;
const LOCK_STALE_MS = 5000;
const pause = new Int32Array(new SharedArrayBuffer(4));
export function withLock(file, fn) {
  const lock = `${file}.lock`;
  const until = Date.now() + LOCK_WAIT_MS;
  let held = false;
  for (;;) {
    try { closeSync(openSync(lock, 'wx')); held = true; break; } catch (e) {
      if (e.code !== 'EEXIST') break;
      try { if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) { unlinkSync(lock); continue; } } catch { continue; }
      if (Date.now() > until) break;
      Atomics.wait(pause, 0, 0, 5);
    }
  }
  try { return fn(); } finally { if (held) try { unlinkSync(lock); } catch {} }
}

// A copy of a file of yours before it changes (settings.json when your services change, profiles.json), in
// <home>/backups/<kind>/, the newest KEEP_COPIES kept. Answers the copy's path, or null.
export const KEEP_COPIES = 20;
export const backupsDir = (kind) => join(HOME, 'backups', kind);
let copies = 0;
export function keepCopy(file, kind, { keep = KEEP_COPIES } = {}) {
  try {
    const dir = backupsDir(kind);
    mkdirSync(dir, { recursive: true });
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${String(copies++).padStart(6, '0')}-${process.pid}.json`;
    copyFileSync(file, join(dir, name));
    const all = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - keep))) rmSync(join(dir, old), { force: true });
    return join(dir, name);
  } catch { return null; }
}
// The copies kept, the newest first: [{ file, at, data }] (one that cannot be read is left out).
export function readCopies(kind) {
  const dir = backupsDir(kind);
  let names = [];
  try { names = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse(); } catch { return []; }
  const out = [];
  for (const f of names) {
    try { out.push({ file: join(dir, f), at: statSync(join(dir, f)).mtimeMs, data: JSON.parse(readFileSync(join(dir, f), 'utf8')) }); } catch {}
  }
  return out;
}

const SESSIONS = join(HOME, 'sessions');
const slug = (cwd) => cwd.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(-100) || 'root';
export const slugOf = slug;
export const newSessionId = () => new Date().toISOString().replace(/[:.]/g, '-');
// Where a folder's conversations are saved.
export const sessionsDirOf = (cwd) => join(SESSIONS, slug(cwd));

// Written whole (a file beside it, renamed over it): it is saved while a reply works too (app-run.mjs stepSave), and a
// crash in the middle of a write must not leave half a conversation that /resume cannot read.
export function saveSession(cwd, id, data) {
  try {
    const dir = join(SESSIONS, slug(cwd));
    mkdirSync(dir, { recursive: true });
    writeWhole(join(dir, `${id}.json`), JSON.stringify({ ...data, cwd, id, updated: new Date().toISOString() }));
    lastSave = null;
  } catch (e) { lastSave = e?.message ?? String(e); throw e; }
}
// How the last save of a conversation in this process went: null when it worked (or none was tried), else why not.
// cli.jsx says it as the window ends, in place of "Saved." (the audit of 18 Nov 2026: a failed save said Saved).
let lastSave = null;
export const lastSessionSave = () => lastSave;
export const noteSessionSave = (why) => { lastSave = why ?? null; };

// What went wrong where nobody waited for it (cli.jsx: a promise that failed with no catch, which would end a Bun
// program and the window with it): a line in <home>/logs/app-errors.log, nothing on the screen.
export function logAppError(what, e) {
  try {
    mkdirSync(join(HOME, 'logs'), { recursive: true });
    appendFileSync(join(HOME, 'logs', 'app-errors.log'), `${new Date().toISOString()} ${what}: ${String(e?.stack ?? e?.message ?? e).slice(0, 4000)}\n`);
  } catch (e) { noted('store mkdirSync', e); /* nowhere to write it */ }
}

// A Mac by the name you gave it in settings.json's macNames ({ "server-1": "M2" }), else its own name.
export function macName(host, names) {
  if (!host) return null;
  let n = names;
  if (n === undefined) { try { n = readSettingsFile().data?.macNames; } catch { n = null; } }
  return String(n?.[host] ?? host);
}

// What your other Mac has open in a window now (conv-sync.mjs noteTheirOpen, written by the door): id → its name there.
function openThere() {
  const out = new Map();
  try {
    for (const [host, o] of Object.entries(JSON.parse(readFileSync(join(HOME, 'shared', 'open.json'), 'utf8')))) {
      if (Date.now() - (o?.at ?? 0) < 90_000) for (const id of o.ids ?? []) out.set(id, host);
    }
  } catch {}
  return out;
}

export function listSessions(cwd) {
  const dir = join(SESSIONS, slug(cwd));
  if (!existsSync(dir)) return [];
  let names = null;
  try { names = readSettingsFile().data?.macNames ?? null; } catch {}
  const there = openThere();
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    try {
      const s = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      // mac: the Mac it was last worked on, when that is your other Mac (a copy, conv-sync.mjs); openOn: a window there
      // has it open now.
      return { id: s.id, title: s.title ?? '(untitled)', updated: s.updated, turns: (s.messages ?? []).filter((m) => m.role === 'user').length, ...(s.movedTo ? { movedTo: s.movedTo } : {}), ...(s.mac ? { mac: macName(s.mac, names) } : {}), ...(there.has(s.id) ? { openOn: { mac: macName(there.get(s.id), names), host: there.get(s.id) } } : {}) };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.updated.localeCompare(a.updated));
}

// The archived conversations' folder, inside the folder's session dir (listSessions only reads .json
// files from that dir, so an archive/ folder is never in the active list).
export const archiveDirOf = (cwd) => join(SESSIONS, slug(cwd), 'archive');

// Archive a conversation: its file moves into archive/, so it leaves the active list but is kept for
// /archived to bring it back. Returns true when it moved, false when there was nothing to archive.
export function archiveSession(cwd, id) {
  try {
    const file = join(SESSIONS, slug(cwd), `${id}.json`);
    if (!existsSync(file)) return false;
    mkdirSync(archiveDirOf(cwd), { recursive: true });
    renameSync(file, join(archiveDirOf(cwd), `${id}.json`));
    return true;
  } catch { return false; }
}

// Restore an archived conversation: its file moves back into the active list. True when it did.
export function restoreSession(cwd, id) {
  try {
    const file = join(archiveDirOf(cwd), `${id}.json`);
    if (!existsSync(file)) return false;
    renameSync(file, join(SESSIONS, slug(cwd), `${id}.json`));
    return true;
  } catch { return false; }
}

// Delete a conversation: its file is removed, whether it is in the active list or archived. True when it was there.
export function deleteSession(cwd, id) {
  try {
    const file = join(SESSIONS, slug(cwd), `${id}.json`);
    if (existsSync(file)) { unlinkSync(file); return true; }
    const archived = join(archiveDirOf(cwd), `${id}.json`);
    if (existsSync(archived)) { unlinkSync(archived); return true; }
    return false;
  } catch { return false; }
}

// The archived conversations of a folder, the newest first (the same rows as listSessions).
export function listArchivedSessions(cwd) {
  const dir = archiveDirOf(cwd);
  if (!existsSync(dir)) return [];
  let names = null;
  try { names = readSettingsFile().data?.macNames ?? null; } catch {}
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
    try {
      const s = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      return { id: s.id, title: s.title ?? '(untitled)', updated: s.updated, turns: (s.messages ?? []).filter((m) => m.role === 'user').length, ...(s.mac ? { mac: macName(s.mac, names) } : {}) };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.updated.localeCompare(a.updated));
}

// The folders conversations were had in, the latest first: [{ folder, title, updated, convs }],
// for another Mac's "New session in" rows (door.mjs). A throwaway folder (a test's project under
// the temp folders) is left out, and so is one that is gone.
// It is asked for on every list a door answers, so it reads little: a throwaway run is told by
// its folder's name where that shows, at most `look` of the latest are opened, and of each only
// its first and last bytes (saveSession writes the title first and the folder last), never the
// whole conversation. exists: how a folder is checked; null leaves the check to the caller (the
// door checks with a time limit: a folder macOS guards, or on a drive that went away, can keep a
// plain check waiting, and the door must never wait).
const THROWAWAY = [tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];
const THROWAWAY_NAME = /^(private-)?(var-folders|tmp)-/;
const str = (x) => { try { return JSON.parse(`"${x}"`); } catch { return x; } };
function ends(file, n = 4096) {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const head = Buffer.alloc(Math.min(n, size));
    const tail = Buffer.alloc(Math.min(n, size));
    readSync(fd, head, 0, head.length, 0);
    readSync(fd, tail, 0, tail.length, size - tail.length);
    return { head: head.toString('utf8'), tail: tail.toString('utf8') };
  } finally { closeSync(fd); }
}
export function recentFolders({ dir = SESSIONS, max = 6, look = 200, exists = (f) => statSync(f).isDirectory() } = {}) {
  let slugs = [];
  try { slugs = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !THROWAWAY_NAME.test(d.name)).map((d) => d.name); } catch { return []; }
  const latest = [];
  for (const s of slugs) {
    let best = null;
    let convs = 0;
    try {
      for (const f of readdirSync(join(dir, s))) {
        if (!f.endsWith('.json')) continue;
        convs++;
        const at = statSync(join(dir, s, f)).mtimeMs;
        if (!best || at > best.at) best = { file: join(dir, s, f), at };
      }
    } catch { continue; }
    if (best) latest.push({ ...best, convs });
  }
  latest.sort((a, b) => b.at - a.at);
  const out = [];
  for (const l of latest.slice(0, look)) {
    if (out.length >= max) break;
    try {
      const { head, tail } = ends(l.file);
      const m = /"cwd":"((?:[^"\\]|\\.)*)","id":"(?:[^"\\]|\\.)*","updated":"([^"]*)"\}\s*$/.exec(tail);
      if (!m) continue;
      const cwd = str(m[1]);
      if (!cwd || THROWAWAY.some((t) => cwd === t || cwd.startsWith(`${t}/`))) continue;
      if (out.some((o) => o.folder === cwd)) continue;
      if (exists && !exists(cwd)) continue;
      const t = /^\{"title":"((?:[^"\\]|\\.)*)"/.exec(head);
      out.push({ folder: cwd, title: t ? str(t[1]) : '', updated: m[2] || new Date(l.at).toISOString(), convs: l.convs });
    } catch {}
  }
  return out;
}

export function loadSession(cwd, id) {
  return JSON.parse(readFileSync(join(SESSIONS, slug(cwd), `${id}.json`), 'utf8'));
}
// A conversation by its id in whichever folder it was saved under (9 Oct 2026: a window moved to another
// folder by "Work in …? → Yes" saves there, and a restart that started where coding was typed looked only
// there). The session, or null.
export function findSession(id) {
  if (!/^[\w.-]+$/.test(String(id ?? ''))) return null;
  try {
    for (const d of readdirSync(SESSIONS)) {
      const f = join(SESSIONS, d, `${id}.json`);
      if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'));
    }
  } catch {}
  return null;
}

const HISTORY = join(HOME, 'history.jsonl');
export function loadHistory(cwd, max = 200) {
  try {
    return readFileSync(HISTORY, 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((h) => h && h.cwd === cwd).map((h) => h.text).slice(-max);
  } catch { return []; }
}
export function addHistory(cwd, text) {
  mkdirSync(HOME, { recursive: true });
  appendFileSync(HISTORY, `${JSON.stringify({ cwd, text, at: new Date().toISOString() })}\n`);
}
