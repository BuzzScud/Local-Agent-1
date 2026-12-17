// ssh from a command (tools/ssh.mjs, 18 Oct 2026). The owner typed "log in to the server: ssh root@…, just
// run the command" in Bypass: the model argued for 42 s whether it might, then ran `ssh root@<server>`, which
// the fence stopped from reading ssh's own known_hosts, and blamed the server's key. Now a bare login is a
// login check that says how to go on, each way ssh fails says what to do or ask, and an agent with no key is
// given the Keychain's. The addresses are the documentation range's; the ssh here is a stand-in on PATH.
import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-ssh-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { usesSsh, destOf, sshLogin, loginAnswer, sshHint, sshNamed, sshNote, keysReady, forgetKeys, signsWithGit, signingKey, signingReady, forgetSigning, signHint, signFailure, signingStatus, signingKeys, configureSigning, signingAdvice, publicLine, LOGIN_CHECK } = await import('../src/tools/ssh.mjs');
const { execute } = await import('../src/agent/tools.mjs');
const { Agent } = await import('../src/agent/agent.mjs');
const { systemPrompt } = await import('../src/agent/prompt.mjs');
const { startFakeServer } = await import('./fake-server.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../../models/index.mjs');

const HOST = 'root@203.0.113.9';

test('which commands are ssh\'s: the word anywhere, not ssh-add or ssh-keygen', () => {
  for (const c of [`ssh ${HOST}`, 'scp a.txt orbit:/tmp/', 'rsync -av ./x orbit:/srv/x', 'sftp orbit', 'ssh-copy-id orbit', 'cd x && ssh orbit ls', 'timeout 20 ssh orbit uptime', "sh -c 'ssh orbit uptime'", '/usr/bin/ssh orbit'])
    expect([c, usesSsh(c)]).toEqual([c, true]);
  for (const c of ['ssh-add -l', 'ssh-keygen -y -f k', 'echo sshd', 'grep -r sshfoo .', 'cat notes-ssh.md'])
    expect([c, usesSsh(c)]).toEqual([c, false]);
});

test('the server a command goes to, for the hints', () => {
  expect(destOf(`ssh ${HOST}`)).toBe(HOST);
  expect(destOf("ssh -p 2222 -o BatchMode=yes orbit 'ls'")).toBe('orbit');
  expect(destOf('ssh -vp2222 orbit uptime')).toBe('orbit');
  expect(destOf("cd x && ssh -i k orbit 'git status'")).toBe('orbit');
  expect(destOf(`scp a.txt ${HOST}:/tmp/`)).toBe(HOST);
  expect(destOf('rsync -av ./site orbit:/srv/site')).toBe('orbit');
  expect(destOf('ssh "$HOST" uptime')).toBe(null); // the shell would change it
});

test('a bare ssh is a login check with BatchMode first; anything to run there, a tunnel or a list runs as typed', () => {
  expect(sshLogin(`ssh ${HOST}`)).toEqual({ dest: HOST, command: `ssh -T -o BatchMode=yes -o ConnectTimeout=15 ${HOST} '${LOGIN_CHECK}'` });
  // A terminal is what it cannot have: -t goes, the other flags stay; an option's value goes with it.
  expect(sshLogin(`ssh -tt ${HOST}`).command).toBe(`ssh -T -o BatchMode=yes -o ConnectTimeout=15 ${HOST} '${LOGIN_CHECK}'`);
  expect(sshLogin('ssh -vt -p 2222 -i ./deploy orbit').command).toBe(`ssh -T -o BatchMode=yes -o ConnectTimeout=15 -v -p 2222 -i ./deploy orbit '${LOGIN_CHECK}'`);
  expect(sshLogin('ssh -vp2222 orbit').command).toBe(`ssh -T -o BatchMode=yes -o ConnectTimeout=15 -v -p 2222 orbit '${LOGIN_CHECK}'`);
  expect(sshLogin("ssh -o 'User=deploy' orbit").command).toBe(`ssh -T -o BatchMode=yes -o ConnectTimeout=15 -o User=deploy orbit '${LOGIN_CHECK}'`);
  for (const c of [`ssh ${HOST} uptime`, `ssh ${HOST} 'cd /srv && ls'`, 'ssh -N -L 9090:localhost:9090 orbit', 'ssh -f orbit', 'ssh -G orbit',
    `ssh ${HOST}; ls`, `ssh ${HOST} > out.txt`, 'ssh $HOST', 'ssh', 'ssh -p', `echo ssh ${HOST}`, `ssh ${HOST} &`])
    expect([c, sshLogin(c)]).toEqual([c, null]);
});

