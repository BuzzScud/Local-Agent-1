// The window's agent, made once as the window opens (App.jsx, moved here on 4 Dec 2026, the owner: "split all 3", so
// each file can be read whole): the memory started, the notes for its first prompt, the context helpers and the small
// model that compares meanings, your own hooks, and the Agent with everything it asks the window for (questions,
// steering, a lost remote, a rewarm). self is the App's names (app-common.mjs liveView); App.jsx calls makeAgent at
// the same moment of its first render as before, so what is read here is that render's, as it was.
import { spawnSync } from 'node:child_process';
import { permissionOptions } from './screen.jsx';
import { askState } from './app-ask.mjs';
import { Agent } from '../agent/agent.mjs';
import { helpersFrom } from './helpers.mjs';
import { hooksFrom, leanFrom } from '../agent/way.mjs';
import { UserHooks } from '../agent/user-hooks.mjs';
import { systemPrompt, projectNotes, gitSummary, SESSION_MARK, notesRoom } from '../agent/prompt.mjs';
import { offerFor } from '../agent/permissions.mjs';
import { warmUp, Embedder, embedderReady } from '../../../models/index.mjs';
import { webSettings } from './web-form.mjs';
import { startMemory } from './memory-start.mjs';
import { claudeOn } from '../agent/claude-notes.mjs';
import { CLAUDE_RULES } from '../agent/claude-rules.mjs';
import { memoryOn, saveModeOf } from './autosave.mjs';
import { rulesFor } from './perm-store.mjs';
import { modelWithLimits, applyLimits, applySearch } from './limits.mjs';
import { steerable } from './app-common.mjs';
import { windowBridge } from '../window/bridge.mjs';

// The questions waiting for the window's one question box, oldest first (makeAgent's ask). open: the one shown.
// One line a window, found by its setPerm (React keeps that one function; App's self is made again at each render).
const lines = new WeakMap();
export const askLineFor = (setPerm) => { if (!lines.has(setPerm)) lines.set(setPerm, askLineOf(setPerm)); return lines.get(setPerm); };
export function askLineOf(setPerm) {
  const line = {
    open: null, waiting: [],
    push(entry) { line.waiting.push(entry); if (!line.open) line.next(); },
    next() { if (line.open) return; const e = line.waiting.shift(); if (!e) return; line.open = e; setPerm(e); },
    // no to every question that waits (the one open is answered by whoever closes it)
    drop() { for (const e of line.waiting.splice(0)) { try { e.resolve({ choice: 'no' }); } catch {} } },
    // the box was emptied without an answer (the turn's end): nothing is open any more
    cleared() { line.open = null; line.drop(); },
  };
  return line;
}

