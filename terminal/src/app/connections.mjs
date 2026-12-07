// /connections (7 Dec 2026, the owner's pick of two designs, "B · Like phone widgets"): everything Agentic Coder connects
// to on one board of cards, the same in Terminal and in the window. Each model service saved with /remote, This Mac,
// each MCP server, web search and the door to your other Macs: one card each, saying in a word how it is, with the
// jobs that use it; the one that needs you says why and holds its fix (a refused key opens a key field in place).
// Under it, Who does what: each job and the service it runs on.
// This file is pure: the caller reads the settings, profiles, MCP status, web settings and door, and the live checks
// (panels-connections.mjs runs them); nothing here reads a key, and a card carries only a key's last four.
import { REMOTE_SOURCES, remoteLabel, remoteProblem, sourceOf } from '../../../models/index.mjs';
import { GROUPS, profileFor, sameServer } from './profiles.mjs';

export const HEARTH_KEYS_AT = 'hearth → Tools → API → Keys';
const NAMES = { claude: 'Claude API', hearth: 'hearth', openai: 'Service', machine: 'Your computer' };
const KEY_AT = { claude: 'console.anthropic.com → API keys', hearth: HEARTH_KEYS_AT, openai: 'the service’s own key page', machine: 'the one coding serve printed' };

// What a failed check or connect said, sorted: the key (refused, missing, needed), or anything else (the address,
// the network, the service). Words from models/runtime/remote.mjs probe and app-remote.mjs.
export function troubleOf(why) {
  const w = String(why ?? '');
  if (/API key was not accepted|key was not accepted|invalid x-api-key|authentication_error|401/i.test(w)) return { kind: 'key', big: 'Refused its key', fix: 'Paste a new key' };
  if (/key is missing from the Keychain/i.test(w)) return { kind: 'key', big: 'Its key is missing', fix: 'Paste its key' };
  if (/needs an API key|needs its key|no API key/i.test(w)) return { kind: 'key', big: 'Needs a key', fix: 'Paste its key' };
  if (/listening|not found|unreachable|no answer|did not answer|timed out|closed|certificate|could not reach/i.test(w)) return { kind: 'reach', big: 'Not answering', fix: 'Check its address' };
  return { kind: 'other', big: 'Not working', fix: 'Open its set-up' };
}

const keyTag = (r) => (r?.kind === 'claude' || r?.source === 'hearth' || r?.key ? (r?.key && r.keyEnd ? `••${r.keyEnd}` : r?.key ? 'key saved' : 'no key') : 'no key needed');
const whereOf = (r) => (r.kind === 'claude' ? (r.address ? remoteLabel(r) : 'api.anthropic.com') : remoteLabel(r));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Which service a profile's server is: by its source, else by its address.
function serviceOfServer(server, saved) {
  if (!server) return null;
  if (server.kind === 'claude') return 'claude';
  for (const s of REMOTE_SOURCES) if (saved[s] && (server.source === s || sameServer(server, saved[s]))) return s;
  return server.source && saved[server.source] ? server.source : null;
}

// Who does what: each AI row of /profiles (the jobs), its profile, model and service. With no profiles yet, every
// job is the window's own: the service in use, or This Mac.
export function jobsOf({ profiles, saved, inUse, hereModel }) {
  const rows = GROUPS.find((g) => g.id === 'ai').rows;
  const has = profiles && Object.keys(profiles.profiles ?? {}).length > 0;
  return rows.map((row) => {
    if (!has) return { id: row.id, label: row.label, note: row.note, profile: null, model: inUse ? saved[inUse]?.model || '' : hereModel, service: inUse ?? 'here' };
    const { name } = profileFor({ ai: row.id }, profiles);
    const p = profiles.profiles[name];
    return { id: row.id, label: row.label, note: row.note, profile: name, model: p?.model ?? '', service: serviceOfServer(p?.server, saved) ?? (p?.server ? 'other' : inUse ?? 'here') };
  });
}

