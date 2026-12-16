// The harness's own record of a run, and what it tells a model as it works (15 Dec 2026, the small-model harness review:
// ~/Desktop/agentic-coder-hearth-small-model-harness-review-2026-12-15.html). Measured on 150 saved conversations that day:
// a median of 9 tool calls a request but 57 at the 90th percentile; 42% of the shell commands only looked (cat, grep,
// ls, sed -n), 50% behind hearth's door; 31% of the Reads opened a file again with nothing changed in between.
//
// Three things live here, all at the end of a tool's result, so nothing before it changes (hearth holds the top of the
// prompt, and every server keeps what it has read):
//  - the tally: what a run did that pass/fail cannot show (false "done", repaired calls, the app's nudges, notes when
//    memory filled, the peak of the memory, the characters of results, looks, shell looks, reads again). headless.mjs
//    hands it to the Arena (battle/run-one.mjs), so a harness change has numbers that move;
//  - the status lines ("Where things stand"): the request, the files changed, the last test and how it ended, the open
//    step of the plan, the looks since the last change. Every STATUS_EVERY results and after a change or a test run,
//    for the models abilities.mjs gives statusNote (every small model, and hearth), on any server;
//  - the looks nudge: after LOOKS_NUDGE looks with nothing changed, one line says to act or ask. Shell looks still run as
//    typed (the owner's pick: no refusal, no swap to Read); this is the steer.
// Its methods are put on Agent.prototype by agent.mjs, so this is the Agent: every this.x() is the agent's own.
import { splitCommand, runsTests } from '../shared/command-words.mjs';
import { AUTO, asksForWork } from './agent-said.mjs';
import { firstFailure } from '../tools/run.mjs';
import { textHash } from './tools.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// A window of this many tokens or fewer is a small one (agent.mjs maxResultChars, agent-room.mjs early tidy).
export const SMALL_WINDOW = 32768;
// Where a small model's memory starts to be tidied in a small window (agent-room.mjs roomAt), against 0.95 otherwise.
export const EARLY_AT = 0.7;
// The checks that hold a "done" to what happened (agent.mjs hook): they run on lean too, where doneCheckOf says.
export const DONE_HOOKS = new Set(['tests', 'results', 'said-done']);
// The tools a small model's list leaves out (agent.mjs ownTools): the least used in the saved conversations.
export const SMALL_TOOLS_OFF = ['Map', 'CodeSearch', 'Rename', 'TestFirst', 'LSP', 'NotebookEdit', 'Database'];
export const STATUS_EVERY = 4;
export const LOOKS_NUDGE = 8;

const LOOK_TOOLS = new Set(['Read', 'Search', 'List', 'Map', 'CodeSearch', 'LSP', 'Outline']);
const CHANGE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Rename', 'apply_patch']);
// A shell command that only looks: every part of it is one of these (an optional cd first).
const LOOK_WORD = /^(?:cat|head|tail|less|more|sed\s+-n|grep|egrep|fgrep|rg|ag|ack|ls|find|tree|wc|awk|nl|file|stat|du|pwd|which|echo)\b/;
export function looksOnly(command) {
  const s = splitCommand(String(command ?? ''));
  if (s.nested || s.background) return false;
  const parts = s.parts.map((p) => p.trim()).filter(Boolean).filter((p) => !/^cd\s/.test(p));
  return parts.length > 0 && parts.every((p) => LOOK_WORD.test(p) && !/(?:^|\s)>{1,2}\s*\S/.test(p) && !/\s-i\b/.test(p));
}

export const freshTally = () => ({
  calls: 0, steps: 0, resultChars: 0, looks: 0, shellLooks: 0, readsAgain: 0, readsPaged: 0, changes: 0, testRuns: 0,
  repairs: {}, nudges: {}, notes: 0, trims: 0, summaries: 0, peakShare: 0, firstPromptTokens: null, statusNotes: 0,
});

// A command as it is compared: its spaces made single.
const normCmd = (c) => String(c ?? '').replace(/\s+/g, ' ').trim();
const argsOf = (call) => { try { return JSON.parse(call?.args || '{}') ?? {}; } catch { return {}; } };

