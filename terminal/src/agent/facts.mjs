// Agentic Coder's memory, as facts: one small file per fact, a short index that is
// read at every start, a folder for retired facts and a log of every change.
//   <project>/.agentic/memory/  what holds for this project
//   ~/.agentic/memory/          what holds for you, in every project
//     index.md      one line per fact (rebuilt after every change)
//     facts/*.md    the facts
//     retired/*.md  facts taken out of use, with the reason; nothing is deleted
//     log.jsonl     one line per change, so the last save can be undone
// A fact is plain text you can edit: a few "name: value" lines, an empty
// line, then the fact.
import { writeWhole } from './write-whole.mjs';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, renameSync, appendFileSync, statSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { memoryFile } from './memory.mjs';
import { noted } from '../quiet.mjs';

// you: how the user likes to work · project: where things are, commands that
// work · worked / failed: what a check proved · mistake: what Agentic Coder did
// wrong and what to do instead · recipe: the steps of a job done before.
export const KINDS = ['you', 'project', 'worked', 'failed', 'mistake', 'recipe'];
const ABOUT_YOU = new Set(['you']);
export const RETIRE_AT = -3; // trust this low takes a fact out of use
export const UNUSED_DAYS = 30; // never recalled on this many days the memory was in use (not calendar days): retired
export const NEWS_DAYS = 7; // a dated news fact this long after it was saved: retired, used or not
export const BIG_TIDY = 3; // a daily tidy that would take more than this out, and more than a quarter of a folder, asks first
const DAYS_KEPT = 400; // the days of use a folder's state.json keeps
const INDEX_LINES = 40;
const LINE_CHARS = 90;

// The two rules the user gave on 26 Sep 2026: they hold everywhere, from the
// first start, and are read in full at every start (always).
export const FIRST_FACTS = [
  { kind: 'you', always: true, from: 'what you asked for on 26 Sep 2026', text: 'When you are stuck, ask the user what to do instead of guessing or stopping.' },
  { kind: 'you', always: true, from: 'what you asked for on 26 Sep 2026', text: 'Before you change anything, say in one plain, simple sentence what you are going to do.' },
];

// Where the memory lives for a folder. In the home folder there is no
// project, only what holds for you.
// AGENTIC_MEMORY names another folder for what holds for you; with
// AGENTIC_HOME set (a test's own home for Agentic Coder's files) it is kept in
// there, so a test never reads or writes the real one.
export function youDir(home = homedir()) {
  const other = process.env.AGENTIC_MEMORY || (process.env.AGENTIC_HOME ? join(process.env.AGENTIC_HOME, 'memory-about-you') : null);
  return (home === homedir() && other) || join(home, '.agentic', 'memory');
}
export function memoryDirs(cwd, home = homedir()) {
  const you = youDir(home);
  const notes = memoryFile(cwd, home);
  const project = resolve(dirname(dirname(notes))) === resolve(home) ? null : join(dirname(notes), 'memory');
  return { you, project };
}
export const dirFor = (dirs, kind) => (ABOUT_YOU.has(kind) || !dirs.project ? dirs.you : dirs.project);

const day = (d = new Date()) => (typeof d === 'string' ? d : d.toISOString()).slice(0, 10);
// A fact's words for comparing two facts, in any language (18 Nov 2026, the audit: only a-z and 0-9 were kept, so
// every Chinese, Japanese or Arabic fact became the same empty key, a new one was refused as "saved already" and the
// tidy merged unrelated ones). Shared with lessons, agent-memory, recall and autosave.
export const normText = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const norm = normText;
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// A key, a token or a password is never saved.
const SECRETS = [
  /\b(api[_-]?key|secret|passw(or)?d|passphrase|token|bearer)\b\s*(is|[:=])\s*\S{6,}/i,
  /\b(ghp_|gho_|github_pat_|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{12,}|xox[abprs]-|AIza[0-9A-Za-z_-]{20,})/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[A-Fa-f0-9]{40,}\b/,
  /\b[A-Za-z0-9+/]{48,}={0,2}(?![A-Za-z0-9+/])/,
];
export const looksSecret = (text) => SECRETS.some((re) => re.test(String(text)));