// The cards. live: { [source]: { state: 'checking' } | { ok: true, ms } | { ok: false, why } } from the last checks;
// win: this window's own connection ({ source, state: 'on'|'down'|'connecting', why }); mcp: the hub's status rows;
// web: webSettings(); door: { on, running, macs: [names] }; here: { name, gb, on } (This Mac's model).
export function cardsOf({ settings, saved, profiles = null, live = {}, win = null, mcp = null, web = null, door = null, here = null }) {
  const inUse = settings?.remote?.use ? sourceOf(settings.remote) : null;
  const jobs = jobsOf({ profiles, saved, inUse, hereModel: here?.name ?? '' });
  const jobsOn = (svc) => jobs.filter((j) => j.service === svc).map((j) => j.label);
  const cards = [];
  // The service this window is set to first (the design's wide card), then the others in /remote's order.
  for (const s of [...REMOTE_SOURCES].sort((a, b) => (b === inUse) - (a === inUse))) {
    const r = saved[s];
    if (!r) continue;
    const mine = win?.source === s ? win : null;
    const l = live[s] ?? null;
    const problem = remoteProblem(r) ?? (s === 'hearth' && !r.key ? 'it needs an API key' : s === 'claude' && !r.key && !process.env.ANTHROPIC_API_KEY ? 'it needs an API key' : null);
    let state = 'unknown', big = 'Not checked yet', why = '', ms = null;
    if (problem) { state = 'bad'; why = problem; }
    else if (mine?.state === 'down') { state = 'bad'; why = mine.why ?? 'it did not answer'; }
    else if (l?.state === 'checking' || mine?.state === 'connecting') { state = 'busy'; big = mine?.state === 'connecting' ? 'Connecting…' : 'Checking…'; }
    else if (l && l.ok === false) { state = 'bad'; why = l.why; }
    else if (l?.ok || mine?.state === 'on') { state = 'ok'; big = 'Working'; ms = l?.ms ?? null; }
    else if (r.connect === 'ssh') { state = 'unknown'; big = 'Checked when used'; why = 'it goes through an SSH tunnel, opened when you connect'; }
    const t = state === 'bad' ? troubleOf(why) : null;
    if (t) big = t.big;
    cards.push({
      id: s, group: 'model', title: NAMES[s], tag: keyTag(r), state, big,
      line: `${whereOf(r)}${r.model ? ` · ${r.model}` : ''}`,
      says: state === 'bad' ? cap(why) : state === 'ok' ? (ms !== null ? `answered in ${ms} ms` : 'connected') : why ? cap(why) : '',
      hint: t?.kind === 'key' ? (t.kind === 'key' && /not accepted|Refused/i.test(`${why} ${t.big}`) ? 'It answered, so the address is right: only the key is wrong.' : '') : '',
      fix: t ? { label: t.fix, kind: t.kind, at: t.kind === 'key' ? KEY_AT[s] : null } : null,
      jobs: jobsOn(s), inUse: s === inUse,
    });
  }
  // This Mac: the model here, which loads only when something picks it.
  cards.push({
    id: 'here', group: 'model', title: 'This Mac', tag: 'no key', state: here?.on ? 'ok' : 'off', big: here?.on ? 'Working' : 'Off until picked',
    line: `on this Mac · ${here?.name ?? 'its own model'}`, says: here?.on ? 'loaded here' : `loads only when you pick it${here?.gb ? ` · about ${Math.round(here.gb)} GB` : ''}`,
    fix: null, jobs: jobsOn('here'), inUse: !inUse,
  });
  for (const m of mcp ?? []) {
    const state = !m.on ? 'off' : m.state === 'connected' ? 'ok' : m.state === 'signin' ? 'bad' : m.state === 'failed' ? 'bad' : 'busy';
    const on = m.tools - (m.off ?? 0);
    cards.push({
      id: `mcp:${m.name}`, group: 'tools', title: m.name, tag: 'MCP', state,
      big: !m.on ? 'Off' : m.state === 'connected' ? plural(on, 'tool') : m.state === 'signin' ? 'Needs a sign-in' : m.state === 'failed' ? 'Not working' : 'Starting…',
      line: m.where ?? '', says: m.state === 'connected' ? `${m.reads ?? 0} only read · ${Math.max(0, on - (m.reads ?? 0))} may change things · each asks first` : m.error ? cap(m.error) : '',
      fix: m.on && m.state === 'signin' ? { label: 'Sign in', kind: 'signin' } : m.on && m.state === 'failed' ? { label: 'Open its set-up', kind: 'other' } : null,
      jobs: [], inUse: false,
    });
  }
  if (web) {
    const on = web.search && web.search !== 'off';
    const keyed = on && web.keys?.[web.search]?.end;
    cards.push({
      id: 'web', group: 'web', title: 'Web search', tag: keyed ? `••${web.keys[web.search].end}` : '—', state: on ? (keyed ? 'ok' : 'bad') : 'off',
      big: on ? (keyed ? 'On' : 'Needs a key') : 'Off', line: on ? String(web.search) : 'no search service',
      says: `reading pages: ${web.fetch ? 'on, each site asks first' : 'off'}`, fix: on && !keyed ? { label: 'Paste its key', kind: 'web' } : null, jobs: [], inUse: false,
    });
  }
  if (door) {
    cards.push({
      id: 'door', group: 'door', title: 'Other Macs', tag: 'door', state: door.on && door.running ? 'ok' : 'off',
      big: door.on ? (door.running ? 'Door on' : 'Door set, not running') : 'Door off', line: door.macs?.length ? `saved: ${door.macs.join(', ')}` : 'no other Mac saved yet',
      says: door.on ? 'your other Macs can open the sessions here' : 'coding door on lets your other Macs open the sessions here', fix: null, jobs: [], inUse: false,
    });
  }
  cards.push({ id: 'add', group: 'add', title: '+ Add', tag: '', state: 'off', big: 'A new connection', line: 'a model service, or a tool server in /mcp', says: 'enter opens /remote’s form', fix: null, jobs: [], inUse: false });
  return { cards, jobs, sum: summaryOf(cards) };
}
const cap = (s) => (s ? `${String(s)[0].toUpperCase()}${String(s).slice(1)}` : '');

