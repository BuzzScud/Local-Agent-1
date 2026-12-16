// Harness old vs new (15 Dec 2026, the small-model harness review): the same tasks on the same model twice, first with
// every change of that round off (AGENTIC_HARNESS=old), then as the code is now, each through bench/run.mjs; then one
// summary with the harness's own numbers beside pass/fail (terminal/src/agent/agent-harness.mjs): false done, tool calls,
// shell looks, reads again, the characters of results, repaired calls, the app's nudges, notes when memory filled, the
// peak of the memory and the first request's size. A harness change is judged by these, not by pass/fail alone (the
// Practice 28 passes 28 of 28 on Qwen 3.5 9B either way).
//   node models/evals/tools/harness-ab.mjs --model qwen [--set harness|hard|28] [--only 41,42] [--reps 2]
//        [--new AGENTIC_PROMPT_PROFILE=small,AGENTIC_DONE_TOOL=on] [--old AGENTIC_HARNESS=old] [--order old,new]
//        [--out dir] [--no-record] [--dry] [-- <more bench/run.mjs arguments, e.g. --remote <address> --remote-model <name>>]
//   --new / --old: the switches each side runs with (comma separated). By default old is AGENTIC_HARNESS=old and new is
//                  nothing set; to try one of the round's A/B choices, name it on the new side.
//   --from <dir>: the summary from two runs already made (<dir>/old, <dir>/new), no model.
// From a worktree, AGENTIC_REPO=~/Desktop/PROJECTS/agentic-coder sends the raw runs to the main folder's models/.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { MODELS, DEFAULT_MODEL, modelFolder, recordTest, codeLabel } from '../../index.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const home = process.env.AGENTIC_REPO ?? root;
const all = process.argv.slice(2);
const dash = all.indexOf('--');
const args = dash >= 0 ? all.slice(0, dash) : all;
const extra = dash >= 0 ? all.slice(dash + 1) : [];
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const model = MODELS[opt('model', DEFAULT_MODEL)];
if (!model) { console.error(`no model "${opt('model')}"; one of: ${Object.keys(MODELS).join(', ')}`); process.exit(2); }
const set = opt('set', 'harness');
const only = opt('only', null);
const reps = Number(opt('reps', 1)) || 1;
const order = opt('order', 'old,new').split(',');
const envOf = (s) => Object.fromEntries(String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }));
const sides = { old: envOf(opt('old', 'AGENTIC_HARNESS=old')), new: envOf(opt('new', '')) };
const from = opt('from', null);
const noRecord = args.includes('--no-record');

const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
const out = from ?? opt('out') ?? join(home, 'models', basename(modelFolder(model)), 'results', `harness-ab-${stamp}`);
const benchArgs = (v) => [join(root, 'models', 'evals', 'bench', 'run.mjs'), '--model', model.id, '--think', 'off',
  ...(only ? ['--only', only] : ['--set', set]), ...(reps > 1 ? ['--reps', String(reps)] : []), '--out', join(out, v), '--no-record', ...extra];
if (args.includes('--dry')) { for (const v of order) console.log(`${v}: ${Object.entries(sides[v]).map(([k, x]) => `${k}=${x}`).join(' ')} ${[process.execPath, ...benchArgs(v)].join(' ')}`); process.exit(0); }

let child = null;
let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { if (stopping) process.exit(130); stopping = true; child?.kill('SIGTERM'); });

function runSide(v) {
  return new Promise((resolve) => {
    console.log(`\n== ${v}: ${Object.entries(sides[v]).map(([k, x]) => `${k}=${x}`).join(' ') || 'as the code is now'}`);
    child = spawn(process.execPath, benchArgs(v), { stdio: 'inherit', env: { ...process.env, AGENTIC_HARNESS: '', ...sides[v] } });
    child.on('close', (code) => { child = null; resolve(code); });
  });
}

if (!from) {
  mkdirSync(out, { recursive: true });
  for (const v of order) { if (stopping) break; await runSide(v); }
}

