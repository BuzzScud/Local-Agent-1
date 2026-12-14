// /effort (one panel): the effort and Who decides (agent/way.mjs), then the search's three rows
// (Embedder, Retriever, Reranker: agent/search.mjs), then the limits you can move up and
// down, in one place. Each row has the steps it moves through (numbers, or
// named choices for the search's rows), its default, how it reads, and what a
// value costs (said next to it in the panel). Saved as "limits" in
// settings.json; only the ones moved off their default are kept, so a new
// default reaches you.
import { needBytes, hasDraft, thinkingLevel, effortBudget, loadedBytesOf, searchBytes, EMBEDDERS, RERANKERS, Embedder, embedderReady, Reranker, rerankerReady } from '../../../models/index.mjs';
import { SEARCH } from '../agent/search.mjs';
import { rulesRoomFor, upFrontFor, CHARS_PER_TOKEN, SERVICE_REPLY } from '../agent/room.mjs';
import { LOOK_STEPS, LOOK_BACKS, lookSecs, showLook } from '../agent/look.mjs';
import { THINK_BUDGET_SECS } from '../agent/agent-said.mjs';

const k = (v) => `${Math.round(v / 1024)}k`;
const mins = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);
const pct = (v) => `${Math.round(v * 100)}%`;
// Measured on this Mac for Gemma (28 Sep): reading ~130 tokens/s, writing ~13.
const READ_TPS = 130;
const WRITE_TPS = 13;

const mb = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);

// Qwen3.6 on an Ollama service starts on its maker's values for precise coding (temperature 0.6, presence
// penalty 0), not the service's own (its Modelfile: 1 and 1.5, the maker's for general chat). 8 Oct 2026, on
// 1 and 1.5: five Writes in six came with only "path", the plan's steps came under "value", and Bash came as
// a JSON list. Steering it off words it just used works against a tool call, which repeats its tags and names.
// Not measured yet. A value picked in /model or /effort still wins.
const qwenCoding = (m) => Boolean(m?.remote?.ollama) && /^qwen3\.6(:|$)/i.test(String(m?.remote?.model ?? ''));

// /tune's presets (27 Oct 2026): the sampling rows set together. Coding is the makers' values for precise
// coding (Qwen's temperature 0.6 and presence 0, what Qwen3.6 starts on); Maker's own leaves every row to the
// model's Modelfile on the service (often 1 and 1, its maker's values for chat). Not measured here yet.
const SAMPLING_ROWS = ['temperature', 'presence', 'topP', 'topK', 'repeatPenalty'];
const OWNS = Object.fromEntries(SAMPLING_ROWS.map((r) => [r, 'own']));
export const PRESETS = {
  coding: { label: 'Coding', note: 'temperature 0.6, presence 0: the makers’ values for precise coding', values: { ...OWNS, temperature: 0.6, presence: 0 } },
  own: { label: 'Maker’s own', note: 'every row the model’s own on the service (its Modelfile: often for chat)', values: OWNS },
  steady: { label: 'Steady', note: 'temperature 0.2, presence 0: much the same answer each time', values: { ...OWNS, temperature: 0.2, presence: 0 } },
};
// The preset the sampling rows match, or 'custom'.
export const presetOf = (values) => Object.keys(PRESETS).find((id) => SAMPLING_ROWS.every((r) => values?.[r] === PRESETS[id].values[r])) ?? 'custom';
const ownOr = (v) => (v === 'own' ? 'its own' : String(v));
const thinkEnv = () => (process.env.AGENTIC_THINK_BUDGET != null && process.env.AGENTIC_THINK_BUDGET !== '' && Number.isFinite(Number(process.env.AGENTIC_THINK_BUDGET)) ? Number(process.env.AGENTIC_THINK_BUDGET) : null);