// The head line's counts: what needs you, what works, what is off (+ Add is not counted).
export function summaryOf(cards) {
  const real = cards.filter((c) => c.group !== 'add');
  const n = (st) => real.filter((c) => c.state === st).length;
  return { bad: n('bad'), ok: n('ok'), off: n('off'), busy: n('busy'), unknown: n('unknown') };
}
export const sumWords = (s) => [s.bad ? `${s.bad} need${s.bad === 1 ? 's' : ''} you` : s.busy ? `${s.busy} checking` : 'All working', s.ok ? `${s.ok} working` : '', s.off ? `${s.off} off` : ''].filter(Boolean).filter((w, i) => !(i === 1 && w.endsWith('working') && !s.bad && !s.busy)).join(' · ');

// ---- the board as a picker ------------------------------------------------------------------------

// The columns the board draws at a width: the cursor's ↑↓ move by that many (the view uses the same).
export const colsFor = (width) => (width >= 132 ? 4 : width >= 96 ? 3 : width >= 64 ? 2 : 1);

// The picker: the board (view 'board'), or a card's key field (view 'key', keyFor the source, typed the key so far:
// never drawn, only its length). focus: the card to start on (a source, e.g. the refused one).
export function openBoard({ cards, focus = null, keyFor = null } = {}) {
  const at = Math.max(0, focus ? cards.findIndex((c) => c.id === focus) : cards.findIndex((c) => c.state === 'bad'));
  return { kind: 'connections', index: at, view: keyFor ? 'key' : 'board', keyFor, typed: '', note: null };
}

// ←→ one card, ↑↓ one row of the board's columns, clamped to the cards.
export function moveBoard(pk, cards, key, cols) {
  const n = cards.length;
  let i = pk.index;
  if (key.leftArrow) i -= 1; else if (key.rightArrow) i += 1; else if (key.upArrow) i -= cols; else if (key.downArrow) i += cols; else return pk;
  return { ...pk, index: Math.max(0, Math.min(n - 1, i)) };
}

// What enter does on a card: its fix when it has one, else open its own set-up.
export function enterOf(card) {
  if (!card) return { do: 'none' };
  if (card.group === 'model') {
    if (card.fix?.kind === 'key') return { do: 'key', source: card.id };
    return { do: 'remote', source: card.id === 'here' ? 'here' : card.id };
  }
  if (card.group === 'tools') return { do: 'mcp', name: card.id.slice(4), signin: card.fix?.kind === 'signin' };
  if (card.group === 'web') return { do: 'web' };
  if (card.group === 'door') return { do: 'door' };
  return { do: 'add' };
}

// A key as typed into the field: what it is (the field shows only dots and its length), and whether enter checks it.
export function keyProblem(source, typed) {
  const k = String(typed ?? '').trim();
  if (!k) return 'paste the key, then enter';
  if (/\s/.test(k)) return 'a key has no spaces';
  if (source === 'hearth' && !k.startsWith('hk_') && k.length < 20) return 'hearth’s keys start hk_';
  if (source === 'claude' && !k.startsWith('sk-ant-')) return 'a Claude API key starts sk-ant-';
  if (k.length < 12) return 'that is too short for a key';
  return null;
}