// A note that only says what happened ("Created notes.html on the Desktop…")
// rather than how to work. Sent along, it told the model a page it was asked
// for already existed (28 Sep: it came with a profile card and a weather
// widget request), so it never goes into a prompt: not with a request
// (recall.mjs), not in the memory's short lines (memoryNotes), and the screen says so.
const DID = /^(?:created|made|wrote|added|fixed|built|ran|updated|deleted|removed|moved|saved|changed|renamed|installed|opened|started|finished|generated|implemented)\b/i;
const HOW = /\b(?:always|never|should|must|use|prefer|avoid|when|before|after|instead|do not|don'?t|make sure|ask)\b/i;
export const looksLikeEvent = (text) => DID.test(String(text).trim()) && !HOW.test(text);
// News: a fact that opens with its date ("On 9 Oct 2026 main was pushed as 83b8729…", "As of
// 9 Oct 2026, …"). It is true the day it is saved and soon out of date, yet with Claude every fact
// comes with each request, so it kept counting as used and never reached UNUSED_DAYS (9 Oct 2026).
const NEWS = /\b(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\d{4}-\d{2}-\d{2}\b)/i;
export const looksLikeNews = (text) => NEWS.test(String(text).trim().slice(0, 30));

export function parseFact(raw, id) {
  const [head, ...rest] = String(raw).replace(/\r/g, '').split(/\n\s*\n/);
  const f = { id, kind: 'project', text: '', saved: null, from: '', used: 0, last: null, trust: 0, passed: 0, failed: 0, always: false, pinned: false, steps: [] };
  let body = rest.join('\n\n');
  const lines = head.split('\n');
  // A file with no "name: value" lines at the top is all fact.
  if (!lines.every((l) => /^[a-z]+:\s/.test(l) || !l.trim())) { body = String(raw); lines.length = 0; }
  for (const l of lines) {
    const m = /^([a-z]+):\s*(.*)$/.exec(l);
    if (!m) continue;
    const [, k, v] = m;
    if (k === 'kind' && KINDS.includes(v.trim())) f.kind = v.trim();
    else if (k === 'saved') f.saved = v.trim().slice(0, 10);
    else if (k === 'from') f.from = v.trim();
    else if (k === 'used') { f.used = Number(/\d+/.exec(v)?.[0] ?? 0); f.last = /last (\d{4}-\d{2}-\d{2})/.exec(v)?.[1] ?? null; }
    else if (k === 'trust') { f.trust = Number(/-?\d+/.exec(v)?.[0] ?? 0); f.passed = Number(/(\d+) passed/.exec(v)?.[1] ?? 0); f.failed = Number(/(\d+) failed/.exec(v)?.[1] ?? 0); }
    else if (k === 'always') f.always = /^y/i.test(v.trim());
    else if (k === 'pinned') f.pinned = /^y/i.test(v.trim());
    else if (k === 'retired') f.retired = v.trim();
  }
  const text = body.trim();
  const steps = text.split('\n').filter((l) => /^\s*\d+[.)]\s+\S/.test(l));
  if (f.kind === 'recipe' && steps.length) { f.steps = steps.map((l) => l.replace(/^\s*\d+[.)]\s+/, '').trim()); f.text = text.split('\n').filter((l) => !/^\s*\d+[.)]\s+\S/.test(l)).join('\n').trim(); }
  else f.text = text;
  return f;
}

export function formatFact(f) {
  const head = [
    `kind: ${f.kind}`,
    `saved: ${f.saved ?? day()}`,
    ...(f.from ? [`from: ${oneLine(f.from).slice(0, 120)}`] : []),
    `used: ${f.used ?? 0} time${f.used === 1 ? '' : 's'}${f.last ? `, last ${f.last}` : ''}`,
    `trust: ${f.trust ?? 0} (${f.passed ?? 0} passed, ${f.failed ?? 0} failed)`,
    ...(f.always ? ['always: yes'] : []),
    ...(f.pinned ? ['pinned: yes'] : []),
    ...(f.retired ? [`retired: ${oneLine(f.retired).slice(0, 160)}`] : []),
  ];
  const steps = f.steps?.length ? `\n${f.steps.map((s, i) => `${i + 1}. ${oneLine(s)}`).join('\n')}` : '';
  return `${head.join('\n')}\n\n${f.text.trim()}${steps}\n`;
}