export const LIMITS = [
  // Who decides (agent/way.mjs, 30 Sep 2026): the app, as before, or the model, as in Claude
  // Code. Right under the Effort row, with no heading of its own (group 'Effort').
  {
    id: 'way', label: 'Who decides', group: 'Effort', choice: true,
    steps: () => ['app', 'model'],
    // A big model on a service (big-model mode) decides for itself, as Claude Code does, and so does hearth's (startWay:
    // hearth 3.0's way, models/runtime/remote.mjs); the rest as before.
    def: (m) => m?.harness?.way ?? m?.startWay ?? 'app',
    show: (v) => (v === 'model' ? 'Model' : 'App'),
    note: (v) => (v === 'model' ? 'it sorts, looks and saves for itself, like Claude Code · six checks start on (/hooks)' : 'the app sorts, reads ahead and checks, as before'),
  },
  // The search (group 'Search', shown first): which models find what goes
  // along with a request. Measured 29 Sep (models/qwen3-reranker-0.6b/README.md).
  {
    id: 'embedder', label: 'Embedder', group: 'Search', choice: true,
    steps: () => ['off', ...Object.keys(EMBEDDERS)],
    def: () => (EMBEDDERS[SEARCH.embedder] ? SEARCH.embedder : 'off'),
    show: (v) => (v === 'off' ? 'Off' : EMBEDDERS[v]?.name ?? v),
    note: (v) => {
      if (v === 'off') return 'words only: the code search (Oracle) pauses';
      if (!embedderReady(EMBEDDERS[v])) return `⚠ not on this Mac: coding setup downloads it (${mb(EMBEDDERS[v].bytes)})`;
      return `finds pieces by meaning · ~${mb(loadedBytesOf(EMBEDDERS[v]))}`;
    },
  },
  {
    id: 'retriever', label: 'Retriever', group: 'Search', choice: true,
    steps: () => ['meaning', 'hybrid'],
    def: () => SEARCH.retriever,
    show: (v) => (v === 'hybrid' ? 'Hybrid' : 'Meaning'),
    note: (v, e) => {
      if (e.values.embedder === 'off') return 'by words while Embedder is Off';
      return v === 'hybrid' ? 'meaning + words, merged (RRF) · same results in the 29 Sep test' : 'by meaning alone';
    },
  },
  {
    id: 'reranker', label: 'Reranker', group: 'Search', choice: true,
    steps: () => ['off', ...Object.keys(RERANKERS)],
    def: () => SEARCH.reranker,
    show: (v) => (v === 'off' ? 'Off' : RERANKERS[v]?.short ?? RERANKERS[v]?.name ?? v),
    note: (v, e) => {
      if (v === 'off') return 'the search’s own order';
      const m = RERANKERS[v];
      if (!rerankerReady(m)) return `⚠ not on this Mac: coding setup downloads it (${mb(m.bytes)})`;
      const last = e.lastRerank ? ` · last ${(e.lastRerank.ms / 1000).toFixed(1)} s` : '';
      return `reads the best ${m.pool} with your request · ~2 s a search, ~${mb(loadedBytesOf(m))}${last}`;
    },
  },
  {
    id: 'context', label: 'Context', restart: true,
    // 0 = auto: 32k, or 16k when memory is short (chooseContext). On an Ollama service it is
    // each model's own (App.jsx keeps it by model): 8k up to the model's longest, auto the service's.
    steps: (m) => (m.remote?.ollama ? [0, 8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576] : [0, 16384, 32768, 65536, 131072, 262144]).filter((v) => !v || v <= (m.maxCtx ?? 32768)),
    def: () => 0,
    show: (v) => (v ? k(v) : 'auto'),
    note: (v, e) => {
      // A remote holds nothing of this Mac's memory: what this Mac would need says nothing there.
      // (switching: /model's menu for a model not in use yet, which loads at it as you switch.)
      if (e.model?.remote?.ollama) return v ? `${k(v)} on the service · ${e.model.remote.model} ${e.switching ? 'loads at this size as you switch' : 'loads again at this size; the chat stays'}` : `the service's own${e.ctxNow ? ` · ${k(e.ctxNow)} ${e.switching ? 'loaded now' : 'now'}` : ''}`;
      if (e.model?.remote) return 'set where it runs: /remote’s Context row, or coding serve --ctx there';
      if (!v) return '32k, or 16k when memory is short';
      // With the speed helper when it comes along, as the start checks (a test says which).
      // The search models still to load count too, as the start's check counts them.
      const search = e.searchBytes ? e.searchBytes(e.values) / 1e9 : 0;
      const need = needBytes(e.model, v, { draft: e.draft ?? hasDraft(e.model) }) / 1e9 + search;
      const free = e.freeBytes != null ? e.freeBytes / 1e9 : null;
      const short = free != null && need > free;
      return `${short ? '⚠ ' : ''}needs ${need.toFixed(1)} GB${search ? ` (${search.toFixed(1)} search)` : ''}${free != null ? ` of ${free.toFixed(1)} free` : ''} · a full re-read ~${mins((v * 0.78) / (e.pps || READ_TPS))}`;
    },
  },
  {
    id: 'thinking', label: 'Thinking cap', restart: true,
    // 0: auto, the cap follows Effort (14 Dec 2026, the owner's pick; models/registry.mjs effortBudget: the model's own
    // at Medium, twice it at High). A number picked here is fixed at every level.
    steps: () => [0, 1024, 2048, 4096, 8192],
    def: () => 0,
    show: (v) => (v ? `${v.toLocaleString()} tokens` : 'auto · follows Effort'),
    note: (v, e) => {
      const ctx = e.values.context || e.ctxNow || 16384;
      if (!v) return e.effortOn === false ? 'High only: not used while Effort is Low' : e.model ? `Medium ${effortBudget(e.model, 'medium').toLocaleString()} · High ${effortBudget(e.model, 'high').toLocaleString()} tokens` : 'the model’s own at Medium, twice it at High';
      // The panel says so when Effort is Low: the cap is only used on High.
      const low = e.effortOn === false;
      if (!low && 2048 + v > ctx * 0.5) return `⚠ too big for a ${k(ctx)} context: raise Context first`;
      if (low) return 'High only: not used while Effort is Low';
      return `up to ~${mins(v / (e.tps || WRITE_TPS))} per think (High only)`;
    },
  },
  // The model on an Ollama service (2 Oct 2026, the user's ask: "add limits to the model we load"):
  // sent with each request, kept by model (OWN_ROWS), shown only on a service (shownLimits).
  {
    // num_predict: Ollama's only stop for a reply, thinking and answer together. auto: up to
    // SERVICE_REPLY (32k; it was 2,048, too little for a file). Never more than the context has left.
    id: 'replyTokens', label: 'Reply length', model: true,
    steps: (m) => [0, 4096, 8192, 16384, 32768, 65536].filter((v) => !v || v <= (m.maxCtx ?? 32768)),
    def: () => 0,
    show: (v) => (v ? `${k(v)} tokens` : 'auto'),
    note: (v, e) => {
      const ctx = e.values.context || e.ctxNow || 32768;
      return `${v > ctx / 2 ? '⚠ over half the context: raise Context first · ' : ''}up to ${k(v || SERVICE_REPLY)} a reply, thinking and answer together, never past the context`;
    },
  },
  {
    id: 'temperature', label: 'Temperature', model: true, choice: true,
    steps: () => ['own', 0, 0.2, 0.4, 0.6, 0.7, 1],
    def: (m) => (qwenCoding(m) ? 0.6 : 'own'),
    show: (v) => (v === 'own' ? 'its own' : String(v)),
    note: (v) => (v === 'own' ? 'the model’s own on the service' : v <= 0.2 ? 'steadier: much the same answer each time' : 'more varied: other wordings and ideas'),
  },
  {
    id: 'presence', label: 'Presence penalty', model: true, choice: true,
    steps: () => ['own', 0, 0.5, 1, 1.5, 2],
    def: (m) => (qwenCoding(m) ? 0 : 'own'),
    show: (v) => (v === 'own' ? 'its own' : String(v)),
    note: (v) => (v === 'own' ? 'the model’s own · raise it if it repeats itself or loops' : v === 0 ? 'off: words it has used are not held against it · raise it if it loops' : 'steers it off words it has used · too high and it drifts'),
  },
  {
    // keep_alive: how long the service keeps it loaded after a request (open: while this window is open,
    // asked again every few minutes, so it goes 15 min at most after the window does: OPEN_KEEP).
    id: 'keepLoaded', label: 'Keep loaded', model: true, choice: true,
    steps: () => [300, 1800, 'open'],
    def: () => 'open',
    show: (v) => (v === 'open' ? 'while open' : mins(v)),
    note: (v) => (v === 'open' ? 'on the service while this window is open: every reply starts at once' : `let go after ${mins(v)} without a request; the next reply waits while it loads`),
  },
  {
    id: 'tries', label: 'Tries per fix',
    steps: () => [2, 4, 8, 12, 16],
    def: (m) => m?.harness?.tries ?? 8,
    show: (v) => String(v),
    note: () => 'each try ~20 s on Low, up to a few min on High',
  },
  {
    // 0 = no limit: on the Claude API, and its default (8 Oct 2026, the owner's ask: "remove the
    // step limit for claude api"); a request runs until it is done, or esc stops it. On hearth too, and its default
    // (3 Dec 2026, the owner: "there shouldnt be a limit on the time it takes to do things"; remote.mjs HEARTH_STEPS).
    // Saved 0 fits only there (readLimits: in range of the row's steps), so a local model keeps its count.
    id: 'steps', label: 'Steps per request',
    // hearth (startSteps 0) also gets the steps up to 300, where it started from 25 Nov 2026 until 3 Dec.
    steps: (m) => (m?.remote?.kind === 'claude' ? [0, 20, 40, 60, 80, 120] : m?.startSteps === 0 ? [0, 20, 40, 60, 80, 120, 200, 300] : (m?.startSteps ?? 0) > 120 ? [20, 40, 60, 80, 120, 200, 300] : [20, 40, 60, 80, 120]),
    // startSteps: a model on a service with a default of its own (models/runtime/remote.mjs OWN_REMOTES: Bonsai 2 9B, 120).
    def: (m) => (m?.remote?.kind === 'claude' ? 0 : m?.harness?.steps ?? m?.startSteps ?? 40),
    show: (v) => (v ? String(v) : 'no limit'),
    note: (v) => (v ? `stops a request after ${v} tool steps` : 'runs until the request is done; esc stops it'),
  },
  {
    // 0 = auto: a share of the Context, never under 12,000 (room.mjs). Saved with the rest of the rules' reading:
    // a change reads your rules again once, before the next message.
    id: 'rulesRoom', label: 'Rules room',
    steps: () => [0, 6000, 9000, 12000, 18000, 36000, 72000],
    def: () => 0,
    show: (v) => (v ? `${v.toLocaleString()} chars` : 'auto'),
    note: (v, e) => {
      const room = v || rulesRoomFor(e.values.context || e.ctxNow || 32768);
      return `${v ? '' : `follows Context: ${room.toLocaleString()} chars · `}AGENTS.md / CLAUDE.md: ~${mins(room / CHARS_PER_TOKEN / READ_TPS)} to read at start, once`;
    },
  },
  {
    // 0 = auto: a share of the Context, 45,000 at 32k (room.mjs). What a question that names files reads whole before the first step.
    id: 'upFront', label: 'Up-front reading',
    steps: () => [0, 11000, 22000, 45000, 90000, 180000, 360000],
    def: () => 0,
    show: (v) => (v ? `${v.toLocaleString()} chars` : 'auto'),
    note: (v, e) => {
      const ctx = e.values.context || e.ctxNow || 32768;
      const room = v || upFrontFor(ctx);
      const big = room / CHARS_PER_TOKEN > ctx * 0.5;
      return `${big ? '⚠ over half the window: raise Context first · ' : ''}${v ? '' : `follows Context: ${room.toLocaleString()} chars · `}files a question names, up to ~${mins(room / CHARS_PER_TOKEN / READ_TPS)} of reading`;
    },
  },
  {
    id: 'outputLines', label: 'Command output',
    steps: () => [40, 80, 160, 320],
    def: (m) => m?.harness?.outputLines ?? 80,
    show: (v) => `${v} lines`,
    note: (v) => `the first ${v / 2} and last ${v / 2} lines of each command`,
  },
  {
    id: 'timeoutSecs', label: 'Command timeout',
    steps: () => [60, 120, 300, 600],
    def: () => 120,
    show: (v) => mins(v),
    note: () => 'a command still running then is stopped',
  },
  {
    id: 'trimAt', label: 'Trim at',
    steps: () => [0.6, 0.7, 0.78, 0.85],
    def: () => 0.78,
    show: pct,
    note: () => 'of the context: old tool output is dropped',
  },
  {
    id: 'summarizeAt', label: 'Summarize at',
    steps: () => [0.8, 0.85, 0.9],
    def: () => 0.85,
    show: pct,
    note: () => 'of the context, with the next reply: the chat is summarized',
  },
  // /tune's own rows (27 Oct 2026, the owner: "can u add a command to tune bonsai?"): kept by model like the
  // rows above (OWN_ROWS) and shown only in /tune (shownLimits' tune), so /effort and /model's menu keep
  // their rows and places (Look first is still the last of theirs). Preset moves the sampling rows together and is read back from
  // them (presetOf): it is never saved itself (derived).
  {
    id: 'preset', label: 'Preset', model: true, tune: true, choice: true, derived: true,
    steps: () => Object.keys(PRESETS),
    def: (m) => presetOf(Object.fromEntries(SAMPLING_ROWS.map((r) => [r, byId[r].def(m)]))),
    show: (v) => PRESETS[v]?.label ?? 'Custom',
    note: (v) => PRESETS[v]?.note ?? 'your own mix of the rows below · ←→ picks a preset',
  },
  {
    id: 'topP', label: 'Top-p', model: true, tune: true, choice: true,
    steps: () => ['own', 0.8, 0.9, 0.95, 1],
    def: () => 'own',
    show: ownOr,
    note: (v) => (v === 'own' ? 'the model’s own on the service' : v < 0.95 ? 'only the likeliest words: steadier' : 'all but the unlikeliest words'),
  },
  {
    id: 'topK', label: 'Top-k', model: true, tune: true, choice: true,
    steps: () => ['own', 10, 20, 40, 100],
    def: () => 'own',
    show: ownOr,
    note: (v) => (v === 'own' ? 'the model’s own on the service' : `picks among the ${v} likeliest words${v <= 20 ? ': steadier' : ''}`),
  },
  {
    id: 'repeatPenalty', label: 'Repeat penalty', model: true, tune: true, choice: true,
    steps: () => ['own', 1, 1.05, 1.1, 1.2],
    def: () => 'own',
    show: ownOr,
    note: (v) => (v === 'own' ? 'the model’s own on the service' : v === 1 ? 'off' : 'holds back words it has just written · too high and code suffers'),
  },
  {
    // The time a request thinks fully (agent-model.mjs: past half of it, briefly or not at all). 0 = auto:
    // THINK_BUDGET_SECS. AGENTIC_THINK_BUDGET, where set, still wins (applyLimits).
    id: 'thinkTime', label: 'Thinking time', model: true, tune: true,
    steps: () => [0, 300, 600, 900, 1800, 3600],
    def: () => 0,
    show: (v) => (v ? mins(v) : 'auto'),
    note: (v) => {
      const env = thinkEnv();
      if (env != null) return `⚠ AGENTIC_THINK_BUDGET (${env ? mins(env) : 'never'}) is set for this window and wins`;
      return `${v ? '' : `${mins(THINK_BUDGET_SECS)} · `}it thinks fully for half of it, then briefly, to finish in time`;
    },
  },
  {
    // Look first (agent/look.mjs): a minimum of searching and reading before the answer. Last, so
    // the rows above keep their places; auto follows Effort (Low none, Medium 15 s, High 30 s).
    id: 'look', label: 'Look first', choice: true,
    steps: () => LOOK_STEPS,
    def: () => 'auto',
    show: showLook,
    note: (v, e) => {
      const secs = lookSecs(v, { thinking: e.effortOn !== false, effort: e.effortLevel ?? null });
      // (On a service the Effort row is Thinking: Off · On…)
      const auto = v === 'auto' ? (e.effortWord === 'Thinking' ? `follows Thinking: ${secs ? `${secs} s` : 'none while it is off'} · ` : `follows Effort: ${secs ? `${secs} s` : 'none on Low'} · `) : '';
      if (!secs) return `${auto}answers as soon as it is ready`;
      return `${auto}searches and reads at least ${secs} s before it answers; sent back up to ${LOOK_BACKS}×`;
    },
  },
];
const byId = Object.fromEntries(LIMITS.map((l) => [l.id, l]));

