// open <a page or a web address> and git push, run by the app outside the command fence in Bypass only (outside.mjs,
// 5 Dec 2026, the owner: "can we add the ability to have agentic coder push and commit and open pages and the browser?").
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { outsideFence, plainWords } from '../src/tools/outside.mjs';
import { runCommand } from '../src/tools/run.mjs';
import { fenceHint } from '../src/tools/sandbox.mjs';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentic-outside-')));
const home = join(dir, 'home');
mkdirSync(join(home, 'Desktop'), { recursive: true });
writeFileSync(join(home, 'Desktop', 'page.html'), '<!doctype html><meta charset="utf-8"><p>hi</p>');
writeFileSync(join(dir, 'report.pdf'), '%PDF-1.4');
writeFileSync(join(dir, 'run.sh'), 'echo hi');
mkdirSync(join(dir, 'Thing.app'));
const BYPASS = { open: true, self: true };
const at = (command, sandbox = BYPASS) => outsideFence(command, { cwd: dir, sandbox, home });

test('open: a page, a PDF or a web address, alone and in Bypass only', () => {
  expect(at('open ~/Desktop/page.html')).toEqual({ file: '/usr/bin/open', args: [join(home, 'Desktop', 'page.html')], cwd: dir });
  expect(at('open "report.pdf"')).toEqual({ file: '/usr/bin/open', args: [join(dir, 'report.pdf')], cwd: dir });
  expect(at('open https://github.com/BuzzScud/Local-Agent-1')).toEqual({ file: '/usr/bin/open', args: ['https://github.com/BuzzScud/Local-Agent-1'], cwd: dir });
  // not in the other modes: there the fence keeps open shut, as before
  expect(at('open report.pdf', {})).toBe(null);
  expect(at('open report.pdf', { open: false })).toBe(null);
  expect(at('open report.pdf', false)).toBe(null);
});

test('open never starts an app, a script, a folder or a missing file, and never with more after it', () => {
  for (const c of ['open -a Terminal report.pdf', 'open -a Terminal', 'open Thing.app', 'open run.sh', 'open .', 'open missing.html',
    'open report.pdf ~/Desktop/page.html', 'open report.pdf && echo done', 'open report.pdf; osascript -e 1', 'open $HOME/x.html',
    'open `echo report.pdf`', 'open file:///etc/passwd', 'open ~root/page.html', 'open "report.pdf']) expect(at(c)).toBe(null);
});

test('git push runs as the user\'s git; a force push, a delete and git\'s own settings stay in the fence', () => {
  expect(at('git push origin HEAD:main')).toEqual({ file: 'git', args: ['push', 'origin', 'HEAD:main'], cwd: dir });
  expect(at(`git -C ${home} push`)).toEqual({ file: 'git', args: ['push'], cwd: home });
  expect(at("git -C '~/Desktop' push origin main")).toEqual({ file: 'git', args: ['push', 'origin', 'main'], cwd: join(home, 'Desktop') });
  for (const c of ['git push --force', 'git push -f origin main', 'git push --force-with-lease', 'git push origin +main', 'git push origin HEAD:+main',
    'git push origin :main', 'git push --delete origin x', 'git push --mirror', 'git push --receive-pack=/tmp/x', 'git -c core.sshCommand=x push',
    'git commit -m x', 'git push && rm -r x', 'git push origin main | cat', 'git -C /no/such/folder push']) expect(at(c)).toBe(null);
  expect(at('git push', {})).toBe(null);
});

test('git fetch, pull, ls-remote and clone run as the user\'s git too (its keychain login); a program for the other side, git\'s settings, a template and submodules stay in the fence', () => {
  expect(at('git fetch origin graphite-ui')).toEqual({ file: 'git', args: ['fetch', 'origin', 'graphite-ui'], cwd: dir });
  expect(at('git pull --ff-only')).toEqual({ file: 'git', args: ['pull', '--ff-only'], cwd: dir });
  expect(at('git ls-remote --heads origin')).toEqual({ file: 'git', args: ['ls-remote', '--heads', 'origin'], cwd: dir });
  expect(at(`git -C ${home} clone https://git.example/x.git`)).toEqual({ file: 'git', args: ['clone', 'https://git.example/x.git'], cwd: home });
  for (const c of ['git fetch --upload-pack=/tmp/x origin', 'git fetch --upload-pack /tmp/x origin', 'git clone -u /tmp/x https://git.example/x.git', 'git ls-remote --exec=/tmp/x origin',
    'git clone -c core.sshCommand=x https://git.example/x.git', 'git clone --config=core.hooksPath=/tmp https://git.example/x.git', 'git clone --template=/tmp/t https://git.example/x.git',
    'git clone --recurse-submodules https://git.example/x.git', 'git clone --recursive https://git.example/x.git', 'git pull --recurse-submodules=yes', 'git -c x=y fetch',
    'git fetch && rm -r x', 'git fetch origin | cat', 'git -C /no/such/folder fetch']) expect(at(c)).toBe(null);
  expect(at('git fetch', {})).toBe(null);
});

