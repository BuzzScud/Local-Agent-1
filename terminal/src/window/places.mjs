// The window's places (11 Dec 2026, the owner's picks for "drastically improve the ui and tabs and add new features":
// "Window + its pages", "One rail + top tabs", all four new parts and "Speed + stability only"; then, shown the design
// (~/Desktop/designs/2026-12-11/agentic-coder-window-redesign/), "its perfect"). What the page's new places read and do,
// under /places/ on the window server (server.mjs, the window's key on every request):
//   GET  /places/agents     every tab of this window (its state, model and server, the request's time and tokens, its
//                           helpers) and every loop on this Mac, for the Agents board (the server gives agentsOf)
//   GET  /places/review     ?count=1: how many files are not committed (git status), for the rail's badge
//   GET  /places/review     what is not committed in the folder's repo, file by file and hunk by hunk: the changes
//                           (git diff), the kept ones (staged: git diff --cached) and the new files
//   POST /places/review     { op: keep | unkeep | undo, path, hunk } on one hunk, { op: keep-file | undo-file, path } on a
//                           new file, { op: undo-all }: what is undone is copied first to <home>/window/undone/<when>/
//   GET  /places/git        the branch, how far from its upstream, the last commits, and the open pull requests with
//                           their checks (GitHub or Gitea, read with git's own sign-in for that host); ?fresh=1 fetches
//   POST /places/git        { op: pull }: a fast-forward pull, nothing else
//   GET  /places/open-url   ?u= a pull request's or a check's page in the browser: only an address the Git place gave
//   GET  /places/files      the repo's files for ⌘K (?q= narrows them)
//   GET  /places/commands   the app's slash commands for ⌘K (commands.mjs)
//   GET  /places/page       ?name= a page of the hub (Memory, Profiles, Instructions, Harness, the Arena …) opened inside
//                           the window: the hub's address for it, the hub started once for this window (weights.mjs)
//   GET  /places/open       ?name= the same page in the browser
// Nothing here pushes, commits or opens a pull request: those go to the conversation, so the app's own push gate and
// permissions hold (places.js sends them as a message).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { COMMANDS } from '../app/commands.mjs';
import { HOME, MODELS, DEFAULT_MODEL, modelPath } from '../../../models/index.mjs';
import { noted } from '../quiet.mjs';

const tilde = (p) => String(p ?? '').replace(homedir(), '~');
const json = (v, status = 200) => Response.json(v, { status, headers: { 'cache-control': 'no-store' } });

// git in the folder: never a prompt for a password, no lock taken only to read, plain English messages.
export function git(cwd, args, { input = null, timeout = 15_000, read = true } = {}) {
  return new Promise((ok) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...(read ? { GIT_OPTIONAL_LOCKS: '0' } : {}) };
    const p = execFile('git', ['-c', 'core.quotePath=false', '-C', cwd, ...args], { timeout, maxBuffer: 64 << 20, env }, (err, out, errText) => ok({ ok: !err, out: String(out ?? ''), err: String(errText || err?.message || '').trim() }));
    if (input != null) p.stdin.end(input); else p.stdin?.end();
  });
}