// The Effort row's levels, read the way the panel and its save note say them.
// A level's note can name the thinking cap ("stopped at 4,096 tokens"); the
// cap moves in the same panel, so the number shown is the one in use.
// cap 0 (auto): the level's own budget (effortBudget), so each level names what it really thinks.
export const effortNote = (level, cap, model = null) => (level?.note ?? '').replace(/[\d,]+ tokens/, `${(cap || (model ? effortBudget(model, level?.id) : 0)).toLocaleString()} tokens`);
// The level a model starts on: what Reset all puts Effort back to.
export const defaultLevelId = (model) => thinkingLevel(model, model.thinkingDefault ?? true, model.thinkingEffort).id;

export function defaultLimits(model) {
  return Object.fromEntries(LIMITS.map((l) => [l.id, l.def(model)]));
}

// A model on an Ollama service keeps its own settings (/model's menu, the user's pick 2 Oct 2026):
// its Effort and these rows, kept by model in the service's set-up ("tuned", beside "contexts",
// which holds its Context). The rest (Who decides, the search's, this Mac's Context and Thinking
// cap) every model shares. A row it has not set follows the shared value, as before.
export const OWN_ROWS = ['replyTokens', 'temperature', 'presence', 'keepLoaded', 'tries', 'steps', 'rulesRoom', 'upFront', 'outputLines', 'timeoutSecs', 'trimAt', 'summarizeAt', 'look', 'topP', 'topK', 'repeatPenalty', 'thinkTime'];
// { level, limits, notes } kept for a remote model (by the name the service knows it by), or null.
// notes: /tune's instructions for that model alone (the instructions' "For this model" part).
export const ownOf = (settings, name) => (name ? settings?.remote?.tuned?.[name] ?? null : null);
export const NOTES_MAX = 1000;
// A model's own instructions, as kept: trimmed, at most NOTES_MAX characters, '' for none.
export const cleanNotes = (v) => (typeof v === 'string' ? v.trim().slice(0, NOTES_MAX) : '');
// The tools a model may go without (27 Oct 2026, the hub's Bonsai tab: each tool's description is read with every
// fresh prompt, Ask alone 561 tokens). Reading, searching, changing files and commands always stay.
export const TOOLS_SWITCHABLE = ['TodoWrite', 'Ask', 'Jobs', 'WebFetch', 'WebSearch', 'Screen', 'Map', 'CodeSearch', 'LSP', 'Browser', 'Database', 'Rename', 'TestFirst', 'Remember'];
export const cleanToolsOff = (v) => (Array.isArray(v) ? [...new Set(v.filter((t) => TOOLS_SWITCHABLE.includes(t)))] : []);

