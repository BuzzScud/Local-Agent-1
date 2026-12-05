// On hearth a conversation keeps the instructions it started with (5 Dec 2026, the owner: "thats where it felt slow, i want to
// optimize that"; their pick "Note with next message"). Instructions built again mid-conversation (a skill saved, AGENTS.md
// edited) changed the top of the prompt, and hearth's server read all of it again: 72k tokens in 180 s on 4 Dec. Now what
// changed goes with the next message, and the instructions as they are go in at the top where it is read again anyway (notes
// when memory fills, /clear). Elsewhere, and for a change too big for a note, they are built again at once, as before.
// A conversation on the stand-in Ollama service (fake-ollama.mjs).
import { test, expect, afterAll } from 'bun:test';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME = mkdtempSync(join(tmpdir(), 'agentic-instructions-kept-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
process.env.AGENTIC_WARM_NEXT = 'off';
const { Agent } = await import('../src/agent/agent.mjs');
const { systemPrompt } = await import('../src/agent/prompt.mjs');
const { systemNews, SYSTEM_NEWS_MAX } = await import('../src/agent/agent-said.mjs');
const { MODELS, DEFAULT_MODEL, setEndpoint, dropEndpoint } = await import('../../models/index.mjs');
const { fakeOllama } = await import('./fake-ollama.mjs');

const closing = [];
afterAll(async () => { for (const c of closing) await c(); });
const RULE = '- Always say which file you changed.';

// Two messages with AGENTS.md saved between them (more: what is added to it). → the agent and every step's request.
async function twoMessages({ hearth, more = RULE }) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'agentic-instructions-kept-')));
  writeFileSync(join(cwd, 'AGENTS.md'), '# Rules\n- Answer in English.\n');
  const fake = await fakeOllama();
  closing.push(() => fake.close?.());
  setEndpoint(fake.url, { remote: true, kind: 'ollama', ollama: true, tools: true, model: 'coder:30b', label: 'svc', ...(hearth ? { hearth: true } : {}) });
  closing.push(() => dropEndpoint(fake.url));
  const agent = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd, system: systemPrompt({ cwd, git: 'test' }), thinking: false, flows: false, verify: false, confirmPlan: false, way: 'model', memory: false, mode: 'bypass', ask: async () => ({ choice: 'yes' }) });
  agent.refreshNotes(); // the instructions as the folder has them, before the first message
  const said = [];
  agent.on('note', (e) => said.push(e.text));
  await agent.send('hello');
  writeFileSync(join(cwd, 'AGENTS.md'), `# Rules\n- Answer in English.\n${more}\n`);
  await agent.send('and again');
  const steps = fake.chats().filter((b) => b.tools?.length);
  return { agent, steps, said };
}
const lastAsk = (body) => body.messages.findLast((m) => m.role === 'user').content;

test('on hearth: the instructions stay as they started, and the saved change goes with the next message', async () => {
  const { agent, steps, said } = await twoMessages({ hearth: true });
  expect(steps.length).toBeGreaterThanOrEqual(2);
  expect(new Set(steps.map((b) => b.messages[0].content)).size).toBe(1);
  expect(steps[0].messages[0].content).not.toContain(RULE);
  const ask = lastAsk(steps.at(-1));
  expect(ask).toContain('Your instructions changed since this conversation began');
  expect(ask).toContain(RULE);
  expect(lastAsk(steps[0])).not.toContain('Your instructions changed');
  expect(said.some((t) => /^Your saved instructions go with this message as a note/.test(t))).toBe(true);
  // Told once: a third message with nothing saved carries no note.
  await agent.send('one more');
  expect(agent.turn.system ?? null).toBe(null);
  // Notes when memory fills start it over from the top: the instructions as they are now go in there.
  expect(agent.messages[0].content).not.toContain(RULE);
  expect(agent.restartFrom('I said hello three times. Next: wait for the user.')).toBe(true);
  expect(agent.messages[0].content).toContain(RULE);
  expect(agent.systemNext).toBe(null);
});

test('on hearth, a change too big for a note builds the instructions again at once', async () => {
  const more = Array.from({ length: 200 }, (_, i) => `- Rule ${i + 1}: keep every page under one screen and say where it is saved.`).join('\n');
  const { steps } = await twoMessages({ hearth: true, more });
  expect(steps.at(-1).messages[0].content).toContain('Rule 100:') // (the rules file is cut to fit, so not all 200);
  expect(lastAsk(steps.at(-1))).not.toContain('Your instructions changed');
});

test('on another service the instructions are built again at once, as before', async () => {
  const { steps } = await twoMessages({ hearth: false });
  expect(steps[0].messages[0].content).not.toContain(RULE);
  expect(steps.at(-1).messages[0].content).toContain(RULE);
  expect(lastAsk(steps.at(-1))).not.toContain('Your instructions changed');
});

test('the note says the lines now in and no longer in; nothing when none changed; null when too many did', () => {
  const news = systemNews('a\nb\nc', 'a\nc\nd');
  expect(news).toContain('From now on they hold these lines too:\nd');
  expect(news).toContain('They no longer hold these lines:\nb');
  expect(systemNews('a\nb', 'a\nb')).toBe('');
  expect(systemNews('a', 'a\n\n')).toBe('');
  expect(systemNews('a', `a\n${'x'.repeat(SYSTEM_NEWS_MAX)}`)).toBe(null);
});

test('on hearth, a saved change taken back is told too, and nothing is told twice', async () => {
  const { agent, steps } = await twoMessages({ hearth: true });
  expect(lastAsk(steps.at(-1))).toContain(RULE);
  // AGENTS.md back as it was: the next message says the line is gone
  writeFileSync(join(agent.cwd, 'AGENTS.md'), '# Rules\n- Answer in English.\n');
  await agent.send('third');
  const third = agent.turn.system?.notes ?? '';
  expect(third).toContain('They no longer hold these lines:');
  expect(third).toContain(RULE);
  await agent.send('fourth');
  expect(agent.turn.system ?? null).toBe(null);
});