export class HarnessPart {
  // One more of a kind the run did (repair: how a call was mended; nudge: a note the app sent back; …).
  count(kind, sub = null) {
    this.tally ??= freshTally();
    if (sub) { const bag = this.tally[kind] ?? (this.tally[kind] = {}); bag[sub] = (bag[sub] ?? 0) + 1; } else this.tally[kind] = (this.tally[kind] ?? 0) + 1;
  }
  tallyNow() { const t = this.tally ?? freshTally(); return { ...t, repairs: { ...t.repairs }, nudges: { ...t.nudges } }; }
  // The memory's share after a step (the highest kept), and the first request's size.
  tallyStep(promptTokens) {
    this.tally ??= freshTally();
    this.tally.steps++;
    if (this.tally.firstPromptTokens == null && promptTokens > 0) this.tally.firstPromptTokens = promptTokens;
    const share = this.ctx > 0 ? this.estNow() / this.ctx : 0;
    if (share > this.tally.peakShare) this.tally.peakShare = Math.round(share * 1000) / 1000;
    // The app's own notes sent back since the last step, counted by their first words (a nudge each).
    this.nudgeSeen ??= new WeakSet();
    for (const m of this.messages) {
      if (this.nudgeSeen.has(m)) continue;
      this.nudgeSeen.add(m);
      if (m.role === 'user' && typeof m.content === 'string' && m.content.startsWith(AUTO)) this.count('nudges', nudgeKind(m.content));
    }
  }

  // This message's watch: what was looked at, changed and tested, for the status lines and the looks nudge.
  watchNow() {
    if (!this.watch || this.watch.turn !== this.turn) this.watch = { turn: this.turn, looks: 0, results: 0, reads: new Map(), changed: [], lastTest: null, changedSinceTest: false, badInRow: 0, runs: [], changeSeq: 0, nudgedAt: 0, lastStatus: 0 };
    return this.watch;
  }

  // After each tool result: counted, and the lines to add to its end (or '').
  observeResult(call, out) {
    if (!call || !out || this.isHelper) return '';
    this.tally ??= freshTally();
    const t = this.tally;
    const w = this.watchNow();
    const name = call.name;
    const args = argsOf(call);
    t.calls++;
    w.results++;
    if (!out.badCall) w.badInRow = 0;
    t.resultChars += String(out.text ?? '').length;
    let event = null;
    if (CHANGE_TOOLS.has(name) && !out.error) {
      t.changes++;
      w.looks = 0;
      w.nudgedAt = 0;
      const p = String(args.path ?? args.file_path ?? '').trim();
      if (p && !w.changed.includes(p)) w.changed.push(p);
      w.changedSinceTest = Boolean(w.lastTest);
      w.changeSeq++;
      for (const k of w.reads.keys()) if (!p || k === p) w.reads.delete(k);
      if (p) this.readHashes?.delete(resolve(this.cwd, p));
      event = 'change';
    }
    if (name === 'Bash' && !out.badCall) w.runs.push({ command: normCmd(args.command), ok: !out.error, seq: w.changeSeq });
    if (event) {
      // a change: counted above
    } else if (name === 'Bash' && runsTests(args.command ?? '')) {
      t.testRuns++;
      w.changedSinceTest = false;
      w.lastTest = { command: String(args.command).slice(0, 120), ok: !out.error, fail: out.error ? firstFailure(out.text) : '', at: this.turn?.steps ?? 0 };
      event = 'test';
    } else if (LOOK_TOOLS.has(name) || (name === 'Bash' && looksOnly(args.command))) {
      t.looks++;
      w.looks++;
      if (name === 'Bash') t.shellLooks++;
      if (name === 'Read') {
        const p = String(args.path ?? '').trim();
        // What the file held when it was read: an edit by line numbers is held to it (tools.mjs byLines).
        if (p && !out.error) { try { (this.readHashes ??= new Map()).set(resolve(this.cwd, p), textHash(readFileSync(resolve(this.cwd, p), 'utf8'))); } catch { /* not a file of the folder */ } }
        const part = `${args.offset ?? ''}|${args.limit ?? ''}|${args.find ?? ''}`;
        const seen = w.reads.get(p);
        if (seen) { if (seen.has(part)) t.readsAgain++; else t.readsPaged++; seen.add(part); } else if (p) w.reads.set(p, new Set([part]));
      }
    }
    const lines = [];
    if (w.looks >= LOOKS_NUDGE && w.looks - w.nudgedAt >= LOOKS_NUDGE && this.looksNudgeOn()) {
      w.nudgedAt = w.looks;
      this.count('nudges', 'looks');
      lines.push(asksForWork(this.turn?.request ?? '')
        ? `(${w.looks} looks since the last change, and nothing changed yet. If you know enough, make the change now; if something you need is missing, Ask the user. Read only what is still missing.)`
        : `(${w.looks} looks so far. If you can answer now, answer; read only what is still missing.)`);
    }
    if (this.statusOn() && (event || w.results - w.lastStatus >= STATUS_EVERY)) {
      w.lastStatus = w.results;
      t.statusNotes++;
      lines.push(this.statusLines());
    }
    return lines.length ? `\n\n${lines.join('\n\n')}` : '';
  }

