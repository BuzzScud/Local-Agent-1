// The Agent's helpers (the Agent tool, sub agents): a search handed to a helper before the first step (handFirst,
// and on hearth with sub agents on several side by side: sendHelpersFirst), and a helper's run itself (runHelper,
// runHelperNow), named and sent back to work (agentName). Its methods are put on Agent.prototype by agent.mjs, so
// this is the Agent: every this.x() is the agent's own. Moved from agent.mjs word for word (4 Dec 2026, the owner:
// "split all 3": that file was over what a model reads whole, 1,000 lines or about 20k tokens).
import { endpointOf, HEARTH_HELPERS } from '../../../models/index.mjs';
import { EXPLORE_TOOLS } from './tools.mjs';
import { helperMode } from './prompt-files.mjs';
import { closeWorktree, openWorktree, worktreeNote } from './helper-worktree.mjs';
import { claudeModelOf } from './auto-check.mjs';
import { homedir } from 'node:os';
import { HELPER_STEPS, LOOKUP_STEPS, LIMIT_REPORT, OWN_HELPER_CTX, aboutTheCode, asksForWork, helperPrompt, helperToolFilter, smallHelperPrompt } from './agent-said.mjs';
import { checkReport, proofBlock, recheckNote } from './helper-proof.mjs';
import { SUBAGENTS_OFF } from './agent-notes.mjs';
import { Agent } from './agent.mjs';
import { canOf } from './abilities.mjs';

