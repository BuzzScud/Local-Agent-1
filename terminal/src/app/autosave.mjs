// The memory learns after a task (src/agent/lessons.mjs). By default it ASKS
// first (settings.json "memorySave": "ask"; "auto" saves on its own, as below):
//   - a little after a task ends, in the background, on the side slot; the
//     moment you send a message the save stops and waits for the next pause;
//   - when the window closes, a second look: every turn of the conversation
//     is read again, slowly, by a small process of its own (`coding
//     memory-save <job>`) after the window is gone (the user's pick, 30 Sep
//     2026, in place of the night review). Asking first, what it would save
//     is kept (a .pending file) and asked about at the next start in that
//     folder; saving on its own, it saves and leaves a line for the next start.
// After every answer, too (19 Oct 2026, the owner: "ensure the agentic coder updates memory after
// every result"; their picks: a note plus the facts, right after each answer): the answer's note is
// written at once (agent/notes.mjs), the facts save starts with no pause, on a service even while the
// next message runs, and one line under the answer says what was noted and saved, "no new facts"
// included (before, a save that kept nothing said nothing). Notes past two weeks are read once for what
// still matters and folded away (fold).
// AGENTIC_MEMORY_SAVE=off turns saving on its own off ("update memory" still
// works); "memory": false in settings.json turns the whole memory off.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { HOME, ModelServer, LINGER_SECS, stopIdleServers, runningServer, modelById, MODELS, DEFAULT_MODEL, Embedder, embedderReady, readRecord, connectRemote, endpointOf } from '../../../models/index.mjs';
import { loadSettings } from './store.mjs';
import { saveLessons, seedMemory, worthSaving, saveLine, proposeSave, applySave, shownOf, rememberDeclined } from '../agent/lessons.mjs';
// normText: one any-language matcher for facts (the audit, 18 Nov 2026: a-z only made every non-Latin fact the same).
import { memoryDirs, countDay, readFacts, normText } from '../agent/facts.mjs';
import { writeNote, dueNotes, readNote, foldNote } from '../agent/notes.mjs';
import { noted, notedAs } from '../quiet.mjs';


export const memoryOn = (settings = {}) => settings.memory !== false && process.env.AGENTIC_NO_MEMORY !== '1';
// How a save is made: 'ask' (the default, the user's pick on 28 Sep 2026),
// 'auto' (saves unasked) or 'off'. AGENTIC_MEMORY_SAVE wins over settings.json.
export function saveModeOf(settings = {}) {
  const env = process.env.AGENTIC_MEMORY_SAVE;
  return env === 'on' || env === 'auto' ? 'auto' : env === 'ask' ? 'ask' : env === 'off' ? 'off' : (settings.memorySave ?? 'ask');
}
const savingOn = () => process.env.AGENTIC_MEMORY_SAVE !== 'off';
const JOBS = () => join(process.env.AGENTIC_HOME ?? HOME, 'memory-jobs');
const WAIT_MS = 10_000; // a pause this long after a task starts a save
// A job file that does not parse may still be being written (it is written with writeFileSync, not in one step): it is
// left alone, and removed only once it is older than this (the audit of 18 Nov 2026: one being written was deleted).
const HALF_WRITTEN_MS = 60_000;
const dropIfOld = (file) => { try { if (Date.now() - statSync(file).mtimeMs > HALF_WRITTEN_MS) rmSync(file, { force: true }); } catch { /* gone already */ } };

// The conversation as the save reads it: what was said, without tool output.
const slim = (messages) => messages.filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()).slice(-40).map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }));
// How this program starts itself again: the one-file app, or bun with the source.
const self = () => (process.env.AGENTIC_BIN ? [process.env.AGENTIC_BIN] : /(^|\/)bun$/.test(process.execPath) ? [process.execPath, process.argv[1]] : [process.execPath]);

export class AutoSave {
  // say(text, tone): one line on the screen, dim unless a save failed. sessions: where this folder's
  // earlier conversations are, for the first-use reading.
  constructor({ agent, ask = null, say = () => {}, waitMs = WAIT_MS, sessionsDir = null }) {
    Object.assign(this, { agent, ask, say, waitMs, sessionsDir, timer: null, abort: null, running: null, noted: [], again: false });
  }

