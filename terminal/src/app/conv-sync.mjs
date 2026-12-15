// Your Macs share their conversations (12 Dec 2026, the owner: "make it so the 2 agentic coders share conversations, so i
// can resume on one if i need to"; their picks: one shared library, Ask first before taking over one that is open on the
// other Mac, every folder matched by name, shown on the start page and in the window's lists). Each Mac keeps every
// conversation. Its door (door.mjs) asks the other Mac's door for what is new every SYNC_MS, and at once when that Mac
// says it saved (a poke), and keeps a copy here. A copy carries `mac`: the Mac it was last worked on, as this Mac names
// it; a save here writes the conversation without it (store.mjs saveSession), so the tag always says where a
// conversation was last worked on, and only a Mac's own conversations are offered to the other.
//
// Nothing is deleted. A conversation both Macs changed while apart is kept twice: theirs beside ours, its title saying
// whose it is. Two Macs' clocks are never compared: `got` (state.json) is the other Mac's time of the copy kept here,
// and `base` (sent with each of theirs) is their `got` for ours: our time of the copy they kept.
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, appendFileSync, unlinkSync, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { HOME } from '../../../models/index.mjs';
import { slugOf, writeWhole } from './store.mjs';
import { tilde, untilde, typedIn, MOVE_MAX } from './conv-move.mjs';
import { noted } from '../quiet.mjs';

export const SYNC_MS = 20_000;
// What one answer of the other Mac's door may carry (its frames stop at 8 MB).
export const BATCH = 6 * 1024 * 1024;
// The other Mac's open windows, as last heard, count this long.
export const OPEN_FRESH_MS = 90_000;

const okId = (id) => /^[\w.-]{1,80}$/.test(String(id ?? ''));
const sessionsOf = (home) => join(home, 'sessions');
const fileIn = (home, name) => join(home, 'shared', name);
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { mkdirSync(dirname(f), { recursive: true }); writeWhole(f, JSON.stringify(v)); };

// A test's project or a scratch copy is never shared.
const TEMP = ['/tmp/', '/private/tmp/', '/var/folders/', '/private/var/folders/'];
export const throwaway = (cwd) => { const c = String(cwd ?? ''); return !c || c.startsWith(tmpdir()) || TEMP.some((t) => c.startsWith(t)); };

// A conversation file's end, where its folder, id and time are written last (and a copy's Mac, and a move's mark, just
// before): read from its last 4 KB, never the whole file.
const TAIL = /(?:"movedTo":(\{[^{}]*\}),)?(?:"mac":"((?:[^"\\]|\\.)*)",)?"cwd":"((?:[^"\\]|\\.)*)","id":"((?:[^"\\]|\\.)*)","updated":"([^"]*)"\}\s*$/;
function entryOf(file, size) {
  try {
    const fd = openSync(file, 'r');
    let tail;
    try { const b = Buffer.alloc(Math.min(4096, size)); readSync(fd, b, 0, b.length, size - b.length); tail = b.toString('utf8'); } finally { closeSync(fd); }
    const m = TAIL.exec(tail);
    if (!m) return null;
    const un = (s) => JSON.parse(`"${s}"`);
    return { id: un(m[4]), cwd: un(m[3]), updated: m[5], mac: m[2] ? un(m[2]) : null, moved: Boolean(m[1]), size };
  } catch { return null; }
}

// Every conversation here: { id, cwd, updated, mac, moved, size, file }. A file is read again only when it changed.
const seen = new Map();
export function indexHere({ home = HOME } = {}) {
  const dir = sessionsOf(home);
  const out = [];
  let slugs = [];
  try { slugs = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return out; }
  for (const sl of slugs) {
    let names = [];
    try { names = readdirSync(join(dir, sl)).filter((f) => f.endsWith('.json')); } catch { continue; }
    for (const f of names) {
      const file = join(dir, sl, f);
      let st;
      try { st = statSync(file); } catch { continue; }
      let e = seen.get(file);
      if (!e || e.at !== st.mtimeMs || e.size !== st.size) { e = { at: st.mtimeMs, size: st.size, entry: entryOf(file, st.size) }; seen.set(file, e); }
      if (e.entry) out.push({ ...e.entry, file });
    }
  }
  return out;
}

// What this Mac offers the other: its own conversations (not a copy, not moved away, not too big, not a throwaway's),
// each with its folder said with ~ and `base`: the other Mac's time of its conversation we last kept a copy of (so it
// can tell we went on from its latest, and take ours, from both having gone on).
export function ownIndex({ home = HOME, skip = throwaway } = {}) {
  const state = readJson(fileIn(home, 'state.json'), {});
  return indexHere({ home }).filter((e) => !e.mac && !e.moved && e.size <= MOVE_MAX && !skip(e.cwd))
    .map((e) => ({ id: e.id, folder: tilde(e.cwd), updated: e.updated, size: e.size, base: state[e.id]?.got ?? null }));
}

// Which of the other Mac's conversations to ask for, and how each is kept: new · copy (over our copy) · clash (both
// went on: read whole before deciding, kept twice only when neither holds the other's messages).
export function wanted(theirs, { home = HOME } = {}) {
  const mine = new Map(indexHere({ home }).map((e) => [e.id, e]));
  const state = readJson(fileIn(home, 'state.json'), {});
  const out = [];
  for (const r of theirs ?? []) {
    if (!okId(r?.id) || typeof r.updated !== 'string') continue;
    const l = mine.get(r.id), s = state[r.id] ?? {};
    if (s.got && r.updated <= s.got) continue; // nothing new from them since the copy we kept
    if (!l) { out.push({ id: r.id, how: 'new', size: r.size ?? 0 }); continue; }
    if (l.mac || l.moved) { out.push({ id: r.id, how: 'copy', size: r.size ?? 0 }); continue; }
    // Ours, and they have something newer: they went on from our latest (base) → theirs; else both went on.
    if (r.base && r.base >= l.updated) out.push({ id: r.id, how: 'copy', size: r.size ?? 0 });
    else if (r.updated !== l.updated) out.push({ id: r.id, how: 'clash', size: r.size ?? 0 });
  }
  return out;
}

// The asked-for conversations whole, for the door's answer: their folders with ~, their typed lines, at most BATCH.
export function sessionsFor(ids, { home = HOME } = {}) {
  const byId = new Map(indexHere({ home }).map((e) => [e.id, e]));
  const out = [];
  let size = 0;
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 400)) {
    const e = byId.get(id);
    if (!e || e.size > MOVE_MAX || (out.length && size + e.size > BATCH)) continue;
    let s;
    try { s = JSON.parse(readFileSync(e.file, 'utf8')); } catch { continue; }
    if (!Array.isArray(s.messages)) continue;
    size += e.size;
    out.push({ session: { ...s, cwd: tilde(s.cwd ?? homedir()) }, typed: typedIn(s, { file: join(home, 'history.jsonl') }) });
  }
  return out;
}

