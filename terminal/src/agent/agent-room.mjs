// The Agent's room in memory (agent.mjs): what the conversation takes, trimming it, dropping older
// copies, notes when memory fills, and starting again from them.
// Its methods are put on Agent.prototype by agent.mjs, so this is the Agent: every this.x() is the agent's own.
import { oldThinking } from '../flows/llm.mjs';
import { endpointOf, HEARTH_CTX, effortBudget } from '../../../models/index.mjs';
import { streamChat } from './client.mjs';
import { plainRead, resolvePath, toolNameOf } from './tools.mjs';
import { basename, relative } from 'node:path';
import { SeenFiles } from './seen.mjs';
import { pairedResults } from './tool-ids.mjs';
import { replyTiming, keptOf } from './timing.mjs';
import { AUTO, CALL_STOPS, CUT_MARK, DOOR_MARGIN, DOOR_PER, DOOR_PER_MIN, DOOR_REPLY, KEEP_THOUGHTS, LATE_AT, LEAST_THINK, NOTES_ROOM, ROUTINE_THINK, NOTES_THINK, STEP_DOWN_CAP, TIDY_EARLY, TOP_NOTES_GAIN, TRIM_TO, auto, beforeCall, keyLines, planList, replyRoom, tokFor } from './agent-said.mjs';
import { canOf } from './abilities.mjs';
import { ledgerOf } from './ledger.mjs';
import { saveCheckpoint } from './checkpoint.mjs';

export class RoomPart {
  // How full a request may get before it tidies (agent-said.mjs LATE_AT): Trim at, or later.
  get roomAt() { return Math.max(this.trimAt, LATE_AT); }

  // Between messages (agent-work.mjs, before the read-ahead): what tidying it needs, now, while you read; no
  // notes and no summary here (they cost a model call and start the conversation over).
  // On hearth (30 Nov - 5 Dec 2026) it waited until the conversation was nearly full (BETWEEN_LATE under the request's
  // own line), and then only older copies went, and only when that frees enough (fitContext): a tidy at 60% had hearth read the
  // conversation again to free room nobody needed yet (26 Nov 2026: 3,748 tokens freed after an answer, then 55.8k
  // read again in 299 s). Behind its door the read-ahead may land on another server than the next message, and a
  // run that works alone has no one reading; one Ollama service still reads the tidied conversation while you read.
  // → true when it changed the conversation: on hearth agent-work.mjs then reads it ahead even after an answer that
  // didn't think (3 Dec 2026, the owner: "the agentic coder is waiting too long"; that day 42 older runs of one
  // command, about 28k tokens, were dropped between messages and the next message waited for the whole read).
  // From 5 Dec 2026 nothing was changed between messages on hearth at all: when the room ran out during a request, the
  // notes came first. Since 7 Dec 2026 night (the owner's pick "Keep 64k, smarter cleanup": at 64k one afternoon's task
  // filled up 10 times and trimmed 5, each a read of 35-60k tokens, and every set of notes lost what it had read) hearth
  // tidies between messages again once the conversation is within TIDY_EARLY of the request's line, so the next request
  // starts with room: older copies, then old output, never notes; agent-work.mjs reads it ahead while you read.
  lateTidy() { return canOf(this).tidiesLate; }
  async tidyBetween() {
    const before = this.estNow();
    const at = this.lateTidy() ? this.roomAt - TIDY_EARLY : Math.max(TRIM_TO + 0.05, this.trimAt - TIDY_EARLY);
    await this.fitContext(null, { at, between: true });
    return this.estNow() < before;
  }

  // What the conversation holds now, the two newest messages counted (they
  // may not be in ctxUsed yet).
  estNow() {
    return this.ctxUsed + this.messages.slice(-2).reduce((n, m) => n + tokFor(this, typeof m.content === 'string' ? m.content : ''), 0);
  }

  // The thinking the next reply may use: none with thinking off, STEP_DOWN_CAP
  // past half the request's time, else the model's cap, shrunk to what fits
  // under the trim line with the answer's 2,048 (but never below LEAST_THINK).
  thinkRoom(est = this.estNow()) {
    if (!this.thinking) return 0;
    // Its budget at this step's effort (effortBudget: Medium the model's own, High twice it; a cap you picked holds).
    const full = effortBudget(this.model, this.stepEffort?.() ?? this.effort);
    const cap = this.steppedDown() ? STEP_DOWN_CAP : this.routineStep() ? Math.min(full, ROUTINE_THINK) : full;
    const fits = Math.floor(this.ctx * this.roomAt - est - 2048);
    return Math.max(Math.min(cap, LEAST_THINK), Math.min(cap, fits));
  }

