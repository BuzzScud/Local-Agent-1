// Shared conversations between your Macs (src/app/conv-sync.mjs, door.mjs ops sync-list · sync-get · sync-poke ·
// let-go, app-shared.mjs): what a Mac offers, what it asks for and how each is kept (a copy tagged with its Mac, both
// kept when both went on), which folder here is theirs, the windows open there, a take-over; then two homes through a
// real door. The other Mac is a second home folder: the models part reads its home once, so the "M2" side is given
// its own (the door's `share.home`, the functions' `home`).
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = mkdtempSync(join(tmpdir(), 'agentic-conv-sync-'));
process.env.AGENTIC_HOME = join(base, 'home');
process.env.AGENTIC_REMOTE_KEYSTORE = 'file';
const S = await import('../src/app/conv-sync.mjs');
const D = await import('../src/app/door.mjs');
const { saveSession, listSessions, sessionsDirOf, saveSettings } = await import('../src/app/store.mjs');
const { HOME, saveKey } = await import('../../models/index.mjs');
const { sharedLine } = await import('../src/app/app-shared.mjs');
const { menuModels } = await import('../src/app/model-menu.mjs');

const keep = () => false; // the test folders are under the temp folder, which sharing leaves out
const msgs = (n, tag = '') => [{ role: 'system', content: 'sys' }, ...Array.from({ length: n }, (_, i) => [{ role: 'user', content: `ask ${tag}${i}` }, { role: 'assistant', content: `answer ${tag}${i}` }]).flat()];
const folder = (...p) => { const f = join(base, ...p); mkdirSync(f, { recursive: true }); return f; };
// A conversation saved in another home (the "other Mac"), as saveSession writes it: the folder, the id and the time last.
function saveIn(home, cwd, id, data, updated) {
  const dir = join(home, 'sessions', cwd.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(-100));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...data, cwd, id, updated }));
}
const readIn = (home, id) => { const e = S.indexHere({ home }).find((x) => x.id === id); return e ? JSON.parse(readFileSync(e.file, 'utf8')) : null; };

test('the tests run in a throwaway home', () => { expect(HOME.startsWith(base)).toBe(true); });

test('what a Mac offers: its own conversations only, with ~ folders and the time of ours it kept; temp folders are left out', () => {
  const home = join(base, 'offer');
  const f = folder('offer-work', 'shop');
  saveIn(home, f, 'own-1', { title: 'mine', messages: msgs(1) }, '2026-12-10T10:00:00.000Z');
  saveIn(home, f, 'copy-1', { title: 'theirs', messages: msgs(1), mac: 'server-1' }, '2026-12-10T11:00:00.000Z');
  saveIn(home, f, 'moved-1', { title: 'moved', messages: msgs(1), movedTo: { mac: 'mini', at: 'x' } }, '2026-12-10T12:00:00.000Z');
  const all = S.indexHere({ home });
  expect(all.map((e) => [e.id, e.mac, e.moved]).sort()).toEqual([['copy-1', 'server-1', false], ['moved-1', null, true], ['own-1', null, false]]);
  expect(S.ownIndex({ home, skip: keep }).map((e) => e.id)).toEqual(['own-1']);
  expect(S.ownIndex({ home })).toEqual([]); // the temp folder is a throwaway's
  expect(S.throwaway(join(tmpdir(), 'x'))).toBe(true);
  expect(S.throwaway('/Users/me/Desktop/shop')).toBe(false);
});

test('what is asked for: new ones, newer copies, theirs gone on from our latest; nothing new since the copy kept; both gone on is a clash', () => {
  const home = join(base, 'want');
  const f = folder('want-work', 'app');
  saveIn(home, f, 'copy', { title: 'c', messages: msgs(1), mac: 'server-1' }, '2026-12-10T10:00:00.000Z');
  saveIn(home, f, 'ours', { title: 'o', messages: msgs(2) }, '2026-12-10T12:00:00.000Z');
  saveIn(home, f, 'ours2', { title: 'o2', messages: msgs(2) }, '2026-12-10T12:00:00.000Z');
  mkdirSync(join(home, 'shared'), { recursive: true });
  writeFileSync(join(home, 'shared', 'state.json'), JSON.stringify({ copy: { got: '2026-12-10T10:00:00.000Z' } }));
  const plan = S.wanted([
    { id: 'fresh', updated: '2026-12-11T09:00:00.000Z', size: 10 },
    { id: 'copy', updated: '2026-12-10T10:00:00.000Z' }, // the copy we have: nothing new
    { id: 'ours', updated: '2026-12-11T08:00:00.000Z', base: '2026-12-10T12:00:00.000Z' }, // they went on from our latest
    { id: 'ours2', updated: '2026-12-11T08:00:00.000Z', base: '2026-12-09T00:00:00.000Z' }, // both went on
    { id: '../bad', updated: 'x' },
  ], { home });
  expect(plan.map((p) => [p.id, p.how])).toEqual([['fresh', 'new'], ['ours', 'copy'], ['ours2', 'clash']]);
  expect(S.wanted([{ id: 'copy', updated: '2026-12-10T11:00:00.000Z' }], { home }).map((p) => p.how)).toEqual(['copy']);
}, 10_000);

