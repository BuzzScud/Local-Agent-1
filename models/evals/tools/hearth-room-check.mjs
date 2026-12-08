// hearth room check (the Arena → hearth room check, 7 Dec 2026): how much of Agentic Coder's time on hearth goes to reading a
// conversation again and to thinking cut off, from the app's own request record (activity/requests.jsonl), with no model and
// no call to any server. The owner, that night: "check on the agentic coder, its running very slow?". One task that afternoon
// took 4.1 hours: 33 whole reads again (67 minutes), 12 steps cut after thinking past 4,096 tokens (32 minutes), the cleanup
// line moved to 45,056 at 1:53 PM. Their picks: keep 64k with a smarter cleanup, cut thinking at 2k, the fastest server.
// Three parts:
//   before  a conversation from the record (--pid, else the newest with 30 hearth steps or more before --since)
//   replay  that conversation's own step sizes played through the cleanup as it was (45,056, notes first) and as it is now
//           (the door's own line by its count, old output trimmed), counting the tokens each would read again
//   after   your own use since --since (by default the installed app's time), the same measures as before
// The checks, written before the first run:
//   1 replay: the cleanup now reads again fewer tokens than the cleanup before
//   2 replay: no request over the door's line by its count (at the rate the record shows)
//   3 a step cut at hearth's thinking cap costs at most 100 s at the writing speed the record shows
//   4 after (only with 20 steps or more of your use since): fewer steps read again whole than before, as a share
// Usage: bun models/evals/tools/hearth-room-check.mjs [--log <requests.jsonl>] [--pid <n>] [--since <ISO time>] [--look]
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { root, options, pad, stampOf, previousRun, writeResultsPage, rebuildIfAsked, rawOf } from './check-kit.mjs';
import { roomPage } from './hearth-room-check-page.mjs';

// ---- the parts, pure (models/test/hearth-room-check.test.mjs) ----
export const OLD_LINE = 45_056; // the cleanup line from 7 Dec 2026 1:53 PM (agent.mjs HEARTH_CLEAN_AT then)
export const DOOR_LINE = 65_536 - 4096 - 1024; // the door's window less the reply room it adds and the app's margin
export const LATE = 0.95; // agent-said.mjs LATE_AT
export const TRIM_SHARE = 0.45; // agent-said.mjs TRIM_TO
export const THINK_CAP = 2048; // remote.mjs HEARTH_THINK
const kOf = (s) => { const m = /^([\d.]+)(k?)$/.exec(String(s ?? '')); return m ? Number(m[1]) * (m[2] ? 1000 : 1) : null; };
export function reusedOf(r) {
  const m = /reused ([\d.]+k?) of ([\d.]+k?)/.exec(String(r?.reused ?? ''));
  return m ? { kept: kOf(m[1]), of: kOf(m[2]) } : null;
}
// The main conversation's steps on hearth (not side jobs or helpers' own sizes).
export const mainSteps = (rows) => rows.filter((r) => r?.model === 'hearth' && r.who === 'conversation');
// A whole read again: most of a long prompt was new to the server.
export const readAgain = (r) => { const u = reusedOf(r); return Boolean(u && u.of >= 8000 && u.kept < u.of * 0.5); };
// A step cut by the thinking cap: stopped by the app after minutes with nothing back (a stop of yours comes sooner, mostly).
export const thinkCut = (r) => r?.end === 'stopped' && r.secs >= 100 && r.secs <= 400;
export function measures(steps) {
  const done = steps.filter((r) => r.wroteTok > 0 && r.writeMs > 0);
  const wrote = done.reduce((n, r) => n + r.wroteTok, 0);
  const writeSecs = done.reduce((n, r) => n + r.writeMs / 1000, 0);
  const again = steps.filter(readAgain);
  const cuts = steps.filter(thinkCut);
  const servers = {};
  for (const r of steps) if (r.door) servers[r.door] = (servers[r.door] ?? 0) + 1;
  return {
    steps: steps.length,
    minutes: steps.reduce((n, r) => n + (r.secs ?? 0), 0) / 60,
    readMinutes: steps.reduce((n, r) => n + (r.readMs ?? 0) / 60000, 0),
    writeMinutes: writeSecs / 60,
    tps: writeSecs > 0 ? wrote / writeSecs : null,
    thinkShare: wrote > 0 ? done.reduce((n, r) => n + (r.thinkTok ?? 0), 0) / wrote : null,
    again: again.length,
    againShare: steps.length ? again.length / steps.length : null,
    againMinutes: again.reduce((n, r) => n + (r.readMs ?? 0) / 60000, 0),
    cuts: cuts.length,
    cutMinutes: cuts.reduce((n, r) => n + r.secs / 60, 0),
    servers,
  };
}
// What each step added to the conversation, from its prompt sizes: the rise from one step to the next, and where the size
// fell (a cleanup) or is unknown, the conversation's usual rise.
export function growthOf(steps) {
  const sizes = steps.map((r) => r.promptTok).filter((x) => x > 0);
  const rises = [];
  for (let i = 1; i < sizes.length; i++) rises.push(sizes[i] >= sizes[i - 1] ? sizes[i] - sizes[i - 1] : null);
  const known = rises.filter((x) => x != null).sort((a, b) => a - b);
  const usual = known.length ? known[Math.floor(known.length / 2)] : 0;
  return { start: sizes[0] ?? 0, rises: rises.map((x) => (x == null ? usual : x)), usual };
}
// The conversation played through a cleanup: at `line` (the model's tokens) it starts over at `restart` (notes) or is cut to
// `trimTo` (old output trimmed); each is one read of what it keeps. → { cleanups, reread, most }
export function replay({ start, rises }, { line, restart = null, trimTo = null }) {
  let size = Math.min(start, line); // a conversation opened above the line was tidied before its first step
  let cleanups = 0, reread = 0, most = size;
  for (const g of rises) {
    if (size + g > line) {
      size = restart ?? trimTo;
      cleanups++;
      reread += size;
    }
    size += g;
    most = Math.max(most, size);
  }
  return { cleanups, reread, most };
}
// The door's count of a request a token of the model's, from a refusal in the record ("about N tokens with its reply") and
// the step before it; 1.1 when the record has none.
export function doorRate(rows) {
  for (let i = 1; i < rows.length; i++) {
    const m = /about ([\d,]+) tokens with its reply/.exec(String(rows[i]?.error ?? ''));
    const before = [...rows.slice(0, i)].reverse().find((r) => r.promptTok > 0 && r.pid === rows[i].pid);
    if (m && before) return Math.max(1, (Number(m[1].replace(/,/g, '')) - 4096) / before.promptTok);
  }
  return 1.1;
}

