// Send (tools/send.mjs, 17 Dec 2026): push, a pull request on the repo's own host, its labels. The host is a stand-in
// on a free port, in Gitea's shape and in GitHub's; the push goes to a bare repo in a temporary folder (the remote's
// pushurl), so nothing leaves this Mac. The key is the test's own: git's credential helper is never asked.
import { test, expect, afterAll } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-send-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { forgeOf, send, sendSettings, addLabels, apiOf } = await import('../src/tools/send.mjs');
const { judge } = await import('../src/agent/permissions.mjs');
const { toolDefs, execute } = await import('../src/agent/tools.mjs');

const KEY = 'test-key-0123456789';
// A stand-in forge: what it was asked (with whether the key came), its pull requests and its labels.
function forge(kind) {
  const seen = [];
  const prs = [];
  const labels = kind === 'github' ? [{ id: 901, name: 'ready' }, { id: 902, name: 'bug' }] : [{ id: 6, name: 'factory-ready' }, { id: 7, name: 'bug' }];
  const prefix = kind === 'github' ? '/repos/o/r' : '/api/v1/repos/o/r';
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(req) {
    const u = new URL(req.url);
    const body = req.method === 'POST' ? await req.json() : null;
    seen.push({ method: req.method, path: u.pathname + u.search, key: req.headers.get('authorization') === `token ${KEY}`, body });
    if (req.headers.get('authorization') !== `token ${KEY}`) return Response.json({ message: 'no' }, { status: 401 });
    const p = u.pathname.slice(prefix.length);
    if (p === '' && req.method === 'GET') return Response.json({ default_branch: 'main' });
    if (p === '/pulls' && req.method === 'GET') return Response.json(prs.filter((x) => x.state === 'open'));
    if (p === '/pulls' && req.method === 'POST') { const pr = { number: prs.length + 41, html_url: `http://forge/o/r/pulls/${prs.length + 41}`, state: 'open', head: { ref: body.head }, base: { ref: body.base }, title: body.title, labels: [] }; prs.push(pr); return Response.json(pr, { status: 201 }); }
    if (p === '/labels') return Response.json(labels);
    const lab = /^\/issues\/(\d+)\/labels$/.exec(p);
    if (lab) { const pr = prs.find((x) => x.number === Number(lab[1])); pr.labels.push(...body.labels); return Response.json(pr.labels); }
    return Response.json({ message: 'not found' }, { status: 404 });
  } });
  return { server, seen, prs, base: `http://127.0.0.1:${server.port}` };
}
const servers = [];
afterAll(() => { for (const s of servers) s.stop(true); });

// A repo with one commit on main, a bare repo to push to, and a branch with one more commit.
function repo(url) {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-send-'));
  const work = join(dir, 'work'), bare = join(dir, 'bare.git');
  const g = (cwd, ...a) => spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: join(dir, 'none'), GIT_CONFIG_NOSYSTEM: '1' } });
  spawnSync('git', ['init', '-q', '--bare', bare]);
  spawnSync('git', ['init', '-q', '-b', 'main', work]);
  g(work, 'config', 'user.email', 't@example.com'); g(work, 'config', 'user.name', 'T'); g(work, 'config', 'commit.gpgsign', 'false');
  g(work, 'remote', 'add', 'origin', url);
  g(work, 'config', 'remote.origin.pushurl', bare);
  writeFileSync(join(work, 'a.txt'), 'a\n'); g(work, 'add', 'a.txt'); g(work, 'commit', '-q', '-m', 'first');
  g(work, 'push', '-q', 'origin', 'main');
  g(work, 'fetch', '-q', bare, 'main:refs/remotes/origin/main');
  g(work, 'checkout', '-q', '-b', 'fix-it');
  writeFileSync(join(work, 'b.txt'), 'b\n'); g(work, 'add', 'b.txt'); g(work, 'commit', '-q', '-m', 'fix: the thing');
  return { work, bare, g };
}

