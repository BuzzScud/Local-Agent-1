// Harness replay (16 Dec 2026, step 5 of the small-model harness): what the harness would add to conversations already had,
// with no model. Each saved conversation's tool calls and their results go through a bare Agent's observeResult, one
// request at a time, as agent-step.mjs runTool does live: the looks nudges that would fire, the status notes, the
// characters they add beside the characters of the results, the shell looks and the files read again.
//   node models/evals/tools/harness-replay.mjs [--dir ~/.agentic-coder/sessions] [--model qwen] [--days 30] [--limit 200]
//        [--json] [--no-record]
//   --model: the model whose size decides what is on (a small one gets the status lines; every model but Claude the nudge).
import { readdirSync, readFileSync, statSync, existsSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes(`--${n}`);
process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-replay-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { Agent } = await import('../../../terminal/index.mjs');
const { MODELS, DEFAULT_MODEL, recordTest } = await import('../../index.mjs');

// The saved conversations: every .json under dir (a folder of folders, as ~/.agentic-coder/sessions keeps them).
export function sessionFiles(dir, { days = 30, limit = 200 } = {}) {
  const since = Date.now() - days * 86400e3;
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) { if (n !== 'archive') walk(p); } else if (n.endsWith('.json') && st.mtimeMs >= since) out.push({ p, at: st.mtimeMs });
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort((a, b) => b.at - a.at).slice(0, limit).map((x) => x.p);
}

// A tool result read as an error: the app's own words for one (agent-step.mjs), a failed exit, or "Error:" first.
const looksFailed = (text) => /^(Error|error:)|exit code [1-9]|\bexit [1-9]\d*\b|✗|FAIL\b/m.test(String(text ?? '').slice(0, 4000));
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('') : '');

// One conversation through the harness. → { requests, calls, looks, shellLooks, readsAgain, nudges, statusNotes,
// resultChars, addedChars }
export function replay(messages, model, cwd = tmpdir()) {
  const agent = new Agent({ url: 'http://127.0.0.1:1', model, cwd, system: 'x', memory: false, flows: false });
  const row = { requests: 0, calls: 0, looks: 0, shellLooks: 0, readsAgain: 0, nudges: 0, statusNotes: 0, resultChars: 0, addedChars: 0 };
  const results = new Map();
  for (const m of messages) if (m?.role === 'tool' && m.tool_call_id) results.set(m.tool_call_id, m);
  for (const m of messages) {
    if (m?.role === 'user' && !String(textOf(m.content)).startsWith('[')) {
      agent.turn = { request: textOf(m.content).slice(0, 2000), steps: 0 };
      row.requests++;
      continue;
    }
    if (m?.role !== 'assistant' || !Array.isArray(m.tool_calls) || !agent.turn) continue;
    agent.turn.steps++;
    for (const c of m.tool_calls) {
      const r = results.get(c.id);
      if (!r) continue;
      const text = textOf(r.content);
      const added = agent.observeResult({ id: c.id, name: c.function?.name, args: c.function?.arguments ?? '{}' }, { text, error: looksFailed(text) });
      row.addedChars += added.length;
      if (added.includes('looks since the last change') || added.includes('looks so far')) row.nudges++;
    }
  }
  const t = agent.tallyNow();
  Object.assign(row, { calls: t.calls, looks: t.looks, shellLooks: t.shellLooks, readsAgain: t.readsAgain, statusNotes: t.statusNotes, resultChars: t.resultChars });
  return row;
}

export function sum(rows) {
  const s = { conversations: rows.length, requests: 0, calls: 0, looks: 0, shellLooks: 0, readsAgain: 0, nudges: 0, statusNotes: 0, resultChars: 0, addedChars: 0 };
  for (const r of rows) for (const k of Object.keys(s)) if (k !== 'conversations') s[k] += r[k] ?? 0;
  s.addedShare = s.resultChars ? Math.round((s.addedChars / s.resultChars) * 1000) / 10 : 0;
  return s;
}

if (import.meta.main) {
  const dir = opt('dir', join(homedir(), '.agentic-coder', 'sessions'));
  const model = MODELS[opt('model', DEFAULT_MODEL)];
  if (!model) { console.error(`no model "${opt('model')}"; one of: ${Object.keys(MODELS).join(', ')}`); process.exit(2); }
  const t0 = Date.now();
  const rows = [];
  for (const f of sessionFiles(dir, { days: Number(opt('days', 30)), limit: Number(opt('limit', 200)) })) {
    try { const s = JSON.parse(readFileSync(f, 'utf8')); if (Array.isArray(s.messages)) rows.push(replay(s.messages, model)); } catch { /* a file being written, or not a conversation */ }
  }
  const s = sum(rows);
  if (flag('json')) console.log(JSON.stringify(s));
  else {
    console.log(`Harness replay on ${s.conversations} saved conversations (${model.name ?? model.id}, ${dir})`);
    for (const [k, v] of Object.entries({ Requests: s.requests, 'Tool calls': s.calls, Looks: s.looks, 'Shell looks': s.shellLooks, 'Files read again': s.readsAgain, 'Looks nudges that would fire': s.nudges, 'Status notes': s.statusNotes, 'Result characters': s.resultChars, 'Characters the harness adds': s.addedChars, 'Added, of results': `${s.addedShare}%` })) console.log(`  ${k.padEnd(30)} ${v}`);
  }
  if (!flag('no-record') && s.conversations) recordTest({ kind: 'other', name: 'Harness replay', model: model.id, secs: (Date.now() - t0) / 1000, result: 'pass', note: `${s.conversations} conversations · ${s.calls} calls · ${s.nudges} nudges · ${s.statusNotes} status notes · +${s.addedShare}% characters` });
}