  // When the model decides (agent/way.mjs), it saves with its Remember tool as it works: the
  // app's second look at quit and the first-use reading stay off.
  get on() { return Boolean(this.agent.memory) && savingOn() && this.agent.way !== 'model'; }
  // The save after each round runs whoever decides (9 Oct 2026, the owner: "auto updates memory after
  // each round is done"): a model that decides (Claude) gets it too, on top of its own Remember.
  get afterTaskOn() { return Boolean(this.agent.memory) && savingOn(); }
  // A service (Claude, OpenAI-style, Ollama) takes the save's call beside the conversation; a llama.cpp
  // server (this Mac's, or `coding serve`) needs its side slot, as its one slot is the conversation's.
  get onService() { const kind = endpointOf(this.agent.url)?.kind; return Boolean(kind) && kind !== 'llama'; }
  // Mid-conversation saves need the side slot or a service; without either (a shared or a
  // given server) the save waits for the window to close. On a service it runs beside the next
  // message (19 Oct 2026); a llama.cpp server's side slot is the agent's own checks' too, so there it
  // waits for the reply to end, as before.
  get canRunNow() { return this.afterTaskOn && (this.agent.slots?.side !== undefined || this.onService) && (this.onService || !this.agent.busy) && !this.running; }
  dirs() { return memoryDirs(this.agent.cwd, this.agent.memory?.home ?? undefined); }

  // On a service each round that ended is read (lessons.mjs worthSaving every); a llama.cpp
  // server's side slot keeps the cheaper rule (a round that taught nothing new is skipped).
  get worth() { return worthSaving(this.agent.lessons, { every: this.onService }); }

  // An answer ended (the agent's 'settled'): its note now, and the facts save at once.
  settled(lesson) {
    this.note(lesson);
    this.schedule(0);
  }

  // Written by the app, no model call (notes.mjs). Practice work is never noted, as it is never saved.
  note(lesson) {
    if (!lesson || lesson.practice || !this.agent.memory || !savingOn()) return;
    try { writeNote(this.dirs(), lesson); this.noted.push(lesson.request); }
    catch (e) { this.say(`Memory: this answer's note was not written · ${String(e?.message ?? e).replace(homedir(), '~')}`, 'warn'); }
  }

  // The one line under an answer: what was noted, then what the save kept (out), or "no new facts".
  sayNoted(out = null, tone = 'dim') {
    if (!this.noted.length) { const line = out ? saveLine(out) : ''; if (line) this.say(line, tone); return; }
    const last = String(this.noted.at(-1) ?? '').replace(/\s+/g, ' ').trim();
    const more = this.noted.length - 1;
    this.noted = [];
    const head = `Memory: noted "${last.length > 60 ? `${last.slice(0, 59)}…` : last}"${more ? ` and ${more} more` : ''}`;
    if (!out) { this.say(head, tone); return; }
    if (out.skipped) { this.say(`${head} · facts not saved (you said no) · /update memory saves what matters at any time`, tone); return; }
    if (out.later) { this.say(`${head} · its facts are asked about at the next pause`, tone); return; }
    const line = saveLine(out);
    this.say(line ? `${head} · ${line.replace(/^Memory: /, '')}` : `${head} · no new facts`, out.failed?.length ? 'warn' : tone);
  }

  schedule(ms = this.waitMs) {
    clearTimeout(this.timer);
    if (!this.afterTaskOn || !this.worth) { this.sayNoted(); return; }
    this.timer = setTimeout(() => { this.now().catch(notedAs('autosave save')); }, ms);
    this.timer.unref?.();
  }

  // You sent a message: on a service the save goes on beside it (the owner's pick, "even if you type
  // your next message straight away"); on a llama.cpp server it steps aside, as before.
  stepAside() { if (!this.onService) this.cancel(); }

  // The save steps aside (/stop, /btw on the side lane, a llama.cpp server's next message). What it
  // had not saved stays for the next pause.
  cancel() {
    clearTimeout(this.timer);
    this.timer = null;
    this.abort?.abort();
  }