test('the host from origin: GitHub or a Gitea of your own, https or ssh', () => {
  expect(forgeOf('https://github.com/BuzzScud/Local-Agent-1.git')).toMatchObject({ kind: 'github', host: 'github.com', owner: 'BuzzScud', repo: 'Local-Agent-1', api: 'https://api.github.com/repos/BuzzScud/Local-Agent-1' });
  expect(forgeOf('git@github.com:o/r.git')).toMatchObject({ kind: 'github', owner: 'o', repo: 'r' });
  expect(forgeOf('https://git.example.net/team/engine.git')).toMatchObject({ kind: 'gitea', api: 'https://git.example.net/api/v1/repos/team/engine', web: 'https://git.example.net/team/engine' });
  expect(forgeOf('ssh://git@git.example.net:2222/team/engine.git')).toMatchObject({ kind: 'gitea', host: 'git.example.net', owner: 'team', repo: 'engine' });
  expect(forgeOf('http://127.0.0.1:3000/o/r')).toMatchObject({ scheme: 'http', api: 'http://127.0.0.1:3000/api/v1/repos/o/r' });
  expect(forgeOf('/some/local/path')).toBe(null);
  expect(forgeOf('')).toBe(null);
});

test('Gitea: push, a pull request into the base the repo names, its label by id; a missing label said, never made', async () => {
  const f = forge('gitea'); servers.push(f.server);
  const { work, bare, g } = repo(`${f.base}/o/r.git`);
  g(work, 'config', 'agentic.send.base', 'graphite-ui');
  g(work, 'config', 'agentic.send.labels', 'factory-ready, nope');
  expect(sendSettings(work)).toEqual({ base: 'graphite-ui', labels: ['factory-ready', 'nope'] });
  writeFileSync(join(work, 'theirs.txt'), 'another session\n'); // not committed: stays behind
  const r = await send({ cwd: work, token: KEY, ca: null });
  expect(r.ok).toBe(true);
  expect(r.pr).toEqual({ number: 41, url: 'http://forge/o/r/pulls/41', existed: false });
  expect(f.prs[0]).toMatchObject({ head: { ref: 'fix-it' }, base: { ref: 'graphite-ui' }, title: 'fix: the thing', labels: [6] });
  expect(r.labels).toEqual({ added: ['factory-ready'], missing: ['nope'] });
  expect(r.said).toContain('Opened pull request #41 into graphite-ui');
  expect(r.said).toContain('has no label nope');
  expect(r.said).toContain('1 changed file is not committed and stayed behind');
  expect(r.said).not.toContain(KEY);
  // the branch is on the bare repo, the file left behind is not
  expect(spawnSync('git', ['-C', bare, 'log', '-1', '--format=%s', 'fix-it'], { encoding: 'utf8' }).stdout.trim()).toBe('fix: the thing');
  expect(spawnSync('git', ['-C', bare, 'ls-tree', '--name-only', 'fix-it'], { encoding: 'utf8' }).stdout.trim().split('\n')).toEqual(['a.txt', 'b.txt']);
  expect(f.seen.every((s) => s.key)).toBe(true);
  // sent again: the open pull request is the same one, updated by the push
  writeFileSync(join(work, 'c.txt'), 'c\n'); g(work, 'add', 'c.txt'); g(work, 'commit', '-q', '-m', 'more');
  const again = await send({ cwd: work, token: KEY, ca: null, labels: [] });
  expect(again.pr).toEqual({ number: 41, url: 'http://forge/o/r/pulls/41', existed: true });
  expect(f.prs.length).toBe(1);
  expect(again.said).toContain('it was open already');
});