test('the login check answers who and where, and how to work there; a failed one answers nothing', () => {
  const login = sshLogin(`ssh ${HOST}`);
  const r = (lines, code = 0) => ({ code, timedOut: false, lines });
  const a = loginAnswer(login, r(['root\r', 'box\r', 'Linux 6.8.0\r', '/root\r']));
  expect(a.said).toBe(`Logged in to ${HOST}: root on box (Linux 6.8.0), home folder /root.`);
  expect(a.text).toContain('every Bash call starts on this Mac again');
  expect(a.text).toContain(`ssh ${HOST} 'cd <folder> && ls'`);
  // A banner before it: the last four lines are the check's.
  expect(loginAnswer(login, r(['Authorized use only.', 'root', 'box', 'Linux 6.8.0', '/root'])).said).toContain('root on box');
  expect(loginAnswer(login, r(['Host key verification failed.'], 255))).toBe(null);
  expect(loginAnswer(login, r(['root', 'box']))).toBe(null);
});

test('each way ssh fails says what to do, or what to ask', () => {
  const hint = (out, more = {}) => sshHint(out, { open: true, command: `ssh ${HOST} uptime`, ...more });
  expect(hint('ssh: connect to host 203.0.113.9 port 22: Operation not permitted', { open: false })).toContain('only in Bypass permissions');
  expect(hint('ssh: connect to host 203.0.113.9 port 22: Operation not permitted')).not.toContain('Bypass');
  expect(hint('@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.')).toContain('different key');
  expect(hint('Host key verification failed.')).toContain(`never connected to ${HOST}`);
  expect(hint('Host key verification failed.')).toContain(`! ssh -o StrictHostKeyChecking=accept-new ${HOST} true`);
  const locked = hint(`Load key "/Users/x/.ssh/id_ed25519": Operation not permitted\n${HOST}: Permission denied (publickey).`);
  expect(locked).toContain('not unlocked yet');
  expect(locked).toContain('Never ask for the passphrase');
  expect(hint(`${HOST}: Permission denied (publickey,password).`)).toContain('wants a password');
  expect(hint(`${HOST}: Permission denied (publickey).`)).toContain('turned down this Mac\'s key');
  expect(hint('ssh: Could not resolve hostname orbitt: nodename nor servname provided, or not known')).toContain('No computer goes by that name');
  expect(hint('ssh: connect to host 203.0.113.9 port 22: Operation timed out')).toContain('did not answer');
  expect(hint('all fine')).toBe('');
  expect(sshHint('Host key verification failed.', { command: 'cat log.txt' })).toBe('');
});