  now() {
    // A save under way: this answer's turns are read when it ends.
    if (this.running) { this.again = true; return this.running; }
    if (!this.canRunNow || !this.worth) { this.sayNoted(); return Promise.resolve(null); }
    const ac = new AbortController();
    this.abort = ac;
    const a = this.agent;
    // The helpers panel (helpers-panel.mjs): the memory note as a side job, on the model it goes to.
    const use = a.sideUse?.();
    const side = { id: 'memory-note', kind: 'Side job', what: 'memory note', model: use?.model ?? a.modelName?.() ?? '', started: Date.now() };
    a.emit?.('side-job', side);
    this.running = saveLessons({ url: a.url, model: a.model, slot: a.slots?.side, use, cwd: a.cwd, home: a.memory.home, lessons: a.lessons, messages: a.messages, signal: ac.signal, embedder: a.memory.embedder, confirm: this.ask })
      .then((out) => {
        if (out?.skipped && !this.noted.length) this.say('Not saved · /update memory saves what matters at any time');
        else this.sayNoted(out ?? { added: [], replaced: [], retired: [] });
        return out;
      })
      // A save that fails says so (18 Oct 2026: nine days of saves failed unseen); one you stopped by typing does not.
      .catch((e) => {
        if (ac.signal.aborted || e?.name === 'AbortError') return null;
        const why = `not saved · ${String(e?.message ?? e).replace(homedir(), '~')}`;
        if (this.noted.length) { const n = this.noted.length; this.noted = []; this.say(`Memory: noted ${n === 1 ? 'this answer' : `${n} answers`} · its facts ${why}`, 'warn'); }
        else this.say(`Memory: ${why}`, 'warn');
        return null;
      })
      .finally(() => {
        a.emit?.('side-job', { ...side, done: true, secs: (Date.now() - side.started) / 1000 });
        this.running = null;
        if (this.abort === ac) this.abort = null;
        if (this.again) { this.again = false; this.schedule(0); } else this.fold().catch(notedAs('autosave fold'));
      });
    return this.running;
  }

  // Notes kept two weeks (notes.mjs NOTE_DAYS): one day's at a time, after a save, read for what still
  // matters (kept as facts the usual way, asked first when saves ask), then moved to notes/folded/.
  fold() {
    if (!this.canRunNow || !this.agent.memory) return Promise.resolve(null);
    const dirs = this.dirs();
    const due = dueNotes(dirs)[0];
    if (!due) return Promise.resolve(null);
    const text = readNote(due.file);
    if (!text.trim()) { foldNote(dirs, due); return Promise.resolve(null); }
    const ac = new AbortController();
    this.abort = ac;
    const a = this.agent;
    const request = `Keep what still matters from these notes of ${due.day}: what was built, decided, found or set up, as facts. Leave out what only mattered that day.`;
    this.running = saveLessons({ url: a.url, model: a.model, slot: a.slots?.side, use: a.sideUse?.(), cwd: a.cwd, home: a.memory.home, lessons: [], messages: [{ role: 'user', content: text }], request, signal: ac.signal, embedder: a.memory.embedder, confirm: this.ask, why: 'notes folded' })
      .then((out) => {
        if (out?.later) return out;
        foldNote(dirs, due);
        const line = saveLine(out);
        this.say(line ? line.replace(/^Memory: /, `Memory: the notes of ${due.day} folded in · `) : `Memory: the notes of ${due.day} folded in · nothing more to keep`, out?.failed?.length ? 'warn' : 'dim');
        return out;
      })
      .catch((e) => { if (!ac.signal.aborted && e?.name !== 'AbortError') this.say(`Memory: the notes of ${due.day} were not folded in · ${String(e?.message ?? e).replace(homedir(), '~')} · tried again after the next save`, 'warn'); return null; })
      .finally(() => { this.running = null; if (this.abort === ac) this.abort = null; });
    return this.running;
  }

  // At a start: what the last window's second look would save is asked
  // about first, then (first use here) what is already written is read.
  async atStart() {
    try { await this.askPending(); } catch { /* asked again at the next start */ }
    return this.seed();
  }

