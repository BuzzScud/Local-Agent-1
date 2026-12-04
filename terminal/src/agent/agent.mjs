// The agent loop: send the conversation to the model, stream what comes
// back, run the tool it asks for (asking you first when needed), feed the
// result back, and repeat until it answers without a tool.
import { EventEmitter } from 'node:events';
import { endpointOf, HEARTH_JOBS, HEARTH_HELPERS } from '../../../models/index.mjs';
import { focusedInstructions, readInstructions, replaceInstructionBlock, withModelNotes } from './instructions.mjs';
import { EXPLORE_TOOLS, HEARTH_WRITE_DEF, resolvePath, toolSchemas } from './tools.mjs';
import { DONT_ASK, isOwnOpen, isSelf, ownBy, ownLockedBy, protectedBy, selfLockedBy, testRunOf } from './permissions.mjs';
import { gitSummary, isHomeFolder, notesRoom, projectNotes, promptSetOf, systemPrompt, testCommand } from './prompt.mjs';
import { lookSecs } from './look.mjs';
import { guidePath, guidesList, harnessOf, helperMode, readGuides, readHelperAgents, readSkills, rulesSetOf, skillPath, skillsList, toolUseFor } from './prompt-files.mjs';
import { closeWorktree, openWorktree, worktreeNote } from './helper-worktree.mjs';
import { claudeModelOf } from './auto-check.mjs';
import { homedir } from 'node:os';
import { isCodeProject } from '../flows/index.mjs';
import { findChrome } from '../flows/layoutcheck.mjs';
import { hasDatabase } from '../tools/database.mjs';
import { LEAN_AUTO, LEAN_AUTO_NOTE, OPT_IN_HOOKS, hooksOn, leanForModel, leanPrompt, wayOf, wayPrompt } from './way.mjs';
import { SeenFiles } from './seen.mjs';
import { MCP_GROUP, groupOfTool, groupsOffered, moreToolsAnswer, onDemandOf, onDemandTools } from './tool-groups.mjs';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// A Jupyter notebook in the folder or one folder down (not in node_modules, .git or another hidden folder).
function hasNotebook(dir) {
  const look = (d, depth) => {
    let items = [];
    try { items = readdirSync(d, { withFileTypes: true }); } catch { return false; }
    if (items.some((e) => e.isFile() && e.name.endsWith('.ipynb'))) return true;
    return depth > 0 && items.some((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && look(join(d, e.name), depth - 1));
  };
  return look(dir, 1);
}
import { upFrontFor } from './room.mjs';
import { readResults, testsFailed } from '../flows/results.mjs';
import { runCommand } from '../tools/run.mjs';
import { Jobs, took } from '../tools/jobs.mjs';
import { complete } from '../flows/llm.mjs';
import { changedLines } from '../tools/edit.mjs';
import { helpersOn } from './helpers.mjs';
import { useOf } from './helper-models.mjs';
import { CHECK_INS, FULL, HELPER_STEPS, LOOKUP_STEPS, LIMIT_REPORT, MAX_STEPS, OWN_HELPER_CTX, RESULT_MAX, TRIM_AT, aboutTheCode, asksForWork, budgetFromEnv, helperPrompt, helperToolFilter, newConversation, smallHelperPrompt, tokensOf } from './agent-said.mjs';
import { checkReport, proofBlock, recheckNote } from './helper-proof.mjs';
export { MAX_CALLS, MCP_BACKS, THINK_BUDGET_SECS, STEP_DOWN_CAP, RESULT_MAX, filesNamed, isLooping, AUTO, asksTheUser, announcesNextStep, claimsAlreadyThere, asksForWork, aboutTheCode, fullPathsIn, filesInAnswer, CHECK_IT, looksGood, wantsCheck, missingParts, claimsAllGood, claimsFound, severalAsks, wantsDesktop, claimsDone, keyLines, namesAFix, KEEP_FROM, keptPart, keptWriteNote, CALL_MARK, beforeCall, leakedThinking, leakedCall, toolCallInText, bareCallInText, safeArgs, READ_TIP, CHECK_INS, helperPrompt, helperToolFilter, requestReminder, planReminder } from './agent-said.mjs';
import { McpPart } from './agent-mcp.mjs';
import { MemoryPart } from './agent-memory.mjs';
import { ReadPart } from './agent-read.mjs';
import { PagesPart } from './agent-pages.mjs';
import { ChecksPart } from './agent-checks.mjs';
import { RoomPart } from './agent-room.mjs';
import { StepPart } from './agent-step.mjs';
import { EditsPart } from './agent-edits.mjs';
import { UndoPart } from './agent-undo.mjs';
import { ModelPart } from './agent-model.mjs';
import { WorkPart } from './agent-work.mjs';
import { AnswerPart } from './agent-answer.mjs';
import { NotesPart, SUBAGENTS_OFF } from './agent-notes.mjs';
import { StartPart } from './agent-start.mjs';

// Where the cleanup starts on hearth's API (cleanCap): its 131,072 less a whole reply (16,384) and room for the door's count.
export const HEARTH_CLEAN_AT = 102_400;

export class Agent extends EventEmitter {
  // whenFull: what happens when the conversation fills the model's memory.
  // 'notes' (the default): it writes down where it is and carries on from
  // its notes. 'trim': old tool output is emptied first (the way before
  // 2026-09-27; AGENTIC_WHEN_FULL=trim).
  // memory: what Agentic Coder remembers from one day to the next (facts.mjs).
  // rewarm: puts the saved reading of the instructions back in the model's
  // memory (the app and `coding -p` pass it), so a conversation that starts
  // over from its notes does not read the instructions again.
  constructor({ url, model, cwd, system, thinking = true, effort, ctx = 32768, mode = 'ask', ask, waitForServer, verify = true, flows = true, maxTries = 8, testTimeoutMs = 120_000, checkIns = CHECK_INS, confirmPlan = true, slots, trimAt = TRIM_AT, fullAt = FULL, maxSteps = MAX_STEPS, bash = null, whenFull = process.env.AGENTIC_WHEN_FULL === 'trim' ? 'trim' : 'notes', rewarm, memory = null, ranker = null, helpers = null, embedder = null, indexDir, search = null, reranker = null, permissions = null, rewind = null, design, thinkBudgetSecs = budgetFromEnv(), way = 'app', hooks = null, web = null, subagents = true, home = homedir(), openPage = null, pageAsk = false, instructions = null, keepProgress = false, testsFirst = true, mcp = null, userHooks = null, steering = null, waiting = null, lean = false }) {
    super();
    // Who decides (way.mjs): 'app' as before, or 'model'; and the app's checks switched on as
    // hooks for when the model decides (on App they all run, as they always have).
    // The lean harness (way.mjs leanFrom): the model decides, and none of the app's checks run. LEAN_AUTO: on
    // for a Claude model, off for any other, looked at again at each message (leanNow). wayChosen: /effort's
    // Who decides, which comes back when lean goes off.
    this.leanAuto = lean === LEAN_AUTO;
    this.lean = this.leanAuto ? leanForModel(model) : Boolean(lean);
    this.wayChosen = wayOf(way);
    this.way = this.lean ? 'model' : this.wayChosen;
    this.hooks = hooksOn(hooks ?? []);
    // /web: { search: 'off' | 'brave' | 'tavily', fetch, claude } (null: no web tools, as in a practice run).
    this.web = web;
    // The sub agents switch (4 Dec 2026, the owner: "a toggle … named "sub agents" so when we toggle it on or off, hearth knows
    // to use sub agents to help with the work or not"): settings.json "subagents", flipped by the pill beside the mode, the
    // /settings row or /subagents on|off, and read at each step (agentsOn); the tool list follows it only at a new
    // conversation (agentsOffered), so a flip never sends hearth back to read the whole conversation again.
    this.subagents = subagents !== false;
    // /mcp: the hub of the user's MCP servers (tools/mcp.mjs), or null (a practice run, a test): no MCP tools.
    this.mcp = mcp;
    Object.assign(this, { url, model, cwd, thinking, effort: effort ?? model?.thinkingEffort, ctx, mode, ask, waitForServer, verify, flows, maxTries, testTimeoutMs, checkIns, confirmPlan, trimAt, fullAt, maxSteps, bash, whenFull, rewarm, permissions, thinkBudgetSecs });
    // The small model that ranks files by meaning (rank.mjs): the memory's,
    // or one given on its own (the practice bench runs without the memory).
    this.ranker = ranker;
    // The memory (facts.mjs, recall.mjs): { embedder, home }. Without it
    // nothing is brought back and nothing is learned (tests, practice runs).
    this.memory = memory || null;
    // The context helpers (helpers.mjs): none unless given; the app and
    // `coding -p` pass them (/helpers, AGENTIC_HELPERS). Given, they also
    // switch Read first (prefetchRanked): 1 the files a request names, 3 the
    // files closest by meaning. Not given (tests, other callers), Read first
    // works as it always has.
    this.helpersGiven = helpers != null;
    this.helpers = helpers == null ? new Set() : helpersOn(helpers);
    // The small model that compares meanings: the memory's, shared with the
    // file ranking and the code search.
    this.embedder = embedder ?? memory?.embedder ?? ranker ?? null;
    this.codeIndex = null;
    this.indexDir = indexDir; // where the code search keeps its index (tests: a throwaway folder)
    // /effort's Search rows (search.mjs): Retriever 'meaning' or 'hybrid', and
    // the reranker when it is on (models/runtime/rerank.mjs). Neither given,
    // every search chooses by meaning alone, as it always has.
    this.search = { retriever: 'meaning', ...(search ?? {}) };
    this.reranker = reranker;
    // /rewind (app/rewind.mjs): copies of the project around each message and command.
    this.rewind = rewind;
    // The home folder its Desktop is in (a test gives a folder of its own),
    // and the screen's way to open a finished page in the browser: given by
    // the app only, so coding -p and the tests never open or offer anything
    // (deliverDesktop).
    this.home = home;
    this.openPage = openPage;
    // A loop's run (/loop): changes that leave fewer tests failing, and none newly failing, stay (putBackWhy).
    this.keepProgress = Boolean(keepProgress);
    // A loop's run whose last run ran the tests: the tests helper does not run them first (agent-read.mjs).
    this.testsFirst = testsFirst !== false;
    // steering() → the notes typed to a loop's run while it works (loop-run.mjs): each goes on the end of
    // the next step's result, so it is read now rather than when the turn ends ('steered' says so).
    this.steering = steering;
    // waiting() → a message of yours is waiting for steering (the window's: app-keys.mjs). While one is,
    // a wait the model chose (a Bash that starts with sleep, Jobs with wait) ends early, and heard()
    // ends the one running, so "eta?" is answered in seconds, not after a 10-minute sleep (9 Oct 2026:
    // three of six Esc presses that week were only to ask how much longer).
    this.waiting = waiting;
    this.heardCtl = null;
    // Someone is at the screen to look at a saved page (askPage): the app says so; coding -p,
    // the benches and the tests check pages by themselves, as before.
    this.pageAsk = pageAsk;
    // The design examples and the layout check (design.mjs): settings.json's
    // "design" as saved; AGENTIC_DESIGN, AGENTIC_DESIGN_SETS and AGENTIC_LAYOUT win over it.
    this.designSaved = design ?? {};
    this.lessons = []; // what happened in each turn, for the next save (lessons.mjs)
    // When Agentic Coder started the server itself it has two slots: the
    // conversation stays in 0, side requests (sorting, tries) use 1.
    this.slots = slots ?? null;
    // How this project runs its tests; used to check a change before calling it done.
    this.testCmd = verify ? testCommand(cwd) : null;
    this.messages = [{ role: 'system', content: leanPrompt(wayPrompt(system, this.way), this.lean) }];
    this.conversation = newConversation(); // its own first line on an Ollama service (client.mjs ownStart)
    this.workingInstructions = withModelNotes(readInstructions().sections, model?.ownNotes);
    // A model with its own instructions (/tune) has them in the prompt it starts on, not as news at its first message.
    if (model?.ownNotes) this.messages[0].content = replaceInstructionBlock(this.messages[0].content, this.workingInstructions);
    // The instructions set (prompt-files.mjs): a prompt built for the other set than this
    // model's (the app and coding -p build the local one) is built again here, once. A helper
    // gets its parent's row, so the prompt it was given (the parent's set) is kept.
    this.instructionsSet = instructions ?? null;
    this.rulesSetUsed = promptSetOf(system);
    this.promptStampUsed = this.rulesSetUsed === this.rulesSet() ? this.promptStamp() : null;
    if (this.promptStampUsed === null && typeof system === 'string') this.refreshNotes();
    this.allowedPrefixes = new Set();
    this.readFiles = new SeenFiles(); // files read (or written) in this conversation
    // Background commands (Bash with background: true): each one's end is news for the model (jobEnded).
    this.jobs = new Jobs({ onEnd: (job) => this.jobEnded(job) });
    this.jobNews = []; // jobs that ended by themselves, not yet told
    // Your own hooks (user-hooks.mjs UserHooks): commands of yours at seven moments, beside the app's checks.
    this.userHooks = userHooks;
    this.sessionContext = null; // what a SessionStart hook printed, for the next message
    this.todos = null;
    this.ctxUsed = tokensOf(this.messages[0].content) + 1200; // system + tool definitions, until the server reports
    this.busy = false;
    this.sending = false;
    this.stats = { tps: null, pps: null, outTokens: 0, requests: 0 };
  }

  // Which set (prompt-files.mjs rulesSetOf): null follows settings.json "instructions" (auto by
  // default: the remote set for a model on another machine). Read before each message, so a switch
  // of model or of the saved choice applies then. A helper is handed its parent's set.
  instructionsSet = null;
  rulesSet() { return rulesSetOf(this.instructionsSet, this.model); }
  // The memory goes with the rules when it is on, as it did when the conversation started
  // (App.jsx, headless.mjs): a practice run without it never reads the user's own.
  notesFrom() { return { memory: Boolean(this.memory), home: this.memory?.home }; }
  // The prompt of this way: the model's own tool lines when it decides (way.mjs wayPrompt).
  setSystem(system) { this.messages[0] = { role: 'system', content: leanPrompt(wayPrompt(system, this.way), this.lean) }; }
  // The tools the model is offered: the app's eight, and its own five when it decides.
  // On hearth the list is taken once a conversation and then sent the same, letter for letter (3 Dec 2026, the owner:
  // "the agentic coder is waiting too long"). hearth's models write the tools at the very top of the prompt, so any
  // change to them (the Screen tool coming and going with the model's vision, the App tool with the mode, a helper's
  // file, hearth's sizes in the Agent tool) had the server read the whole conversation again: 3-5 minutes for 50k
  // tokens on Poseidon's seats, where a step that kept its place read in 1-5 s. There every tool is offered from the first
  // step (tool-groups.mjs onDemandOf); a change you make in /mcp, or a group added with "toolsOnDemand": "on", still
  // changes it, once. A tool kept in the list is still judged when it runs (permissions.mjs: the App tool out of Bypass
  // is refused there).
  tools() {
    if (!this.toolsHeld()) return this.toolsNow();
    const key = [this.conversation, this.url, this.toolsJoined.join(','), this.mcpFrozen?.stamp ?? ''].join('\u0000');
    if (this.toolsKept?.key !== key) this.toolsKept = { key, list: this.toolsNow() };
    return this.toolsKept.list;
  }
  toolsKept = null;
  toolsHeld() { return !this.isHelper && !this.toolFilter && Boolean(endpointOf(this.url)?.hearth); }
  toolsNow() {
    const own = this.ownTools();
    // Tools on demand (tool-groups.mjs): the start set, MoreTools, and the groups added so far.
    if (this.onDemand()) {
      const servers = this.toolsJoined.filter((id) => id.startsWith(MCP_GROUP)).map((id) => id.slice(MCP_GROUP.length));
      return onDemandTools(own, this.mcpDefsOf(servers), this.toolsJoined, this.toolGroups(own));
    }
    // The tools of the user's MCP servers go last, in one order, so the list above them never moves.
    const mcp = this.mcpDefs();
    return mcp.length ? [...own, ...mcp] : own;
  }
  // The app's own tools this agent would offer, all of them (on demand or not).
  ownTools() {
    const agents = this.agentsOffered();
    // On hearth with its small sizes: the Agent tool names hearth 3.0's three helpers (tools-defs.mjs agentToolDef).
    const all = toolSchemas(this.way, this.webTools(), { agents, screen: this.screenOn(), helpers: agents ? this.helperAgents() : [], self: this.ownOn() && !this.isHelper, sizes: agents && Boolean(this.hearthUse('lookup')) });
    // CodeSearch only when it can run (4 Oct 2026: qwen3-coder-next called it twice, was told twice
    // "the code search is off here", and those two errors helped stop it at five in a row).
    // The same for the four never called in 40 runs on a service (5 Oct 2026): Map not in the home
    // folder, Rename and TestFirst in a folder of code, Remember with a memory. The folder is looked at
    // once a conversation, so the list does not move under it; a call to one left out still runs.
    const here = this.toolPlace?.cwd === this.cwd ? this.toolPlace : (this.toolPlace = { cwd: this.cwd, home: isHomeFolder(this.cwd), code: isCodeProject(this.cwd), notebooks: !isHomeFolder(this.cwd) && hasNotebook(this.cwd), chrome: Boolean(findChrome()), db: !isHomeFolder(this.cwd) && hasDatabase(this.cwd) });
    const off = new Set([
      // NotebookEdit where there is a notebook (a .ipynb in the folder or the one below it).
      ...(here.notebooks ? [] : ['NotebookEdit']),
      // LSP in a folder of code; Browser where there is a Chrome; Database in a folder of code or one with a database file.
      ...(here.code ? [] : ['LSP']),
      ...(here.chrome ? [] : ['Browser']),
      ...(here.code || here.db ? [] : ['Database']),
      ...(this.codeSearchOff() ? ['CodeSearch'] : []),
      ...(here.home ? ['Map'] : []),
      ...(here.code ? [] : ['Rename', 'TestFirst']),
      ...(this.memory ? [] : ['Remember']),
      // The ones switched off for this model (its own settings: the hub's Bonsai tab).
      ...(this.model?.toolsOff ?? []),
    ]);
    const can = (t) => !off.has(t.function.name);
    const list = (this.toolFilter ? all.filter((t) => this.toolFilter.has(t.function.name)) : all).filter(can);
    // On hearth, Write adds a big file in parts (tools-defs.mjs HEARTH_WRITE_DEF); every other service's list is as it was.
    return endpointOf(this.url)?.hearth ? list.map((t) => (t.function.name === 'Write' ? { type: 'function', function: HEARTH_WRITE_DEF } : t)) : list;
  }
  // ---- Tools on demand (tool-groups.mjs) ----
  // "toolsOnDemand" (settings.json, set by the app): "auto", "on" or "off"; null (a test, a practice
  // run, a helper's own list) is off. Looked at each request, so a change counts at the next step.
  toolsOnDemand = null;
  toolsJoined = []; // the groups added in this conversation, in the order they joined
  onDemand() { return !this.isHelper && !this.toolFilter && onDemandOf(this.toolsOnDemand, endpointOf(this.url)); }
  // The groups there are: the app's that hold a tool it would offer, then each MCP server on.
  toolGroups(own) { return groupsOffered((own ?? this.ownTools()).map((t) => t.function.name), this.mcpEntries()); }
  joinTools(id) {
    if (!id || this.toolsJoined.includes(id)) return false;
    this.toolsJoined = [...this.toolsJoined, id];
    this.emit('note', { text: `Tools added: ${id}, for the rest of this conversation.`, tone: 'dim', fold: true });
    return true;
  }
  // A tool of a group not added yet, called by name: its group joins (a tool this agent would not offer, never).
  joinGroupOf(name) {
    const id = groupOfTool(name, this.mcpEntries());
    if (!id || this.toolsJoined.includes(id)) return;
    if (this.toolGroups().some((g) => g.id === id && g.tools.includes(name))) this.joinTools(id);
  }
  runMoreTools(call) {
    let args = {};
    try { args = JSON.parse(call.args || '{}'); } catch { /* said as no group */ }
    const groups = this.toolGroups();
    const out = moreToolsAnswer(args, groups, this.toolsJoined);
    if (out.joined) this.joinTools(out.joined);
    this.emit('tool', { id: call.id, name: call.name, label: 'More tools', arg: String(args.group ?? ''), view: out.error ? { kind: 'error', message: out.text } : { kind: 'answer', question: 'More tools', text: out.text }, error: Boolean(out.error) });
    return { text: out.text, ...(out.error ? { error: true } : {}) };
  }
  // ---- MCP tools (agent/mcp.mjs; the servers themselves: tools/mcp.mjs) ----
  // A conversation's MCP tools are taken once, before its first message, and kept until the next
  // conversation: a server that changes its tools, or one that connects late, would otherwise
  // change the top of the prompt, and a model on a service would read the whole conversation
  // again (15.7 s for 15.6k tokens, measured 3 Oct 2026). What you change yourself in /mcp
  // (mcpStale) is taken at your next message, with a line saying so.
  mcpFrozen = null;
  mcpStale = false;
  mcpPrints = new Map(); // "don't ask again this session": tool id → the fingerprint it was given for
  // The Agent tool (a helper, tools.mjs AGENT_TOOL_DEF): when the model decides, on the Claude
  // API, and on the remote set once you have a helper agent file (prompt-files.mjs ownDir);
  // never inside a helper. agentsOffered: in the tool list. The sub agents switch is read once a conversation for
  // that (subagentsAtStart), and on hearth with its sizes the tool is always in the list: a list that moved mid-way
  // would be the whole conversation read again there (2-4 min), and a switch turned on mid-way works at the next step.
  // agentsOn: offered AND the switch on now; what the app does with helpers follows it (handFirst, sendHelpersFirst, the note).
  agentsOffered() { return !this.isHelper && (this.subagentsAtStart() || Boolean(this.hearthUse('lookup'))) && (this.way === 'model' || endpointOf(this.url)?.kind === 'claude' || this.helperAgents().length > 0 || this.helpersElsewhere()); }
  agentsOn() { return this.agentsOffered() && this.subagents !== false; }
  // The instructions' line about helpers on another model: only with the Agent tool in the list (agentsOffered), so a
  // conversation started with sub agents off away from hearth has neither, and the line never disagrees with the tools.
  helperLineNow() { return this.agentsOffered() && this.helpersElsewhere(); }
  subagentsAtStart() {
    if (this.subagentsAt?.conv !== this.conversation) this.subagentsAt = { conv: this.conversation, on: this.subagents !== false };
    return this.subagentsAt.on;
  }
  // Helpers on another model (28 Oct 2026, the owner: "so bonsai 9b can use bonsai 2b or 4b as sub agents"): when your
  // profiles send the helpers it starts (/profiles, Helpers it starts) to a model other than the conversation's, any
  // model is offered the Agent tool, the ones the app steers (the local set, App) too, and a helper runs there
  // (followProfile, ai 'helpers'). Looked at once a conversation, so the tools and the prompt stay as they are.
  helpersElsewhere() {
    if (this.isHelper || (!this.router?.active?.() && !this.hearthUse('helpers'))) return false;
    if (this.helpersAway?.conv === this.conversation) return this.helpersAway.on;
    let call = null;
    try { call = this.router?.active?.() ? this.router.helper('helpers', { url: this.url, model: this.modelName() }) ?? null : null; } catch {}
    // On hearth its own small models, unless a profile sends the helpers to hearth by name (hearthUse).
    call = this.onHearth(call) ?? call;
    this.helpersAway = { conv: this.conversation, on: Boolean(call), model: call?.model ?? null };
    return this.helpersAway.on;
  }
  // Your helper agents (prompt-files.mjs readHelperAgents): read from their folder each time, so a
  // new file is offered at the next step. None inside a helper, none on the local set.
  helperAgents() { return this.isHelper ? [] : readHelperAgents(this.rulesSetUsed ?? this.rulesSet(), { cwd: this.cwd }); }
  // Self (permissions.mjs isSelf, the owner's pick 8 Oct 2026): Bypass permissions on the Claude API.
  // The app works on itself: its own settings, rules, hooks and memory may change (a copy kept first,
  // self.mjs), git push and stopping its own processes run, and the App tool is offered (runs a slash
  // command, a setting, a restart on new code; not inside a helper). A local model never gets it.
  selfOn() { return isSelf(this.mode, endpointOf(this.url)?.kind); }
  // Its own files and the App tool, open (permissions.mjs isOwnOpen; the owner's pick, 25 Nov 2026): as Self, and in
  // Bypass permissions on hearth too. There a push still asks, what already runs is still never stopped, and the own
  // files that could lift those limits stay shut (OWN_LOCKED: hooks, permission rules, MCP servers).
  ownOn() { return this.selfOn() || isOwnOpen(this.mode, endpointOf(this.url)); }
  // Working alone (agent-checks.mjs answerAlone): in Bypass permissions on hearth the model answers its own Ask.
  // "alone": false in settings.json, or AGENTIC_ALONE=off, puts every question to you again; a helper never asks.
  aloneOn() { return this.mode === 'bypass' && Boolean(endpointOf(this.url)?.hearth) && this.alone !== false && process.env.AGENTIC_ALONE !== 'off'; }
  // The Screen tool (tools/screen.mjs): on a Mac, for a model that can look at pictures now or
  // once its vision is turned on (visionOn); "screen": false in settings.json leaves it out.
  // mayLook: the app says whether this model can turn its vision on (App.jsx).
  // AGENTIC_SCREEN=off: never offered (the web's runs: a person on another computer must not see this Mac's screen).
  screenOn() { return process.platform === 'darwin' && this.screen !== false && process.env.AGENTIC_SCREEN !== 'off' && !this.isHelper && Boolean(this.canSee || this.mayLook?.()); }
  // The web tools on offer (/web): WebSearch with a search service, WebFetch with reading pages.
  // On the Claude API both are Anthropic's own (claude.mjs), unless /web's Claude row is off.
  webTools() {
    const w = this.web;
    if (!w) return null;
    if (endpointOf(this.url)?.kind === 'claude') return w.claude === false ? null : { search: 'claude', fetch: true };
    return { search: w.search && w.search !== 'off' ? w.search : null, fetch: w.fetch !== false };
  }
  // Whether one of the app's checks runs (way.mjs HOOKS): always on App, when switched on on Model.
  // On the lean harness (way.mjs) none runs.
  hook(id) { return this.lean ? false : OPT_IN_HOOKS.has(id) ? this.hooks.has(id) : this.way !== 'model' || this.hooks.has(id); }
  // /subagents (helper-models.mjs): the helper model for a job on an Ollama service, as
  // the endpoint override a call takes, or undefined (the job is off, its model is the
  // main one, or this is not an Ollama service). helperJobs is set by the app.
  // A helper's call: by its profile once profiles are saved (profile-router.mjs: on any server), else the
  // /subagents job on the same Ollama service. undefined: the conversation's own model does it.
  helperUse(id) {
    if (this.isHelper) return undefined;
    if (this.router?.active()) return this.onHearth(this.profileUse(id), id) ?? this.profileUse(id);
    return this.onHearth(undefined, id) ?? (endpointOf(this.url)?.ollama ? useOf(this.helperJobs?.[id], id) : undefined);
  }
  // hearth (20 Nov 2026, the owner: "ensure that 2b,4b, 9b and 27b are all used, based on avaiblilty"; their picks: side
  // jobs on the 2b, the second opinion on the 9b, helpers on the 4b): on hearth, with a door that lists its sizes, a job
  // in HEARTH_JOBS goes to its size there (the door's list takes whichever is free, client.mjs), unless its profile sends
  // it to hearth already (a size picked in /profiles). A profile pointing elsewhere (another service, this Mac) is left
  // aside while the conversation is on hearth: those had not answered, so every such job ran on the 27b in its steps' place.
  // A model named with its server (hearth@poseidon, 21 Nov 2026, the hearth fit audit): the run is held on that server, so
  // every job stays on that model there, a side job each (use.side): the sizes' lists end in plain "hearth", and the
  // small sizes live on other servers (hearth Lite's 9b answers customers on one of them), so a held run's side jobs
  // and its second opinion had left the server it named.
  hearthUse(id) {
    const ep = endpointOf(this.url);
    const size = ep?.hearth && ep.hearthSizes?.length ? HEARTH_JOBS[id] : null;
    if (!size) return undefined;
    const held = String(ep.model ?? '').includes('@');
    return { url: this.url, model: held ? ep.model : size, thinks: true, tools: true, family: '', ...(held ? { side: true } : {}) };
  }
  // A job's call on hearth: the profile's when it is on hearth too, else hearth's own size; undefined off hearth.
  onHearth(call, id = 'helpers') {
    const own = this.hearthUse(id);
    if (!own) return undefined;
    return call && endpointOf(call.url) === endpointOf(this.url) ? call : own;
  }
  profileUse(ai) { return this.router?.active() ? this.router.helper(ai, { url: this.url, model: this.modelName() }) : undefined; }
  sideUse() { return this.helperUse('side'); }
  // /btw has a row of its own in /profiles; without profiles it is a side job, as before.
  btwUse() { return this.hearthUse('btw') ? this.helperUse('btw') : this.router?.active() ? this.profileUse('btw') : this.sideUse(); }
  // The model's name as its server knows it (a model on this Mac: its id).
  modelName() { return this.model?.remote?.model ?? this.model?.id ?? null; }
  // /effort's Who decides row: the next message goes the new way. The prompt and the tools
  // change with it, so the next reply reads the instructions again (the app warms them up).
  setWay(way, hooks) {
    // Lean is the model deciding: while it is on, Who decides stays Model (/hooks full ends it); the way
    // chosen here is kept for when it goes off (leanNow).
    this.wayChosen = wayOf(way);
    const next = this.lean ? 'model' : this.wayChosen;
    if (hooks !== undefined) this.hooks = hooksOn(hooks ?? []);
    if (next === this.way) return false;
    const before = tokensOf(this.messages[0].content);
    this.way = next;
    this.messages[0] = { role: 'system', content: wayPrompt(this.messages[0].content, next) };
    this.ctxUsed += tokensOf(this.messages[0].content) - before;
    this.emit('way', next);
    return true;
  }
  // The lean harness on or off (/hooks lean · /hooks full): from the next message. On, Who decides is Model.
  setLean(on) {
    const next = Boolean(on);
    if (next === this.lean) return false;
    this.lean = next;
    if (next && this.way !== 'model') { const chosen = this.wayChosen; this.setWay('model'); this.wayChosen = chosen; }
    const before = tokensOf(this.messages[0].content);
    this.messages[0] = { role: 'system', content: leanPrompt(this.messages[0].content, next) };
    this.ctxUsed += tokensOf(this.messages[0].content) - before;
    this.emit('lean', next);
    return true;
  }  // With nothing chosen (LEAN_AUTO), lean follows the model at each message: on for a Claude model, off for
  // any other (way.mjs leanForModel). A note says so when it comes on.
  // Off again, Who decides goes back to what /effort chose (the app's /hooks full does the same).
  leanNow() {
    if (!this.leanAuto || !this.setLean(leanForModel(this.model))) return;
    if (this.lean) this.emit('note', { text: LEAN_AUTO_NOTE, tone: 'dim' });
    else this.setWay(this.wayChosen);
  }

  // /effort's Rules room and Up-front reading: 0 = auto, a share of the context (room.mjs).
  // /effort's Look first (look.mjs): 'auto' follows Effort, 'off', or a number of seconds. The app
  // and coding -p set it from /effort (auto by default); a bare Agent (tests, the practice runs) does not look first.
  look = 'off';
  // /remote's Clean up at (settings.json "remoteCleanAt", 4 Oct 2026): on a model on another machine the
  // memory is cleaned up (notes, then a fresh start from them) as if it held only this many tokens. The
  // model keeps its whole memory, so one big file still fits. 0: its whole memory, as before.
  workRoom = 0;
  // On hearth with no Clean up at of yours: HEARTH_CLEAN_AT (21 Nov 2026, the hearth fit audit). hearth's door refuses a
  // job whose prompt and 4,096 tokens of reply pass 131,072 by its own count (characters a token, often more than the
  // model's), and gives the room for a whole reply (16,384) only below that; the cleanup started at 95% of 131,072 by ours,
  // so a long run met the door's 413 first (Cline on Neptune did, twice that morning).
  get cleanCap() {
    const room = this.workRoom > 0 ? this.workRoom : endpointOf(this.url)?.hearth ? HEARTH_CLEAN_AT : 0;
    return room > 0 && this.model?.remote ? Math.min(this.ctx, room) : this.ctx;
  }
  get lookSecsNow() { return this.lean ? 0 : lookSecs(this.look, { thinking: this.thinking, effort: this.effort }); }
  rulesRoom = 0;
  upFront = 0;
  get notesRoomNow() { return this.rulesRoom || notesRoom(this.ctx); }
  get upFrontNow() { return this.upFront || upFrontFor(this.ctx); }
  // The rules or the context changed what the room comes to: the rules are read again once, before the next message.
  // So is the set (/effort's Instructions row, or a model on another machine now): said in a note.
  syncRules() {
    if (this.rulesSetUsed !== undefined && this.rulesSetUsed !== this.rulesSet()) {
      this.refreshNotes();
      this.emit('note', { text: this.setNote(), tone: 'dim' });
      return;
    }
    if (this.notesRoomUsed === undefined || this.notesRoomUsed === this.notesRoomNow) return;
    this.refreshNotes();
  }
  setNote() {
    return this.rulesSetUsed === 'remote' ? 'Remote instructions (terminal/rules/remote): HARNESS.md, TOOLS.md, the guides and the skills, for a model on another machine.' : 'Local instructions (terminal/rules), as on this Mac.';
  }
  // The rules changed (/rules): the next message reads them. The instructions
  // are read again once, as after a move to another folder.
  refreshNotes() {
    const before = tokensOf(this.messages[0].content);
    this.notesRoomUsed = this.notesRoomNow;
    this.promptStampUsed = this.promptStamp();
    this.rulesSetUsed = this.rulesSet();
    this.helperLineUsed = this.helperLineNow();
    this.setSystem(systemPrompt({ cwd: this.cwd, notes: projectNotes(this.cwd, this.notesRoomUsed, this.notesFrom()).text, git: gitSummary(this.cwd), instructions: this.workingInstructions, set: this.rulesSetUsed, agents: this.agentsOffered(), helperLine: this.helperLineUsed, mcp: (this.mcpInPrompt = this.mcpPrompt()), web: Boolean(this.webTools()?.fetch), here: Boolean(this.model?.remote?.here) }));
    this.ctxUsed += tokensOf(this.messages[0].content) - before;
  }
  // The prompt files as they are now: the rules files (AGENTS.md or CLAUDE.md, whole, without
  // the memory), TOOLS.md's Tool use lines and SKILLS.md's list (prompt-files.mjs). A change to
  // any of them, saved in the hub or anywhere else, is read before the next message. With them
  // the set this model gets, and on the remote set HARNESS.md and the guides' list.
  promptStamp() {
    try {
      const set = this.rulesSet();
      const agents = this.agentsOffered();
      const mcp = this.mcpInPrompt ?? '';
      const remote = set === 'remote' ? `${JSON.stringify(harnessOf())}\u0000${guidesList(readGuides(set, { agents, mcp: Boolean(mcp) }), { path: guidePath(this.cwd) })}` : '';
      return `${set}\u0000${set === 'remote' ? `${agents}${this.model?.remote?.here ? ' here' : ''}` : ''}\u0000${projectNotes(this.cwd, Infinity, { memory: false }).text}\u0000${toolUseFor(set, undefined, { mcp, web: Boolean(this.webTools()?.fetch) })}\u0000${skillsList(readSkills(undefined, set), { path: skillPath(this.cwd) })}\u0000${remote}`;
    } catch { return null; }
  }
  promptFilesChanged() {
    const now = this.promptStamp();
    if (now === null || now === this.promptStampUsed) return false;
    this.promptStampUsed = now;
    return true;
  }
  // Work in another folder from now on: its tests, its AGENTS.md, and the fence
  // around commands, which is always the folder Agentic Coder works in.
  moveTo(dir) {
    const before = tokensOf(this.messages[0].content);
    this.cwd = dir;
    this.rewind?.moved(dir);
    this.userHooks?.moveTo(dir);
    this.testCmd = this.verify ? testCommand(dir) : null;
    this.notesRoomUsed = this.notesRoomNow;
    this.rulesSetUsed = this.rulesSet();
    this.setSystem(systemPrompt({ cwd: dir, notes: projectNotes(dir, this.notesRoomUsed, this.notesFrom()).text, git: gitSummary(dir), instructions: this.workingInstructions, set: this.rulesSetUsed, agents: this.agentsOffered(), mcp: (this.mcpInPrompt = this.mcpPrompt()), web: Boolean(this.webTools()?.fetch), here: Boolean(this.model?.remote?.here) }));
    this.ctxUsed += tokensOf(this.messages[0].content) - before;
    this.promptStampUsed = this.promptStamp();
    this.readFiles = new SeenFiles();
    this.mapGiven = false;
    this.lastRoute = null;
    this.codeIndex = null;
    this.emit('cwd', { cwd: dir });
  }
  setMode(mode) { this.mode = mode; this.emit('mode', mode); }
  // What you saved with /permissions for the folder Agentic Coder works in now:
  // { allow, never, protect }. `permissions` is a function of the folder (the app
  // and `coding -p` give one), so a move to another project switches the lists;
  // read at every call, so a rule saved in another window counts at once.
  savedRules() { return (typeof this.permissions === 'function' ? this.permissions(this.cwd) : this.permissions) ?? null; }
  reset(system) { for (const j of this.jobs.all) j.orphan = true; this.jobNews = []; this.conversation = newConversation(); this.messages = [{ role: 'system', content: system ?? this.messages[0].content }]; this.todos = null; this.readFiles = new SeenFiles(); this.mapGiven = false; this.keptWrite = null; this.desktopAsked = false; this.desktopMade = null; this.mcpFrozen = null; this.mcpPlans = null; this.toolPlace = null; this.toolsJoined = []; this.timedTo = 0; this.cardsGiven = new Set(); this.task = null; this.ctxUsed = tokensOf(this.messages[0].content) + 1200; }
  // A new conversation (/clear) starts in the folder Agentic Coder was started
  // in: a yes to "Work in <project>?" lasts for its conversation only, and each
  // project can be offered again. True when it moved back.
  startOver(home) {
    this.reset();
    this.offered = null;
    if (!home || home === this.cwd) return false;
    this.moveTo(home);
    return true;
  }

  // A tool result's room: 15% of the context, at most RESULT_MAX characters. At a service's 262k
  // context one Read of a report page brought 142,000 characters (4 Oct 2026), and every step after was slow.
  get maxResultChars() { return Math.min(RESULT_MAX, Math.max(4000, Math.floor(this.ctx * 0.15 * 3.6))); }

  // What the focused paths (src/flows) need from the agent.
  flowContext(signal) {
    const agent = this;
    let seq = 0;
    const tool = (label, arg, view, error) => {
      if (!error && (label === 'Update' || label === 'Write' || label === 'Create') && arg) this.happened?.files.add(String(arg));
      // A test run a path made: if this message goes on step by step, the
      // tests helper hands its result over instead of running them again.
      if (label === 'Bash' && view?.kind === 'bash' && this.happened) this.happened.testRun = { cmd: String(arg), out: (view.lines ?? []).join('\n'), code: view.code, secs: (view.ms ?? 0) / 1000 };
      // A run of the tests says so, with whether they failed (a loop's run reads it: loop-run.mjs).
      const run = label === 'Bash' && view?.kind === 'bash' ? testRunOf(arg, { testCmd: this.testCmd }) : null;
      const tests = run ? { failed: testsFailed((view.lines ?? []).join('\n'), view.code ?? (error ? 1 : 0), run) } : null;
      this.emit('tool', { id: `flow_${++seq}`, name: label, label, arg, view, error, ...(tests ? { tests } : {}) });
    };
    return {
      // The facts brought back for this request (recall.mjs), for the paths' own prompts.
      instructions: focusedInstructions(this.messages[0].content),
      memory: this.happened?.notes ?? '',
      // The helpers on (helpers.mjs), for the paths that use one.
      helpers: this.helpers,
      url: this.url, model: this.model, slot: this.slots?.side, sideSlots: this.slots?.sides ?? (this.slots?.side !== undefined ? [this.slots.side] : []), cwd: this.cwd, testCmd: this.testCmd ?? testCommand(this.cwd), testTimeoutMs: this.testTimeoutMs, signal, maxTries: this.maxTries,
      // A loop's run: notes typed while a path works go with its next try (flows/tries.mjs), and stay with the ones after.
      steering: this.steering ? () => this.steering() : null, notes: [],
      // Code and tests are written at the chat's thinking level (Off by default), read at each
      // call: past half the request's time it is off (steppedDown).
      get thinking() { return agent.thinking && !agent.steppedDown(); },
      effort: this.effort,
      // The memory's small model, which also ranks files by meaning (rank.mjs).
      embedder: this.searchEmbedder ?? this.ranker ?? this.memory?.embedder ?? null,
      emit: (name, ev) => {
        if (name === 'route') { this.lastRoute = ev; this.sorted(ev.kind, { shortcut: true }); }
        if (name === 'tries-done') this.happened?.tries.push({ label: ev.label, marks: (ev.marks ?? []).join(''), summary: ev.summary, failed: Boolean(ev.failed) });
        this.emit(name, ev);
      },
      ask: (req) => this.ask(req),
      confirm: (plan) => (this.confirmPlan && this.mode !== 'bypass' && this.mode !== DONT_ASK ? this.confirm(plan, signal) : { ok: true }),
      // The focused paths know two ways (flows/apply.mjs): edits asked about, or on auto-accept.
      // Auto, Bypass and Don't ask let edits inside the project through, as Accept edits does.
      mode: () => (this.mode === 'auto' || this.mode === 'bypass' || this.mode === DONT_ASK ? 'edits' : this.mode),
      setMode: (m) => this.setMode(m),
      // A protected file always asks (permissions.mjs), even on auto-accept; in Bypass only the
      // app's own settings still do (the tool loop refuses those; here the path asks).
      protectedBy: (rel) => { const at = resolvePath(this.cwd, rel); return this.selfOn() ? selfLockedBy([rel, at.realRel]) : this.ownOn() ? ownLockedBy([rel, at.realRel]) : this.mode === 'bypass' ? ownBy([rel, at.realRel]) : protectedBy([rel, at.realRel], this.savedRules()?.protect); },
      tool,
      note: (text, tone = 'dim') => this.emit('note', { text, tone }),
      // What a path found before handing over to the step-by-step way: a check
      // to run after the change, and a note that goes with the request.
      carry: (found) => { this.carried = found; },
      plan: (steps) => {
        const items = steps.map((text) => ({ text, status: 'pending' }));
        tool('Plan', '', { kind: 'todos', items: items.map((i) => ({ ...i })) });
        return {
          step: (i) => { items.forEach((it, k) => { it.status = k < i ? 'done' : k === i ? 'in_progress' : 'pending'; }); this.emit('flow-step', { index: i, count: items.length, text: items[i].text }); },
          done: () => { items.forEach((it) => { it.status = 'done'; }); this.emit('flow-step', null); },
        };
      },
      runReal: async (cmd) => {
        const r = await runCommand(cmd, { cwd: this.cwd, maxLines: 80, signal });
        const res = readResults(r.lines.join('\n'), r.code);
        tool('Bash', cmd, { kind: 'bash', code: r.code, lines: r.lines, ms: r.ms }, !res.ok);
        return res;
      },
      // One short sentence on what a change does, for the summary.
      describe: async (rel, before, after) => {
        try {
          // Only the lines that really differ: a change in two places is not a rewrite.
          const d = changedLines(before, after).map((l) => `${l.type}${l.text}`).join('\n').slice(0, 3000);
          const r = await complete({ what: 'describing a change', url: this.url, model: this.model, slot: this.slots?.side, signal, temperature: 0.2, maxTokens: 70, system: 'You describe code changes in one short plain sentence.', user: `The change to ${rel}:\n${d}\n\nIn one short sentence, what does this change do?` });
          const one = r.text.trim().split('\n')[0].replace(/^["']|["']$/g, '');
          return one ? `${one.replace(/\.?$/, '.')} ` : '';
        } catch { return ''; }
      },
    };
  }

  // One user message → as many model turns and tools as it takes. Around the
  // work itself, the memory: a message that corrects Agentic Coder counts against
  // the facts the last turn used, and when the turn ends what happened is
  // written down, for the facts' trust and for the next save.
  // shown: the message as you typed it (what /rewind lists and puts back).
  // images: pictures you attached ([{ path, mime, data, w, h }]), carried beside the text (images.mjs).
  // fromServer: the message is an MCP server's own prompt (/server:prompt): no MCP note goes with it.
  // wake: the app's own message for a background job that ended after the reply (jobWake): it carries
  // on the last turn, so nothing sorts it or reads ahead for it, as when the model decides.
  // A message sent while the one before is still finishing (its reply on the screen, /rewind's copy of the folder
  // and the memory's note of it still to come) waits for that. Overlapping, the older one's end wiped the newer
  // one's record and the newer one ended at once with no reply, waiting on the screen for ever (13 Oct 2026: a
  // message queued during a reply is sent the moment it ends; the /btw test failed so in 18 of 111 full runs).
  async send(text, opts = {}) {
    while (this.finishing) await this.finishing;
    let finished;
    this.finishing = new Promise((r) => { finished = r; });
    try { return await this.sendNow(text, opts); } finally { this.finishing = null; finished(); }
  }
  async sendNow(text, { signal, shown, images, fromServer = null, wake = false } = {}) {
    this.sending = true;
    this.leanNow();
    // Your hooks for a message you send (not the app's own wake): exit 2 stops it; what one prints
    // goes with it, as does what a SessionStart hook printed.
    if (!wake && this.userHooks?.has('UserPromptSubmit')) {
      const r = await this.userHooks.run('UserPromptSubmit', { prompt: String(text) }, { signal, permissionMode: this.mode });
      if (r.block) {
        this.sending = false;
        this.emit('note', { text: `Your hook stopped this message, so it was not sent: ${r.reason || 'it said no'}`, tone: 'warn' });
        return 'blocked';
      }
      if (r.context) text = `${text}\n\n(From the user's hook: ${r.context})`;
    }
    if (this.sessionContext && !wake) { text = `${text}\n\n(From the user's hook at the start: ${this.sessionContext})`; this.sessionContext = null; }
    // Background jobs that ended while nothing was running ride with this message.
    const news = this.takeJobNews();
    if (news) text = `${text}\n\n(Meanwhile: ${news})`;
    this.fromServer = fromServer;
    this.corrected(text);
    this.turn = null;
    const happened = { at: new Date().toISOString(), request: String(text), recalled: [], notes: '', files: new Set(), tries: [], warnings: [], did: [] };
    this.happened = happened;
    this.requestStarted = Date.now(); // its time for thinking starts now (steppedDown)
    this.steppedAt = null;
    const warn = (ev) => { if (ev?.tone === 'warn' || ev?.tone === 'error') this.happened?.warnings.push(String(ev.text).slice(0, 200)); };
    this.on('note', warn);
    // The folder as it is before this message, for /rewind.
    let point = null;
    if (this.rewind) {
      const slow = setTimeout(() => this.emit('note', { text: 'Saving a copy of this folder first, for /rewind (only the first message waits for it)…', tone: 'dim' }), 1500);
      try { point = await this.rewind.begin({ cwd: this.cwd, text: shown ?? String(text), at: happened.at }); } catch { point = null; } finally { clearTimeout(slow); }
    }
    let reason;
    // This conversation's MCP tools, taken before its first message (mcpTake).
    try { await this.mcpTake(); } catch { /* no MCP tools in this conversation */ }
    try { reason = await this.work(text, { signal, images, wake }); } finally {
      this.sending = false;
      // A job that ended during the reply and was not told with a step: the app sends it now
      // (not after you stopped the reply: it goes with your next message then).
      if (this.jobNews.length && reason !== 'interrupted') setTimeout(() => { if (this.idle() && this.jobNews.length) this.emit('jobs-waiting', { count: this.jobNews.length }); }, 0);
      this.off('note', warn);
      if (point) { try { await this.rewind.finish(point, { files: happened.files, message: happened.message }); } catch { /* this message cannot be rewound */ } }
    }
    this.settle(reason);
    return reason;
  }

  // ---- background jobs (tools/jobs.mjs) ----
  // Nothing running: no reply, and no message on its way in.
  idle() { return !this.busy && !this.sending; }

  // A message of yours came in while it works: the wait running now (if any) ends early.
  heard() { this.heardCtl?.abort(); }

  // A background job ended. One stopped (by the model, by you, at quit) or one of a conversation
  // that was cleared is only a line. One that ended by itself is news for the model: told with its
  // next step while a reply runs, and once nothing runs the app sends it as a message of its own
  // ('jobs-waiting', App.jsx), as Claude Code does (the owner's pick, 3 Oct 2026).
  jobEnded(job) {
    const how = job.stopped ? 'stopped' : `ended, exit code ${job.code ?? '?'}`;
    if (job.stopped !== 'model') this.emit('note', { text: `${job.id} ${how} after ${took(job.ended - job.started)}: ${job.command}`, tone: job.stopped || job.code === 0 ? 'dim' : 'warn' });
    if (job.stopped || job.orphan) return;
    this.jobNews.push(job);
    if (this.idle()) this.emit('jobs-waiting', { count: this.jobNews.length });
  }

  // The ended jobs not told yet, as one note (and from now on told); null when there are none.
  takeJobNews(lines = 10) {
    if (!this.jobNews.length) return null;
    return this.jobNews.splice(0).map((j) => {
      const last = this.jobs.tail(j, lines);
      // A background agent's news is its report (tools/jobs.mjs startAgent).
      if (j.agent) return `background agent ${j.agent} (${j.id}) ended after ${took(j.ended - j.started)}. ${j.report}`;
      return `background job ${j.id} (${j.command}) ended by itself: exit code ${j.code ?? '?'} after ${took(j.ended - j.started)}.${last.length ? ` Its last lines:\n${last.join('\n')}` : ''}`;
    }).join('\n\n');
  }

  // The message that wakes the model for jobs that ended after its reply: { text, shown } or null.
  jobWake() {
    const ids = this.jobNews.map((j) => j.id);
    const agents = this.jobNews.some((j) => j.agent);
    const news = this.takeJobNews(20);
    if (!news) return null;
    return {
      text: agents
        ? `(From Agentic Coder, not the user: ${news})\nA background agent you started finished after your last reply. Check what it says it found before you act on it, then carry on with what it was for; send it back with the Agent tool's agent: <its name> if it needs to do more; if nothing is left to do, say so in one line.`
        : `(From Agentic Coder, not the user: ${news})\nA background job you started ended after your last reply. Carry on with what it was for; if nothing is left to do, say so in one line.`,
      shown: `${ids.join(', ')} ended`,
    };
  }

  // ---- your hooks (user-hooks.mjs) ----
  // The window opens, comes back after /clear or /resume: what a SessionStart hook prints goes with
  // the next message. source: startup · resume · clear.
  async startSession(source = 'startup') {
    if (!this.userHooks?.has('SessionStart')) return;
    const r = await this.userHooks.run('SessionStart', { source }, { permissionMode: this.mode });
    if (r.context) this.sessionContext = r.context;
  }
  // The window closes, or /clear: SessionEnd, waited for at most ms. reason: quit · clear · exit.
  async endSession(reason = 'quit', ms = 5000) {
    if (!this.userHooks?.has('SessionEnd')) return;
    await Promise.race([this.userHooks.run('SessionEnd', { reason }), new Promise((r) => setTimeout(r, ms).unref?.())]);
  }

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
  // first free copy of its size list on the door (4b, 9b, 2b, then the 27b), beside the conversation (X-Hearth-Job: side);
  // past the door's side jobs a key (client.mjs HEARTH_SIDE_JOBS) they wait their turn here. Their reports go in as the
  // Agent results and the 27b goes on from them. Not on a run held on one server (hearth@<server>: one model there).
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
      url: this.url, model: this.model, cwd: wt?.cwd ?? this.cwd, system: small ? smallHelperPrompt(kind, { hearth: Boolean(endpointOf(this.url)?.hearth) }) : helperPrompt(this.messages[0].content, kind, own), thinking: this.thinking, effort: this.effort, ctx: ownUse && !claudeOwn ? Math.min(this.ctx, OWN_HELPER_CTX) : this.ctx,
      mode, flows: false, verify: false, confirmPlan: false, checkIns: false, maxSteps: kind === 'lookup' ? LOOKUP_STEPS : HELPER_STEPS, slots: slot, bash: this.bash, home: this.home,
      way: this.way, hooks: [...(this.hooks ?? [])], web: this.web, mcp: this.mcp, permissions: this.permissions, waitForServer: this.waitForServer, instructions: this.rulesSet(),
      // Its questions to you come one at a time, as the conversation's do (several helpers may ask at once on the Claude API).
      ask: Object.assign((req) => (this.askLine = (this.askLine ?? Promise.resolve()).then(() => this.ask({ ...req, helper: kind }), () => this.ask({ ...req, helper: kind }))), { together: Boolean(this.ask?.together) }),
    });
    // Its tools: the app's, and of the MCP tools those its file names (mcp__github__get_* names several).
    const toolFilter = own ? helperToolFilter(own.tools, [...this.tools().map((t) => t.function.name), ...this.mcpEntries().map((e) => e.name)]) : kind === 'explore' || kind === 'lookup' ? EXPLORE_TOOLS : null;
    // Sent back, it was set up already: only what it says this time is listened to.
    if (kept) { helper.removeAllListeners('tool'); helper.removeAllListeners('assistant'); }
    if (!kept) Object.assign(helper, { jobs: this.jobs, userHooks: this.userHooks, isHelper: true, router: ownUse ? null : this.router, parentTurn: () => this.turn, look: 'off', toolFilter, ownUse, canSee: this.canSee, visionOn: this.visionOn, allowedPrefixes: this.allowedPrefixes, attachedPaths: this.attachedPaths, setMode: () => {} });
    // The same MCP servers and this conversation's list of their tools (worked out for its own room), and what you allowed.
    if (this.mcpFrozen && !kept) Object.assign(helper, { mcpFrozen: this.mcpFrozen, mcpPlans: new Map(), mcpPrints: this.mcpPrints });
    // Its edits and commands can be put back with /rewind as part of your message (no point of its own).
    // Its move to a project ("Work in …?") leaves your conversation's folder for /rewind as it is: edits are kept by full path.
    // In its own copy (wt) there is nothing of yours to put back.
    if (this.rewind && !wt && !kept) helper.rewind = { begin: async () => null, edited: (...a) => this.rewind.edited(...a), around: (fn) => this.rewind.around(fn), moved: () => {}, whenMoved: async () => {} };
    const steps = [];
    let report = '';
    // The helpers panel (app/helpers-panel.mjs, 28 Oct 2026): which model it runs on, its steps and its last one, as it goes.
    const panel = (more = {}) => this.emit('helper', { id, kind: own ? own.kind : kind === 'general' ? 'Agent' : kind === 'lookup' ? 'Lookup' : 'Explore', model: ownUse?.model ?? helper.modelName() ?? this.helpersAway?.model ?? this.modelName(), steps: steps.length, last: steps.at(-1)?.slice(2) ?? '', started: t0, ...more });
    // In the background its steps go to its job (Jobs shows them), not to a tool line of a reply that has gone on.
    const say = (last) => { panel(); if (bg) { if (last) bg(steps.at(-1)); return; } this.emit('tool-running', { id, name: 'Agent', label: shown.label, arg: `${shown.arg} · ${steps.length} step${steps.length === 1 ? '' : 's'}${last ? ` · ${last}` : ''}` }); };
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

// The Agent's other methods are in the agent-*.mjs files beside this one, a part each (7 Oct 2026: this file
// had grown to 5,221 lines, more than a model can read at once). They are put on Agent.prototype here, as
// they were written (getters stay getters), so every this.x() and every test works as before.
for (const part of [McpPart, MemoryPart, ReadPart, PagesPart, ChecksPart, RoomPart, StepPart, EditsPart, UndoPart, ModelPart, WorkPart, AnswerPart, NotesPart, StartPart]) {
  for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(part.prototype))) {
    if (name === 'constructor') continue;
    if (Object.hasOwn(Agent.prototype, name)) throw new Error(`Agent.${name} is in two places`);
    Object.defineProperty(Agent.prototype, name, d);
  }
}