  // A routine step (ROUTINE_THINK): past the first step of your message, with the last step's tools landed and no
  // question of its own just answered. Only where the service ends thinking at our cap (capsThinking), never with
  // AGENTIC_THINK=old.
  routineStep() {
    const t = this.turn;
    if (!t || !(t.step > 0) || t.errorsInRow > 0 || t.lastAsked || oldThinking() || !this.capsThinking?.()) return false;
    return true;
  }

  // What a restart from notes keeps: the instructions, the request and the
  // notes that go with it (design cards, a skill…), and the tools.
  keptTokens() {
    const opening = (this.turn?.opening ?? []).filter((m) => this.messages.includes(m));
    return this.withTurnNotes([this.messages[0], ...opening]).reduce((n, m) => n + tokFor(this, typeof m.content === 'string' ? m.content : ''), 0) + 1300;
  }

  // /rewind: the conversation goes back to before messages[at] (a message
  // of yours). What the model knew from after it goes with it.
  cutBefore(at) {
    if (!(at > 0 && at < this.messages.length)) return false;
    this.messages.length = at;
    this.turn = null;
    this.todos = null;
    this.keptWrite = null;
    this.readFiles = new SeenFiles();
    // What it was told of saved instructions after this point is gone with it: the next message tells it again (holdSystem).
    this.systemKnown = null;
    this.mapGiven = this.messages.some((m) => m.role === 'tool' && String(m.content).startsWith('Code files in the project'));
    ledgerOf(this).recount(this.messages);
    return true;
  }

