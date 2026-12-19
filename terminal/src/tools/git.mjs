// Git as the model calls it (the extra tool kinds, tools-defs.mjs GIT): status, diff, log,
// blame, a structured commit, branches, stashes, a revert and worktrees — the commands the
// agent would otherwise type into Bash, with their output kept to what fits a result.
//
// Everything runs through `git` in the project folder (never a shell of its own, so there is
// nothing to quote wrong). Reads never change the repo; the writes (commit, branch, stash,
// revert, worktree) ask as permissions.mjs says for them, a commit always.
import { spawnSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { projectPath } from './fileops.mjs';

export const GIT = new Set(['GitStatus', 'GitDiff', 'GitLog', 'GitBlame', 'GitCommit', 'GitBranch', 'GitStash', 'GitRevert', 'GitWorktree']);
export const GIT_READS = new Set(['GitStatus', 'GitDiff', 'GitLog', 'GitBlame']);
export const GIT_WRITES = new Set(['GitCommit', 'GitBranch', 'GitStash', 'GitRevert', 'GitWorktree']);

const RUN_MS = 30_000;
const WRITE_MS = 120_000;
const OUT_LINES = 300;

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const cap = (text, max = OUT_LINES) => {
  const lines = String(text ?? '').replace(/\n$/, '').split('\n');
  return lines.length > max ? [...lines.slice(0, max), `… and ${lines.length - max} more lines`] : lines;
};

// One git call in cwd: { code, out, err } (out is stdout, err stderr).
function git(args, cwd, { timeoutMs = RUN_MS } = {}) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) return { code: 1, out: '', err: String(r.error.message ?? r.error) };
  return { code: r.status ?? 1, out: String(r.stdout ?? ''), err: String(r.stderr ?? '') };
}

const inRepo = (cwd) => git(['rev-parse', '--is-inside-work-tree'], cwd).code === 0;

// A path argument stays inside the repo (as projectPath holds the project folder).
function repoPath(cwd, given, { may = 'both' } = {}) {
  const t = String(given ?? '').trim();
  if (!t) return { ok: true, rel: null };
  if (t.startsWith('~')) return { error: `Use a path inside the project, not ${t}.` };
  const abs = resolve(cwd, t);
  const r = relative(resolve(cwd), abs);
  if (r.startsWith('..') || r.startsWith('/')) return { error: `${t} is outside the project folder.` };
  return { ok: true, rel: r, abs };
}

function gitStatus(args, cwd) {
  const r = git(['-c', 'color.status=false', 'status', '--short', '--branch'], cwd);
  if (r.code !== 0) return answer(r, { what: 'git status' });
  const lines = r.out.trim().split('\n');
  const branch = lines.shift() ?? '';
  const changes = lines.filter((l) => l.trim());
  const untracked = changes.filter((l) => l.startsWith('??')).length;
  const modified = changes.length - untracked;
  const head = `${branch}${changes.length ? ` — ${modified} change${modified === 1 ? '' : 's'}${untracked ? `, ${untracked} untracked` : ''}` : ' — nothing to commit, the working tree is clean'}`;
  return { text: `${head}\n${changes.length ? cap(changes).join('\n') : ''}`.trim() };
}

function gitDiff(args, cwd) {
  const a = ['-c', 'color.diff=false', 'diff'];
  if (args.staged === true) a.push('--cached');
  if (args.stat === true) a.push('--stat');
  const p = repoPath(cwd, args.path);
  if (p.error) return { text: p.error, error: true };
  if (p.rel) a.push('--', p.rel);
  const r = git(a, cwd);
  if (r.code !== 0) return answer(r, { what: 'git diff' });
  return { text: r.out.trim() ? cap(r.out).join('\n') : `No differences${args.staged ? ' in the index' : ''}${p.rel ? ` in ${args.path}` : ''}.` };
}

function gitLog(args, cwd) {
  const n = Math.max(1, Math.min(100, Number(args.n) || 10));
  const a = ['log', '--pretty=format:%h %ad %s', '--date=short', '-n', String(n)];
  const p = repoPath(cwd, args.path);
  if (p.error) return { text: p.error, error: true };
  if (p.rel) a.push('--', p.rel);
  const r = git(a, cwd);
  // A repo with no commits: git log ends 128 ("does not have any commits yet"), which is an answer, not a failure.
  if (/does not have any commits|has no commits/i.test(r.err)) return { text: 'No commits yet.' };
  if (r.code !== 0) return answer(r, { what: 'git log' });
  return { text: r.out.trim() ? cap(r.out).join('\n') : 'No commits yet.' };
}

