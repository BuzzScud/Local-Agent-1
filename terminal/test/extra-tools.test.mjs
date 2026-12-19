// The 44 added tools (the owner's ask, 18 Dec 2026: more tools, all on by default): file operations
// (tools/fileops.mjs), git (tools/git.mjs), the terminal (tools/shell.mjs) and debugging
// (tools/debug.mjs), wired into tools-defs.mjs (the definitions), tools.mjs (the calls) and
// permissions.mjs (the decisions). The tests are of what they do, as tools-audit.test.mjs is: the
// definitions, the decisions in each mode, and the calls run for real in a temp project.
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

process.env.AGENTIC_HOME = mkdtempSync(join(tmpdir(), 'agentic-extra-tools-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { toolDefs } = await import('../src/agent/tools-defs.mjs');
const { decide } = await import('../src/agent/permissions.mjs');
const { execute } = await import('../src/agent/tools.mjs');
const { FILEOPS } = await import('../src/tools/fileops.mjs');
const { GIT } = await import('../src/tools/git.mjs');
const { SHELL } = await import('../src/tools/shell.mjs');
const { DEBUG } = await import('../src/tools/debug.mjs');

const ADDED = [...FILEOPS, ...GIT, ...SHELL, ...DEBUG];
const project = () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'agentic-extra-tools-')));
  writeFileSync(join(cwd, 'a.txt'), 'one\ntwo\nthree\n');
  return cwd;
};
const ctx = (cwd, extra = {}) => ({ mode: 'ask', cwd, inside: true, rules: {}, rel: 'a.txt', ...extra });
const envOf = (cwd, mode = 'bypass') => ({ cwd, home: process.env.AGENTIC_HOME, maxResultChars: 4000, permissionsNow: () => ({ mode }), signal: new AbortController().signal, jobs: null });

test('the 44 new tools are all in the app\'s tool list, each with a description and object parameters', () => {
  expect(ADDED.length).toBe(44);
  const defs = toolDefs('app');
  const names = defs.map((d) => d.name);
  expect(new Set(names).size).toBe(names.length); // no two tools with one name
  for (const name of ADDED) expect(names).toContain(name);
  for (const d of defs.filter((x) => ADDED.includes(x.name))) {
    expect(d.description.length).toBeGreaterThan(20);
    expect(d.parameters.type).toBe('object');
  }
});

test('the new tools\' decisions: reads run where reading runs, changes ask as your mode says, and a deletion, a commit, a kill and the shell history always ask', () => {
  const cwd = project();
  // Reads: as Read, inside the project; plan mode lets them.
  expect(decide('GitStatus', {}, ctx(cwd)).decision).toBe('allow');
  expect(decide('StatFile', { path: 'a.txt' }, ctx(cwd)).decision).toBe('allow');
  expect(decide('Which', { name: 'git' }, ctx(cwd)).decision).toBe('allow');
  expect(decide('LogTail', { path: 'a.txt' }, ctx(cwd, { mode: 'plan' })).decision).toBe('allow');
  expect(decide('StatFile', { path: 'a.txt' }, ctx(cwd, { inside: false })).decision).toBe('deny');
  // Plan mode: nothing that changes or runs.
  expect(decide('CopyFile', { from: 'a.txt', to: 'b.txt' }, ctx(cwd, { mode: 'plan' })).decision).toBe('deny');
  expect(decide('GitCommit', { message: 'x' }, ctx(cwd, { mode: 'plan' })).decision).toBe('deny');
  expect(decide('RunScript', { path: 's.sh' }, ctx(cwd, { mode: 'plan' })).decision).toBe('deny');
  // Bypass runs them all.
  expect(decide('DeleteFile', { path: 'a.txt' }, ctx(cwd, { mode: 'bypass' })).decision).toBe('allow');
  expect(decide('GitCommit', { message: 'x' }, ctx(cwd, { mode: 'bypass' })).decision).toBe('allow');
  // Always ask, with no "don't ask again": a deletion, a commit, a revert, a kill, the history.
  for (const [name, args] of [['DeleteFile', { path: 'a.txt' }], ['GitCommit', { message: 'x' }], ['GitRevert', { ref: 'abc' }], ['KillProcess', { pid: 1 }], ['CmdHistory', {}]]) {
    const d = decide(name, args, ctx(cwd, { mode: 'edits' }));
    expect({ name, d: d.decision, once: d.once }).toEqual({ name, d: 'ask', once: true });
  }
  // Changes: as an Edit, in your mode.
  expect(decide('CopyFile', { from: 'a.txt', to: 'b.txt' }, ctx(cwd, { mode: 'edits' })).decision).toBe('allow');
  expect(decide('CopyFile', { from: 'a.txt', to: 'b.txt' }, ctx(cwd)).decision).toBe('ask');
  expect(decide('GitBranch', { action: 'create', name: 'side' }, ctx(cwd, { mode: 'auto' })).decision).toBe('allow');
  // A protected file always asks, whatever the mode.
  expect(decide('MoveFile', { from: 'a.txt', to: '.env' }, ctx(cwd, { mode: 'edits' })).decision).toBe('ask');
  // The ones that run a command: as Bash — Auto checks, the rest ask.
  expect(decide('RunScript', { path: 's.sh' }, ctx(cwd, { mode: 'auto' })).decision).toBe('check');
  expect(decide('RunScript', { path: 's.sh' }, ctx(cwd)).decision).toBe('ask');
  expect(decide('EvalRepl', { code: '1' }, ctx(cwd, { mode: 'auto' })).decision).toBe('check');
  // What is not one of them is still unknown.
  expect(decide('NoSuchTool', {}, ctx(cwd)).decision).toBe('deny');
});

