// The Agent's talk with the model (agent.mjs): one reply streamed, a plain chat, the last word, and how
// much it thinks (the step-down and the cap).
// Its methods are put on Agent.prototype by agent.mjs, so this is the Agent: every this.x() is the agent's own.
import { endpointOf, effortBudget, serverBudget } from '../../../models/index.mjs';
import { streamChat, routeCalls, waitForHearth } from './client.mjs';
import { isBusy } from './busy.mjs';
import { display } from './tools.mjs';
import { SERVICE_REPLY } from './room.mjs';
import { oldThinking } from '../flows/llm.mjs';
import { replyTiming, keptOf, reusedWords, readAgain, compactTok } from './timing.mjs';
import { freshIds } from './tool-ids.mjs';
import { COOL_MS } from './profile-spill.mjs';
import { CALL_STOPS, CALL_UNREADABLE, SOCKET_CLOSED, STEP_DOWN_CAP, STEP_STALLED, STUCK_WORD, auto, beforeCall, isLooping, kTok, leakedThinking, replyRoom, tailOf, toolCallInText, tokFor } from './agent-said.mjs';
import { canOf } from './abilities.mjs';
import { savedReadSpeed, saveReadSpeed } from './read-speed.mjs';
import { ledgerOf } from './ledger.mjs';

// The most of a reply's thinking kept when it passed the cap (keepPlan): about 4.5k tokens.
const PLAN_KEEP = 16_000;
// A connection that failed this soon, before any word, was one already closed: sent again with nothing said (SOCKET_CLOSED).
const QUIET_RESEND_MS = 2_000;
// A step on hearth that went quiet past the app's limit (client.mjs watched: "sent nothing for 10 minutes") is sent again
// once hearth's door answers (13 Dec 2026, the M2: hearth's staff agent froze and restarted 8:41-9:01 PM EST, the step
// sent at 8:42 was lost with it, and the task ended "Stopped by an error" after 68 minutes of work). A step quiet while
// hearth answered all along is sent again this many times; one lost while hearth was away, every time.
const QUIET_STEP_RESENDS = 2;
// Thinking on hearth is held by hearth (3 Dec 2026, the owner, after a 47-minute run: picks "Time rules fit hearth").
// From 21 and 25 Nov the app cut a step's thinking itself, at 1,024 tokens (1,600 for a request's first step) or after
// 60 s (90 s) of it, and asked again with thinking off. On hearth's busy shared seats that cut was what cost: the cut
// ended hearth's job ("its client left"), the step asked again landed on another server and read the whole conversation
// again (279 s on Pontus for 47k tokens in that run), and the thinking up to the cut was thrown away. Now no step cap
// and no clock: hearth's door ends a step's thinking itself (its key's thinking cap, 2,048, which the seats' runner
// keeps: it ends the thinking and answers, nothing cut), and the model's own budget (4,096) stays only as a guard
// against a reply that never stops thinking, as on any Ollama service. Nor is thinking turned off half-way through a
// request on hearth (serviceSteppedDown): in that run it was off from minute 7 of 47, and the model, no longer
// thinking, ran about 30 near-identical searches.
// A reply on hearth on auto Reply length: the service room (SERVICE_REPLY, 32k), as on any Ollama service. It was capped at
// 3,000 past its thinking (21 Nov 2026: the 27b wrote a 406-line page in one 4-minute call), but that cut replies off again
// and again ("Raise Reply length in /effort to keep it."); the owner, 12 Dec 2026: 32k, as the app's default for hearth.
// A file cut off at the limit is still built in parts with Write's append (agent-said.mjs inParts).
// The model's usual writing speed: the middle of its last replies' (stats.speeds), leaving out what no model writes
// (21 Nov 2026: a one-token reply on hearth timed at 1,000,000 tokens a second). For the screen's "about N tokens so far".
export const usualSpeed = (speeds) => { const ok = (speeds ?? []).filter((x) => x > 0.5 && x < 1000).sort((a, b) => a - b); return ok.length ? ok[Math.floor(ok.length / 2)] : null; };

// What a server says when the conversation is longer than the model's memory: llama.cpp, Ollama, OpenAI-style and
// Claude's words for it. Not any error with "context" in it (18 Nov 2026, the audit: "context canceled" from a Go
// service started a summary that lost the conversation).
export const CONTEXT_FULL = /context[ _-]?(?:length|window|size|limit|overflow)|maximum context|exceeds? (?:the )?(?:available |max(?:imum)? )?(?:context|token)|prompt is too long|too many tokens|n_ctx|input (?:is )?too long|exceed_context/i;

export class ModelPart {
  // The next message's start, read while the user reads the answer (28 Oct 2026). An Ollama service drops an
  // answer's thinking once a message comes after it (its qwen3.5 renderer, as Qwen's own template does), so the
  // next message read the whole answer again, its steps and their output: 132 s for 18,659 tokens of Bonsai 2 9B
  // on this Mac. Right after an answer that thought, the conversation goes once as the next message will send it,
  // with a stand-in message and one token to write, so the service has read it by then. The next message stops
  // it if it is still going (what it read stays read). AGENTIC_WARM_NEXT=off turns it off (the tests). noWarmNext: a run
  // with no next message (coding -p, headless.mjs), where it was a whole read of the conversation as the process ended.
  // force: read ahead whether or not the answer thought (a tidy between messages on hearth changed the conversation).
  warmNext({ force = false } = {}) {
    if (!endpointOf(this.url)?.ollama || this.isHelper || this.noWarmNext || !this.lastAsk || String(process.env.AGENTIC_WARM_NEXT ?? 'on').toLowerCase() === 'off') return false;
    const at = this.messages.findLastIndex((m) => m.role === 'user');
    if (!force && !this.messages.slice(at + 1).some((m) => m.role === 'assistant' && m.reasoning_content)) return false;
    this.warmCtl?.abort();
    const ctl = new AbortController();
    this.warmCtl = ctl;
    const ask = this.lastAsk;
    const messages = [...this.withTurnNotes(this.messages), { role: 'user', content: '…' }];
    this.warming = (async () => {
      try { for await (const ev of streamChat({ url: this.url, conversation: this.conversation, messages, tools: ask.tools, toolChoice: 'auto', thinking: ask.thinking, effort: ask.effort, model: this.model, sampling: ask.sampling, maxTokens: 1, stopWhy: () => (ctl.signal.aborted ? 'the read-ahead after an answer gave way to the next message' : null), signal: ctl.signal })) if (ev.type === 'done') break; } catch {}
      if (this.warmCtl === ctl) this.warmCtl = null;
    })();
    return true;
  }