// ---- Review: the changes, hunk by hunk ---------------------------------------------------------------------------------
// A path as git writes it with core.quotePath off: quoted only with a quote, a backslash or a control character in it.
const unquote = (s) => (s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1).replace(/\\(["\\tn])/g, (_, c) => ({ t: '\t', n: '\n' }[c] ?? c)) : s);
const sidePath = (s) => { const p = unquote(s.trim()); return p === '/dev/null' ? null : p.replace(/^[ab]\//, ''); };
const hunkId = (path, head, lines) => createHash('sha1').update(`${path}\n${head}\n${lines.join('\n')}`).digest('hex').slice(0, 12);

// `git diff` → [{ path, from, status, binary, add, del, header: [lines], hunks: [{ id, head, lines, add, del }] }]
export function parseDiff(text) {
  const files = [];
  let f = null, h = null;
  for (const line of String(text ?? '').split('\n')) {
    if (line.startsWith('diff --git ')) {
      f = { path: null, from: null, status: 'M', binary: false, add: 0, del: 0, header: [line], hunks: [] };
      const m = /^diff --git (?:"?a\/)(.*?)"? (?:"?b\/)(.*?)"?$/.exec(line);
      if (m) { f.path = m[2]; f.from = m[1]; }
      files.push(f); h = null; continue;
    }
    if (!f) continue;
    if (line.startsWith('@@')) { h = { id: '', head: line, lines: [], add: 0, del: 0 }; f.hunks.push(h); continue; }
    if (!h) {
      f.header.push(line);
      if (line.startsWith('--- ')) { const p = sidePath(line.slice(4)); if (p) f.from = p; }
      else if (line.startsWith('+++ ')) { const p = sidePath(line.slice(4)); if (p) f.path = p; }
      else if (line.startsWith('new file mode')) f.status = 'A';
      else if (line.startsWith('deleted file mode')) f.status = 'D';
      else if (line.startsWith('rename to ')) { f.status = 'R'; f.path = unquote(line.slice(10)); }
      else if (line.startsWith('rename from ')) f.from = unquote(line.slice(12));
      else if (line.startsWith('Binary files ') || line === 'GIT binary patch') f.binary = true;
      continue;
    }
    if (line.startsWith('+')) { h.lines.push(line); h.add++; f.add++; }
    else if (line.startsWith('-')) { h.lines.push(line); h.del++; f.del++; }
    else if (line.startsWith(' ') || line.startsWith('\\')) h.lines.push(line);
  }
  for (const x of files) { if (x.status === 'D' && !x.path) x.path = x.from; for (const y of x.hunks) y.id = hunkId(x.path, y.head, y.lines); }
  return files;
}
// One hunk as a patch git applies alone.
const hunkPatch = (f, h) => `${f.header.join('\n')}\n${h.head}\n${h.lines.join('\n')}\n`;

const MAX_LINES = 4000; // a file's hunks past this many lines are listed by their heads only
const NEW_LINES = 400, NEW_MAX = 256 * 1024, NEW_FILES = 300;
async function repoRoot(folder) { const r = await git(folder, ['rev-parse', '--show-toplevel']); return r.ok ? r.out.trim() : null; }

// The files git does not know yet (not ignored): a file each, its text for the first NEW_LINES lines.
function newFileOf(root, path) {
  const full = join(root, path);
  let size = 0; try { size = statSync(full).size; } catch { return null; }
  let lines = null, binary = false;
  if (size <= NEW_MAX) {
    const buf = readFileSync(full);
    binary = buf.includes(0);
    if (!binary) { const all = buf.toString('utf8').split('\n'); if (all.at(-1) === '') all.pop(); lines = all.slice(0, NEW_LINES).map((l) => `+${l}`); return { path, status: '?', size, binary, add: all.length, del: 0, cut: all.length > NEW_LINES, lines }; }
  }
  return { path, status: '?', size, binary: binary || size > NEW_MAX, add: 0, del: 0, cut: size > NEW_MAX, lines: null };
}
const slim = (f) => {
  let n = 0;
  return { path: f.path, from: f.from !== f.path ? f.from : null, status: f.status, binary: f.binary, add: f.add, del: f.del, hunks: f.hunks.map((h) => { n += h.lines.length; return { id: h.id, head: h.head, add: h.add, del: h.del, lines: n > MAX_LINES ? null : h.lines }; }) };
};
export async function reviewOf(folder) {
  const root = await repoRoot(folder);
  if (!root) return { repo: false, folder: tilde(folder) };
  const [work, kept, others, branch] = await Promise.all([
    git(root, ['diff', '--no-color', '--no-ext-diff', '-U3']),
    git(root, ['diff', '--cached', '--no-color', '--no-ext-diff', '-U3']),
    git(root, ['ls-files', '--others', '--exclude-standard', '-z']),
    git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
  ]);
  const changed = parseDiff(work.out).map(slim);
  const staged = parseDiff(kept.out).map(slim);
  const names = others.out.split('\0').filter(Boolean);
  const fresh = names.slice(0, NEW_FILES).map((p) => newFileOf(root, p)).filter(Boolean);
  const sum = (list) => list.reduce((a, f) => ({ add: a.add + f.add, del: a.del + f.del }), { add: 0, del: 0 });
  const all = [changed, staged, fresh].map(sum);
  return {
    repo: true, root: tilde(root), branch: branch.ok ? branch.out.trim() : null,
    changed, kept: staged, fresh, freshMore: Math.max(0, names.length - NEW_FILES),
    files: new Set([...changed, ...staged, ...fresh].map((f) => f.path)).size,
    add: all[0].add + all[1].add + all[2].add, del: all[0].del + all[1].del,
  };
}
// Where what is undone goes first (nothing is lost: a hunk's patch, the whole changes' patch, a new file itself).
const undoneDir = () => { const at = new Date().toISOString().replace(/[:.]/g, '-'); const d = join(HOME, 'window', 'undone', at); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
const insideRoot = (root, path) => { const full = resolve(root, path); return full.startsWith(root + sep) ? full : null; };

export async function reviewAct(folder, body) {
  const root = await repoRoot(folder);
  if (!root) return { ok: false, why: 'This folder is not in a git repo.' };
  const op = String(body?.op ?? '');
  if (op === 'undo-all') {
    const [diff, others] = await Promise.all([git(root, ['diff', '--binary', '--no-color', '--no-ext-diff']), git(root, ['ls-files', '--others', '--exclude-standard', '-z'])]);
    const names = others.out.split('\0').filter(Boolean);
    if (!diff.out.trim() && !names.length) return { ok: true, said: 'Nothing to undo: what is left is kept.' };
    const dir = undoneDir();
    if (diff.out.trim()) {
      writeFileSync(join(dir, 'changes.patch'), diff.out);
      const r = await git(root, ['apply', '-R', '--whitespace=nowarn'], { input: diff.out, read: false });
      if (!r.ok) return { ok: false, why: `git could not undo the changes: ${r.err.split('\n')[0]}`, saved: tilde(dir) };
    }
    let moved = 0;
    for (const p of names) { const full = insideRoot(root, p); if (!full) continue; const to = join(dir, 'new files', p); try { mkdirSync(dirname(to), { recursive: true }); renameSync(full, to); moved++; } catch (e) { noted('places mkdirSync', e); } }
    return { ok: true, said: `Undone${moved ? ` (and ${moved} new file${moved === 1 ? '' : 's'} moved out)` : ''}. The kept changes stay. A copy is in ${tilde(dir)}`, saved: tilde(dir) };
  }
  const path = typeof body?.path === 'string' ? body.path : '';
  if (!path || !insideRoot(root, path)) return { ok: false, why: 'No such file in the repo.' };
  if (op === 'keep-file' || op === 'undo-file') {
    const others = (await git(root, ['ls-files', '--others', '--exclude-standard', '-z'])).out.split('\0');
    if (!others.includes(path)) return { ok: false, why: 'It is not a new file any more: the list was out of date.', stale: true };
    if (op === 'keep-file') { const r = await git(root, ['add', '--', path], { read: false }); return r.ok ? { ok: true } : { ok: false, why: r.err }; }
    const dir = undoneDir(), to = join(dir, 'new files', path);
    try { mkdirSync(dirname(to), { recursive: true }); renameSync(insideRoot(root, path), to); } catch (e) { return { ok: false, why: e.message }; }
    return { ok: true, said: `Moved it out: ${tilde(to)}`, saved: tilde(dir) };
  }
  if (!['keep', 'unkeep', 'undo'].includes(op)) return { ok: false, why: 'No such action.' };
  // the hunk as it is now, found again by its id (the page's list may be older than the files)
  const diff = await git(root, op === 'unkeep' ? ['diff', '--cached', '--no-color', '--no-ext-diff', '-U3', '--', path] : ['diff', '--no-color', '--no-ext-diff', '-U3', '--', path]);
  const f = parseDiff(diff.out).find((x) => x.path === path);
  const h = f?.hunks.find((x) => x.id === body.hunk);
  if (!h) return { ok: false, why: 'That change is not there any more: the list was out of date.', stale: true };
  const patch = hunkPatch(f, h);
  if (op === 'undo') writeFileSync(join(undoneDir(), `${path.replace(/[/\\]/g, '__')}.patch`), patch);
  const args = op === 'keep' ? ['apply', '--cached', '--whitespace=nowarn'] : op === 'unkeep' ? ['apply', '-R', '--cached', '--whitespace=nowarn'] : ['apply', '-R', '--whitespace=nowarn'];
  const r = await git(root, args, { input: patch, read: false });
  return r.ok ? { ok: true } : { ok: false, why: `git could not ${op === 'undo' ? 'undo' : op === 'keep' ? 'keep' : 'unkeep'} it: ${r.err.split('\n')[0]}`, stale: true };
}

// How many files `git status --porcelain -z` lists: a rename or copy carries its old name as one more entry.
export function statusCount(out) {
  const parts = String(out ?? '').split('\0');
  let n = 0;
  for (let i = 0; i < parts.length; i++) { if (!parts[i]) continue; n++; if (/^[RC]/.test(parts[i])) i++; }
  return n;
}

// ---- Git: the branch, the commits, the pull requests and their checks ---------------------------------------------------
// The web side of a remote: https://host[:port]/owner/repo for an https, ssh or scp-style address.
export function remoteWeb(url) {
  const u = String(url ?? '').trim().replace(/\.git$/, '');
  let m = /^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)\/([^/]+)$/.exec(u);
  if (m) return { host: m[1], owner: m[2], repo: m[3], web: `https://${m[1]}/${m[2]}/${m[3]}` };
  m = /^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)\/([^/]+)$/.exec(u) || /^(?:[^@/]+@)?([^/:]+):(.+?)\/([^/]+)$/.exec(u);
  if (m) return { host: m[1], owner: m[2], repo: m[3], web: `https://${m[1]}/${m[2]}/${m[3]}` };
  return null;
}
// git's own sign-in for a host (the Keychain's, as git push uses it): never asks.
async function signInFor(root, host) {
  const r = await git(root, ['credential', 'fill'], { input: `protocol=https\nhost=${host}\n\n`, timeout: 5000 });
  return r.ok ? (/^password=(.*)$/m.exec(r.out)?.[1] ?? null) : null;
}
// A host's API with curl, so git's own certificate setting for it holds (a server with its own CA); the sign-in goes in
// on curl's stdin, never on its command line, which every account on the Mac can read.
async function api(root, url, token) {
  const ca = process.env.GIT_SSL_CAINFO || (await git(root, ['config', '--get-urlmatch', 'http.sslCAInfo', url])).out.trim();
  const conf = [`url = "${url}"`, 'header = "Accept: application/json"', 'header = "User-Agent: agentic-coder-window"', ...(token ? [`header = "Authorization: token ${token.replace(/"/g, '')}"`] : [])].join('\n');
  return new Promise((ok) => {
    const p = execFile('curl', ['-sS', '--max-time', '8', '-K', '-', ...(ca ? ['--cacert', ca] : []), '-w', '\n%{http_code}'], { timeout: 10_000, maxBuffer: 8 << 20 }, (err, out) => {
      const text = String(out ?? ''), i = text.lastIndexOf('\n'), code = Number(text.slice(i + 1));
      if (err || code !== 200) return ok({ ok: false, code: code || null });
      try { ok({ ok: true, data: JSON.parse(text.slice(0, i)) }); } catch { ok({ ok: false, code }); }
    });
    p.stdin.end(conf);
  });
}
// A commit's checks, both hosts' shapes: [{ name, state: ok | run | bad | wait, url, at }]
const STATE = { success: 'ok', completed: 'ok', neutral: 'ok', skipped: 'ok', pending: 'run', in_progress: 'run', queued: 'wait', waiting: 'wait', failure: 'bad', error: 'bad', cancelled: 'bad', timed_out: 'bad', action_required: 'bad', warning: 'bad' };
async function checksOf(root, base, sha, token, github) {
  const st = await api(root, `${base}/commits/${sha}/status`, token);
  const out = (st.ok ? st.data.statuses ?? [] : []).map((s) => ({ name: s.context, state: STATE[s.status ?? s.state] ?? 'wait', url: shown(s.target_url) || null, about: s.description || '', at: s.updated_at ?? s.created_at ?? null }));
  if (github) {
    const cr = await api(root, `${base}/commits/${sha}/check-runs?per_page=30`, token);
    for (const c of cr.ok ? cr.data.check_runs ?? [] : []) out.push({ name: c.name, state: c.status === 'completed' ? STATE[c.conclusion] ?? 'ok' : STATE[c.status] ?? 'run', url: shown(c.html_url) || null, about: c.output?.title || '', at: c.completed_at ?? c.started_at ?? null });
  }
  // the newest of each name
  const seen = new Map();
  for (const c of out) { const was = seen.get(c.name); if (!was || String(c.at ?? '') > String(was.at ?? '')) seen.set(c.name, c); }
  return [...seen.values()];
}
const roll = (checks) => (!checks.length ? null : checks.some((c) => c.state === 'bad') ? 'bad' : checks.some((c) => c.state === 'run' || c.state === 'wait') ? 'run' : 'ok');

let gitCache = null; // { root, at, v }
// The addresses the Git place showed (its pull requests, checks, the repo's page): the only ones /places/open-url opens.
const shownUrls = new Set();
const shown = (u) => { if (typeof u === 'string' && /^https?:\/\//.test(u)) { if (shownUrls.size > 500) shownUrls.clear(); shownUrls.add(u); } return u; };
export async function gitOf(folder, { fresh = false } = {}) {
  const root = await repoRoot(folder);
  if (!root) return { repo: false, folder: tilde(folder) };
  if (!fresh && gitCache?.root === root && Date.now() - gitCache.at < 30_000) return gitCache.v;
  if (fresh) await git(root, ['fetch', '--quiet', '--prune'], { timeout: 20_000, read: false });
  const [branch, up, log, status, fetchPath] = await Promise.all([
    git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']),
    git(root, ['log', '-15', '--format=%h%x1f%H%x1f%s%x1f%an%x1f%ct']),
    git(root, ['status', '--porcelain=v1', '-z']),
    git(root, ['rev-parse', '--git-path', 'FETCH_HEAD']),
  ]);
  const upstream = up.ok ? up.out.trim() : null;
  let ahead = 0, behind = 0;
  if (upstream) { const c = await git(root, ['rev-list', '--left-right', '--count', 'HEAD...@{u}']); [ahead, behind] = c.out.trim().split(/\s+/).map(Number); }
  let fetched = null;
  try { fetched = statSync(resolve(root, fetchPath.out.trim())).mtimeMs; } catch {}
  const remoteName = upstream ? upstream.split('/')[0] : 'origin';
  const rurl = (await git(root, ['remote', 'get-url', remoteName])).out.trim() || (await git(root, ['remote', 'get-url', 'origin'])).out.trim();
  const remote = remoteWeb(rurl);
  const commits = log.out.split('\n').filter(Boolean).map((l) => { const [sha, full, subject, author, at] = l.split('\x1f'); return { sha, full, subject, author, at: Number(at) * 1000 }; });
  const v = { repo: true, root: tilde(root), branch: branch.out.trim() || null, upstream, ahead: ahead || 0, behind: behind || 0, dirty: statusCount(status.out), fetched, commits, remote: remote ? { host: remote.host, web: shown(remote.web), kind: remote.host === 'github.com' ? 'GitHub' : 'Gitea' } : null, prs: null, checks: null, why: null };
  if (remote) {
    const github = remote.host === 'github.com';
    const base = github ? `https://api.github.com/repos/${remote.owner}/${remote.repo}` : `https://${remote.host}/api/v1/repos/${remote.owner}/${remote.repo}`;
    const token = await signInFor(root, remote.host);
    const pulls = await api(root, github ? `${base}/pulls?state=open&per_page=10` : `${base}/pulls?state=open&page=1&limit=10`, token);
    if (pulls.ok && Array.isArray(pulls.data)) {
      v.prs = await Promise.all(pulls.data.slice(0, 10).map(async (p) => {
        const checks = p.head?.sha ? await checksOf(root, base, p.head.sha, token, github) : [];
        return { n: p.number, title: p.title, url: shown(p.html_url), branch: p.head?.ref ?? null, by: p.user?.login ?? null, draft: Boolean(p.draft), labels: (p.labels ?? []).map((l) => l.name).slice(0, 4), checks: roll(checks), counts: { ok: checks.filter((c) => c.state === 'ok').length, all: checks.length } };
      }));
    } else v.why = pulls.code === 401 || pulls.code === 403 || pulls.code === 404 ? `${v.remote.kind} said no (${pulls.code}): git's sign-in for ${remote.host} cannot read its pull requests` : `${remote.host} did not answer`;
    const head = commits[0]?.full;
    if (head && (pulls.ok || github)) v.checks = await checksOf(root, base, head, token, github);
  }
  gitCache = { root, at: Date.now(), v };
  return v;
}
async function gitAct(folder, body) {
  const root = await repoRoot(folder);
  if (!root) return { ok: false, why: 'This folder is not in a git repo.' };
  if (body?.op === 'pull') {
    const r = await git(root, ['pull', '--ff-only', '--quiet'], { timeout: 60_000, read: false });
    gitCache = null;
    return r.ok ? { ok: true, said: 'Pulled: up to date with its upstream' } : { ok: false, why: r.err.split('\n').slice(0, 2).join(' ') };
  }
  return { ok: false, why: 'No such action.' };
}

// ---- ⌘K: the repo's files ---------------------------------------------------------------------------------------------
let filesCache = null; // { root, at, list }
// A file's score for what was typed: every letter in order, sooner and in its name scoring higher; -1 when not all are there.
export function fileScore(path, q) {
  if (!q) return 0;
  const p = path.toLowerCase(), name = p.slice(p.lastIndexOf('/') + 1);
  if (name.includes(q)) return 1000 - name.length + (name.startsWith(q) ? 200 : 0);
  if (p.includes(q)) return 600 - p.length;
  let i = 0, score = 300;
  for (const ch of q) { const at = p.indexOf(ch, i); if (at < 0) return -1; score -= at - i; i = at + 1; }
  return score - p.length / 10;
}
export async function filesOf(folder, q = '') {
  const root = await repoRoot(folder);
  if (!root) return [];
  if (filesCache?.root !== root || Date.now() - filesCache.at > 20_000) {
    const r = await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
    filesCache = { root, at: Date.now(), list: r.out.split('\0').filter(Boolean).slice(0, 50_000) };
  }
  const want = String(q).toLowerCase().trim();
  // only the files under the window's folder, as paths from it (what the workbench opens)
  const rel = resolve(folder) === root ? '' : resolve(folder).slice(root.length + 1) + '/';
  return filesCache.list.filter((p) => !rel || p.startsWith(rel)).map((p) => [rel ? p.slice(rel.length) : p, 0]).map(([p]) => [p, fileScore(p, want)])
    .filter(([, s]) => s >= 0).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([p]) => p);
}

// ---- the hub's pages inside the window ----------------------------------------------------------------------------------
export const PAGES = { memory: '/memory', profiles: '/profiles', instructions: '/instructions', harness: '/harness', remote: '/remote', arena: '/arena', flow: '/flow', map: '/map', builder: '/builder', bonsai: '/bonsai', help: '/help', weights: '/weights', hub: '/?tab=docs', command: '/command' };

// One window's places. agents: () => the board's data (server.mjs knows the tabs).
export function makePlaces({ folder, agents = () => ({ tabs: [] }), env = process.env, open = (url) => execFile('open', [url], () => {}) } = {}) {
  let hub = null;
  const hubUrl = async () => {
    if (!hub) {
      const { startWeightsServer } = await import('../app/weights.mjs');
      hub = startWeightsServer({ path: modelPath(MODELS[DEFAULT_MODEL]), cwd: folder });
    }
    return hub.url.replace(/\/$/, '');
  };
  const pageUrl = async (name) => (PAGES[name] ? (await hubUrl()) + PAGES[name] : null);
  async function route(req, u) {
    try {
      const p = u.pathname;
      const body = req.method === 'POST' ? await req.json().catch(() => ({})) : null;
      if (p === '/places/agents') return json({ ...agents(), loops: loopsNow() });
      if (p === '/places/review' && u.searchParams.get('count') === '1') { const root = await repoRoot(folder); return json({ files: root ? statusCount((await git(root, ['status', '--porcelain=v1', '-z'])).out) : null }); }
      if (p === '/places/open-url') { const url = u.searchParams.get('u'); if (!shownUrls.has(url)) return json({ ok: false, why: 'Only a page the Git place showed opens from here.' }, 400); if (!env.AGENTIC_NO_OPEN) open(url); return json({ ok: true }); }
      if (p === '/places/review') return json(req.method === 'POST' ? await reviewAct(folder, body) : await reviewOf(folder));
      if (p === '/places/git') return json(req.method === 'POST' ? await gitAct(folder, body) : await gitOf(folder, { fresh: u.searchParams.get('fresh') === '1' }));
      if (p === '/places/files') return json(await filesOf(folder, u.searchParams.get('q') ?? ''));
      if (p === '/places/commands') return json(COMMANDS.filter((c) => !c.hidden).map((c) => ({ name: c.name, desc: c.desc ?? '', arg: c.arg ?? null })));
      if (p === '/places/page' || p === '/places/open') {
        const url = await pageUrl(u.searchParams.get('name'));
        if (!url) return json({ ok: false, why: 'No such page.' }, 404);
        if (p === '/places/open' && !env.AGENTIC_NO_OPEN) open(url);
        return json({ ok: true, url });
      }
      return json({ ok: false, why: 'Not here.' }, 404);
    } catch (e) { return json({ ok: false, why: e.message }, 500); }
  }
  return { route, stop() { try { hub?.stop(); } catch {} hub = null; } };
}

// Every loop on this Mac, from each window's loop file (loops.mjs writes <home>/loops/<pid>/state.json), the newest
// first; a file whose window is gone is left for the loops' own clean-up.
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export function loopsNow(home = HOME) {
  let names = [];
  try { names = readdirSync(join(home, 'loops')); } catch { return []; }
  const out = [];
  for (const name of names) {
    const pid = Number(name);
    if (!Number.isInteger(pid) || pid <= 0 || !alive(pid)) continue;
    let s = null; try { s = JSON.parse(readFileSync(join(home, 'loops', name, 'state.json'), 'utf8')); } catch { continue; }
    for (const l of s?.loops ?? []) {
      const runs = l.runs ?? [];
      out.push({ pid, id: l.id, name: l.name || 'Loop', message: String(l.message ?? '').slice(0, 200), kind: l.kind ?? null, state: l.current?.needs ? 'needs' : l.current ? 'work' : l.state === 'done' || l.doneWhy ? 'done' : l.state === 'paused' ? 'paused' : 'idle',
        runs: runs.length, startedAt: l.current?.startedAt ?? null, nextAt: l.current ? null : l.nextAt ?? null, every: l.every ?? null, spent: l.spent ?? 0, folder: l.folder ?? s.folder ?? null, model: s.model?.name ?? null, where: s.model?.where ?? null, last: runs.at(-1)?.summary ?? null, doneWhy: l.doneWhy ?? null });
    }
  }
  return out;
}
export const _test = { hunkPatch, unquote };
