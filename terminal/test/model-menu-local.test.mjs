// The model menu's This Mac side and /model <name> (14 Dec 2026, the owner: "update the agentic coder ui too, so i can
// choose between api or a local model on the mac"): every model on /model's list with whether it is here, its size and
// speed, the one in use; and a name typed after /model found by id, by name or by the start of either.
import { test, expect } from 'bun:test';
import { menuLocal, localByWord } from '../src/app/model-menu.mjs';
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