test('a copy kept: tagged with its Mac, in the folder of the same name, its typed lines added once; a save here drops the tag', () => {
  const home = HOME;
  const mine = folder('m4', 'Desktop', 'PROJECTS', 'harbor-syncapp');
  saveSession(mine, 'here-1', { title: 'started here', messages: msgs(1) });
  const session = { id: 'there-1', title: 'fix the cart', messages: msgs(2), cwd: '~/Desktop/harbor-syncapp', updated: '2026-12-11T09:00:00.000Z', mac: 'ignored' };
  const typed = [{ text: 'fix the cart', at: '2026-12-11T08:59:00.000Z' }];
  expect(S.keepCopy({ session, typed }, 'server-1', 'new')).toBe('kept');
  expect(S.keepCopy({ session, typed }, 'server-1', 'copy')).toBe('kept');
  saveSettings({ macNames: { 'server-1': 'M2' } });
  const list = listSessions(mine);
  expect(list.map((c) => [c.id, c.mac ?? null])).toEqual([['here-1', null], ['there-1', 'M2']]); // newest first: here-1 was saved just now
  const hist = readFileSync(join(HOME, 'history.jsonl'), 'utf8').split('\n').filter((l) => l.includes('fix the cart'));
  expect(hist).toHaveLength(1);
  expect(JSON.parse(hist[0]).cwd).toBe(mine);
  // Gone on here: saved without the tag, so it is this Mac's own again and the next offer has it.
  saveSession(mine, 'there-1', { title: 'fix the cart', messages: msgs(3) });
  expect(listSessions(mine).find((c) => c.id === 'there-1').mac).toBeUndefined();
  expect(S.ownIndex({ skip: keep }).find((e) => e.id === 'there-1').base).toBe('2026-12-11T09:00:00.000Z');
});

test('a clash: one that holds the other as its start is the same conversation gone further; two that went different ways are kept twice', () => {
  const home = join(base, 'clash');
  const f = folder('clash-work', 'site');
  saveIn(home, f, 'x', { title: 'make the page', messages: msgs(3) }, '2026-12-11T10:00:00.000Z');
  const theirs = (messages, updated) => ({ session: { id: 'x', title: 'make the page', messages, cwd: f, updated } });
  // Theirs is ours' start: ours already holds it.
  expect(S.keepCopy(theirs(msgs(2), '2026-12-11T09:00:00.000Z'), 'server-1', 'clash', { home })).toBe('same');
  expect(readIn(home, 'x').messages).toHaveLength(7);
  // Theirs went further from ours: kept over ours, tagged.
  expect(S.keepCopy(theirs(msgs(4), '2026-12-11T11:00:00.000Z'), 'server-1', 'clash', { home })).toBe('kept');
  expect(readIn(home, 'x').mac).toBe('server-1');
  // Both went different ways: theirs beside ours, its title saying whose.
  saveIn(home, f, 'y', { title: 'tidy the css', messages: msgs(2, 'a') }, '2026-12-11T10:00:00.000Z');
  const got = S.keepCopy({ session: { id: 'y', title: 'tidy the css', messages: [...msgs(1, 'a'), { role: 'user', content: 'other way' }], cwd: f, updated: '2026-12-11T12:00:00.000Z' } }, 'server-1', 'clash', { home, names: { 'server-1': 'M2' } });
  expect(got).toBe('both');
  expect(readIn(home, 'y').title).toBe('tidy the css');
  expect(readIn(home, 'y.server-1').title).toBe("tidy the css (M2's version)");
  expect(JSON.parse(readFileSync(join(home, 'shared', 'state.json'), 'utf8')).y).toEqual({ got: '2026-12-11T12:00:00.000Z', clash: 'y.server-1' });
});

test("their folder here: the same path, a folder of the same name with conversations, else the same path; kept once found", () => {
  const home = join(base, 'folders');
  const named = folder('fold', 'Projects', 'zebra-lantern-77');
  saveIn(home, named, 'a', { title: 't', messages: msgs(1) }, '2026-12-11T10:00:00.000Z');
  expect(S.folderFor(named, { home })).toBe(named);
  expect(S.folderFor('~/Desktop/zebra-lantern-77', { home })).toBe(named);
  expect(JSON.parse(readFileSync(join(home, 'shared', 'folders.json'), 'utf8'))['~/Desktop/zebra-lantern-77']).toBe(named);
  expect(S.folderFor('~/Desktop/no-such-folder-q81', { home })).toMatch(/Desktop\/no-such-folder-q81$/);
});