// One change at a time in a memory folder. Two Agentic Coder windows in one project,
// or a window and the save handed over when another one quit, can reach the
// same folder in the same moment; each reads the facts, then writes. Without
// this, a fact of one was written over by the other's (both picked the same
// file name), and of two results for one fact only one was counted (measured
// 28 Sep 2026, test/facts-at-once.test.mjs). The lock is a folder, .lock,
// made in one step by whoever gets it; it holds the pid of its owner, so a
// lock left by a window that was killed is taken over at once. A change never
// waits longer than LOCK_WAIT: past it, it goes ahead as before.
const LOCK_WAIT = 5000;
// A change holds the lock for milliseconds: a lock older than this is left over, whoever its pid names now (18 Nov
// 2026, the audit: a left-over lock whose pid had been reused by another program was never cleared, and every
// memory step waited LOCK_WAIT with the screen frozen).
const LOCK_OLD = 5000;
const held = new Set();
const nap = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { const t = Date.now() + ms; while (Date.now() < t); } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// A left-over lock moved aside in one step, so of two windows that find it only one takes it: the second's rename
// fails, and it waits for the new lock as usual. One moved aside that turns out to be new is put back.
function takeOver(lock) {
  const aside = `${lock}.old-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  try { renameSync(lock, aside); } catch { return; }
  let age = Infinity;
  let owner = null;
  try { age = Date.now() - statSync(aside).mtimeMs; owner = Number(readFileSync(join(aside, 'pid'), 'utf8')); } catch {}
  if (age < 1000 && owner && alive(owner)) { try { renameSync(aside, lock); return; } catch (e) { noted('facts renameSync', e); } }
  try { rmSync(aside, { recursive: true, force: true }); } catch {}
}
export function locked(dir, change) {
  if (!dir || held.has(dir)) return change();
  const lock = join(dir, '.lock');
  let mine = false;
  try {
    mkdirSync(dir, { recursive: true });
    for (const until = Date.now() + LOCK_WAIT; ;) {
      try { mkdirSync(lock); mine = true; break; } catch (e) {
        if (e.code !== 'EEXIST') break; // a folder we cannot write to: the change itself will say so
      }
      let owner = null; let age = 0;
      try { age = Date.now() - statSync(lock).mtimeMs; owner = Number(readFileSync(join(lock, 'pid'), 'utf8')); } catch { /* made this instant, or gone again */ }
      if ((owner && !alive(owner)) || age > LOCK_OLD) { takeOver(lock); continue; }
      if (Date.now() > until) break;
      nap(8 + Math.floor(Math.random() * 12));
    }
    if (mine) { try { writeFileSync(join(lock, 'pid'), String(process.pid)); } catch (e) { noted('facts writeFileSync', e); } }
  } catch (e) { noted('facts writeFileSync', e); /* no lock: the change is made all the same */ }
  held.add(dir);
  try { return change(); } finally {
    held.delete(dir);
    if (mine) { try { rmSync(lock, { recursive: true, force: true }); } catch {} }
  }
}

const folder = (dir, retired) => join(dir, retired ? 'retired' : 'facts');
export function readFacts(dir, { retired = false } = {}) {
  const at = dir && folder(dir, retired);
  if (!at || !existsSync(at)) return [];
  const out = [];
  for (const name of readdirSync(at).sort()) {
    if (!name.endsWith('.md')) continue;
    try { const f = parseFact(readFileSync(join(at, name), 'utf8'), name.slice(0, -3)); if (f.text) out.push({ ...f, dir }); } catch { /* an unreadable file is skipped, not fatal */ }
  }
  return out;
}

function newId(dir, text) {
  const base = norm(text).split(' ').filter((w) => w.length > 1).slice(0, 6).join('-').slice(0, 48) || 'fact';
  let id = base;
  for (let n = 2; existsSync(join(folder(dir, false), `${id}.md`)) || existsSync(join(folder(dir, true), `${id}.md`)); n++) id = `${base}-${n}`;
  return id;
}

function write(dir, f, retired = false) {
  mkdirSync(folder(dir, retired), { recursive: true });
  const { dir: _d, id, ...rest } = f;
  writeWhole(join(folder(dir, retired), `${id}.md`), formatFact(rest));
  keepOutOfGit(dir);
}
// What undo never takes back: the rules saved at the first start.
const KEPT = new Set(['first use']);
const CHANGES = ['add', 'replace', 'retire', 'restore', 'edit'];
const canUndo = (l, undone) => CHANGES.includes(l.what) && !undone.has(l.batch) && !KEPT.has(l.why);
// "/memory undo" takes back a save (yours, a Remember, a hand edit), not the daily tidy or a trust change that ran
// after it (18 Nov 2026, the audit: the line after a save said "/memory undo takes it back" and undo took back the
// tidy that followed it). A tidy is still undone on its own: undoLast with its batch, or Taken out's Bring back.
const AUTO_BATCH = /^(?:tidy|trust)-/;
const logLine = (dir, row) => { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, 'log.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`); };
export function readLog(dir) {
  try { return readFileSync(join(dir, 'log.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}

// Inside a git repo the memory stays private: .agentic/ in .git/info/exclude
// (this checkout only; no tracked file changes).
function keepOutOfGit(dir) {
  const root = dirname(dirname(dir));
  const git = join(root, '.git');
  try {
    if (!existsSync(git) || !statSync(git).isDirectory()) return;
    const ex = join(git, 'info', 'exclude');
    const cur = existsSync(ex) ? readFileSync(ex, 'utf8') : '';
    if (/^\/?\.agentic\/?\s*$/m.test(cur)) return;
    mkdirSync(dirname(ex), { recursive: true });
    appendFileSync(ex, `${cur && !cur.endsWith('\n') ? '\n' : ''}# Agentic Coder's private memory\n.agentic/\n`);
  } catch (e) { noted('facts mkdirSync', e); /* a repo we cannot write to keeps its memory untracked by hand */ }
}

// Most useful first: what is always read, then by trust, then by use.
const byWorth = (a, b) => Number(b.always) - Number(a.always) || Number(b.pinned) - Number(a.pinned) || b.trust - a.trust || b.used - a.used || String(b.saved).localeCompare(String(a.saved));
const short = (f) => { const t = `${f.kind === 'failed' && !/^failed\b/i.test(f.text) ? 'failed: ' : ''}${oneLine(f.text)}`; return t.length > LINE_CHARS ? `${t.slice(0, LINE_CHARS - 1).trimEnd()}…` : t; };

function rebuildIndexNow(dir) {
  const facts = readFacts(dir).sort(byWorth);
  if (!existsSync(dir) && !facts.length) return '';
  const shown = facts.slice(0, INDEX_LINES);
  const text = `# Agentic Coder memory\nOne line per fact; the facts are in facts/. Kept by Agentic Coder, edit freely.\n\n${shown.map((f) => `- ${short(f)}`).join('\n')}${facts.length > shown.length ? `\n- (and ${facts.length - shown.length} more, brought back when a request fits them)` : ''}\n`;
  mkdirSync(dir, { recursive: true });
  writeWhole(join(dir, 'index.md'), text);
  return text;
}

// The changes of one save, applied together (one batch in the log):
//   add      [{ kind, text, from, always, pinned, steps }]
//   replace  [{ id, by: { kind, text, … }, reason }]   a newer fact takes an older one's place
//   retire   [{ id, reason }]
// Answers what happened, with what was refused and why.
function applyChangesNow(dir, { add = [], replace = [], retire = [] } = {}, { batch = `save-${Date.now()}`, today = day(), why = 'save' } = {}) {
  const out = { dir, batch, added: [], replaced: [], retired: [], refused: [] };
  const have = () => new Map(readFacts(dir).map((f) => [norm(f.text), f]));
  const make = (a) => {
    const text = String(a?.text ?? '').replace(/[ \t]+/g, ' ').replace(/^[-*•]\s*/, '').trim().slice(0, 400);
    const steps = (a?.steps ?? []).map(oneLine).filter(Boolean).slice(0, 12);
    if (text.length < 8) return { no: 'too short to mean anything' };
    if (looksSecret(text) || steps.some(looksSecret)) return { no: 'looks like a key or a password' };
    const kind = KINDS.includes(a.kind) ? a.kind : 'project';
    return { fact: { id: newId(dir, text), kind, text, saved: today, from: oneLine(a.from), used: 0, last: null, trust: 0, passed: 0, failed: 0, always: Boolean(a.always), pinned: Boolean(a.pinned), steps: kind === 'recipe' ? steps : [] } };
  };
  for (const r of retire) {
    const f = readFacts(dir).find((x) => x.id === r.id);
    if (!f) { out.refused.push({ text: r.id, why: 'no such fact' }); continue; }
    retireFact(dir, f, r.reason ?? 'taken out of use', batch);
    out.retired.push(f);
  }
  for (const r of replace) {
    const old = readFacts(dir).find((x) => x.id === r.id);
    const m = make(r.by);
    if (!old || m.no) { out.refused.push({ text: r.by?.text ?? r.id, why: m.no ?? 'no such fact to replace' }); continue; }
    // What the older fact had earned stays with the one that takes its place.
    const next = { ...m.fact, used: old.used, last: old.last, pinned: old.pinned || m.fact.pinned, always: old.always || m.fact.always };
    retireFact(dir, old, r.reason ?? `replaced by: ${short(next)}`, batch, { quiet: true });
    write(dir, next);
    logLine(dir, { batch, why, what: 'replace', id: next.id, old: old.id });
    out.replaced.push({ old, fact: next });
  }
  for (const a of add) {
    const m = make(a);
    if (m.no) { out.refused.push({ text: oneLine(a?.text).slice(0, 80), why: m.no }); continue; }
    const same = have().get(norm(m.fact.text));
    if (same) { out.refused.push({ text: short(m.fact), why: 'saved already' }); continue; }
    write(dir, m.fact);
    logLine(dir, { batch, why, what: 'add', id: m.fact.id });
    out.added.push(m.fact);
  }
  if (out.added.length || out.replaced.length || out.retired.length) rebuildIndex(dir);
  return out;
}

function retireFact(dir, f, reason, batch, { quiet = false } = {}) {
  // Moved, not deleted: the file goes to retired/ and gets the reason.
  mkdirSync(folder(dir, true), { recursive: true });
  renameSync(join(folder(dir, false), `${f.id}.md`), join(folder(dir, true), `${f.id}.md`));
  write(dir, { ...f, retired: `${day()} · ${reason}` }, true);
  if (!quiet) logLine(dir, { batch, what: 'retire', id: f.id, reason });
}

function restoreFactNow(dir, id, batch = `restore-${Date.now()}`) {
  const f = readFacts(dir, { retired: true }).find((x) => x.id === id);
  if (!f) return null;
  const { retired: _r, ...back } = f;
  // Back in use with a clean slate: what retired it is not held against it.
  mkdirSync(folder(dir, false), { recursive: true });
  renameSync(join(folder(dir, true), `${id}.md`), join(folder(dir, false), `${id}.md`));
  write(dir, { ...back, trust: Math.max(0, back.trust) });
  logLine(dir, { batch, what: 'restore', id });
  rebuildIndex(dir);
  return back;
}

// Takes back the last save (every change of its batch), newest change first.
// Answers what was undone, or null when there is nothing to take back.
// only: undo this batch (a save that wrote into both memories).
function undoLastNow(dir, only = null) {
  const log = readLog(dir);
  const undone = new Set(log.filter((l) => l.what === 'undo').map((l) => l.of));
  const last = [...log].reverse().find((l) => canUndo(l, undone) && (!only || l.batch === only));
  if (!last) return null;
  const rows = log.filter((l) => l.batch === last.batch && CHANGES.includes(l.what)).reverse();
  const batch = `undo-${Date.now()}`;
  const did = [];
  const putBack = (id) => {
    const f = readFacts(dir, { retired: true }).find((x) => x.id === id);
    if (!f) return null;
    const { retired: _r, ...back } = f;
    mkdirSync(folder(dir, false), { recursive: true });
    renameSync(join(folder(dir, true), `${id}.md`), join(folder(dir, false), `${id}.md`));
    write(dir, back);
    return back;
  };
  const takeOut = (id, reason) => {
    const f = readFacts(dir).find((x) => x.id === id);
    if (f) retireFact(dir, f, reason, batch, { quiet: true });
    return f;
  };
  for (const r of rows) {
    if (r.what === 'add') { const f = takeOut(r.id, 'the save that added it was undone'); if (f) did.push({ what: 'removed', fact: f }); }
    if (r.what === 'retire') { const f = putBack(r.id); if (f) did.push({ what: 'brought back', fact: f }); }
    if (r.what === 'restore') { const f = takeOut(r.id, 'bringing it back was undone'); if (f) did.push({ what: 'removed', fact: f }); }
    if (r.what === 'edit') { const f = readFacts(dir).find((x) => x.id === r.id); if (f) { write(dir, { ...f, text: r.before }); did.push({ what: 'put back as it was', fact: { ...f, text: r.before } }); } }
    if (r.what === 'replace') {
      const f = takeOut(r.id, 'the save that added it was undone');
      const old = putBack(r.old);
      if (f) did.push({ what: 'removed', fact: f });
      if (old) did.push({ what: 'brought back', fact: old });
    }
  }
  logLine(dir, { batch, what: 'undo', of: last.batch });
  rebuildIndex(dir);
  return { of: last.batch, did };
}

// The last save, taken back in both memories (one save can write to both).
export function undoSave(dirs) {
  const list = [dirs.you, dirs.project].filter(Boolean);
  let newest = null;
  for (const dir of list) {
    const log = readLog(dir);
    const undone = new Set(log.filter((l) => l.what === 'undo').map((l) => l.of));
    const l = [...log].reverse().find((x) => canUndo(x, undone) && !AUTO_BATCH.test(String(x.batch ?? '')));
    if (l && (!newest || l.at > newest.at)) newest = l;
  }
  if (!newest) return null;
  const did = [];
  for (const dir of list) { const u = undoLast(dir, newest.batch); if (u) did.push(...u.did); }
  return { of: newest.batch, at: newest.at, did };
}

// A fact was brought back for a request.
function markUsedNow(dir, ids, today = day()) {
  for (const f of readFacts(dir)) if (ids.includes(f.id)) write(dir, { ...f, used: f.used + 1, last: today });
}

// What happened after a fact was used changes its trust: +1 when the task
// passed its check, -1 when it failed or Agentic Coder got stuck, -2 when the user
// corrected Agentic Coder or stopped it. A fact the user pinned, or one that is
// always read, never goes out of use this way.
function changeTrustNow(dir, ids, delta, reason, { batch = `trust-${Date.now()}` } = {}) {
  const out = { changed: [], retired: [] };
  if (!delta) return out;
  for (const f of readFacts(dir)) {
    if (!ids.includes(f.id)) continue;
    const next = { ...f, trust: f.trust + delta, passed: f.passed + (delta > 0 ? 1 : 0), failed: f.failed + (delta < 0 ? 1 : 0) };
    write(dir, next);
    logLine(dir, { batch, what: 'trust', id: f.id, delta, reason });
    out.changed.push(next);
    if (next.trust <= RETIRE_AT && !next.pinned && !next.always) { retireFact(dir, next, `trust fell to ${next.trust}: ${reason}`, batch); out.retired.push(next); }
  }
  if (out.changed.length) rebuildIndex(dir);
  return out;
}

// You changed a fact's words by hand (the hub's Memory tab).
function editFactNow(dir, id, text) {
  const f = readFacts(dir).find((x) => x.id === id);
  const next = String(text ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, 400);
  if (!f) return { error: 'no such fact' };
  if (next.length < 8) return { error: 'too short to mean anything' };
  if (looksSecret(next)) return { error: 'looks like a key or a password' };
  if (next === f.text) return { fact: f };
  write(dir, { ...f, text: next });
  logLine(dir, { batch: `edit-${Date.now()}`, what: 'edit', id, before: f.text });
  rebuildIndex(dir);
  return { fact: { ...f, text: next } };
}

// /rules always N: a fact read at every start, or back to only when a request fits it.
function setAlwaysNow(dir, id, always = true) {
  const f = readFacts(dir).find((x) => x.id === id);
  if (!f) return null;
  write(dir, { ...f, always });
  logLine(dir, { batch: `always-${Date.now()}`, what: always ? 'always' : 'sometimes', id });
  rebuildIndex(dir);
  return { ...f, always };
}

function pinFactNow(dir, id, pinned = true) {
  const f = readFacts(dir).find((x) => x.id === id);
  if (!f) return null;
  write(dir, { ...f, pinned });
  logLine(dir, { batch: `pin-${Date.now()}`, what: pinned ? 'pin' : 'unpin', id });
  rebuildIndex(dir);
  return { ...f, pinned };
}

// Files a fact names ("legend.js", "terminal/rules/bug-fixing.md"): when the
// fact is about a file that is gone, it is not brought back.
// Names that look like files but are things (18 Nov 2026, the audit: "Node.js" made a fact about Node never recalled,
// then retired as "the file it names is gone").
const NOT_FILES = /^(?:node|next|nuxt|vue|react|angular|express|nest|deno|bun|three|chart|d3|p5|socket\.io|ember|backbone|knockout|alpine|solid|svelte|preact|gatsby|remix|astro|electron|moment|lodash|underscore|jquery|anime|pixi|babylon|tensorflow|brain|ml5|tone|howler|paper|fabric|leaflet|mapbox-gl|video|plotly|highcharts|handlebars|mustache|riot|mithril|marko|qwik|htmx|hyperscript|immer|redux|zustand|rxjs|zod|yup|joi|sequelize|mongoose|knex|prisma|drizzle|typeorm)\.js$/i;
export function filesIn(text) {
  return filesSeen(text).filter((p) => !NOT_FILES.test(p));
}
function filesSeen(text) {
  return [...String(text).matchAll(/(?:^|[\s`'"(])((?:[\w@.-]+\/)+[\w@.-]+\.[A-Za-z]\w{0,5}|[\w@-]+\.(?:mjs|cjs|jsx?|tsx?|py|rb|go|rs|md|json|html|css|sh|toml|ya?ml))(?=$|[\s`'",:;!?)]|\.(?:\s|$))/g)].map((m) => m[1]);
}
// names: a fileNames(root) made once for many facts (a recall, a tidy);
// without it the project is looked through again for each fact.
export function namesMissingFile(fact, root, names = null) {
  if (!root || ABOUT_YOU.has(fact.kind)) return false;
  const files = filesIn(fact.text).filter((p) => !p.includes('<') && !p.startsWith('~'));
  if (!files.length) return false;
  const found = (p) => existsSync(join(root, p)) || (!p.includes('/') && existsSync(root) && (names ? names.has(p) : fileNames(root).has(p)));
  return !files.some(found);
}
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', 'venv', '__pycache__', 'results']);
// The names in a project (five folders deep, about 4,000 entries at most),
// read on the first question: looking through the project for each fact
// that names a file cost 2 to 14 ms a fact on every request (measured on
// agentic-coder and MAIN2026, 30 Sep 2026).
export function fileNames(root) {
  let set = null;
  const read = () => {
    if (set) return set;
    set = new Set();
    const seen = { n: 0 };
    const walk = (dir, depth) => {
      if (depth > 5 || seen.n > 4000) return;
      let entries;
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        seen.n++;
        set.add(e.name);
        if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name), depth + 1);
      }
    };
    walk(root, 0);
    return set;
  };
  return { has: (name) => read().has(name) };
}

// Keeps the memory clean: repeats merge, a fact about a file that is gone
// and one never brought back in UNUSED_DAYS days go out of use. Every change
// is in the log, so it can be undone.
// you: the folder about you. Its facts never go for not being used (18 Nov 2026, the audit): a standing preference
// ("explain things simply") is in every start's short lines but is seldom the fact a request picks, so it was
// retired after UNUSED_DAYS while still true. Dated news and a fact about a file that is gone still go.
// Unused is counted in days the memory was in use (workedDays), not calendar days (19 Nov 2026, the owner: a month away
// from this project, and the first save back retired 18 of its 22 facts, the commit-and-push rule among them).
// hold: a big clear-out (more than BIG_TIDY, and more than a quarter of the folder) is not done but kept in state.json
// as held, for the owner to answer with /memory tidy or /memory keep (tidyDue; tidy() called directly retires).
function tidyNow(dir, { today = day(), root = null, you = false, hold = false } = {}) {
  const batch = `tidy-${Date.now()}`;
  const out = { merged: [], retired: [], held: [] };
  const seen = new Map();
  const names = root ? fileNames(root) : null;
  const worked = workedDays(dir);
  const plan = [];
  const goes = (f) => {
    if (f.always || f.pinned) return null;
    if (namesMissingFile(f, root, names)) return 'the file it names is gone';
    const age = f.saved ? Math.floor((Date.parse(today) - Date.parse(f.saved)) / 86_400_000) : 0;
    if (looksLikeNews(f.text) && age >= NEWS_DAYS) return `dated news, ${age} days old`;
    if (you || ABOUT_YOU.has(f.kind)) return null;
    const since = f.last ?? f.saved;
    const days = since ? worked.filter((d) => d > since && d <= today).length : 0;
    return days >= UNUSED_DAYS ? `not used in ${days} days of use` : null;
  };
  for (const f of readFacts(dir).sort(byWorth)) {
    const key = norm(f.text);
    const first = seen.get(key);
    if (first) {
      // The better one stays and takes the other's count.
      write(dir, { ...first, used: first.used + f.used, passed: first.passed + f.passed, failed: first.failed + f.failed, trust: Math.max(first.trust, f.trust), last: [first.last, f.last].filter(Boolean).sort().pop() ?? null });
      retireFact(dir, f, `the same as: ${short(first)}`, batch);
      out.merged.push({ kept: first, gone: f });
      continue;
    }
    // Only a fact that stays is one to merge into: one retired here is never written back by a repeat of it after.
    const why = goes(f);
    if (why) { plan.push({ fact: f, why }); continue; }
    seen.set(key, f);
  }
  const left = readFacts(dir).length;
  if (hold && plan.length > BIG_TIDY && plan.length * 4 > left) {
    out.held = plan;
    writeStateNow(dir, { held: { day: today, facts: plan.map((p) => ({ id: p.fact.id, why: p.why })) } });
  } else {
    for (const p of plan) { retireFact(dir, p.fact, p.why, batch); out.retired.push(p); }
    if (hold && readState(dir).held) writeStateNow(dir, { held: null });
  }
  if (out.merged.length || out.retired.length) rebuildIndex(dir);
  return out;
}

// The days the memory was in use in a folder: noted at each request (noteDay, from recall), and read back from what
// the folder already holds (the log's dates, the facts' last use), so a folder from before 19 Nov 2026 counts too.
export function workedDays(dir) {
  const set = new Set(readState(dir).days ?? []);
  for (const l of readLog(dir)) if (l.at) set.add(String(l.at).slice(0, 10));
  for (const f of readFacts(dir)) if (f.last) set.add(f.last);
  return [...set].sort();
}
function noteDayNow(dir, today = day()) {
  if (!dir || !existsSync(dir)) return;
  const days = readState(dir).days ?? [];
  if (days.includes(today)) return;
  writeStateNow(dir, { days: [...days, today].sort().slice(-DAYS_KEPT) });
}

// A clear-out the daily tidy held back (hold above): the facts it would take out, those still in use.
export function heldTidy(dir) {
  const h = dir ? readState(dir).held : null;
  if (!h?.facts?.length) return [];
  const live = new Map(readFacts(dir).map((f) => [f.id, f]));
  return h.facts.filter((x) => live.has(x.id)).map((x) => ({ fact: live.get(x.id), why: x.why }));
}
// /memory tidy: the held clear-out done, as one batch (Taken out lists it; undoLast with its batch brings it back).
function tidyHeldNow(dir) {
  const batch = `tidy-${Date.now()}`;
  const list = heldTidy(dir);
  for (const p of list) retireFact(dir, p.fact, p.why, batch);
  writeStateNow(dir, { held: null });
  if (list.length) rebuildIndex(dir);
  return { batch, retired: list };
}
// /memory keep: the held facts stay, and their clock starts again today.
function keepHeldNow(dir, today = day()) {
  const list = heldTidy(dir);
  const batch = `keep-${Date.now()}`;
  for (const p of list) { write(dir, { ...p.fact, last: today }); logLine(dir, { batch, what: 'keep', id: p.fact.id }); }
  writeStateNow(dir, { held: null });
  return { kept: list };
}

// What other code calls: the same changes, one at a time per folder (locked).
function rebuildIndex(...a) { return locked(a[0], () => rebuildIndexNow(...a)); }
export function applyChanges(...a) { return locked(a[0], () => applyChangesNow(...a)); }
export function restoreFact(...a) { return locked(a[0], () => restoreFactNow(...a)); }
export function undoLast(...a) { return locked(a[0], () => undoLastNow(...a)); }
export function markUsed(...a) { return locked(a[0], () => markUsedNow(...a)); }
export function changeTrust(...a) { return locked(a[0], () => changeTrustNow(...a)); }
export function editFact(...a) { return locked(a[0], () => editFactNow(...a)); }
export function pinFact(...a) { return locked(a[0], () => pinFactNow(...a)); }
export function setAlways(...a) { return locked(a[0], () => setAlwaysNow(...a)); }
export function tidy(...a) { return locked(a[0], () => tidyNow(...a)); }
export function tidyHeld(...a) { return locked(a[0], () => tidyHeldNow(...a)); }
export function keepHeld(...a) { return locked(a[0], () => keepHeldNow(...a)); }
export function noteDay(...a) { try { return locked(a[0], () => noteDayNow(...a)); } catch { return undefined; /* a day not noted, never the work */ } }

const readState = (dir) => { try { return JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')); } catch { return {}; } };
const writeState = (dir, patch) => locked(dir, () => writeStateNow(dir, patch));
const writeStateNow = (dir, patch) => { mkdirSync(dir, { recursive: true }); const next = { ...readState(dir), ...patch }; writeWhole(join(dir, 'state.json'), `${JSON.stringify(next, null, 1)}\n`); return next; };
export { readState, writeState };

// How the memory is doing, for /memory's health line: counts by day in
// your memory's state.json (the last 14 days), beside what the logs hold.
//   requests  requests the memory was asked about · found  of them, with a fact
//   asked · yes · no  saves offered, taken, skipped
const HEALTH_DAYS = 14;
export function countDay(dirs, counts, today = day()) {
  if (!dirs?.you) return;
  try {
    locked(dirs.you, () => {
      const h = readState(dirs.you).health ?? {};
      const d = { ...(h[today] ?? {}) };
      for (const [k, n] of Object.entries(counts)) if (n) d[k] = (d[k] ?? 0) + n;
      h[today] = d;
      writeStateNow(dirs.you, { health: Object.fromEntries(Object.entries(h).sort(([a], [b]) => a.localeCompare(b)).slice(-HEALTH_DAYS)) });
    });
  } catch { /* a count lost, never the work */ }
}
// Not saves: the rules of the first start, Claude's lines, a carried-over notes file.
const NOT_LEARNED = new Set(['first use', "from Claude's notes", 'carried over from notes.md']);
export function health(dirs, { today = day(), days = 7 } = {}) {
  const since = new Date(Date.parse(today) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const out = { days, requests: 0, found: 0, asked: 0, yes: 0, no: 0, saved: 0, retired: 0, trust: 0 };
  for (const [d, c] of Object.entries(readState(dirs.you).health ?? {})) if (d >= since) for (const k of ['requests', 'found', 'asked', 'yes', 'no']) out[k] += c[k] ?? 0;
  for (const dir of [dirs.you, dirs.project].filter(Boolean)) {
    for (const l of readLog(dir)) {
      if (String(l.at).slice(0, 10) < since) continue;
      if ((l.what === 'add' || l.what === 'replace') && !NOT_LEARNED.has(l.why)) out.saved++;
      else if (l.what === 'retire') out.retired++;
      else if (l.what === 'trust') out.trust++;
    }
  }
  return out;
}
export function healthLine(h) {
  const n = (k, one, many = `${one}s`) => `${h[k]} ${h[k] === 1 ? one : many}`;
  return [
    h.requests ? `facts came with ${h.found} of ${n('requests', 'request')}` : 'no requests yet',
    `${n('saved', 'fact')} saved${h.asked ? ` (${h.yes} of ${h.asked} offers taken)` : ''}`,
    `${h.retired} taken out`,
    `trust moved ${h.trust === 1 ? 'once' : `${h.trust} times`}`,
  ].join(' · ');
}

// First use: the two rules go into your own memory, and the lines of an
// older notes file (.agentic/notes.md, from "update memory") become facts.
// Each happens once; a fact you removed afterwards does not come back.
// rules: more lines that always hold, saved once as well (the app passes
// what was boiled down from Claude's notes, claude-rules.mjs).
export function openMemory(cwd, { home = homedir(), today = day(), rules = null } = {}) {
  const dirs = memoryDirs(cwd, home);
  const did = { first: [], notes: [], rules: [] };
  // Looked at and saved in one go, so two windows opened together save them once.
  locked(dirs.you, () => {
    if (!readState(dirs.you).first) {
      did.first = applyChanges(dirs.you, { add: FIRST_FACTS }, { batch: 'first-facts', today, why: 'first use' }).added;
      writeState(dirs.you, { first: today });
    }
    if (rules?.length && !readState(dirs.you).rules) {
      did.rules = applyChanges(dirs.you, { add: rules }, { batch: 'claude-rules', today, why: "from Claude's notes" }).added;
      writeState(dirs.you, { rules: today });
    }
  });
  for (const [dir, kind, notes] of [[dirs.project, 'project', dirs.project && join(dirname(dirs.project), 'notes.md')], [dirs.you, 'you', join(dirname(dirs.you), 'notes.md')]]) {
    if (!dir || !notes || !existsSync(notes) || readState(dir).notes) continue;
    locked(dir, () => {
      if (readState(dir).notes) return; // another window carried them over meanwhile
      const lines = readFileSync(notes, 'utf8').split('\n').filter((l) => /^\s*[-*•]\s+\S/.test(l)).map((l) => l.replace(/^\s*[-*•]\s+/, '').trim());
      const r = applyChanges(dir, { add: lines.map((text) => ({ kind, text, from: 'your notes file (update memory)' })) }, { batch: `notes-${Date.now()}`, today, why: 'carried over from notes.md' });
      writeState(dir, { notes: today });
      did.notes.push(...r.added);
    });
  }
  return { dirs, ...did };
}

// What is read at every start: the rules that always hold, in full, then one
// line per fact. The facts themselves come with the request they fit.
// maxChars: about 430 tokens, 7 seconds of reading at a cold start.
// The memory whole, for the opening read of a model on another machine (opening.mjs): every fact in
// use about the user and about this project, in full, most useful first, each with its kind and the day
// it was saved (so an old one can be checked), up to maxChars. An event is left out, as above.
// you: false leaves the facts about the user out of the text (they are still counted): a service that is
// not the owner's own computer gets only the project's (opening.mjs memorySent).
export function factsInFull(cwd, { home = homedir(), maxChars = 8000, you: aboutYou = true } = {}) {
  const dirs = memoryDirs(cwd, home);
  const tilde = (p) => (p.startsWith(home) ? `~${p.slice(home.length)}` : p);
  const keep = (list) => list.filter((f) => f.always || !looksLikeEvent(f.text)).sort(byWorth);
  const you = keep(readFacts(dirs.you));
  const here = keep(readFacts(dirs.project));
  let text = '';
  let left = 0;
  for (const [title, list] of [[`About the user (${tilde(dirs.you)})`, aboutYou ? you : []], [`About this project (${dirs.project ? tilde(dirs.project) : ''})`, here]]) {
    if (!list.length) continue;
    const lines = [];
    for (const f of list) {
      const body = f.kind === 'recipe' && f.steps.length ? `${oneLine(f.text)} Steps: ${f.steps.map((s, i) => `${i + 1}. ${s}`).join(' ')}` : oneLine(f.text);
      const l = `- ${f.always ? '[always] ' : ''}${f.kind === 'failed' && !/^failed\b/i.test(body) ? 'failed: ' : ''}${body} (${f.kind}${f.saved ? `, saved ${f.saved}` : ''})`;
      if (text.length + title.length + lines.join('\n').length + l.length > maxChars) { left++; continue; }
      lines.push(l);
    }
    if (lines.length) text += `${text ? '\n\n' : ''}${title}\n${lines.join('\n')}`;
  }
  return { text, you: you.length, youAlways: you.filter((f) => f.always).length, project: here.length, left };
}

// The rules you set to hold always ([always] facts, yours and the project's), one line each, for the
// request's own note on a model on another machine (agent.mjs). At most `max`.
export function alwaysRules(cwd, { home = homedir(), max = 10 } = {}) {
  const dirs = memoryDirs(cwd, home);
  return [...readFacts(dirs.you), ...readFacts(dirs.project)].filter((f) => f.always).sort(byWorth).slice(0, max).map((f) => oneLine(f.text));
}

export function memoryNotes(cwd, { home = homedir(), maxChars = 1600 } = {}) {
  const dirs = memoryDirs(cwd, home);
  const you = readFacts(dirs.you).sort(byWorth);
  const here = readFacts(dirs.project).sort(byWorth);
  if (!you.length && !here.length) return { text: '', files: [], facts: 0 };
  const always = [...you, ...here].filter((f) => f.always);
  // An event ("Created notes.html…") is not something to know: it stays in the memory, out of the prompt.
  const rest = (list) => list.filter((f) => !f.always && !looksLikeEvent(f.text));
  const tilde = (p) => (p.startsWith(home) ? `~${p.slice(home.length)}` : p);
  let text = always.length ? `Always\n${always.map((f) => `- ${oneLine(f.text)}`).join('\n')}\n` : '';
  const blocks = [[`What you know about the user (${tilde(dirs.you)})`, rest(you)], [`What you know about this project (${dirs.project ? tilde(dirs.project) : ''})`, rest(here)]];
  for (const [title, list] of blocks) {
    if (!list.length) continue;
    const lines = [];
    for (const f of list) {
      const l = `- ${short(f)}`;
      if (text.length + title.length + lines.join('\n').length + l.length > maxChars) { lines.push(`- (and ${list.length - lines.length} more)`); break; }
      lines.push(l);
    }
    text += `${text ? '\n' : ''}${title}\n${lines.join('\n')}\n`;
  }
  if (rest(you).length + rest(here).length) text += '\nThese are short lines. The full fact comes with a request it fits.\n';
  return { text: text.trim(), files: [dirs.you, dirs.project].filter((d) => d && readFacts(d).length), facts: you.length + here.length };
}