// Which folder here is the other Mac's folder (said with ~): the very same path when it is here; else a folder of the
// same name that has conversations here, or one of the usual places (~/x, ~/Desktop/x, ~/Desktop/*/x, ~/Documents/x);
// else the same path, made when it is first opened. Kept, so a folder is always the same one.
export function folderFor(theirs, { home = HOME } = {}) {
  const t = String(theirs ?? '~');
  const map = readJson(fileIn(home, 'folders.json'), {});
  if (map[t]) return map[t];
  const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
  const exact = untilde(t);
  let local = isDir(exact) ? exact : null;
  if (!local && t !== '~') {
    const name = basename(t);
    local = [...new Set(indexHere({ home }).map((e) => e.cwd))].find((c) => c !== homedir() && basename(c) === name && isDir(c)) ?? null;
    if (!local) {
      const h = homedir();
      const tries = [join(h, name), join(h, 'Desktop', name), join(h, 'Documents', name)];
      for (const top of ['Desktop', 'Documents']) { try { for (const d of readdirSync(join(h, top), { withFileTypes: true })) if (d.isDirectory() && !d.name.startsWith('.')) tries.push(join(h, top, d.name, name)); } catch {} }
      local = tries.find(isDir) ?? null;
    }
  }
  local ??= exact;
  writeJson(fileIn(home, 'folders.json'), { ...map, [t]: local });
  return local;
}