// The values in use: the defaults, with what settings.json holds on top, and a
// remote model's own rows on top of that (own: false leaves them out: what it
// would have without them). A value that is not a number (or is out of range) is left out.
export function readLimits(settings, model, { own = true } = {}) {
  const out = defaultLimits(model);
  const fits = (l, v) => {
    const steps = l.steps(model);
    return l.choice ? steps.includes(v) : typeof v === 'number' && Number.isFinite(v) && v >= steps[0] && v <= steps.at(-1);
  };
  const saved = settings?.limits ?? {};
  for (const l of LIMITS) if (fits(l, saved[l.id])) out[l.id] = saved[l.id];
  const kept = own ? ownOf(settings, model?.remote?.model) : null;
  const mine = kept?.limits ?? {};
  for (const l of LIMITS) if (OWN_ROWS.includes(l.id) && fits(l, mine[l.id])) out[l.id] = mine[l.id];
  if (out.trimAt >= out.summarizeAt) { out.trimAt = defaultLimits(model).trimAt; out.summarizeAt = defaultLimits(model).summarizeAt; }
  out.preset = presetOf(out);
  // Its own instructions ride with its values, so every place that puts them in use (modelWithLimits) has them;
  // notesOf: whose they are, so another model given these values (a profile's, a switch) never gets them.
  const notes = cleanNotes(kept?.notes);
  if (notes) { out.notes = notes; out.notesOf = model.remote.model; }
  // Its tools switched off (the hub's Bonsai tab), the same way: for it alone.
  const toolsOff = cleanToolsOff(kept?.toolsOff);
  if (toolsOff.length) { out.toolsOff = toolsOff; out.notesOf = model.remote.model; }
  return out;
}

