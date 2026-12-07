// The command fence (tools/sandbox.mjs). Outbound network is closed: allow default
// used to leave it open, so a command could still phone home.
import { test, expect } from 'bun:test';
import { mkdtempSync, existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sandboxProfile, fenceHint, shellPath, SHELL, sandboxed, forgetPorts, OWN_SHUT } from '../src/tools/sandbox.mjs';
import { startShell } from '../src/tools/run.mjs';

test('the profile closes outbound network and still allows this Mac', () => {
  const root = mkdtempSync(join(tmpdir(), 'agentic-sandbox-'));
  const p = sandboxProfile(root, { home: join(root, 'home') });
  const deny = p.indexOf('(deny network-outbound)');
  const local = p.indexOf('(allow network-outbound (remote ip "localhost:*"))');
  expect(deny).toBeGreaterThan(p.indexOf('(allow default)'));
  expect(local).toBeGreaterThan(deny);
  // sandbox-exec takes only localhost or * as the host.
  expect(p).not.toMatch(/remote ip "(?!localhost:|\*:)/);
  expect(p.indexOf('(allow network-outbound (remote unix-socket))')).toBeGreaterThan(deny);
  // What was already listening is still denied, and that rule comes last so it wins.
  const ports = p.lastIndexOf('(deny network-outbound (remote ip "localhost:');
  if (ports > 0) expect(ports).toBeGreaterThan(local);
});

// The order above is only text: sandbox-exec must also accept the profile, or every
// command fails (a "127.0.0.1:*" host stopped each one with exit 65).
test.if(process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec'))('sandbox-exec accepts the profile and a command runs', () => {
  const root = mkdtempSync(join(tmpdir(), 'agentic-sandbox-'));
  const r = spawnSync('/usr/bin/sandbox-exec', ['-p', sandboxProfile(root), '/bin/zsh', '-c', 'echo ok'], { encoding: 'utf8' });
  expect(r.stderr).toBe('');
  expect([r.status, r.stdout]).toEqual([0, 'ok\n']);
});

// Bypass permissions (the owner's pick, 3 Oct 2026): the folders and the internet open, what
// already runs on this Mac, the app's own folder and ~/.ssh stay closed.
test('the open profile (Bypass): any folder, the internet and this Mac\'s servers; apps, signals, the app\'s folder and ~/.ssh\'s keys stay closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'agentic-sandbox-'));
  const home = join(root, 'home');
  const p = sandboxProfile(root, { home, open: true });
  expect(p).not.toContain('(deny network-outbound)\n');
  expect(p).not.toContain(`(deny file-read-data (subpath ${JSON.stringify(home)}))`);
  expect(p).toContain(`(deny file-write* (subpath ${JSON.stringify(join(home, '.agentic-coder'))})`);
  expect(p).toContain(`(deny file-read-data file-write* (subpath ${JSON.stringify(join(home, '.ssh'))}))`);
  // ssh's own public files, and the folder's names, are read again after that deny (the last matching rule wins): never a key.
  const pub = p.indexOf(`(allow file-read-data (literal ${JSON.stringify(join(home, '.ssh'))}) (literal ${JSON.stringify(join(home, '.ssh', 'config'))})`);
  expect(pub).toBeGreaterThan(0);
  expect(pub).toBeGreaterThan(p.indexOf(`(deny file-read-data file-write* (subpath ${JSON.stringify(join(home, '.ssh'))}))`));
  expect(p.slice(pub)).toContain('known_hosts');
  expect(p).not.toMatch(/allow file-read-data[^\n]*id_ed25519"/);
  expect(sandboxProfile(root, { home })).not.toContain('.ssh/config');
  expect(p).toContain('(deny process-exec (literal "/usr/bin/open")');
  expect(p).toContain('(deny signal)');
  // The hint for a blocked command says what is still closed, not "stay inside the project".
  expect(fenceHint('zsh: operation not permitted: x', { open: true })).toContain('even in Bypass');
  expect(fenceHint('zsh: operation not permitted: x')).toContain('stay inside the project');
});

test.if(process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec'))('sandbox-exec accepts the open profile: a file outside the project is read there, and not without it', () => {
  const home = mkdtempSync(join(tmpdir(), 'agentic-home-'));
  const project = join(home, 'proj');
  mkdirSync(project);
  writeFileSync(join(home, 'other.txt'), 'outside\n');
  const run = (open) => spawnSync('/usr/bin/sandbox-exec', ['-p', sandboxProfile(project, { home, open }), '/bin/zsh', '-c', `cat ${JSON.stringify(join(home, 'other.txt'))}`], { encoding: 'utf8', cwd: project });
  expect([run(true).status, run(true).stdout]).toEqual([0, 'outside\n']);
  expect(run(false).status).not.toBe(0);
});

