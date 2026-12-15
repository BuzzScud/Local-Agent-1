// Errors the app goes on past without a word on the screen (a save, a write, a fetch that failed), kept as one line
// each in <home>/logs/errors.jsonl so nothing fails unseen for days (Oct 2026: the memory link was broken for nine days
// and every save swallowed its error). A missing file and a stop of yours are not errors here. /status says how many
// came in the last day (quietCount).
import { appendFileSync, mkdirSync, renameSync, statSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const QUIET_MAX = 2_000_000; // bytes; past it the file moves to errors.1.jsonl and a new one starts
const fileOf = (home) => join(home, 'logs', 'errors.jsonl');
// The app's home as models/registry.mjs decides it, worked out here so this file imports nothing of the app (it is used
// all over, the models part's start included): AGENTIC_HOME, else ~/.agentic-coder; inside a test run with no home of
// its own, none (a test never writes to the real one).
const homeNow = () => process.env.AGENTIC_HOME || (process.env.NODE_ENV === 'test' ? null : join(homedir(), '.agentic-coder'));
const ordinary = (e) => !e || e.code === 'ENOENT' || e.name === 'AbortError';

// where: 'file what' (rewind save, memory lock…). Never throws.
export function noted(where, e, { home = homeNow() } = {}) {
  if (ordinary(e) || !home) return false;
  try {
    const file = fileOf(home);
    mkdirSync(join(home, 'logs'), { recursive: true });
    try { if (statSync(file).size > QUIET_MAX) renameSync(file, join(home, 'logs', 'errors.1.jsonl')); } catch { /* none yet */ }
    appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, where, error: String(e?.message ?? e).slice(0, 300), code: e?.code })}\n`);
    return true;
  } catch { return false; }
}

// A promise's .catch that keeps the line and gives back what the old .catch(() => x) gave.
export const notedAs = (where, value) => (e) => { noted(where, e); return value; };

// How many were kept since `since` (ms), and the newest one's words.
export function quietCount({ home = homeNow(), since = Date.now() - 86_400_000 } = {}) {
  let lines = [];
  if (!home) return { count: 0, last: null };
  try { lines = readFileSync(fileOf(home), 'utf8').split('\n').filter(Boolean); } catch { return { count: 0, last: null }; }
  const recent = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((r) => r && Date.parse(r.at) >= since);
  const last = recent.at(-1);
  return { count: recent.length, last: last ? `${last.where}: ${last.error}` : null };
}
