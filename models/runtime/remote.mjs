// A model on another machine (/remote): its address, its API key, the SSH
// tunnel when it is reached that way, and a check that it answers. The
// terminal keeps the remote in use in settings.json ("remote"), one saved
// set-up per service ("remotes": claude, machine, openai), and each one's key
// in the macOS Keychain under its own name (keyIdOf); every call to a model
// server asks endpointOf(url) for the key and the kind of server, so the rest
// of the app keeps passing a plain url.
//   kind 'llama':  llama.cpp's llama-server (`coding serve` on the other
//                  machine, or one you started): everything works as it does
//                  on this Mac, the thinking switch and the side slot included.
//   kind 'openai': any OpenAI-compatible server (vLLM, Ollama, LM Studio,
//                  OpenRouter, OpenAI…): only the standard fields are sent.
//   kind 'claude': the Claude API, through Anthropic's Messages API and its
//                  official SDK (claude.mjs); the address defaults to Anthropic's.
//   connect 'http' | 'https' | 'ssh': 'ssh' opens `ssh -L` to the machine and
//                  talks to the model through it (no port open to the network).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { createConnection } from 'node:net';
import { basename, join } from 'node:path';
import { HOME, MODELS, isRealHome } from '../registry.mjs';
import { localAuth } from './local-key.mjs';
import { CLAUDE_HOST, CLAUDE_CTX, CLAUDE_MODELS, claudeProbe } from './claude.mjs';
import { ollamaModel, ollamaPs, ollamaCtx, floorCtx, isOutOfMemory, OPEN_KEEP } from './ollama.mjs';