  // Keep the conversation inside the model's memory: first empty old tool
  // outputs, then (if still too big) replace the history with a summary.
  // Emptying an old output makes the model re-read everything after it, so
  // it happens rarely and deeply: past trimAt, the oldest outputs go until
  // the conversation is under TRIM_TO. (Trimming just enough once emptied the
  // file the model had just read, so it read it again, step after step.)
  // at: the share that starts it (Trim at when called alone; the step loop passes roomAt); between: a tidy between
  // messages, which only empties and drops, never notes or a summary.
  async fitContext(signal, { at = this.trimAt, between = false } = {}) {
    // The next reply needs its room too: at 16k, trimming without counting it
    // let a High reply run into the end of the memory mid-thought. The room is
    // the answer's 2,048 and the thinking that still fits (thinkRoom): in a
    // tight memory the thinking shrinks first, and nothing is cut while it fits.
    let est = this.estNow();
    const room = replyRoom(this.thinking, this.thinkRoom(est));
    // Where the cleanup starts: the model's whole memory, or /remote's Clean up at (cleanCap), and on hearth no later than
    // its door's own count allows (doorCap).
    const cap = Math.min(this.cleanCap, this.doorCap(est, room, at));
    // The tool list changed on hearth mid-conversation (agent-mcp.mjs mcpTake, topBefore): the next step reads everything again
    // anyway. A conversation TOP_NOTES_GAIN longer than a restart writes its notes first, on the top the server still holds,
    // and starts over from them with the new list: one short read instead of the whole conversation.
    if (!between && this.topBefore) {
      const top = this.topBefore;
      this.topBefore = null;
      const kept = this.keptTokens();
      if (this.whenFull === 'notes' && est > kept + NOTES_ROOM + TOP_NOTES_GAIN && kept + NOTES_ROOM + room < cap * at && est + NOTES_ROOM + NOTES_THINK < this.ctx * 0.97 && await this.notesInPlace(signal, { top })) return;
    }
    if (est + room < cap * at) return;
    // Notes and a summary both start over from what a restart keeps. When that
    // alone leaves no room for a reply, they free nothing and come back after
    // the very next step: at 16k a 7,300-token start wrote notes four times in
    // 18 minutes and changed nothing (countdown card, 1 Oct). Then only
    // trimming old output can help.
    const kept = this.keptTokens();
    const restartFits = kept + NOTES_ROOM + room < cap * at;
    if (!between && !restartFits && this.turn && !this.turn.toldTight) {
      this.turn.toldTight = true;
      this.emit('note', { text: `The ${Math.round(cap / 1024)}k memory is nearly all taken by this request's start (about ${kept.toLocaleString('en-US')} tokens: the instructions, the request and what came with it), so notes would free nothing; carrying on without them. ${cap < this.ctx ? 'A later Clean up at in /remote’s More' : 'A bigger memory in /effort'} gives it room.`, tone: 'warn' });
    }
    // On a model on another machine, older copies go first (dropSuperseded): what the conversation holds a
    // newer copy of frees room and loses nothing, where notes start the conversation over and the model reads
    // its files again. Only when that leaves real room (8% of the memory); else the notes, as before.
    // What it would free is worked out before anything is changed (30 Nov 2026): a changed old message is read
    // again from there on, and a drop that freed too little went on to the notes anyway, so the notes were written
    // in a conversation the service had to read again first, and then it started over from them (hearth, 26 and
    // 27 Nov: 6,821 and 7,208 tokens dropped, then 275 s and 302 s of reading for 200 words of notes). Too little:
    // the conversation stays as the service holds it and the notes come first; the copies go only if no notes can
    // come, or none came. Between messages on hearth nothing else is worth a whole read: the next request's notes
    // cost none.
    const notesFit = () => !between && this.whenFull === 'notes' && restartFits && est + NOTES_ROOM + NOTES_THINK < this.ctx * 0.97;
    let copies = false; // older copies found and left where they are, for now
    const dropCopies = () => {
      copies = false;
      const d = this.dropSuperseded();
      if (!d.freed) return;
      est -= d.freed;
      ledgerOf(this).free(d.freed);
      this.changedOld = 'older copies were dropped';
      const what = [d.reads ? `${d.reads} older read${d.reads === 1 ? '' : 's'} of ${d.files} file${d.files === 1 ? '' : 's'}` : '', d.writes ? `${d.writes} older version${d.writes === 1 ? '' : 's'} it wrote` : '', d.runs ? `${d.runs} older run${d.runs === 1 ? '' : 's'} of the same command` : ''].filter(Boolean).join(', ');
      this.emit('note', { text: `Memory: dropped what it has a newer copy of (${what}), about ${d.freed.toLocaleString('en-US')} tokens${between ? ', between messages' : ''}.`, tone: 'dim' });
    };
    // On hearth the notes come first, and nothing is touched between messages (5 Dec 2026, the owner: "thats where it felt
    // slow, i want to optimize that"; their pick "Notes once, early"). A dropped copy had the server read everything after
    // it again, up to 80k tokens at about 200 a second on Poseidon's seats, where the notes are written on the conversation
    // as it holds it and only the new start (about 25k) is read once. The copies still go when no notes can come, or none came.
    // On hearth since 7 Dec 2026 night (the owner's pick "Keep 64k, smarter cleanup"; tidyBetween): older copies, then old
    // output, and the notes only when those free too little. At 64k a read of the whole conversation is under a minute and
    // a half on the faster servers, where the notes cost a step, a read of the new start, and the files it had read.
    const onHearth = this.lateTidy();
    if (this.model?.remote) {
      const would = this.dropSuperseded({ dry: true }).freed;
      if (would && est - would + room < cap * (at - 0.08)) { dropCopies(); return; }
      if (would) { if (!onHearth && notesFit()) copies = true; else dropCopies(); }
    }
    // Notes first (but on hearth). Emptying old output makes the model read again everything
    // after it (measured: 186 to 261 s each time, up to half of a long try).
    // Its notes are written in the conversation it already holds, so only
    // the notes themselves are read afterwards.
    if (!onHearth && notesFit() && await this.notesInPlace(signal)) return;
    if (copies) dropCopies();
    let freed = 0;
    // Old thinking first: every step before the newest KEEP_THOUGHTS keeps
    // only its cause/fix lines (keyLines); the rest served its step already.
    const thoughts = this.messages.filter((m) => m.role === 'assistant' && m.reasoning_content);
    for (const m of thoughts.slice(0, -KEEP_THOUGHTS)) {
      const kept = keyLines(m.reasoning_content, 3).join(' ');
      if (kept === m.reasoning_content) continue;
      freed += Math.max(0, tokFor(this, m.reasoning_content) - tokFor(this, kept));
      if (kept) m.reasoning_content = kept;
      else delete m.reasoning_content;
    }
    // Then old tool outputs, oldest first, down to TRIM_TO.
    const tools = this.messages.map((m, i) => (m.role === 'tool' ? i : -1)).filter((i) => i > 0);
    const keep = new Set(tools.slice(-2)); // the two newest outputs stay
    for (const i of tools) {
      if (est - freed < cap * TRIM_TO) break;
      const m = this.messages[i];
      if (keep.has(i) || m.keep || m.content.length <= 300) continue;
      freed += tokFor(this, m.content);
      m.content = `[older output removed to save space: ${m.content.slice(0, 120).replace(/\n/g, ' ')}…]`;
    }
    est -= freed;
    ledgerOf(this).free(freed);
    if (freed) { this.changedOld = 'old tool output was trimmed'; this.emit('note', { text: `Trimmed old tool output to save memory (about ${freed.toLocaleString()} tokens${between ? ', between messages' : ''}).`, tone: 'dim' }); }
    // hearth: what the copies and the trim could not free, the notes do.
    if (onHearth && est + room >= cap * at && notesFit() && await this.notesInPlace(signal)) return;
    if (!between && restartFits && est + room >= cap * this.fullAt) await this.compact(signal);
  }