// One side's rows (bench/run.mjs summary.json), and its sums.
function rowsOf(v) {
  const f = join(out, v, 'summary.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).results ?? [] : [];
}
export function sumsOf(rows) {
  const h = (r) => r.harness ?? {};
  const add = (f) => rows.reduce((n, r) => n + (Number(f(r)) || 0), 0);
  const bag = (k) => rows.reduce((n, r) => n + Object.values(h(r)[k] ?? {}).reduce((a, b) => a + b, 0), 0);
  return {
    runs: rows.length, passed: rows.filter((r) => r.pass).length, secs: Math.round(add((r) => r.secs)),
    falseDone: rows.filter((r) => r.falseDone).length,
    calls: add((r) => h(r).calls), steps: add((r) => h(r).steps), shellLooks: add((r) => h(r).shellLooks), looks: add((r) => h(r).looks),
    readsAgain: add((r) => h(r).readsAgain), readsPaged: add((r) => h(r).readsPaged), resultChars: add((r) => h(r).resultChars),
    repairs: bag('repairs'), nudges: bag('nudges'), notes: add((r) => h(r).notes), testRuns: add((r) => h(r).testRuns),
    peakShare: rows.length ? Math.max(...rows.map((r) => h(r).peakShare ?? 0)) : 0,
    firstPromptTokens: rows.length ? Math.round(add((r) => h(r).firstPromptTokens) / rows.length) : 0,
  };
}
const old = sumsOf(rowsOf('old'));
const fresh = sumsOf(rowsOf('new'));
const LABELS = { passed: 'passed', falseDone: 'false done', calls: 'tool calls', steps: 'model steps', shellLooks: 'shell looks', readsAgain: 'reads of the same part again', readsPaged: 'reads of another part', resultChars: 'characters of results', repairs: 'repaired calls', nudges: "the app's nudges", notes: 'notes when memory filled', testRuns: 'test runs', peakShare: 'peak of the memory', firstPromptTokens: 'first request (tokens)', secs: 'seconds' };
console.log(`\nHarness old vs new on ${model.name}${extra.length ? ` (${extra.join(' ')})` : ''}: ${old.runs} and ${fresh.runs} runs`);
for (const [k, label] of Object.entries(LABELS)) console.log(`  ${label.padEnd(32)} ${String(old[k]).padStart(9)} → ${String(fresh[k]).padEnd(9)}`);
const perTask = {};
for (const v of ['old', 'new']) for (const r of rowsOf(v)) (perTask[r.task] ??= { old: [], new: [] })[v].push({ pass: r.pass, falseDone: Boolean(r.falseDone), secs: r.secs, calls: r.harness?.calls ?? null, shellLooks: r.harness?.shellLooks ?? null });
writeFileSync(join(out, 'harness-ab.json'), JSON.stringify({ model: model.id, extra, sides, set: only ? null : set, only, reps, old, new: fresh, perTask, code: codeLabel?.() ?? null, at: new Date().toISOString() }, null, 1));
console.log(`\nsaved ${join(out, 'harness-ab.json')}`);
// The rule, written before the first run: the new harness holds when it passes at least as many, has no more false
// done, and makes fewer tool calls.
const holds = fresh.runs > 0 && fresh.passed >= old.passed && fresh.falseDone <= old.falseDone && fresh.calls <= old.calls;
if (!noRecord && old.runs && fresh.runs) recordTest({ kind: 'tasks', model: model.id, name: 'Harness old vs new', passed: fresh.passed, total: fresh.runs, secs: old.secs + fresh.secs, result: holds ? 'pass' : 'fail',
  note: `old ${old.passed}/${old.runs}, ${old.calls} calls, ${old.shellLooks} shell looks, ${old.falseDone} false done · new ${fresh.passed}/${fresh.runs}, ${fresh.calls} calls, ${fresh.shellLooks} shell looks, ${fresh.falseDone} false done${Object.keys(sides.new).length ? ` · new side: ${Object.entries(sides.new).map(([k, x]) => `${k}=${x}`).join(' ')}` : ''}`, raw: out });
process.exit(holds ? 0 : 1);