test('GitHub: the repo\'s default branch when none is named, labels by name; on the base branch it only pushes', async () => {
  const f = forge('github'); servers.push(f.server);
  const { work, g } = repo('https://github.com/o/r.git');
  const fetchImpl = (url, opts) => fetch(String(url).replace('https://api.github.com', f.base), opts);
  const r = await send({ cwd: work, token: KEY, ca: null, fetchImpl, labels: ['ready'], title: 'Fix the thing' });
  expect(r.ok).toBe(true);
  expect(f.prs[0]).toMatchObject({ head: { ref: 'fix-it' }, base: { ref: 'main' }, title: 'Fix the thing', labels: ['ready'] });
  expect(f.seen.find((s) => s.method === 'GET' && s.path.startsWith('/repos/o/r/pulls')).path).toContain('head=o%3Afix-it');
  g(work, 'checkout', '-q', 'main');
  const onBase = await send({ cwd: work, token: KEY, ca: null, fetchImpl });
  expect(onBase.ok).toBe(true);
  expect(onBase.pr).toBe(null);
  expect(onBase.said).toContain('no pull request was opened');
});

test('what stops a send, before anything is pushed: no repo, no host, no sign-in, a key the host refuses', async () => {
  expect((await send({ cwd: mkdtempSync(join(tmpdir(), 'agentic-send-none-')), token: KEY })).why).toBe('This folder is not in a git repo.');
  const local = repo('/nowhere/else');
  expect((await send({ cwd: local.work, token: KEY })).why).toContain('is not a GitHub or Gitea address');
  const f = forge('gitea'); servers.push(f.server);
  const { work, bare } = repo(`${f.base}/o/r.git`);
  expect((await send({ cwd: work, token: null, ca: null })).why).toContain('git has no sign-in for 127.0.0.1');
  const refused = await send({ cwd: work, token: 'wrong', ca: null });
  expect(refused.ok).toBe(false);
  expect(refused.why).toContain('said no (401)');
  expect(refused.why).not.toContain('wrong');
  expect(spawnSync('git', ['-C', bare, 'branch', '--list', 'fix-it'], { encoding: 'utf8' }).stdout.trim()).toBe(''); // nothing pushed
});

test('labels the repo has are added; with none asked, nothing is called', async () => {
  const calls = [];
  const call = async (method, path, body) => { calls.push([method, path, body]); return path.startsWith('/labels') ? { status: 200, data: [{ id: 6, name: 'Factory-Ready' }] } : { status: 200, data: [] }; };
  expect(await addLabels(call, { kind: 'gitea', owner: 'o', repo: 'r', host: 'h' }, 5, [])).toEqual({ added: [], missing: [] });
  expect(calls).toEqual([]);
  expect(await addLabels(call, { kind: 'gitea', owner: 'o', repo: 'r', host: 'h' }, 5, ['factory-ready'])).toEqual({ added: ['Factory-Ready'], missing: [] });
  expect(calls[1]).toEqual(['POST', '/issues/5/labels', { labels: [6] }]);
  // an error never carries the key
  const r = await apiOf({ api: 'http://127.0.0.1:1/x', kind: 'gitea' }, KEY, { fetchImpl: async () => { throw new Error(`failed with ${KEY}`); } })('GET', '');
  expect(r.status).toBe(0);
  expect(r.why).not.toContain(KEY);
});

test('Send is judged as a push: Bypass runs it, plan refuses it, every other mode asks each time, Don\'t ask refuses', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-send-judge-'));
  const d = (mode) => judge('Send', {}, { mode, cwd });
  expect(d('bypass').decision).toBe('allow');
  expect(d('plan').decision).toBe('deny');
  for (const m of ['ask', 'edits', 'auto']) expect([m, d(m).decision, d(m).once]).toEqual([m, 'ask', true]);
  expect(d('dontask').decision).toBe('deny');
});

test('offered only when asked for (a repo with an origin), last, so the list before it never moves; it fails plainly elsewhere', async () => {
  const names = (o) => toolDefs('app', null, o).map((t) => t.name);
  expect(names({})).not.toContain('Send');
  expect(names({ send: true }).at(-1)).toBe('Send');
  expect(names({ send: true }).slice(0, -1)).toEqual(names({}));
  const r = await execute('Send', {}, {}, { cwd: mkdtempSync(join(tmpdir(), 'agentic-send-none-')) });
  expect(r.error).toBe(true);
  expect(r.text).toBe('Not sent: This folder is not in a git repo.');
});
