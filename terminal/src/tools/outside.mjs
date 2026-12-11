// Two commands the app runs itself, outside the command fence, in Bypass permissions only (5 Dec 2026, the owner: "can we
// add the ability to have agentic coder push and commit and open pages and the browser? i want to add that asap"):
// - open <a page, a PDF, a picture or a web address>: the fence never starts /usr/bin/open (sandbox.mjs APP_LAUNCHERS),
//   since open also starts apps and scripts, which would run outside it. Only a file of a kind a viewer shows (PAGE_KINDS)
//   or an http(s) address is opened, one at a time, with no flags: never an app, a script or a folder.
// - git push (git -C <folder> push too): the fence keeps the Mac's keychain shut (sandbox.mjs SECRET_FILES), where git
//   keeps its GitHub sign-in, so a push stopped at "could not read Username" (5 Dec 2026). A push still asks the user first
//   (permissions.mjs); here it runs as the user's own git would, never prompting (GIT_TERMINAL_PROMPT=0). A force push, a
//   program named for the other side (--receive-pack, --exec) and git's -c settings stay out: those go in the fence.
// - git fetch, pull, ls-remote and clone (10 Dec 2026, the owner, of hearth's Gitea: "give agentic coder full access / full
//   authroity"): the same keychain, so a fetch of a private server stopped at "could not read Username" in the fence. As
//   with push, a program named for the other side (--upload-pack, -u), git's own settings (-c, --config), a template and
//   submodules stay in the fence.
// - the project's tests (bun run test, bun run check, bun test, npm test), when /permissions tests is "outside" (5 Dec 2026,
//   the owner: "i want to fix this", on about 40 tests that fail only inside the fence: a sandbox cannot start inside it,
//   Chrome needs its own, and programs cannot be listed or stopped there; picks "A and B together", "Every run, show
//   changes", "Any Bypass", "Yes, block the push", "No, all must really run"). Every run asks first (permissions.mjs), with
//   the files changed since the last commit: a test file the model wrote runs outside too.
// The command is read as plain words: anything a shell would do more with (; & | < > $ ` ( ) { } * ? ! ~user, a line break)
// leaves it to the shell, in the fence, as before. → { file, args, cwd } or null.
import { existsSync, statSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, extname } from 'node:path';

