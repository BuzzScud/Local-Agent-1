// Conversations from your other Mac in /resume (src/app/conv-move.mjs, door.mjs ops 'convs' and 'take'): which
// folder there is this one, what the other Mac is shown, a conversation moved whole with its typed lines and marked
// moved where it was, and /resume's rows; then both ends through a real door on this Mac.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const unitHome = mkdtempSync(join(tmpdir(), 'agentic-conv-move-'));
process.env.AGENTIC_HOME = join(unitHome, 'home');
process.env.AGENTIC_REMOTE_KEYSTORE = 'file';
const M = await import('../src/app/conv-move.mjs');
const D = await import('../src/app/door.mjs');
const { saveSession, listSessions, sessionsDirOf } = await import('../src/app/store.mjs');
const { HOME, saveKey } = await import('../../models/index.mjs');

const msgs = (n) => [{ role: 'system', content: 'sys' }, ...Array.from({ length: n }, (_, i) => [{ role: 'user', content: `ask ${i}` }, { role: 'assistant', content: `answer ${i}` }]).flat()];
const folder = (...p) => { const f = join(unitHome, ...p); mkdirSync(f, { recursive: true }); return f; };
const history = join(HOME, 'history.jsonl');

test('the tests run in a throwaway home', () => {
  expect(HOME.startsWith(unitHome)).toBe(true);
});

test('the same folder: the very same path first, else the same name; moved ones are not shown', () => {
  const there = folder('m2', 'Desktop', 'shop');
  const other = folder('m2', 'Desktop', 'notes');
  saveSession(there, '2026-12-01T10-00-00-000Z', { title: 'fix the cart', messages: msgs(2) });
  saveSession(other, '2026-12-01T11-00-00-000Z', { title: 'notes', messages: msgs(1) });
  // Another place, same last name (~/Desktop/PROJECTS/shop on one Mac, ~/Desktop/shop on the other).
  const got = M.convsHere(join('/elsewhere', 'PROJECTS', 'shop'));
  expect(got.map((c) => [c.title, c.turns])).toEqual([['fix the cart', 2]]);
  // The very same path wins over a name.
  expect(M.convsHere(there).map((c) => c.title)).toEqual(['fix the cart']);
  expect(M.convsHere('')).toEqual([]);
  expect(M.matchingFolders('~/nowhere-like-this')).toEqual([]);
});

test('a conversation moved: sent whole with its typed lines, marked moved there, saved here under this folder', () => {
  const there = folder('m2b', 'Desktop', 'app');
  const id = '2026-12-02T09-00-00-000Z';
  saveSession(there, id, { title: 'add login', messages: msgs(2) });
  writeFileSync(history, [
    { cwd: there, text: 'add login', at: '2026-12-02T09:00:05.000Z' },
    { cwd: there, text: 'older line', at: '2026-11-01T09:00:05.000Z' },
    { cwd: '/somewhere/else', text: 'not this folder', at: '2026-12-02T09:01:00.000Z' },
  ].map((h) => JSON.stringify(h)).join('\n') + '\n');
  const r = M.takeHere(id, 'mac-mini');
  expect(r.session.title).toBe('add login');
  expect(r.typed.map((t) => t.text)).toEqual(['add login']);
  // Marked where it was: its own /resume says where it went; the other Mac's list leaves it out; a second take is refused.
  expect(listSessions(there)[0].movedTo.mac).toBe('mac-mini');
  expect(M.convsHere(there)).toEqual([]);
  expect(M.takeHere(id, 'mac-mini').why).toContain('already moved to mac-mini');
  expect(M.takeHere('../../etc', 'x').why).toBeTruthy();
  // Saved here, in the folder /resume was opened in, with this Mac's path, and ↑ has its lines.
  const here = folder('m4', 'PROJECTS', 'app');
  expect(M.keepHere(r, here, { from: 'server-1' })).toBe(id);
  const saved = JSON.parse(readFileSync(join(sessionsDirOf(here), `${id}.json`), 'utf8'));
  expect([saved.cwd, saved.movedTo, saved.movedFrom.mac, saved.messages.length]).toEqual([here, undefined, 'server-1', 5]);
  const lines = readFileSync(history, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  expect(lines.at(-1)).toEqual({ cwd: here, text: 'add login', at: '2026-12-02T09:00:05.000Z' });
  expect(() => M.keepHere({ session: { id: 'x' } }, here)).toThrow();
});

test("/resume's rows: this Mac's, then the other Mac's marked with its name; a moved one says where it went", () => {
  const local = [
    { id: 'a', title: 'here one', updated: '2026-12-03T10:00:00Z', turns: 1 },
    { id: 'b', title: 'went away', updated: '2026-12-02T10:00:00Z', turns: 3, movedTo: { mac: 'server-1' } },
  ];
  const others = [{ host: 'server-1', convs: [
    { id: 'a', title: 'same id as here', updated: '2026-12-01T10:00:00Z', turns: 1 },
    { id: 'b', title: 'went away', updated: '2026-12-04T10:00:00Z', turns: 5 },
    { id: 'c', title: 'only there', updated: '2026-12-04T11:00:00Z', turns: 2 },
  ] }];
  const rows = M.resumeRows(local, others);
  expect(rows.map((r) => r.key)).toEqual(['a', 'b', 'mac:server-1:b', 'mac:server-1:c']);
  expect(rows[1].desc).toContain('moved to server-1');
  expect(rows[3].desc).toContain('on server-1');
  expect(M.macKey('mac:server-1:2026-12-04T11-00-00-000Z')).toEqual({ host: 'server-1', id: '2026-12-04T11-00-00-000Z' });
  expect(M.macKey('a')).toBe(null);
});

test('through a real door: the list, then the move; a wrong key and an older door are said plainly', async () => {
  const there = folder('door-m2', 'Desktop', 'site');
  const id = '2026-12-05T08-00-00-000Z';
  saveSession(there, id, { title: 'make the page', messages: msgs(1) });
  const door = await D.openDoor({ host: '127.0.0.1', port: 0, key: 'acd-k', mac: 'server-1', peerName: () => 'mac-mini' });
  process.env.AGENTIC_DOOR_AT = `server-1=127.0.0.1:${door.address().port}`;
  try {
    const none = await D.macConvs(there, { macs: ['server-1'] });
    expect(none[0].why).toContain('no key');
    saveKey('acd-k', 'door-server-1', 'test');
    const [found] = await D.macConvs(folder('door-m4', 'site'), { macs: ['server-1'] });
    expect(found.why).toBeUndefined();
    expect(found.convs.map((c) => c.title)).toEqual(['make the page']);
    const here = folder('door-m4', 'site');
    expect(await D.takeFromMac('server-1', id, here)).toBe(id);
    expect(existsSync(join(sessionsDirOf(here), `${id}.json`))).toBe(true);
    expect(listSessions(there)[0].movedTo.mac).toBe('mac-mini');
    // (Both ends share one home here, so the copy just saved would answer a second take: one not there at all is asked.)
    await expect(D.takeFromMac('server-1', '2026-01-01T00-00-00-000Z', here)).rejects.toThrow('not on this Mac');
    saveKey('wrong', 'door-server-1', 'test');
    const [refused] = await D.macConvs(here, { macs: ['server-1'] });
    expect(refused.why).toBe('wrong key');
  } finally { door.close(); delete process.env.AGENTIC_DOOR_AT; }
});