  // The status lines: plain, at most seven, the same shape every time.
  statusLines() {
    const w = this.watchNow();
    const req = String(this.turn?.request ?? '').replace(/^\[[^\]]*\]\s*/, '').split('\n').find((l) => l.trim())?.trim() ?? '';
    const limit = Number.isFinite(this.maxSteps) && this.maxSteps > 0 ? ` of ${this.maxSteps}` : '';
    const open = (this.todos ?? []).find((x) => x.status !== 'done');
    const test = w.lastTest
      ? `${w.lastTest.command} → ${w.lastTest.ok ? 'passed' : `FAILED${w.lastTest.fail ? `: ${w.lastTest.fail}` : ''}`}${w.changedSinceTest ? ' (files changed since: run it again)' : ''}`
      : w.changed.length ? 'none run since your change' : 'none run yet';
    return [
      `[Where things stand · step ${(this.turn?.steps ?? 0) + 1}${limit}]`,
      `- Request: ${req.length > 140 ? `${req.slice(0, 139)}…` : req}`,
      `- Changed: ${w.changed.length ? w.changed.slice(-6).join(', ') : 'nothing yet'}`,
      `- Last test: ${test}`,
      ...(open ? [`- Next in your plan: ${open.text}`] : []),
      `- Looks since the last change: ${w.looks}`,
    ].join('\n');
  }

  // A bad call (arguments that do not parse, a field missing, no such tool): from the second in a row, one line with the
  // call written out whole, each field holding what it is for (15 Dec 2026: a cheap repair that needs no second model call
  // and fits every model). '' for the first.
  badCallShape(name) {
    const w = this.watchNow();
    w.badInRow = (w.badInRow ?? 0) + 1;
    if (w.badInRow < 2 || process.env.AGENTIC_HARNESS === 'old') return '';
    const def = (this.tools?.() ?? []).find((t) => t.function?.name === name)?.function;
    if (!def) return '';
    this.count('repairs', 'shape-shown');
    const props = def.parameters?.properties ?? {};
    const fields = (def.parameters?.required ?? Object.keys(props).slice(0, 2)).map((k) => `"${k}": ${placeholder(k, props[k])}`);
    return `\nWrite the call exactly in this shape, with your values in place of the <…> parts (a quote or a backslash inside a value is written \\" or \\\\):\n${name} {${fields.join(', ')}}`;
  }

  // ---- The Done tool (15 Dec 2026, the small-model harness review: "done" was a phrase the app read, not a step it
  // checked). Offered with AGENTIC_DONE_TOOL=on (an A/B decides the default). The model ends its work with Done, naming
  // the commands that show it works; the app holds them to what ran: after a change, at least one command must have
  // passed after the last change, and every command named must have run and passed. Accepted, its summary is the answer.
  doneToolOn() { return !this.isHelper && process.env.AGENTIC_DONE_TOOL === 'on' && process.env.AGENTIC_HARNESS !== 'old'; }
  doneCall(call) {
    const w = this.watchNow();
    const args = argsOf(call);
    const summary = String(args.summary ?? args.answer ?? '').trim();
    const checks = (Array.isArray(args.checks) ? args.checks : typeof args.checks === 'string' && args.checks.trim() ? [args.checks] : []).map(normCmd).filter(Boolean);
    if (!summary) return { text: 'Done needs "summary": what you did and what it means for the user, in plain words. Send Done again with it.', error: true, badCall: true };
    const after = w.runs.filter((r) => r.seq === w.changeSeq);
    const refuse = (why) => { this.count('nudges', 'done-refused'); return { text: `Not accepted yet: ${why} Then call Done again.`, error: true }; };
    const notRun = checks.filter((c) => !w.runs.some((r) => r.command === c));
    if (notRun.length) return refuse(`${notRun.map((c) => `"${c}"`).join(', ')} ${notRun.length === 1 ? 'was' : 'were'} not run in this request. Run ${notRun.length === 1 ? 'it' : 'them'}, or leave ${notRun.length === 1 ? 'it' : 'them'} out of checks.`);
    const failed = checks.filter((c) => { const last = [...w.runs].reverse().find((r) => r.command === c); return last && !last.ok; });
    if (failed.length) return refuse(`${failed.map((c) => `"${c}"`).join(', ')} failed the last time it ran. Fix the cause and run it again.`);
    if (w.changed.length && !after.some((r) => r.ok)) return refuse(`you changed ${w.changed.slice(-4).join(', ')}, and no command has passed since your last change. Run the test that covers it${this.turn?.check ? ` (${this.turn.check})` : ''}, and read what it prints.`);
    this.count('doneAccepted');
    return { text: 'Accepted: your summary goes to the user as your answer.', stop: 'done', doneSummary: summary };
  }

  statusOn() {
    const v = String(process.env.AGENTIC_STATUS ?? 'auto').toLowerCase();
    if (v === 'off' || process.env.AGENTIC_HARNESS === 'old') return false;
    if (v === 'on') return true;
    return Boolean(this.can().statusNote);
  }
  // The looks nudge: every model but Claude (which keeps the lean harness), unless AGENTIC_LOOKS_NUDGE=off.
  looksNudgeOn() { return process.env.AGENTIC_LOOKS_NUDGE !== 'off' && process.env.AGENTIC_HARNESS !== 'old' && (!this.can().claude || process.env.AGENTIC_LOOKS_NUDGE === 'on'); }
}