export function makeAgent(self) {
  const { opts, settings, cwd, model, mode, thinking, effort, ctx, limitsRef, userHooksRef, hookNoteRef, setPerm, queuedRef, setQueued, serverRef, restartRef, remoteRef, remoteFnRef, rewindRef, agentRef, mcpRef } = self;
  const askLine = askLineFor(setPerm);
  // The memory (memory-start.mjs): its folder found again if it moved, your rules carried in at the first start;
  // its small model starts with the first request that needs it.
  const remembers = memoryOn(settings);
  if (remembers) { try { startMemory(cwd, { rules: claudeOn(settings) ? CLAUDE_RULES : null }); } catch {} }
  const notesChars = limitsRef.current.rulesRoom || notesRoom(ctx);
  const notes = projectNotes(cwd, notesChars, { memory: remembers });
  // The context helpers (agent/helpers.mjs): all on unless /helpers (in
  // settings.json) or AGENTIC_HELPERS says otherwise. The small model that
  // compares meanings serves both the memory and the code search.
  const helpers = helpersFrom(settings);
  // /effort's Embedder row Off: none, and every search goes by words.
  const embedder = (remembers || helpers.has('rag')) && embedderReady() && limitsRef.current.embedder !== 'off' ? new Embedder() : null;
  // Your own hooks (user-hooks.mjs, /hooks): yours and, once you say yes, the project's. AGENTIC_USER_HOOKS=off: none.
  if (userHooksRef.current === undefined) userHooksRef.current = process.env.AGENTIC_USER_HOOKS === 'off' ? null : new UserHooks({ cwd, onNote: (text, tone) => hookNoteRef.current?.(text, tone) });
  agentRef.current = new Agent({
    userHooks: userHooksRef.current,
    // "claudeNotes": false in settings.json leaves Claude's notes out; a path names another folder.
    // saveOff: "memorySave": "off" — the model's Remember saves nothing either (agent/way.mjs).
    memory: remembers ? { embedder, claude: claudeOn(settings) ? settings.claudeNotes ?? true : false, saveOff: saveModeOf(settings) === 'off' } : null,
    // Who decides (/effort's last row) and the app's checks switched on for when the model does (/hooks).
    way: limitsRef.current.way, hooks: hooksFrom(settings), doneCheck: settings.doneCheck, lean: leanFrom(settings),
    // The web (/web): a search service and reading pages, each asked about first.
    web: webSettings(settings.web),
    // Helpers the model can hand work to (the Agent tool), unless "subagents": false.
    subagents: settings.subagents !== false,
    // Your MCP servers' tools (/mcp), each asked about before its first use.
    mcp: mcpRef.current?.hub ?? null,
    // The same small model ranks the files Read first gives (rank.mjs), with the memory on or off.
    helpers, embedder, ranker: embedder, rewind: rewindRef.current,
    // The design examples and the layout check (/design), as saved.
    design: settings.design,
    // A page asked for "on my desktop" opens in the browser at the end of the turn, and one
    // saved elsewhere is offered to be copied there (agent.mjs deliverDesktop): the app does
    // it, as the model cannot start apps. AGENTIC_OPEN=off (the tests) leaves both out.
    openPage: process.env.AGENTIC_OPEN === 'off' ? null : (page) => { spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [page], { stdio: 'ignore', timeout: 10_000 }); },
    // You are here to look: a page saved for a request stops the turn and asks first (/design ask).
    pageAsk: true,
    // A message typed while it works goes to it with its next step, as in Claude Code (the owner's pick,
    // 10 Oct 2026), not after the whole reply; a wait it chose ends early for it (agent.mjs heard).
    steering: () => {
      // every message in line that may go now, in order, up to the first that waits for the reply's end
      const out = [];
      while (steerable(queuedRef.current)) { out.push(queuedRef.current); queuedRef.current = null; }
      if (out.length) setQueued(null);
      return out;
    },
    waiting: () => steerable(queuedRef.current),
    url: opts.url ?? 'http://127.0.0.1:0', model: modelWithLimits(model, limitsRef.current), cwd,
    // a server given with --url and --slots 2 has a side slot for the save and the sorting
    ...(opts.url && opts.slots > 1 ? { slots: { main: 0, side: 1 } } : {}),
    system: systemPrompt({ cwd, notes: notes.text, git: gitSummary(cwd) }),
    thinking, effort, ctx, mode, flows: opts.flows !== false,
    // What you saved with /permissions, read for the folder it works in at every command.
    permissions: (dir) => rulesFor(dir),
    // together: the model's questions come all at once, as the box's tabs (app-ask.mjs).
    // One question at a time (9 Dec 2026, the owner: the question box "looks frozen"): the window has one place for a
    // question, and a second one (a helper working in the background, a server's own question) used to take it over;
    // the first was never answered and its reply waited for ever. Now a question asked while another is open waits in
    // line and opens when that one is answered (askLine). esc, the turn's end and /clear say no to all that wait.
    ask: Object.assign((req) => new Promise((resolve) => {
      // "Don't ask again" and "always allow" remember the first part of the command nothing covers yet.
      const a = agentRef.current;
      const saved = a?.savedRules();
      const offer = req.name === 'Bash' && !req.once ? offerFor(req.args.command, { saved: saved?.allow, session: a?.allowedPrefixes, protect: saved?.protect }) : req.rule ? { rule: req.rule } : null;
      const entry = { req, selected: 0, options: permissionOptions(req, offer?.rule ?? null, saved?.broken ? null : offer?.rule ?? null), offer, ...(req.name === 'Ask' ? { ask: askState(req) } : {}) };
      entry.resolve = (answer) => { if (askLine.open === entry) askLine.open = null; resolve(answer); askLine.next(); };
      askLine.push(entry);
    }), { together: true }),
    // A remote that stopped answering is connected again (a new tunnel, say); if it cannot be, the reply stops and you are asked.
    waitForServer: async () => { if (remoteRef.current.on) await remoteFnRef.current.reconnect(); else if (restartRef.current) await restartRef.current; else if (serverRef.current) await serverRef.current.restart(); },
    // A conversation that starts over from its notes: the instructions come
    // back from their saved reading (a server Agentic Coder started itself).
    rewarm: async (signal) => {
      const a = agentRef.current;
      if (!serverRef.current || !a?.warmed || a.slots?.main === undefined) return;
      await warmUp({ sessionMark: SESSION_MARK, url: a.url, model: a.model, system: a.messages[0].content, tools: a.tools(), thinking: a.thinking, effort: a.effort, slot: a.slots.main, helper: serverRef.current.draft, signal });
    },
  });
  // The Mac window gets the agent's event feed beside the screen (window/bridge.mjs feed); none without a window.
  windowBridge?.feed?.(agentRef.current);
  agentRef.current.notesRoomUsed = notesChars; // what the system prompt above was built with
  // /remote's Clean up at: it holds only while the model is on another machine (agent.mjs cleanCap).
  agentRef.current.workRoom = Number(settings.remoteCleanAt) || 0;
  applyLimits(agentRef.current, limitsRef.current);
  // /effort's Search rows: the retriever, and the reranker when it is on (started at its first use).
  applySearch(agentRef.current, limitsRef.current);
}
