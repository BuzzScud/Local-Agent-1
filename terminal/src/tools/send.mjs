// Send this folder's work (17 Dec 2026, the owner: "i want to give it everything i can, so it can commit and push and
// send stuff to the factory and anything else i tell it to do"; their picks: a general power for the folder's own repo,
// whatever host it is on). Send pushes the branch, opens a pull request on the repo's own host (GitHub, or a Gitea or
// Forgejo of your own) and adds the labels the repo is set to get:
//   git config agentic.send.base   <branch>          the branch pull requests go into (else the repo's default branch)
//   git config agentic.send.labels <name>[,<name>]   the labels each one gets, when the repo has them (a missing one is
//                                                     said, never made)
// It commits nothing: a commit is made with Bash first, by path, so another session's work in the same folder is never
// swept in (AGENTS.md, "Other sessions may be working here too"). On the base branch itself it only pushes.
//
// Where it reads from, as coding pr does (app/pr-checks.mjs): the folder's origin; the key from git's own credential
// helper (the Keychain on a Mac), held in memory for the calls and never printed, written to a file or put in a
// command line; and the host's own certificate from git's http.sslCAInfo for that address. Nothing about one host is
// written here, so the repo names no private address. No gh needed.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// git, with no prompt for a password (GIT_TERMINAL_PROMPT=0): a missing sign-in fails at once instead of waiting on a
// keyboard nobody has.
const quiet = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
const git = (cwd, args, { input, timeout = 20_000 } = {}) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', input, timeout, env: quiet });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};
// A push can take a while (a big repo, a slow host): run it without blocking, up to 3 minutes.
const pushOf = (cwd, args) => new Promise((done) => {
  let out = '';
  let child;
  try { child = spawn('git', args, { cwd, env: quiet, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { done({ ok: false, out: String(e?.message ?? e) }); return; }
  const timer = setTimeout(() => child.kill('SIGKILL'), 180_000);
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('error', (e) => { clearTimeout(timer); done({ ok: false, out: `${out}${e.message}` }); });
  child.on('close', (code) => { clearTimeout(timer); done({ ok: code === 0, out: out.trim() }); });
});

// origin → { kind: github | gitea, scheme, host, owner, repo, web, api }, from an https remote or an ssh one
// (git@host:owner/repo, ssh://git@host:port/owner/repo). api: the REST address of the repo.
export function forgeOf(url) {
  const u = String(url ?? '').trim().replace(/\/$/, '').replace(/\.git$/, '');
  let m = /^(https?):\/\/(?:[^@/]+@)?([^/]+)\/(.+)\/([^/]+)$/.exec(u);
  let scheme = 'https', host, owner, repo;
  if (m) [, scheme, host, owner, repo] = m;
  else {
    m = /^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)\/([^/]+)$/.exec(u) || /^(?:[^@/]+@)?([^/:]+):(.+)\/([^/]+)$/.exec(u);
    if (!m) return null;
    [, host, owner, repo] = m;
  }
  const github = host === 'github.com';
  return { kind: github ? 'github' : 'gitea', scheme, host, owner, repo, web: `${scheme}://${host}/${owner}/${repo}`, api: github ? `https://api.github.com/repos/${owner}/${repo}` : `${scheme}://${host}/api/v1/repos/${owner}/${repo}` };
}

// What the repo is set to: { base, labels } from git config agentic.send.* (null / [] when not set).
export function sendSettings(root) {
  const base = git(root, ['config', '--get', 'agentic.send.base']).out || null;
  const labels = git(root, ['config', '--get', 'agentic.send.labels']).out.split(',').map((l) => l.trim()).filter(Boolean);
  return { base, labels };
}

// git's own sign-in for a host (the Keychain's, as a push uses it): the key or null. Never asks.
export function signInFor(root, { scheme = 'https', host }) {
  const r = git(root, ['credential', 'fill'], { input: `protocol=${scheme}\nhost=${host}\n\n`, timeout: 8000 });
  return r.ok ? (/^password=(.*)$/m.exec(r.out)?.[1] || null) : null;
}

// The host's REST API: call(method, path, body) → { status, data }. path is after the repo's own address ('' for the
// repo itself). The key goes in a header, never in an error; ca: the host's own certificate (git's http.sslCAInfo).
export function apiOf({ api, kind }, token, { ca = null, fetchImpl = fetch } = {}) {
  return async (method, path, body) => {
    const headers = { accept: kind === 'github' ? 'application/vnd.github+json' : 'application/json', 'user-agent': 'agentic-coder', ...(token ? { authorization: `token ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) };
    let r;
    try { r = await fetchImpl(`${api}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}), ...(ca ? { tls: { ca } } : {}), signal: AbortSignal.timeout(30_000) }); }
    catch (e) { return { status: 0, data: null, why: String(e?.message ?? e).replace(token || '\u0000', '…') }; }
    const text = await r.text();
    let data = null;
    // a Gitea answer once held a raw control character (memory: "parse with strict=False"): take them out first
    try { data = JSON.parse(text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')); } catch {}
    return { status: r.status, data };
  };
}

// The pull request open from this branch already, if any: { number, url } or null.
async function openFrom(call, forge, branch) {
  const r = forge.kind === 'github'
    ? await call('GET', `/pulls?state=open&head=${encodeURIComponent(`${forge.owner}:${branch}`)}&per_page=10`)
    : await call('GET', '/pulls?state=open&limit=50&page=1');
  const pr = Array.isArray(r.data) ? r.data.find((p) => p.head?.ref === branch) : null;
  return pr ? { number: pr.number, url: pr.html_url } : null;
}

// Add the labels the repo has; say which it does not. GitHub takes names, Gitea ids.
export async function addLabels(call, forge, n, names) {
  if (!names.length) return { added: [], missing: [] };
  const list = await call('GET', forge.kind === 'github' ? '/labels?per_page=100' : '/labels?limit=100');
  const have = Array.isArray(list.data) ? list.data : [];
  const found = names.map((name) => have.find((l) => String(l.name).toLowerCase() === name.toLowerCase()) ?? null);
  const missing = names.filter((_, i) => !found[i]);
  const take = found.filter(Boolean);
  if (!take.length) return { added: [], missing };
  const r = await call('POST', `/issues/${n}/labels`, { labels: forge.kind === 'github' ? take.map((l) => l.name) : take.map((l) => l.id) });
  return r.status >= 200 && r.status < 300 ? { added: take.map((l) => l.name), missing } : { added: [], missing, why: `${forge.host} answered ${r.status || 'nothing'} to the labels` };
}

// The whole send: → { ok, said, pushed, pr, labels, … } or { ok: false, why }. Options for the tests: token, ca,
// fetchImpl, and push: false to skip the push.
export async function send({ cwd, title = '', body = '', base = null, labels = null, draft = false, push = true, token, ca, fetchImpl } = {}) {
  const root = git(cwd, ['rev-parse', '--show-toplevel']).out;
  if (!root) return { ok: false, why: 'This folder is not in a git repo.' };
  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).out;
  if (!branch || branch === 'HEAD') return { ok: false, why: 'No branch is checked out (a detached HEAD): check one out first.' };
  const url = git(root, ['remote', 'get-url', 'origin']).out;
  const forge = forgeOf(url);
  if (!forge) return { ok: false, why: `This repo's origin (${url || 'none'}) is not a GitHub or Gitea address.` };
  const left = git(root, ['status', '--porcelain']).out.split('\n').filter(Boolean).length;
  const set = sendSettings(root);
  const key = token === undefined ? signInFor(root, forge) : token;
  if (!key) return { ok: false, why: `git has no sign-in for ${forge.host}: push once yourself (git asks and keeps it in the Keychain), then send again.` };
  let certificate = ca;
  if (certificate === undefined) { const file = process.env.GIT_SSL_CAINFO || git(root, ['config', '--get-urlmatch', 'http.sslCAInfo', `${forge.scheme}://${forge.host}/`]).out; try { certificate = file ? readFileSync(file, 'utf8') : null; } catch { certificate = null; } }
  const call = apiOf(forge, key, { ca: certificate, fetchImpl });
  let into = base || set.base;
  if (!into) {
    const repo = await call('GET', '');
    if (repo.status === 401 || repo.status === 403 || repo.status === 404) return { ok: false, why: `${forge.host} said no (${repo.status}): git's sign-in there cannot see ${forge.owner}/${forge.repo}.` };
    into = repo.data?.default_branch;
    if (!into) return { ok: false, why: `${forge.host} did not answer${repo.why ? ` (${repo.why})` : ''}; nothing was sent.` };
  }
  // the push
  let pushed = null;
  if (push) {
    const p = await pushOf(root, ['push', '-u', 'origin', branch]);
    if (!p.ok) return { ok: false, why: `The push was refused:\n${p.out.split('\n').slice(-6).join('\n')}` };
    pushed = p.out.split('\n').filter((l) => /->|up-to-date|Everything up-to-date/.test(l)).slice(-2).join('\n') || 'pushed';
  }
  const leftLine = left ? ` ${left} changed file${left === 1 ? ' is' : 's are'} not committed and stayed behind.` : '';
  if (branch === into) return { ok: true, pushed, pr: null, labels: { added: [], missing: [] }, branch, base: into, left, said: `Pushed ${branch} to ${forge.web}. It is the branch pull requests go into, so no pull request was opened.${leftLine}` };
  // the pull request: the one open from this branch, or a new one
  let pr = await openFrom(call, forge, branch);
  const existed = Boolean(pr);
  if (!pr) {
    const subject = git(root, ['log', '-1', '--format=%s']).out;
    const list = git(root, ['log', '--format=- %s', `origin/${into}..HEAD`]).out;
    const made = await call('POST', '/pulls', { title: String(title || subject || branch).slice(0, 250), head: branch, base: into, body: body || list || subject, ...(draft && forge.kind === 'github' ? { draft: true } : {}) });
    if (!(made.status >= 200 && made.status < 300) || !made.data?.number) {
      const msg = made.data?.message ?? made.data?.errors?.[0]?.message ?? made.why ?? '';
      return { ok: false, pushed, why: `${pushed ? `Pushed ${branch}, but ` : ''}${forge.host} would not open the pull request into ${into} (${made.status || 'no answer'}${msg ? `: ${String(msg).slice(0, 200)}` : ''}).` };
    }
    pr = { number: made.data.number, url: made.data.html_url };
  }
  const lab = await addLabels(call, forge, pr.number, labels ?? set.labels);
  const labLine = lab.added.length ? ` Labelled ${lab.added.join(', ')}.` : '';
  const missLine = lab.missing.length ? ` ${forge.owner}/${forge.repo} has no label ${lab.missing.join(', ')}, so it was not added.` : '';
  return { ok: true, pushed, pr: { ...pr, existed }, labels: lab, branch, base: into, left, said: `${pushed ? `Pushed ${branch}. ` : ''}${existed ? 'Pull request' : 'Opened pull request'} #${pr.number} into ${into}: ${pr.url}${existed ? ' (it was open already; the push updated it)' : ''}.${labLine}${missLine}${lab.why ? ` ${lab.why}.` : ''}${leftLine}` };
}