test('the file tools do what they say: copy, move, delete, make, stat, find, diff, patch, tail and tree', async () => {
  const cwd = project();
  const env = envOf(cwd);
  const call = (name, args) => execute(name, args, {}, env);
  let r = await call('CopyFile', { from: 'a.txt', to: 'sub/b.txt' });
  expect(r.error).toBeUndefined();
  expect(readFileSync(join(cwd, 'sub/b.txt'), 'utf8')).toBe('one\ntwo\nthree\n');
  r = await call('CopyFile', { from: 'a.txt', to: 'sub/b.txt' });
  expect(r.error).toBe(true); // already there, no overwrite
  r = await call('MoveFile', { from: 'sub/b.txt', to: 'c.txt' });
  expect(r.error).toBeUndefined();
  expect(existsSync(join(cwd, 'c.txt'))).toBe(true);
  expect(existsSync(join(cwd, 'sub/b.txt'))).toBe(false);
  r = await call('MakeDir', { path: 'deep/deeper' });
  expect(r.error).toBeUndefined();
  expect(existsSync(join(cwd, 'deep/deeper'))).toBe(true);
  r = await call('StatFile', { path: 'a.txt' });
  expect(r.text).toContain('a.txt');
  r = await call('FindFile', { pattern: '*.txt' });
  expect(r.text).toContain('a.txt');
  r = await call('DiffFiles', { a: 'a.txt', b: 'c.txt' });
  expect(r.error).toBeUndefined();
  expect(r.text).toContain('identical');
  r = await call('ApplyPatch', { patch: '--- a/d.txt\n+++ b/d.txt\n@@ -0,0 +1 @@\n+hello\n', check: true });
  expect(r.error).toBeUndefined();
  expect(r.text).toContain('applies cleanly');
  r = await call('TailFile', { path: 'a.txt', lines: 2 });
  expect(r.text).toContain('three');
  expect(r.text).not.toContain('one');
  r = await call('FileTree', { path: '.' });
  expect(r.text).toContain('a.txt');
  r = await call('DeleteFile', { path: 'c.txt' });
  expect(r.error).toBeUndefined();
  expect(existsSync(join(cwd, 'c.txt'))).toBe(false);
  // A path outside the project is refused by the tool itself, whatever the mode.
  r = await call('CopyFile', { from: 'a.txt', to: '/tmp/extra-tools-outside.txt' });
  expect(r.error).toBe(true);
});