  // hearth's door refuses a request whose prompt, by its own count, and DOOR_REPLY of reply pass its window (HEARTH_CTX).
  // It counts characters (outsiderdoor.mjs promptParts: each message's words, the tools it called, the tools offered) at
  // three a character or fewer, learnt from the key's own jobs: about 1.15-1.25 of the model's tokens on this app's
  // conversations (7 Dec 2026: a step at 53,384 tokens was refused as 66,036 with its reply). The cleanup line it allows,
  // by the model's tokens, at the share at: the room under the door's line at its count of now, the reply's room added.
  // Infinity off hearth, with a Clean up at of yours, or with nothing sent yet.
  doorCap(est, room, at) {
    if (!this.lateTidy() || this.workRoom > 0 || !(est > 0) || !(at > 0)) return Infinity;
    const count = this.doorCount();
    if (!(count > 0)) return Infinity;
    const line = (canOf(this).window || HEARTH_CTX) - DOOR_REPLY - DOOR_MARGIN;
    const perToken = Math.max(1, count / est);
    return Math.floor((line / perToken + room) / at);
  }
  // The door's count of the next request (doorCap): the characters it counts (doorChars), at its characters a token as last
  // learnt from a refusal (doorPer, agent-model.mjs doorRefused), else DOOR_PER.
  doorCount() { return Math.ceil(this.doorChars() / (this.doorPer || DOOR_PER)); }
  doorChars() {
    let chars = 0;
    for (const m of this.withTurnNotes(this.messages)) {
      chars += typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content ?? '').length;
      if (Array.isArray(m.tool_calls)) chars += JSON.stringify(m.tool_calls).length;
    }
    try { chars += JSON.stringify(this.tools()).length; } catch { /* no tools to count */ }
    return chars;
  }
  // hearth's door refused a request as too long by its own count ("That prompt is about 66,036 tokens with its reply"): its
  // characters a token for this conversation, from what was sent (7 Dec 2026: one such refusal that afternoon ended in a
  // summary that lost the conversation). → true when the app learnt a smaller one and tidied, so the request may go again.
  async doorRefused(message, signal) {
    if (!this.lateTidy()) return false;
    const m = /about ([\d,]+) tokens with its reply/.exec(String(message ?? ''));
    const counted = m ? Number(m[1].replace(/,/g, '')) - DOOR_REPLY : 0;
    const chars = this.doorChars();
    if (!(counted > 0) || !(chars > 0)) return false;
    const per = Math.max(DOOR_PER_MIN, chars / counted);
    if (per >= (this.doorPer || DOOR_PER)) return false;
    this.doorPer = per;
    const before = this.estNow();
    const was = this.messages;
    const kept = this.messages.length;
    this.emit('note', { text: `hearth's door counts this conversation as about ${counted.toLocaleString('en-US')} tokens, more than the app did: tidying to its count and asking again.`, tone: 'dim' });
    await this.fitContext(signal, { at: this.roomAt });
    return this.messages !== was || this.messages.length !== kept || this.estNow() < before;
  }

  // Older copies of what the conversation holds a newer copy of (5 Oct 2026: in the hard task's runs a model
  // read one file five to twenty times, wrote it three to six times whole and ran the same tests ten times;
  // memory filled in most runs, the notes started the conversation over, and it read the files again):
  //  - an older Read of a file whose text came again later: the whole file, or the same lines;
  //  - an older whole version it wrote (a Write's content) of a file it wrote or read whole again later;
  //  - an older output of a command it ran again later, word for word.
  // The newest two outputs, a kept error and anything short stay. A dropped output starts as the trim's own
  // does ("[older output removed"), so a Read of it later is given the text again, not pointed back to it.
  // Each call by itself (not by its id: a conversation saved before 3 Dec 2026 may hold one id many times,
  // tool-ids.mjs), and each result with the call it answers, by order (pairedResults).
  // dry: what it would free, with nothing changed (fitContext decides on that before it touches a message).
  dropSuperseded({ dry = false } = {}) {
    const calls = new Map();
    for (const m of this.messages) {
      if (m.role !== 'assistant') continue;
      for (const tc of m.tool_calls ?? []) {
        const f = tc.function ?? tc;
        let args = null;
        try { args = typeof f.arguments === 'string' ? JSON.parse(f.arguments || '{}') : f.arguments; } catch { /* a call that did not parse had no result worth keeping track of */ }
        if (args && typeof args === 'object') calls.set(tc, { name: toolNameOf(f.name, this.way), args, f });
      }
    }
    const paired = pairedResults(this.messages);
    const STUB = '[older output removed';
    const text = (m) => (typeof m.content === 'string' ? m.content : '');
    const abs = (p) => { try { return resolvePath(this.cwd, String(p)).abs; } catch { return null; } };
    // What a Read's result holds, from its own first lines: the whole file ("x (60 lines):"), or lines a-b.
    const holds = (t) => {
      const head = t.split('\n').slice(0, 3).join('\n');
      const part = /\(lines (\d+)-(\d+) of \d+/.exec(head);
      if (part) return `${part[1]}-${part[2]}`;
      return /^(?:\([^\n]*\)\n)?[^\n]* \(\d+ lines?\):/.test(head) ? 'whole' : null;
    };
    const newest = new Set(this.messages.filter((m) => m.role === 'tool').slice(-2));
    const laterRead = new Map(); // file → the parts a later result holds
    const laterWrite = new Set(); // file → written whole again later
    const laterRun = new Set(); // command → ran again later
    const out = { freed: 0, reads: 0, files: 0, writes: 0, runs: 0 };
    const files = new Set();
    const resultOf = new Map([...paired].map(([res, { call }]) => [call, res]));
    for (let i = this.messages.length - 1; i > 0; i--) {
      const m = this.messages[i];
      if (m.role === 'tool') {
        const c = calls.get(paired.get(m)?.call);
        const t = text(m);
        // Not a copy of anything: dropped already, or the line that points back to an earlier Read.
        if (!c || !t || t.startsWith(STUB) || t.startsWith('You already read')) continue;
        const read = c.name === 'Read' ? c.args : c.name === 'Bash' && typeof c.args.command === 'string' ? (plainRead(c.args.command, this.cwd)?.name === 'Read' ? plainRead(c.args.command, this.cwd).args : null) : null;
        const file = read && typeof read.path === 'string' ? abs(read.path) : null;
        const cmd = c.name === 'Bash' && typeof c.args.command === 'string' ? c.args.command.trim() : null;
        const has = file ? holds(t) : null;
        const later = file ? laterRead.get(file) : null;
        const stale = (file && has && later && (later.has('whole') || later.has(has))) || (!file && cmd && laterRun.has(cmd));
        if (stale && !newest.has(m) && !m.keep && t.length > 300) {
          const said = file ? `an older copy of ${relative(this.cwd, file) || basename(file)}; its text is further down` : `an earlier run of ${cmd.split('\n')[0].slice(0, 80)}; its newest run is further down`;
          const stub = `${STUB} to save space: ${said}]`;
          out.freed += Math.max(0, tokFor(this, t) - tokFor(this, stub));
          if (!dry) m.content = stub;
          if (file) { out.reads++; files.add(file); } else out.runs++;
          continue;
        }
        if (file && has) laterRead.set(file, (later ?? new Set()).add(has));
        // A command that ran (not one turned away) counts as the newer run, however short its output.
        else if (!file && cmd && !m.keep && !/^(blocked|Nothing ran|The user said no)/i.test(t) && !/is outside the project folder/.test(t.slice(0, 200))) laterRun.add(cmd);
      } else if (m.role === 'assistant' && i < this.messages.length - 2) {
        for (const tc of [...(m.tool_calls ?? [])].reverse()) {
          const c = calls.get(tc);
          if (c?.name !== 'Write' || typeof c.args.path !== 'string' || typeof c.args.content !== 'string') continue;
          const file = abs(c.args.path);
          if (!file) continue;
          const landed = /^(Created|Updated) /.test(text(resultOf.get(tc) ?? {}));
          if (c.args.content.length > 1200 && (laterWrite.has(file) || laterRead.get(file)?.has('whole'))) {
            const stub = '[an older version of this file, removed to save space: it was written or read whole again later]';
            out.freed += Math.max(0, tokFor(this, c.args.content) - tokFor(this, stub));
            const slim = { ...c.args, content: stub };
            if (!dry) c.f.arguments = typeof c.f.arguments === 'string' ? JSON.stringify(slim) : slim;
            out.writes++;
          } else if (landed) laterWrite.add(file);
        }
      }
    }
    out.files = files.size;
    return out;
  }

  // Its notes, written by the model in the conversation it already holds
  // (nothing to read but the request for them), then the conversation starts
  // over from the request and the notes. False when no usable notes came.
  // top ({ system, tools }): the top of the prompt the server holds, when the conversation's own has changed since (fitContext).
  async notesInPlace(signal, { top = null } = {}) {
    if (this.messages.length <= 3) return false;
    // Numbered within the request, so a fourth time reads as a fourth time.
    const n = this.turn ? (this.turn.fulls = (this.turn.fulls ?? 0) + 1) : 1;
    this.emit('note', { text: top ? 'The tool list changed: saving notes first, so the server reads only them with the new list' : `Memory full (${n}): saving notes, then carrying on`, tone: 'dim' });
    this.emit('busy', { task: 'saving notes' });
    const t0 = Date.now();
    // The parts are fixed (17 Dec 2026, the owner: "good at long horizon tasks over all"): a flat 200-word note
    // lost the plan's undone steps and the causes already worked out, so a later set of notes had to find them
    // again or start over. GOAL/DONE/WORKED OUT/NEXT keep every part a long task needs, and NEXT lists every
    // step not done, in order (the planning instructions' own rule), not just the next one.
    const ask = auto(`Your memory is nearly full. Write your notes now, in plain words and under 300 words, with no tool call, in these four parts:
GOAL: what the request asks for, in the user's words.
DONE: what you have finished and checked, with the files and line numbers that matter.
WORKED OUT: any cause or fact you have already worked out, word for word, so it is not lost.
NEXT: every step not done yet, in order — the first is the step to take now.`);
    // The newest tool output came after the model's last reply: it has not
    // read it yet. Reading it only to summarize it away costs a whole step
    // (70 s for 130 lines of a page, measured), so it is held back from the
    // notes and follows them, as it is.
    const held = this.heldBack();
    const asked = held ? [...this.messages.slice(0, -held.length), held[0], { ...held[1], content: '(This output is kept for you: it comes back, whole, right after your notes.)' }] : this.messages;
    let summary = '';
    let called = false;
    const notesAt = Date.now();
    try {
      // Thinking stays on (turning it off would change the prompt and read it all
      // again) but is capped at NOTES_THINK, so the 700 tokens go to the notes. A service
      // has no such cap (Ollama: 4 Oct 2026, every note came out empty, the thinking took
      // all 828 tokens), and there turning it off for one step costs about 1.3 s.
      const remote = Boolean(this.model?.remote);
      const think = this.thinking && !remote;
      const sampling = think ? this.model.thinkingSampling : this.model.sampling;
      const sent = [...this.withTurnNotes(asked)]; // a copy: it may be this.messages itself
      if (top) sent[0] = top.system;
      const notesCall = (tools) => streamChat({ url: this.url, conversation: this.conversation, messages: [...sent, { role: 'user', content: ask }], tools, toolChoice: 'none', extra: { stop: CALL_STOPS }, thinking: think, effort: this.stepEffort(), model: this.model, sampling, maxTokens: NOTES_ROOM + (remote ? 1024 : think ? NOTES_THINK : 0), thinkCap: NOTES_THINK, slot: this.slots?.main, signal });
      for await (const ev of notesCall(top ? top.tools : this.tools())) {
        if (ev.type === 'text') summary += ev.text;
        if (ev.type === 'tool') called = true;
        // The notes are written in the conversation the service holds, so nothing but their request is new: a long
        // read here is the conversation read again, and is said (agent-model.mjs noteReadAgain).
        if (ev.type === 'done') {
          const k = keptOf({ usage: ev.usage, timings: ev.timings });
          if (k) this.noteReadAgain({ known: true, fresh: tokFor(this, ask) + 60, kept: k.kept, prompt: k.prompt, readSecs: Number.isFinite(ev.timings?.prompt_ms) ? ev.timings.prompt_ms / 1000 : 0, door: ev.served?.door ?? null });
        }
      }
      // A model that answers with a tool call (Ollama does not hold it to toolChoice 'none'; gpt-oss's notes came
      // out empty every time, 4 Oct 2026) is asked once more with no tools: one more read of the conversation.
      if (called && beforeCall(summary).trim().length < 40) {
        summary = '';
        this.emit('note', { text: 'It answered the notes request with a tool call: asked again with no tools.', tone: 'dim' });
        for await (const ev of notesCall([])) if (ev.type === 'text') summary += ev.text;
      }
    } catch (e) {
      if (signal?.aborted) throw e;
      return false;
    } finally {
      this.emit('timing', replyTiming({ kind: 'call', what: 'notes when memory filled', start: notesAt, out: tokFor(this, summary) }));
    }
    summary = beforeCall(summary).trim();
    if (summary.length < 40) {
      this.emit('note', { text: `Notes came out empty${called ? ' (it called a tool instead)' : summary ? ` (only "${summary.slice(0, 60)}")` : ''}: freeing memory another way`, tone: 'dim' });
      return false;
    }
    const before = this.ctxUsed;
    if (!this.restartFrom(summary, held)) return false;
    // The instructions are read from their saved state, not again from the start.
    try { await this.rewarm?.(signal); } catch (e) { if (signal?.aborted) throw e; }
    this.emit('compacted', { summary, inPlace: true, n: this.turn?.fulls ?? 1, secs: (Date.now() - t0) / 1000, freed: Math.max(0, before - this.ctxUsed) });
    return true;
  }

  // The newest tool call and its output, when the model has not read the
  // output yet: [the assistant's call, the tool's result], or null.
  heldBack() {
    const [call, result] = this.messages.slice(-2);
    if (result?.role !== 'tool' || call?.role !== 'assistant' || !call.tool_calls?.some((c) => c.id === result.tool_call_id)) return null;
    // A short output costs nothing to read; holding it back would only add a step.
    return tokFor(this, String(result.content)) > 400 ? [call, result] : null;
  }

  // What it looked at and changed in this message, from Agentic Coder's own record:
  // a summary can forget a file, this list cannot.
  seenSoFar() {
    const t = this.turn;
    if (!t) return '';
    const tilde = (abs) => (abs.startsWith(`${this.cwd}/`) ? abs.slice(this.cwd.length + 1) : abs);
    const reads = new Map();
    for (const key of t.reads?.keys() ?? []) {
      const [abs, offset, limit, find] = key.split('|');
      const what = find ? `around "${find}"` : offset ? `lines ${offset}-${Number(offset) + Number(limit || 150) - 1}` : 'from the top';
      reads.set(tilde(abs), [...(reads.get(tilde(abs)) ?? []), what]);
    }
    const lines = [];
    if (reads.size) lines.push(`Files I have read: ${[...reads].slice(-12).map(([f, w]) => `${f} (${[...new Set(w)].slice(0, 4).join('; ')})`).join(', ')}.`);
    if (t.searches?.length) lines.push(`Searches I ran: ${t.searches.map((s) => `"${s}"`).join(', ')}.`);
    const changed = [...new Set((t.diffs.match(/^(\S[^\n]*):$/gm) ?? []).map((l) => l.slice(0, -1)))];
    if (changed.length) lines.push(`Files I have changed: ${changed.join(', ')}.`);
    if (this.keptWrite) lines.push(`Agentic Coder still keeps the content of my Write call that had no path (${this.keptWrite.content.split('\n').length} lines): I send Write with only "path" to save it, and do not write it again.`);
    return lines.length ? `\n\nFrom Agentic Coder's record of this message:\n${lines.map((l) => `- ${l}`).join('\n')}` : '';
  }

  // The conversation starts over from the request (word for word) and the
  // notes; `held` (heldBack) follows them.
  restartFrom(summary, held = null) {
    // The request stays word for word (the summary once became "the task" and
    // the model started the investigation over, in a folder it made up). The
    // notes are Agentic Coder's own, in its own mouth, not a message from the user.
    const capped = (s) => (s.length > 6000 ? `${s.slice(0, 6000)}\n${CUT_MARK}` : s);
    const opening = (this.turn?.opening ?? []).filter((m) => this.messages.includes(m)).map((m) => ({ role: m.role, content: capped(String(m.content)) }));
    if (!opening.some((m) => m.role === 'user')) {
      const req = [...this.messages].reverse().find((m) => m.role === 'user' && typeof m.content === 'string' && !m.content.startsWith('[') && !m.content.startsWith(AUTO));
      if (req) opening.push({ role: 'user', content: capped(req.content) });
      else return false; // nothing to anchor on: leave the conversation as it is
    }
    // Instructions saved since the conversation began (agent.mjs holdSystem) go in at the top now, where it is read again
    // anyway; the note that told them goes, as the earlier messages that told them do.
    if (this.settleSystem() && this.turn) this.turn.system = null;
    const facts = this.turn?.findings?.length ? `\n\nWhat I have already worked out (I keep these):\n${this.turn.findings.map((f) => `- ${f}`).join('\n')}` : '';
    // Its plan of this message goes with the notes: the TodoWrite that held it is left behind.
    const steps = this.turn?.planAt != null ? planList(this.todos) : '';
    const plan = steps ? `\n\nMy plan, as I last wrote it with TodoWrite:\n${steps}` : '';
    if (plan) this.turn.planAt = this.turn.steps ?? 0;
    // The request's cases go with the notes too: the step's result that listed them is left behind
    // (4 Oct 2026: memory filled in three runs of four, and the list was gone from then on).
    const cases = this.turn?.cases?.length && !this.turn.casesDone ? `\n\nThe request's cases (before I answer, each needs a test that tries its example):\n${this.turn.cases.map((c, i) => `${i + 1}. ${c.text}`).join('\n')}` : '';
    // The request is at the top again: its reminder counts from here.
    if (this.turn) this.turn.requestAt = this.turn.steps ?? 0;
    // The notes that go with the request (the steps for its kind of bug, a
    // check the fix path made) follow the request into the new conversation.
    for (const x of this.requestNotes()) {
      const i = (this.turn?.opening ?? []).filter((m) => this.messages.includes(m)).indexOf(x.request);
      if (i >= 0) x.request = opening[i];
    }
    this.messages = [this.messages[0], ...opening,
      // "Nothing is saved anywhere else": after its notes the model once went
      // looking for them on disk (ls ~/.claude/sessions, chart bug, 27 Sep).
      { role: 'assistant', content: `My memory filled up, so I wrote down where I am. My notes (all of them are here; nothing is saved anywhere else):\n${summary.trim()}${facts}${plan}${cases}${this.seenSoFar()}` },
      { role: 'user', content: auto(held
        ? 'Those are your own notes, and they may be imperfect. Pick up from them. The output of your last step follows; read it, then take the next step with the tools. Do not start the investigation over and do not re-read what the notes already answer.'
        : 'Those are your own notes, and they may be imperfect. Pick up from them: take the single next step now with the tools. Do not start the investigation over and do not re-read what the notes already answer.') },
      ...(held ?? []),
    ];
    if (this.turn) this.turn.opening = opening;
    this.mapGiven = false;
    ledgerOf(this).recount(this.messages);
    // The request, the plan and these notes go on disk too (checkpoint.mjs): a task that died with the window
    // still has where it stood, and the folder opened again can read its plan at a glance.
    saveCheckpoint({ cwd: this.cwd, conversation: this.conversation, request: opening.find((m) => m.role === 'user')?.content ?? '', todos: this.todos, notes: summary, steps: this.turn?.steps ?? 0 });
    return true;
  }

  // How many messages you and the model have said. The opening read (giveOpening: two messages the
  // app put in) is not conversation, so on a remote one short exchange is still too short to
  // summarize, as it is on this Mac, where there is no opening read and the count is the same as before.
  said() { return this.messages.filter((m) => !m.opening && !m.maps && !(m.tool_calls ?? []).some((c) => /^(opening|maps)_/.test(String(c.id)))).length; }

  async compact(signal, { instructions } = {}) {
    if (this.said() <= 3) return;
    this.emit('note', { text: 'Summarizing the conversation to free memory…', tone: 'dim' });
    this.emit('busy', { task: 'summarizing' });
    const history = this.messages.slice(1).map((m) => {
      if (m.role === 'tool') return `TOOL RESULT: ${String(m.content).slice(0, 600)}`;
      if (m.role === 'assistant') return `YOU: ${m.reasoning_content ? `(thought: ${keyLines(m.reasoning_content, 2).join(' ').slice(0, 400)}) ` : ''}${m.content}${m.tool_calls ? ` [called ${m.tool_calls.map((c) => `${c.function.name} ${c.function.arguments.slice(0, 200)}`).join('; ')}]` : ''}`;
      return `USER: ${m.content}`;
    }).join('\n').slice(-40000);
    const ask = [
      { role: 'system', content: 'You summarize a coding session so it can continue with less memory.' },
      // The same four parts the memory-full notes ask for (17 Dec 2026, long tasks): a flat summary lost the
      // undone steps and the causes already worked out, and the conversation started over without them.
      { role: 'user', content: `${history}\n\nWrite a summary under 300 words in these four parts: GOAL — what the request asks for, in the user's words; DONE — what has been finished and checked, with the files and line numbers that matter; WORKED OUT — any cause already worked out, word for word; NEXT — every step not done yet, in order, the first being the step to take now.${instructions ? ` ${instructions}` : ''}` },
    ];
    let summary = '';
    // On a service with a Side jobs helper (/subagents) it writes the summary; if it cannot, the main model does.
    const side = this.sideUse();
    const sum = async (use) => { summary = ''; for await (const ev of streamChat({ url: this.url, messages: ask, thinking: false, sampling: this.model.sampling, maxTokens: 1000, slot: this.slots?.side, signal, use })) if (ev.type === 'text') summary += ev.text; };
    try { await sum(side); } catch (e) {
      if (!side || signal?.aborted) throw e;
      this.emit('note', { text: `Side jobs: ${side.model} could not write the summary (${e.message}); the main model does.`, tone: 'dim' });
      await sum(undefined);
    }
    if (this.restartFrom(summary)) this.emit('compacted', { summary: summary.trim(), n: this.turn ? (this.turn.summaries = (this.turn.summaries ?? 0) + 1) : 1 });
  }
}