// 18 Oct 2026: in Bypass, `ssh root@<server>` failed for every server ("hostkeys_foreach failed for
// ~/.ssh/known_hosts: Operation not permitted"). ssh may read what it needs to log in through the agent, and no more.
test.if(process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec'))('the open profile lets ssh read its settings, known servers and public keys, never a key, and write nothing there', () => {
  const home = mkdtempSync(join(tmpdir(), 'agentic-home-'));
  const project = join(home, 'proj');
  const ssh = join(home, '.ssh');
  mkdirSync(project);
  mkdirSync(join(ssh, 'config.d'), { recursive: true });
  const open = ['config', 'known_hosts', 'id_ed25519.pub', 'config.d/work'];
  for (const f of open) writeFileSync(join(ssh, f), `${f}\n`);
  for (const f of ['id_ed25519', 'deploy_key']) writeFileSync(join(ssh, f), 'PRIVATE\n');
  const run = (cmd, bypass = true) => spawnSync('/usr/bin/sandbox-exec', ['-p', sandboxProfile(project, { home, open: bypass }), '/bin/zsh', '-c', cmd], { encoding: 'utf8', cwd: project });
  for (const f of open) expect([f, run(`cat ${JSON.stringify(join(ssh, f))}`).stdout]).toEqual([f, `${f}\n`]);
  for (const f of ['id_ed25519', 'deploy_key']) expect([f, run(`cat ${JSON.stringify(join(ssh, f))}`).stdout]).toEqual([f, '']);
  // The folder's names may be listed in Bypass (25 Nov 2026), never what a key holds.
  expect(run(`ls ${JSON.stringify(ssh)}`).stdout.split('\n')).toEqual(expect.arrayContaining(['config', 'deploy_key', 'id_ed25519', 'id_ed25519.pub', 'known_hosts']));
  expect(run(`ls ${JSON.stringify(ssh)}`, false).stdout).toBe('');
  expect(run(`echo x >> ${JSON.stringify(join(ssh, 'known_hosts'))}`).status).not.toBe(0);
  expect(readFileSync(join(ssh, 'known_hosts'), 'utf8')).toBe('known_hosts\n');
  expect(run(`cat ${JSON.stringify(join(ssh, 'config'))}`, false).stdout).toBe(''); // outside Bypass the home is closed
  // but for a key's public half, which a signed commit reads to ask the agent for its key (6 Dec 2026): never the key
  expect(run(`cat ${JSON.stringify(join(ssh, 'id_ed25519.pub'))}`, false).stdout).toBe('id_ed25519.pub\n');
  for (const f of ['id_ed25519', 'deploy_key', 'known_hosts', 'config.d/work']) expect([f, run(`cat ${JSON.stringify(join(ssh, f))}`, false).stdout]).toEqual([f, '']);
  expect(run(`echo x >> ${JSON.stringify(join(ssh, 'id_ed25519.pub'))}`, false).status).not.toBe(0);
});