  // The proposals kept since a window here closed (asking first): Save
  // writes them, Skip drops them for good (never offered again), and when
  // the moment is wrong (you are typing) they wait for the next start.
  async askPending() {
    if (!this.agent.memory || !this.ask) return 0;
    let n = 0;
    for (const p of pendingFor(this.agent.cwd)) {
      // Saved meanwhile (by another window, or by hand): not asked about again.
      const dirs = memoryDirs(p.cwd, (p.home ?? this.agent.memory.home) ?? undefined);
      const facts = [...readFacts(dirs.you), ...readFacts(dirs.project)];
      const have = new Set(facts.map((f) => normText(f.text)));
      const ids = new Set(facts.map((f) => f.id));
      p.adds = p.adds.filter((a) => !have.has(normText(a.text)));
      p.drops = p.drops.filter((d) => ids.has(d.id));
      if (!p.adds.length && !p.drops.length) { rmSync(p.file, { force: true }); continue; }
      const ok = await this.ask({ ...shownOf(p), title: 'Learned last time, read again when the window closed', again: true });
      if (ok === 'later') break;
      rmSync(p.file, { force: true });
      const home = p.home ?? this.agent.memory.home;
      countDay(memoryDirs(p.cwd, home ?? undefined), { asked: 1, yes: ok ? 1 : 0, no: ok ? 0 : 1 });
      if (ok) {
        const out = applySave({ cwd: p.cwd, home, adds: p.adds, drops: p.drops }, { why: 'review at quit' });
        const line = saveLine(out);
        if (line) this.say(line, out.failed?.length ? 'warn' : 'dim');
        n += out.added.length;
      } else {
        rememberDeclined(memoryDirs(p.cwd, home ?? undefined), p.adds.map((a) => a.text));
        this.say('Not saved · it will not be offered again');
      }
    }
    return n;
  }

  // First use in this project: what is already written is read once.
  seed() {
    if (!this.on || !this.canRunNow) return Promise.resolve(null);
    const ac = new AbortController();
    this.abort = ac;
    const a = this.agent;
    let record = [];
    try { record = readRecord().filter((r) => r.kind === 'bug' || r.kind === 'tasks'); } catch { /* no record yet */ }
    this.running = seedMemory({ url: a.url, model: a.model, slot: a.slots?.side, cwd: a.cwd, home: a.memory.home, sessionsDir: this.sessionsDir, record, signal: ac.signal, embedder: a.memory.embedder, confirm: this.ask })
      .then((out) => { if (out?.added?.length) this.say(`Memory: ${out.added.length} fact${out.added.length === 1 ? '' : 's'} from what was done here before · /memory shows them`); return out; })
      .catch(() => null)
      .finally(() => { this.running = null; if (this.abort === ac) this.abort = null; });
    return this.running;
  }

  // The window closes: what is unsaved goes to a process of its own.
  // stopAfter: the model is stopped once the save is done (unless another
  // window still uses it). given: the server was given with --url. modelOff: nothing is loaded (/stop, or never
  // started), so the save is kept as a .wait file for the next /start here
  // (runWaiting): nothing loads after you quit. Answers true when a save was handed over.
  leave({ stopAfter = false, modelOff = false, given = false } = {}) {
    this.cancel();
    const a = this.agent;
    // The second look reads every turn again, saved or not (practice turns never).
    if (!this.on || !worthSaving(a.lessons, { again: true })) return false;
    if (modelOff && !a.model?.remote) {
      try {
        mkdirSync(JOBS(), { recursive: true });
        writeFileSync(join(JOBS(), `${Date.now()}-${process.pid}.wait`), JSON.stringify({ at: new Date().toISOString(), cwd: a.cwd, home: a.memory.home ?? null, model: a.model.id, review: true, ask: Boolean(this.ask), lessons: a.lessons.filter((l) => !l.practice), messages: slim(a.messages) }));
      } catch (e) { noted('autosave mkdirSync', e); /* not kept */ }
      return false;
    }
    if (!a.url || /:0$/.test(a.url)) return false;
    try {
      mkdirSync(JOBS(), { recursive: true });
      const file = join(JOBS(), `${Date.now()}-${process.pid}.json`);
      // ask: with the window gone there is no one to ask, so what it would
      // save is kept for the next start (askPending).
      // On a remote (/remote) the job connects again itself (its tunnel ends with this window); its key is never written here.
      // The window's own service (App.jsx remoteConf), so the save goes where the window worked.
      const remote = a.model?.remote ? (a.remoteConf ?? true) : false;
      writeFileSync(file, JSON.stringify({ cwd: a.cwd, home: a.memory.home ?? null, url: remote ? null : a.url, remote, model: a.model.id, slot: a.slots?.side ?? null, ctx: a.ctx, stopAfter, given, review: true, ask: Boolean(this.ask), lessons: a.lessons.filter((l) => !l.practice), messages: slim(a.messages) }));
      const [cmd, ...args] = self();
      spawn(cmd, [...args, 'memory-save', file], { detached: true, stdio: 'ignore', env: { ...process.env, AGENTIC_NO_UPDATE: '1', AGENTIC_SPEND_PID: String(process.pid) } }).unref();
      return true;
    } catch { return false; }
  }