  // Past half this request's time for thinking (THINK_BUDGET_SECS): true, and the first time a
  // note says so. Never with thinking off, a budget of 0, or AGENTIC_THINK=old.
  // Not while steps are failing in a row (4 Oct 2026, the owner's pick: it stepped down right after a
  // script failed, and three quick fixes in a row failed too); it steps down after one that works.
  // Nor on a service that takes no thinking cap (capsThinking): there it could only say so.
  steppedDown() {
    if (!this.thinking || !(this.thinkBudgetSecs > 0) || !this.requestStarted || oldThinking() || !this.capsThinking()) return false;
    if (Date.now() - this.requestStarted < this.thinkBudgetSecs * 500) return false;
    if (this.turn?.errorsInRow > 0) return false;
    if (this.steppedAt == null) {
      this.steppedAt = Date.now();
      this.emit('note', { text: `Half of the ${Math.round(this.thinkBudgetSecs / 60)} minutes for this request used: thinking briefly from here, to finish in time`, tone: 'dim', fold: true });
    }
    return true;
  }

  // The same step-down on an Ollama service, which takes no cap: past half the request's time its replies are
  // asked for with thinking off (about 1.3 s there for the switch). 5 Oct 2026: Qwen3.6 thought two to three
  // minutes in single steps, 12 of its 25 minutes, and ran out of time in four runs of six. Not while steps
  // are failing in a row, as above. (gpt-oss cannot stop thinking: off is its lowest level.)
  // Never on hearth (3 Dec 2026, the note on thinking near the top of this file): its door holds each step's thinking.
  serviceSteppedDown() {
    if (!this.thinking || !(this.thinkBudgetSecs > 0) || !this.requestStarted || oldThinking() || !canOf(this).appStepsDownThinking) return false;
    if (Date.now() - this.requestStarted < this.thinkBudgetSecs * 500) return false;
    if (this.turn?.errorsInRow > 0) return false;
    if (this.steppedAt == null) {
      this.steppedAt = Date.now();
      this.emit('note', { text: `Half of the ${Math.round(this.thinkBudgetSecs / 60)} minutes for this request used: thinking is off from here, to finish in time`, tone: 'dim', fold: true });
    }
    return true;
  }

  // The thinking a reply did before it passed the cap, handed back for the rest of the request: on the end of the last
  // message (a tool's result or the request), as the plan reminder goes, so nothing before it is read again, and kept
  // there. A very long one keeps its start and its newest part. False when there is nothing to keep or nowhere to put it.
  // first: the request's first step, whose thought is its plan: it goes into TodoWrite, where the user sees it.
  keepPlan(reasoning, { first = false } = {}) {
    let plan = String(reasoning ?? '').trim();
    const last = this.messages.at(-1);
    if (!plan || !last || last.role === 'assistant' || last.role === 'system') return false;
    if (plan.length > PLAN_KEEP) plan = `${plan.slice(0, 4000)}\n…\n${plan.slice(-(PLAN_KEEP - 4000))}`;
    const act = first ? 'If the request takes several steps, write your plan now with TodoWrite (short items), then do its first item.' : 'Act on it now with your tools; do not think it all over again.';
    const text = `(Your thinking for this step reached its limit, so it was stopped there. This is what you thought; it stays with you for the rest of this request. ${act} You think again after the result:\n${plan})`;
    if (typeof last.content === 'string') last.content = last.content ? `${last.content}\n\n${text}` : text;
    else if (Array.isArray(last.content)) last.content = [...last.content, { type: 'text', text }];
    else last.content = text;
    return true;
  }

