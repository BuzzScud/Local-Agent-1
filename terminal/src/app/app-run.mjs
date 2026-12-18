// The window's work (App.jsx): sending a message, loading and stopping the model, resuming, quitting,
// updating, a side question, a shell line, the doctor, /agents and /loop's board.
// The functions are the App's own, moved here word for word: the App's names (and App.jsx's) are read through
// self, which App makes at each render, so a function sees the values of the render that made it.
import { askLineFor } from './app-agent.mjs';
import { existsSync, statfsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SESSION_MARK } from '../agent/prompt.mjs';
import { checkpointFile } from '../agent/checkpoint.mjs';
import { terminalApp } from '../tools/screen.mjs';
import { battleHold, runningServer, ModelServer, freeWithHandBack, stopServer, chooseContext, availableBytes, scanServers, contextCheck, hasDraft, searchBytes, LINGER_SECS, warmUp, stopIdleServers, remoteLabel, thinkingLevel, serverBinOf, modelPath, onDiskBytes, engineOf, visionPath, needBytes, DEFAULT_REMOTE, keyStore, remoteRisk, HOME, endpointOf, ollamaLoaded, localAuth } from '../../../models/index.mjs';
import { shownHelpers, withHelper } from './helpers-panel.mjs';
import { windowSpend } from '../agent/spend.mjs';
import { ranMark, ranSince, modelsWords } from '../agent/activity.mjs';
import { rereadWords } from '../agent/timing.mjs';
import { updateWindow } from './copies.mjs';
import { kindWord } from './remote-form.mjs';
import { runCommand } from '../tools/run.mjs';
import { listSessions, loadSession, findSession } from './store.mjs';
import { takeFromMac } from './door.mjs';
import { askTakeOver, sharedTick, letGoBlocks } from './app-shared.mjs';
import { macKey } from './conv-move.mjs';
import { pruneRewind } from './rewind.mjs';
import { newUi as newLoopsUi, openFromChat as openLoopsFrom, showReply as loopsReply, handleKey as loopsHandleKey, handlePaste as loopsHandlePaste } from './loops-board.mjs';
import { saveTrust } from './trust.mjs';
import { reloadMcp } from './mcp-start.mjs';
import { mcpLogFile } from './mcp-store.mjs';
import { pictureFor } from '../tools/mcp.mjs';
import { resourceMentions, resourceParts } from '../agent/mcp.mjs';
import { countTries } from './live.mjs';
import { canRestart, bringIn, folderArgs, notOnMain } from './update.mjs';
import { askAside, statusNow } from '../agent/btw.mjs';
import { modelWithLimits, searchModels } from './limits.mjs';
import { AgentsRun } from '../agent/agents-run.mjs';
import { agentDriver } from '../agent/agents-driver.mjs';
import { demoDriver } from '../agent/agents-demo.mjs';
import { canResize, growTo, resizeSeq } from './agents-window.mjs';
import { expandMentions, pick, PLACEHOLDERS, VERBS, IDLE, END_WORDS, exited, letGo, short, home } from './app-common.mjs';
import { compactText, shortName, trayItems } from './attach.mjs';
import { notedAs } from '../quiet.mjs';

// What a saved conversation shows again: not an earlier window's own lines (its resume line, the
// mode it started in, the remote it connected to: this window says its own), and a note only the
// first time (7 Oct 2026: a resumed conversation showed "resumed" twice and a note each turn).
function replayed(items) {
  const seen = new Set();
  return items.map(({ key, ...rest }) => rest).filter((x) => {
    if (x.type === 'divider' && /^resumed: /.test(x.text ?? '')) return false;
    if (x.type === 'startnotes') return false;
    if (x.type !== 'note') return true;
    if (/^Started in .*, as the last window left it|^On the remote: /.test(x.text ?? '')) return false;
    if (seen.has(x.text)) return false;
    seen.add(x.text);
    return true;
  });
}

// How often a conversation is saved while a reply works (agentEvents' stepSave); AGENTIC_STEP_SAVE_MS for the tests.
const STEP_SAVE_MS = () => Number(process.env.AGENTIC_STEP_SAVE_MS ?? 10_000);
// The longest a streamed piece waits to be drawn (agentEvents' liveSoon); AGENTIC_LIVE_MS for a test.
const LIVE_MS = () => Number(process.env.AGENTIC_LIVE_MS ?? 80);

// The messages typed while it works, in order (App.jsx queuedRef; the audit of 18 Nov 2026: it was one slot, and a
// second message typed during a reply took the first one's place). `current` is the next to go, null when none: a part
// that takes it (current = null) takes that one only and the next moves up; a message set adds it at the end. `list`
// is all of them, as the Queued lines show them.
export function messageQueue() {
  const list = [];
  return {
    list,
    get current() { return list.length ? list[0] : null; },
    set current(v) { if (v == null) list.shift(); else list.push(v); },
  };
}

// A saved conversation that can be opened again: its messages a list, each with a role (the first is taken as the
// instructions, as before). Why not, or null.
function sessionProblem(s) {
  if (!s || typeof s !== 'object') return 'its file holds no conversation';
  if (!Array.isArray(s.messages) || !s.messages.length) return 'its file holds no messages';
  if (s.messages.some((m) => !m || typeof m !== 'object' || typeof m.role !== 'string')) return 'its messages are not in the shape a conversation is saved in';
  return null;
}