  // The model has loaded (/start): the saves that waited for it here (the window closed while
  // it was off) go to their own process, on this model, which stays this window's to stop.
  runWaiting() {
    const a = this.agent;
    if (!this.on || !a.url || /:0$/.test(a.url)) return 0;
    let n = 0;
    for (const w of waitingFor(a.cwd)) {
      try {
        const file = w.file.replace(/\.wait$/, '.json');
        writeFileSync(file, JSON.stringify({ ...w.job, url: a.url, remote: false, model: a.model.id, slot: a.slots?.side ?? null, ctx: a.ctx, stopAfter: false }));
        rmSync(w.file, { force: true });
        const [cmd, ...args] = self();
        spawn(cmd, [...args, 'memory-save', file], { detached: true, stdio: 'ignore', env: { ...process.env, AGENTIC_NO_UPDATE: '1', AGENTIC_SPEND_PID: String(process.pid) } }).unref();
        n++;
      } catch (e) { noted('autosave writeFileSync', e); /* tried again at the next load */ }
    }
    return n;
  }
}

// The saves kept for the next /start in this folder (leave with modelOff); one older than two weeks is let go.
export function waitingFor(cwd) {
  const out = [];
  try {
    for (const f of readdirSync(JOBS()).filter((x) => x.endsWith('.wait')).sort()) {
      const file = join(JOBS(), f);
      let job;
      try { job = JSON.parse(readFileSync(file, 'utf8')); } catch { dropIfOld(file); continue; }
      if (Date.now() - Date.parse(job.at) > PENDING_DAYS * 86_400_000) { rmSync(file, { force: true }); continue; }
      if (job.cwd === cwd) out.push({ file, job });
    }
  } catch { /* none kept */ }
  return out;
}

// The service a handed-over save connects to: the one its window used (a job written before
// 2 Oct 2026 says only `true`, and then gets the one saved in settings.json, as before).
export function jobRemote(job) {
  return job.remote && typeof job.remote === 'object' ? job.remote : loadSettings(job.cwd).remote ?? {};
}