function gitBlame(args, cwd) {
  const p = repoPath(cwd, args.path);
  if (p.error) return { text: p.error, error: true };
  if (!p.rel) return { text: 'GitBlame needs "path": the file to blame.', error: true };
  const a = ['blame', '--date=short'];
  const from = Number(args.lineStart);
  const to = Number(args.lineEnd);
  if (Number.isInteger(from) && from > 0) a.push('-L', `${from},${Number.isInteger(to) && to >= from ? to : from}`);
  a.push('--', p.rel);
  const r = git(a, cwd);
  if (r.code !== 0) return answer(r, { what: `git blame ${args.path}` });
  return { text: cap(r.out).join('\n') };
}

function gitCommit(args, cwd) {
  const message = String(args.message ?? '').trim();
  if (!message) return { text: 'GitCommit needs "message": the commit message.', error: true };
  if (Array.isArray(args.files) && args.files.length) {
    for (const f of args.files) {
      const p = repoPath(cwd, f);
      if (p.error) return { text: p.error, error: true };
    }
    const add = git(['add', '--', ...args.files.map(String)], cwd, { timeoutMs: WRITE_MS });
    if (add.code !== 0) return answer(add, { what: 'git add' });
  } else if (args.all === true) {
    const add = git(['add', '-A'], cwd, { timeoutMs: WRITE_MS });
    if (add.code !== 0) return answer(add, { what: 'git add -A' });
  }
  const a = ['-c', 'color.ui=false', 'commit', '-m', message];
  if (args.allowEmpty === true) a.push('--allow-empty');
  const r = git(a, cwd, { timeoutMs: WRITE_MS });
  if (r.code !== 0) return answer(r, { what: 'git commit' });
  const head = git(['log', '--oneline', '-n', '1'], cwd);
  return { text: `Committed. ${r.out.trim().split('\n')[0] || ''}${head.out.trim() ? `\nNow at: ${head.out.trim()}` : ''}` };
}