// The rows /effort shows for a model. On an Ollama service the Thinking cap is left out: Ollama has
// no thinking limit (Reply length holds the thinking there; the panel says so in its place); and so
// are the search's rows (the user's ask, 2 Oct 2026: the service's models have their own: /subagents
// gives one the code search). This Mac's search stays as saved, in /effort on This Mac. The model's
// own rows (Reply length, Temperature…) are only on a service.
// own: /model's menu for one model, its own rows only (and its Context).
// tune: /tune's panel (a model on a service): the rows that change how it writes first, Preset on top,
// then the limits a tune moves most. The rest of its own rows stay in /model's menu.
export const TUNE_ROWS = ['preset', 'temperature', 'presence', 'topP', 'topK', 'repeatPenalty', 'thinkTime', 'replyTokens', 'steps', 'tries', 'look', 'context'];
// The heading a row sits under in /tune.
export const tuneGroup = (id) => (['preset', ...SAMPLING_ROWS].includes(id) ? 'How it writes' : 'Limits');
export function shownLimits(model, { own = false, tune = false } = {}) {
  if (tune) return TUNE_ROWS.map((id) => byId[id]);
  const svc = Boolean(model?.remote?.ollama);
  return LIMITS.filter((l) => !l.tune && (svc ? !(l.id === 'thinking' || l.group === 'Search') : !l.model) && (!own || l.id === 'context' || OWN_ROWS.includes(l.id)));
}