// A model server on this Mac that answers its health check (3 s at most).
async function answers(port) {
  try { return (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
}

// `coding memory-save <job>`: the save handed over by a window that closed.
// It keeps the model loaded while it works, leaves what it saved for the
// next start to show, and never prints: nobody is watching.
export async function runJob(file) {
  const job = JSON.parse(readFileSync(file, 'utf8'));
  let model = modelById(job.model) ?? MODELS[DEFAULT_MODEL];
  let server = null;
  let url = job.url;
  let remote = null;
  if (job.remote) {
    try { remote = await connectRemote(jobRemote(job)); } catch { rmSync(file, { force: true }); return null; }
    url = remote.url;
    model = remote.model;
    if (remote.slots < 2) job.slot = null;
  } else if (!job.given) try {
    // Only a model still loaded is used: if it has gone meanwhile, the save waits for the next
    // /start here (a .wait file, as when the window closed with the model off). Nothing loads for it.
    // The ctx given never decides (start() joins a running copy of the same file at whatever size it runs), but start()
    // loads a copy of its own when the one found cannot be joined: it did not answer, it is a `coding serve` over https,
    // it lacks a vision add-on the model wants, or it ended a moment ago. So it is joined only when it can be, and a
    // copy start() loaded all the same is stopped at once (the audit of 18 Nov 2026: a second copy, or one after the
    // window's had gone, could load for a save).
    const waitForStart = () => {
      writeFileSync(file.replace(/\.json$/, '.wait'), JSON.stringify({ at: new Date().toISOString(), cwd: job.cwd, home: job.home ?? null, model: job.model, review: job.review, ask: job.ask, lessons: job.lessons, messages: job.messages }));
      rmSync(file, { force: true });
      return null;
    };
    const running = runningServer(model);
    if (!running || running.serve?.https || (model.visionOn && !running.vision) || !(await answers(running.port))) return waitForStart();
    // The model this window left loaded: using it keeps it from being stopped.
    const s = new ModelServer(model);
    const st = await s.start({ ctx: job.ctx ?? 16384, lingerSecs: LINGER_SECS });
    if (!st.shared) { await s.stop().catch(() => {}); return waitForStart(); }
    server = s;
    url = s.url;
    if (st.slots < 2) job.slot = null;
  } catch { /* it could not be joined: job.url is used as it is */ }
  // given: a server given by hand (--url) is used as it is.
  let out = null;
  let embedder = null;
  try {
    embedder = embedderReady() ? new Embedder() : null;
    out = await keepOrSave({ file, job, url, model, embedder });
  } finally {
    rmSync(file, { force: true });
    await embedder?.stop({ keep: true }).catch(() => {});
    await server?.stop({ keep: true }).catch(() => {});
    remote?.stop();
    if (job.stopAfter) { try { stopIdleServers(); } catch { /* it stops on its own later */ } }
  }
  return out;
}

// The save a closed window handed over: the second look (job.review) or a
// plain save of the unsaved turns (an older job). Asking first (job.ask),
// what it would change is kept in a .pending file beside the job for the
// next start; otherwise it is saved and a .done line is left.
export async function keepOrSave({ file, job, url, model, embedder = null, why = 'save on quit' }) {
  const home = job.home ?? undefined;
  const p = await proposeSave({ url, model, slot: job.slot ?? undefined, cwd: job.cwd, home, lessons: job.lessons, messages: job.messages, embedder, review: Boolean(job.review) });
  if (job.ask) {
    if (p.adds.length || p.drops.length) writeFileSync(file.replace(/\.json$/, '.pending'), JSON.stringify({ at: new Date().toISOString(), cwd: job.cwd, home: job.home ?? null, adds: p.adds, drops: p.drops, secs: p.secs }));
    return { added: [], replaced: [], retired: [], refused: p.refused, kept: p.adds.length + p.drops.length, secs: p.secs };
  }
  const out = p.none ? { added: [], replaced: [], retired: [], refused: [] } : applySave({ cwd: job.cwd, home, adds: p.adds, drops: p.drops }, { why });
  writeFileSync(file.replace(/\.json$/, '.done'), JSON.stringify({ at: new Date().toISOString(), cwd: job.cwd, line: saveLine(out), added: out.added.length, replaced: out.replaced.length, retired: out.retired.length, secs: p.secs }));
  return { ...out, secs: p.secs };
}

// What a closed window's second look would save here, kept for the next
// start (asking first). One older than two weeks is let go.
const PENDING_DAYS = 14;
export function pendingFor(cwd) {
  const out = [];
  try {
    for (const f of readdirSync(JOBS()).filter((x) => x.endsWith('.pending')).sort()) {
      const file = join(JOBS(), f);
      let p;
      try { p = JSON.parse(readFileSync(file, 'utf8')); } catch { dropIfOld(file); continue; }
      if (Date.now() - Date.parse(p.at) > PENDING_DAYS * 86_400_000) { rmSync(file, { force: true }); continue; }
      if (p.cwd === cwd && (p.adds?.length || p.drops?.length)) out.push({ ...p, adds: p.adds ?? [], drops: p.drops ?? [], file });
    }
  } catch { /* nothing kept */ }
  return out;
}

// What the saves on quit did since the last start in this folder, once.
export function sinceLastTime(cwd) {
  const lines = [];
  try {
    for (const f of readdirSync(JOBS())) {
      const p = join(JOBS(), f);
      if (f.endsWith('.done')) {
        // one that cannot be read (still being written, or broken) is passed over, not the end of the others
        let d;
        try { d = JSON.parse(readFileSync(p, 'utf8')); } catch { dropIfOld(p); continue; }
        if (d.cwd !== cwd) continue;
        if (d.line) lines.push(d.line.replace(/^Memory:/, 'Memory, saved when you last quit:'));
        rmSync(p, { force: true });
      } else if (f.endsWith('.json')) { try { if (Date.now() - statSync(p).mtimeMs > 24 * 3600_000) rmSync(p, { force: true }); } catch { /* gone */ } } // a save that never ran
    }
  } catch { /* nothing handed over yet */ }
  return lines;
}
export const jobsDir = JOBS;