export const REMOTE_KINDS = ['llama', 'openai', 'claude'];
// The address used: what was typed, or Anthropic's for a Claude API remote left blank.
const addressOf = (r) => String(r?.address ?? '').trim() || (r?.kind === 'claude' ? CLAUDE_HOST : '');
export const CONNECTS = ['http', 'https', 'ssh'];
// What a remote is, as /remote's Run on row names it: the Claude API, another
// computer running llama.cpp (coding serve), another OpenAI-compatible service, or
// hearth (19 Nov 2026, the owner: "i want to be able to add hearth as an api, i can
// only add claude"): hearth's own OpenAI-compatible door, its address and model filled
// in, so only its key (hk_…, from hearth's Tools → API page) is typed, and the other
// service keeps its own set-up.
export const REMOTE_SOURCES = ['claude', 'machine', 'openai', 'hearth'];
export const HEARTH_ADDRESS = 'https://employee.hearth.monster/door/v1';
export const HEARTH_MODEL = 'hearth';
// hearth, as hearth (20 Nov 2026, the owner, after a task took 5 minutes and failed: "ensure that 2b,4b, 9b and 27b are
// all used, based on avaiblilty ... there should be no waiting"; picks: thinking Medium, a 128k window, side jobs on the
// 2b, a second opinion on the 9b, helpers on the 4b). Its door answers like Ollama, so it is talked to that way, but:
// - it said every model could only do plain completion (an older door), so its own 27b is taken as one that thinks and
//   uses tools whatever it says, and every call says how much to think (82% of what it wrote was thinking nobody set);
// - its small models go by size (hearth-2b, hearth-4b, hearth-9b, listed by a door that has them), and a call names a
//   list, first choice first: the door gives it whichever is free, so it waits only when all of them are busy;
// - a side job or a helper's step says so (X-Hearth-Job: side) and runs beside the conversation's step instead of in its
//   place (one job at a time a key, the newest winning, took the conversation's steps twice in one evening);
// - the window is HEARTH_CTX by default, so a conversation the 27b no longer holds is read again in about 6 minutes at worst.
// 7 Dec 2026 (the owner: "its still at 131 and needs to be at 64k"): hearth's 27b was loaded with a 65,536 window and the
// door refused past it (keys at 65,536, the owner's word that morning: "the cap is correct"); at 131,072 the window
// showed "of 128k" and planned for room hearth did not have.
// 12 Dec 2026 (the owner: "raise it to 131 as the default now / ensure i can change it here fully, based on hearth"):
// back to 131,072 as the DEFAULT, and the most it takes is hearth's own word, not a constant. The door's /api/show says
// the window this key can use (the longest copy's, kept to the key's own: shared/agent.mjs showOf), so a key held at
// 65,536 still shows 64k as its most and plans for 64k, and one at 200,000 shows up to 200,000 (hearthWindowOf).
export const HEARTH_CTX = 131_072;
// The most hearth takes for this key: what its door says the model holds (ollama.ctx), else the default above.
export const hearthWindowOf = (o) => (Number(o?.ctx) > 0 ? Number(o.ctx) : HEARTH_CTX);
export const HEARTH_SIZES = ['hearth-2b', 'hearth-4b', 'hearth-9b'];
// hearth's agents as a tool asks for them (hearth's API page: hearth Lite, hearth, hearth Code). A key made for them
// lists the `ask` names; a key without agents lists hearth/<mode> and the GPU tags. Connect maps both, and never asks
// for a name the door did not list.
// What a model is called on screen, by the name hearth's door gives for the model that answered: hearth 3.0 for its 27b
// file (8 Dec 2026), arie 1.1 for Qwen 4 and the door's arie names (15 Dec 2026, the owner: "ensure arie 1.1 has all of
// the same labels that hearth 3.0 has … and it doesnt show qwen"). The window's page keeps the same list (ui.html
// shownModel); shown-names.test.mjs holds the two together. Any other name stays as it is.
// hearth 4.0 (16 Dec 2026): the door renamed arie 1.1 to hearth-4.0 in 0.8.693; every old spelling is the same model and is shown so.
export const SHOWN_NAMES = [
  [/^bonsai-2\.5:27b\b/i, 'hearth 3.0'],
  [/^(?:qwen4:35b-a3b\b|arie(?:[-\s]?1\.1)?$|hearth[-\s]?4(?:\.0)?$)/i, 'hearth 4.0'],
];
export const shownName = (m) => { const s = String(m ?? '').trim(); for (const [re, n] of SHOWN_NAMES) if (re.test(s)) return n; return m; };
export const HEARTH_AGENTS = [
  { ask: 'hearth-lite', name: 'hearth Lite', aliases: ['hearth/lite'] },
  { ask: 'hearth', name: 'hearth', aliases: ['hearth/oto'] },
  { ask: 'hearth-code', name: 'hearth Code', aliases: ['hearth/code'] },
];
const foldHearth = (n) => String(n ?? '').trim().toLowerCase().replace(/:latest$/i, '').replace(/[\s_]+/g, '-');
export function hearthAgentOf(id) {
  const s = foldHearth(id);
  return HEARTH_AGENTS.find((a) => foldHearth(a.ask) === s || a.aliases.some((x) => foldHearth(x) === s)) ?? null;
}
export function hearthName(id) {
  const a = hearthAgentOf(id);
  if (a) return a.name;
  const size = foldHearth(id);
  return HEARTH_SIZES.includes(size) ? size : String(id ?? '');
}
// The door's own ids that are hearth's agents, in HEARTH_AGENTS order. An alias is used only when the ask is not listed.
export function hearthModelsOf(ids = []) {
  const list = (ids ?? []).filter(Boolean);
  const out = [];
  for (const a of HEARTH_AGENTS) {
    const exact = list.find((id) => foldHearth(id) === foldHearth(a.ask));
    const alias = list.find((id) => a.aliases.some((x) => foldHearth(x) === foldHearth(id)));
    const hit = exact || alias;
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}
// A name with its server (hearth@poseidon-seats, the door's modelRef) keeps the server (21 Nov 2026, the hearth fit audit:
// Connect gave back plain "hearth", so a run named for one server went wherever the door sent it).
// The same model under another spelling (15 Dec 2026, the "update memory" 404 on arie 1.1): the window's "arie 1.1", the door's
// "arie-1.1" and the file's qwen4:35b-a3b are one model. By its folded name, else by the name the screen gives it (SHOWN_NAMES).
const sameModel = (a, b) => foldHearth(a) === foldHearth(b) || (shownName(a) !== a && shownName(a) === shownName(b));
// The door's own name for the model asked (with its server, when one was named), or null when this list doesn't have it.
export function findHearthModel(ids = [], preferred = '') {
  const agents = hearthModelsOf(ids);
  const asked = String(preferred ?? '').trim();
  const at = asked.lastIndexOf('@');
  const want = at > 0 ? asked.slice(0, at) : asked;
  const server = at > 0 && at < asked.length - 1 ? asked.slice(at) : '';
  if (!want) return null;
  const mapped = agents.find((id) => foldHearth(id) === foldHearth(want) || (hearthAgentOf(want) && hearthAgentOf(id) === hearthAgentOf(want)));
  if (mapped) return `${mapped}${server}`;
  // Listed under another spelling (the door's "hearth-4.0" for the window's "arie 1.1"): the door's own.
  const same = ids.find((id) => sameModel(id, want));
  return same ? `${same}${server}` : null;
}
export function pickHearthModel(ids = [], preferred = '') {
  const agents = hearthModelsOf(ids);
  return findHearthModel(ids, preferred) || agents.find((id) => hearthAgentOf(id)?.ask === HEARTH_MODEL) || agents[0] || pickRemoteModel(ids);
}
// What the door is asked for a size's job. Only hearth 3.0 (11 Dec 2026, the owner: "agentic coder should only be using hearth
// 3.0 // ensure the m2 and m4 agentic coder only use hearth 3.0"): hearth's 2b, 4b and 9b were removed on 10 Dec, so a size's job
// asks for hearth's own name and nothing else. It still goes as a side job (client.mjs: its name is not the conversation's), so it
// runs beside the conversation's step, as before. Until then each size asked for itself, then the other sizes, then hearth.
// Then the 9b (16 Dec 2026, the owner: side jobs to the 9b, never hearth 3.0): every size's job asks for hearth's 9b, then the
// conversation's own model (hearthList): when the 9b's seats are busy, too small for the job (32,768 each) or not on the key,
// the door gives it to hearth 4.0. Until then each went to hearth's 27b, which waited minutes in line behind other tools on Oceanus.
export const HEARTH_ORDER = {
  'hearth-2b': ['hearth-9b'],
  'hearth-4b': ['hearth-9b'],
  'hearth-9b': ['hearth-9b'],
};
// Which size does each helper job on hearth (client.mjs `use`), when no profile sends the job to hearth by name.
// worker and lookup (22 Nov 2026, the owner: "ensure the same process and everything, is inside of the agentic coder … make
// sure the agentic coder uses all models correctly"; their picks: everything hearth 3.0 does, 3.0's jobs with today's kept):
// hearth 3.0 gives an answer one helper for each small size, the 9b may change files and run the tests, the 4b searches and
// reads, the 2b looks one thing up. Until then every helper here went to the 4b's list and in two days of the owner's
// windows the 9b and the 4b were never asked once. The second opinion stays on the 9b and the summaries on the 2b.
// 16 Dec 2026 (the to-do's #5, the owner: "tidy the leftovers"): no job names the 2b, gone from hearth since 10 Dec; the
// small ones on the 4b. Each size's list is the 9b, then the conversation's own model (HEARTH_ORDER, hearthList).
// 16 Dec 2026 (the owner: "i want to remove the 4b and just use the 9b instead, in its place"): the 4b is gone from hearth; every job
// names the 9b. hearth-4b stays in HEARTH_SIZES and HEARTH_ORDER only so an older door's list still reads.
export const HEARTH_JOBS = { side: 'hearth-9b', btw: 'hearth-9b', review: 'hearth-9b', helpers: 'hearth-9b', worker: 'hearth-9b', lookup: 'hearth-9b' };
// /btw on hearth (13 Dec 2026, the owner: "Bonsai 2 4b" for side questions, "add it to posidean too, as seats"): the one job
// that may leave hearth 3.0. Poseidon runs bonsai-2:4b in 2 seats of 32,768 for it, and the door is asked for this list, first
// choice first: the 4b, else (both seats busy, or the 4b gone) hearth's own 27b. As a list it passes hearthList untouched, so
// HEARTH_ORDER keeps every other job on hearth 3.0. Measured that day on the live door, a 3,157-token side question: first word
// 0.9-5.7 s, whole answer 3-8 s on the 4b; the 27b, asked the old way, first tried a 2b that was gone for 8 s and asked again.
// 16 Dec 2026: then the 9b, never the 27b (the conversation's own model is added after them, hearthList). Later that day the 4b
// left hearth (the owner: "remove the 4b and just use the 9b instead, in its place"): the 9b alone, 6 seats on Poseidon.
export const HEARTH_BTW = 'hearth-9b';
// The window /btw's call names on hearth: the 9b's seats hold 32,768 each.
export const HEARTH_BTW_CTX = 32_768;
// The job of each kind of helper the Agent tool starts on hearth (agent.mjs runHelper): general → the 9b, explore → the
// 4b, lookup → the 2b. Each goes to the door as hearth 3.0 alone (HEARTH_ORDER, since 11 Dec 2026).
export const HEARTH_HELPERS = { general: 'worker', explore: 'helpers', lookup: 'lookup' };
// A model as the door is asked for it: a size becomes its list (only the sizes this door has, and hearth's own name), any
// other name stays as it is. sizes: the sizes the door listed (ep.hearthSizes).
// ids: every name the door listed for this key at Connect (ep.hearthIds). With them, a name the key can't use is left out of
// the list, and when none is left the call goes to own, the conversation's own model (15 Dec 2026, the owner's "update memory"
// on arie 1.1: the memory save, a side job, asked for hearth's 27b, and a key made for arie and the small models answered
// 404 "This key is for arie 1.1 and hearth's small models" after every answer). A name with its server (hearth@poseidon)
// counts by its name; arie 1.1's spellings count as one (sameModel).
const onKey = (name, ids) => { const base = String(name).replace(/@[^@]*$/, ''); return ids.some((id) => sameModel(id, base)); };
export function hearthList(model, sizes = HEARTH_SIZES, { ids = [], own = null } = {}) {
  const order = HEARTH_ORDER[String(model ?? '').toLowerCase()];
  const ownName = own && !HEARTH_SIZES.includes(foldHearth(own)) ? own : null;
  if (order) {
    // A size's job: the sizes the door has and the key lists, then the conversation's own model.
    const first = order.filter((n) => sizes.includes(n) && (!ids?.length || onKey(n, ids)));
    const list = [...new Set([...first, ...(ownName ? [ownName] : [])])];
    return list.length ? list.join(',') : (own || model);
  }
  if (!ids?.length) return model;
  const names = String(model ?? '').split(',').map((n) => n.trim()).filter(Boolean);
  if (!names.length) return model;
  const ok = names.filter((n) => onKey(n, ids));
  // A list (/btw's) ends with the conversation's own model, so a busy small one never leaves it waiting.
  if (names.length > 1) return [...new Set([...ok, ...(ownName ? [ownName] : [])])].join(',') || model;
  if (ok.length) return model;
  return own || model;
}
// The door's 404 for a name its key doesn't cover, in plain words (the owner saw "remote model server … 404: {"error":"This key
// is for …"}" after every answer): what was asked, what the key can use (the door's own "Ask for …" list), and where to change it.
// null: any other 404.
export function keyListRefusal(status, text, asked) {
  if (status !== 404) return null;
  let words = '';
  try { const j = JSON.parse(text); words = String((typeof j?.error === 'string' ? j.error : j?.error?.message) ?? ''); } catch { words = String(text ?? ''); }
  if (!/^This key is for /.test(words.trim())) return null;
  const can = /Ask for (.+?)\.?\s*$/.exec(words.trim())?.[1] ?? '';
  return `this key can't use ${String(asked ?? '').split(',').join(' or ')}${can ? `; it can use ${can}` : ''} · /remote changes the key`;
}
// What hearth's 27b does: thinks and uses tools. An older door said "completion" only, for every model.
// hearth's levels (its door takes off, low, medium and high; its High is the model's xhigh), by the connection, not the
// model's name ("hearth@poseidon" is hearth too: matched by name, it fell to the generic Off/On and ran with no thinking).
// Steps a request on hearth: 40, then 80 (21 Nov 2026), then 300 (25 Nov, the owner: "i need it to be able to do everything alone";
// at 80 a long job stopped and waited), then no limit (3 Dec 2026, the owner: "there shouldnt be a limit on the time it takes to do
// things", and "what will make it always complete its job?"): a request runs until it is done, or esc stops it. 0 = no limit.
export const HEARTH_STEPS = 0;
const HEARTH_LEVELS = [
  { id: 'off', label: 'Off', effort: null, note: 'answers straight away' },
  { id: 'low', label: 'Low', effort: 'low', note: 'thinks briefly first' },
  { id: 'medium', label: 'Medium', effort: 'medium', note: "thinks for a while first · hearth's own default" },
  { id: 'high', label: 'High', effort: 'high', note: "thinks longest first · hearth's xhigh, the slowest" },
];
// The most a step on hearth thinks before the app stops it, keeps the thought and has it act (agent-model.mjs overThought,
// keepPlan). 7 Dec 2026, the owner's pick "Cut at 2k, keep the thought": at the generic 4,096 one afternoon's task had 12
// steps cut at about 4,900 tokens each, about 3 minutes of thinking at hearth's ~25 tokens a second, 32 minutes in all; the
// door's own cap on the key (thinkMax 2,048) does not hold on an Ollama copy such as Neptune's. At 2,048 a cut costs about
// 80 s and the thought still carries into the next step.
export const HEARTH_THINK = 2048;
export const hearthAbilities = (o) => (o ? { ...o, known: true, chat: true, tools: true, thinking: true } : o);
// A remote saved before the Run on row has no source: its kind says which.
export const sourceOf = (r) => (REMOTE_SOURCES.includes(r?.source) ? r.source : r?.kind === 'claude' ? 'claude' : r?.kind === 'openai' ? 'openai' : 'machine');
// The name its key is kept under: its service's (a key saved before is under 'default').
export const keyIdOf = (r) => r?.keyId || 'default';
// llama-server's own default port (and `coding serve`'s).
export const SERVE_PORT = 8080;
export const DEFAULT_REMOTE = { use: false, address: '', port: null, connect: 'http', kind: 'llama', model: '', context: 0, key: false, keyEnd: '' };

// ---- the address -------------------------------------------------------------------------------

// What was typed in the Address row: an IP or a name, with or without a
// scheme, a port and a path ("192.168.1.40", "gpu:8080", or a hosted API's
// address with https:// and /api/v1 after its name). The path loses a last
// "/v1": the calls add it.
export function parseAddress(text) {
  let t = String(text ?? '').trim();
  if (!t) return null;
  // A bare IPv6 address ("fd12::5"): its port goes in the Port row.
  if (/^[0-9a-f]*:[0-9a-f:]*:[0-9a-f.]*$/i.test(t)) t = `[${t}]`;
  const m = /^([a-z][a-z0-9+.-]*):\/\//i.exec(t);
  const scheme = m ? m[1].toLowerCase() : null;
  if (scheme && scheme !== 'http' && scheme !== 'https') return null;
  let u;
  try { u = new URL(scheme ? t : `http://${t}`); } catch { return null; }
  if (!u.hostname || u.username || u.password || u.search || u.hash) return null;
  const path = u.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  return { scheme, host: u.hostname.replace(/^\[|\]$/g, ''), port: u.port ? Number(u.port) : null, path };
}

// A host on this Mac, the home network, a VPN like Tailscale, or a .local
// name: plain http to it never crosses the internet.
export function isPrivateHost(host) {
  const h = String(host ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return false;
  if (h === 'localhost' || /\.(local|lan|home\.arpa|internal|ts\.net)$/.test(h) || !h.includes('.') && !h.includes(':')) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254);
  }
  return h === '::1' || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h);
}

