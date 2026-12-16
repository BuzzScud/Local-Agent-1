// The model menu's This Mac side and /model <name> (14 Dec 2026, the owner: "update the agentic coder ui too, so i can
// choose between api or a local model on the mac"): every model on /model's list with whether it is here, its size and
// speed, the one in use; and a name typed after /model found by id, by name or by the start of either.
import { test, expect } from 'bun:test';
import { menuLocal, localByWord, menuHealth } from '../src/app/model-menu.mjs';
import { getLocalModel } from '../src/app/slash-model.mjs';
import { EventEmitter } from 'node:events';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MODELS, modelPath, serverBinOf } from '../../models/index.mjs';

test('menuLocal: every model, ready only with its file and its engine here, the one in use on this Mac marked', () => {
  const b = MODELS.bonsai25;
  const here = (p) => p === modelPath(b) || p === serverBinOf(b);
  const rows = menuLocal({ id: 'bonsai25', name: b.name }, { here });
  // every model, the one in use first, then the ready ones, then those not here (each in /model's order)
  expect(rows.map((r) => r.id).sort()).toEqual(Object.keys(MODELS).sort());
  expect(rows[0].id).toBe('bonsai25');
  expect(menuLocal(null, { here }).map((r) => r.id)).toEqual(['bonsai25', ...Object.keys(MODELS).filter((k) => k !== 'bonsai25')]);
  const row = rows.find((r) => r.id === 'bonsai25');
  expect(row).toMatchObject({ name: 'Bonsai 2.5 27B', ready: true, on: true, gb: '7.5 GB', write: 13.8, read: 53, setup: null });
  const qwen = rows.find((r) => r.id === 'qwen');
  expect(qwen).toMatchObject({ ready: false, on: false, setup: 'coding setup --model qwen' });
  // its file here but not its engine: not ready yet
  expect(menuLocal(null, { here: (p) => p === modelPath(b) }).find((r) => r.id === 'bonsai25')).toMatchObject({ ready: false, file: true, engine: false, setup: 'coding setup --model bonsai25' });
  // on a remote nothing here is in use
  expect(menuLocal({ id: 'bonsai25', remote: { source: 'hearth' } }, { here }).some((r) => r.on)).toBe(false);
});

test('localByWord: an id, a name with or without spaces, or the start of one; nothing for none or several', () => {
  expect(localByWord('bonsai25')?.id).toBe('bonsai25');
  expect(localByWord('Bonsai 2.5 27B')?.id).toBe('bonsai25');
  expect(localByWord('bonsai')?.id).toBe('bonsai25');
  expect(localByWord('QWEN')?.id).toBe('qwen');
  expect(localByWord('k2')?.id).toBe('k2');
  expect(localByWord('gemma')).toBe(null);
  expect(localByWord('')).toBe(null);
});

// 16 Dec 2026 (the owner's pick "1 · Full redesign": each row says if it is online and how fast, and Get for a model
// not here): a service's state, context and first word's wait come only from what this window saw, never a ping; one
// used earlier keeps its context and wait without a dot. Get runs `coding setup --model <id>` behind the conversation,
// the row says so meanwhile, and a note says when it is done or why it stopped.
test('menuHealth: the one in use from its connection, one used earlier keeps what it had, no dot for it', () => {
  const seen = new Map();
  const two = [{ id: 'hearth', on: true }, { id: 'claude', on: false }];
  expect(menuHealth(two, { state: 'on', ctx: 262_144, firstWordMs: 412.6 }, seen)).toEqual([{ id: 'hearth', on: true, st: 'online', ctx: '256k', ms: 413 }, { id: 'claude', on: false }]);
  // connecting with no new reply: the wait it had stays
  expect(menuHealth(two, { state: 'connecting', ctx: 262_144, firstWordMs: null }, seen)[0]).toEqual({ id: 'hearth', on: true, st: 'busy', ctx: '256k', ms: 413 });
  expect(menuHealth(two, { state: 'down' }, seen)[0].st).toBe('offline');
  // after a switch to Claude: hearth keeps its context and wait, with no state
  const after = menuHealth([{ id: 'hearth', on: false }, { id: 'claude', on: true }], { state: 'on', ctx: 1_048_576, firstWordMs: 1200 }, seen);
  expect(after).toEqual([{ id: 'hearth', on: false, ctx: '256k', ms: 413 }, { id: 'claude', on: true, st: 'online', ctx: '1M', ms: 1200 }]);
});

test('getLocalModel: runs coding setup --model <id> behind, the menu says getting, a note when done or stopped', async () => {
  const home = mkdtempSync(join(tmpdir(), 'mm-get-'));
  const was = process.env.AGENTIC_HOME; process.env.AGENTIC_HOME = home;
  try {
    const notes = [], self = { push: (m) => notes.push(m) };
    const child = new EventEmitter(), calls = [];
    const run = (cmd, args, opts) => { calls.push([cmd, args, opts.stdio[0]]); return child; };
    expect(getLocalModel(self, 'qwen', { run, command: ['/bin/coding'], here: () => false })).toBe(true);
    expect(calls).toEqual([['/bin/coding', ['setup', '--model', 'qwen'], 'ignore']]);
    expect(existsSync(join(home, 'logs', 'setup-qwen.log'))).toBe(true);
    expect(notes[0].text).toStartWith(`Getting ${MODELS.qwen.name} (`);
    expect(menuLocal(null, { here: () => false }).find((r) => r.id === 'qwen').getting).toBe(true);
    // again while it runs: nothing new started
    getLocalModel(self, 'qwen', { run, command: ['/bin/coding'], here: () => false });
    expect([calls.length, notes[1].text]).toEqual([1, expect.stringContaining('still being set up')]);
    child.emit('exit', 0);
    expect(notes[2]).toMatchObject({ tone: 'ok', text: `${MODELS.qwen.name} is ready on this Mac: pick it in the model menu, or /model qwen.` });
    expect(menuLocal(null, { here: () => false }).find((r) => r.id === 'qwen').getting).toBe(undefined);
    // one that stops says where to look; one already here starts nothing; an unknown name says so
    const c2 = new EventEmitter();
    getLocalModel(self, 'qwen', { run: () => c2, command: ['/bin/coding'], here: () => false });
    c2.emit('exit', 1);
    expect(notes.at(-1)).toMatchObject({ tone: 'warn', text: expect.stringContaining('stopped (exit 1)') });
    const n = calls.length;
    getLocalModel(self, 'qwen', { run, command: ['/bin/coding'], here: () => true });
    expect([calls.length, notes.at(-1).text]).toEqual([n, expect.stringContaining('already on this Mac')]);
    expect(getLocalModel(self, 'gemma', { run, here: () => false })).toBe(false);
  } finally { if (was === undefined) delete process.env.AGENTIC_HOME; else process.env.AGENTIC_HOME = was; }
});
