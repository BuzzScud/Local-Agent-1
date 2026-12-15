// Conversations had on your other Mac, in /resume here, like Claude Code's /resume and /teleport (9 Dec 2026, the
// owner: "can the agentic coder from the m2 and m4 be connected for history?" → "do it like claude code"). Each Mac
// keeps its own conversations (store.mjs); nothing is synced in the background. /resume asks the other Mac's door
// for the conversations of the same folder, and picking one MOVES it here: the door sends it whole with the lines
// typed in it, this Mac saves it under its own folder, and that Mac marks its copy "moved to <this Mac>".
//
// The same folder on two Macs: the homes differ (/Users/christiantavarez, /Users/server1), so a folder is said with
// ~ for the home; one at another place under the same name (~/Desktop/PROJECTS/agentic-coder here,
// ~/Desktop/agentic-coder there) counts when no folder there has the very same path. The home folder only ever
// matches itself.
import { existsSync, readFileSync, readdirSync, statSync, appendFileSync, mkdirSync, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { HOME } from '../../../models/index.mjs';
import { sessionsDirOf, writeWhole } from './store.mjs';
import { noted } from '../quiet.mjs';

// A conversation's whole file can be big; the door's frames stop at 8 MB (sessions.mjs), with room for the rest.
export const MOVE_MAX = 7 * 1024 * 1024;
// How many of a folder's conversations the other Mac is shown, the newest first.
const LIST_MAX = 60;

export const tilde = (p, home = homedir()) => (p === home ? '~' : String(p).startsWith(`${home}/`) ? `~${String(p).slice(home.length)}` : String(p));
export const untilde = (p, home = homedir()) => resolve(home, p === '~' ? '.' : String(p).startsWith('~/') ? String(p).slice(2) : String(p));
const okId = (id) => /^[\w.-]{1,80}$/.test(String(id ?? ''));

// Every folder conversations were had in here: each folder's newest file read at its end only, where saveSession
// writes the folder, the id and the time last (store.mjs recentFolders reads the same way, but leaves out the temp
// folders, and so would hide a test's).
export function foldersHere(dir = join(HOME, 'sessions')) {
  const out = [];
  let slugs = [];
  try { slugs = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return out; }
  for (const sl of slugs) {
    let best = null;
    try { for (const f of readdirSync(join(dir, sl))) if (f.endsWith('.json')) { const at = statSync(join(dir, sl, f)).mtimeMs; if (!best || at > best.at) best = { file: join(dir, sl, f), at }; } } catch { continue; }
    if (!best) continue;
    try {
      const fd = openSync(best.file, 'r');
      let tail;
      try { const size = fstatSync(fd).size; const b = Buffer.alloc(Math.min(4096, size)); readSync(fd, b, 0, b.length, size - b.length); tail = b.toString('utf8'); } finally { closeSync(fd); }
      const m = /"cwd":"((?:[^"\\]|\\.)*)","id":"(?:[^"\\]|\\.)*","updated":"[^"]*"\}\s*$/.exec(tail);
      if (m) { const cwd = JSON.parse(`"${m[1]}"`); if (cwd && !out.includes(cwd)) out.push(cwd); }
    } catch {}
  }
  return out;
}

// The folders here that hold the conversations of `folder` as the other Mac says it (with ~): the very same path
// first; else, for a folder away from home, those with the same last name.
export function matchingFolders(folder, { dir = join(HOME, 'sessions'), home = homedir() } = {}) {
  const want = String(folder ?? '').trim();
  if (!want) return [];
  const all = foldersHere(dir);
  const same = all.filter((f) => tilde(f, home) === want);
  if (same.length || want === '~') return same;
  const name = basename(want);
  return name ? all.filter((f) => f !== home && basename(f) === name) : [];
}

// The conversations of one folder here, the newest first, as the other Mac's /resume shows them. Moved ones are
// left out (they live on the Mac they went to now).
export function convsOf(folder, { max = LIST_MAX } = {}) {
  const dir = sessionsDirOf(folder);
  let files = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ f, at: statSync(join(dir, f)).mtimeMs })); } catch { return []; }
  files.sort((a, b) => b.at - a.at);
  const out = [];
  for (const { f } of files) {
    if (out.length >= max) break;
    try {
      const s = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      if (s.movedTo || !Array.isArray(s.messages)) continue;
      out.push({ id: s.id, title: s.title ?? '(untitled)', updated: s.updated, turns: s.messages.filter((m) => m.role === 'user').length, folder: tilde(folder) });
    } catch {}
  }
  return out;
}

// The door's answer to op 'convs': this Mac's conversations of the folder the other Mac named.
export function convsHere(folder, opts = {}) {
  const out = [];
  for (const f of matchingFolders(folder, opts)) for (const c of convsOf(f, opts)) if (!out.some((o) => o.id === c.id)) out.push(c);
  return out.sort((a, b) => String(b.updated).localeCompare(String(a.updated))).slice(0, opts.max ?? LIST_MAX);
}