// ---------- The Tests page's control panel (its Run tab) ----------
// A run started there uses the tests' defaults (the app's, except Context: the tests run at 32k,
// so results compare) with the rows you changed on top. The runner hands the changed rows to the
// run as AGENTIC_TEST_SETTINGS (JSON); the test runners, runHeadless and the test record read them.
export const TEST_CTX = 32768;
export const testDefaults = (model) => ({ ...defaultLimits(model), context: TEST_CTX });
// The changed rows a run was given, or null.
export function testSettings(env = process.env) {
  let v = null;
  try { v = JSON.parse(env.AGENTIC_TEST_SETTINGS || 'null'); } catch { return null; }
  return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? v : null;
}
// All the limits of such a run on `model`: the tests' defaults, the changed rows on top (a value out
// of a row's range is left at its default, as in settings.json). null when it was given none.
export function testLimits(model, settings = testSettings()) {
  if (!settings) return null;
  const out = readLimits({ limits: settings }, model);
  if (!out.context) out.context = TEST_CTX;
  return out;
}
// What the Run tab's panel shows for each model: /effort's rows with their steps, how each reads
// and what it costs (with `freeBytes` free for the run), the effort levels, and the tests' defaults.
// Context's note depends on the Search rows (their models sit beside it): one per embedder × reranker.
export function panelData(models, { freeBytes = null } = {}) {
  const out = {};
  for (const model of models) {
    const defs = testDefaults(model);
    const env = (values) => ({ model, values, freeBytes, effortOn: true, searchBytes: (v) => searchBytes([EMBEDDERS[v.embedder], RERANKERS[v.reranker]].filter(Boolean), () => false) });
    const pairs = ['off', ...Object.keys(EMBEDDERS)].flatMap((em) => ['off', ...Object.keys(RERANKERS)].map((rr) => [em, rr]));
    const rows = LIMITS.filter((l) => !l.model).map((l) => ({ id: l.id, label: l.label, group: l.group ?? 'Limits', def: defs[l.id],
      steps: l.steps(model).filter((v) => !(l.id === 'context' && v === 0)).map((v) => ({ v, show: showLimit(l.id, v), note: limitNote(l.id, env({ ...defs, [l.id]: v })),
        ...(l.id === 'context' ? { bySearch: Object.fromEntries(pairs.map(([em, rr]) => [`${em}|${rr}`, limitNote('context', env({ ...defs, context: v, embedder: em, reranker: rr }))])) } : {}) })) }));
    const levels = (model.thinkingLevels ?? []).map((lv) => ({ id: lv.id, show: lv.label ?? lv.id, note: effortNote(lv, defs.thinking, model) }));
    out[model.id] = { rows, levels, defs };
  }
  return out;
}

