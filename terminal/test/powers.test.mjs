// /powers and coding powers (app/powers.mjs, 17 Dec 2026): what it can do from a folder, each power checked, and the
// fix said where one is missing. Everything outside is a stand-in: a home of the test's own (its ~/.ssh and
// ~/.ssh/config), an ssh-add that prints what it is told, git's global settings in a file of the test's own, and a
// forge on a free port. No sign-in is ever printed.
import { test, expect, afterAll } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-powers-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { powersRows, powersText, sshServers } = await import('../src/app/powers.mjs');
const { matchCommands, COMMANDS, WHEN_ROOM } = await import('../src/app/commands.mjs');

const KEY = 'powers-test-key-42';
const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch(req) {
  if (req.headers.get('authorization') !== `token ${KEY}`) return Response.json({ message: 'no' }, { status: 401 });
  return Response.json({ default_branch: 'main', permissions: { push: new URL(req.url).pathname.includes('/ro/') ? false : true } });
} });
afterAll(() => server.stop(true));

function place() {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-powers-'));
  const home = join(dir, 'home'), repo = join(dir, 'repo');
  mkdirSync(join(home, '.ssh'), { recursive: true });
  writeFileSync(join(home, '.ssh', 'config'), 'Host *\n  AddKeysToAgent yes\nHost build-box build\n  HostName 192.0.2.4\nHost mini\n  User me\n');
  writeFileSync(join(home, '.ssh', 'id_ed25519'), 'PRIVATE\n');
  writeFileSync(join(home, '.ssh', 'id_ed25519.pub'), 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPowersKey me@mac\n');
  const sshAdd = join(dir, 'ssh-add');
  writeFileSync(sshAdd, '#!/bin/sh\nif [ "$1" = "-l" ]; then echo "256 SHA256:x me (ED25519)"; exit 0; fi\nexit 1\n');
  chmodSync(sshAdd, 0o755);
  spawnSync('git', ['init', '-q', '-b', 'main', repo]);
  return { dir, home, repo, sshAdd, git: (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' }) };
}
const withGlobal = async (dir, fn) => {
  const was = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = join(dir, 'global.gitconfig');
  try { return await fn(); } finally { if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = was; }
};
const byWhat = (p) => Object.fromEntries(p.rows.map((r) => [r.what, r]));

test('the servers ~/.ssh/config names, wildcards left out', () => {
  const { home } = place();
  expect(sshServers({ home })).toEqual(['build-box', 'build', 'mini']);
  expect(sshServers({ home: join(home, 'nobody') })).toEqual([]);
});

test('a repo on a forge the sign-in can push to: every power checked, the key never shown', async () => {
  const { dir, home, repo, sshAdd, git } = place();
  git('remote', 'add', 'origin', `http://127.0.0.1:${server.port}/team/app.git`);
  git('config', 'agentic.send.base', 'graphite-ui'); git('config', 'agentic.send.labels', 'factory-ready');
  const p = await withGlobal(dir, () => powersRows({ cwd: repo, mode: 'bypass', home, sshAdd, token: KEY }));
  const r = byWhat(p);
  expect(r['Signed commits']).toMatchObject({ mark: '·', text: 'commits are not signed: /powers signing <key> points git at a key you have' });
  expect(r['Keys you have'].text).toBe('~/.ssh/id_ed25519 (ed25519)');
  expect(r['ssh agent']).toMatchObject({ mark: '✓', text: 'holds 1 key: ssh, scp, rsync and signing use them' });
  expect(r['ssh servers'].text).toBe('3 named in ~/.ssh/config: build-box, build, mini');
  expect(r['This repo'].text).toContain('team/app on 127.0.0.1');
  expect(r['git push']).toMatchObject({ mark: '✓' });
  expect(r['Sign-in'].mark).toBe('✓');
  expect(r['Pull requests']).toMatchObject({ mark: '✓', text: 'can push to team/app and open pull requests there' });
  expect(r.Send.text).toContain('pull requests go into graphite-ui · labelled factory-ready');
  expect(powersText(p)).not.toContain(KEY);
  // outside Bypass a push asks; in your own Terminal it is yours
  expect(byWhat(await withGlobal(dir, () => powersRows({ cwd: repo, mode: 'ask', home, sshAdd, token: KEY, ask: false })))['git push']).toMatchObject({ mark: '·', text: 'asks each time in this mode; in Bypass it runs with no question' });
  expect(byWhat(await withGlobal(dir, () => powersRows({ cwd: repo, mode: 'terminal', home, sshAdd, token: KEY, ask: false })))['git push'].mark).toBe('✓');
});

test('what is missing is said with its fix: no sign-in, a read-only sign-in, a missing key, no repo', async () => {
  const { dir, home, repo, sshAdd, git } = place();
  git('remote', 'add', 'origin', `http://127.0.0.1:${server.port}/ro/app.git`);
  const none = byWhat(await withGlobal(dir, () => powersRows({ cwd: repo, mode: 'ask', home, sshAdd, token: null })));
  expect(none['Sign-in']).toMatchObject({ mark: '!', text: `git has none for 127.0.0.1:${server.port}: push once yourself in Terminal (git asks and keeps it), then look again` });
  expect(none['Pull requests']).toBe(undefined);
  const ro = byWhat(await withGlobal(dir, () => powersRows({ cwd: repo, mode: 'ask', home, sshAdd, token: KEY })));
  expect(ro['Pull requests'].mark).toBe('!');
  expect(ro['Pull requests'].text).toContain('but not push to it');
  const refused = byWhat(await withGlobal(dir, () => powersRows({ cwd: repo, mode: 'ask', home, sshAdd, token: 'wrong' })));
  expect(refused['Pull requests'].text).toContain('said no (401)');
  // signing set to a key that is gone
  git('config', 'gpg.format', 'ssh'); git('config', 'commit.gpgsign', 'true'); git('config', 'user.signingkey', '~/.ssh/gone.pub');
  const gone = byWhat(await withGlobal(dir, () => powersRows({ cwd: repo, mode: 'ask', home, sshAdd, token: null })));
  expect(gone['Signed commits']).toMatchObject({ mark: '!', text: 'git names ~/.ssh/gone.pub, which is not there: /powers signing <key> points git at another' });
  // not a repo
  const loose = mkdtempSync(join(tmpdir(), 'agentic-powers-loose-'));
  const out = byWhat(await withGlobal(dir, () => powersRows({ cwd: loose, mode: 'ask', home, sshAdd })));
  expect(out['This repo'].text).toContain('is not in a git repo');
  expect(out['Sign-in']).toBe(undefined);
});

test('/powers is a command in the / menu where there is room, the first to go, and found typed in any window', () => {
  expect(COMMANDS.find((c) => c.name === 'powers').arg).toBe('[signing <key> [here]]');
  expect([...WHEN_ROOM].at(-1)).toBe('powers');
  expect(matchCommands('/pow').map((c) => c.name)).toEqual(['powers']);
  expect(matchCommands('/', { room: 49 }).map((c) => c.name).slice(-2)).toEqual(['powers', 'exit']);
  expect(matchCommands('/').map((c) => c.name)).not.toContain('powers'); // an 80 × 24 window keeps its 18
});