// One of the other Mac's conversations kept here as a copy (`how` from wanted). Its folder made this Mac's, `mac` the
// Mac it came from, its typed lines added to ↑ once. A clash compares the messages first: one that holds the other's
// as its start is the same conversation gone further (the longer is kept); only two that went different ways are kept
// twice. What happened: 'kept' · 'same' (ours already holds theirs) · 'both' (kept beside ours).
export function keepCopy({ session, typed = [] }, host, how = 'new', { home = HOME, names = null } = {}) {
  if (!session || !okId(session.id) || !Array.isArray(session.messages)) throw new Error('the other Mac sent no conversation');
  const { movedTo, movedFrom, mac, cwd, id, updated, ...body } = session;
  const here = indexHere({ home }).find((e) => e.id === id);
  let asId = id, title = body.title;
  if (how === 'clash' && here && !here.mac) {
    let ours = null;
    try { ours = JSON.parse(readFileSync(here.file, 'utf8')); } catch {}
    const key = (m) => JSON.stringify([m?.role, m?.content]);
    const starts = (a, b) => a.length <= b.length && a.every((m, i) => i === 0 || key(m) === key(b[i]));
    const om = ours?.messages ?? [];
    if (starts(session.messages, om)) { remember(home, id, { got: updated }); return 'same'; }
    if (!starts(om, session.messages)) {
      asId = `${id}.${String(host).replace(/[^\w-]/g, '').slice(0, 30) || 'mac'}`;
      title = `${body.title ?? '(untitled)'} (${names?.[host] ?? host}'s version)`;
    }
  }
  const where = asId === id ? here : indexHere({ home }).find((e) => e.id === asId);
  const folder = where?.cwd ?? folderFor(cwd, { home });
  const file = where?.file ?? join(sessionsOf(home), slugOf(folder), `${asId}.json`);
  mkdirSync(dirname(file), { recursive: true });
  // The folder, the id and the time stay last, where the lists read them; the Mac just before.
  writeWhole(file, JSON.stringify({ ...body, title, mac: String(host), cwd: folder, id: asId, updated }));
  remember(home, id, { got: updated, ...(asId !== id ? { clash: asId } : {}) });
  addTyped(typed, folder, home);
  return asId === id ? 'kept' : 'both';
}
function remember(home, id, part) {
  const f = fileIn(home, 'state.json');
  const state = readJson(f, {});
  state[id] = { ...(state[id] ?? {}), ...part };
  writeJson(f, state);
}
function addTyped(typed, folder, home) {
  const file = join(home, 'history.jsonl');
  const lines = (typed ?? []).filter((t) => typeof t?.text === 'string' && t.text);
  if (!lines.length) return;
  let have = '';
  try { have = readFileSync(file, 'utf8'); } catch {}
  const known = new Set(have.split('\n').filter(Boolean).map((l) => { try { const h = JSON.parse(l); return `${h.at}\0${h.text}`; } catch { return ''; } }));
  const add = lines.filter((t) => !known.has(`${t.at}\0${t.text}`)).map((t) => `${JSON.stringify({ cwd: folder, text: t.text, at: t.at })}\n`).join('');
  if (add) { try { mkdirSync(home, { recursive: true }); appendFileSync(file, add); } catch (e) { noted('conv-sync mkdirSync', e); } }
}

// ── Open windows ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Each window says which conversation it has open (<home>/open/<pid>.json); the door tells the other Mac, which marks
// it "open on M2" and asks first before taking it over.
const openDir = (home) => join(home, 'open');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export function noteOpen(id, { home = HOME, pid = process.pid } = {}) {
  const f = join(openDir(home), `${pid}.json`);
  try {
    if (!id) { if (existsSync(f)) unlinkSync(f); return; }
    if (readJson(f, null)?.id === id) return;
    writeJson(f, { id, at: new Date().toISOString() });
  } catch {}
}
export function openHere({ home = HOME } = {}) {
  const ids = [];
  let names = [];
  try { names = readdirSync(openDir(home)).filter((f) => /^\d+\.json$/.test(f)); } catch { return ids; }
  for (const f of names) {
    const pid = Number(f.slice(0, -5));
    if (!alive(pid)) { try { unlinkSync(join(openDir(home), f)); } catch {} continue; }
    const id = readJson(join(openDir(home), f), null)?.id;
    if (okId(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
// What the other Macs said is open there, kept for the lists (store.mjs listSessions).
export function noteTheirOpen(host, ids, { home = HOME, now = Date.now() } = {}) {
  const f = fileIn(home, 'open.json');
  writeJson(f, { ...readJson(f, {}), [host]: { ids: (Array.isArray(ids) ? ids : []).filter(okId).slice(0, 50), at: now } });
}
// The Mac (by its name here) that has this conversation open in a window now, or null.
export function openOn(id, { home = HOME, now = Date.now() } = {}) {
  for (const [host, o] of Object.entries(readJson(fileIn(home, 'open.json'), {}))) if (now - (o?.at ?? 0) < OPEN_FRESH_MS && o.ids?.includes(id)) return host;
  return null;
}
export const theirOpen = ({ home = HOME, now = Date.now() } = {}) => Object.fromEntries(Object.entries(readJson(fileIn(home, 'open.json'), {})).filter(([, o]) => now - (o?.at ?? 0) < OPEN_FRESH_MS).map(([h, o]) => [h, o.ids ?? []]));

// Taken over by the other Mac: the door leaves a mark for the window that has it open, which stops saving it and says
// where it went (app-shared.mjs). The mark is the window's to take away.
export const letGoFile = (id, home = HOME) => join(openDir(home), `letgo-${id}.json`);
export function markLetGo(id, to, { home = HOME } = {}) { if (okId(id)) writeJson(letGoFile(id, home), { to: String(to || 'your other Mac'), at: new Date().toISOString() }); }
export function takeLetGo(id, { home = HOME } = {}) {
  if (!okId(id)) return null;
  const f = letGoFile(id, home);
  const m = readJson(f, null);
  if (m) { try { unlinkSync(f); } catch {} }
  return m;
}

// How the sharing went with each Mac, for the window's line ("Shared with M2 · up to date").
export const syncStatus = ({ home = HOME } = {}) => readJson(fileIn(home, 'status.json'), {});
export function noteStatus(host, part, { home = HOME } = {}) {
  const f = fileIn(home, 'status.json');
  const all = readJson(f, {});
  writeJson(f, { ...all, [host]: { ...(all[host] ?? {}), ...part, at: Date.now() } });
}