const PAGE_KINDS = new Set(['.html', '.htm', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.heic', '.md', '.txt', '.csv', '.json']);
const SHELL_MORE = /[;&|<>$`(){}*?!\n\r\\]/;
const PUSH_REFUSED = /^(?:-f|--force(?:-with-lease|-if-includes)?(?:=.*)?|--receive-pack(?:=.*)?|--exec(?:=.*)?|--mirror|--delete|-d|--prune)$/;
// git's commands that only bring work in, and what keeps one of them in the fence.
const FETCHES = new Set(['fetch', 'pull', 'ls-remote', 'clone']);
const FETCH_REFUSED = /^(?:--upload-pack(?:=.*)?|-u|--exec(?:=.*)?|-c|--config(?:=.*)?|--template(?:=.*)?|--recurse-submodules(?:=.*)?|--recursive|--separate-git-dir(?:=.*)?)$/;

// Words as a shell would split plain ones: spaces part them, '…' and "…" keep spaces in. null for anything else.
export function plainWords(command) {
  const s = String(command ?? '').trim();
  if (!s || SHELL_MORE.test(s)) return null;
  const words = [];
  let cur = null, quote = null;
  for (const c of s) {
    if (quote) { if (c === quote) quote = null; else cur += c; continue; }
    if (c === '"' || c === "'") { quote = c; cur ??= ''; continue; }
    if (c === ' ' || c === '\t') { if (cur !== null) { words.push(cur); cur = null; } continue; }
    cur = (cur ?? '') + c;
  }
  if (quote) return null;
  if (cur !== null) words.push(cur);
  return words;
}

const home = (p, h) => (p === '~' ? h : p.startsWith('~/') ? join(h, p.slice(2)) : p);

const scriptsOf = (dir) => { try { return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).scripts ?? {}; } catch { return {}; } };
// A test run of the folder's own: bun|npm run test|check …, bun test …, npm test …. → { file, args, cwd, check } or null;
// check: the full repo check (bun run check, not --fast), whose pass a push waits for (pushGate).
export function testRunOutside(command, cwd) {
  const w = Array.isArray(command) ? command : plainWords(command);
  if (!w?.length || !cwd || !['bun', 'npm'].includes(w[0])) return null;
  const scripts = scriptsOf(cwd);
  let script = null;
  if (w[1] === 'run' && ['test', 'check'].includes(w[2])) script = w[2];
  else if (w[1] === 'test') script = w[0] === 'npm' ? 'test' : 'bun test';
  if (!script || (script !== 'bun test' && !scripts[script])) return null;
  if (script === 'bun test' && !existsSync(join(cwd, 'package.json'))) return null;
  return { file: w[0], args: w.slice(1), cwd, check: script === 'check' && !w.includes('--fast'), tests: true };
}

export function outsideFence(command, { cwd, sandbox, home: h = homedir() } = {}) {
  if (!sandbox || sandbox.open !== true) return null;
  const w = plainWords(command);
  if (!w?.length) return null;
  if (sandbox.tests === true) { const t = testRunOutside(w, cwd); if (t) return t; }
  if (w[0] === 'open' && w.length === 2) {
    const target = w[1];
    if (/^https?:\/\/[^\s]+$/i.test(target)) return { file: '/usr/bin/open', args: [target], cwd };
    if (target.startsWith('-') || /^~[^/]/.test(target)) return null;
    const abs = resolve(cwd, home(target, h));
    if (!PAGE_KINDS.has(extname(abs).toLowerCase())) return null;
    try { if (!existsSync(abs) || !statSync(abs).isFile()) return null; } catch { return null; }
    return { file: '/usr/bin/open', args: [abs], cwd };
  }
  if (w[0] === 'git') {
    let rest = w.slice(1), dir = cwd;
    if (rest[0] === '-C' && rest.length > 2) { if (/^~[^/]/.test(rest[1])) return null; dir = resolve(cwd, home(rest[1], h)); rest = rest.slice(2); }
    if (FETCHES.has(rest[0])) {
      if (rest.slice(1).some((a) => FETCH_REFUSED.test(a))) return null;
      if (!isAbsolute(dir) || !existsSync(dir)) return null;
      return { file: 'git', args: rest, cwd: dir };
    }
    // a refspec with + forces it (+main, HEAD:+main), one starting with : deletes the branch on GitHub
    if (rest[0] !== 'push' || rest.slice(1).some((a) => PUSH_REFUSED.test(a) || a.startsWith('+') || a.startsWith(':') || a.includes(':+'))) return null;
    if (!isAbsolute(dir) || !existsSync(dir)) return null;
    return { file: 'git', args: rest, cwd: dir };
  }
  return null;
}

// ---- What a test run outside shows first, and the push that waits for a passed check ----
const git = (dir, ...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', timeout: 10_000 });
const TEST_FILE = /(?:^|\/)(?:tests?|__tests__|spec)\/|[._-](?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]*\.py$|_test\.(?:py|go)$/;

// The line the question shows (permissions.mjs): the test files changed since the last commit, and how many other files.
export function changesLine(cwd) {
  const r = git(cwd, 'status', '--porcelain', '--untracked-files=all');
  if (r.status !== 0) return 'It runs outside Agentic Coder\'s protected space, as your Terminal would.';
  const files = r.stdout.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^.* -> /, ''));
  const tests = files.filter((f) => TEST_FILE.test(f));
  const others = files.length - tests.length;
  const shown = tests.slice(0, 6).join(', ') + (tests.length > 6 ? ` and ${tests.length - 6} more` : '');
  return `It runs outside Agentic Coder's protected space, as your Terminal would. ${tests.length ? `Test files changed since the last commit: ${shown}.` : 'No test file changed since the last commit.'}${others ? ` ${others} other file${others === 1 ? '' : 's'} changed too.` : ''}`;
}

// The folder's repo, its commit, and whether its tracked files match it. null outside a repo.
export function headOf(dir) {
  const top = git(dir, 'rev-parse', '--show-toplevel');
  if (top.status !== 0) return null;
  const root = top.stdout.trim();
  const sha = git(root, 'rev-parse', 'HEAD').stdout.trim();
  const clean = !git(root, 'status', '--porcelain', '--untracked-files=no').stdout.trim();
  return sha ? { root, sha, clean } : null;
}

// The checks that passed, as the app saw them end (checks.json in its own folder, which no model may write:
// permissions.mjs CHECKS_RECORD, sandbox.mjs SELF_SHUT). { "<repo>": { sha, at } }
const ownHome = () => process.env.AGENTIC_HOME ?? join(homedir(), '.agentic-coder');
export const checksFile = () => join(ownHome(), 'checks.json');
const readChecks = () => { try { const d = JSON.parse(readFileSync(checksFile(), 'utf8')); return d && typeof d === 'object' ? d : {}; } catch { return {}; } };
export function recordCheck(head) {
  if (!head?.clean) return false;
  const d = readChecks();
  d[head.root] = { sha: head.sha, at: new Date().toISOString() };
  mkdirSync(ownHome(), { recursive: true });
  const tmp = `${checksFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(d, null, 2)}\n`);
  renameSync(tmp, checksFile());
  return true;
}
// A full check you ran yourself (the test record's "Repo check" line, at this commit and clean). Read only outside Bypass,
// where no command the model runs can write the record; in Bypass only checks.json counts.
const recordFile = () => process.env.AGENTIC_TEST_RECORD ?? join(ownHome(), 'tests', 'record.jsonl');
function recordedPass(sha) {
  let text = '';
  try { text = readFileSync(recordFile(), 'utf8'); } catch { return false; }
  return text.trim().split('\n').slice(-400).some((l) => { try { const r = JSON.parse(l); return r.kind === 'check' && r.name === 'Repo check' && r.result === 'pass' && /^[0-9a-f]{7,}$/.test(r.code ?? '') && sha.startsWith(r.code); } catch { return false; } });
}

// The folder a push works in: git -C <folder> push, else cwd.
export function pushDir(command, cwd, h = homedir()) {
  const w = plainWords(command);
  if (w?.[0] === 'git' && w[1] === '-C' && w[2] && !/^~[^/]/.test(w[2])) return resolve(cwd ?? '.', home(w[2], h));
  return cwd;
}
// A push from the app waits until the repo's full check passed on the commit it sends (the owner's pick "Yes, block the
// push"): only a repo whose package.json has a check script. → null (it may go), or why it waits.
export function pushGate(dir, { bypass = false } = {}) {
  if (!dir || !existsSync(dir)) return null;
  const head = headOf(dir);
  if (!head || !scriptsOf(head.root).check) return null;
  const short = head.sha.slice(0, 7);
  if (!head.clean) return `the repo has changes not committed yet, and a push waits for the full check (bun run check) to pass on the commit it sends; commit them, run bun run check, then push`;
  if (readChecks()[head.root]?.sha === head.sha) return null;
  if (!bypass && recordedPass(head.sha)) return null;
  return `a push waits for the full check to pass on the commit it sends, and it has not passed on ${short} yet: run bun run check first${bypass ? '' : ' in your Terminal'}, then push`;
}