// What goes into settings.json: only the limits moved off their default.
// keep: rows saved before that this save left alone. They stay saved even when
// they match this model's default, because a big model's defaults are not this
// Mac's (Steps 80 picked on Qwen is still 80 after a save on a big model).
export function limitsToSave(values, model, keep = {}) {
  const d = defaultLimits(model);
  return Object.fromEntries(LIMITS.filter((l) => !l.derived && (values[l.id] !== d[l.id] || (keep[l.id] !== undefined && keep[l.id] === values[l.id]))).map((l) => [l.id, values[l.id]]));
}


// One step down (dir -1) or up (+1). A value between steps (typed into
// settings.json by hand) goes to the next step that way. Trim stays below
// Summarize.
export function moveLimit(values, id, dir, model) {
  const l = byId[id];
  const steps = l.steps(model);
  const v = values[id];
  // A named choice moves along its list; a number to the next step that way.
  const next = l.choice ? steps[steps.indexOf(v) + dir] : dir > 0 ? steps.find((s) => s > v) : [...steps].reverse().find((s) => s < v);
  if (next === undefined) return values;
  // Preset sets the sampling rows; a sampling row moved by hand makes it whatever they now match (Custom).
  if (id === 'preset') return { ...values, ...PRESETS[next].values, preset: next };
  const out = { ...values, [id]: next };
  if (id === 'trimAt' && out.trimAt >= out.summarizeAt) return values;
  if (id === 'summarizeAt' && out.trimAt >= out.summarizeAt) return values;
  if (SAMPLING_ROWS.includes(id) && 'preset' in values) out.preset = presetOf(out);
  return out;
}

export const showLimit = (id, v) => byId[id].show(v);
export const limitNote = (id, env) => byId[id].note(env.values[id], env);
export const isDefault = (id, values, model) => values[id] === byId[id].def(model);

// What changed between two sets of values, for the note after a save.
export function limitChanges(before, after) {
  return LIMITS.filter((l) => !l.derived && before[l.id] !== after[l.id]).map((l) => ({ id: l.id, label: l.label, from: l.show(before[l.id]), to: l.show(after[l.id]), restart: !!l.restart }));
}

// The model with its thinking cap moved: the server's --reasoning-budget,
// the flows' token room and the agent's reply room all read thinkingBudget.
// `model` is always the registry's (its budget is the default); the copy goes
// to the agent and the server only.
// A model on a service also takes its own Reply length (replyTokens: the agent's num_predict) and
// sampling (Temperature, Presence penalty, and /tune's Top-p, Top-k, Repeat penalty) from here; 'own'
// leaves the service's. Its own instructions (/tune's, values.notes) go with it as ownNotes.
export function modelWithLimits(model, values) {
  let out = model;
  const want = values?.thinking;
  // A cap picked here holds at every level (thinkingFixed); 0 is auto. A model on a service keeps its own (the row is
  // not shown there, and hearth's HEARTH_THINK is the owner's "Cut at 2k": a cap saved for this Mac had reached it).
  if (want && !model.remote) out = { ...out, thinkingBudget: want, thinkingFixed: true };
  const s = {};
  if (typeof values?.temperature === 'number') s.temperature = values.temperature;
  if (typeof values?.presence === 'number') s.presence_penalty = values.presence;
  if (typeof values?.topP === 'number') s.top_p = values.topP;
  if (typeof values?.topK === 'number') s.top_k = values.topK;
  if (typeof values?.repeatPenalty === 'number') s.repeat_penalty = values.repeatPenalty;
  if (Object.keys(s).length) out = { ...out, sampling: { ...out.sampling, ...s }, thinkingSampling: { ...out.thinkingSampling, ...s } };
  if (values?.replyTokens) out = { ...out, replyTokens: values.replyTokens };
  const mine = !values?.notesOf || values.notesOf === model?.remote?.model;
  const notes = mine ? cleanNotes(values?.notes) : '';
  if (notes || out.ownNotes) out = { ...out, ownNotes: notes || undefined };
  const toolsOff = mine ? cleanToolsOff(values?.toolsOff) : [];
  if (toolsOff.length || out.toolsOff) out = { ...out, toolsOff: toolsOff.length ? toolsOff : undefined };
  return out;
}