// A note the app sent back, named by its first words (the kinds the Arena shows).
export function nudgeKind(text) {
  const t = String(text).slice(AUTO.length).trim().toLowerCase();
  if (/tests? fail|named check fails|check fails/.test(t)) return 'tests-failed';
  if (/no file (was )?changed|nothing (was )?changed|did not change/.test(t)) return 'said-done';
  if (/last run of the checks|says all passed|all pass/.test(t)) return 'results';
  if (/could not read the tool call|not valid json|send the call again/.test(t)) return 'bad-call';
  if (/memory|your own notes/.test(t)) return 'memory';
  if (/do it now|make the change now|run it now|you said you would/.test(t)) return 'next-step';
  if (/reply to the user now|empty/.test(t)) return 'empty';
  if (/same step|stuck|three errors/.test(t)) return 'stuck';
  return 'other';
}

// What a field of a call holds, as the shape line shows it.
function placeholder(key, prop = {}) {
  if (prop.type === 'array') return '["<one>", "<another>"]';
  if (prop.type === 'boolean') return 'true';
  if (prop.type === 'integer' || prop.type === 'number') return '1';
  const what = String(prop.description ?? key).split(/[.:(]/)[0].trim().toLowerCase().slice(0, 40) || key;
  return `"<${what}>"`;
}

export const DONE_TOOL_DEF = {
  name: 'Done',
  description: 'End your work with this when it is finished. summary: what you did or found and what it means for the user, in plain words; it is shown to the user as your answer. checks: the commands you ran that show it works, each exactly as you ran it (after a change, at least one must have passed after your last change). Example: {"summary": "Fixed the tax rounding in cart.mjs; the cart tests pass.", "checks": ["npm test -- test/cart.test.mjs"]}',
  parameters: { type: 'object', properties: { summary: { type: 'string', description: 'What you did or found, in plain words' }, checks: { type: 'array', items: { type: 'string' }, description: 'The commands that show it works, as you ran them' } }, required: ['summary'] },
};
