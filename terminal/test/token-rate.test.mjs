// Tokens at the conversation's own rate (agent.mjs tok, learnTokPer): what the agent sizes follows its server's count,
// not a fixed 3.6 characters a token. Code and non-English text run nearer 2.5, and at 3.6 a request the app thought fit
// passed the door's limit.
import { test, expect } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agent } from '../src/agent/agent.mjs';
import { TOK_PER, tokFor } from '../src/agent/agent-said.mjs';
import { MODELS, DEFAULT_MODEL } from '../../models/index.mjs';

const make = () => new Agent({ url: 'http://127.0.0.1:9', model: MODELS[DEFAULT_MODEL], cwd: mkdtempSync(join(tmpdir(), 'tok-')), system: 'You help.', flows: false });

test('before any count it is the old guess; after one it is the server\'s', () => {
  const a = make();
  expect(a.tokPer).toBe(TOK_PER);
  expect(a.tok('x'.repeat(360))).toBe(100);
  expect(a.learnTokPer(25_000, 10_000)).toBe(true);
  expect(a.tokPer).toBe(2.5);
  expect(a.tok('x'.repeat(250))).toBe(100);
  expect(a.learnTokPer(35_000, 10_000)).toBe(true); // blended with what was known
  expect(a.tokPer).toBe(3);
});

test('a small request or an odd count teaches nothing', () => {
  const a = make();
  expect(a.learnTokPer(5_000, 1_000)).toBe(false); // too small to say
  expect(a.learnTokPer(90_000, 10_000)).toBe(false); // 9 a token: a server counting only what it had not cached
  expect(a.learnTokPer(10_000, 10_000)).toBe(false); // 1 a token
  expect(a.learnTokPer(30_000, undefined)).toBe(false);
  expect(a.tokPer).toBe(TOK_PER);
});

test('another model starts from the guess again', () => {
  const a = make();
  a.learnTokPer(25_000, 10_000);
  a.model = { ...a.model, id: 'another' };
  a.learnTokPer(5_000, 1_000);
  expect(a.tokPer).toBe(TOK_PER);
});

test('what the conversation holds is counted at the learnt rate', () => {
  const a = make();
  a.messages.push({ role: 'user', content: 'y'.repeat(2500) }, { role: 'assistant', content: '', tool_calls: [{ id: '1', function: { name: 'Read', arguments: '{"path":"a.js"}' } }] });
  const words = a.messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 0), 0);
  expect(a.sentChars([{ n: 1 }])).toBe(words + 'Read'.length + '{"path":"a.js"}'.length + '[{"n":1}]'.length);
  a.ctxUsed = 0;
  const before = a.estNow();
  a.learnTokPer(25_000, 10_000);
  expect(a.estNow()).toBeGreaterThan(before);
  expect(tokFor({}, 'x'.repeat(36))).toBe(10); // a part on its own: the guess
});