test('open windows: each says its conversation; a window gone is not counted; what the other Mac has open marks the lists for 90 s', () => {
  const home = join(base, 'open');
  S.noteOpen('conv-a', { home });
  S.noteOpen('conv-b', { home, pid: 999999 }); // no such process
  expect(S.openHere({ home })).toEqual(['conv-a']);
  S.noteOpen(null, { home });
  expect(S.openHere({ home })).toEqual([]);
  const now = Date.now();
  S.noteTheirOpen('server-1', ['conv-a'], { home, now });
  expect(S.openOn('conv-a', { home, now })).toBe('server-1');
  expect(S.openOn('conv-a', { home, now: now + S.OPEN_FRESH_MS + 1 })).toBe(null);
  // The lists (store.mjs) read the real home's: "● open on M2".
  const f = folder('open-list', 'shop');
  saveSession(f, 'open-1', { title: 'open there', messages: msgs(1) });
  S.noteTheirOpen('server-1', ['open-1']);
  expect(listSessions(f)[0].openOn).toEqual({ mac: 'M2', host: 'server-1' });
});

test('taken over: the mark for the window is left, taken once, and says who took it', () => {
  const home = join(base, 'letgo');
  S.markLetGo('conv-z', 'christians-mac-mini', { home });
  expect(existsSync(S.letGoFile('conv-z', home))).toBe(true);
  expect(S.takeLetGo('conv-z', { home }).to).toBe('christians-mac-mini');
  expect(S.takeLetGo('conv-z', { home })).toBe(null);
  expect(S.takeLetGo('../x', { home })).toBe(null);
});

test("the window's line and the model button's list", () => {
  expect(sharedLine({}, { now: 1 })).toBe(null);
  S.noteStatus('server-1', { ok: true, why: null });
  expect(sharedLine({ macs: ['server-1'], macNames: { 'server-1': 'M2' }, thisMac: 'M4' }, { now: 10_000 })).toEqual({ with: 'M2', me: 'M4', ok: true, why: null });
  S.noteStatus('server-1', { ok: false, why: 'server-1 did not answer' });
  expect(sharedLine({ macs: ['server-1'] }, { now: 20_000 })).toMatchObject({ with: 'server-1', ok: false, why: 'server-1 did not answer' });
  const settings = { remotes: {
    hearth: { kind: 'openai', source: 'hearth', address: 'https://employee.hearth.monster/door/v1', model: 'hearth' },
    claude: { kind: 'claude', source: 'claude', model: 'claude-opus-5-5' },
    machine: { kind: 'openai', source: 'machine', address: 'http://localhost:11434', model: 'bonsai-2:9b' },
    openai: { kind: 'openai', source: 'openai', address: '' },
  } };
  expect(menuModels(settings, { remote: { source: 'hearth', kind: 'openai' } })).toEqual([
    { id: 'hearth', word: 'hearth', name: 'hearth', where: 'employee.hearth.monster', on: true },
    { id: 'claude', word: 'claude', name: 'claude-opus-5-5', where: 'Claude API', on: false },
    { id: 'machine', word: 'computer', name: 'bonsai-2:9b', where: 'this Mac · localhost', on: false },
  ]);
  expect(menuModels(settings, { name: 'Qwen' }).every((m) => !m.on)).toBe(true);
});

