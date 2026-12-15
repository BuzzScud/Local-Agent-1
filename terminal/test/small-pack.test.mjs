// The small-model pack (terminal/src/agent/small-pack.mjs) runs only when the app decides: when the model decides (the
// lean harness, Claude, hearth) nothing of it runs, and the loop is the same for every model.
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agent } from '../src/agent/agent.mjs';
import { systemPrompt } from '../src/agent/prompt.mjs';
import { MODELS, DEFAULT_MODEL } from '../../models/index.mjs';
import { startFakeServer } from './fake-server.mjs';

const model = MODELS[DEFAULT_MODEL];
const project = () => { const d = mkdtempSync(join(tmpdir(), 'pack-')); writeFileSync(join(d, 'a.js'), 'export const a = 1;\n'); return d; };

async function run(way) {
  const cwd = project();
  const fake = await startFakeServer([{ text: 'a is 1.' }]);
  const agent = new Agent({ url: fake.url, model, cwd, system: systemPrompt({ cwd, git: 'test' }), thinking: false, mode: 'edits', flows: false, way, ask: async () => ({ choice: 'yes' }) });
  const called = [];
  for (const m of ['packChat', 'packAsk', 'packPaths', 'packRead']) {
    const real = agent[m].bind(agent);
    agent[m] = (...a) => { called.push(m); return real(...a); };
  }
  const reason = await agent.send('what is a in a.js?');
  await fake.close();
  return { reason, called, agent };
}

test('the model deciding: none of the pack runs, and the answer stands', async () => {
  const { reason, called, agent } = await run('model');
  expect(reason).toBe('done');
  expect(called).toEqual([]);
  expect(agent.messages.at(-1)).toMatchObject({ role: 'assistant', content: 'a is 1.' });
});

test('the app deciding: the pack asks, picks its path, then reads ahead, in that order', async () => {
  const { reason, called } = await run('app');
  expect(reason).toBe('done');
  expect(called).toEqual(['packChat', 'packAsk', 'packPaths', 'packRead']);
});

test('the lean harness is the model deciding', () => {
  const cwd = project();
  const agent = new Agent({ url: 'http://127.0.0.1:9', model, cwd, system: 'x', lean: true });
  expect(agent.packOn()).toBe(false);
  expect(new Agent({ url: 'http://127.0.0.1:9', model, cwd, system: 'x', way: 'app' }).packOn()).toBe(true);
  expect(new Agent({ url: 'http://127.0.0.1:9', model, cwd, system: 'x', way: 'app' }).packOn({ wake: true })).toBe(false);
});