// The owner's own other computer: coding serve (llama.cpp) reached at a private address or over SSH.
// Facts about the user go in full only there (terminal opening.mjs); an Ollama service on the home
// network, any OpenAI-compatible service and the Claude API are someone else's machine (3 Oct 2026).
export const ownMachine = (r) => r?.kind === 'llama' && (r.connect === 'ssh' || isPrivateHost(parseAddress(addressOf(r))?.host ?? ''));
// A service on this very Mac (an Ollama started here, at localhost:11434): its model is not on another
// machine, and the remote instructions say so (terminal prompt.mjs). Over SSH it is another machine.
export const onThisMac = (r) => r?.kind !== 'claude' && r?.connect !== 'ssh' && /^(localhost|127(\.\d{1,3}){3}|::1)$/i.test(parseAddress(addressOf(r))?.host ?? '');
// Models on a service with settings of their own, by the name the service knows them by (27 Oct 2026, the
// owner's picks for Bonsai 2 9B on this Mac's Ollama). rules: the instructions it gets when settings.json
// "instructions" is auto (terminal prompt-files.mjs rulesSetOf): the local set, written for the small models
// on this Mac, where every other model on a service gets the remote set ("Only Bonsai switches"; on the remote
// set it tried the design guide as DESIGN.md three times in one run and never read it). steps: /effort's
// default Steps per request (terminal limits.mjs; at 40 its notes page ran out of steps at 11 minutes, at 120
// it finished in 36). A row saved in /effort still wins.
export const OWN_REMOTES = [{ match: /^bonsai-2(\.5)?(:|$)/i, rules: 'local', steps: 120 }];

// An SSH destination as ssh takes it: a name from ~/.ssh/config, host or
// user@host (a port goes in the config). Never an option ("-o…").
export const validSshDest = (dest) => /^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9._:[\]-]+$/.test(String(dest ?? '')) && !String(dest).startsWith('-');

// Where the calls go for a remote reached directly (http/https); null when the address is not usable.
export function directUrl(r) {
  const a = parseAddress(addressOf(r));
  if (!a) return null;
  // The Claude API is https only (an http:// typed in full, a local stand-in say, is taken as typed).
  const scheme = a.scheme ?? (r.connect === 'https' || r.kind === 'claude' ? 'https' : 'http');
  const port = a.port ?? r.port ?? (r.kind === 'llama' && !a.scheme ? SERVE_PORT : null);
  const host = a.host.includes(':') ? `[${a.host}]` : a.host;
  return `${scheme}://${host}${port ? `:${port}` : ''}${a.path}`;
}

// The remote in one short name for the screen: the host (and port when it is not the usual).
export function remoteLabel(r) {
  const address = addressOf(r);
  if (!address) return 'no address';
  if (r.connect === 'ssh' && r.kind !== 'claude') return `${address} (ssh)`;
  const a = parseAddress(address);
  if (!a) return address;
  const port = a.port ?? r.port;
  return `${a.host}${port && port !== SERVE_PORT ? `:${port}` : ''}`;
}

// What is wrong with a remote before anything is sent: one plain sentence, or null.
export function remoteProblem(r) {
  if (!addressOf(r)) return 'it has no address yet';
  if (r.kind === 'claude' && r.connect === 'ssh') return 'the Claude API is reached over https, not an SSH tunnel (Connect: https)';
  if (r.connect === 'ssh') {
    if (!validSshDest(r.address.trim())) return 'the SSH address should be a name from ~/.ssh/config, host or user@host';
    return null;
  }
  const a = parseAddress(addressOf(r));
  if (!a) return 'the address is not an IP, a name or an http(s) address';
  if (r.port != null && !(Number.isInteger(r.port) && r.port > 0 && r.port < 65536)) return 'the port should be a number from 1 to 65535';
  return null;
}

// Kept so the form, Connect and Doctor still call one place. Open http to an
// address on the internet is allowed (a keyed server of yours); the form does
// not warn.
export function remoteRisk(_r) {
  return null;
}

// ---- the endpoints: key and kind by address -----------------------------------------------------

const ENDPOINTS = new Map();
const norm = (url) => String(url ?? '').replace(/\/+$/, '');
// ep: { remote (on another machine), kind: 'llama' | 'openai', key, model (the name the server wants), label }
export function setEndpoint(url, ep) { ENDPOINTS.set(norm(url), { ...ep }); }
export function dropEndpoint(url) { ENDPOINTS.delete(norm(url)); }
export const endpointOf = (url) => (url ? ENDPOINTS.get(norm(url)) ?? null : null);
export function authHeaders(url) {
  const key = endpointOf(url)?.key;
  return key ? { authorization: `Bearer ${key}` } : localAuth(url);
}
// A call to a model server with its key, when it has one.
export function modelFetch(url, path, init = {}) {
  return fetch(`${norm(url)}${path}`, { ...init, headers: { ...(init.headers ?? {}), ...authHeaders(url) } });
}

// ---- the key ------------------------------------------------------------------------------------

