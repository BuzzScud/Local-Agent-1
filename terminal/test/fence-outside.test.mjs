// A command the fence turned away gets one question, run it once outside the sandbox (tools/sandbox.mjs fenceBlocked,
// agent-step.mjs outsideAsker, the Bash tool in agent/tools.mjs), as Claude Code asks; never in Plan or Don't ask, never
// in a helper, never in Bypass (no fence there), and nothing changes without a yes.
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { fenceBlocked, sandboxAvailable } from '../src/tools/sandbox.mjs';
import { execute } from '../src/agent/tools.mjs';
import { Agent } from '../src/agent/agent.mjs';
import { MODELS, DEFAULT_MODEL } from '../../models/index.mjs';

test('what the fence turned away is told from what a command printed', () => {
  expect(fenceBlocked('cat: /Users/x/.zshrc: Operation not permitted')).toMatch(/turned it away/);
  expect(fenceBlocked('curl: (6) Could not resolve host: example.com', 'curl https://example.com')).toMatch(/internet/);
  expect(fenceBlocked('zsh: operation not permitted: open')).toMatch(/start apps/);
  expect(fenceBlocked('log: Cannot run while sandboxed')).toMatch(/does not run inside/);
  expect(fenceBlocked('zsh: operation not permitted: ps')).toBe(''); // the app runs ps itself
  expect(fenceBlocked('Error: Cannot find module x')).toBe('');
});

test('who is asked: never in Plan or Don\'t ask, never a helper, never with nobody there', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fence-'));
  const mk = (o) => new Agent({ url: 'http://127.0.0.1:9', model: MODELS[DEFAULT_MODEL], cwd, system: 'x', ...o });
  expect(mk({ ask: async () => ({ choice: 'yes' }), mode: 'ask' }).outsideAsker()).toBeFunction();
  expect(mk({ ask: async () => ({ choice: 'yes' }), mode: 'plan' }).outsideAsker()).toBe(null);
  expect(mk({ ask: async () => ({ choice: 'yes' }), mode: 'dontask' }).outsideAsker()).toBe(null);
  expect(mk({ mode: 'ask' }).outsideAsker()).toBe(null);
  const helper = mk({ ask: async () => ({ choice: 'yes' }) });
  helper.isHelper = true;
  expect(helper.outsideAsker()).toBe(null);
});

test('the question carries the reason, and only a yes counts', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fence-'));
  const asked = [];
  const agent = new Agent({ url: 'http://127.0.0.1:9', model: MODELS[DEFAULT_MODEL], cwd, system: 'x', mode: 'ask', ask: async (q) => { asked.push(q); return { choice: asked.length === 1 ? 'no' : 'yes' }; } });
  const ask = agent.outsideAsker();
  expect(await ask('cat ~/.zshrc', 'the sandbox turned it away')).toBe(false);
  expect(await ask('cat ~/.zshrc', 'the sandbox turned it away')).toBe(true);
  expect(asked[0]).toMatchObject({ name: 'Bash', once: true, outside: 'Blocked: the sandbox turned it away. Run it once outside the sandbox?' });
});

test.skipIf(!sandboxAvailable())('a read of the home folder: blocked, asked, run outside after a yes; left blocked after a no', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'fence-'));
  const home = mkdtempSync(join(homedir(), '.fence-test-'));
  writeFileSync(join(home, 'note.txt'), 'plum-kettle-41\n');
  const command = `cat ${join(home, 'note.txt')}`;
  const env = (answer) => ({ cwd, permissionsNow: () => ({ mode: 'ask' }), askOutside: async () => answer, maxResultChars: 20_000 });
  const no = await execute('Bash', { command }, {}, env(false));
  expect(no.error).toBe(true);
  expect(no.text).not.toContain('plum-kettle-41');
  const yes = await execute('Bash', { command }, {}, env(true));
  expect(yes.text).toContain('plum-kettle-41');
  expect(yes.text).toContain('(Run once outside the sandbox, after the user said yes.)');
  expect(yes.view.outside).toBe(true);
  rmSync(home, { recursive: true, force: true });
});