// When a conversation began: its id is the time it was started (store.mjs newSessionId).
const begun = (id) => { const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/.exec(String(id)); return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : NaN; };

// The lines typed in a conversation (history.jsonl: its folder, from its start to its last save), for ↑ on the Mac it goes to.
export function typedIn(s, { file = join(HOME, 'history.jsonl') } = {}) {
  const from = begun(s.id);
  const to = Date.parse(s.updated ?? '') + 60_000;
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [];
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch { return []; }
  const out = [];
  for (const l of text.split('\n')) {
    if (!l) continue;
    try {
      const h = JSON.parse(l);
      const at = Date.parse(h.at);
      if (h.cwd === s.cwd && at >= from - 1000 && at <= to) out.push({ text: h.text, at: h.at });
    } catch {}
  }
  return out.slice(-500);
}

// Where a conversation is kept here, by its id, in whichever folder (null: none).
function fileOf(id, dir = join(HOME, 'sessions')) {
  try { for (const d of readdirSync(dir)) { const f = join(dir, d, `${id}.json`); if (existsSync(f)) return f; } } catch {}
  return null;
}

// The door's answer to op 'take': the conversation, whole, with its typed lines; its copy here is marked moved to
// `to` (the Mac that took it), so this Mac's /resume says where it went. { session, typed } or { why }.
export function takeHere(id, to, { dir = join(HOME, 'sessions'), history } = {}) {
  if (!okId(id)) return { why: 'no such conversation' };
  const file = fileOf(id, dir);
  if (!file) return { why: 'That conversation is not on this Mac any more.' };
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch (e) { return { why: `could not read it: ${e.message}` }; }
  if (raw.length > MOVE_MAX) return { why: `It is too big to move (${Math.round(raw.length / 1048576)} MB; at most ${MOVE_MAX / 1048576} MB).` };
  let s;
  try { s = JSON.parse(raw); } catch { return { why: 'Its file there is broken.' }; }
  if (s.movedTo) return { why: `It already moved to ${s.movedTo.mac}.` };
  const typed = typedIn(s, history ? { file: history } : {});
  const session = { ...s, cwd: tilde(s.cwd ?? homedir()) };
  // The folder, the id and the time stay last in the file, where the folder lists read them.
  const { cwd, id: sid, updated, ...body } = s;
  try { writeWhole(file, JSON.stringify({ ...body, movedTo: { mac: String(to || 'another Mac').slice(0, 64), at: new Date().toISOString() }, cwd, id: sid, updated })); } catch (e) { return { why: `could not mark it moved there: ${e.message}` }; }
  return { session, typed };
}

// A moved conversation saved here, in `folder` (the one /resume was opened in): its folder made this Mac's, its
// "moved" mark gone (it may be coming back), and its typed lines added to ↑ here. The id it is opened by.
export function keepHere({ session, typed = [] }, folder, { from = '', history = join(HOME, 'history.jsonl') } = {}) {
  if (!session || !okId(session.id) || !Array.isArray(session.messages)) throw new Error('the other Mac sent no conversation');
  const { movedTo, movedFrom, cwd, id, updated, ...body } = session;
  const dir = sessionsDirOf(folder);
  mkdirSync(dir, { recursive: true });
  writeWhole(join(dir, `${id}.json`), JSON.stringify({ ...body, movedFrom: { mac: from, at: new Date().toISOString() }, cwd: folder, id, updated: updated ?? new Date().toISOString() }));
  const lines = typed.filter((t) => typeof t?.text === 'string').map((t) => `${JSON.stringify({ cwd: folder, text: t.text, at: t.at })}\n`).join('');
  if (lines) { try { appendFileSync(history, lines); } catch (e) { noted('conv-move appendFileSync', e); } }
  return session.id;
}

// The /resume rows: this Mac's conversations, then each other Mac's (marked with its name), newest first within
// each. A key "mac:<host>:<id>" is one to move here.
export function resumeRows(local, others = []) {
  const when = (u) => { const d = new Date(u); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(); };
  const n = (t) => `${t} prompt${t === 1 ? '' : 's'}`;
  const rows = local.map((s) => ({ key: s.id, label: s.title, desc: s.movedTo ? `moved to ${s.movedTo.mac} · ${when(s.updated)} · ${n(s.turns)} (this Mac's older copy)` : `${when(s.updated)} · ${n(s.turns)}` }));
  const seen = new Set(local.filter((s) => !s.movedTo).map((s) => s.id));
  for (const o of others) for (const c of o.convs ?? []) {
    if (seen.has(c.id)) continue;
    rows.push({ key: `mac:${o.host}:${c.id}`, label: c.title, desc: `on ${o.host} · ${when(c.updated)} · ${n(c.turns)} · enter moves it here` });
  }
  return rows;
}
export const macKey = (key) => { const m = /^mac:([^:]+):(.+)$/.exec(String(key)); return m ? { host: m[1], id: m[2] } : null; };