function gitBranch(args, cwd) {
  const action = ['list', 'create', 'switch', 'delete'].includes(String(args.action ?? 'list')) ? String(args.action ?? 'list') : 'list';
  const name = String(args.name ?? '').trim();
  if (action === 'list') {
    const r = git(['branch', '-a', '-v'], cwd);
    return answer(r, { what: 'branches', empty: 'no branches yet' });
  }
  if (!name) return { text: `GitBranch ${action} needs "name": the branch.`, error: true };
  if (/[\s~^:?*[\\]/.test(name)) return { text: `That is not a valid branch name (${name}).`, error: true };
  if (action === 'create') {
    const a = ['branch', name];
    if (args.base) a.push(String(args.base));
    const r = git(a, cwd, { timeoutMs: WRITE_MS });
    if (r.code !== 0) return answer(r, { what: `git branch ${name}` });
    return { text: `Made branch ${name}${args.base ? ` from ${args.base}` : ''}.` };
  }
  if (action === 'switch') {
    let r = git(['switch', name], cwd, { timeoutMs: WRITE_MS });
    if (r.code !== 0 && args.create === true) r = git(['switch', '-c', name], cwd, { timeoutMs: WRITE_MS });
    if (r.code !== 0) return answer(r, { what: `git switch ${name}` });
    return { text: `Switched to ${name}.` };
  }
  const r = git(['branch', args.force === true ? '-D' : '-d', name], cwd, { timeoutMs: WRITE_MS });
  if (r.code !== 0) return answer(r, { what: `git branch -d ${name}` });
  return { text: `Deleted branch ${name}.` };
}

const answer = (r, { what, empty = '(nothing)' } = {}) => {
  const out = `${r.out}`.trim();
  if (r.code !== 0) return { text: `${what} failed (exit code ${r.code}):\n${(r.err || out || '(no output)').trim()}`, error: true };
  if (!out) return { text: `${what}: ${empty}` };
  return { text: `${what}:\n${cap(out).join('\n')}` };
};
function gitStash(args, cwd) {
  const action = ['list', 'save', 'pop', 'drop'].includes(String(args.action ?? 'list')) ? String(args.action ?? 'list') : 'list';
  if (action === 'list') {
    const r = git(['stash', 'list'], cwd);
    return answer(r, { what: 'stashes', empty: 'no stashes' });
  }
  if (action === 'save') {
    const a = ['-c', 'color.ui=false', 'stash', 'push'];
    if (args.all === true) a.push('--include-untracked');
    const message = String(args.message ?? '').trim();
    if (message) a.push('-m', message);
    const r = git(a, cwd, { timeoutMs: WRITE_MS });
    if (r.code !== 0) return answer(r, { what: 'git stash push' });
    return { text: `${r.out.trim() || 'Nothing to stash: the working tree was clean.'}` };
  }
  if (action === 'pop') {
    const r = git(['stash', 'pop'], cwd, { timeoutMs: WRITE_MS });
    if (r.code !== 0) return answer(r, { what: 'git stash pop' });
    return { text: `Popped the stash:\n${cap(r.out).join('\n')}` };
  }
  const r = git(['stash', 'drop'], cwd, { timeoutMs: WRITE_MS });
  if (r.code !== 0) return answer(r, { what: 'git stash drop' });
  return { text: `Dropped ${r.out.trim() || 'the newest stash'}.` };
}

function gitRevert(args, cwd) {
  const ref = String(args.ref ?? '').trim();
  if (!ref) return { text: 'GitRevert needs "ref": the commit to revert (its hash).', error: true };
  if (!/^[\w./^-]{1,100}$/.test(ref)) return { text: `That is not a commit ref (${ref}).`, error: true };
  const r = git(['-c', 'color.ui=false', 'revert', '--no-edit', ref], cwd, { timeoutMs: WRITE_MS });
  if (r.code !== 0) return answer(r, { what: `git revert ${ref}` });
  return { text: `Reverted ${ref} with a new commit:\n${cap(r.out).join('\n')}` };
}

function gitWorktree(args, cwd) {
  const action = ['list', 'add', 'remove'].includes(String(args.action ?? 'list')) ? String(args.action ?? 'list') : 'list';
  if (action === 'list') {
    const r = git(['worktree', 'list'], cwd);
    return answer(r, { what: 'worktrees' });
  }
  const p = repoPath(cwd, args.path);
  if (p.error) return { text: p.error, error: true };
  if (!p.rel) return { text: `GitWorktree ${action} needs "path": where the worktree goes, inside the project.`, error: true };
  if (action === 'add') {
    const branch = String(args.branch ?? '').trim();
    const a = ['worktree', 'add'];
    if (branch) { a.push('-b', branch, p.rel); } else a.push(p.rel);
    const r = git(a, cwd, { timeoutMs: WRITE_MS });
    if (r.code !== 0) return answer(r, { what: `git worktree add ${args.path}` });
    return { text: `Added a worktree at ${p.rel}${branch ? ` on ${branch}` : ''}.` };
  }
  const r = git(['worktree', 'remove', ...(args.force === true ? ['--force'] : []), p.rel], cwd, { timeoutMs: WRITE_MS });
  if (r.code !== 0) return answer(r, { what: `git worktree remove ${args.path}` });
  return { text: `Removed the worktree at ${p.rel}.` };
}

// One call of the git tools: { text, error? } (as the Database tool answers).
export function gitTool(name, args = {}, { cwd } = {}) {
  if (!inRepo(cwd)) return { text: `${cwd} is not a git repository (or a folder inside one), so there is no git history to work with.`, error: true };
  try {
    switch (name) {
      case 'GitStatus': return gitStatus(args, cwd);
      case 'GitDiff': return gitDiff(args, cwd);
      case 'GitLog': return gitLog(args, cwd);
      case 'GitBlame': return gitBlame(args, cwd);
      case 'GitCommit': return gitCommit(args, cwd);
      case 'GitBranch': return gitBranch(args, cwd);
      case 'GitStash': return gitStash(args, cwd);
      case 'GitRevert': return gitRevert(args, cwd);
      case 'GitWorktree': return gitWorktree(args, cwd);
      default: return { text: `Unknown git tool ${name}.`, error: true };
    }
  } catch (e) {
    return { text: `${name} failed: ${e.message}`, error: true };
  }
}