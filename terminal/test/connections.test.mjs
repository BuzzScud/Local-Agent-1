// /connections (7 Dec 2026, the owner's pick "B · Like phone widgets"): the cards, what each says, who uses it, and
// what enter does. The set-up is the owner's of that day: hearth with a key it refused, the Claude API, a GPU server,
// This Mac, hearth's MCP server, web search off, the door off.
import { test, expect } from 'bun:test';
import { cardsOf, jobsOf, troubleOf, openBoard, moveBoard, enterOf, keyProblem, colsFor, sumWords, summaryOf } from '../src/app/connections.mjs';
import { remotesOf } from '../src/app/remote-form.mjs';

const settings = {
  remote: { source: 'hearth', kind: 'openai', address: 'https://employee.hearth.monster/door/v1', model: 'hearth', connect: 'https', key: true, keyEnd: '8CfY', keyId: 'hearth', use: true },
  remotes: {
    hearth: { source: 'hearth', kind: 'openai', address: 'https://employee.hearth.monster/door/v1', model: 'hearth', connect: 'https', key: true, keyEnd: '8CfY', keyId: 'hearth' },
    claude: { source: 'claude', kind: 'claude', address: '', model: 'claude-opus-5-5', connect: 'https', key: true, keyEnd: 'FwAA', keyId: 'claude' },
    openai: { source: 'openai', kind: 'openai', address: 'http://134.199.192.90:60009', model: 'Qwen3.6:35B-A3B', connect: 'http' },
  },
};
const hearth = { kind: 'openai', source: 'hearth', address: 'https://employee.hearth.monster/door/v1', port: null, connect: 'https', keyId: 'hearth' };
const gpu = { kind: 'openai', source: 'openai', address: 'http://134.199.192.90:60009', port: null, connect: 'http', keyId: 'openai' };
const profiles = {
  profiles: { Main: { server: hearth, model: 'hearth' }, Vision: { server: hearth, model: 'hearth-lite' }, Fast: { server: hearth, model: 'hearth-2b' }, Search: { server: gpu, model: 'embeddinggemma:latest' }, Claude: { server: { kind: 'claude', source: 'claude' }, model: 'claude-opus-5-5' } },
  uses: { 'ai:main': 'Main', 'ai:pictures': 'Vision', 'ai:btw': 'Fast', 'ai:side': 'Fast', 'ai:search': 'Search', 'ai:designWrite': 'Main', 'ai:designCheck': 'Vision' },
};
const mcp = [{ name: 'hearth', on: true, state: 'connected', tools: 58, off: 0, reads: 45, where: 'employee.hearth.monster' }];
const web = { search: 'off', fetch: true, claude: true, keys: {} };
const door = { on: false, running: false, macs: [] };
const refused = 'reached in 101 ms, but the API key was not accepted';
const board = (more = {}) => cardsOf({ settings, saved: remotesOf(settings), profiles, mcp, web, door, here: { name: 'Qwen3.5 9B', gb: 7, on: false }, ...more });

test('the owner’s set-up: hearth refused its key and holds its fix; the others say how they are', () => {
  const { cards, sum } = board({ win: { source: 'hearth', state: 'down', why: refused }, live: { claude: { ok: true, ms: 240 }, openai: { ok: true, ms: 88 } } });
  expect(cards.map((c) => c.id)).toEqual(['hearth', 'claude', 'openai', 'here', 'mcp:hearth', 'web', 'door', 'add']);
  const h = cards.find((c) => c.id === 'hearth');
  expect(h).toMatchObject({ state: 'bad', big: 'Refused its key', tag: '••8CfY', inUse: true, fix: { label: 'Paste a new key', kind: 'key', at: 'hearth → Tools → API → Keys' } });
  expect(h.hint).toBe('It answered, so the address is right: only the key is wrong.');
  expect(h.jobs).toEqual(['Main conversation', '/btw', 'Side jobs', 'Pictures', 'Second opinion', 'UI design · writes', 'UI design · checks', '/agents', 'Helpers it starts']);
  expect(cards.find((c) => c.id === 'openai')).toMatchObject({ state: 'ok', big: 'Working', says: 'answered in 88 ms', tag: 'no key needed', jobs: ['Code search'] });
  expect(cards.find((c) => c.id === 'claude')).toMatchObject({ state: 'ok', tag: '••FwAA', jobs: [] });
  expect(cards.find((c) => c.id === 'here')).toMatchObject({ state: 'off', big: 'Off until picked', says: 'loads only when you pick it · about 7 GB' });
  expect(cards.find((c) => c.id === 'mcp:hearth')).toMatchObject({ state: 'ok', big: '58 tools', says: '45 only read · 13 may change things · each asks first' });
  expect(cards.find((c) => c.id === 'web')).toMatchObject({ state: 'off', big: 'Off' });
  expect(sum).toEqual({ bad: 1, ok: 3, off: 3, busy: 0, unknown: 0 });
  expect(sumWords(sum)).toBe('1 needs you · 3 working · 3 off');
  // No key anywhere on a card: only its last four.
  expect(JSON.stringify(cards)).not.toMatch(/hk_|sk-ant/);
});