// Kept in the macOS Keychain (never in settings.json, the logs, or a saved
// conversation). AGENTIC_REMOTE_KEY wins over it (a script, a test);
// AGENTIC_REMOTE_KEYSTORE=file keeps it in ~/.agentic-coder/remote-keys.json
// (readable by you only), which is also the fallback off macOS.
// The Keychain is the whole Mac's, not a home's: a copy of the app with a home of its own (a test, a preview, a
// worktree's try-out) had written its keys over yours there (12 Oct 2026: the Claude key in the Keychain was not
// the one settings.json named, and the owner kept typing it in again). Such a copy keeps its keys in its own key
// file, and reads yours from the Keychain when it has none of its own (`readsYours`), never writing them.
// AGENTIC_REMOTE_KEYSTORE=keychain is the Keychain whatever the home.
const SERVICE = 'agentic-coder-remote';
const SECURITY = '/usr/bin/security';
const keyFile = () => join(HOME, 'remote-keys.json');
const hasKeychain = () => process.platform === 'darwin' && existsSync(SECURITY);
export const keyStore = () => {
  const asked = process.env.AGENTIC_REMOTE_KEYSTORE;
  if (asked === 'file' || !hasKeychain()) return 'file';
  return asked === 'keychain' || isRealHome() ? 'keychain' : 'file';
};
// A copy with a home of its own reads your keys when it has none: never in a test run (bun test sets NODE_ENV
// for every process it starts), never with the key file asked for, and not with AGENTIC_YOUR_KEYS=off.
export const readsYours = () => keyStore() === 'file' && hasKeychain() && !process.env.AGENTIC_REMOTE_KEYSTORE
  && process.env.NODE_ENV !== 'test' && process.env.AGENTIC_YOUR_KEYS !== 'off';
const fromKeychain = (id) => {
  const r = spawnSync(SECURITY, ['find-generic-password', '-a', id, '-s', SERVICE, '-w'], { encoding: 'utf8', timeout: 10_000 });
  return r.status === 0 ? r.stdout.replace(/\n$/, '') || null : null;
};
const fromFile = (id) => { try { return JSON.parse(readFileSync(keyFile(), 'utf8'))[id] ?? null; } catch { return null; } };
// A key the server can take in a header: printable, no spaces or line breaks.
export const validKey = (key) => typeof key === 'string' && /^[\x21-\x7e]{1,4096}$/.test(key);

// AGENTIC_REMOTE_KEY stands in for any remote's key (not a web search service's, an MCP server's, nor the
// Claude Admin key /usage reads the bill with).
const envKey = (id) => (process.env.AGENTIC_REMOTE_KEY && !/^(search|mcp)-|^claude-admin$/.test(String(id)) ? process.env.AGENTIC_REMOTE_KEY : null);
export function readKey(id = 'default') {
  if (envKey(id)) return envKey(id);
  if (keyStore() === 'keychain') return fromKeychain(id);
  return fromFile(id) ?? (readsYours() ? fromKeychain(id) : null);
}

// label: what Keychain Access shows for it (the web search keys have their own).
export function saveKey(key, id = 'default', label = 'Agentic Coder remote model') {
  if (!validKey(key)) throw new Error('an API key is one line of letters, digits and symbols, with no spaces');
  if (keyStore() === 'keychain') {
    // Through security's own command line (-i), so the key is never in a
    // process's arguments, which any program on the Mac can list.
    const q = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    spawnSync(SECURITY, ['-i'], { input: `add-generic-password -U -a ${q(id)} -s ${q(SERVICE)} -l ${q(label)} -w ${q(key)}\n`, encoding: 'utf8', timeout: 10_000 });
    if (readKey(id) !== key && !envKey(id)) throw new Error('the Keychain did not keep the key');
    return 'keychain';
  }
  let all = {};
  try { all = JSON.parse(readFileSync(keyFile(), 'utf8')); } catch {}
  all[id] = key;
  mkdirSync(HOME, { recursive: true });
  writeFileSync(keyFile(), `${JSON.stringify(all)}\n`, { mode: 0o600 });
  chmodSync(keyFile(), 0o600);
  return 'file';
}

export function removeKey(id = 'default') {
  if (keyStore() === 'keychain') { spawnSync(SECURITY, ['delete-generic-password', '-a', id, '-s', SERVICE], { stdio: 'ignore', timeout: 10_000 }); return; }
  try {
    const all = JSON.parse(readFileSync(keyFile(), 'utf8'));
    delete all[id];
    writeFileSync(keyFile(), `${JSON.stringify(all)}\n`, { mode: 0o600 });
  } catch {}
}

// A secret longer than a key, kept the same way (an MCP server's sign-in: its client and its tokens,
// as JSON). Stored as base64url, one line, so it goes through security's command line like a key.
const SECRET_MAX = 32 * 1024;
export function saveSecret(text, id, label = 'Agentic Coder') {
  const b64 = Buffer.from(String(text), 'utf8').toString('base64url');
  if (b64.length > SECRET_MAX) throw new Error('that is too long to keep');
  if (keyStore() === 'keychain') {
    const q = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    spawnSync(SECURITY, ['-i'], { input: `add-generic-password -U -a ${q(id)} -s ${q(SERVICE)} -l ${q(label)} -w ${q(b64)}\n`, encoding: 'utf8', timeout: 10_000 });
    if (readSecret(id) !== String(text)) throw new Error('the Keychain did not keep it');
    return 'keychain';
  }
  let all = {};
  try { all = JSON.parse(readFileSync(keyFile(), 'utf8')); } catch {}
  all[id] = b64;
  mkdirSync(HOME, { recursive: true });
  writeFileSync(keyFile(), `${JSON.stringify(all)}\n`, { mode: 0o600 });
  chmodSync(keyFile(), 0o600);
  return 'file';
}
export function readSecret(id) {
  let b64 = null;
  if (keyStore() === 'keychain') b64 = fromKeychain(id);
  else b64 = fromFile(id) ?? (readsYours() ? fromKeychain(id) : null);
  if (!b64) return null;
  try { return Buffer.from(b64, 'base64url').toString('utf8'); } catch { return null; }
}

// The end of a key, for the form (••••3f9a): enough to tell two keys apart.
export const keyEnd = (key) => (key && key.length >= 12 ? key.slice(-4) : '');

// ---- the SSH tunnel -----------------------------------------------------------------------------

const TUNNEL_PORTS = [17650, 17699];
// No password prompt (the window cannot show one): a key or the ssh agent,
// as `ssh <dest>` in Terminal would use. The tunnel ends when this app does.
export function sshArgs({ dest, remotePort, localPort }) {
  return ['-N', '-T', '-o', 'ExitOnForwardFailure=yes', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3',
    '-L', `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`, '--', dest];
}

const portOpen = (port) => new Promise((resolve) => {
  const sock = createConnection({ port, host: '127.0.0.1' });
  sock.once('connect', () => { sock.destroy(); resolve(true); });
  sock.once('error', () => resolve(false));
});