test('an agent with no key is given the Keychain\'s, once; one that holds a key is left alone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-ssh-add-'));
  const stand = (listExit) => {
    const file = join(dir, `ssh-add-${listExit}`);
    writeFileSync(file, `#!/bin/sh\necho "$@" >> ${JSON.stringify(join(dir, `calls-${listExit}`))}\n[ "$1" = "-l" ] && exit ${listExit}\nexit 0\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const calls = (n) => readFileSync(join(dir, `calls-${n}`), 'utf8').trim().split('\n');
  if (process.platform !== 'darwin') return;
  forgetKeys();
  expect(await keysReady({ sshAdd: stand(1), on: true })).toBe(true);
  expect(calls(1)).toEqual(['-l', '--apple-load-keychain']);
  expect(await keysReady({ sshAdd: stand(1), on: true })).toBe(false); // tried once already
  forgetKeys();
  expect(await keysReady({ sshAdd: stand(0), on: true })).toBe(false);
  expect(calls(0)).toEqual(['-l']);
  forgetKeys();
  expect(await keysReady({ sshAdd: stand(2) })).toBe(false); // off in the tests (test-env.mjs)
});

// A commit signed with an ssh key (6 Dec 2026, the owner: "fix the errors"): after a restart the agent had lost the
// signing key, no command may open a key file, and the app's own commit ended at 'No private key found'. The app gives
// the agent the key git's settings name before such a command runs. The ssh-add here is a stand-in; the key files are made up.
test('which commands sign: a commit and the others that write one, not a look at the log', () => {
  for (const c of ['git commit -m x', 'git -C ../other commit -F msg.txt -- a.mjs', 'npm test && git commit -am done', "sh -c 'git commit -m x'", 'git merge --no-ff topic', 'git pull', 'git rebase main', 'git cherry-pick abc1234', 'git revert HEAD', 'git am 0001.patch', 'git tag -s v1 -m v1'])
    expect([c, signsWithGit(c)]).toEqual([c, true]);
  for (const c of ['git log --grep commit', 'git status', 'git push origin main', 'git commit-graph verify', 'git diff', 'echo git committed', 'git taglist', 'cat commit.txt'])
    expect([c, signsWithGit(c)]).toEqual([c, false]);
});

test('before a signed commit the agent is given the key git names: once when it lacks it, never when it holds it or commits are not signed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-sign-'));
  const home = join(dir, 'home'), repo = join(dir, 'repo');
  mkdirSync(join(home, '.ssh'), { recursive: true });
  mkdirSync(repo);
  writeFileSync(join(home, '.ssh', 'sign-key'), 'PRIVATE\n');
  writeFileSync(join(home, '.ssh', 'sign-key.pub'), 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMadeUpKeyBody0123456789 me\n');
  const git = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
  git('init', '-q');
  const set = (k, v) => git('config', k, v);
  set('gpg.format', 'ssh'); set('user.signingkey', '~/.ssh/sign-key.pub'); set('commit.gpgsign', 'true'); set('tag.gpgsign', 'false');
  // a stand-in ssh-add: -L lists what the "agent" holds (a file) and ends as told; anything else ends as told
  const stand = (name, { held = '', list = held ? 0 : 1, add = 0 } = {}) => {
    const file = join(dir, `ssh-add-${name}`);
    writeFileSync(join(dir, `held-${name}`), held);
    writeFileSync(file, `#!/bin/sh\necho "$@" >> ${JSON.stringify(join(dir, `calls-${name}`))}\nif [ "$1" = "-L" ]; then cat ${JSON.stringify(join(dir, `held-${name}`))}; exit ${list}; fi\nexit ${add}\n`);
    chmodSync(file, 0o755);
    return file;
  };
  const calls = (name) => (existsSync(join(dir, `calls-${name}`)) ? readFileSync(join(dir, `calls-${name}`), 'utf8').trim().split('\n') : []);
  const key = join(home, '.ssh', 'sign-key');
  expect(await signingKey(repo, { home })).toEqual({ key, pub: `${key}.pub` });
  if (process.platform !== 'darwin') return;
  const ready = (name, command = 'git commit -m x', more = {}) => signingReady(command, repo, { sshAdd: join(dir, `ssh-add-${name}`), on: true, home, ...more });
  // the agent holds other keys, not this one: it is added, with the Keychain's passphrase when it has one
  forgetSigning();
  stand('lacks', { held: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAnotherKeyBody other\n' });
  expect(await ready('lacks')).toBe(true);
  expect(calls('lacks')).toEqual(['-L', `--apple-use-keychain ${key}`]);
  // an agent with no key at all (the Mac restarted): the same
  stand('empty');
  expect(await ready('empty')).toBe(true);
  expect(calls('empty')).toEqual(['-L', `--apple-use-keychain ${key}`]);
  // it holds the key already, whatever comment it has there: nothing is added
  stand('holds', { held: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAnotherKeyBody other\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMadeUpKeyBody0123456789 another comment\n' });
  expect(await ready('holds')).toBe(false);
  expect(calls('holds')).toEqual(['-L']);
  // no agent to give it to, a command that signs nothing, and the tests' own switch (test-env.mjs): nothing is run
  stand('none', { list: 2 });
  expect(await ready('none')).toBe(false);
  expect(calls('none')).toEqual(['-L']);
  // git -C <folder>: that folder's settings, not the folder the command runs in
  stand('there');
  expect(await signingReady(`git -C ${JSON.stringify(repo)} commit -m x`, dir, { sshAdd: join(dir, 'ssh-add-there'), on: true, home })).toBe(true);
  expect(await signingReady('git commit -m x', dir, { sshAdd: join(dir, 'ssh-add-there'), on: true, home })).toBe(false); // dir is no repo
  stand('other');
  expect(await ready('other', 'git status')).toBe(false);
  expect(await signingReady('git commit -m x', repo, { sshAdd: join(dir, 'ssh-add-other'), home })).toBe(false);
  expect(calls('other')).toEqual([]);
  // a key the agent would not take (its passphrase is not in the Keychain) is asked for once per app, not at every commit
  stand('locked', { add: 1 });
  expect(await ready('locked')).toBe(false);
  expect(await ready('locked')).toBe(false);
  expect(calls('locked')).toEqual(['-L', `--apple-use-keychain ${key}`]);
  forgetSigning();
  // commits not signed, a key written out in the settings, or a key file that is not there: git's own business
  set('commit.gpgsign', 'false');
  expect(await signingKey(repo, { home })).toBe(null);
  expect(await signingKey(repo, { home, tag: true })).toBe(null);
  set('tag.gpgsign', 'true');
  expect(await signingKey(repo, { home, tag: true })).toEqual({ key, pub: `${key}.pub` });
  stand('tag');
  expect(await ready('tag', 'git commit -m x')).toBe(false);
  expect(await ready('tag', 'git tag -s v1 -m v1')).toBe(true);
  set('commit.gpgsign', 'true');
  set('user.signingkey', 'key::ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMadeUpKeyBody0123456789');
  expect(await signingKey(repo, { home })).toBe(null);
  set('user.signingkey', '~/.ssh/gone.pub');
  expect(await signingKey(repo, { home })).toBe(null);
  set('user.signingkey', '~/.ssh/sign-key'); set('gpg.format', 'openpgp');
  expect(await signingKey(repo, { home })).toBe(null);
});

test('a commit that still could not be signed says why and what to ask, and never to turn signing off', () => {
  const home = '/Users/someone';
  const lacks = signHint('error: No private key found for "/Users/someone/.ssh/git-signing-ed25519"?\n\nfatal: failed to write commit object\n', { home });
  expect(lacks).toContain('ssh-add --apple-use-keychain ~/.ssh/git-signing-ed25519)');
  expect(lacks).toContain('do not turn signing off');
  expect(lacks).toContain('Never ask for the passphrase');
  const pub = signHint("error: Couldn't load public key /Users/someone/keys/sign.pub: No such file or directory?\n\nfatal: failed to write commit object\n", { home });
  expect(pub).toContain("could not read that key's public half, ~/keys/sign.pub.");
  expect(pub).not.toContain('ssh-add');
  expect(signHint('On branch main\nnothing to commit, working tree clean\n', { home })).toBe('');
  expect(signHint("error: Couldn't load public key /x/y.pub: No such file or directory\n", { home })).toBe(''); // not a commit's failure
});

// Why a commit is not signed, and pointing git at a key the user has (17 Dec 2026). git's global settings are a file
// of the test's own (GIT_CONFIG_GLOBAL), so the real ~/.gitconfig is never read or written.
test('signing status: each reason from real git settings, and the agent asked for public halves only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-signstat-'));
  const home = join(dir, 'home'), repo = join(dir, 'repo');
  mkdirSync(join(home, '.ssh'), { recursive: true });
  mkdirSync(repo);
  const was = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = join(dir, 'global.gitconfig');
  try {
    const git = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
    git('init', '-q');
    const body = 'AAAAC3NzaC1lZDI1NTE5AAAAIMadeUpKeyBody0123456789';
    writeFileSync(join(home, '.ssh', 'sign'), 'PRIVATE\n');
    writeFileSync(join(home, '.ssh', 'sign.pub'), `ssh-ed25519 ${body} me@mac\n`);
    const addFile = join(dir, 'ssh-add');
    const agent = (held, code) => { writeFileSync(join(dir, 'held'), held); writeFileSync(addFile, `#!/bin/sh\necho "$@" >> ${JSON.stringify(join(dir, 'calls'))}\ncat ${JSON.stringify(join(dir, 'held'))}\nexit ${code}\n`); chmodSync(addFile, 0o755); };
    const status = () => signingStatus(repo, { home, sshAdd: addFile });
    agent('', 1);
    expect(await status()).toEqual({ ok: false, reason: 'no-config' });
    git('config', 'gpg.format', 'ssh'); git('config', 'commit.gpgsign', 'true');
    expect(await status()).toEqual({ ok: false, reason: 'no-config' }); // no key named
    git('config', 'user.signingkey', '~/.ssh/gone.pub');
    expect(await status()).toEqual({ ok: false, reason: 'missing-file', path: join(home, '.ssh', 'gone.pub') });
    git('config', 'user.signingkey', 'key::ssh-ed25519 ' + body);
    expect(await status()).toEqual({ ok: true, inline: true });
    git('config', 'user.signingkey', '~/.ssh/sign.pub');
    expect(await status()).toEqual({ ok: false, reason: 'not-in-agent', path: join(home, '.ssh', 'sign') });
    agent(`ssh-ed25519 ${body} another comment\n`, 0);
    expect(await status()).toEqual({ ok: true, key: join(home, '.ssh', 'sign'), pub: join(home, '.ssh', 'sign.pub'), agent: true });
    agent('', 2);
    expect((await status()).reason).toBe('no-agent');
    expect(readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n').every((l) => l === '-L')).toBe(true); // only ever the list
    // the key's file is there, its public half is not
    writeFileSync(join(home, '.ssh', 'lonely'), 'PRIVATE\n');
    git('config', 'user.signingkey', '~/.ssh/lonely');
    expect(await status()).toEqual({ ok: false, reason: 'no-pubkey', path: join(home, '.ssh', 'lonely.pub') });
    // the words for each, never a passphrase, never "turn it off"
    for (const r of ['no-config', 'missing-file', 'no-pubkey', 'not-in-agent', 'no-agent']) {
      const said = signingAdvice({ ok: false, reason: r, path: join(home, '.ssh', 'sign') }, { home });
      expect(said).not.toMatch(/passphrase|gpgsign=false|no-gpg-sign/);
    }
    expect(signingAdvice({ ok: false, reason: 'not-in-agent', path: join(home, '.ssh', 'sign') }, { home })).toContain('ssh-add --apple-use-keychain ~/.ssh/sign');
  } finally { if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = was; }
});

test('the keys that could sign, and pointing git at one: an existing key only, nothing written when it is not whole', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-signset-'));
  const home = join(dir, 'home'), repo = join(dir, 'repo');
  mkdirSync(join(home, '.ssh'), { recursive: true });
  mkdirSync(repo);
  const was = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = join(dir, 'global.gitconfig');
  try {
    spawnSync('git', ['-C', repo, 'init', '-q']);
    const ssh = (n, t) => writeFileSync(join(home, '.ssh', n), t);
    ssh('id_ed25519', 'PRIVATE\n'); ssh('id_ed25519.pub', 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeyOne me@mac\n');
    ssh('only.pub', 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeyTwo\n'); // no key beside it
    ssh('id_ed25519-cert.pub', 'ssh-ed25519-cert-v01 AAAA cert\n');
    ssh('known_hosts', 'x\n'); ssh('notakey', 'PRIVATE\n'); ssh('notakey.pub', 'not a key\n');
    expect(signingKeys({ home })).toEqual([{ key: join(home, '.ssh', 'id_ed25519'), pub: join(home, '.ssh', 'id_ed25519.pub'), kind: 'ssh-ed25519', comment: 'me@mac' }]);
    expect(publicLine(join(home, '.ssh', 'id_ed25519.pub'))).toBe('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeyOne me@mac');
    const get = (k, where = []) => spawnSync('git', ['-C', repo, 'config', ...where, '--get', k], { encoding: 'utf8' }).stdout.trim();
    // not whole: nothing is written
    expect((await configureSigning({ keyPath: '~/.ssh/nothere', cwd: repo, home })).ok).toBe(false);
    expect((await configureSigning({ keyPath: '~/.ssh/only.pub', cwd: repo, home })).ok).toBe(false);
    expect((await configureSigning({ keyPath: 'key::ssh-ed25519 AAAA', cwd: repo, home })).ok).toBe(false);
    expect((await configureSigning({ keyPath: '', cwd: repo, home })).ok).toBe(false);
    expect(get('user.signingkey')).toBe('');
    // this repo only
    const local = await configureSigning({ keyPath: '~/.ssh/id_ed25519', cwd: repo, global: false, home });
    expect(local).toEqual({ ok: true, scope: 'repo', pub: join(home, '.ssh', 'id_ed25519.pub'), line: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKeyOne me@mac' });
    expect([get('gpg.format', ['--local']), get('user.signingkey', ['--local']), get('commit.gpgsign', ['--local'])]).toEqual(['ssh', join(home, '.ssh', 'id_ed25519.pub'), 'true']);
    expect(get('user.signingkey', ['--global'])).toBe('');
    // every repo: the global file (the test's own)
    expect((await configureSigning({ keyPath: join(home, '.ssh', 'id_ed25519.pub'), cwd: repo, home })).scope).toBe('global');
    expect(readFileSync(join(dir, 'global.gitconfig'), 'utf8')).toContain('gpgsign = true');
    expect(await signingKey(repo, { home })).toEqual({ key: join(home, '.ssh', 'id_ed25519'), pub: join(home, '.ssh', 'id_ed25519.pub') });
  } finally { if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = was; }
});

test('a failed signed commit, read: which failure and which key; the hint carries the same as a tag', () => {
  expect(signFailure('error: No private key found for "/Users/someone/.ssh/sign.pub"?\nfatal: failed to write commit object')).toEqual({ reason: 'not-in-agent', path: '/Users/someone/.ssh/sign' });
  expect(signFailure("error: Couldn't load public key /k/s.pub: No such file or directory?\n\nfatal: failed to write commit object\n")).toEqual({ reason: 'no-pubkey', path: '/k/s.pub' });
  expect(signFailure('nothing to commit')).toBe(null);
  expect(signHint('error: No private key found for "/Users/someone/.ssh/sign"\nfatal: failed to write commit object', { home: '/Users/someone' })).toStartWith('\n[signing:not-in-agent] (');
});

// The Bash tool with a stand-in ssh on PATH: what it was given, and what the model is told.
const bin = mkdtempSync(join(tmpdir(), 'agentic-ssh-bin-'));
writeFileSync(join(bin, 'ssh'), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > ${JSON.stringify(join(bin, 'args.txt'))}\ncat ${JSON.stringify(join(bin, 'reply.txt'))}\nexit $(cat ${JSON.stringify(join(bin, 'code.txt'))})\n`);
chmodSync(join(bin, 'ssh'), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;
const reply = (text, code = 0) => { writeFileSync(join(bin, 'reply.txt'), text); writeFileSync(join(bin, 'code.txt'), String(code)); };
const given = () => readFileSync(join(bin, 'args.txt'), 'utf8').trim().split('\n');
const bash = (command, mode = 'bypass') => execute('Bash', { command }, {}, { cwd: mkdtempSync(join(tmpdir(), 'agentic-ssh-proj-')), permissionsNow: () => ({ mode }), bash: { maxLines: 80 } });

// Case B (17 Dec 2026): a commit the agent could not sign asks the user once, and Done runs it again; Not now leaves it.
// git here is a shell function in the command that fails as git does the first time, so no real git runs.
test('Bash: a commit whose key the agent lacks asks once, and Done runs it again; no answer, nothing more', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-signask-'));
  const flag = join(dir, 'loaded');
  const command = `git() { if [ -f ${JSON.stringify(flag)} ]; then echo "[main abc1234] x"; else echo 'error: No private key found for "/Users/someone/.ssh/sign"' >&2; echo 'fatal: failed to write commit object' >&2; return 128; fi; }; git commit -m x`;
  const asked = [];
  const run = (answer, mode = 'bypass') => execute('Bash', { command }, {}, { cwd: dir, permissionsNow: () => ({ mode }), bash: { maxLines: 80 }, askSigning: async (key) => { asked.push(key); if (answer) writeFileSync(flag, ''); return answer; } });
  const no = await run(false);
  expect(asked).toEqual(['/Users/someone/.ssh/sign']);
  expect(no.text).toContain('[signing:not-in-agent]');
  expect(no.text).not.toContain('ran again');
  const yes = await run(true);
  expect(asked.length).toBe(2);
  expect(yes.text).toContain('(The user loaded the signing key in their Terminal; the command ran again.)');
  expect(yes.text).toContain('[main abc1234] x');
  expect(yes.error).toBeFalsy();
  // a command that does not sign, or one that failed some other way: never asked
  await execute('Bash', { command: 'echo \'No private key found for "/x"\' >&2; exit 1' }, {}, { cwd: dir, permissionsNow: () => ({ mode: 'bypass' }), bash: { maxLines: 80 }, askSigning: async (k) => { asked.push(k); return true; } });
  expect(asked.length).toBe(2);
});

test('Bash: a bare ssh logs in, says so, and says every command goes through ssh', async () => {
  reply('root\nbox\nLinux 6.8.0\n/root\n');
  const r = await bash(`ssh ${HOST}`);
  expect(given()).toEqual(['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', HOST, LOGIN_CHECK]);
  expect(r.text.split('\n')[0]).toBe(`Logged in to ${HOST}: root on box (Linux 6.8.0), home folder /root.`);
  expect(r.text).toContain('Nothing stays open between commands');
  expect(r.view).toMatchObject({ kind: 'bash', code: 0, lines: [`Logged in to ${HOST}: root on box (Linux 6.8.0), home folder /root.`] });
  expect(r.error).toBeFalsy();
});

test('Bash: a command for the server runs as typed; a failed login comes back with what to do', async () => {
  reply(' 10:00:01 up 12 days\n');
  const r = await bash(`ssh ${HOST} 'uptime'`);
  expect(given()).toEqual([HOST, 'uptime']);
  expect(r.text).toBe(' 10:00:01 up 12 days');
  reply('Host key verification failed.\n', 255);
  const f = await bash(`ssh ${HOST}`);
  expect(f.error).toBe(true);
  expect(f.text).not.toContain('Logged in');
  expect(f.text).toContain(`This Mac has never connected to ${HOST}`);
  // Outside Bypass the network is closed: the hint says where it opens.
  reply('ssh: connect to host 203.0.113.9 port 22: Operation not permitted\n', 255);
  expect((await bash(`ssh ${HOST} uptime`, 'ask')).text).toContain('only in Bypass permissions');
});

test('a server the request names as an ssh command, and the line that goes with it', () => {
  expect(sshNamed(`log in to the server: ssh ${HOST}, just run the command. the mac should go once you enter that into the terminal`)).toBe(HOST);
  expect(sshNamed('ssh -p 2222 deploy@box.example.')).toBe('deploy@box.example');
  expect(sshNamed('run `ssh 203.0.113.9 uptime`')).toBe('203.0.113.9');
  for (const t of ['can you ssh into it?', 'the ssh key is on my Mac', 'fix the ssh-config parser', 'ssh orbit']) expect([t, sshNamed(t)]).toEqual([t, null]);
  expect(sshNote(HOST, { open: true })).toContain(`run ssh with Bash, as typed. ssh ${HOST} alone checks the login`);
  expect(sshNote(HOST, { open: true })).toContain('never ask for a password');
  expect(sshNote(HOST)).toContain('only in Bypass permissions');
});

// The run of 18 Oct 2026 on Qwen3.6, in Bypass, after the fence was fixed: thinking cut at 4.1k, then this reply.
const SAID_NOT_RUN = `I'll run the SSH command to connect to the server.\n\n\`\`\`bash\nssh ${HOST}\n\`\`\`\n\nYou'll be prompted to enter your password. Once connected, you'll be logged into the remote server as the root user.`;
const service = { ...MODELS[DEFAULT_MODEL], remote: { kind: 'openai', label: 'the service', ollama: '0.12.0' }, replyTokens: 8192 };
const agentOn = (url, cwd, o = {}) => new Agent({ url, model: service, cwd, system: systemPrompt({ cwd, git: 'none' }), thinking: false, ctx: 131072, mode: 'bypass', flows: false, confirmPlan: false, memory: false, way: 'model', hooks: ['next-step'], ask: async () => ({ choice: 'yes' }), ...o });
const ASK = `log in to the server: ssh ${HOST}, just run the command. the mac should go once you enter that into the terminal`;

test('in Bypass the request carries the line, and an answer that never ran ssh goes back once to run it', async () => {
  reply('root\nbox\nLinux 6.8.0\n/root\n');
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-ssh-agent-'));
  const fake = await startFakeServer([{ text: SAID_NOT_RUN }, { tool: { name: 'Bash', args: { command: `ssh ${HOST}` } } }, { text: 'Logged in to the server as root.' }]);
  const notes = [];
  const a = agentOn(fake.url, cwd);
  a.on('note', (e) => notes.push(e.text));
  expect(await a.send(ASK)).toBe('done');
  await fake.close();
  const first = fake.requests[0].messages.findLast((m) => m.role === 'user').content;
  expect(first).toContain(`The request names a server (${HOST}), and commands reach it from here`);
  expect(first).toContain("ssh, scp and rsync log in to servers with this Mac's saved keys");
  expect(fake.requests).toHaveLength(3);
  expect(fake.requests[1].messages.at(-1).content).toContain('You answered without running anything');
  expect(notes).toContain(`It answered without running ssh to ${HOST}; told it to run it.`);
  expect(JSON.stringify(fake.requests[2].messages)).toContain(`Logged in to ${HOST}: root on box`);
});

// The owner's window at 8:09 PM the same day (Qwen3.6, Bypass, "log in to the server: ssh <host>"): an answer that
// ends with a question to the user ended the message before the send-back above was looked at, so nothing ran.
const ASKED_NOT_RUN = `I can't maintain an interactive SSH session, but I can run commands on that server for you. Just tell me what you'd like to do, and I'll run it like this:\n\n\`\`\`\nssh ${HOST} '<your command>'\n\`\`\`\n\nFor example, if you want to check the server status, I can run:\n\n\`\`\`\nssh ${HOST} 'uptime; df -h; free -m'\n\`\`\`\n\nWhat would you like to do on the server?`;
test('an answer that asks what to do on the server before running ssh goes back to run it first', async () => {
  reply('root\nbox\nLinux 6.8.0\n/root\n');
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-ssh-agent-'));
  const fake = await startFakeServer([{ text: ASKED_NOT_RUN }, { tool: { name: 'Bash', args: { command: `ssh ${HOST}` } } }, { text: 'Logged in to the server as root. What would you like to do there?' }]);
  const notes = [];
  const a = agentOn(fake.url, cwd);
  a.on('note', (e) => notes.push(e.text));
  expect(await a.send(`log in to the server: ssh ${HOST}`)).toBe('done');
  await fake.close();
  expect(fake.requests).toHaveLength(3);
  expect(fake.requests[1].messages.at(-1).content).toContain('You answered without running anything');
  expect(notes).toContain(`It answered without running ssh to ${HOST}; told it to run it.`);
  expect(JSON.stringify(fake.requests[2].messages)).toContain(`Logged in to ${HOST}: root on box`);
});

test('an answer that ran ssh is let through; outside Bypass the line says where it would run, and nothing goes back', async () => {
  reply('root\nbox\nLinux 6.8.0\n/root\n');
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-ssh-agent-'));
  const ran = await startFakeServer([{ tool: { name: 'Bash', args: { command: `ssh ${HOST}` } } }, { text: 'Logged in.' }]);
  await agentOn(ran.url, cwd).send(ASK);
  await ran.close();
  expect(ran.requests).toHaveLength(2);
  const manual = await startFakeServer([{ text: 'Commands reach other computers only in Bypass permissions: turn it on with /mode bypass.' }]);
  await agentOn(manual.url, cwd, { mode: 'ask' }).send(ASK);
  await manual.close();
  expect(manual.requests).toHaveLength(1);
  expect(manual.requests[0].messages.findLast((m) => m.role === 'user').content).toContain('Commands reach other computers only in Bypass permissions');
});