export class HelpersPart {
  // A question about the code, with the helpers on a smaller model of this service (/subagents <model>): the app hands
  // the search to an explore helper before the first step, as if the model had called the Agent tool, and the model
  // answers from its report (28 Oct 2026, the owner's pick: Bonsai 9B, offered the Agent tool, searched by itself in
  // both runs). A request for work is left to the model. 'interrupted', true when it handed it, else false.
  // The helper a question is handed to first (handFirst): its profile's, and on hearth the explore helper's own size
  // (HEARTH_HELPERS: the 4b), as runHelper takes it (22 Nov 2026: this asked the profiles alone, which give nothing for a
  // job on the conversation's own model, so on hearth no question was ever handed to a smaller model first).
  firstHelperUse() {
    const fromProfile = this.router?.active?.() ? this.router.helper('helpers', { url: this.url, model: this.modelName() }) : undefined;
    return this.onHearth(fromProfile, HEARTH_HELPERS.explore) ?? fromProfile;
  }
  async handFirst(text, kind, signal) {
    if (this.isHelper || this.subagents === false || !this.helpersElsewhere() || asksForWork(text) || !(kind === 'question' || aboutTheCode(text))) return false;
    const call = this.firstHelperUse();
    // The conversation's own model (a run held on one server: every job there) gains nothing from a search first.
    if (call?.model && call.model === this.modelName()) return false;
    if (!call?.model || !endpointOf(this.url)?.ollama || endpointOf(call.url) !== endpointOf(this.url)) return false;
    await this.loadMainFirst(); // before the helper's model, so both fit (agent-start.mjs)
    if (signal?.aborted) return 'interrupted';
    const id = `agent_first_${Date.now()}`;
    const args = { description: 'search first', kind: 'explore', prompt: `The user asked: "${text}"\nFind in the project what answering this needs, for every part of the question. Report each part with file:line and that line copied from the file; say which part you could not find. Do not answer beyond what you found.` };
    this.messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'Agent', arguments: JSON.stringify(args) } }] });
    const r = await this.runHelper(id, args, { label: 'Explore', arg: 'the search, handed to a helper first', given: true }, signal);
    this.messages.push({ role: 'tool', tool_call_id: id, content: r.text });
    return r.stop === 'interrupted' ? 'interrupted' : true;
  }

  // Sub agents on, on hearth (4 Dec 2026, the owner's picks "A · App hands work out" and "As many as are free"): from 22 Nov
  // to 4 Dec the 27b was offered its helpers and told to use them in about 620 requests, and called none; handFirst runs
  // only for a question while the app decides, and hearth starts on Model. So before the first step of a request for work
  // or about the code, the app sends explore helpers side by side, as if the model had called Agent that many times in one
  // reply: where the request's code is, the tests that cover it (work only), and what else depends on it. Each takes the
  // first free copy of its list on the door (the 9b, then the conversation's own model, since 16 Dec 2026), beside the conversation (X-Hearth-Job: side);
  // past the door's side jobs a key (client.mjs HEARTH_SIDE_JOBS) they wait their turn here. Their reports go in as the
  // Agent results and the conversation's model goes on from them. Not on a run held on one server (hearth@<server>: one model there).
  // 'interrupted', true when sent, else false.
  async sendHelpersFirst(text, kind, signal) {
    const t = String(text ?? '').trim();
    if (this.isHelper || this.subagents === false || !this.agentsOn() || !this.hearthUse('helpers') || String(endpointOf(this.url)?.model ?? '').includes('@')) return false;
    if (t.length < 12 || t.startsWith('[Automatic note') || !(kind === 'question' || aboutTheCode(t))) return false;
    const work = kind !== 'question' && asksForWork(t);
    // What was said just before (a request like "fix it and send it" names nothing by itself).
    const before = this.messages.slice(0, -1).findLast((m) => m.role === 'assistant' && typeof m.content === 'string' && m.content.trim().length > 40)?.content.trim() ?? '';
    const asked = `The user asked: "${t.slice(0, 1500)}"${before ? `\nWhat was said just before it (the request may refer to it):\n${before.slice(-1500)}` : ''}\nThe folder: ${this.cwd}`;
    const parts = [
      { description: 'where it is', prompt: `${asked}\nFind the files, functions and lines this request is about. Report each with file:line and that line copied from the file; say what you could not find. Change nothing.` },
      ...(work ? [{ description: 'its tests', prompt: `${asked}\nFind the tests that cover the code this request is about, and the exact command that runs them (package.json scripts, the test folders). Report each test with file:line, and the command. Change nothing.` }] : []),
      { description: 'what depends on it', prompt: `${asked}\nFind what else uses or depends on the code this request is about: its callers, imports, settings and the docs that describe it, so a change does not break them. Report each with file:line and that line copied. Change nothing.` },
    ];
    const stamp = Date.now();
    const calls = parts.map((p, i) => ({ id: `agent_first_${stamp}_${i}`, args: { ...p, kind: 'explore' } }));
    this.messages.push({ role: 'assistant', content: '', tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: 'Agent', arguments: JSON.stringify(c.args) } })) });
    this.emit('note', { text: `Sub agents on: ${calls.length} helpers search first, side by side (${parts.map((p) => p.description).join(' · ')}).`, tone: 'dim', fold: true });
    const out = await Promise.all(calls.map((c) => this.runHelper(c.id, c.args, { label: 'Explore', arg: `${c.args.description}, handed to a helper first`, given: true }, signal)
      .catch((e) => ({ text: `This helper stopped: ${e?.message ?? e}`, error: true }))));
    for (const [i, c] of calls.entries()) this.messages.push({ role: 'tool', tool_call_id: c.id, content: String(out[i]?.text ?? '') });
    return signal?.aborted || out.some((r) => r?.stop === 'interrupted') ? 'interrupted' : true;
  }

  // A helper (Agent): a second agent with a fresh conversation, the same model, folder, mode,
  // permissions and web, on the side slot when the server has one (the conversation's place
  // on the main slot stays), and no Agent of its own. Its steps show on one line as it goes;
  // only its report comes back. esc stops it with the rest.
  // One of your helper agents (kind = its name) gets its file's instructions, tools and model.
  // Agents as Claude Code's work (28 Nov 2026, the owner: "fable deployed sub agents to help it, i want hearth to do the same"): each
  // has a name (agent1, agent2 …) and is kept when it ends, so agent: <name> sends it back to work with everything it already read and
  // did (its own conversation, the same helper); background: true runs it as a background job (tools/jobs.mjs startAgent): you go on,
  // Jobs lists it, shows its steps and stops it, and its report comes as news when it ends (jobEnded, takeJobNews).
  async runHelper(id, args, shown, signal) {
    // The sub agents switch is off: the tool may still be in the list (agentsOffered), and it says so instead of running.
    if (!this.isHelper && this.subagents === false) {
      this.emit('tool', { id, name: 'Agent', ...shown, view: { kind: 'error', message: 'sub agents are off' }, error: true });
      return { text: SUBAGENTS_OFF, error: true };
    }
    const named = this.agentName(args);
    if (named.error) { this.emit('tool', { id, name: 'Agent', ...shown, view: { kind: 'error', message: named.error } , error: true }); return { text: named.error, error: true }; }
    if (args.background === true || args.background === 'true') {
      if (!this.jobs) return { text: 'Background agents are not available here: send it without background.', error: true };
      if (named.kept) named.kept.running = true;
      const r = this.jobs.startAgent((sig, say) => this.runHelperNow(id, args, shown, sig, { bg: say, name: named.name, kept: named.kept }), { description: String(args.description ?? '').slice(0, 80), name: named.name });
      if (r.error) {
        if (named.kept) named.kept.running = false;
        return { text: r.error, error: true, view: { kind: 'error', message: 'too many background jobs' } };
      }
      this.emit('tool', { id, name: 'Agent', ...shown, view: { kind: 'job', what: `${named.name} works in the background as ${r.job.id}`, lines: [] } });
      return { text: `${named.name} works in the background as ${r.job.id}: you will be told when it ends, with its report. Go on with your own part. Jobs with "id": "${r.job.id}" shows its steps so far; add "stop": true to stop it.` };
    }
    return this.runHelperNow(id, args, shown, signal, { name: named.name, kept: named.kept });
  }

  // An agent's name: the one sent back (agent), or the next one (agent1, agent2 …). → { name, kept? } or { error }.
  agentName(args) {
    this.agentsKept ??= new Map();
    const back = String(args.agent ?? '').trim().toLowerCase();
    if (!back) {
      this.agentN = (this.agentN ?? 0) + 1;
      return { name: `agent${this.agentN}` };
    }
    const kept = this.agentsKept.get(back);
    if (!kept) return { error: `There is no agent "${back}" to send back. ${this.agentsKept.size ? `Yours: ${[...this.agentsKept.keys()].join(', ')}.` : "Each agent's report names it."}` };
    if (kept.running) return { error: `${back} is still working: wait for its report (Jobs shows a background one), or stop it first.` };
    if (kept.closed) return { error: `${back} worked in its own copy of the repository, which went when it ended: send a new agent with the task instead.` };
    return { name: back, kept };
  }

  async runHelperNow(id, args, shown, signal, { bg = null, name = 'agent', kept = null } = {}) {
    const asked = kept ? kept.kind : String(args.kind ?? '').toLowerCase();
    const own = kept ? kept.own : this.helperAgents().find((h) => h.kind === asked) ?? null;
    // On hearth a lookup is a kind of its own (hearth 3.0's helper on the 2b); anywhere else it is an explore helper.
    const lookup = !own && asked === 'lookup' && Boolean(this.hearthUse('lookup'));
    const kind = own ? own.kind : asked === 'general' ? 'general' : lookup ? 'lookup' : 'explore';
    if (!own && shown.label !== 'Agent') shown = { ...shown, label: lookup ? 'Lookup' : 'Explore' };
    // Its Model line: another model on the same Ollama service; anywhere else it runs on this one.
    // The main model by its own name is the main model (another size would load it again).
    const bare = (m) => String(m ?? '').toLowerCase().replace(/:latest$/, '');
    const otherModel = own && ![bare('main'), bare(endpointOf(this.url)?.model)].includes(bare(own.model)) ? own.model : null;
    // Helpers sent to another model of the conversation's own Ollama service (/subagents <model>) go the same way: each
    // call names that model. Moved there by its profile, the helper connected that model at the same address, which
    // names one model, so the conversation went on on the helper's, and the service, asked for its own context, let the
    // main model go (28 Oct 2026, the Bonsai helpers check: 9B's answer and its next message came from 2B).
    // On hearth each kind has its own size, as hearth 3.0's helpers do (HEARTH_HELPERS: general → the 9b, explore → the 4b,
    // lookup → the 2b), unless a profile sends the helpers to hearth by name.
    const away = !own && this.helpersElsewhere() ? this.onHearth(this.router?.active?.() ? this.router?.helper?.('helpers', { url: this.url, model: this.modelName() }) : null, HEARTH_HELPERS[kind] ?? 'helpers') ?? this.router?.helper?.('helpers', { url: this.url, model: this.modelName() }) : null;
    const awayHere = away?.model && endpointOf(this.url)?.ollama && endpointOf(away.url) === endpointOf(this.url) ? away.model : null;
    // On the Claude API its Model line may name a Claude by Claude Code's words (haiku, sonnet, opus, fable) or its id (19 Nov 2026).
    const claudeOwn = own && endpointOf(this.url)?.kind === 'claude' ? claudeModelOf(own.model, this.modelName()) : null;
    const ownUse = claudeOwn ? { model: claudeOwn } : (otherModel || awayHere) && endpointOf(this.url)?.ollama ? { model: otherModel ?? awayHere, numCtx: OWN_HELPER_CTX, keepAlive: '30m' } : undefined;
    // Its own mode (its Mode line), never more open than yours; its own copy of the repository (Isolation: worktree).
    const mode = helperMode(own, this.mode);
    const wt = !kept && own?.isolation === 'worktree' ? openWorktree(this.cwd, kind) : null;
    if (wt?.error) { this.emit('tool', { id, name: 'Agent', ...shown, view: { kind: 'error', message: `no copy for the ${kind} helper: ${wt.error}` }, error: true }); return { text: `The ${kind} helper works only in its own copy of the repository (Isolation: worktree), and ${wt.error}. Do the work yourself, or use another kind.`, error: true }; }
    // On the smaller model (28 Oct 2026, the owner's picks after the Bonsai helpers check): the short instructions
    // (smallHelperPrompt). It thinks as the conversation does: tried without, 2B's reports answered one part of two
    // and 9B searched the rest itself (10 replies); with, they covered both. Its report is checked against the files
    // below (helper-proof.mjs).
    const small = Boolean(awayHere);
    const t0 = Date.now();
    const slot = this.slots ? { main: this.slots.side ?? this.slots.main } : undefined;
    // Sent back: the same helper, its conversation as it left it.
    const helper = kept?.helper ?? new Agent({
      // On a model of its own it has that model's room (OWN_HELPER_CTX), so it summarizes in time.
      url: this.url, model: this.model, cwd: wt?.cwd ?? this.cwd, system: small ? smallHelperPrompt(kind, { hearth: canOf(this).costlySteps }) : helperPrompt(this.messages[0].content, kind, own), thinking: this.thinking, effort: this.effort, ctx: ownUse && !claudeOwn ? Math.min(this.ctx, OWN_HELPER_CTX) : this.ctx,
      mode, flows: false, verify: false, confirmPlan: false, checkIns: false, maxSteps: kind === 'lookup' ? LOOKUP_STEPS : HELPER_STEPS, slots: slot, bash: this.bash, home: this.home,
      way: this.way, hooks: [...(this.hooks ?? [])], web: this.web, mcp: this.mcp, permissions: this.permissions, waitForServer: this.waitForServer, instructions: this.rulesSet(),
      // Its questions to you come one at a time, as the conversation's do (several helpers may ask at once on the Claude API).
      ask: Object.assign((req) => (this.askLine = (this.askLine ?? Promise.resolve()).then(() => this.ask({ ...req, helper: kind }), () => this.ask({ ...req, helper: kind }))), { together: Boolean(this.ask?.together) }),
    });
    // Its tools: the app's, and of the MCP tools those its file names (mcp__github__get_* names several).
    const toolFilter = own ? helperToolFilter(own.tools, [...this.tools().map((t) => t.function.name), ...this.mcpEntries().map((e) => e.name)]) : kind === 'explore' || kind === 'lookup' ? EXPLORE_TOOLS : null;
    // Sent back, it was set up already: only what it says this time is listened to.
    if (kept) for (const ev of ['tool', 'assistant', 'reasoning', 'text', 'tool-writing', 'stats']) helper.removeAllListeners(ev);
    if (!kept) Object.assign(helper, { jobs: this.jobs, userHooks: this.userHooks, isHelper: true, router: ownUse ? null : this.router, parentTurn: () => this.turn, look: 'off', toolFilter, ownUse, canSee: this.canSee, visionOn: this.visionOn, allowedPrefixes: this.allowedPrefixes, attachedPaths: this.attachedPaths, setMode: () => {} });
    // The same MCP servers and this conversation's list of their tools (worked out for its own room), and what you allowed.
    if (this.mcpFrozen && !kept) Object.assign(helper, { mcpFrozen: this.mcpFrozen, mcpPlans: new Map(), mcpPrints: this.mcpPrints });
    // Its edits and commands can be put back with /rewind as part of your message (no point of its own).
    // Its move to a project ("Work in …?") leaves your conversation's folder for /rewind as it is: edits are kept by full path.
    // In its own copy (wt) there is nothing of yours to put back.
    if (this.rewind && !wt && !kept) helper.rewind = { begin: async () => null, edited: (...a) => this.rewind.edited(...a), around: (fn) => this.rewind.around(fn), moved: () => {}, whenMoved: async () => {} };
    const steps = [];
    let report = '';
    // The tokens it has written this time (8 Dec 2026, the owner, on the window's strip reading "running 0:00 · 0 tokens"
    // while an explore helper took its 30th step: "or is it working?"): its finished replies (its stats; one sent back
    // counts from where it was), and the reply under way by its pieces, as the app counts the conversation's own (app-run.mjs
    // stream: a piece one, a tool call sent whole its size), said at most every half second.
    const tok0 = helper.stats?.outTokens ?? 0;
    let streamed = 0, callNow = null, saidAt = 0, stepAt = t0;
    const tokens = () => Math.max(0, (helper.stats?.outTokens ?? 0) - tok0) + streamed;
    // The helpers panel (app/helpers-panel.mjs, 28 Oct 2026): which model it runs on, its steps and its last one, as it goes.
    // background: one sent with background: true, which the conversation does not wait for (the window's strip leaves it out).
    const panel = (more = {}) => this.emit('helper', { id, kind: own ? own.kind : kind === 'general' ? 'Agent' : kind === 'lookup' ? 'Lookup' : 'Explore', model: ownUse?.model ?? helper.modelName() ?? this.helpersAway?.model ?? this.modelName(), steps: steps.length, last: steps.at(-1)?.slice(2) ?? '', lastAt: stepAt, started: t0, tokens: tokens(), ...(bg ? { background: true } : {}), ...more });
    const piece = (n) => { streamed += n; if (Date.now() - saidAt >= 500) { saidAt = Date.now(); panel(); } };
    helper.on('reasoning', () => piece(1));
    helper.on('text', () => piece(1));
    helper.on('tool-writing', ({ name: call, tokens: n } = {}) => { piece(Math.max(1, (n ?? 0) - (callNow?.name === call ? callNow.tokens : 0))); callNow = { name: call, tokens: n ?? 0 }; });
    helper.on('stats', () => { streamed = 0; callNow = null; });
    // In the background its steps go to its job (Jobs shows them), not to a tool line of a reply that has gone on.
    const say = (last) => { if (last) stepAt = Date.now(); panel(); if (bg) { if (last) bg(steps.at(-1)); return; } this.emit('tool-running', { id, name: 'Agent', label: shown.label, arg: `${shown.arg} · ${steps.length} step${steps.length === 1 ? '' : 's'}${last ? ` · ${last}` : ''}` }); };
    // Its changes count as this message's, so "done" after them is not "nothing changed".
    const edited = new Set();
    helper.on('tool', (ev) => { if (!ev.error && ['Update', 'Write', 'Create'].includes(ev.label) && ev.arg) edited.add(String(ev.arg)); steps.push(`${ev.error ? '✗' : '⏺'} ${ev.label}(${String(ev.arg ?? '').slice(0, 80)})`); say(`${ev.label}(${String(ev.arg ?? '').slice(0, 50)})`); });
    helper.on('assistant', (ev) => { if (ev.final) report = String(ev.text ?? ''); });
    say('');
    this.agentsKept.set(name, { helper, kind, own, running: true, closed: false });
    let reason;
    try { reason = await helper.send(args.prompt, { signal }); } catch (e) { reason = 'error'; report ||= `It stopped: ${e.message}`; }
    // Stopped at its step limit with nothing written (18 Nov 2026: five audit helpers in a row came back "(it ended
    // without a report)", 30 steps of findings each lost): asked once for its report from what it has found, as Claude
    // Code's sub-agents always end with one. A few steps only; it stays marked as stopped at the limit.
    if (reason === 'limit' && !report.trim() && !signal?.aborted) {
      steps.push('⏺ step limit reached: asked for its report');
      say('writing its report');
      helper.maxSteps = 2;
      try { await helper.send(LIMIT_REPORT, { signal }); } catch { /* the body says it ended without one */ }
    }
    // A report from a helper on a model of its own that only read: the lines it cites, read from the files, go under
    // it, so the conversation need not read them again; what the files do not have sends it back once to look again.
    let checked = null;
    if (ownUse && (own ? own.tools === 'look' : kind === 'explore' || kind === 'lookup') && report.trim() && !signal?.aborted) {
      checked = checkReport(report, this.cwd);
      if (checked.problems.length && (reason === 'done' || reason === 'answered')) {
        steps.push(`✗ checked: ${checked.problems.join('; ').slice(0, 120)}`);
        say('its report checked against the files');
        try { reason = await helper.send(recheckNote(checked.problems), { signal }); } catch (e) { reason = 'error'; }
        if (!signal?.aborted) checked = checkReport(report, this.cwd);
      }
    }
    const secs = (Date.now() - t0) / 1000;
    panel({ done: true, secs, reason });
    this.stats.requests += helper.stats.requests;
    // Its own copy: taken away when it changed nothing, else kept, with where and the diff under its report.
    const isolated = wt ? worktreeNote(closeWorktree(wt), (p) => (p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p)) : '';
    // Kept to be sent back, unless its own copy went with its end.
    this.agentsKept.set(name, { helper, kind, own, running: false, closed: Boolean(wt) });
    if (isolated) edited.clear();
    if (edited.size && this.turn && !bg) {
      this.turn.changed = true;
      this.turn.changedHere = true;
      this.turn.testedAfterChange = false;
      for (const f of edited) this.happened?.files.add(f);
    }
    const done = reason === 'done' || reason === 'answered';
    const proof = checked ? proofBlock(checked) : '';
    const again = wt ? '' : `\n\n(It is ${name}: send it back with the Agent tool's agent: "${name}" and a new prompt; it goes on from everything it already read and did.)`;
    const body = `${report.trim() || '(it ended without a report)'}${proof ? `\n\n${proof}` : ''}${isolated ? `\n\n${isolated}` : ''}${again}`;
    const view = { kind: 'agent', steps: steps.length, secs, reason, content: `${steps.join('\n')}${steps.length ? '\n\n' : ''}${body}` };
    // A background one ends on its own: it stops nothing but itself, and says so in its report.
    if (bg) return { text: `${name}'s report (${kind}, ${steps.length} step${steps.length === 1 ? '' : 's'}, ${Math.round(secs)} s${signal?.aborted ? ', stopped' : done ? '' : `, it stopped: ${reason}`}):\n${body}`, error: !done && !report.trim() };
    if (signal?.aborted) { this.emit('tool', { id, name: 'Agent', ...shown, view: { ...view, reason: 'interrupted' }, error: true }); return { text: 'Interrupted.', stop: 'interrupted' }; }
    // You said no to one of its changes (with nothing more to say): the turn ends there, as it does for the conversation's own.
    if (reason === 'declined') { this.emit('tool', { id, name: 'Agent', ...shown, view: { ...view, reason: 'you said no' }, error: true }); return { text: 'The user said no to a change the helper wanted to make. Wait for their next message.', error: true, stop: 'declined' }; }
    this.emit('tool', { id, name: 'Agent', ...shown, view, error: !done && !report.trim() });
    const where = ownUse ? `, on ${ownUse.model}` : otherModel ? `, on this model: its Model line (${otherModel}) works on an Ollama service only` : '';
    return { text: `The ${kind} helper's report (${steps.length} step${steps.length === 1 ? '' : 's'}, ${Math.round(secs)} s${where}${done ? '' : `, it stopped: ${reason}`}):\n${body}`, error: !done && !report.trim() };
  }
}
