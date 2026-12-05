// A long window's memory (4 Dec 2026, the owner: "we need to fix this"): a window on hearth grew to 16 GB in 5 hours and filled
// the disk with swap. Measured on a stand-in: each streamed piece of thinking drew the window once and copied the whole thinking
// so far (the loop check's slice), and the app carried React's development build. Now pieces are drawn together at most every
// LIVE_MS, the loop check reads a short tail, and the app is built as production.
import { test, expect } from 'bun:test';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runPart } from '../src/app/app-run.mjs';
import { isLooping, tailOf, LOOP_TAIL } from '../src/agent/agent-said.mjs';

const ROOT = join(import.meta.dir, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The window's side of a reply: a stand-in agent and a `self` that keeps the live state and counts its draws.
function window() {
  const agent = new EventEmitter();
  agent.messages = [];
  const state = { live: { phase: 'working', tokens: 0 } };
  let draws = 0;
  const own = {
    agent,
    S: { current: state },
    setLive: (f) => { draws++; state.live = typeof f === 'function' ? f(state.live) : f; },
    push: () => {},
    fold: () => {},
  };
  const self = new Proxy(own, { get: (t, k) => (k in t ? t[k] : typeof k === 'string' ? () => {} : undefined) });
  const off = runPart(self).agentEvents();
  return { agent, state, draws: () => draws, off };
}

test('1,500 pieces of thinking are drawn together, all of them counted, the text whole', async () => {
  process.env.AGENTIC_LIVE_MS = '30';
  const w = window();
  let all = '';
  for (let i = 0; i < 1500; i++) {
    const text = `thought ${i}. `;
    all += text;
    w.agent.emit('reasoning', { text, all });
  }
  expect(w.draws()).toBe(0); // nothing drawn piece by piece
  await sleep(80);
  expect(w.draws()).toBe(1);
  expect(w.state.live.thinking.text).toBe(all);
  expect(w.state.live.thinking.tokens).toBe(1500);
  expect(w.state.live.tokens).toBe(1500);
  w.off();
});

test('what waits is drawn before the next event, so the answer never comes before its own thinking', async () => {
  process.env.AGENTIC_LIVE_MS = '30';
  const w = window();
  w.agent.emit('reasoning', { text: 'a', all: 'a' });
  w.agent.emit('text', { text: 'Hi', all: 'Hi' });
  expect(w.draws()).toBe(0);
  w.agent.emit('assistant', { text: 'Hi', reasoning: 'a', thinkSecs: 1 });
  expect(w.draws()).toBe(2); // the pieces, then the answer's own
  expect(w.state.live.thinking).toBe(null);
  expect(w.state.live.text).toBe(null);
  await sleep(80);
  expect(w.state.live.thinking).toBe(null); // nothing late puts them back
  w.off();
});

test('a reset to idle that came after them wins, and closing the window draws what waits', async () => {
  process.env.AGENTIC_LIVE_MS = '30';
  const w = window();
  w.agent.emit('reasoning', { text: 'a', all: 'a' });
  w.state.live = { phase: 'idle' }; // /compact, a second opinion or a stop set it straight
  await sleep(80);
  expect(w.state.live).toEqual({ phase: 'idle' });
  w.state.live = { phase: 'working', tokens: 0 };
  w.agent.emit('reasoning', { text: 'b', all: 'b' });
  w.off();
  expect(w.state.live.thinking.text).toBe('b');
});

test('the loop check on a short tail says what it said on the whole text, piece by piece', () => {
  expect(LOOP_TAIL).toBeGreaterThanOrEqual(240);
  const streams = [
    Array.from({ length: 400 }, (_, i) => `step ${i} reads the next part of the log. `),
    [...Array.from({ length: 60 }, (_, i) => `part ${i} `), ...Array.from({ length: 300 }, () => '// ')],
    [...Array.from({ length: 40 }, (_, i) => `x${i} `), ...Array.from({ length: 200 }, () => 'ab')],
  ];
  for (const pieces of streams) {
    let all = '';
    let tail = '';
    let first = { whole: -1, tail: -1 };
    pieces.forEach((p, i) => {
      all += p;
      tail = tailOf(tail, p);
      const a = isLooping(all);
      const b = isLooping(tail);
      expect(b).toBe(a);
      if (a && first.whole < 0) first.whole = i;
      if (b && first.tail < 0) first.tail = i;
    });
    expect(first.tail).toBe(first.whole);
  }
  expect(tailOf('', undefined)).toBe('');
});

test('the app the launcher builds is production, without the shell’s NODE_ENV', () => {
  const launcher = readFileSync(join(ROOT, 'terminal', 'app', 'agentic-coder-launcher.sh'), 'utf8');
  expect(launcher).toContain(`env -u NODE_ENV "$BUN" build --compile --minify --define 'process.env.NODE_ENV="production"' terminal/src/cli.jsx`);
  const model = readFileSync(join(ROOT, 'terminal', 'src', 'agent', 'agent-model.mjs'), 'utf8');
  expect(model).not.toMatch(/isLooping\(turn\.(?:reasoning|text)\)|isLooping\(c\.args\)/);
});