// Opens `ssh -L` to the remote; answers { url, port, stop() } once the
// local end takes connections, or throws with what ssh said.
export async function openTunnel({ dest, remotePort = SERVE_PORT, ssh = 'ssh', timeoutMs = 20_000 }) {
  if (!validSshDest(dest)) throw new Error('the SSH address should be a name from ~/.ssh/config, host or user@host');
  let localPort = TUNNEL_PORTS[0];
  while (await portOpen(localPort)) { localPort++; if (localPort > TUNNEL_PORTS[1]) throw new Error(`no free port for the tunnel between ${TUNNEL_PORTS.join(' and ')}`); }
  const child = spawn(ssh, sshArgs({ dest, remotePort, localPort }), { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  child.stderr.on('data', (d) => { said = `${said}${d}`.slice(-600); });
  let exited = null;
  child.once('exit', (code) => { exited = code ?? 1; });
  child.once('error', (e) => { exited = 1; said = e.message; });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (exited !== null) throw new Error(`ssh to ${dest} stopped: ${said.trim().split('\n').filter(Boolean).at(-1) ?? `code ${exited}`}`);
    if (await portOpen(localPort)) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (exited === null && !(await portOpen(localPort))) { child.kill(); throw new Error(`ssh to ${dest} did not connect in ${Math.round(timeoutMs / 1000)} s`); }
  // The tunnel ends with this app; a stopped one takes its exit hook with it (a reconnect makes a new one).
  const onExit = () => { try { child.kill('SIGTERM'); } catch {} };
  process.once('exit', onExit);
  const stop = () => { process.off('exit', onExit); onExit(); };
  return { url: `http://127.0.0.1:${localPort}`, port: localPort, child, stop, alive: () => exited === null };
}

// ---- the check ----------------------------------------------------------------------------------

async function getJson(url, path, { key, signal, timeoutMs }) {
  const t = AbortSignal.timeout(timeoutMs);
  const res = await fetch(`${norm(url)}${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: signal ? AbortSignal.any([signal, t]) : t });
  let body = null, text = '';
  try { text = await res.text(); body = JSON.parse(text); } catch {}
  return { status: res.status, ok: res.ok, body, text };
}

// What a 401 or 403 says (21 Nov 2026, the hearth fit audit): each was reported as "the API key was not accepted",
// whatever the service said. A run on a server whose name lookup gave hearth's public address got the web server's
// own 403 page there (hearth's API answers on its network only; no key was read), and it read as a wrong key; so did a
// paused key and a model the key doesn't reach. A 401 is the key, as before. A 403 with the service's words gives
// them; a 403 that is a web page is a server in front of the service refusing this machine's address.
// Answers { kind: 'key' | 'refused' | 'address', text } (text: what follows "it …" or stands alone after a colon).
export function refusalOf(status, text = '', { hearth = false } = {}) {
  const raw = String(text ?? '').trim();
  let words = '';
  try {
    const j = JSON.parse(raw);
    words = String((typeof j?.error === 'string' ? j.error : j?.error?.message) ?? j?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  } catch {}
  if (status === 403 && words) return { kind: 'refused', text: `it refused this request (403): ${words}` };
  if (status === 403 && /<html|<!doctype/i.test(raw)) return { kind: 'address', text: `a web server in front of it refused this machine's address (403) before any key was read${hearth ? ": hearth's API answers on hearth's network only (the VPN or the house), and this request came from outside it" : ''}` };
  return { kind: 'key', text: 'the API key was not accepted' };
}

// The sizes hearth's door lists (hearth-2b …: its /api/tags), [] on a door from before them or one that does not answer.
async function hearthSizesOf(url, key, signal) {
  try {
    const t = await getJson(url, '/api/tags', { key, signal, timeoutMs: 5000 });
    const names = (t.body?.models ?? []).map((m) => String(m.name ?? m.model ?? '').toLowerCase());
    return HEARTH_SIZES.filter((s) => names.includes(s));
  } catch { return []; }
}

// Why an Ollama service gave no word in time, from what it has loaded now (/api/ps).
const GB = (b) => (b ? `${(b / 1e9).toFixed(0)} GB` : '');
async function notLoaded({ url, key, model, bytes, limit, out }) {
  const mins = `${Math.round(limit / 60_000) || 1} min`;
  // Its size on the service's disk (the list says; the model's own entry only does once loaded).
  if (!bytes) { try { bytes = ((await getJson(url, '/api/tags', { key, timeoutMs: 4000 })).body?.models ?? []).find((m) => m.name === model)?.size ?? 0; } catch {} }
  const size = bytes ? ` (${GB(bytes)})` : '';
  let ps = [];
  try { ps = (await getJson(url, '/api/ps', { key, timeoutMs: 4000 })).body?.models ?? []; } catch {}
  // Loaded all along: a request ahead of it took longer (18 Oct 2026: a long reply in another window, and
  // the check said the model was not loaded and to pick the 0.3 GB one beside it).
  if (ps.some((m) => m.name === model)) return `no answer in ${mins}, though ${model} is loaded on the service: a request ahead of it (another window or Mac) is still running, and Ollama answers one at a time. Try again once that one ends`;
  const held = ps.filter((m) => m.name && m.name !== model);
  out.loaded = held.map((m) => m.name);
  if (!held.length) return `no answer in ${mins}: the service did not get ${model}${size} loaded. Try again in a minute, or pick a smaller model`;
  const big = held.sort((a, b) => (b.size ?? 0) - (a.size ?? 0))[0];
  // Kept for ever: its "until" is years away (Ollama's keep_alive -1).
  const forever = Date.parse(big.expires_at ?? '') - Date.now() > 365 * 86_400_000;
  return `no answer in ${mins}: the service did not load ${model}${size}. It keeps ${big.name} loaded${big.size ? ` (${GB(big.size)}${forever ? ', set to stay for ever' : ''})` : ''}, which may leave no room: pick ${big.name}, which is ready, or free the service first`;
}

const why = (e) => {
  const m = `${e?.cause?.code ?? ''} ${e?.cause?.message ?? ''} ${e?.message ?? ''}`;
  if (/Timeout|timed out|aborted/i.test(m)) return 'no answer in time';
  if (/ECONNREFUSED|Connection refused|Unable to connect/i.test(m)) return 'nothing is listening at that address and port';
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|resolve/i.test(m)) return 'that name was not found';
  if (/certificate|CERT_|self.signed|TLS|SSL/i.test(m)) return 'its https certificate was not accepted';
  if (/EHOSTUNREACH|ENETUNREACH|No route/i.test(m)) return 'that address cannot be reached from this Mac';
  if (/socket connection was closed|ECONNRESET|socket hang up|other side closed/i.test(m)) return 'it closed the connection (the server may have stopped)';
  return (e?.message ?? String(e)).slice(0, 160);
};
const timedOut = (e) => why(e) === 'no answer in time';

// The context a server gives each conversation, from what it reports: llama-server's
// /props, else a model list's own field (OpenRouter, vLLM, LM Studio, llama.cpp's meta).
const ctxOf = (m) => m?.context_length ?? m?.max_model_len ?? m?.max_context_length ?? m?.meta?.n_ctx ?? m?.meta?.n_ctx_train ?? null;

// The model an OpenAI-compatible server should be asked for when none was
// named: skip embeddings and vision if it has a text model, prefer a coder
// name and a :latest tag. One name, or null when the list is empty.
export function pickRemoteModel(ids) {
  const list = (ids ?? []).filter(Boolean);
  if (!list.length) return null;
  if (list.length === 1) return list[0];
  const skip = /embed|embedding|rerank|\bbge[-_]|e5-|minilm|nomic-embed|mxbai|gte-|arctic-embed/i;
  const vision = /llava|bakllava|moondream|minicpm-v|\bclip\b|:vision\b/i;
  const good = /coder|codeqwen|qwen|llama|gemma|mistral|phi|deepseek|starcoder|codestral|command-r|glm|kimi|hermes|dolphin|mixtral|granite|smollm|olmo|wizard|magicoder|openchat|nous|orca|falcon|vicuna|yi-|internlm|solar/i;
  const usable = list.filter((id) => !skip.test(id));
  const text = usable.filter((id) => !vision.test(id));
  const pool = text.length ? text : usable.length ? usable : list;
  let best = pool[0], bestS = -1;
  for (const id of pool) {
    let s = 0;
    if (good.test(id)) s += 10;
    // A coder beats a general model of the same family (llama4 was suggested over qwen3-coder-next, 2 Oct 2026).
    if (/coder|codestral|starcoder|codeqwen/i.test(id)) s += 5;
    if (/:latest$/.test(id) || !id.includes(':')) s += 2;
    if (/instruct|chat|-it\b/i.test(id)) s += 1;
    if (s > bestS) { bestS = s; best = id; }
  }
  return best;
}

// Whether the remote answers, with its key, and what it runs. Answers
// { ok, steps: [{ ok, text }], ctx, slots, models, model, file, ms, error, needModel }.
// reply: also ask for a two-word answer (the form's Connect), which proves the
// whole way works (a hosted model may charge a fraction of a cent for it).
// autoPick: when several models are listed and none named, pick a text/coder
// one (the CLI, connectRemote). The form passes false so you can pick from the list.
// numCtx: on an Ollama service, the context the model is to run at (the word is asked
// for at it, so the model is not loaded at the service's own just for the check).
// onStep({ steps, waiting }): told before the one word is asked for, the only long wait (a service
// may first load the model): what was found so far, and what is waited for.
// replyMs: how long the one word may take (a test gives less).
// busyMs: how long the one word may take from an Ollama model already loaded; after that it is still
// loaded, so it is ready and only busy with a request ahead of it (it answers one at a time).
export async function probe({ url, kind = 'llama', key = null, model = '', numCtx = null, reply = false, autoPick = true, signal, timeoutMs = 8000, onStep = null, replyMs = null, busyMs = 10_000, hearth = false }) {
  const steps = [];
  const out = { ok: false, steps, ctx: null, slots: 1, models: [], model: model || null, file: null, ms: null, error: null, needModel: false, vision: kind !== 'llama' };
  const fail = (text) => { steps.push({ ok: false, text }); out.error = text; return out; };
  if (kind === 'claude') return claudeProbe({ url, key, model, reply, signal, timeoutMs, why });
  const t0 = Date.now();
  try {
    if (kind === 'llama') {
      const h = await getJson(url, '/health', { signal, timeoutMs });
      if (h.status === 503) return fail('the server is up but its model is still loading; try again in a minute');
      if (!h.ok && h.status !== 401) return fail(`the address answered ${h.status}: is it a llama.cpp server? (Ollama, LM Studio, vLLM…: More → Server: OpenAI-compatible)`);
      out.ms = Date.now() - t0;
      steps.push({ ok: true, text: `reached in ${out.ms} ms` });
      const p = await getJson(url, '/props', { key, signal, timeoutMs });
      if (p.status === 401 || p.status === 403) {
        const no = refusalOf(p.status, p.text);
        return fail(no.kind !== 'key' ? no.text : key ? 'the API key was not accepted' : 'this server needs an API key');
      }
      if (!p.ok || !p.body) return fail(`it did not say what it runs (/props answered ${p.status})`);
      steps.push({ ok: true, text: key ? 'the key was accepted' : 'no key needed' });
      out.file = p.body.model_path ?? null;
      out.ctx = p.body.default_generation_settings?.n_ctx ?? null;
      out.slots = p.body.total_slots ?? 1;
      out.vision = Boolean(p.body.modalities?.vision);
      out.model = model || (out.file ? basename(out.file) : null);
      steps.push({ ok: true, text: `runs ${out.file ? basename(out.file) : 'a model'}${out.ctx ? ` · ${Math.round(out.ctx / 1024)}k context` : ''}${out.slots > 1 ? ` · ${out.slots} slots` : ''}` });
    } else {
      const r = await getJson(url, '/v1/models', { key, signal, timeoutMs });
      out.ms = Date.now() - t0;
      if (r.status === 401 || r.status === 403) {
        const no = refusalOf(r.status, r.text, { hearth });
        return fail(no.kind !== 'key' ? `reached in ${out.ms} ms, but ${no.text}` : key ? `reached in ${out.ms} ms, but the API key was not accepted` : `reached in ${out.ms} ms, but it needs an API key`);
      }
      if (!r.ok || !Array.isArray(r.body?.data)) return fail(`the address answered ${r.status} to /v1/models: is it an OpenAI-compatible server? (with a path like /api/v1 when it has one)`);
      steps.push({ ok: true, text: `reached in ${out.ms} ms${key ? ' · the key was accepted' : ''}` });
      out.models = r.body.data.map((m) => m.id).filter(Boolean);
      // Every name this key may ask for, as the door listed it (hearthList keeps a side job's list to these).
      out.listed = [...out.models];
      out.modelRows = r.body.data.filter((m) => m?.id);
      const named = String(model ?? '').trim();
      if (hearth) {
        const agents = hearthModelsOf(out.models);
        const folded = out.models.map(foldHearth);
        out.hearthAgents = agents;
        out.hearthSizes = HEARTH_SIZES.filter((s) => folded.includes(s));
        const pool = agents.length ? agents : out.models;
        const mapped = named ? findHearthModel(out.models, named) : null;
        // hearth 4.0 only (16 Dec 2026, the owner): a model named and not on this key is said in plain words, never swapped for
        // another (the window asked "arie 1.1" after the door renamed it, and ran on hearth 3.0 without a word).
        if (named && !mapped && agents.length) {
          out.models = pool;
          out.model = null;
          return fail(`this key has no ${shownName(named)}: it lists ${out.listed.slice(0, 6).map(shownName).join(', ')} · /remote picks another model`);
        }
        const listed = Boolean(mapped && out.models.includes(mapped.replace(/@[^@]*$/, '')));
        // Connect lists the agents when none is named (the form sends none while its row is the default it never picked), or
        // the named one is not on this door.
        if (!autoPick && pool.length > 1 && (!named || !listed)) {
          out.models = pool;
          out.model = null;
          out.needModel = true;
          return fail(`pick a model: it has ${pool.length} (${pool.slice(0, 3).join(', ')}${pool.length > 3 ? '…' : ''})`);
        }
        out.model = listed ? mapped : ((autoPick || pool.length === 1) ? pickHearthModel(out.models, named) : null);
        if (!out.model) {
          out.needModel = pool.length > 0;
          out.models = pool;
          return fail(pool.length
            ? `pick a model: it has ${pool.length} (${pool.slice(0, 3).join(', ')}${pool.length > 3 ? '…' : ''})`
            : 'it listed no models');
        }
        if (agents.length) out.models = [...new Set([...agents, ...out.models.filter((id) => !agents.includes(id) && !HEARTH_SIZES.includes(foldHearth(id))) , ...out.hearthSizes])];
        if (!named || named !== out.model) steps.push({ ok: true, text: `using ${out.model} of ${pool.length}` });
      } else {
        if (named && !out.models.includes(named) && out.models.length) steps.push({ ok: true, text: `"${named}" is not in its list of ${out.models.length}; it is asked for anyway` });
        out.model = named || ((autoPick || out.models.length === 1) ? pickRemoteModel(out.models) : null);
        if (!out.model) {
          out.needModel = out.models.length > 0;
          return fail(out.models.length
            ? `pick a model: it has ${out.models.length} (${out.models.slice(0, 3).join(', ')}${out.models.length > 3 ? '…' : ''})`
            : 'it listed no models');
        }
        if (!named && out.models.length > 1) steps.push({ ok: true, text: `using ${out.model} of ${out.models.length}` });
      }
      const picked = r.body.data.find((m) => m.id === out.model);
      out.ctx = ctxOf(picked);
      // What it costs, when the list says (OpenRouter: dollars a token, as text): the cost meter's price.
      const pin = Number(picked?.pricing?.prompt), pout = Number(picked?.pricing?.completion);
      if (Number.isFinite(pin) && Number.isFinite(pout)) out.price = { in: pin * 1e6, out: pout * 1e6 };
      // An Ollama service says more than its model list: what the model can do
      // (pictures, thinking, tools) and the context it runs at (ollama.mjs).
      const o = await ollamaModel({ url, key, model: out.model, signal, timeoutMs: Math.min(timeoutMs, 5000) }).catch(() => null);
      if (o) {
        out.ollama = o;
        if (o.known) out.vision = o.vision;
        out.ctx ??= numCtx || ollamaCtx(o);
      }
      steps.push({ ok: true, text: `model ${out.model}${out.ctx ? ` · ${Math.round(out.ctx / 1024)}k context` : ''}` });
    }
    if (reply) {
      const t1 = Date.now();
      // An OpenAI-compatible service may first load the model (Ollama: tens of GB from its disk).
      const limit = replyMs ?? Math.max(timeoutMs, kind === 'openai' ? 180_000 : 60_000);
      const t = AbortSignal.timeout(limit);
      // Loaded already, at the context asked for: nothing to load, so a word slow to come waits behind another request.
      const ready = Boolean(out.ollama?.loaded && (!numCtx || out.ollama.loadedCtx === numCtx));
      onStep?.({ steps: steps.slice(), waiting: ready ? `asking ${out.model} for one word (it is loaded; a request already on the service goes first)` : out.ollama ? `asking ${out.model} for one word (the service may first load it: up to ${Math.round(limit / 60_000) || 1} min)` : 'asking it for one word' });
      const headers = { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) };
      const words = [{ role: 'user', content: 'Reply with the single word: ready' }];
      let res, j, said;
      if (out.ollama) {
        // Ollama's own chat, the one that takes a context (the agent's requests go the same way):
        // no thinking first (gpt-oss cannot turn it off, so its least), a few words back.
        const gptoss = /gpt-?oss/i.test(`${out.ollama.family} ${out.model}`);
        const chat = (...stops) => fetch(`${norm(url)}/api/chat`, {
          method: 'POST', signal: AbortSignal.any([signal, ...stops].filter(Boolean)), headers,
          body: JSON.stringify({ model: out.model, messages: words, stream: false, ...(gptoss ? { think: 'low' } : out.ollama.thinking ? { think: false } : {}), options: { num_predict: gptoss ? 512 : 8, ...(numCtx ? { num_ctx: numCtx } : {}) } }),
        });
        try {
          if (!ready) res = await chat(t);
          else {
            const busy = AbortSignal.timeout(busyMs);
            try { res = await chat(t, busy); } catch (e) {
              if (signal?.aborted || !busy.aborted) throw e;
              // Still loaded: it is ready, and busy with a request ahead of this one (18 Oct 2026: a long reply in
              // another window kept the check waiting its whole 3 min, then it said the model was not loaded).
              if ((await ollamaPs({ url, key, model: out.model, signal }))?.loaded) {
                steps.push({ ok: true, text: `loaded · busy with another request (another window or Mac), so the first reply waits for that one` });
                out.busy = true;
                out.ok = true;
                return out;
              }
              res = await chat(t);
            }
          }
        } catch (e) {
          if (signal?.aborted || !timedOut(e)) throw e;
          // No word in time: the service did not get the model loaded. What it holds instead says
          // why, and what would answer at once (3 Oct 2026: a 52 GB model asked of a service that
          // kept a 23 GB one loaded for ever; the form only said "no answer in time").
          return fail(await notLoaded({ url, key, model: out.model, bytes: out.ollama.bytes, limit, out }));
        }
        j = await res.json().catch(() => null);
        const why = typeof j?.error === 'string' ? j.error : j?.error?.message ?? '';
        if (!res.ok) return fail(isOutOfMemory(why) ? `the service has no room to load ${out.model} (out of GPU memory): pick a smaller model or a smaller context` : `it would not answer: ${res.status} ${why.slice(0, 140)}`.trim());
        said = j?.message?.content;
      } else {
        const ask = (limit) => fetch(`${norm(url)}/v1/chat/completions`, {
          method: 'POST', signal: signal ? AbortSignal.any([signal, t]) : t, headers,
          body: JSON.stringify({ model: out.model ?? 'coding', messages: words, ...limit, stream: false, ...(kind === 'llama' ? { chat_template_kwargs: { enable_thinking: false } } : {}) }),
        });
        res = await ask({ max_tokens: 8 });
        j = await res.json().catch(() => null);
        // A server that wants max_completion_tokens (OpenAI's reasoning models) is asked that way, with room to think.
        if (res.status === 400 && /max_completion_tokens/.test(j?.error?.message ?? '')) { res = await ask({ max_completion_tokens: 512 }); j = await res.json().catch(() => null); }
        if (!res.ok) return fail(`it would not answer: ${res.status} ${(j?.error?.message ?? '').slice(0, 140)}`.trim());
        said = j?.choices?.[0]?.message?.content;
      }
      said = String(said ?? '').trim().replace(/\s+/g, ' ').slice(0, 24);
      steps.push({ ok: true, text: `answered "${said || '…'}" in ${((Date.now() - t1) / 1000).toFixed(1)} s` });
    }
    out.ok = true;
    return out;
  } catch (e) {
    if (signal?.aborted) throw e;
    return fail(why(e));
  }
}

// ---- the model's settings -----------------------------------------------------------------------

// A model this repo has no folder for: the server's own sampling, Low or High effort.
// A model on /remote thinks unless you say otherwise (the owner's pick, 3 Oct 2026: "always leave on
// thinking as the default, and turn it off when a model has no thinking"): thinkingDefault is on, and
// off for a model the service says cannot think (remoteModel). Your own pick for a model is kept for it.
export const GENERIC_REMOTE = {
  id: 'remote', name: 'Remote model', by: '', file: null, bytes: 0,
  sampling: {}, thinkingSampling: {},
  thinkingDefault: true, thinkingEffort: 'high',
  thinkingLevels: [
    { id: 'low', label: 'Low', effort: null, note: 'answers straight away' },
    { id: 'high', label: 'High', effort: 'high', note: 'asks the model to think first (one that cannot answers without it)' },
  ],
  thinkingBudget: 4096,
  maxCtx: 131_072,
};

// The effort levels of a model on an Ollama service, from what it can do (o:
// ollama.mjs's entry), named as the model has them (2 Oct 2026, the user's
// pick): None when it cannot think (asked to, Ollama refuses the request);
// Low, Medium and High for gpt-oss, whose think takes three steps and is never
// off (Low is its least); Off and Max for Laguna (Poolside shipped no steps in
// between); Off and On for the rest (Ollama's think is true or false). The ids
// stay low / medium / high, so a level chosen on one model carries to the next.
// A model whose abilities are not listed keeps GENERIC_REMOTE's.
export function remoteLevels(o) {
  const [low, high] = GENERIC_REMOTE.thinkingLevels;
  if (!o?.known) return GENERIC_REMOTE.thinkingLevels;
  if (!o.thinking) return [{ ...low, label: 'None', note: 'answers straight away: this model cannot think first' }];
  if (/gpt-?oss/i.test(`${o.family} ${o.id}`)) return [{ ...low, note: 'thinks briefly first: gpt-oss always thinks, this is its least' }, { id: 'medium', label: 'Medium', effort: 'medium', note: 'thinks for a while first · gpt-oss has three levels' }, { ...high, note: 'thinks longest first · slow, and it can loop' }];
  // hearth's 27b (20 Nov 2026): its door takes off, low, medium and high, and its High is the model's xhigh.
  if (/^hearth(-\d+b)?(@[\w.-]+)?$/i.test(String(o.id ?? ''))) return HEARTH_LEVELS;
  if (/laguna/i.test(`${o.family} ${o.id}`)) return [{ ...low, label: 'Off' }, { ...high, label: 'Max', note: 'thinks between its tool calls for as long as it needs: Laguna has only off and max' }];
  return [{ ...low, label: 'Off' }, { ...high, label: 'On', note: 'thinks first: this model has no steps, only on or off' }];
}

// Whether a model can think at all: a level that thinks, or no levels said (it is asked, and one that
// cannot answers without it).
const canThink = (m) => (m?.thinkingLevels?.length ? m.thinkingLevels.some((l) => l.effort) : true);

// Big-model mode (1 Oct 2026, the user's pick): a model on an Ollama service
// with 30B parameters or more (by its total, so Qwen3.6 35B-A3B counts) that
// can call tools reads files 400 lines at a time and has more steps, tries and
// command output. These are /effort's defaults for it; what you saved there
// still wins. Models on this Mac and smaller remote ones keep today's.
// Who decides: Model, as in Claude Code (3 Oct 2026, the owner's ask: "i want it to run just like you").
// On 1 Oct the model deciding did worse (qwen3-coder-next, 22 of the Practice 28 against 26, 73% more
// time), so it had been taken back out; with the remote harness of 3 Oct (the opening read, a step's
// reads in one reply, Write over a file it read, the recoveries) Qwen3.6 35B on the hard tasks passed 5
// of 9 in 1,188 s deciding, 4 of 9 in 1,888 s with the app deciding, and 3 of 9 in 1,483 s before.
export const BIG_PARAMS = 30;
export const BIG_HARNESS = { steps: 80, tries: 12, outputLines: 160, read: { whole: 400, part: 400, max: 1000 }, way: 'model' };
// "36.0B", "268.10M", "13B", "1.2T" → billions (0 when not said).
export const paramsB = (s) => {
  const m = /^([\d.]+)\s*([KMBT])/i.exec(String(s ?? '').trim());
  return m ? Number(m[1]) * { K: 1e-6, M: 1e-3, B: 1, T: 1e3 }[m[2].toUpperCase()] : 0;
};
// Who decides, by model kind: a word found in the model's family or name ('qwen35moe', 'coder'), the
// longest that fits. Every kind is 'model' until a measurement of that kind says otherwise (the fix
// plan's M1: so far 9 hard tasks, once, on one kind, against 28 tasks on another saying the opposite);
// a measured kind gets its own line here, and /effort's saved row still wins over both.
export const BIG_WAYS = { default: 'model' };
export function bigWay(o, ways = BIG_WAYS) {
  const name = `${o?.family ?? ''} ${o?.id ?? ''}`.toLowerCase();
  const hit = Object.keys(ways).filter((k) => k !== 'default' && name.includes(k.toLowerCase())).sort((a, b) => b.length - a.length)[0];
  return ways[hit ?? 'default'] ?? 'model';
}
// The profile for an Ollama model's entry (ollama.mjs), or null.
export const bigHarness = (o, ways = BIG_WAYS) => (o?.known && o.chat && o.tools && paramsB(o.params) >= BIG_PARAMS ? { ...BIG_HARNESS, way: bigWay(o, ways) } : null);

// The settings the agent runs a remote with: the matching model's here when
// the server runs one of ours (by its file, else its name), else GENERIC_REMOTE
// (with an Ollama model's own effort levels). Its name says where it runs; it
// takes no memory on this Mac. remote.model: the name the server knows it by.
export function remoteModel(r, info = {}) {
  const file = info.file ? basename(info.file) : null;
  const name = String(info.model ?? r?.model ?? '').toLowerCase();
  const ours = Object.values(MODELS);
  const base = (file && ours.find((m) => m.file === file))
    ?? (name && ours.find((m) => name.includes(m.file.toLowerCase().replace(/\.gguf$/, '')) || name === m.id))
    ?? null;
  const where = remoteLabel(r);
  const ctx = r?.context || (r?.kind === 'claude' && info.ctx ? Math.min(info.ctx, CLAUDE_CTX) : info.ctx) || null;
  const hearth = sourceOf(r) === 'hearth';
  // hearth's door said "completion" only: still a model that thinks and uses tools (hearthAbilities). coding -p
  // reads thinkingDefault and thinkingEffort here, so this cannot wait on connectRemote having patched ollama first
  // ("hearth@poseidon" on a completion-only door sent think: false on every step, 20 Nov 2026).
  const o = hearth ? (hearthAbilities(info.ollama) ?? { known: true, chat: true, tools: true, thinking: true }) : (info.ollama ?? null);
  const common = { id: 'remote', remote: { kind: r?.kind ?? 'llama', label: where, source: sourceOf(r), model: info.model || r?.model || null, ollama: o?.version ?? null, mine: ownMachine(r), here: onThisMac(r) }, bytes: 0, draft: null, slots: info.slots ?? 1 };
  if (base) return { ...base, ...common, base: base.id, name: `${base.name} · ${where}`, maxCtx: ctx ?? base.maxCtx, thinkingDefault: hearth || canThink(base) };
  // On, at the model's own level (gpt-oss: Medium, its maker's default; its High is slow and can loop),
  // unless the service says it cannot think.
  // hearth's 27b starts on Medium (the owner's pick, 20 Nov 2026: today's speed, now said on every call): its High is xhigh.
  const levels = hearth ? { thinkingLevels: HEARTH_LEVELS, thinkingEffort: 'medium', thinkingDefault: true, thinkingBudget: HEARTH_THINK }
    : o?.known ? { thinkingLevels: remoteLevels(o), thinkingEffort: o.thinking ? (/gpt-?oss/i.test(`${o.family} ${o.id}`) ? 'medium' : 'high') : 'low', thinkingDefault: Boolean(o.thinking) } : {};
  // An Ollama model's longest context is its own (/effort's Context row goes up to it).
  // A big one carries big-model mode (bigHarness).
  const harness = bigHarness(o);
  const own = OWN_REMOTES.find((x) => x.match.test(name));
  // hearth: 80 steps (21 Nov 2026): it thinks about a minute a step and builds a big file in parts, so a page takes about
  // twice the steps it did; at 40 the measured run stopped while it checked its finished page.
  // hearth: the model decides each step, as hearth 3.0's does (22 Nov 2026, the owner's pick "The model, like 3.0"): /effort's
  // Who decides starts on Model there (startWay, limits.mjs), and what /effort saved still wins. Back on App for a night (22
  // Nov), then the owner, 23 Nov 2026: "hearth 3.0 is the new default for hearth and agentic coder".
  const mine = own ? { ...(own.rules ? { rules: own.rules } : {}), ...(own.steps ? { startSteps: own.steps } : {}) } : hearth ? { startSteps: HEARTH_STEPS, startWay: 'model' } : {};
  return { ...GENERIC_REMOTE, ...levels, ...common, ...(harness ? { harness } : {}), ...mine, name: `${info.model || r?.model || 'Remote model'} · ${where}`, maxCtx: o?.ctx || ctx || GENERIC_REMOTE.maxCtx };
}

// ---- connecting ---------------------------------------------------------------------------------

// The context an Ollama model is asked to run at (num_ctx): its own from /effort
// (r.contexts, by model), else /remote's Context row, else null: the service's own.
export const ollamaCtxOf = (r, model) => Number(r?.contexts?.[model]) || Number(r?.context) || null;

// Opens the remote for use: the tunnel when it goes by SSH, the key from the
// Keychain, the check; registers the endpoint so every call carries the key.
// On an Ollama service it is talked to in Ollama's own chat (its OpenAI-style one
// cannot name a context), with the context it is to run at.
// Answers { url, ctx, slots, model (the settings), info, stop() }, or throws
// with the reason in plain words. The context used: the one typed in the form,
// else the server's, else 32k.
// serviceSize: a cold Ollama model is left to load at the service's own size, which the caller
// then reads and pins (the app's preloadRemote); without it, the request names the floor.
export async function connectRemote(r, { signal, ssh = 'ssh', key = undefined, serviceSize = false } = {}) {
  const problem = remoteProblem(r);
  if (problem) throw new Error(`The remote is not set up: ${problem}. Open /remote`);
  const secret = key === undefined ? (r.key ? readKey(keyIdOf(r)) : null) : key;
  if (r.key && !secret) throw new Error('The remote\'s API key is missing from the Keychain. Enter it again in /remote');
  let tunnel = null;
  let url;
  if (r.connect === 'ssh' && r.kind !== 'claude') {
    tunnel = await openTunnel({ dest: r.address.trim(), remotePort: r.port ?? SERVE_PORT, ssh });
    url = tunnel.url;
  } else url = directUrl(r);
  try {
    const info = await probe({ url, kind: r.kind, key: secret, model: r.model, numCtx: r.kind === 'openai' ? ollamaCtxOf(r, r.model) : null, signal, hearth: sourceOf(r) === 'hearth' });
    if (!info.ok) throw new Error(info.error);
    // hearth (HEARTH_CTX above): its 27b thinks and takes tools whatever an older door says, it works in the window its door
    // says at most (hearthWindowOf), and its small models are the sizes its door lists (none on a door from before them:
    // no helper goes there).
    const hearth = sourceOf(r) === 'hearth';
    const hearthWindow = hearth ? hearthWindowOf(info.ollama) : null;
    if (hearth && info.ollama) {
      info.ollama = hearthAbilities(info.ollama);
      if (info.ollama.loadedCtx) info.ollama.loadedCtx = Math.min(info.ollama.loadedCtx, hearthWindow);
    }
    const hearthSizes = hearth ? await hearthSizesOf(url, secret, signal) : null;
    const model = remoteModel(r, info);
    const o = info.ollama ?? null;
    // Every request names the context, so the model is never loaded again behind the agent's back:
    // its own (or /remote's), else the size it is loaded at now, else the least the agent works in
    // (floorCtx). Before, a cold model (coding -p, the bench) was named nothing and loaded at the
    // service's own 4k while the agent planned for 32k, and one loaded at 4k stayed at 4k.
    const loadedOk = o?.loaded && o.loadedCtx >= floorCtx(o) ? o.loadedCtx : null;
    const numCtx0 = o ? ollamaCtxOf(r, info.model) || loadedOk || (serviceSize && !o.loaded ? null : floorCtx(o)) : null;
    // hearth: its door picks the copy and its window, so the room is the door's own: the size picked here (/context, the ctx
    // pop-up) when there is one, else what its door says this key can use (hearthWindow; HEARTH_CTX when it says nothing),
    // never past it. Until 14 Dec 2026 the default was held at HEARTH_CTX even when the door said more (the M2 planned
    // 128k on keys the door gave 200,000); the owner's pick: "Always the door's".
    const numCtx = hearth && o ? Math.min(ollamaCtxOf(r, info.model) || hearthWindow, hearthWindow) : numCtx0;
    // Claude: the server's own (1M today), kept to CLAUDE_CTX unless the form asks for more.
    const ctx = numCtx || r.context || (r.kind === 'claude' ? Math.min(info.ctx ?? CLAUDE_CTX, CLAUDE_CTX) : info.ctx) || 32_768;
    // price: dollars a million tokens, in and out (the cost meter, terminal spend.mjs); free: a service of your own.
    const price = r.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === info.model)?.price ?? null : info.price ?? null;
    const free = !price && (Boolean(o) || r.kind === 'llama' || isPrivateHost(parseAddress(r.address ?? '')?.host ?? ''));
    // OPEN_KEEP: the service keeps the model while the window is open (it asks again before that runs
    // out, and lets it go as it closes), not Ollama's 5 idle minutes (the user's pick, 2 Oct 2026).
    setEndpoint(url, { remote: true, kind: r.kind, key: secret, model: info.model ?? 'coding', label: remoteLabel(r), price, free, ...(o ? { ollama: true, numCtx, thinks: o.thinking, tools: o.tools, family: o.family, keepAlive: OPEN_KEEP } : {}), ...(hearth ? { hearth: true, hearthSizes: hearthSizes ?? [], hearthIds: info.listed ?? [], hearthWindow } : {}) });
    return {
      // vision: it can take a picture (a llama.cpp server says so; OpenAI-compatible and Claude: yes)
      url, ctx, numCtx, slots: r.kind === 'llama' ? info.slots : 1, model, info, tunnel, vision: info.vision !== false, hearth,
      stop: () => { dropEndpoint(url); tunnel?.stop(); },
    };
  } catch (e) {
    tunnel?.stop();
    throw e;
  }
}
