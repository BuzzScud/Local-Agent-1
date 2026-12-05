// Two commands the app runs itself, outside the command fence, in Bypass permissions only (5 Dec 2026, the owner: "can we
// add the ability to have agentic coder push and commit and open pages and the browser? i want to add that asap"):
// - open <a page, a PDF, a picture or a web address>: the fence never starts /usr/bin/open (sandbox.mjs APP_LAUNCHERS),
//   since open also starts apps and scripts, which would run outside it. Only a file of a kind a viewer shows (PAGE_KINDS)
//   or an http(s) address is opened, one at a time, with no flags: never an app, a script or a folder.
// - git push (git -C <folder> push too): the fence keeps the Mac's keychain shut (sandbox.mjs SECRET_FILES), where git
//   keeps its GitHub sign-in, so a push stopped at "could not read Username" (5 Dec 2026). A push still asks the user first
//   (permissions.mjs); here it runs as the user's own git would, never prompting (GIT_TERMINAL_PROMPT=0). A force push, a
//   program named for the other side (--receive-pack, --exec) and git's -c settings stay out: those go in the fence.
// The command is read as plain words: anything a shell would do more with (; & | < > $ ` ( ) { } * ? ! ~user, a line break)
// leaves it to the shell, in the fence, as before. → { file, args, cwd } or null.
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, extname } from 'node:path';

export const PAGE_KINDS = new Set(['.html', '.htm', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.heic', '.md', '.txt', '.csv', '.json']);
const SHELL_MORE = /[;&|<>$`(){}*?!\n\r\\]/;
const PUSH_REFUSED = /^(?:-f|--force(?:-with-lease|-if-includes)?(?:=.*)?|--receive-pack(?:=.*)?|--exec(?:=.*)?|--mirror|--delete|-d|--prune)$/;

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

export function outsideFence(command, { cwd, sandbox, home: h = homedir() } = {}) {
  if (!sandbox || sandbox.open !== true) return null;
  const w = plainWords(command);
  if (!w?.length) return null;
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
    // a refspec with + forces it (+main, HEAD:+main), one starting with : deletes the branch on GitHub
    if (rest[0] !== 'push' || rest.slice(1).some((a) => PUSH_REFUSED.test(a) || a.startsWith('+') || a.startsWith(':') || a.includes(':+'))) return null;
    if (!isAbsolute(dir) || !existsSync(dir)) return null;
    return { file: 'git', args: rest, cwd: dir };
  }
  return null;
}