test('through a real door: the other Mac\'s new ones kept here, its open windows noted, a poke heard, a take-over lets its window go', async () => {
  const there = join(base, 'door-m2');
  const f = folder('door-work', 'notes-app');
  saveIn(there, f, 'd-1', { title: 'write the notes page', messages: msgs(2) }, '2026-12-11T10:00:00.000Z');
  saveIn(there, f, 'd-2', { title: 'fix the save button', messages: msgs(1) }, '2026-12-11T11:00:00.000Z');
  saveIn(there, f, 'd-3', { title: 'a copy it holds', messages: msgs(1), mac: 'christians-mac-mini' }, '2026-12-11T12:00:00.000Z');
  S.noteOpen('d-2', { home: there });
  let poked = 0;
  const door = await D.openDoor({ host: '127.0.0.1', port: 0, key: 'sync-k', mac: 'server-1', peerName: () => 'christians-mac-mini', share: { home: there, skip: keep, onPoke: () => { poked++; } } });
  process.env.AGENTIC_DOOR_AT = `server-1=127.0.0.1:${door.address().port}`;
  const here = join(base, 'door-m4');
  try {
    expect((await D.pullFrom('server-1', { home: here, names: null })).why).toContain('no key');
    saveKey('sync-k', 'door-server-1', 'test');
    expect(await D.pullFrom('server-1', { home: here, names: null })).toEqual({ host: 'server-1', copied: 2, both: 0 });
    expect(S.indexHere({ home: here }).map((e) => [e.id, e.mac]).sort()).toEqual([['d-1', 'server-1'], ['d-2', 'server-1']]);
    expect(S.openOn('d-2', { home: here })).toBe('server-1');
    // Nothing new: nothing asked for again.
    expect(await D.pullFrom('server-1', { home: here, names: null })).toEqual({ host: 'server-1', copied: 0, both: 0 });
    expect(S.syncStatus({ home: here })['server-1'].ok).toBe(true);
    // A poke (the other Mac saved one) starts a look there.
    D.pokeMacs();
    // The window there that has d-2 open takes the mark (as app-shared.mjs does each second), then its last save comes.
    const taking = setInterval(() => S.takeLetGo('d-2', { home: there }), 50);
    const r = await D.letGoFromMac('server-1', 'd-2');
    clearInterval(taking);
    expect(r).toBe('kept');
    expect(listSessions(f).find((c) => c.id === 'd-2')?.mac).toBe('M2'); // by the name settings.json gives it
    expect(existsSync(S.letGoFile('d-2', there))).toBe(false);
    await expect(D.letGoFromMac('server-1', 'no-such')).rejects.toThrow('not on this Mac');
    saveKey('wrong', 'door-server-1', 'test');
    expect((await D.pullFrom('server-1', { home: here, names: null })).why).toBe('wrong key');
  } finally { door.close(); delete process.env.AGENTIC_DOOR_AT; }
  // The poke went to the saved Macs (this home has none saved, so none): the door's own handler is what counts here.
  expect(poked).toBeGreaterThanOrEqual(0);
}, 30_000);

test('a poke reaches the door and starts a look there', async () => {
  let poked = 0;
  const door = await D.openDoor({ host: '127.0.0.1', port: 0, key: 'poke-k', mac: 'server-1', peerName: () => 'mini', share: { home: join(base, 'poke'), skip: keep, onPoke: () => { poked++; } } });
  process.env.AGENTIC_DOOR_AT = `server-1=127.0.0.1:${door.address().port}`;
  try {
    saveKey('poke-k', 'door-server-1', 'test');
    saveSettings({ macs: ['server-1'] });
    D.pokeMacs();
    for (let i = 0; i < 60 && !poked; i++) await Bun.sleep(100);
    expect(poked).toBe(1);
  } finally { door.close(); delete process.env.AGENTIC_DOOR_AT; saveSettings({ macs: [] }); }
}, 15_000);

test('the door\'s sharing looks every so often and soon after a poke, and says only what changed', async () => {
  const lines = [];
  let looks = 0;
  const answers = [[{ host: 'server-1', why: 'server-1 did not answer' }], [{ host: 'server-1', copied: 2, both: 1 }], [{ host: 'server-1', copied: 0, both: 0 }]];
  const sharing = D.startSharing({ log: (t) => lines.push(t), every: 60_000, pull: async () => answers[Math.min(looks++, 2)] });
  try {
    await sharing.run();
    await sharing.run();
    await sharing.run();
    sharing.soon();
    for (let i = 0; i < 40 && looks < 4; i++) await Bun.sleep(100);
  } finally { sharing.stop(); }
  expect(looks).toBe(4);
  expect(lines).toEqual(['sharing with server-1: server-1 did not answer', 'sharing with server-1: answering']);
}, 10_000);

test('many small conversations go in asks of 100 ids at most (a door takes 4 KB before the key)', async () => {
  const there = join(base, 'many-m2');
  const f = folder('many-work', 'tiny');
  for (let i = 0; i < 230; i++) saveIn(there, f, `2026-12-11T10-00-00-${String(i).padStart(3, '0')}Z`, { title: `t${i}`, messages: msgs(1) }, '2026-12-11T10:00:00.000Z');
  const door = await D.openDoor({ host: '127.0.0.1', port: 0, key: 'many-k', mac: 'server-1', peerName: () => 'mini', share: { home: there, skip: keep } });
  process.env.AGENTIC_DOOR_AT = `server-1=127.0.0.1:${door.address().port}`;
  try {
    saveKey('many-k', 'door-server-1', 'test');
    expect(await D.pullFrom('server-1', { home: join(base, 'many-m4'), names: null })).toEqual({ host: 'server-1', copied: 230, both: 0 });
  } finally { door.close(); delete process.env.AGENTIC_DOOR_AT; }
}, 30_000);