// The audit of 18 Nov 2026: the normal fence let a command write to system folders, and Bypass kept the door's key
// and cloud sign-ins out of reach only by the words of the command.
test.if(process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec'))('the fence writes only in the project, the caches and temp; Bypass never reads the door key or cloud sign-ins', () => {
  const root = mkdtempSync(join(tmpdir(), 'agentic-sandbox-'));
  const home = join(root, 'home');
  const project = join(root, 'project');
  const outside = join(root, 'outside');
  for (const d of [home, project, outside, join(home, '.agentic-coder'), join(home, '.aws')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(home, '.agentic-coder', 'door.key'), 'acd-secret');
  writeFileSync(join(home, '.aws', 'credentials'), 'aws-secret');
  const run = (profile, cmd) => spawnSync('/usr/bin/sandbox-exec', ['-p', profile, '/bin/zsh', '-c', cmd], { encoding: 'utf8', cwd: project });
  const fence = sandboxProfile(project, { home });
  expect(run(fence, 'echo hi > made.txt && cat made.txt').stdout).toBe('hi\n');
  expect(run(fence, `echo x > ${JSON.stringify(join(tmpdir(), `agentic-fence-${process.pid}.txt`))} && echo ok`).stdout).toBe('ok\n');
  expect(run(fence, 'echo x > /dev/null && echo ok').stdout).toBe('ok\n');
  // A folder outside the project that is not temp: here, a stand-in for /opt/homebrew/bin.
  if (!outside.startsWith('/private/tmp') && !outside.startsWith('/private/var/folders') && !outside.startsWith('/tmp')) {
    expect(run(fence, `echo x > ${JSON.stringify(join(outside, 'evil'))}`).status).not.toBe(0);
  }
  expect(fence).toContain('(deny file-write* (subpath "/"))');
  const open = sandboxProfile(project, { home, open: true });
  expect(run(open, `cat ${JSON.stringify(join(home, '.agentic-coder', 'door.key'))}`).stdout).toBe('');
  expect(run(open, `cat ${JSON.stringify(join(home, '.agentic-coder'))}/door.*`).stdout).toBe('');
  expect(run(open, `cat ${JSON.stringify(join(home, '.aws', 'credentials'))}`).stdout).toBe('');
  expect(run(open, 'echo hi && echo ok').stdout).toBe('hi\nok\n');
  const self = sandboxProfile(project, { home, open: true, self: true });
  expect(run(self, `cat ${JSON.stringify(join(home, '.agentic-coder', 'door.key'))}`).stdout).toBe('');
  // own (the fence Bypass on hearth used from 25 Nov 2026 until 7 Dec, when Bypass dropped the sandbox): the app's folder
  // may be written, but not the files that could lift its limits.
  expect(OWN_SHUT).toEqual(['door.key', 'trust.json', 'checks.json', 'hooks.json', 'hooks-state.json', 'permissions.json', 'mcp.json', 'mcp-state.json']);
  const own = sandboxProfile(project, { home, open: true, own: true });
  const inOwn = (f) => JSON.stringify(join(home, '.agentic-coder', f));
  expect(run(own, `echo '{}' > ${inOwn('settings.json')} && cat ${inOwn('settings.json')}`).stdout).toBe('{}\n');
  for (const f of ['hooks.json', 'permissions.json', 'mcp.json', 'trust.json']) {
    expect([f, run(own, `echo '{}' > ${inOwn(f)}`).status === 0]).toEqual([f, false]);
    expect([f, existsSync(join(home, '.agentic-coder', f))]).toEqual([f, false]);
  }
  expect(run(own, `echo '{}' > ${inOwn('made.tmp')} && mv ${inOwn('made.tmp')} ${inOwn('hooks.json')}`).status).not.toBe(0); // nor by a rename onto it
  expect(run(own, `cat ${inOwn('door.key')}`).stdout).toBe('');
  // Bypass with neither: the whole folder stays closed, as before.
  expect(run(open, `echo '{}' > ${inOwn('settings2.json')}`).status).not.toBe(0);
});

// 21 Nov 2026: on a Linux server with no zsh (Triton) every command failed before it started.
test('commands run in zsh; where there is none, in bash, then sh', async () => {
  expect(shellPath(() => true)).toBe('/bin/zsh');
  expect(shellPath((f) => f !== '/bin/zsh')).toBe('/bin/bash');
  expect(shellPath(() => false)).toBe('/bin/sh');
  expect(existsSync(SHELL)).toBe(true);
  expect(sandboxed('true', '/tmp')[1].at(-3)).toBe(SHELL);
  // a command typed by you (no fence) starts in that shell and answers
  const { child } = startShell('echo shell-ok', { cwd: tmpdir(), sandbox: false });
  let out = '';
  child.stdout.on('data', (b) => { out += b; });
  const code = await new Promise((ok) => child.on('exit', ok));
  expect([code, out.trim()]).toEqual([0, 'shell-ok']);
});

// 25 Nov 2026 (the owner, after hearth's model asked Ollama on this Mac for its models and read an empty answer: "all
// permissions"): Bypass reaches a server that was already listening when the command started; the other modes do not.
test.if(process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec'))('Bypass reaches a server already running on this Mac; the fence does not', async () => {
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('{"version":"0.0.0"}') });
  try {
    forgetPorts();
    const root = mkdtempSync(join(tmpdir(), 'agentic-sandbox-'));
    const cmd = `curl -s -m 5 http://127.0.0.1:${server.port}/api/version; echo " exit=$?"`;
    const run = (open) => new Promise((resolve) => {
      const p = Bun.spawn(['/usr/bin/sandbox-exec', '-p', sandboxProfile(root, { home: join(root, 'home'), open }), '/bin/zsh', '-c', cmd], { cwd: root, stdout: 'pipe' });
      new Response(p.stdout).text().then(resolve);
    });
    expect(sandboxProfile(root, { open: true })).not.toContain(`localhost:${server.port}`);
    expect(sandboxProfile(root, { open: false })).toContain(`(deny network-outbound (remote ip "localhost:${server.port}"))`);
    expect((await run(true)).trim()).toBe('{"version":"0.0.0"} exit=0');
    expect((await run(false)).trim()).not.toContain('version');
  } finally {
    server.stop(true);
    forgetPorts();
  }
});