test('the git tools run in the repo: status, a commit when asked, log, branches, worktrees; outside a repo they say so', async () => {
  const cwd = project();
  spawnSync('git', ['init', '-q'], { cwd });
  spawnSync('git', ['config', 'user.email', 't@t.t'], { cwd });
  spawnSync('git', ['config', 'user.name', 'T'], { cwd });
  const env = envOf(cwd);
  const call = (name, args) => execute(name, args, {}, env);
  let r = await call('GitStatus', {});
  expect(r.text).toContain('a.txt');
  r = await call('GitCommit', { message: 'the first commit', all: true });
  expect(r.error).toBeUndefined();
  expect(spawnSync('git', ['log', '--oneline'], { cwd, encoding: 'utf8' }).stdout).toContain('the first commit');
  r = await call('GitLog', { n: 5 });
  expect(r.text).toContain('the first commit');
  r = await call('GitDiff', {});
  expect(r.error).toBeUndefined();
  r = await call('GitBranch', { action: 'create', name: 'side' });
  expect(r.error).toBeUndefined();
  r = await call('GitBranch', { action: 'list' });
  expect(r.text).toContain('side');
  r = await call('GitWorktree', { action: 'list' });
  expect(r.error).toBeUndefined();
  r = await call('GitStash', { action: 'list' });
  expect(r.error).toBeUndefined();
  // Outside a repo, the git tools say so.
  const plain = project();
  r = await execute('GitStatus', {}, {}, envOf(plain));
  expect(r.error).toBe(true);
  expect(r.text).toContain('not a git repository');
});
test('the terminal tools run through the same door as Bash: which, processes, env, a script, a session that keeps its place', async () => {
  const cwd = project();
  writeFileSync(join(cwd, 'hello.sh'), '#!/bin/sh\necho "hello from the script"\n');
  const env = envOf(cwd);
  const call = (name, args) => execute(name, args, {}, env);
  let r = await call('Which', { name: 'sh' });
  expect(r.text).toContain('sh');
  r = await call('ListProcesses', {});
  expect(r.error).toBeUndefined();
  r = await call('EnvTool', { action: 'set', name: 'EXTRA_TOOL_TEST', value: 'yes' });
  expect(r.error).toBeUndefined();
  r = await call('EnvTool', { action: 'get', name: 'EXTRA_TOOL_TEST' });
  expect(r.text).toContain('yes');
  r = await call('RunScript', { path: 'hello.sh' });
  expect(r.error).toBeUndefined();
  expect(r.text).toContain('hello from the script');
  r = await call('ShellSession', { action: 'start', session: 'sh1' });
  expect(r.error).toBeUndefined();
  r = await call('ShellSession', { action: 'send', session: 'sh1', command: 'echo state-kept' });
  expect(r.text).toContain('state-kept');
  r = await call('ShellSession', { action: 'read', session: 'sh1' });
  expect(r.error).toBeUndefined();
  r = await call('ShellSession', { action: 'stop', session: 'sh1' });
  expect(r.error).toBeUndefined();
  // A script outside the project is refused by the tool itself.
  r = await call('RunScript', { path: '/etc/passwd' });
  expect(r.error).toBe(true);
});

test('the debugging tools: an expression evaluated, a log read, a failure saved and replayed, and the debugger\'s tools say when there is no session', async () => {
  const cwd = project();
  writeFileSync(join(cwd, 'run.log'), 'first line\nsecond line\nboom\n');
  const env = envOf(cwd);
  const call = (name, args) => execute(name, args, {}, env);
  let r = await call('EvalRepl', { code: 'console.log(6 * 7)' });
  expect(r.error).toBeUndefined();
  expect(r.text).toContain('42');
  r = await call('LogTail', { path: 'run.log' });
  expect(r.error).toBeUndefined();
  expect(r.text).toContain('boom');
  r = await call('Reproduce', { action: 'save', command: 'exit 3', note: 'a failure' });
  expect(r.error).toBeUndefined();
  expect(r.text).toContain('Saved repro1');
  r = await call('Reproduce', { action: 'list' });
  expect(r.text).toContain('exit 3');
  r = await call('Reproduce', { action: 'run', id: 'repro1' });
  expect(r.text).toMatch(/exit 3|fails/);
  for (const [name, args] of [['Breakpoint', { action: 'list' }], ['InspectVar', { expression: 'x' }], ['WatchExpr', {}]]) {
    r = await call(name, args);
    expect(r.error).toBe(true);
    expect(r.text).toContain('No program is under the debugger');
  }
});