// The search's rows (they take effect with the next message; no restart): the
// embedder and the reranker are servers of their own, started at their first
// use. Embedder Off takes it away from every search (they go by words, and
// the code search pauses); back on, one is made again where the memory or
// the code search uses it. A reranker turned off
// is stopped, to hand its memory back. A model not on this Mac is left off.
// → a note to show when a row could not take effect, else null.
//   make, ready: how a model is made and whether its files are here (tests pass their own).
export function applySearch(agent, values, { make = { embedder: (m) => new Embedder(m), reranker: (m) => new Reranker(m) }, ready = { embedder: embedderReady, reranker: rerankerReady } } = {}) {
  const e = values.embedder;
  if (e === 'off' || !EMBEDDERS[e]) {
    if (agent.embedder || agent.ranker || agent.memory?.embedder) {
      agent.embedder = null;
      agent.ranker = null;
      if (agent.memory) agent.memory.embedder = null;
      agent.codeIndex = null;
    }
  } else if (!agent.embedder && (agent.memory || agent.helpers?.has?.('rag')) && ready.embedder(EMBEDDERS[e])) {
    // Only where one is used (the memory, or the code search), as at start:
    // with both off, the focused paths keep choosing their file by words.
    const made = make.embedder(EMBEDDERS[e]);
    agent.embedder = made;
    agent.ranker = made;
    if (agent.memory) agent.memory.embedder = made;
    agent.codeIndex = null;
  }
  agent.search = { ...(agent.search ?? {}), retriever: values.retriever ?? SEARCH.retriever };
  const r = values.reranker;
  if (!r || r === 'off' || !RERANKERS[r]) {
    agent.reranker?.stop({ keep: false }).catch(() => {});
    agent.reranker = null;
    return null;
  }
  if (agent.reranker?.model?.id === r) return null;
  agent.reranker?.stop({ keep: false }).catch(() => {});
  agent.reranker = null;
  if (!ready.reranker(RERANKERS[r])) return `${RERANKERS[r].name} is not on this Mac yet, so the reranker stays off: run coding setup (${mb(RERANKERS[r].bytes)}), then save it again in /effort.`;
  agent.reranker = make.reranker(RERANKERS[r]);
  return null;
}

// The search models these values turn on, as applySearch picks them: the
// embedder only where one is used (the memory, or the code search), the
// reranker when it is on; each only when its file is on this Mac.
export function searchModels(agent, values) {
  const e = EMBEDDERS[values.embedder], r = RERANKERS[values.reranker];
  return [
    values.embedder !== 'off' && e && (agent.memory || agent.helpers?.has?.('rag')) && embedderReady(e) ? e : null,
    values.reranker !== 'off' && r && rerankerReady(r) ? r : null,
  ].filter(Boolean);
}

// The limits the agent reads while it works (they take effect at once).
export function applyLimits(agent, values) {
  agent.maxTries = values.tries;
  agent.maxSteps = values.steps || Infinity; // 0: no limit (the Claude API)
  agent.trimAt = values.trimAt;
  agent.fullAt = values.summarizeAt;
  agent.bash = { maxLines: values.outputLines, timeoutMs: values.timeoutSecs * 1000 };
  agent.testTimeoutMs = values.timeoutSecs * 1000; // the flows' test runs
  agent.rulesRoom = values.rulesRoom;
  agent.upFront = values.upFront;
  agent.look = values.look; // Look first: from the next message
  // Thinking time (/tune): AGENTIC_THINK_BUDGET, where set, wins, as at the agent's start (budgetFromEnv);
  // auto is what the agent started with (THINK_BUDGET_SECS, or a practice run's own limit).
  if (values.thinkTime !== undefined && thinkEnv() == null) {
    agent.thinkAuto ??= agent.thinkBudgetSecs;
    agent.thinkBudgetSecs = values.thinkTime || agent.thinkAuto;
  }
  agent.syncRules?.(); // a new Rules room reads the rules again once
  // Who decides: from the next message (the prompt and the tools change with it).
  if (values.way) agent.setWay?.(values.way);
}