export function runPart(self) {
  // One gate for everything that starts a turn or swaps the conversation (/resume, a ! command, /update memory, the
  // slash commands that send, a resume clicked in the window): a reply under way (or its question to you), a ! command,
  // /compact or /morning (the live line), an /agents run. Before (the audit of 18 Nov 2026) /resume swapped the
  // messages under a running reply and a ! command took the reply's live line. The words to say, or null when free.
  const busyNoteFn = () => {
    const a = self.agent;
    const cur = self.S.current;
    if (a.busy || a.sending || cur.perm || cur.live?.phase === 'working') return 'Wait for Agentic Coder to finish, or press esc first';
    if (self.agentsRef.current?.running) return 'An /agents run is going: wait for it, or /agents stop';
    return null;
  };
  const canStartTurnFn = () => {
    const why = busyNoteFn();
    if (why) self.flash(why, 2500);
    return !why;
  };
  // A slip in sending (a file that cannot be read, a hook's own error) is said, never left to end the window: an
  // unhandled rejection ends a Bun program.
  const sendFailed = (e, ac) => {
    if (ac?.signal.aborted) return;
    self.push({ type: 'note', text: `The message could not be sent: ${e?.message ?? e}`, tone: 'error' });
    if (!self.agent.busy) self.setLive((l) => (l.phase === 'working' && !l.shell ? IDLE : l));
  };
  // fromServer: the message is a prompt of one of your MCP servers (/server:prompt), its own words.
  const sendPromptFn = (value, shown = value, opts = {}) => {
    try { sendPromptNow(value, shown, opts); } catch (e) { sendFailed(e); }
  };
  const sendPromptNow = (value, shown = value, { visionAsked = false, mcpRead = null, fromServer = null } = {}) => {
    if (letGoBlocks(self)) return;
    // The model is off: the message waits (the Queued line) and goes once /start has loaded it.
    if (self.modelOffNow()) {
      const had = self.queuedRef.current;
      self.queuedRef.current = value; self.setQueued(value);
      if (!had) self.push({ type: 'note', text: 'The model is off. /start or ctrl+t loads it (your message waits and goes out after).', tone: 'dim' });
      return;
    }
    // @server:uri: a resource of one of your MCP servers, read first (you named it, so it is not
    // asked about), then attached like a file, marked as data.
    const mentions = self.mcpHub && !mcpRead ? resourceMentions(value, self.mcpHub.offers().resources) : [];
    if (mentions.length) {
      Promise.all(mentions.map((m) => self.mcpHub.readResource(m.server, m.uri).then((r) => ({ ...m, ...resourceParts(m.server, m.uri, r, { max: self.agent.maxResultChars }) }), (e) => ({ ...m, error: e.message }))))
        .then((parts) => self.sendPrompt(value, shown, { visionAsked, mcpRead: parts, fromServer }))
        .catch((e) => sendFailed(e));
      return;
    }
    const dropped = new Map([...self.pastedRef.current.info].filter(([, a]) => a.from).map(([n, a]) => [n, a.from]));
    const expanded = expandMentions(value, self.cwd, self.agent.maxResultChars, self.pastedRef.current.files, dropped);
    const { images } = expanded;
    let { text } = expanded;
    // What the model was told it may read where it is (a dropped file's copy, a folder): open to Read.
    self.agent.allowAttached?.(expanded.reads);
    // Your message keeps one line of what went with it (rail.jsx): each chip as its card says it,
    // a chip that could not be read with why; and the @files as before.
    const notRead = new Map(expanded.attached.filter((a) => a.chip && /^not /.test(a.label ?? '')).map((a) => [a.chip, a.label]));
    // file and kind: the window shows a sent picture as a picture (window/view.mjs).
    const cards = trayItems(value, self.pastedRef.current).map((it) => ({ n: it.n, text: notRead.has(it.n) ? `▣ ${it.token} ${shortName(it.name, 22)} · ${notRead.get(it.n)}` : compactText(it), file: it.file, kind: it.kind }));
    const attached = expanded.attached.filter((a) => !a.chip);
    for (const p of mcpRead ?? []) {
      if (p.error) { attached.push({ path: p.token, label: `not read: ${p.error}` }); continue; }
      attached.push({ path: p.token, label: p.label });
      text += `\n\n${p.text}`;
      p.pictures.forEach((pic, i) => { const img = pictureFor(pic, `${p.token}${p.pictures.length > 1 ? ` (${i + 1})` : ''}`); if (img) images.push(img); });
    }
    // A picture, and a model not looking at pictures yet: its vision is turned on first (the
    // message waits for it), or, where it cannot be, the message goes with a line saying so.
    // hearth reads pictures itself (abilities readsPictures), so there the picture goes as it is.
    const doorReads = endpointOf(self.agent.url)?.hearth === true;
    if (images.length && !self.agent.canSee && !visionAsked && !doorReads && self.remoteFnRef.current.needVision?.(value, shown)) return;
    // Not seen, unless a Pictures helper describes it (agent.work, /subagents), or hearth's door reads it.
    const blind = images.length && !self.agent.canSee && !doorReads && !self.agent.helperUse?.('pictures');
    self.holdRef.current = false; // your first message prints the start page above it
    self.push({ type: 'user', text: shown, attached, ...(cards.length ? { cards } : {}) });
    let content = blind ? `${text}\n\n(The user attached ${images.length === 1 ? 'a picture' : `${images.length} pictures`} (${images.map((i) => i.path).join(', ')}), but this model is not looking at pictures now.)` : text;
    if (self.pendingContext.current.length) { content = `${self.pendingContext.current.join('\n\n')}\n\n${content}`; self.pendingContext.current = []; }
    if (self.agent.mode === 'plan') content += '\n\n[Plan mode is on: only read and search. Do not change files or run commands that change anything. Reply with a short numbered plan, then stop.]';
    if (!self.sessionRef.current.title) self.sessionRef.current.title = shown.slice(0, 80);
    const ac = new AbortController();
    self.abortRef.current = ac;
    self.setPlaceholder(pick(PLACEHOLDERS));
    self.autoRef.current.stepAside(); // on a service the save after the last answer goes on beside this one
    self.agent.send(content, { signal: ac.signal, shown, images: blind ? undefined : images, fromServer }).catch((e) => sendFailed(e, ac));
  };

  // Agent events → screen.
  const agentEvents = () => {
    // The conversation is saved as it goes, not only when a reply ends (13 Oct 2026, the owner's pick "Save after every
    // step"): before each model reply, when the step before it has finished whole (every tool result in), at most every
    // STEP_SAVE_MS. A job runs 20 to 80 minutes; a crash or a closed window lost all of it from /resume.
    let stepSavedAt = 0;
    const stepSave = () => {
      const now = Date.now();
      if (now - stepSavedAt < STEP_SAVE_MS()) return;
      stepSavedAt = now;
      self.saveNow();
    };
    // Streamed pieces drawn at most every LIVE_MS (4 Dec 2026, the owner: "we need to fix this"). Each piece of a reply's
    // thinking, text or tool call set the live state on its own, so the window drew once a piece: a model that thinks in
    // small pieces (Bonsai 2.5 on hearth, about 1,500 a reply) drew 1,500 frames a reply, and the app's memory outside
    // JavaScript grew about 30 MB a reply and was never given back: one window reached 16 GB in 5 hours and filled the
    // disk with swap. Measured on a stand-in, 40 replies of 1,500 pieces: 297 MB → 1,518 MB with the JS heap flat at
    // ~75 MB; reading the same stream with no window stays at 56 MB. Now a piece only queues its change; the changes are
    // applied together, in order, as one draw within LIVE_MS, and every other event applies what waits first, so nothing
    // comes after the answer it belongs before. A terminal shows no more than that anyway.
    let pending = null;
    let pendingTimer = null;
    const flushLive = () => {
      if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
      if (!pending) return;
      const queued = pending;
      pending = null;
      // A reset to idle that came after them (a second opinion, /compact, a stop) wins, as it did when each piece drew at once.
      self.setLive((l) => (l.phase === 'idle' ? l : queued.reduce((acc, f) => f(acc), l)));
    };
    const liveSoon = (f) => {
      (pending ??= []).push(f);
      if (!pendingTimer) { pendingTimer = setTimeout(flushLive, LIVE_MS()); pendingTimer.unref?.(); }
    };
    const STREAMED = new Set(['reasoning', 'text', 'tool-writing']);
    const on = (name, fn) => {
      const run = STREAMED.has(name) ? fn : (...a) => { flushLive(); return fn(...a); };
      self.agent.on(name, run);
      return () => self.agent.off(name, run);
    };
    // The helpers panel (helpers-panel.mjs): a helper's and a side job's rows, and on an Ollama service the memory its
    // loaded models take (every 3 s); a tick each second while a row shows, so its seconds move and a finished row goes.
    let helpersNow = [];
    let helpersTimer = null;
    let loadedAt = 0;
    const helpersTick = async () => {
      helpersTimer = null;
      helpersNow = shownHelpers(helpersNow);
      const ep = endpointOf(self.agent.url);
      let loaded = null;
      if (helpersNow.length && ep?.ollama && Date.now() - loadedAt > 3000) { loadedAt = Date.now(); loaded = await ollamaLoaded({ url: self.agent.url, key: ep.key }).catch(() => null); }
      self.setLive((l) => ({ ...l, helpers: helpersNow, ...(loaded ? { helpersLoaded: loaded } : {}) }));
      if (helpersNow.length) { helpersTimer = setTimeout(helpersTick, 1000); helpersTimer.unref?.(); }
    };
    const helperEvent = (ev) => {
      helpersNow = withHelper(helpersNow, ev);
      self.setLive((l) => ({ ...l, helpers: helpersNow }));
      if (!helpersTimer) helpersTick();
    };
    // add: the tokens this event brought (one a streamed piece; a tool call's whole size when it comes in
    // one piece, as an Ollama service sends it: 4 Oct 2026, "↓ 4.1k tokens this session" for 52.7k written).
    const stream = (l, patch, add = 1) => {
      const t = Date.now();
      const first = l.firstTokenAt ?? t;
      const n = (l.streamTokens ?? 0) + add;
      const secs = (t - first) / 1000;
      return { ...l, ...patch, waiting: false, queued: null, elsewhere: null, tokens: (l.tokens ?? 0) + add, lastTokenAt: t, firstTokenAt: first, streamTokens: n, liveTps: secs > 0.7 ? n / secs : l.liveTps };
    };
    // Each step keeps when it started and how long it took (27 Oct 2026, the owner's pick "Real time for every step":
    // only commands kept a time, 1,506 of 3,931 steps); the reply's tool calls are counted for its end line.
    let toolAt = null, calls = 0, ranAt = ranMark();
    const addPre = (patch) => { self.pre.current = { ...(self.pre.current ?? {}), ...patch }; self.setLive((l) => ({ ...l, pre: self.pre.current })); };
    const offs = [
      on('helper', helperEvent),
      on('side-job', helperEvent),
      // A busy service (busy.mjs): the spinner counts down to the next try.
      on('busy', ({ until }) => self.setLive((l) => (l.phase ? { ...l, busyUntil: until } : l))),
      // hearth's door: why this reply still waits in its line (agent-model.mjs); the first word clears it (stream).
      on('queued', ({ why, ahead }) => self.setLive((l) => (l.phase ? { ...l, queued: `${why}${ahead ? ` (${ahead} ahead)` : ''}`, wasQueued: true } : l))),
      // The conversation moved to another profile's model between steps (app-profiles.mjs onRoute).
      on('profile-route', (ev) => self.onRoute(ev)),
      on('turn-start', () => { calls = 0; ranAt = ranMark(); try { const u = [...self.agent.messages].reverse().find((x) => x.role === 'user'); updateWindow({ task: String(typeof u?.content === 'string' ? u.content : u?.content?.find?.((c) => c.type === 'text')?.text ?? '').replace(/\s+/g, ' ').slice(0, 80), at: new Date().toISOString() }); } catch {} self.turnSpend.current = windowSpend(); self.railOn.current = true; self.pre.current = null; self.lastCheck.current = null; const [verb, past] = pick(VERBS); self.setLive({ phase: 'working', turnStart: Date.now(), verb, past, tokens: 0, waiting: true, rail: true }); }),
      // A new reply: its step clock starts, and its room and thinking cap feed the meters.
      // wholeTps: the last reply's writing speed, for the size of a call an Ollama service is still writing (screen-live.jsx).
      // readSecs: about how long reading what is new takes; past it, a reply with nothing sent yet is writing a call (steps-page.js).
      // readTok: the tokens new since the last reply, which the service reads before its first word (the window's strip).
      on('waiting', ({ room, thinkCap, whole, tps, readSecs, readTok, readSaved, all, elsewhere } = {}) => { stepSave(); self.setLive((l) => ({ ...l, waiting: true, thinking: null, text: null, writing: null, firstTokenAt: null, streamTokens: 0, liveTps: null, stepStart: Date.now(), room, thinkCap, whole, wholeTps: tps ?? l.wholeTps ?? null, readSecs: readSecs ?? null, readTok: readTok ?? null, readSaved: Boolean(readSaved), readAll: Boolean(all), readWhy: null, elsewhere: elsewhere ?? null, wasQueued: false, task: null, queued: null })); }),
      // why this step reads more than its new lines (agent-model.mjs sentChange): the line under the window's "Reading"
      on('read-why', ({ why }) => self.setLive((l) => (l.waiting ? { ...l, readWhy: why } : l))),
      // Who answers this step, once its reply has begun (client.mjs onServed): the model, and on hearth its server. The
      // window names the model that is connected by it, not only the one asked for (4 Dec 2026, the owner).
      on('served', ({ model, door, moved } = {}) => {
        self.setLive((l) => (l.phase ? { ...l, served: { model: model ?? l.served?.model ?? null, door: door ?? null, at: Date.now() } } : l));
        // hearth moved this step to a faster server mid-answer (client.mjs, hearth's doormove.mjs): one line says so
        if (moved) self.push({ type: 'note', text: `hearth moved this step to ${moved.name.replace(/^./, (c) => c.toUpperCase())}, a faster server that came free; it carries on from the words so far.`, tone: 'dim' });
      }),
      // A reply that will not run as it was (cut off, repeating itself): its live lines go.
      on('reply-dropped', () => self.setLive((l) => ({ ...l, thinking: null, text: null, writing: null }))),
      // The app working between replies (notes, a summary): the working line says so.
      on('busy', ({ task }) => self.setLive((l) => ({ ...l, thinking: null, text: null, writing: null, waiting: false, liveTps: null, stepStart: Date.now(), task }))),
      on('reasoning', ({ all }) => liveSoon((l) => stream(l, { thinking: { text: all, startedAt: l.thinking?.startedAt ?? Date.now(), tokens: (l.thinking?.tokens ?? 0) + 1 } }))),
      // textAt: when the answer began to come (the window's line under way times it from there, not from the thinking)
      on('text', ({ all }) => liveSoon((l) => stream(l, { text: all, textAt: l.text ? l.textAt : Date.now() }))),
      on('tool-writing', ({ name, args, tokens }) => liveSoon((l) => stream(l, { writing: { name, args, tokens } }, Math.max(1, (tokens ?? 0) - (l.writing?.name === name ? l.writing.tokens ?? 0 : 0))))),
      on('assistant', ({ text, reasoning, thinkSecs, reused }) => {
        const add = [];
        if (reasoning?.trim()) {
          add.push({ type: 'thinking', text: reasoning.trim(), secs: thinkSecs || 0.1, tokens: Math.ceil(reasoning.length / 3.6), at: Date.now() - Math.round((thinkSecs || 0) * 1000), ...(reused ? { reused } : {}) });
          self.fold({ title: `Thinking (${Math.round(thinkSecs)}s)`, text: reasoning.trim() });
        }
        if (text?.trim()) add.push({ type: 'text', text: text.trim(), at: Date.now(), ...(reasoning?.trim() || !reused ? {} : { reused }) });
        if (add.length) self.push(...add);
        self.setLive((l) => ({ ...l, thinking: null, text: null, writing: null }));
      }),
      on('tool-running', ({ label, arg }) => { toolAt = Date.now(); self.setLive((l) => ({ ...l, running: { label, arg }, writing: null })); }),
      on('tool', (ev) => {
        const end = Date.now();
        calls++;
        self.push({ type: 'tool', label: ev.label, arg: ev.arg, view: ev.view, error: ev.error, at: toolAt ?? end, ms: toolAt ? end - toolAt : null });
        toolAt = null;
        const v = ev.view ?? {};
        if (v.kind === 'bash' || v.kind === 'job') self.fold({ title: `${v.kind === 'job' && ev.label === 'Jobs' ? 'Jobs' : 'Bash'}(${ev.arg})`, text: v.lines.join('\n') });
        else if (v.content) self.fold({ title: `${ev.label}(${ev.arg})`, text: v.content });
        self.setLive((l) => ({ ...l, running: null, writing: null }));
      }),
      // During a turn the design cards join the line of what came along; a layout check is a step.
      on('note', ({ text, tone, design, check, fold: small }) => {
        if (design && self.railOn.current) { addPre({ design }); return; }
        // Only the layout check's result counts for the end line's "layout problems left".
        if (check && !check.title) self.lastCheck.current = check;
        self.push({ type: 'note', text, tone, at: Date.now(), ...(check ? { check } : {}), ...(small ? { fold: true } : {}) });
      }),
      // What came along with the request (memory, Claude's notes): one line; ctrl+o lists it.
      on('context', (c) => { self.fold({ context: c }); if (self.railOn.current) addPre({ contexts: [...(self.pre.current?.contexts ?? []), c] }); else self.push({ type: 'context', ...c }); }),
      // Which path the request took, under the request.
      on('sorted', ({ text }) => { if (self.railOn.current) addPre({ sorted: text }); else self.push({ type: 'sorted', text }); }),
      // Saying yes to "Work in <project>?" counts as trusting that folder.
      on('cwd', ({ cwd: dir }) => {
        self.setCwd(dir);
        try { saveTrust(dir); } catch {}
        // Its MCP servers are that folder's from now on (yours stay; a project's own wait for your yes).
        if (self.mcpHub) { try { const r = reloadMcp(self.mcpHub, dir); self.agent.mcpStale = true; if (r.project?.servers.length && r.project.answer === null) self.push({ type: 'note', text: `This project brings its own MCP server${r.project.servers.length === 1 ? '' : 's'} (${r.project.servers.map((s) => s.name).join(', ')}): not started. /mcp to look at ${r.project.servers.length === 1 ? 'it' : 'them'}.`, tone: 'dim' }); } catch { /* the servers stay as they were */ } }
      }),
      // Focused paths: the live try counter, its finished line, the current step.
      on('tries', (t) => self.setLive((l) => countTries(l, t))),
      on('tries-done', (t) => { self.push({ type: 'tries', ...t }); self.setLive((l) => ({ ...l, tries: null })); }),
      on('flow-step', (st) => self.setLive((l) => ({ ...l, flowStep: st }))),
      on('stats', (st) => self.setStats(st)),
      on('mode', (m) => self.setModeState(m)),
      on('screen-setup', () => self.push({ type: 'note', text: `The model tried to look at the screen, but macOS has not let ${terminalApp()} take pictures of it yet: type /screen setup (once).`, tone: 'warn' })),
      on('settled', (lesson) => self.autoRef.current.settled(lesson)),
      // A message typed while it worked went to it with this step (App.jsx steering): said where it landed.
      on('steered', ({ notes }) => { for (const text of notes ?? []) self.push({ type: 'note', text: `You, while it worked: "${text.length > 200 ? `${text.slice(0, 199)}…` : text}" (it reads this now)`, tone: 'dim' }); }),
      on('compacted', ({ summary, inPlace, n }) => { self.push({ type: 'note', text: inPlace ? `Picked up from its notes${n ? ` (${n})` : ''}` : `Summarized${n ? ` (${n})` : ''}, carrying on`, tone: 'dim' }); self.fold({ title: 'Summary', text: summary }); }),
      // A background job ended with nothing running: told to the model once a queued message had its turn.
      on('jobs-waiting', () => setTimeout(() => self.jobWakeRef.current?.(), 150)),
      on('turn-end', ({ reason, secs, steps, reads, thinkTokens, tokens, made, rereads, rereadSecs }) => {
        // A task from hearth's Orchestrate this reply was on (hearth-tasks.mjs): hearth hears how it ended.
        self.tasksRef?.current?.turnEnded?.({ reason, secs, steps })?.catch?.(() => {});
        // What it made or changed, under the answer (rail.jsx MadeNode).
        if (made?.length && reason !== 'interrupted') self.push({ type: 'made', files: made });
        const past = self.S.current.live?.past ?? 'Worked';
        // The service's count when it gave one, else what streamed (a greeting's turn has none).
        self.sessionTokens.current += tokens || self.S.current.live?.tokens || 0;
        const session = self.sessionTokens.current;
        self.setLive(IDLE);
        self.setPerm(null);
        askLineFor(self.setPerm).cleared();
        self.answerRef.current = null;
        self.setAnswerWait(false);
        // The turn's end line closes the rail: how it ended, its time and counts ("╰─ ⠿ Worked for
        // 41s · 5 steps · done 12:58 PM"), and the layout problems its last check left.
        const left = self.lastCheck.current?.problems?.length ?? 0;
        const at = Date.now();
        // What this request cost on a paid service (spend.mjs), for its end line.
        const spentNow = windowSpend();
        const spent = spentNow.usd - (self.turnSpend.current?.usd ?? 0);
        const usd = spent > 0 ? spent : undefined;
        // How much of what this request sent came from the prompt cache (Claude API), for its end line too.
        const sent = spentNow.cache.sent - (self.turnSpend.current?.cache?.sent ?? 0);
        const cached = usd && sent > 0 ? Math.round((100 * (spentNow.cache.hit - (self.turnSpend.current?.cache?.hit ?? 0))) / sent) : undefined;
        // On hearth: which of its models answered this request's steps, helpers and side jobs ("27b 12 · 9b 3 · 2b 1"), for
        // its end line too (22 Nov 2026, the owner: "make sure the agentic coder uses all models correctly").
        const models = self.agentRef.current?.model?.remote?.source === 'hearth' ? modelsWords(ranSince(ranAt)) || undefined : undefined;
        // How often the service read again what it had held in this request, and for how long (agent-model.mjs
        // noteReadAgain), for its end line too: "read again 2× (5 min)".
        const reread = rereadWords(rereads, rereadSecs);
        if (reason === 'interrupted') { self.push({ type: 'done', reason, text: 'Interrupted · What should Agentic Coder do instead?', secs, at, usd, cached, session, models, reread }); self.setPlaceholder('Tell Agentic Coder what to do instead'); }
        else if (reason === 'done') self.push({ type: 'done', reason, past, secs, at, steps, calls, reads, thinkTokens, left, usd, cached, session, models, reread });
        // Esc in the question box after some answers: they went to the model, which waits for you.
        else if (reason === 'declined' && self.agentRef.current?.happened?.answersSent) self.push({ type: 'done', reason, text: 'Stopped after your answers · it waits for your next message', secs, at, left, usd, cached, session, models, reread });
        else self.push({ type: 'done', reason, text: END_WORDS[reason] ?? `Stopped (${reason})`, secs, at, left, usd, cached, session, models, reread });
        self.railOn.current = false;
        self.pre.current = null;
        // In its own copy: changed files are offered back to the real folder (copies.mjs).
        if (self.copyRef.current && !self.queuedRef.current) setTimeout(() => self.askCopyBack(), 60);
        if (reason === 'declined') self.setPlaceholder('Tell Agentic Coder what to do instead');
        self.saveNow();
        const q = self.queuedRef.current;
        if (q) { self.queuedRef.current = null; self.setQueued(null); }
        // A model that took one message with a picture hands back to yours first.
        if (self.switchBackRef.current) setTimeout(async () => { await self.remoteFnRef.current.switchBack?.(); if (q) self.sendPrompt(q); }, 50);
        else if (q) setTimeout(() => self.sendPrompt(q), 50);
      }),
    ];
    return () => { offs.forEach((f) => f()); clearTimeout(helpersTimer); flushLive(); };
  };
  const arenaTick = () => {
    if (self.opts.url) return undefined;
    const tick = setInterval(async () => {
      // On a remote, nothing here holds the memory an Arena run needs.
      if (self.remoteRef.current.on) return;
      const b = self.battleRef.current;
      const h = battleHold();
      if (b.released) {
        if (h) { self.setBattle(h); return; }
        if (b.reloading) return;
        b.reloading = true;
        self.setBattle(null);
        await b.switchModel(b.model, () => `The ${b.what ?? 'battle'} is over: ${b.model.name} is loaded again.`);
        b.released = false; b.reloading = false;
        // The model is back (switchModel has finished): a message typed meanwhile goes now.
        const q = self.queuedRef.current;
        if (q && self.serverRef.current?.port) { self.queuedRef.current = null; self.setQueued(null); setTimeout(() => b.sendPrompt(q), 50); }
        return;
      }
      if (!h || self.S.current.starting || self.S.current.live !== IDLE || !self.serverRef.current?.port) return;
      b.released = true;
      b.what = /^a test/.test(h) ? 'test run' : 'battle';
      self.setBattle(h);
      self.setStarting(true); self.setStartPhase('waiting');
      await self.serverRef.current.stop({ keep: false }).catch(() => {});
      self.push({ type: 'note', text: `${b.model.name} is unloaded for now: ${h}. It loads again by itself when the ${b.what} is over; a message you send meanwhile waits for it.`, tone: 'dim' });
    }, 3000);
    return () => clearInterval(tick);
  };
  const loadModel = async () => {
    const my = ++self.loadRef.current;
    const stillOn = () => self.aliveRef.current && self.loadRef.current === my;
    self.wantRef.current = true;
    self.setModelOff(false);
    self.setStarting(true); self.setStartPhase('loading'); self.setStartedAt(Date.now());
    self.timing.current = null;
    await self.waitForBattle(stillOn);
    if (!stillOn()) return;
    // --ctx wins; then the context /effort saved; then what fits (chooseContext).
    let size = self.opts.ctx ?? (self.limitsRef.current.context || undefined);
    const picked = !self.opts.ctx && self.limitsRef.current.context;
    // A model still loaded from an earlier start (or another window) is used
    // as it is; otherwise the memory size is chosen from what is free now.
    let running = runningServer(self.model);
    // Kept loaded at another size than the one you picked, with no other
    // window on it: it restarts at yours (before, it kept the old size until coding stop).
    let freeBefore = 0; // what is free with that copy's memory back (freeWithHandBack)
    if (picked && running?.linger && running.ctx !== picked && !(running.users ?? []).some((p) => p !== process.pid)) {
      freeBefore = freeWithHandBack(self.model, running.ctx, { draft: Boolean(running.draft) });
      stopServer(running);
      await exited(running.pid);
      running = null;
    }
    if (!size && running) size = running.ctx;
    // Another copy loaded outside the app windows: wait for it (esc starts anyway).
    // What the copies it waited for give back counts as free, as a restart's does.
    if (!running) freeBefore = Math.max(freeBefore, await self.waitForOthers(self.model, stillOn));
    if (!stillOn()) return;
    let helper;
    if (!size) {
      const c = chooseContext(self.model, { effort: self.agent.thinking ? self.agent.effort : undefined, available: Math.max(freeBefore, availableBytes()) });
      size = c.ctx;
      helper = c.helper; // false: High keeps its memory, the speed helper stays off
      self.memoryNote.current = c.reason ?? null; // shown by /stats, not on the start screen
    }
    // A context you picked is used as asked, checked against what is free now
    // (before loading) with the search models still to load: said when it
    // does not fit, and shown by /stats.
    if (picked && !running) {
      const loaded = new Set(scanServers().map((e) => e.model));
      const chk = contextCheck(self.model, size, { draft: hasDraft(self.model), available: Math.max(freeBefore, availableBytes()), search: searchBytes(searchModels(self.agent, self.limitsRef.current), (m) => loaded.has(m.file)) });
      self.memoryNote.current = chk.note;
      if (!chk.fits) self.push({ type: 'note', text: chk.note, tone: 'warn' });
    }
    self.agent.ctx = size;
    self.setCtx(size);
    self.agent.syncRules(); // rules that follow the Context, settled before the model reads them
    self.timeLoad(self.model, !running);
    const srv = new ModelServer(modelWithLimits(self.model, self.limitsRef.current));
    self.serverRef.current = srv;
    // A server that stopped once it was up is started again; one that stopped while it loaded is this start's own failure
    // (said below): restarting that loaded the model again up to three times, behind a window that said it was off.
    let up = false;
    srv.on('crash', ({ code, signal }) => {
      if (!up) return;
      if (srv.restarts >= 3) { self.push({ type: 'note', text: `The model server keeps stopping (code ${code ?? signal}). See ~/.agentic-coder/logs/server.log, then restart Agentic Coder.`, tone: 'error' }); return; }
      self.push({ type: 'note', text: `The model server stopped (code ${code ?? signal}); restarting it.`, tone: 'warn' });
      self.restartRef.current = srv.restart().then(() => { self.push({ type: 'note', text: 'The model server is back.', tone: 'dim' }); }).catch((e) => self.push({ type: 'note', text: e.message, tone: 'error' })).finally(() => { self.restartRef.current = null; });
    });
    let st;
    try {
      st = await srv.start({ ctx: size, lingerSecs: LINGER_SECS, helper });
      up = true;
      if (!stillOn()) return;
      self.timeLoaded(st);
      const want = !self.opts.ctx && self.limitsRef.current.context;
      if (want && st.shared && st.ctx !== want) self.push({ type: 'note', text: `${self.model.name} was already loaded at ${Math.round(st.ctx / 1024)}k, so it runs at that. Your /effort context (${Math.round(want / 1024)}k) applies after /stop and /start, or save it again in /effort.`, tone: 'warn' });
      if (st.shared) {
        self.agent.ctx = st.ctx;
        self.setCtx(st.ctx);
        self.agent.syncRules();
        if (!st.idle) self.push({ type: 'note', text: `Sharing the model with another Agentic Coder window (port ${st.port}); replies wait their turn.`, tone: 'dim' });
      }
    } catch (e) {
      if (stillOn()) {
        // Nothing loaded: the window is as it was before /start.
        self.serverRef.current = null; self.wantRef.current = false;
        self.setStarting(false); self.setModelOff(true);
        self.push({ type: 'note', text: `Could not start the model: ${e.message}. /start tries again.`, tone: 'error' });
      }
      return;
    }
    self.agent.url = srv.url;
    self.agent.canSee = Boolean(srv.vision);
    if (st.slots > 1) self.agent.slots = { main: 0, side: 1 };
    // Read the instructions and tools before the first message (restored from
    // disk after the first time), so the first reply starts fast. A server
    // shared with another window is already warm.
    self.setStartPhase('reading');
    // A model kept loaded from an earlier start is ours now: warm it for
    // this folder too (instant when nothing changed). Another window's is left alone.
    if (!st.shared || st.idle) try {
      self.agent.warmed = true; // this window's own reading of the instructions: a restart from notes restores it
      // The MCP tools go into what the model reads ahead, when every server has settled (agent.mjs mcpTake).
      await self.agent.mcpTake({ settled: true }).catch(() => {});
      self.timeWarmed(await warmUp({ sessionMark: SESSION_MARK, url: srv.url, model: self.model, system: self.agent.messages[0].content, tools: self.agent.tools(), thinking: self.agent.thinking, effort: self.agent.effort, slot: self.agent.slots?.main, helper: srv.draft, onPhase: (p) => { if (stillOn()) self.setStartPhase(p); } }));
    } catch {}
    if (!stillOn()) return;
    self.timeDone();
    self.setStarting(false);
    const first = !self.loadedOnce.current;
    self.loadedOnce.current = true;
    // A save that waited for the model (the window closed while it was off) runs on it now.
    self.autoRef.current.runWaiting();
    const q = self.queuedRef.current;
    if (q) { self.queuedRef.current = null; self.setQueued(null); self.sendPrompt(q); }
    // The first load here: what the last window's second look would save is asked about (at
    // the window's start already, when the model was off then); then (first use here) what is
    // already written is read, in the background.
    else if (first) setTimeout(() => { (self.askedAtOpen.current ? self.autoRef.current.seed() : self.autoRef.current.atStart()).catch(notedAs('autosave start')); }, 3000).unref?.();
    if (!q) setTimeout(() => self.jobWakeRef.current?.(), 50); // a background job that ended while the model was off
  };

  // The window opens: the model loads now only when it should (wantRef); otherwise it is off until /start.
  const windowOpens = () => {
    self.aliveRef.current = true;
    (async () => {
      if (self.opts.url) {
        self.setStarting(false);
        // A llama.cpp server given by hand says whether it has its vision add-on.
        try { const p = await (await fetch(`${self.opts.url.replace(/\/+$/, '')}/props`, { headers: localAuth(self.opts.url), signal: AbortSignal.timeout(3000) })).json(); self.agent.canSee = Boolean(p?.modalities?.vision); } catch { self.agent.canSee = false; }
        // A server given by hand: what the last window's second look would
        // save is still asked about (no model needed); the first-use reading waits for a start of its own.
        setTimeout(() => { if (self.aliveRef.current) self.autoRef.current.askPending().catch(notedAs('autosave pending')); }, 3000).unref?.();
        return;
      }
      // /remote on: the model on another machine; nothing loads here.
      // Its saved set-up is not where Main is (the last connect was "Just this window"): it starts on Main.
      // 9 Dec 2026, the owner: "when it asks where to work, can we make it automatic?": no question any more
      // (Main first was its recommended answer); one line says where, and /remote moves this window alone.
      if (self.remoteAtStart && self.mainMoves(self.settings.remote) && self.mainNow()?.r) {
        const r = self.settings.remote ?? {};
        self.remoteRef.current.pendingStart = true;
        self.setStarting(false);
        self.push({ type: 'note', text: `Started on Main (${self.mainNow()?.label ?? 'Main'}), where the other windows are, without asking. /remote → Just this window puts it on ${r.model || 'the model'} · ${remoteLabel(r)} again.`, tone: 'dim' });
        self.applyChoice('start-where', 'main');
        return;
      }
      if (self.remoteAtStart) { await self.remoteFnRef.current.useRemote(self.settings.remote, { atStart: true }); return; }
      if (self.wantRef.current) { await self.loadFnRef.current(); return; }
      // The model is off: what the last window's second look would save is still asked about (no model needed).
      self.askedAtOpen.current = true;
      setTimeout(() => { if (self.aliveRef.current) self.autoRef.current.askPending().catch(notedAs('autosave pending')); }, 3000).unref?.();
    })();
    // The window is gone (quit, a closed Terminal window): its model goes too, unless another window still uses it.
    return () => { self.aliveRef.current = false; letGo(self.serverRef.current); self.serverRef.current = null; self.weightsRef.current?.stop(); self.weightsRef.current = null; };
  };

  // /stop: the model is unloaded and its memory given back. A reply under way stops first; a load
  // under way is called off. Another window on the same copy keeps it: this window only lets go.
  const stopModel = async () => {
    if (self.opts.url) { self.push({ type: 'note', text: `This window uses the model server at ${self.opts.url} (--url). Agentic Coder did not start it, so /stop leaves it running.`, tone: 'dim' }); return; }
    if (self.remoteRef.current.on) { self.push({ type: 'note', text: 'On the remote model: nothing is loaded on this Mac. /remote off goes back to the model on this Mac.', tone: 'dim' }); return; }
    const srv = self.serverRef.current;
    const b = self.battleRef.current;
    const wasOn = self.wantRef.current || Boolean(srv?.port);
    if (!wasOn) {
      // Nothing loaded here; a copy an earlier window left loaded is freed (as `coding stop` does).
      const r = stopIdleServers();
      self.push({ type: 'note', text: r.stopped.length ? `The model was off here; freed the copy an earlier window had left loaded (port ${r.stopped.map((e) => e.port).join(', ')}).` : 'The model is already off. /start loads it.', tone: 'dim' });
      return;
    }
    // A reply under way stops first (as esc does), and the memory's save in the background too.
    if (self.S.current.live !== IDLE || self.agent.busy) {
      self.interrupt();
      for (const t0 = Date.now(); (self.S.current.live !== IDLE || self.agent.busy) && Date.now() - t0 < 10_000;) await new Promise((r) => setTimeout(r, 100));
    }
    self.autoRef.current.cancel();
    self.loadRef.current++; // a load still under way ends quietly
    self.wantRef.current = false;
    b.released = false; b.reloading = false;
    self.serverRef.current = null;
    self.agent.url = 'http://127.0.0.1:0';
    self.agent.slots = null;
    self.agent.warmed = false;
    self.setBattle(null); self.setWaiting(null); self.waitRef.current = null;
    self.setStarting(false); self.setStartPhase('loading');
    self.setModelOff(true);
    self.setRamGb(null);
    const before = availableBytes();
    const { others, done } = letGo(srv);
    // The small search models (the memory's and the code search's) go too; they load again at their next use.
    for (const x of [self.agent.embedder, self.agent.reranker]) {
      if (!x?.server) continue;
      letGo(x.server).done.catch(() => {});
      x.server = null;
    }
    await done.catch(() => {});
    const freed = Math.max(0, availableBytes() - before);
    self.push({ type: 'note', text: others
      ? `This window let go of ${self.model.name}. Another Agentic Coder window still uses it, so it stays loaded until that one quits or types /stop.`
      : `${self.model.name} is unloaded${freed > 5e8 ? `: ${(freed / 1e9).toFixed(1)} GB back to the Mac` : ''}. /start loads it again.`, tone: 'dim' });
  };
  // /start: the model on this Mac loads (the window opens with it off, unless /autostart is on).
  const startModel = () => {
    if (self.opts.url) { self.push({ type: 'note', text: `This window uses the model server at ${self.opts.url} (--url); there is nothing to load.`, tone: 'dim' }); return; }
    if (self.remoteRef.current.on) { self.push({ type: 'note', text: `On the remote model (${remoteLabel(self.settings.remote)}): nothing loads on this Mac. /remote off goes back to this Mac.`, tone: 'dim' }); return; }
    if (self.S.current.starting) { self.push({ type: 'note', text: `${self.model.name} is already loading.`, tone: 'dim' }); return; }
    if (self.serverRef.current?.port) { self.push({ type: 'note', text: `${self.model.name} is already loaded (port ${self.serverRef.current.port}). /stop unloads it.`, tone: 'dim' }); return; }
    self.loadFnRef.current();
  };
  const toggleModel = (how = 'ctrl+t') => {
    if (self.opts.url) { self.flash('This window uses a model server given with --url: nothing here to start or stop', 3000); return; }
    // On a remote nothing loads on this Mac: ctrl+t, like a click, opens the model list.
    if (self.remoteRef.current.on) { self.openModelPicker(); return; }
    if (!self.wantRef.current) { self.startFnRef.current(); return; }
    if ((self.S.current.live !== IDLE || self.agent.busy) && Date.now() - self.toggleArmed.current > 2000) {
      self.toggleArmed.current = Date.now();
      self.flash(`${how === 'click' ? 'Click it' : 'Press ctrl+t'} again to stop the reply and unload ${self.model.name}`, 2000);
      return;
    }
    self.toggleArmed.current = 0;
    self.stopFnRef.current();
  };

  // Not while anything runs (canStartTurn), and only a file that holds a conversation (sessionProblem): a file
  // without its messages left the agent with none, and every message after failed. true when it opened.
  const resumeSession = (id, { takeOver = false } = {}) => {
    if (!canStartTurnFn() || (!takeOver && askTakeOver(self, id))) return false;
    try {
      let s;
      let elsewhere = false;
      try { s = loadSession(self.cwd, id); } catch (e) {
        // Saved under another folder (the window had moved there): opened from there, and the window works there again.
        s = e.code === 'ENOENT' ? findSession(id) : null;
        if (!s) throw e;
        elsewhere = true;
      }
      const why = sessionProblem(s);
      if (why) throw new Error(why);
      if (elsewhere && s.cwd && s.cwd !== self.cwd && existsSync(s.cwd)) {
        self.agent.moveTo(s.cwd);
        self.push({ type: 'note', text: `Opened from ${short(s.cwd)}, where it was saved: this window works there again.`, tone: 'dim' });
      }
      self.agent.messages = s.messages;
      self.agent.messages[0] = { role: 'system', content: self.agent.messages[0].content };
      self.agent.toolsResumed(s);
      self.sessionRef.current = { id: s.id, title: s.title, items: s.items ?? [], open: s.open ?? [] };
      self.setOpenGroups(new Set(s.open ?? []));
      self.rewindRef.current?.setSession(s.id);
      self.agent.startSession('resume').catch(() => {});
      self.push({ type: 'divider', text: `resumed: ${s.title}` }, ...replayed(s.items ?? []));
      if (s.mode) self.setMode(s.mode);
      sharedTick(self);
      return true;
    } catch (e) {
      // The conversation file could not be opened: the folder's checkpoint (checkpoint.mjs) is what is left of
      // the last long task worked on here, so it is named instead of a dead end.
      const cp = checkpointFile(self.cwd);
      self.push({ type: 'note', text: `Could not open that conversation: ${e.message}.${existsSync(cp) ? ` The checkpoint of this folder's last task is on disk: ${cp}` : ''}`, tone: 'error' });
      return false;
    }
  };

  // A conversation on another Mac, picked in /resume ("mac:<host>:<id>"): moved here through its door (conv-move.mjs),
  // saved under this folder, then opened as any other. Like Claude Code's /teleport: one copy goes on from here.
  const resumeFromMac = (key) => {
    const m = macKey(key);
    if (!m || !canStartTurnFn()) return;
    self.push({ type: 'note', text: `Moving that conversation here from ${m.host}…`, tone: 'dim' });
    takeFromMac(m.host, m.id, self.cwd).then((id) => {
      if (self.resumeSession(id)) self.push({ type: 'note', text: `Moved from ${m.host}: it goes on here now, and ${m.host}'s /resume says it moved to this Mac.`, tone: 'dim' });
    }, (e) => self.push({ type: 'note', text: `Could not move it from ${m.host}: ${e.message}`, tone: 'error' }));
  };

  // Continue or resume a saved session given on the command line.
  const resumeAtStart = () => {
    const id = self.opts.resumeId ?? (self.opts.continueLast ? listSessions(self.cwd)[0]?.id : null);
    if (id) self.resumeSession(id);
    else if (self.opts.continueLast) self.push({ type: 'note', text: 'No earlier conversation in this folder yet.', tone: 'dim' });
    // Your SessionStart hooks (a resume runs them in resumeSession); a project's own hooks wait for your yes.
    const started = id ? Promise.resolve() : self.agent.startSession('startup').catch(() => {});
    const theirs = self.agent.userHooks?.project;
    if (theirs?.list.length && theirs.answer === null) self.push({ type: 'note', text: `This project brings its own hooks (.agentic/hooks.json, ${theirs.list.length}): they do not run until you say yes in /hooks.`, tone: 'warn' });
    if (self.agent.userHooks?.error) self.push({ type: 'note', text: `Your hooks: ${self.agent.userHooks.error}. /hooks shows them.`, tone: 'warn' });
    const go = () => { if (self.starting) { self.queuedRef.current = self.opts.prompt; self.setQueued(self.opts.prompt); } else self.sendPrompt(self.opts.prompt); };
    if (self.opts.prompt) { if (!id && self.agent.userHooks?.has('SessionStart')) started.then(go); else go(); }
  };

  // A background job that ended after the reply (agent 'jobs-waiting', tools/jobs.mjs): the model is
  // told and carries on by itself, as Claude Code does (the owner's pick, 3 Oct 2026). With a reply or
  // a message on its way, the model off or loading, or /agents running, it waits: the news then goes
  // with that message, or after /start.
  const jobWake = () => {
    if (!self.agent.idle() || self.queuedRef.current || self.modelOffNow() || self.S.current.starting || self.S.current.remoteState === 'loading' || self.agentsRef.current?.running || self.S.current.live?.shell) return;
    const w = self.agent.jobWake();
    if (!w) return;
    self.push({ type: 'note', text: `↻ ${w.shown}: the model carries on (esc stops it)`, tone: 'dim' });
    const ac = new AbortController();
    self.abortRef.current = ac;
    const plan = self.agent.mode === 'plan' ? '\n\n[Plan mode is on: only read and search. Do not change files or run commands that change anything. Reply with a short numbered plan, then stop.]' : '';
    self.agent.send(`${w.text}${plan}`, { signal: ac.signal, shown: w.shown, wake: true }).catch((e) => sendFailed(e, ac));
  };

  // /rewind's first copy of this folder, and the clean-up of copies no
  // conversation has used for a week, both in the background.
  const cleanUpAtStart = () => {
    const rw = self.rewindRef.current;
    if (!rw) return;
    rw.warm(self.cwd).catch(notedAs('rewind warm'));
    pruneRewind(HOME).catch(notedAs('rewind prune'));
    // Pictures pasted with ctrl+v are kept a week, then let go.
    try { const dir = join(HOME, 'attachments'); for (const f of readdirSync(dir)) { const p = join(dir, f); if (Date.now() - statSync(p).mtimeMs > 7 * 86_400_000) rmSync(p, { force: true }); } } catch { /* none yet */ }
  };

  // Once: a second quit while the first one works (ctrl+d again, /exit, a second ctrl+c) ran your SessionEnd hooks and
  // handed the memory's save over twice (the audit of 18 Nov 2026); keys are not read while it leaves (app-keys.mjs).
  // A step that fails does not keep the others from running, nor the window from closing.
  const quitFn = async () => {
    if (self.quittingRef.current) return;
    self.quittingRef.current = true;
    const quietly = (fn) => { try { return fn(); } catch { return undefined; } };
    try {
      self.setLeaving(true);
      quietly(() => self.loopsRef.current?.close());
      quietly(() => self.agent.jobs?.stopAll()); // the background commands end with the window
      quietly(() => self.closeProfiles()); // the router's own connections; this window's meters written
      await Promise.resolve(quietly(() => self.agent.endSession('quit'))).catch(() => {}); // your SessionEnd hooks, 5 s at most
      quietly(() => self.abortRef.current?.abort());
      quietly(() => self.btwRef.current?.ac.abort());
      quietly(() => self.saveNow());
      // What the memory has not saved yet is handed to a process of its own,
      // which needs the model a little longer and stops it when it is done.
      // With the model off, the save waits for the next /start here instead: nothing loads after you quit.
      const off = !self.opts.url && !self.remoteRef.current.on && !self.serverRef.current?.port;
      const handed = quietly(() => self.autoRef.current.leave({ stopAfter: true, modelOff: off, given: Boolean(self.opts.url) }));
      // Otherwise the model goes now (the user's pick, 30 Sep 2026: not kept loaded after you
      // quit), unless another window still uses it; the small search models go with it.
      const srv = self.serverRef.current;
      self.serverRef.current = null;
      if (handed) {
        await self.agent.embedder?.stop({ keep: true }).catch(() => {});
        await self.agent.reranker?.stop({ keep: true }).catch(() => {});
        await srv?.stop({ keep: true }).catch(() => {});
      } else {
        const small = [self.agent.embedder?.server, self.agent.reranker?.server].map((x) => quietly(() => letGo(x).done.catch(() => {})));
        await Promise.all([quietly(() => letGo(srv).done.catch(() => {})), ...small]);
      }
      quietly(() => self.remoteRef.current.conn?.stop());
      // Your MCP servers stop with the session (a program is ended, a connection closed).
      await Promise.race([Promise.resolve(quietly(() => self.mcpHub?.stopAll())).catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
    } finally { self.exit(); }
  };

  // /update: Agentic Coder starts again on the new code (the launcher builds GitHub's main) and
  // picks this conversation back up; the model stays loaded in between. Run from the source
  // (bun run start), an update only on GitHub is brought into the repo's main first, if git can
  // do that without touching anything uncommitted.
  const updateNowFn = async () => {
    const w = self.updateRef.current;
    if (!w?.repo) { self.push({ type: 'note', text: 'Updates are looked for when Agentic Coder runs from its repo (the coding command); AGENTIC_NO_UPDATE=1 turns them off.', tone: 'dim' }); return; }
    if (self.S.current.live.phase === 'working' || self.S.current.perm) { self.push({ type: 'note', text: 'Agentic Coder is busy. Let it finish (or press esc), then /update.', tone: 'warn' }); return; }
    const u = await w.check();
    const built = process.env.AGENTIC_BUILT_COMMIT;
    if (!u && built) {
      // Main, always: what the folder has and main does not is not in any restart (update.mjs notOnMain).
      const mine = await notOnMain(w.repo).catch(() => []);
      const own = !mine.length ? '' : ` ${mine.length === 1 ? `${mine[0]} is changed in the folder and is` : `${mine.length} files of the app are changed in the folder and are`} not on main yet: push, then /update.`;
      self.push({ type: 'note', text: `Agentic Coder is up to date: it runs GitHub's main (${built.slice(0, 7)}).${own}`, tone: 'dim' });
      return;
    }
    if (!u) { self.push({ type: 'note', text: 'Agentic Coder is up to date: no new code on main since this window started.', tone: 'dim' }); return; }
    if (u.kind === 'pull') {
      const r = await bringIn(w.repo);
      if (!r.ok) { self.push({ type: 'note', text: `Could not bring the update in: ${r.why}. Pull it into the repo yourself, then /update.`, tone: 'warn' }); return; }
    }
    if (!canRestart()) { self.push({ type: 'note', text: `The update is ${u.kind === 'pull' ? 'in the repo now' : 'on main'}. This window was not started by the coding command, so quit and start it again to use it.`, tone: 'warn' }); return; }
    // Leaving now: once, and no keys meanwhile (as quitFn).
    if (self.quittingRef.current) return;
    self.quittingRef.current = true;
    self.push({ type: 'note', text: '↻ Restarting on the update…', tone: 'dim' });
    self.abortRef.current?.abort();
    self.saveNow();
    const s = self.sessionRef.current;
    const level = thinkingLevel(self.model, self.thinking, self.effort).id;
    self.onRestart?.([
      ...(s.title ? ['--resume', s.id] : []),
      ...folderArgs(self.cwd, self.opts.cwd),
      ...(self.opts.url ? ['--url', self.opts.url] : []),
      ...(self.opts.flows === false ? ['--no-flows'] : []),
      ...(self.opts.way ? ['--way', self.opts.way] : []),
      ...(self.opts.ctx ? ['--ctx', String(self.opts.ctx)] : []),
      ...(['low', 'medium', 'high'].includes(level) ? ['--effort', level] : []),
      // The model loaded now stays loaded across the restart, so the new version joins it at once.
      ...(!self.opts.url && !self.remoteRef.current.on && self.serverRef.current?.port ? ['--start'] : []),
    ]);
    self.setLeaving(true);
    // Kept loaded for the new version, which joins it at its start (--start above).
    const srv = self.serverRef.current;
    self.serverRef.current = null;
    await srv?.stop({ keep: true }).catch(() => {});
    self.exit();
  };

  const interruptFn = () => {
    self.abortRef.current?.abort();
    askLineFor(self.setPerm).drop();
    const p = self.S.current.perm;
    if (p) { p.resolve({ choice: 'no' }); self.setPerm(null); }
    if (self.answerRef.current) { self.answerRef.current({ choice: 'no' }); self.answerRef.current = null; self.setAnswerWait(false); }
  };

  // /btw: asked on the side lane with a copy of the conversation, while the
  // main job goes on; its own stop, so closing it never touches the main job.
  const closeBtwFn = () => {
    self.btwRef.current?.ac.abort();
    self.btwRef.current = null;
    self.setBtw(null);
    // A memory save that stepped aside for the question may run now.
    if (!self.agent.busy) self.autoRef.current?.schedule();
  };
  const askBtwFn = async (question) => {
    self.btwRef.current?.ac.abort();
    const id = ++self.seq;
    const ac = new AbortController();
    self.btwRef.current = { id, ac };
    const mine = (fn) => self.setBtw((b) => (b && b.id === id ? fn(b) : b));
    self.setBtw({ id, question, text: '', phase: 'answering', startedAt: Date.now(), scroll: null, status: statusNow({ busy: self.agent.busy, live: self.S.current.live, todos: self.agent.todos, messages: self.agent.messages }) }); // what it does now, at once
    self.autoRef.current.cancel(); // the side lane is the memory save's too
    try {
      // On a remote: who answers is chosen there (the lowest model that is ready, else the main one).
      const rm = self.remoteRef.current.on ? self.S.current.model?.remote : null;
      const remote = rm && rm.kind !== 'llama' ? {
        kind: rm.kind, ollama: Boolean(rm.ollama), main: rm.model,
        models: self.S.current.catalog?.models ?? [], picked: self.agent.helperJobs?.side?.on ? self.agent.helperJobs.side.model : null,
        memo: (self.sideMemo.current[self.agent.url] ??= {}),
      } : null;
      const r = await askAside({ agent: self.agent, question, live: self.S.current.live, signal: ac.signal, remote, tryMs: Number(process.env.AGENTIC_BTW_TRY_MS) || undefined, onText: (all) => mine((b) => ({ ...b, text: all, phase: 'writing' })), onNote: (wait) => mine((b) => (b.phase === 'answering' ? { ...b, wait } : b)) });
      if (ac.signal.aborted) return;
      if (r.noRoom) mine((b) => ({ ...b, phase: 'noroom', text: "No room for a side question right now: the conversation fills the model's memory. Ask again after this step, or /compact when it is done." }));
      else mine((b) => ({ ...b, phase: r.text ? 'done' : 'error', text: r.text || 'No answer came back. Try asking again.', who: r.text ? r.who ?? null : null }));
    } catch (e) {
      if (!ac.signal.aborted) mine((b) => ({ ...b, phase: 'error', text: `Could not answer: ${e.message}` }));
    }
  };

  // A ! line: not while anything runs (canStartTurn: it took a reply's live line, and its end left the reply without
  // one), with a stop of its own (esc and ctrl+c stop it, as a reply; before, `!sleep 100` ran its 120 s out). A
  // message typed meanwhile waits (app-keys.mjs submit: live.shell) and goes when it ends.
  const runShellFn = async (command) => {
    if (!command) return;
    if (!canStartTurnFn()) return;
    const ac = new AbortController();
    self.abortRef.current = ac;
    const id = ++self.seq;
    self.setLive({ phase: 'working', turnStart: Date.now(), verb: 'Running', tokens: 0, running: { label: 'Bash', arg: command }, shell: id });
    let r;
    try { r = await runCommand(command, { cwd: self.cwd, maxLines: 200, sandbox: false, signal: ac.signal }); } // you typed it: no fence
    catch (e) { r = { lines: [`Could not run it: ${e?.message ?? e}`], code: null }; }
    finally { self.setLive((l) => (l.shell === id ? IDLE : l)); if (self.abortRef.current === ac) self.abortRef.current = null; }
    const stopped = ac.signal.aborted;
    self.push({ type: 'bash', command, lines: r.lines, code: r.code });
    if (stopped) self.push({ type: 'note', text: `Stopped: ! ${command}`, tone: 'dim' });
    self.fold({ title: `! ${command}`, text: r.lines.join('\n') });
    self.pendingContext.current.push(`[The user ran \`${command}\` in the terminal (${stopped ? 'stopped by the user' : `exit ${r.code}`}). Output:\n${r.lines.slice(-60).join('\n')}]`);
    // What waited for it: the next message typed meanwhile, else a background job's news.
    const q = self.queuedRef.current;
    if (q && !self.agent.busy && !self.agent.sending && !self.modelOffNow() && !self.S.current.starting) { self.queuedRef.current = null; self.setQueued(null); setTimeout(() => self.sendPrompt(q), 50); }
    else setTimeout(() => self.jobWakeRef.current?.(), 50);
  };

  const doctorFn = () => {
    const ok = (b) => (b ? '✓' : '✗');
    // Your MCP servers (/mcp), one row each: connected with its tools, off, or why it is not running and where its log is.
    const mcpRows = (self.mcpHub?.status() ?? []).map((s) => [`${s.state === 'connected' ? '✓' : s.state === 'off' || s.state === 'starting' ? '·' : '✗'} mcp ${s.name}`.slice(0, 21), s.state === 'connected' ? `${s.tools} tool${s.tools === 1 ? '' : 's'} · ${s.version ?? s.era ?? ''} · ${s.where}` : s.state === 'off' ? 'off · /mcp switches it on' : s.state === 'starting' ? 'starting…' : `${s.error ?? s.state} · its log: ${short(mcpLogFile(s.name))}`]);
    // On a remote: where it is, how it connects, how it answered; this Mac's model files do not matter.
    if (self.model.remote) {
      const c = self.remoteRef.current.conn;
      const r = self.settings.remote ?? DEFAULT_REMOTE;
      self.push({ type: 'panel', title: 'Doctor · on a remote model', pad: 22, rows: [
        [`${ok(Boolean(c))} remote`, c ? `${remoteLabel(r)} · ${kindWord(r.kind)} · ${r.connect === 'ssh' ? `SSH tunnel on port ${c.tunnel?.port}` : r.connect} · answered in ${c.info.ms ?? '?'} ms` : `not connected: ${self.remoteRef.current.why ?? 'not started'}`],
        [`${ok(!r.key || Boolean(c))} API key`, r.key ? `${keyStore() === 'keychain' ? 'in the Keychain' : 'in the key file'} (••••${r.keyEnd ?? ''})` : 'none'],
        [`${ok(Boolean(c))} model`, c ? `${c.info.model ?? self.model.name} · context ${Math.round(self.agent.ctx / 1024)}k${c.slots > 1 ? ` · ${c.slots} slots` : ''}` : '—'],
        [`${ok(!remoteRisk(r))} privacy`, remoteRisk(r) ?? (r.connect === 'ssh' ? 'through ssh' : r.connect === 'https' ? 'https' : 'http on a private network')],
        [`${ok(true)} terminal`, `${process.env.TERM_PROGRAM ?? 'unknown'} · ${process.env.COLORTERM === 'truecolor' ? 'true colour' : '256 colours'} · ${self.columns}×${self.rows}`],
        ...mcpRows,
      ] });
      return;
    }
    const bin = serverBinOf(self.model);
    const ver = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    const file = modelPath(self.model);
    const size = onDiskBytes(self.model);
    const avail = availableBytes();
    let disk = null;
    try { const f = statfsSync(home); disk = (f.bavail * f.bsize) / 1e9; } catch {}
    self.push({
      type: 'panel', title: 'Doctor', pad: 22, rows: [
        [`${ok(ver.status === 0)} model server`, ver.status === 0 ? `${engineOf(self.model).id} ${(ver.stderr + ver.stdout).match(/build \d+/)?.[0] ?? 'ok'} · ${short(bin)}` : `missing at ${short(bin)}`],
        [`${ok(size === self.model.bytes)} model file`, size ? `${(size / 1e9).toFixed(2)} GB · ${short(file)}` : `missing: download ${self.model.url}`],
        // Off is fine (it waits for /start), so it is not marked as a fault.
        self.modelOffNow() ? ['· server running', 'no: the model is off · /start loads it'] : [`${ok(!!self.agent.url && !self.starting)} server running`, self.serverRef.current?.port ? `port ${self.serverRef.current.port}, context ${Math.round(self.agent.ctx / 1024)}k` : self.opts.url ? self.opts.url : 'not running'],
        [`${ok(true)} vision`, !self.model.vision ? `${self.model.name} cannot look at pictures` : self.agent.canSee ? 'on: it can look at pictures in this window' : existsSync(visionPath(self.model)) ? 'off: turns on when you attach a picture' : `not downloaded: attaching a picture offers it (${(self.model.vision.bytes / 1e9).toFixed(2)} GB), or coding setup`],
        [`${ok(avail > needBytes(self.model, 16384))} free memory`, `${(avail / 1e9).toFixed(1)} GB (32k needs ${(needBytes(self.model, 32768) / 1e9).toFixed(1)} GB, 16k ${(needBytes(self.model, 16384) / 1e9).toFixed(1)} GB)`],
        [`${ok(disk === null || disk > 2)} disk space`, disk === null ? 'unknown' : `${disk.toFixed(1)} GB free`],
        [`${ok(true)} terminal`, `${process.env.TERM_PROGRAM ?? 'unknown'} · ${process.env.COLORTERM === 'truecolor' ? 'true colour' : '256 colours'} · ${self.columns}×${self.rows}`],
        ...mcpRows,
      ],
    });
  };

  // /agents: the window grows while its tree is open and goes back after (agents-window.mjs).
  const agentsGrow = () => {
    if (!canResize() || self.agentsSize.current) return;
    const cur = { columns: process.stdout.columns, rows: process.stdout.rows };
    const to = growTo(cur);
    if (!to) return;
    self.agentsSize.current = cur;
    try { process.stdout.write(resizeSeq(to[0], to[1])); } catch { /* the window stays as it is */ }
  };
  const agentsGiveBack = () => {
    const was = self.agentsSize.current;
    self.agentsSize.current = null;
    if (!was || !canResize()) return;
    try { process.stdout.write(resizeSeq(was.columns, was.rows)); } catch { /* it stays big */ }
  };
  const openAgentsTree = () => { self.setAgentsView('tree'); agentsGrow(); };
  // /loop: the board takes this window, grown to fit three cards where the terminal follows that
  // (as /agents does), and esc gives the window back. arg: the words after /loop (loops-board.mjs
  // openFromChat): none, the cards or the Library; a sentence or a kept loop's name, the wizard's last step.
  const openLoops = ({ arg = '' } = {}) => {
    const m = self.loopsOf();
    if (!self.loopsUi.current) self.loopsUi.current = newLoopsUi({ inApp: true });
    openLoopsFrom(self.loopsUi.current, arg, m.snapshot());
    if (canResize() && !self.loopsSize.current) {
      const cur = { columns: process.stdout.columns, rows: process.stdout.rows };
      const to = growTo(cur, [168, 46]);
      if (to) { self.loopsSize.current = cur; try { process.stdout.write(resizeSeq(to[0], to[1])); } catch { /* the window stays as it is */ } }
    }
    self.setLoopsOn(true);
  };
  const closeLoops = () => {
    self.setLoopsOn(false);
    const was = self.loopsSize.current;
    self.loopsSize.current = null;
    if (was && canResize()) { try { process.stdout.write(resizeSeq(was.columns, was.rows)); } catch { /* it stays big */ } }
  };
  // The board as loops-board.mjs takes it: { state, ui, quit, send }.
  const loopsBoard = (m, ui) => {
    const b = {
      state: m.snapshot(), ui, quit: closeLoops,
      // What the board sends goes straight to the loops here (the board in another terminal sends a file).
      send: (cmd) => {
        const r = m.apply(cmd);
        if (r?.then) r.then((u) => { loopsReply(ui, m.loops, u); self.setLoopsTick((x) => x + 1); });
        else loopsReply(ui, m.loops, r);
        self.setLoopsBadge(self.loopsBadgeOf(m));
      },
    };
    return b;
  };
  // A key while /loop's board has the window, as the board's own key names (loops-board.mjs keysOf).
  const loopsKey = (ch, key) => {
    const m = self.loopsRef.current, ui = self.loopsUi.current;
    if (!m || !ui) { closeLoops(); return; }
    const keys = key.return ? ['enter'] : key.escape ? ['esc'] : key.backspace || key.delete ? ['backspace'] : key.upArrow ? ['up'] : key.downArrow ? ['down'] : key.leftArrow ? ['left'] : key.rightArrow ? ['right']
      : key.tab ? [key.shift ? 'shiftTab' : 'tab'] : key.ctrl && /^[a-z]$/i.test(ch) ? [`^${ch.toUpperCase()}`] : key.meta ? []
      // Text and enter that arrive together (a busy Mac reads them as one chunk) are the letters, then enter: the enter
      // was dropped with the other control characters, so the wizard stayed on its step (13 Oct 2026, app-loops).
      : [...String(ch ?? '')].map((c) => (c === '\r' ? 'enter' : c)).filter((c) => c === 'enter' || c >= ' ');
    const b = loopsBoard(m, ui);
    for (const k of keys) { loopsHandleKey(b, k); b.state = m.snapshot(); }
    self.setLoopsTick((x) => x + 1);
  };
  // A paste or a dropped file while the board has the window: step 1 attaches a picture (loops-board.mjs handlePaste).
  const loopsPaste = (text) => {
    const m = self.loopsRef.current, ui = self.loopsUi.current;
    if (!m || !ui) { closeLoops(); return; }
    loopsHandlePaste(loopsBoard(m, ui), text);
    self.setLoopsTick((x) => x + 1);
  };
  const closeAgents = () => { self.setAgentsView(null); agentsGiveBack(); };
  const startAgents = (request, { demo = false, saved = null } = {}) => {
    const driver = demo ? demoDriver() : agentDriver(self.agent);
    const run = new AgentsRun({ request, driver, saved });
    self.agentsRef.current = run;
    // Accept edits for the run: the stop list asks about what matters; your mode comes back after.
    const before = self.agent.mode;
    if (!demo && before === 'ask') self.setMode('edits');
    run.on('state', (st) => self.setAgentsState({ ...st }));
    run.on('end', (st) => {
      if (!demo && before === 'ask') self.setMode('ask');
      self.setAgentsState({ ...st });
      const v = st.verdict ?? {};
      const files = demo ? 'a pretend run: nothing was written' : st.place ? `its files in ${st.place}/ (yours are as they were)` : 'SPEC.md, CONSTRAINTS.md, tasks/plan.md, tasks/todo.md, tasks/review.md and tasks/ship.md';
      self.push({ type: 'note', text: `/agents ${v.kind === 'go' ? 'GO' : v.kind === 'nogo' ? 'NO-GO' : v.kind === 'failed' ? 'stopped by an error' : 'stopped'}${v.why ? `: ${v.why}` : ''} · ${st.items[2]?.filter((t) => t.state === 'done').length ?? 0} tasks done · ${files} · nothing committed (read git diff, then commit). /agents opens the tree again.`, tone: v.kind === 'go' ? 'dim' : 'warn' });
      // A few seconds on the result, then the window is yours again.
      setTimeout(() => { if (self.agentsRef.current === run && !run.running) closeAgents(); }, 4000);
    });
    self.setAgentsState({ ...run.state });
    self.push({ type: 'note', text: `/agents${demo ? ' demo (a pretend run, nothing is written)' : ''}: ${request}`, tone: 'dim' });
    openAgentsTree();
    run.start(saved?.stage ?? 0);
  };
  // The answer to the question the run waits on; "type it" takes your next line in the chat.
  const agentsAnswer = (n) => {
    const run = self.agentsRef.current, g = run?.state.gate;
    if (!g || n < 0 || n >= g.opts.length) return;
    if (g.typeAt === n) {
      self.setAgentsView('chat');
      self.answerRef.current = ({ text }) => { run.answer(n, text); self.setAgentsView('tree'); };
      self.setAnswerWait(true);
      self.setPlaceholder('Type your answer for /agents, then enter');
      return;
    }
    run.answer(n);
  };
  const agentsKey = (ch, key) => {
    const run = self.agentsRef.current, st = run?.state;
    if (!run) return false;
    if (key.ctrl && ch === 'c') return false;
    if (key.escape) { if (run.running) self.setAgentsView('chat'); else closeAgents(); return true; }
    const g = st.gate;
    if (g) {
      if (/^[1-9]$/.test(ch) && Number(ch) <= g.opts.length) { agentsAnswer(Number(ch) - 1); return true; }
      if (key.upArrow || key.downArrow) { g.sel = (g.sel + (key.upArrow ? g.opts.length - 1 : 1)) % g.opts.length; self.setAgentsState({ ...st }); return true; }
      if (key.return) { agentsAnswer(g.sel); return true; }
    }
    if (ch === 'p' && !key.ctrl && !key.meta) { if (st.paused) run.resume(); else run.pause(); return true; }
    // Typing anything else goes to the chat, where it is a note for the next step.
    if (ch && !key.ctrl && !key.meta && !key.return && !key.tab) { self.setAgentsView('chat'); return false; }
    return true;
  };
  return { busyNoteFn, canStartTurnFn, sendPromptFn, agentEvents, arenaTick, loadModel, windowOpens, stopModel, startModel, toggleModel, resumeSession, resumeFromMac, resumeAtStart, jobWake, cleanUpAtStart, quitFn, updateNowFn, interruptFn, closeBtwFn, askBtwFn, runShellFn, doctorFn, openAgentsTree, openLoops, loopsKey, loopsPaste, startAgents, agentsKey };
}