  // What of this reply's prompt is not as the last reply's was, for noteReadAgain's why: the tool list or the
  // instructions (both at the top, so everything is read again), or what goes with the request (agent-checks.mjs
  // withTurnNotes). And how much of it is new as it is sent: the notes with a request are not in this.messages
  // until the request is over, so the count from there alone would call them read again.
  sentChange(sent, tools, since) {
    const t = this.turn;
    const at = t?.requestMsg ? this.messages.indexOf(t.requestMsg) : -1;
    const now = { sys: sent[0]?.role === 'system' ? sent[0].content : null, tools: (tools ?? []).map((x) => x.function?.name ?? '').join(' '), reqOf: at >= 0 ? t.requestMsg : null, req: at >= 0 ? sent[at]?.content : null };
    const was = this.lastSent;
    this.lastSent = now;
    const fresh = sent.slice(since).filter((m) => m.role !== 'assistant').reduce((n, m) => n + tokFor(this, typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')), 0);
    let why = null;
    let top = false;
    if (was && since > 0) {
      if (was.tools !== now.tools) { why = 'the tool list changed'; top = true; }
      else if (was.sys !== now.sys) { why = 'the instructions changed'; top = true; }
      else if (now.reqOf && was.reqOf === now.reqOf && at < since && was.req !== now.req) why = 'a note with your request changed';
    }
    return { fresh, why, top };
  }

  // A reply whose service read again what it had held (timing.mjs readAgain): one dim line with how much, how long
  // and why, and the request's count for its end line. Why, when the app knows: the top of the prompt changed, it
  // changed old text itself (agent-room.mjs sets changedOld), a note with the request changed, or another of
  // hearth's servers answered; else the service no longer held the conversation (its room went to other work).
  // known: the app expected only `fresh` new tokens; not a conversation's first reply, nor the first after a
  // restart from notes, which are read whole and said nowhere.
  noteReadAgain({ known, fresh, change = null, kept, prompt, readSecs = 0, door = null }) {
    const lastDoor = this.lastDoor;
    if (door) this.lastDoor = door;
    const own = this.changedOld;
    this.changedOld = null;
    const n = known ? readAgain({ kept, prompt, fresh }) : 0;
    if (!n) return 0;
    const why = (change?.top ? change.why : null) ?? own ?? change?.why ?? (door && lastDoor && door !== lastDoor ? `another server answered: ${door}, not ${lastDoor}` : 'the service no longer held this conversation');
    this.emit('note', { text: `Read again: about ${compactTok(n)} tokens the service had already read${readSecs >= 1 ? `, ${Math.round(readSecs)} s` : ''} (${why}).`, tone: 'dim', fold: true });
    if (this.turn) { this.turn.rereads = (this.turn.rereads ?? 0) + 1; this.turn.rereadSecs = (this.turn.rereadSecs ?? 0) + (readSecs > 0 ? readSecs : 0); }
    return n;
  }

  // Whether the service ends the thinking at a cap of ours (client.mjs thinking_budget_tokens): llama.cpp,
  // this Mac's server and `coding serve`, does; Ollama, OpenAI-style services and the Claude API take
  // none, and there Reply length holds the thinking and the answer (4 Oct 2026: a remote run showed
  // "39 of 64" after the step-down, a cap the service never had).
  capsThinking() {
    const ep = endpointOf(this.url);
    return !(ep?.ollama || ep?.kind === 'openai' || ep?.kind === 'claude');
  }

  // The effort of this turn's next reply. High is for working the problem out: once this turn
  // has changed a file, the steps left (run the tests, report) think at Medium. Not for a model
  // whose template writes the effort at the very top of the prompt (effortAtTop, Bonsai): there
  // a new effort is a new prompt from its first word, so the server reads the whole conversation
  // again (1 Oct 2026, Bonsai at 16k: 3 minutes each time, three times in one turn). The notes
  // call takes the same, so the conversation it reads is the one already read.
  // The Claude API too: a new effort makes its prompt cache miss from the first message on, so the step after the
  // first change wrote the whole conversation again (a quarter more than plain input, where a read from the cache is
  // 5%), and the next message's first step once more, back at High (13 Oct 2026, the Cache check: both steps that
  // went to Medium read 0% from the cache).
  stepEffort() {
    return this.effort === 'high' && this.turn?.changed && !this.model?.effortAtTop && !this.levelInPrompt() && endpointOf(this.url)?.kind !== 'claude' ? 'medium' : this.effort;
  }
  // gpt-oss on an Ollama service: its thinking level is written into the system message (the
  // harmony format's "Reasoning: …"), so a new level is a new prompt from its first lines and the
  // service reads the whole conversation again, as with effortAtTop above.
  levelInPrompt() {
    const ep = endpointOf(this.url);
    return Boolean(ep?.ollama && /gpt-?oss/i.test(`${ep.family ?? ''} ${this.turn?.use?.model ?? ep.model ?? ''}`));
  }

  // The conversation's profile for this step (profile-router.mjs, 8 Oct 2026): moved to here, between
  // steps, when it changed (in /profiles, /model, the hub or another window) or when this request's type
  // or skill has a profile of its own. The step under way never moves; the new model reads the
  // conversation once (fitContext first makes it fit). A helper agent of yours with a model of its own keeps it.
  // idle: the window following the file between messages: the conversation's own profile (Main), not the last request's type.
  // pinned ({ model }): /model's "Just this window" (9 Oct 2026, the owner's pick): the conversation stays on
  // that model while it is the one in use; its helpers still go by their profiles.
  async followProfile({ type, idle = false } = {}) {
    const r = this.router;
    const pinned = !this.isHelper && this.pinned?.model === this.modelName();
    if (!r?.active() || this.ownUse || pinned) { if (this.routeName && !this.isHelper) routeCalls(this.url, null); this.routeName = null; return; }
    const ai = this.isHelper ? 'helpers' : this.routeAi ?? 'main';
    let route;
    try { route = await r.route({ ai, type: idle ? null : type ?? this.turn?.type ?? null, skill: idle ? null : this.turn?.skillSlug ?? null }, { url: this.url, model: this.modelName() }); } catch (e) {
      if (this.routeFailed !== e.message) this.emit('note', { text: `Its profile's server did not answer (${String(e.message).slice(0, 160)}): this step stays on ${this.modelName()}.`, tone: 'warn' });
      this.routeFailed = e.message;
      return;
    }
    this.routeFailed = null;
    this.routeName = route?.name ?? null;
    const own = () => { if (!this.isHelper) routeCalls(this.url, this.routeName ? () => this.profileCall(0) : null); };
    if (!route || route.same) { own(); return; }
    const from = this.modelName();
    if (!this.isHelper) routeCalls(this.url, null);
    Object.assign(this, { url: route.url, model: route.model, ctx: route.ctx, canSee: route.vision, slots: route.conn?.slots > 1 ? { main: 0, side: 1 } : null });
    own();
    const reads = this.estNow?.() ?? 0;
    this.emit('profile-route', { name: route.name, conn: route.conn, model: route.model, ctx: route.ctx, server: route.server, helper: Boolean(this.isHelper) });
    if (!this.isHelper && from !== this.modelName()) this.emit('note', { text: `${route.name}: ${from} → ${this.modelName()}${idle ? '' : ', from this step'}.${reads > 2000 ? ` It reads the conversation once (about ${Math.round(reads / 1000)}k tokens).` : ''}`, tone: 'dim', profile: route.name });
  }

  // This step's extras by profile: its meter's name, and its backup (a spill after the wait in line plus
  // the time to read what is new: a long conversation read again is not a busy server), or, while its
  // profile cools down after a spill, the backup itself.
  profileCall(fresh) {
    if (!this.routeName || !this.router?.active()) return {};
    const x = this.router.callFor(this.routeName);
    if (x.cooled) return { use: x.cooled, profile: x.cooled.profile };
    if (x.spill?.after > 0) {
      const reads = Math.ceil(fresh / Math.max(300, this.stats?.pps ?? 1000));
      return { profile: x.profile, spill: { ...x.spill, after: x.spill.after + reads } };
    }
    return x;
  }

  // A turn stopped as stuck still answers the user: one short reply without tools, saying
  // what it found, what blocked it and what to try. Without a usable reply (it wrote a call,
  // nothing, or the service failed), the app says what the turn did. Before (3 Oct 2026) the
  // user got only the warning line after five minutes of work.
  async lastWord(why, signal) {
    if (signal?.aborted) return;
    let text = '';
    let turn = null;
    try {
      this.messages.push({ role: 'user', content: auto(STUCK_WORD(why)) });
      turn = await this.generate(signal, { textOnly: true, maxTokens: 700 });
      if (!turn.aborted) text = beforeCall(turn.text ?? '').trim();
      if (turn.calls?.length || toolCallInText(text)) text = '';
    } catch (e) { if (signal?.aborted || e.name === 'AbortError') return; }
    if (signal?.aborted) return;
    if (!text) {
      const did = (this.happened?.did ?? []).slice(-6).map((d) => `- ${d.replace(/\s+/g, ' ').slice(0, 120)}`);
      text = `I stopped because ${why}, before I had an answer.${did.length ? `\nThe last steps:\n${did.join('\n')}` : ''}\nTell me where to look or what to try, or rephrase the task.`;
    }
    this.messages.push({ role: 'assistant', content: text });
    this.emit('assistant', { text, reasoning: turn?.reasoning ?? '', secs: turn?.secs ?? 0, thinkSecs: turn?.thinkSecs ?? 0, tokens: turn?.tokens ?? 0, final: true, reused: turn?.reused });
  }

  // A greeting or thanks: one short reply, no tools, no focused paths. On an Ollama service with no thinking first
  // (27 Oct 2026, the owner's pick): there the switch is the request's own `think`, written where the answer starts,
  // so what was read stays read; on the Claude API and this Mac's server it sits higher up and stays as it is.
  async chat(said, started, signal) {
    let reason = 'done';
    try {
      await this.followProfile({ type: 'chat' });
      await this.fitContext(signal, { at: this.roomAt });
      // Room to think first (at your effort level; none on an Ollama service), then a short answer, then stop.
      const turn = await this.generate(signal, { textOnly: true, maxTokens: 900, noThink: Boolean(this.model?.remote?.ollama) });
      if (turn.aborted) {
        reason = 'interrupted';
        // Keep what it had written so far on screen, as the loop does.
        if (turn.reasoning || turn.text) this.emit('assistant', { text: turn.text, reasoning: turn.reasoning, secs: turn.secs, thinkSecs: turn.thinkSecs, tokens: turn.tokens, final: false, partial: true, reused: turn.reused });
      } else {
        // It should not call a tool here; if it writes one out anyway, or
        // nothing at all, keep a plain greeting instead.
        // (With tools off it once wrote "Hello!…" and then a Read call as text.)
        let text = beforeCall(turn.text).trim();
        if (turn.calls.length || toolCallInText(text) || !text) text = /\b(thanks|thank you|thx|ty)\b/i.test(said) ? 'You’re welcome.' : 'Hello! What would you like to work on?';
        this.messages.push({ role: 'assistant', content: text });
        this.emit('assistant', { text, reasoning: turn.reasoning, secs: turn.secs, thinkSecs: turn.thinkSecs, tokens: turn.tokens, final: true, reused: turn.reused });
      }
    } catch (e) {
      if (signal?.aborted || e.name === 'AbortError') reason = 'interrupted';
      else { reason = 'error'; this.emit('note', { text: e.message, tone: 'error' }); }
    } finally {
      this.busy = false;
    }
    if (reason === 'interrupted') this.messages.push({ role: 'user', content: '[The user interrupted you. Wait for their next message.]' });
    this.emit('turn-end', { reason, secs: (Date.now() - started) / 1000 });
    return reason;
  }

  // One model reply, streamed.
  async generate(signal, { retry = true, textOnly = false, maxTokens: cap, focus, noThink = false, resent = false, quiet = 0 } = {}) {
    // A retry after an answer that skipped the MCP tool its request is about (mcpFocus): this one
    // step offers only that tool, and thinks (a model that cannot think answers without it).
    if (focus === undefined) { focus = this.turn?.mcpFocus ?? null; if (this.turn) this.turn.mcpFocus = null; }
    const thinking = (this.thinking || Boolean(focus)) && !noThink && !this.turn?.overThought && !this.serviceSteppedDown();
    const sampling = thinking ? this.model.thinkingSampling : this.model.sampling;
    // A model on a service with its own Reply length (/effort): up to that, never more than the
    // context has left under the trim line (at least the answer's 2,048).
    // One that cannot think (a single level: a remote's None) gets no room for thinking.
    // Auto on a service: SERVICE_REPLY, the same way (its thinking and its file both fit).
    const can = canOf(this);
    const own = this.turn?.roomUp || this.model?.replyTokens || (this.model?.remote?.ollama ? SERVICE_REPLY : 0);
    const thinks = thinking && (this.model?.thinkingLevels?.length ?? 2) > 1;
    const room = own ? Math.max(2048, Math.min(own, Math.floor(this.ctx * this.roomAt) - this.estNow())) : replyRoom(thinks, effortBudget(this.model, this.stepEffort()));
    // On hearth too: auto is the service room, 32k (12 Dec 2026); your own Reply length still wins.
    const maxTokens = cap ?? room;
    this.lastRoom = maxTokens;
    // fitContext keeps the answer's 2,048 and this much thinking free: in a tight
    // memory the thinking shrinks (thinkRoom), not the answer.
    const think = this.thinkRoom();
    const thinkCap = thinking && think < serverBudget(this.model) ? think : undefined;
    const effort = this.stepEffort();
    const t0 = Date.now();
    let firstToken = null;
    let thinkEnd = null;
    // How long it thought (27 Oct 2026, "Real time for every step": every thought of Claude's was saved as 0.001 s). A model
    // that streams its thinking is timed from its first piece; one whose thinking comes whole, in a piece or two just
    // before its answer (Claude), thought while nothing came, so from the request.
    let reasonPieces = 0;
    const thinkTime = () => (turn.reasoning ? ((thinkEnd ?? Date.now()) - (reasonPieces <= 2 ? t0 : (firstToken ?? t0))) / 1000 : 0);
    let measured = null; // the server's own speed for this request (llama.cpp, Ollama); none from the Claude API or OpenRouter
    let written = 0; // the tokens the service says it wrote, for timing one that sends no speed
    let served = null; // what the service says it spent on this reply (agent/timing.mjs)
    const turn = { reasoning: '', text: '', calls: [], finish: null, tokens: 0 };
    // The tokens added since the model's last reply (tool results, notes; not its own reply): all a perfect
    // cache would have to read. The whole conversation after a restart from notes, or a new one.
    const since = this.timedTo && this.messages[this.timedTo - 1] === this.timedLast ? this.timedTo : 0;
    const fresh = this.messages.slice(since).filter((m) => m.role !== 'assistant').reduce((n, m) => n + tokFor(this, typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')), 0);
    this.timedTo = this.messages.length;
    this.timedLast = this.messages.at(-1);
    const clock = (cut = null) => this.emit('timing', replyTiming({ start: t0, firstToken, timings: served, fresh, cut, kept: turn.kept,
      out: served?.predicted_n || written || tokFor(this, turn.reasoning + turn.text + turn.calls.filter(Boolean).map((c) => c.args).join('')),
      think: turn.reasoning ? tokFor(this, turn.reasoning) : 0, thinkSecs: thinkTime() }));
    const local = new AbortController();
    const onAbort = () => local.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    // Stopped already (during the warm-up, say): the listener above never fires then, so the
    // request would go out and run to its end. It is not sent.
    if (signal?.aborted) local.abort();
    // The screen's meters: the most this reply may write, and its thinking cap.
    // whole: an Ollama service sends a tool call whole when it is written, so a long one streams nothing (screen.jsx says so).
    // The thinking meter's limit: where the service takes no cap, the reply's room, which holds it.
    // An Ollama service takes no thinking cap, so the app holds one itself: a reply that thinks past the
    // model's thinking budget is stopped and asked for once more with thinking off (5 Oct 2026: one reply
    // of Qwen3.6 thought for 14 minutes, 28.4k tokens, to the end of its reply room, in a 25-minute task).
    const serviceCap = thinking && endpointOf(this.url)?.ollama ? this.model?.thinkingBudget ?? 4096 : 0;
    // readSecs: about how long the service takes to read what is new, at its usual reading speed; past it, a reply that
    // has sent nothing on a service that sends a call whole is writing one (the window's "Writing its next step").
    // No reading speed measured in this session yet (its first step): the one this server read at last time (read-speed.mjs),
    // so the window says how long the read takes from the first step on (16 Dec 2026).
    const saved = this.stats?.pps > 0 ? null : savedReadSpeed(this.url, this.modelName());
    const pps = this.stats?.pps > 0 ? this.stats.pps : saved;
    // This step can go elsewhere at your word while nothing has come (the window's "try another server", 16 Dec 2026): to
    // its profile's backup, or on hearth sent again, where hearth's door picks a server (auto route). Elsewhere: Esc only.
    const via = this.turn?.use ? {} : this.profileCall(fresh);
    const backup = (this.turn?.use ?? via.use)?.spill?.to || via.spill?.to ? (via.spill?.name ?? 'its backup') : null;
    const elsewhere = backup ? 'backup' : can.resendsStalls && !resent ? 'hearth' : null;
    const ask = new AbortController();
    this.sendElsewhere = elsewhere ? () => { if (ask.signal.aborted) return false; turn.elsewhere = true; ask.abort(); if (elsewhere === 'hearth') local.abort(); return true; } : null;
    this.emit('waiting', { room: maxTokens, thinkCap: !thinking ? 0 : serviceCap ? serviceCap : !this.capsThinking() ? maxTokens : this.steppedDown() ? STEP_DOWN_CAP : thinkCap ?? effortBudget(this.model, effort), whole: Boolean(endpointOf(this.url)?.ollama), tps: usualSpeed(this.stats?.speeds), readSecs: pps > 0 ? fresh / pps : null, readTok: fresh, readSaved: Boolean(saved), all: since === 0, elsewhere });
    // What this step was asked with, for a call of it asked for again (agent-step.mjs rereadCall).
    // On hearth the whole list stays (agent.mjs tools): a step with only the named tools changed the top of the prompt,
    // and hearth read the whole conversation again for it and once more for the step after (3 Dec 2026).
    const sentTools = focus && !this.toolsHeld() ? this.mcpFocusTools(focus) : this.tools();
    this.lastAsk = { thinking, effort, sampling, maxTokens, tools: sentTools };
    const sentChars = this.sentChars(sentTools); // for the server's count of it (learnTokPer)
    this.answering = (this.answering ?? 0) + 1;
    let change = null; // what of the prompt moved since the last reply (sentChange), for the read-again line
    try {
      // Text only: the model may still start writing a call out as text, so the server stops there.
      // A turn on a model of its own (the UI design writer, a helper agent's own model) carries its own profile's call.
      const sent = this.withTurnNotes(this.messages);
      change = this.sentChange(sent, sentTools, since);
      // Why it reads more than the step's new lines, when the app knows before the answer: the window's line under "Reading".
      if (change?.why) this.emit('read-why', { why: change.why });
      // The sub agents switch goes with each step of yours on hearth (X-Hearth-Subagents: on | off), a helper's steps without it.
      // The loop check reads only the last 240 characters (agent-said.mjs isLooping), so it reads a short tail kept as the
      // pieces come (4 Dec 2026). Given the whole text, its slice made Bun copy all of it first (a string grown piece by piece
      // is copied whole the first time part of it is read), so a reply of 1,500 pieces copied everything before each piece:
      // about 100 MB a reply, and a window on hearth grew to 16 GB in 5 hours.
      let reasonTail = '';
      let textTail = '';
      const argTails = [];
      const stream = streamChat({ ...via, url: this.url, conversation: this.conversation, subagents: this.isHelper ? undefined : this.subagents !== false ? 'on' : 'off', messages: sent, tools: sentTools, toolChoice: textOnly ? 'none' : 'auto', extra: (() => { const conn = textOnly ? [] : this.mcpConnectors(); return textOnly || conn.length ? { ...(textOnly ? { stop: CALL_STOPS } : {}), ...(conn.length ? { mcpServers: conn } : {}) } : undefined; })(), thinking, effort, model: this.model, sampling, maxTokens, thinkCap, slot: this.slots?.main, stopWhy: () => (turn.looping ? 'the app cut it: the reply was repeating itself' : turn.overThought ? 'the app cut it: it thought past its cap' : signal?.aborted ? 'stopped from the window: Esc, a new message or a restart' : null), signal: local.signal, spillAsk: elsewhere === 'backup' ? ask.signal : undefined, parallel: this.way === 'model' && !textOnly, use: this.turn?.use ?? via.use, onServed: (served) => this.emit('served', served), onWriting: (c) => this.emit('tool-writing', { name: c.name, args: c.args, tokens: tokFor(this, c.args) }) });
      for await (const ev of stream) {
        if (ev.type !== 'done' && ev.type !== 'spill' && firstToken === null) firstToken = Date.now();
        // Its first words: too late to send it elsewhere (a wait in line or a busy answer is no word).
        if (this.sendElsewhere && ev.type !== 'queued' && ev.type !== 'busy' && ev.type !== 'spill') this.sendElsewhere = null;
        if (ev.type === 'reasoning') {
          turn.reasoning += ev.text;
          reasonPieces++;
          this.emit('reasoning', { text: ev.text, all: turn.reasoning });
          reasonTail = tailOf(reasonTail, ev.text);
          if (isLooping(reasonTail)) { turn.looping = true; local.abort(); break; }
          if (serviceCap && turn.reasoning.length > serviceCap * 3 && tokFor(this, turn.reasoning) > serviceCap) { turn.overThought = true; local.abort(); break; }
        } else if (ev.type === 'text') {
          if (thinkEnd === null && turn.reasoning) thinkEnd = Date.now();
          turn.text += ev.text;
          this.emit('text', { text: ev.text, all: turn.text });
          textTail = tailOf(textTail, ev.text);
          if (isLooping(textTail)) { turn.looping = true; local.abort(); break; }
        } else if (ev.type === 'tool') {
          if (thinkEnd === null && turn.reasoning) thinkEnd = Date.now();
          const c = (turn.calls[ev.index] ??= { id: ev.id, name: '', args: '' });
          if (ev.id) c.id = ev.id;
          if (ev.name) c.name += ev.name;
          c.args += ev.args;
          this.emit('tool-writing', { name: c.name, args: c.args, tokens: tokFor(this, c.args) });
          argTails[ev.index] = tailOf(argTails[ev.index] ?? '', ev.args);
          if (isLooping(argTails[ev.index])) { turn.looping = true; local.abort(); break; }
        } else if (ev.type === 'queued') {
          // hearth's door says why this request still waits in its line (client.mjs): the working line shows it.
          if (ev.why !== turn.queued) { turn.queued = ev.why; this.emit('queued', { why: ev.why, ahead: ev.ahead }); }
        } else if (ev.type === 'busy' && ev.outage) {
          // hearth is away (its agent restarting): waited out however long it lasts (busy.mjs outage).
          const mins = Math.round(ev.down / 60000);
          this.emit('note', { text: `hearth isn't answering (it may be restarting)${mins ? `, ${mins} min so far` : ''}: this step waits for it and goes as soon as it is back. Esc stops it.`, tone: 'warn' });
          this.emit('busy', { waitMs: ev.waitMs, until: Date.now() + ev.waitMs, next: null, of: null });
        } else if (ev.type === 'busy') {
          // The service said "too many requests": the client waits and asks again (busy.mjs).
          const secs = Math.max(1, Math.round(ev.waitMs / 1000));
          this.emit('note', { text: ev.shared
            ? `Another window was told the service is busy: waiting ${secs} s with it, then asking (try ${ev.next} of ${ev.of}).`
            : `The service is busy: too many requests right now. Trying again in ${secs} s (try ${ev.next} of ${ev.of}). Your conversation stays as it is.`, tone: 'warn' });
          this.emit('busy', { waitMs: ev.waitMs, until: Date.now() + ev.waitMs, next: ev.next, of: ev.of });
        } else if (ev.type === 'spill') {
          this.emit('note', { text: `${ev.from}'s server: ${ev.why}. This step went to ${ev.to}; ${ev.from} is asked again in ${Math.round(COOL_MS / 60000)} min.`, tone: 'warn', profile: ev.from });
        } else if (ev.type === 'server') {
          // A web search or page, or a search for tools, done on the server's side (the Claude API): shown as a finished step.
          this.emit('tool', { id: ev.id, name: ev.name, ...(ev.shown ?? display(ev.name, ev.args)), view: ev.view, error: ev.error });
        } else if (ev.type === 'done') {
          turn.finish = ev.finish;
          if (ev.usage) { ledgerOf(this).served(ev.usage); this.learnTokPer(sentChars, ev.usage.prompt_tokens); }
          written = ev.usage?.completion_tokens ?? 0;
          measured = ev.timings?.predicted_per_second ?? null;
          served = ev.timings ?? null;
          if (ev.served?.door) turn.door = ev.served.door;
          if (ev.timings) {
            this.stats.tps = ev.timings.predicted_per_second ?? this.stats.tps;
            if ((ev.timings.prompt_n ?? 0) > 50 && ev.timings.prompt_per_second > 0) { this.stats.pps = ev.timings.prompt_per_second; saveReadSpeed(this.url, this.modelName(), this.stats.pps); }
            turn.tokens = ev.timings.predicted_n ?? 0;
          }
          const k = keptOf({ usage: ev.usage, timings: served });
          if (k) {
            turn.kept = k.kept;
            turn.promptTok = k.prompt;
            turn.reused = reusedWords(k);
            if (!Number.isFinite(served?.cache_n)) served = { ...(served ?? {}), cache_n: k.kept };
          }
        }
      }
    } catch (e) {
      if (!turn.looping && !turn.overThought) clock(signal?.aborted ? 'stopped' : 'failed');
      if (turn.looping || turn.overThought) { /* aborted on purpose */ }
      // You asked for another server while nothing had come (the window's "try another server"): on hearth the step goes
      // again, and hearth's door picks the server (auto route). A backup took it in client.mjs spilling, with no error here.
      else if (turn.elsewhere && !signal?.aborted) {
        this.emit('note', { text: 'Sent this step again at your word; hearth picks the server (auto route).', tone: 'warn' });
        return this.generate(signal, { retry, textOnly, maxTokens: cap, focus, noThink, resent: true });
      }
      else if (signal?.aborted) {
        turn.secs = (Date.now() - t0) / 1000;
        turn.thinkSecs = thinkTime();
        return { ...turn, aborted: true };
      }
      // hearth's door ended the step because its server went quiet mid-answer (STEP_STALLED): the connection to hearth is
      // fine, and hearth sends the step again to another server, so it is sent again once, with a line, and no reconnect.
      // Before (13 Dec 2026), the step ended in an error and you had to ask again yourself.
      else if (retry && STEP_STALLED.test(e.message)) {
        this.emit('note', { text: 'hearth’s server stopped writing mid-answer; sending this step again (hearth picks another server)…', tone: 'warn' });
        return this.generate(signal, { retry: false, textOnly, maxTokens: cap, focus, noThink });
      }
      // hearth sent nothing past the app's quiet limit (client.mjs watched, e.stalled): the step is lost on hearth's side (its
      // agent froze or restarted) or stuck on a server. Once the door answers, the step is sent again; hearth picks a server.
      else if (e.stalled && can.resendsStalls && quiet < QUIET_STEP_RESENDS) {
        let away = false;
        this.emit('note', { text: `${e.message}. Checking hearth, then sending this step again (hearth picks a server)…`, tone: 'warn' });
        let said = false;
        const back = await waitForHearth(this.url, signal, { onWait: (ms) => {
          away = true;
          if (!said || ms >= 300_000 && ms % 300_000 < 30_000) { said = true; this.emit('note', { text: `hearth isn't answering (it may be restarting)${ms >= 60_000 ? `, ${Math.round(ms / 60000)} min so far` : ''}: this step goes again as soon as it is back. Esc stops it.`, tone: 'warn' }); }
        } });
        if (!back) { turn.secs = (Date.now() - t0) / 1000; turn.thinkSecs = thinkTime(); return { ...turn, aborted: true }; }
        return this.generate(signal, { retry, textOnly, maxTokens: cap, focus, noThink, quiet: away ? quiet : quiet + 1 });
      }
      // A kept connection the other end had already closed (SOCKET_CLOSED): it fails before any word, in well under a
      // second, and sent again at once it answers. Sent again once with nothing said; a second failure is a real drop.
      else if (!resent && !e.status && firstToken === null && Date.now() - t0 < QUIET_RESEND_MS && SOCKET_CLOSED.test(`${e.message} ${e.cause?.message ?? ''}`)) {
        return this.generate(signal, { retry, textOnly, maxTokens: cap, focus, noThink, resent: true });
      }
      // The connection broke (not an answer from the server: one that says no carries its status,
      // and a service's "llama-server process has terminated" is such an answer).
      else if (retry && !e.status && /fetch failed|ECONNREFUSED|socket|terminated/i.test(`${e.message} ${e.cause?.message ?? ''}`) && this.waitForServer) {
        this.emit('note', { text: this.model?.remote ? 'The remote model stopped answering; connecting again…' : 'The model server stopped; restarting it and trying again…', tone: 'warn' });
        await this.waitForServer();
        return this.generate(signal, { retry: false, textOnly, maxTokens: cap, focus });
      // Nothing came for minutes and a limit on the way gave up (Bun's own fetch did after 6 minutes, "The
      // operation timed out.", until client.mjs turned it off: 4 Oct 2026, Qwen3.6 on a shared service with
      // a 165k-token conversation). Asked once more; a second time, it says so in words.
      } else if (e?.name === 'TimeoutError' || /operation timed out/i.test(e?.message ?? '')) {
        if (!retry) throw Object.assign(new Error('The model service sent nothing back in time, twice: it may be busy with other work, or the conversation too long for it to read again quickly (/compact shortens it).'), { cause: e });
        this.emit('note', { text: 'The model service sent nothing back for minutes (busy, or reading a long conversation again); asking once more…', tone: 'warn' });
        return this.generate(signal, { retry: false, textOnly, maxTokens: cap, focus });
      // A tool call the service could not read (Ollama's parser: "XML syntax error on line 17:
      // unexpected EOF", Qwen3.6, 3 Oct 2026): the reply is lost, so the model is told and writes it again,
      // twice at most a message. Before, the message ended there as an error.
      } else if (CALL_UNREADABLE.test(e.message) && this.turn && (this.turn.unreadable ?? 0) < 2) {
        this.turn.unreadable = (this.turn.unreadable ?? 0) + 1;
        this.emit('note', { text: `The service could not read the tool call it wrote (${String(e.message).replace(/^model server:\s*/, '').slice(0, 120)}); asked it to send the call again.`, tone: 'warn' });
        this.messages.push({ role: 'user', content: auto('The service could not read the tool call in your last reply: its arguments were cut off or not valid. Send the call again, complete and valid.') });
        return this.generate(signal, { retry, textOnly, maxTokens: cap, focus });
      // A conversation too long for the model. Not a busy service: "Rate limit exceeded" is a 429,
      // already waited for and asked again (busy.mjs); summarizing would only lose the conversation.
      // Nor a model with no room on the service's GPU (its error ends "a smaller Context": 2 Oct 2026,
      // a CUDA out-of-memory summarized the conversation away and failed again).
      } else if (retry && !e.busy && !isBusy(e) && !e.noRoom && CONTEXT_FULL.test(e.message) && await this.doorRefused(e.message, signal)) {
        return this.generate(signal, { retry: false, textOnly, maxTokens: cap, focus });
      } else if (retry && !e.busy && !isBusy(e) && !e.noRoom && CONTEXT_FULL.test(e.message)) {
        this.emit('note', { text: 'The conversation outgrew the model’s memory; summarizing it and trying again…', tone: 'warn' });
        await this.compact(signal);
        return this.generate(signal, { retry: false, textOnly, maxTokens: cap, focus });
      } else throw e;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      this.sendElsewhere = null;
      this.answering--;
    }
    if (turn.overThought) {
      clock('thought past the cap');
      this.stats.outTokens += tokFor(this, turn.reasoning);
      // On hearth the thought is kept and this one step acts on it with thinking off; the next step thinks again (21 Nov
      // 2026, the owner's picks: the plan kept, then "think short, write, do commands, then think again").
      if (can.keepsCutThought && this.keepPlan(turn.reasoning, { first: (this.turn?.steps ?? 0) === 0 })) {
        this.emit('note', { text: `Thought to this step's limit (${kTok(serviceCap)}): the thought is kept, it acts on it now, and it thinks again after the result.`, tone: 'dim', fold: true });
        return this.generate(signal, { retry, textOnly, maxTokens: cap, focus, noThink: true });
      }
      // And the rest of this request with it off: thinking stopped at the cap is thrown away, and a model that
      // passes it once passes it again (5 Oct 2026: six capped replies in one run, about 100 s each, 10 of its 25 minutes).
      if (this.turn) this.turn.overThought = true;
      this.emit('note', { text: `It thought past ${kTok(serviceCap)} in one reply (the service takes no thinking cap): that reply is asked for again with thinking off, and so is the rest of this request.`, tone: 'dim' });
      return this.generate(signal, { retry, textOnly, maxTokens: cap, focus, noThink: true });
    }
    // An id each that the conversation has not used (tool-ids.mjs: hearth's seats number every reply's calls from 0).
    turn.calls = freshIds(turn.calls.filter(Boolean).filter((c) => c.name), this.messages);
    // Thinking written into the answer (<think>, Qwen's <|mask_start|>): it goes with the thinking.
    const leak = leakedThinking(turn.text);
    if (leak) { turn.reasoning = [turn.reasoning, leak.thought].filter(Boolean).join('\n'); turn.text = leak.text; turn.leaked = true; }
    turn.tokens ||= tokFor(this, turn.reasoning + turn.text + turn.calls.map((c) => c.args).join(''));
    this.stats.outTokens += turn.tokens;
    this.stats.requests++;
    turn.secs = (Date.now() - t0) / 1000;
    turn.thinkSecs = thinkTime();
    clock(turn.looping ? 'repeating itself' : null);
    this.noteReadAgain({ known: since > 0, fresh: change?.fresh ?? fresh, change, kept: turn.kept, prompt: turn.promptTok, readSecs: Number.isFinite(served?.prompt_ms) ? served.prompt_ms / 1000 : 0, door: turn.door });
    // The footer's gauges on a remote (app/remote-footer.mjs): the time to this request's first
    // token, and its speed, timed here when the service sends none; the last 8 speeds of the
    // model in use (speedsOf names it, so another model starts its own).
    if (firstToken) {
      this.stats.ttft = (firstToken - t0) / 1000;
      const writing = (Date.now() - firstToken) / 1000;
      const speed = measured ?? ((written || turn.tokens) > 20 && writing > 0.2 ? (written || turn.tokens) / writing : null);
      if (speed) {
        if (!measured) this.stats.tps = speed;
        const who = this.model?.remote?.model ?? this.model?.id ?? null;
        this.stats.speeds = [...(this.stats.speedsOf === who ? this.stats.speeds ?? [] : []), speed].slice(-8);
        this.stats.speedsOf = who;
      }
    }
    this.emit('stats', { ...this.stats, ctxUsed: this.ctxUsed, ctx: this.ctx, replyRoom: replyRoom(this.thinking, this.thinkRoom()) });
    return turn;
  }
}