// ---- the run ----
if (import.meta.main) {
  const o = options();
  const DIR = join(root, 'models', 'evals', 'results');
  rebuildIfAsked(o, (dir, rows, summary) => writeResultsPage(roomPage, dir, rows, summary, previousRun(dir, summary, 'hearth-room-')));
  const { recordTest, codeLabel } = await import('../../index.mjs');
  const home = process.env.AGENTIC_HOME || join(homedir(), '.agentic-coder');
  const log = o.opt('log', join(home, 'activity', 'requests.jsonl'));
  if (!existsSync(log)) { console.log(`no request record at ${log}: use the app on hearth first`); process.exit(2); }
  const appFile = join(home, 'app', 'agentic-coder');
  const since = new Date(o.opt('since', existsSync(appFile) ? statSync(appFile).mtime.toISOString() : new Date().toISOString()));
  const look = o.has('look');
  const all = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const main = mainSteps(all);
  const earlier = main.filter((r) => new Date(r.at) < since);
  const byPid = new Map(); // in the record's order, so the last one long enough is the newest
  for (const r of earlier) byPid.set(r.pid, (byPid.get(r.pid) ?? 0) + 1);
  const pid = Number(o.opt('pid', [...byPid].filter(([, c]) => c >= 30).at(-1)?.[0] ?? [...byPid].at(-1)?.[0] ?? 0));
  const before = earlier.filter((r) => r.pid === pid);
  const after = main.filter((r) => new Date(r.at) >= since);
  if (before.length < 10) { console.log(`too few hearth steps before ${since.toISOString()} to measure (${before.length})`); process.exit(2); }
  const t0 = Date.now();
  const mb = measures(before);
  const ma = after.length ? measures(after) : null;
  const rate = doorRate(all);
  const g = growthOf(before);
  // As it was: notes at 45,056 (at LATE, less a reply at the old 4,096 thinking), starting over at the usual restart (the
  // sizes that followed a fall). As it is: the door's line by its count at the record's rate, less a reply at the 2k cap,
  // old output trimmed to TRIM_TO of that.
  const falls = before.map((r) => r.promptTok).filter((x, i, a) => x > 0 && i > 0 && a[i - 1] > 0 && x < a[i - 1] * 0.6);
  const restart = falls.length ? falls.sort((a, b) => a - b)[Math.floor(falls.length / 2)] : 21_000;
  const oldLine = OLD_LINE * LATE - (2048 + 4096);
  const newLine = Math.floor(DOOR_LINE / rate);
  const was = replay(g, { line: oldLine, restart });
  const now = replay(g, { line: newLine, trimTo: Math.round(((newLine + 2048 + THINK_CAP) / LATE) * TRIM_SHARE) });
  const tps = mb.tps ?? 25;
  const cutSecs = THINK_CAP / tps;
  const rows = [
    { id: 'reread', name: 'Replay: the cleanup now reads again fewer tokens than before', ok: now.reread < was.reread, detail: `now ${Math.round(now.reread / 1000)}k in ${now.cleanups} cleanups, before ${Math.round(was.reread / 1000)}k in ${was.cleanups} (line ${Math.round(newLine / 1000)}k vs ${Math.round(oldLine / 1000)}k of the model's tokens)` },
    { id: 'door', name: "Replay: no request over the door's line by its count", ok: now.most * rate <= DOOR_LINE + 1024, detail: `the most sent ${Math.round(now.most / 1000)}k, ${Math.round((now.most * rate) / 1000)}k by the door's count (${rate.toFixed(2)} a token) against ${Math.round((DOOR_LINE + 1024) / 1000)}k` },
    { id: 'cut', name: 'A step cut at the thinking cap costs at most 100 s', ok: cutSecs <= 100, detail: `${THINK_CAP} tokens at ${tps.toFixed(1)} a second: ${Math.round(cutSecs)} s (before: ${mb.cuts} cuts, ${Math.round(mb.cutMinutes)} min, about ${mb.cuts ? Math.round((mb.cutMinutes * 60) / mb.cuts) : 0} s each)` },
  ];
  if (after.length >= 20) rows.push({ id: 'after', name: 'Your use since: fewer steps read again whole, as a share', ok: ma.againShare < mb.againShare, detail: `since ${since.toLocaleString('en-US')}: ${Math.round(ma.againShare * 100)}% of ${ma.steps} steps (${ma.cuts} cut), before ${Math.round(mb.againShare * 100)}% of ${mb.steps} (${mb.cuts} cut)` });
  for (const r of rows) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name} · ${r.detail}`);
  if (after.length < 20) console.log(`after: ${after.length} steps of your use since ${since.toLocaleString('en-US')}; the fourth check comes with 20`);
  const pass = rows.every((r) => r.ok);
  const code = codeLabel?.() ?? 'this code';
  const stamp = stampOf(new Date());
  const out = join(DIR, `hearth-room-${stamp}`);
  mkdirSync(out, { recursive: true });
  const at = new Date();
  const summary = {
    name: 'hearth room check', code, pid, since: since.toISOString(), started: new Date(t0).toISOString(), finished: new Date().toISOString(), secs: (Date.now() - t0) / 1000,
    checks: rows.length, of: rows.length, passed: rows.filter((r) => r.ok).length, pass, stopped: false, before: mb, after: ma, afterSteps: after.length,
    replay: { was, now, oldLine, newLine, restart, rate, usual: g.usual, steps: g.rises.length + 1 },
    label: 'This run', sub: `${at.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} ${pad(at.getHours())}:${pad(at.getMinutes())} · ${code}`,
    page: look ? '' : `tests/agentic-coder-hearth-room-${stamp}.html`,
  };
  writeFileSync(join(out, 'rows.json'), JSON.stringify(rows, null, 2));
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
  if (look) console.log('a look only: no results page, no line in the test record');
  else {
    writeResultsPage(roomPage, out, rows, summary, previousRun(out, summary, 'hearth-room-'));
    console.log(`results page: ${summary.page}`);
    recordTest({
      kind: 'other', model: 'remote:hearth', name: 'hearth room check', code, passed: summary.passed, total: rows.length, secs: summary.secs, part: false,
      result: pass ? 'pass' : 'fail', bar: 'replay: fewer tokens read again than the cleanup before and none over the door’s line; a thinking cut at most 100 s; with 20 steps of use since, fewer whole reads again',
      note: `before ${mb.steps} steps, ${mb.again} read again (${Math.round(mb.againMinutes)} min), ${mb.cuts} cut (${Math.round(mb.cutMinutes)} min); replay ${Math.round(was.reread / 1000)}k → ${Math.round(now.reread / 1000)}k read again; after ${after.length} steps`, raw: rawOf(out), page: summary.page,
    });
  }
  console.log(`hearth room check: ${pass ? 'PASSED' : 'FAILED'}`);
  process.exit(pass ? 0 : 1);
}