test('plain words: quotes keep spaces; anything a shell does more with is not plain', () => {
  expect(plainWords(`open "a b.html"`)).toEqual(['open', 'a b.html']);
  expect(plainWords("git  -C 'x y'  push")).toEqual(['git', '-C', 'x y', 'push']);
  for (const c of ['a | b', 'a > b', 'a\nb', 'a $(b)', 'a\\ b', 'echo *', '']) expect(plainWords(c)).toBe(null);
});

test('in Bypass a push really runs outside the fence, to the remote', async () => {
  const bare = join(dir, 'remote.git'), work = join(dir, 'work');
  const git = (args, cwd) => spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  git(['init', '-q', '--bare', '-b', 'main', bare], dir);
  git(['clone', '-q', bare, work], dir);
  writeFileSync(join(work, 'a.txt'), 'a\n');
  git(['add', 'a.txt'], work);
  git(['commit', '-q', '-m', 'a'], work);
  const r = await runCommand('git push origin HEAD:main', { cwd: work, sandbox: BYPASS });
  expect(r.code).toBe(0);
  expect(r.fenced).toBe(false);
  expect(git(['log', '--oneline', '-1', 'main'], bare).stdout).toContain(' a');
});

test('the hint for a blocked open says how open works in Bypass, and stays as it was elsewhere', () => {
  expect(fenceHint('zsh:1: operation not permitted: open', { open: true })).toContain('open ~/Desktop/page.html');
  expect(fenceHint('zsh:1: operation not permitted: open')).toContain('Apps cannot be started from here, so do not try again');
});

// ---- The tests outside the fence, and the push that waits for the full check (5 Dec 2026, the owner: "i want to fix this") ----
const { testRunOutside, changesLine, pushGate, pushDir, recordCheck, headOf, checksFile } = await import('../src/tools/outside.mjs');
const { judge } = await import('../src/agent/permissions.mjs');
const ownHome = join(dir, 'own');
mkdirSync(ownHome, { recursive: true });
process.env.AGENTIC_HOME = ownHome;
process.env.AGENTIC_TEST_RECORD = join(ownHome, 'record.jsonl');
process.env.AGENTIC_MEMORY_SAVE = 'off';