test('once the new key works every card is fine, and checks in flight say so', () => {
  const ok = board({ win: { source: 'hearth', state: 'on' }, live: { hearth: { ok: true, ms: 312 }, claude: { ok: true, ms: 240 }, openai: { ok: true, ms: 88 } } });
  expect(ok.cards.find((c) => c.id === 'hearth')).toMatchObject({ state: 'ok', big: 'Working', fix: null, says: 'answered in 312 ms' });
  expect(sumWords(ok.sum)).toBe('All working · 3 off');
  const busy = board({ live: { hearth: { state: 'checking' } } });
  expect(busy.cards.find((c) => c.id === 'hearth')).toMatchObject({ state: 'busy', big: 'Checking…' });
  expect(busy.cards.find((c) => c.id === 'claude')).toMatchObject({ state: 'unknown', big: 'Not checked yet' });
});

test('what went wrong is sorted: the key, or getting there', () => {
  expect(troubleOf(refused)).toMatchObject({ kind: 'key', big: 'Refused its key', fix: 'Paste a new key' });
  expect(troubleOf("The remote's API key is missing from the Keychain")).toMatchObject({ kind: 'key', big: 'Its key is missing' });
  expect(troubleOf('reached in 30 ms, but it needs an API key')).toMatchObject({ kind: 'key', big: 'Needs a key' });
  expect(troubleOf('nothing listening at 10.0.0.5:11434')).toMatchObject({ kind: 'reach', big: 'Not answering', fix: 'Check its address' });
  expect(troubleOf('Nothing is listening at that address and port')).toMatchObject({ kind: 'reach' });
  expect(troubleOf('it would not answer: 500')).toMatchObject({ kind: 'other' });
  // hearth saved with no key at all: it needs one, and the card says so before any check.
  const s2 = { ...settings, remotes: { ...settings.remotes, hearth: { ...settings.remotes.hearth, key: false, keyEnd: null } } };
  const c = cardsOf({ settings: s2, saved: remotesOf(s2), profiles }).cards.find((x) => x.id === 'hearth');
  expect(c).toMatchObject({ state: 'bad', big: 'Needs a key', tag: 'no key', fix: { kind: 'key' } });
});

test('who does what: each job and its service, and with no profiles every job is the window’s', () => {
  const saved = remotesOf(settings);
  const jobs = jobsOf({ profiles, saved, inUse: 'hearth', hereModel: 'Qwen3.5 9B' });
  expect(jobs.find((j) => j.id === 'search')).toMatchObject({ label: 'Code search', service: 'openai', model: 'embeddinggemma:latest', profile: 'Search' });
  expect(jobs.find((j) => j.id === 'pictures')).toMatchObject({ service: 'hearth', model: 'hearth-lite' });
  expect(jobsOf({ profiles: null, saved, inUse: null, hereModel: 'Qwen3.5 9B' }).every((j) => j.service === 'here' && j.model === 'Qwen3.5 9B')).toBe(true);
});

test('the board as a picker: starts on what needs you, moves by card and by row, enter does the card’s fix', () => {
  const { cards } = board({ win: { source: 'hearth', state: 'down', why: refused } });
  let pk = openBoard({ cards });
  expect(cards[pk.index].id).toBe('hearth');
  expect(openBoard({ cards, keyFor: 'hearth' })).toMatchObject({ view: 'key', keyFor: 'hearth', typed: '' });
  pk = moveBoard(pk, cards, { rightArrow: true }, 3);
  expect(cards[pk.index].id).toBe('claude');
  pk = moveBoard(pk, cards, { downArrow: true }, 3);
  expect(cards[pk.index].id).toBe('mcp:hearth');
  pk = moveBoard(pk, cards, { downArrow: true }, 3);
  expect(cards[pk.index].id).toBe('add'); // clamped to the last card
  expect(moveBoard({ index: 0 }, cards, { leftArrow: true }, 3).index).toBe(0);
  expect(enterOf(cards.find((c) => c.id === 'hearth'))).toEqual({ do: 'key', source: 'hearth' });
  expect(enterOf(cards.find((c) => c.id === 'openai'))).toEqual({ do: 'remote', source: 'openai' });
  expect(enterOf(cards.find((c) => c.id === 'here'))).toEqual({ do: 'remote', source: 'here' });
  expect(enterOf(cards.find((c) => c.id === 'mcp:hearth'))).toEqual({ do: 'mcp', name: 'hearth', signin: false });
  expect(enterOf(cards.find((c) => c.id === 'web'))).toEqual({ do: 'web' });
  expect(enterOf(cards.find((c) => c.id === 'door'))).toEqual({ do: 'door' });
  expect(colsFor(150)).toBe(4); expect(colsFor(100)).toBe(3); expect(colsFor(80)).toBe(2); expect(colsFor(50)).toBe(1);
});

test('a key typed in the field is looked at before it is sent', () => {
  expect(keyProblem('hearth', '')).toBe('paste the key, then enter');
  expect(keyProblem('hearth', 'abc')).toBe('hearth’s keys start hk_');
  expect(keyProblem('hearth', 'hk_Q7xv2LmP9wR4tY8uZ3aB6cD1eF0g')).toBe(null);
  expect(keyProblem('hearth', 'hk_ab cd')).toBe('a key has no spaces');
  expect(keyProblem('claude', 'hk_Q7xv2LmP9wR4tY8uZ3')).toBe('a Claude API key starts sk-ant-');
  expect(keyProblem('openai', 'short')).toBe('that is too short for a key');
  expect(summaryOf([{ group: 'add', state: 'off' }])).toEqual({ bad: 0, ok: 0, off: 0, busy: 0, unknown: 0 });
});