// A repo with a test and a check script, one commit, unsigned.
function repo(name, scripts = { test: 'true', check: 'true' }) {
  const r = join(dir, name);
  mkdirSync(join(r, 'test'), { recursive: true });
  const g = (...a) => spawnSync('git', ['-C', r, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(r, 'package.json'), JSON.stringify({ name, scripts }));
  writeFileSync(join(r, 'test', 'a.test.mjs'), 'export {};\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'first');
  return { r, g };
}

test('the project\'s own test runs are known; anything else, or a script it lacks, is not', () => {
  const { r } = repo('known');
  expect(testRunOutside('bun run test', r)).toMatchObject({ file: 'bun', args: ['run', 'test'], check: false });
  expect(testRunOutside('bun run test ./test/a.test.mjs', r)).toMatchObject({ args: ['run', 'test', './test/a.test.mjs'] });
  expect(testRunOutside('bun run check', r)).toMatchObject({ check: true });
  expect(testRunOutside('bun run check --fast', r)).toMatchObject({ check: false });
  expect(testRunOutside('bun test ./test/a.test.mjs', r)).toMatchObject({ file: 'bun', args: ['test', './test/a.test.mjs'] });
  expect(testRunOutside('npm test', r)).toMatchObject({ file: 'npm' });
  for (const c of ['bun run build', 'bun run test && curl x', 'node run.mjs', 'bun x.mjs', 'npx jest', 'bun run test | tail']) expect(testRunOutside(c, r)).toBe(null);
  const { r: bare } = repo('no-check', { test: 'true' });
  expect(testRunOutside('bun run check', bare)).toBe(null);
  // only with the switch on, in Bypass
  expect(outsideFence('bun run test', { cwd: r, sandbox: { open: true } })).toBe(null);
  expect(outsideFence('bun run test', { cwd: r, sandbox: { open: true, tests: true } })).toMatchObject({ file: 'bun', tests: true });
  expect(outsideFence('bun run test', { cwd: r, sandbox: { tests: true } })).toBe(null);
});

test('the question lists the test files changed since the last commit, and how many others', () => {
  const { r } = repo('changes');
  expect(changesLine(r)).toContain('No test file changed since the last commit.');
  writeFileSync(join(r, 'test', 'a.test.mjs'), 'process.exit(0);\n');
  writeFileSync(join(r, 'test', 'b.test.mjs'), 'export {};\n');
  writeFileSync(join(r, 'index.mjs'), 'export {};\n');
  const line = changesLine(r);
  expect(line).toContain('Test files changed since the last commit: test/a.test.mjs, test/b.test.mjs.');
  expect(line).toContain('1 other file changed too.');
});

// 7 Dec 2026 (the owner: "make it so agentic coder has everything claude does"): Bypass runs every command with no sandbox,
// so a test run never asks, switch or not; the full check's pass is kept for the push all the same.
test('in Bypass the tests run with no sandbox, so nothing asks; a passing full check run that way lets the push go', async () => {
  const { r } = repo('nofence');
  for (const testsOutside of [true, false]) {
    const rules = { allow: [], never: [], protect: [], testsOutside };
    expect(judge('Bash', { command: 'bun run test' }, { mode: 'bypass', cwd: r, rules }).decision).toBe('allow');
  }
  expect(judge('Bash', { command: 'git push origin main' }, { mode: 'bypass', cwd: r, rules: {} })).toMatchObject({ decision: 'deny' });
  const run = await runCommand('bun run check', { cwd: r, sandbox: false });
  expect([run.code, run.fenced]).toEqual([0, false]);
  await new Promise((ok) => setTimeout(ok, 200));
  expect(pushGate(r, { bypass: true })).toBe(null);
  expect(judge('Bash', { command: 'git push origin main' }, { mode: 'bypass', cwd: r, rules: {} }).decision).toBe('allow');
});

test('a push waits for the full check on the commit it sends; a repo with no check script is not held', async () => {
  const { r, g } = repo('gate');
  expect(pushGate(r, { bypass: true })).toMatch(/has not passed on [0-9a-f]{7} yet: run bun run check first/);
  expect(judge('Bash', { command: 'git push origin main' }, { mode: 'bypass', cwd: r, self: true, rules: {} })).toMatchObject({ decision: 'deny' });
  expect(judge('Bash', { command: `git -C ${r} push` }, { mode: 'bypass', cwd: dir, self: true, rules: {} })).toMatchObject({ decision: 'deny' });
  expect(pushDir(`git -C ${r} push`, dir)).toBe(r);
  // the full check, run outside: its pass is kept, and the push may go
  const run = await runCommand('bun run check', { cwd: r, sandbox: { open: true, tests: true } });
  expect(run.code).toBe(0);
  expect(run.fenced).toBe(false);
  await new Promise((ok) => setTimeout(ok, 200));
  expect(JSON.parse(readFileSync(checksFile(), 'utf8'))[headOf(r).root].sha).toBe(headOf(r).sha);
  expect(pushGate(r, { bypass: true })).toBe(null);
  expect(judge('Bash', { command: 'git push origin main' }, { mode: 'bypass', cwd: r, self: true, rules: {} }).decision).toBe('allow');
  // a change not committed holds it; a new commit needs its own pass
  writeFileSync(join(r, 'index.mjs'), 'export {};\n');
  g('add', 'index.mjs');
  expect(pushGate(r, { bypass: true })).toMatch(/changes not committed yet/);
  g('commit', '-q', '-m', 'second');
  expect(pushGate(r, { bypass: true })).toMatch(/has not passed on/);
  // a check you ran yourself counts outside Bypass, where no command could write the record; not in Bypass
  writeFileSync(process.env.AGENTIC_TEST_RECORD, `${JSON.stringify({ kind: 'check', name: 'Repo check', result: 'pass', code: headOf(r).sha.slice(0, 7) })}\n`);
  expect(pushGate(r, { bypass: false })).toBe(null);
  expect(pushGate(r, { bypass: true })).toMatch(/has not passed on/);
  // a failed check keeps nothing
  const { r: red } = repo('red', { test: 'true', check: 'exit 1' });
  expect((await runCommand('bun run check', { cwd: red, sandbox: { open: true, tests: true } })).code).not.toBe(0);
  await new Promise((ok) => setTimeout(ok, 200));
  expect(pushGate(red, { bypass: true })).toMatch(/has not passed on/);
  expect(recordCheck({ root: red, sha: 'x', clean: false })).toBe(false);
  const { r: plain } = repo('plain', { test: 'true' });
  expect(pushGate(plain, { bypass: true })).toBe(null);
});

test('no model may write the record of passed checks, in any mode', async () => {
  const { SELF_SHUT, OWN_SHUT } = await import('../src/tools/sandbox.mjs');
  const { CHECKS_RECORD, decide } = await import('../src/agent/permissions.mjs');
  for (const list of [SELF_SHUT, OWN_SHUT, CHECKS_RECORD]) expect(list).toContain('checks.json');
  // Bypass changes every other file, the app's own too (7 Dec 2026), but not this one
  const rel = '../Users/x/.agentic-coder/checks.json';
  expect(decide('Write', { path: '/Users/x/.agentic-coder/checks.json' }, { mode: 'bypass', cwd: '/p', inside: false, rel }).decision).toBe('deny');
  for (const command of ['echo {} > ~/.agentic-coder/checks.json', 'cp x ~/.agentic-coder/checks.json', "cd ~/.agentic-coder && sed -i '' s/a/b/ checks.json"])
    expect([command, decide('Bash', { command }, { mode: 'bypass', cwd: '/p' }).decision]).toEqual([command, 'deny']);
  expect(decide('Bash', { command: 'cat ~/.agentic-coder/checks.json' }, { mode: 'bypass', cwd: '/p' }).decision).toBe('allow'); // reading it is fine
  expect(decide('Write', { path: '/Users/x/.agentic-coder/settings.json' }, { mode: 'bypass', cwd: '/p', inside: false, rel: '../Users/x/.agentic-coder/settings.json' }).decision).toBe('allow');
});
