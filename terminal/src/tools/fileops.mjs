// File operations beyond Read, List and Edit (the extra tool kinds, tools-defs.mjs FILEOPS):
// copying, moving, deleting and making files and folders, what a file is, finding files by
// name, diffing two files, applying a patch, the end of a log, and a tree of the folder.
//
// Every path stays inside the project folder, as Read and Edit hold them (projectPath below);
// a change asks as permissions.mjs says for it (DeleteFile always asks, the rest as Edit
// edits do). The tools run through node:fs and `diff`/`patch`, never a shell of their own.
import { copyFileSync, renameSync, rmSync, mkdirSync, statSync, lstatSync, readdirSync, readFileSync, existsSync, openSync, readSync, closeSync, writeFileSync, unlinkSync, readlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

export const FILEOPS = new Set(['CopyFile', 'MoveFile', 'DeleteFile', 'MakeDir', 'StatFile', 'FindFile', 'DiffFiles', 'ApplyPatch', 'TailFile', 'FileTree']);
// The ones that change the folder (permissions.mjs judges them as Edit edits do; DeleteFile always asks).
export const FILEOPS_CHANGERS = new Set(['CopyFile', 'MoveFile', 'DeleteFile', 'MakeDir', 'ApplyPatch']);

const MAX_ENTRIES = 400; // what a listing or a tree shows at most
const TAIL_CHUNK = 2_000_000; // the last 2 MB of a big file are enough for a tail
const WALK_SKIP = new Set(['node_modules', '.git', '.svn', '.hg']);

// A path inside the project folder, as Read and Edit hold it: { abs, rel } or { error }.
export function projectPath(cwd, given) {
  const t = String(given ?? '').trim();
  if (!t) return { error: 'A path is needed.' };
  if (t.startsWith('~')) return { error: `Use a path inside the project folder, not ${t}.` };
  const abs = resolve(cwd, t);
  const r = relative(resolve(cwd), abs);
  if (r.startsWith('..') || r.startsWith('/')) return { error: `${t} is outside the project folder; these tools work inside it.` };
  return { abs, rel: r || '.' };
}

const human = (n) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
const cap = (lines, max = 200) => (lines.length > max ? [...lines.slice(0, max), `… and ${lines.length - max} more lines`] : lines);
function copyFile(args, cwd) {
  const from = projectPath(cwd, args.from); if (from.error) return { text: from.error, error: true };
  const to = projectPath(cwd, args.to); if (to.error) return { text: to.error, error: true };
  if (!existsSync(from.abs)) return { text: `There is no ${args.from}.`, error: true };
  if (lstatSync(from.abs).isDirectory()) return { text: `${args.from} is a folder; CopyFile copies one file at a time.`, error: true };
  if (existsSync(to.abs) && args.overwrite !== true) return { text: `${args.to} is already there. Pass overwrite: true to replace it.`, error: true };
  mkdirSync(dirname(to.abs), { recursive: true });
  copyFileSync(from.abs, to.abs);
  return { text: `Copied ${from.rel} to ${to.rel} (${human(statSync(to.abs).size)}).` };
}

function moveFile(args, cwd) {
  const from = projectPath(cwd, args.from); if (from.error) return { text: from.error, error: true };
  const to = projectPath(cwd, args.to); if (to.error) return { text: to.error, error: true };
  if (!existsSync(from.abs)) return { text: `There is no ${args.from}.`, error: true };
  if (gitGuard(from.rel) || gitGuard(to.rel)) return { text: 'Refusing to move a file inside .git.', error: true };
  if (existsSync(to.abs) && args.overwrite !== true) return { text: `${args.to} is already there. Pass overwrite: true to replace it.`, error: true };
  mkdirSync(dirname(to.abs), { recursive: true });
  try { renameSync(from.abs, to.abs); } catch (e) {
    // Across devices a rename fails; copy then remove is the same move.
    if (!['EXDEV', 'EPERM'].includes(e.code)) return { text: `Could not move ${args.from}: ${e.message}`, error: true };
    copyFileSync(from.abs, to.abs); rmSync(from.abs);
  }
  return { text: `Moved ${from.rel} to ${to.rel}.` };
}

function deleteFile(args, cwd) {
  const p = projectPath(cwd, args.path); if (p.error) return { text: p.error, error: true };
  if (p.rel === '.' || p.rel === '') return { text: 'Refusing to delete the project folder itself.', error: true };
  if (gitGuard(p.rel)) return { text: 'Refusing to delete anything inside .git.', error: true };
  if (!existsSync(p.abs)) return { text: `There is no ${args.path}.`, error: true };
  const isDir = statSync(p.abs).isDirectory();
  if (isDir && args.recursive !== true) return { text: `${args.path} is a folder. Pass recursive: true to delete it and everything in it (it always asks).`, error: true };
  rmSync(p.abs, { recursive: isDir, force: !isDir });
  return { text: `Deleted ${p.rel}${isDir ? ' and everything in it' : ''}.` };
}

function makeDir(args, cwd) {
  const p = projectPath(cwd, args.path); if (p.error) return { text: p.error, error: true };
  if (existsSync(p.abs)) return statSync(p.abs).isDirectory() ? { text: `${p.rel} is already a folder.` } : { text: `${args.path} is a file, not a folder.`, error: true };
  mkdirSync(p.abs, { recursive: true });
  return { text: `Made ${p.rel}.` };
}

function statFile(args, cwd) {
  const p = projectPath(cwd, args.path); if (p.error) return { text: p.error, error: true };
  if (!existsSync(p.abs)) return { text: `There is no ${args.path}.`, error: true };
  const s = lstatSync(p.abs);
  const kind = s.isSymbolicLink() ? `a link to ${readlinkSync(p.abs)}` : s.isDirectory() ? 'a folder' : s.isFile() ? 'a file' : 'something else';
  const lines = [`${p.rel} is ${kind}.`, `size: ${human(s.size)} (${s.size} bytes)`, `modified: ${s.mtime.toISOString()}`, `permissions: ${(s.mode & 0o777).toString(8)}`];
  if (s.isFile() && s.size <= 1_000_000) {
    const text = readFileSync(p.abs);
    if (!text.includes(0)) lines.push(`${text.toString('utf8').split('\n').length} lines`);
  }
  return { text: lines.join('\n') };
}
const gitGuard = (rel) => rel.split('/')[0] === '.git' || rel.includes('/.git/');
// A glob to a regex: ** crosses folders, * stays inside one, ? is one character.
// split with a capture group keeps the separators, so each becomes its own regex part.
const globTo = (g) => new RegExp(`^${g.split(/(\*\*|\*|\?)/g).map((s) => (s === '**' ? '.*' : s === '*' ? '[^/]*' : s === '?' ? '[^/]' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`);
function findFile(args, cwd) {
  const from = projectPath(cwd, args.path ?? '.'); if (from.error) return { text: from.error, error: true };
  if (!existsSync(from.abs)) return { text: `There is no ${args.path ?? '.'}.`, error: true };
  const pattern = String(args.pattern ?? '').trim();
  if (!pattern) return { text: 'FindFile needs "pattern": a name, a part of a name, or a glob such as "**/*.test.mjs".', error: true };
  const re = /[*?]/.test(pattern) ? globTo(pattern) : null;
  const needle = pattern.toLowerCase();
  const type = ['file', 'dir'].includes(String(args.type ?? '')) ? String(args.type) : null;
  const found = [];
  let walked = 0;
  const walk = (dir, depth) => {
    if (depth > 8 || found.length >= MAX_ENTRIES || walked > 20_000) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (WALK_SKIP.has(e.name)) continue;
      const abs = join(dir, e.name);
      const rel = relative(cwd, abs);
      walked += 1;
      const isDir = e.isDirectory();
      const hit = re ? re.test(rel) : e.name.toLowerCase().includes(needle) || rel.toLowerCase().includes(needle);
      if (hit && (!type || (type === 'file' ? !isDir : isDir))) found.push(`${rel}${isDir ? '/' : ''}`);
      if (isDir) walk(abs, depth + 1);
      if (found.length >= MAX_ENTRIES || walked > 20_000) return;
    }
  };
  walk(from.abs, 0);
  if (!found.length) return { text: `Nothing matches "${pattern}"${args.path ? ` in ${args.path}` : ''}. Try a part of the name, or a glob such as "**/*.test.mjs".` };
  const more = found.length >= MAX_ENTRIES ? `\n(at most ${MAX_ENTRIES} are shown; narrow the pattern)` : '';
  return { text: `${found.length} match${found.length === 1 ? '' : 'es'} for "${pattern}":\n${found.join('\n')}${more}` };
}

function diffFiles(args, cwd) {
  const a = projectPath(cwd, args.a); if (a.error) return { text: a.error, error: true };
  const b = projectPath(cwd, args.b); if (b.error) return { text: b.error, error: true };
  if (!existsSync(a.abs)) return { text: `There is no ${args.a}.`, error: true };
  if (!existsSync(b.abs)) return { text: `There is no ${args.b}.`, error: true };
  const ctx = Math.max(0, Math.min(20, Number(args.context) || 3));
  // macOS's diff (BSD) takes the context with -U; GNU diff takes --context=N. Try -U first; a
  // usage error (exit 2) falls back to plain -u, whose default context is 3 as well.
  let r = spawnSync('diff', ['-u', `-U${ctx}`, a.abs, b.abs], { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
  if (r.status === 2) r = spawnSync('diff', ['-u', a.abs, b.abs], { encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
  if (r.error || r.status === null) return { text: `Could not diff them: ${r.error?.message ?? 'the diff command did not finish'}.`, error: true };
  if (r.status === 0) return { text: `${a.rel} and ${b.rel} are identical.` };
  if (r.status === 2) return { text: `Could not diff them: ${(r.stderr || '').trim() || `exit code ${r.status}`}`, error: true };
  return { text: `${a.rel} and ${b.rel} differ:\n${cap(String(r.stdout ?? '').split('\n')).join('\n')}` };
}
function applyPatch(args, cwd) {
  const patch = String(args.patch ?? '');
  if (!patch.trim()) return { text: 'ApplyPatch needs "patch": a unified diff (as diff -u makes), with a/ and b/ paths for -p1.', error: true };
  const stripArg = Number(args.strip);
  const strip = Number.isFinite(stripArg) ? Math.max(0, Math.min(4, stripArg)) : 1; // strip: 0 is -p0, a real ask
  const file = join(tmpdir(), `agentic-patch-${Date.now()}.diff`);
  writeFileSync(file, patch.endsWith('\n') ? patch : `${patch}\n`);
  try {
    const r = spawnSync('patch', ['-p', String(strip), '-i', file, ...(args.check === true ? ['--dry-run'] : [])], { cwd, encoding: 'utf8', timeout: 60_000, maxBuffer: 8 * 1024 * 1024 });
    const out = cap(String(r.stdout ?? '').split('\n').concat(String(r.stderr ?? '').split('\n').filter(Boolean))).join('\n').trim();
    if (r.status !== 0) return { text: `${args.check === true ? 'The patch does not apply' : 'The patch failed'} (exit code ${r.status}):\n${out || '(no output)'}`, error: true };
    return { text: `${args.check === true ? 'The patch applies cleanly (checked; nothing was changed).' : 'The patch was applied.'}\n${out}`.trim() };
  } finally { try { unlinkSync(file); } catch {} }
}

function tailFile(args, cwd) {
  const p = projectPath(cwd, args.path); if (p.error) return { text: p.error, error: true };
  if (!existsSync(p.abs) || !statSync(p.abs).isFile()) return { text: `There is no file ${args.path}.`, error: true };
  const want = Math.max(1, Math.min(500, Number(args.lines) || 20));
  const size = statSync(p.abs).size;
  let text;
  if (size <= TAIL_CHUNK) text = readFileSync(p.abs, 'utf8');
  else {
    const fd = openSync(p.abs, 'r');
    const buf = Buffer.alloc(TAIL_CHUNK);
    try { readSync(fd, buf, 0, TAIL_CHUNK, size - TAIL_CHUNK); } finally { closeSync(fd); }
    text = buf.toString('utf8');
  }
  const lines = text.replace(/\n$/, '').split('\n');
  const find = typeof args.find === 'string' ? args.find.trim().toLowerCase() : '';
  if (find) {
    const hits = lines.map((l, i) => [i, l]).filter(([, l]) => l.toLowerCase().includes(find));
    if (!hits.length) return { text: `"${args.find}" does not appear in ${args.path}.` };
    const shown = hits.slice(-100);
    return { text: `"${args.find}" is on ${hits.length} line${hits.length === 1 ? '' : 's'} of ${args.path} (the last ${shown.length}):\n${shown.map(([i, l]) => `${i + 1}\t${l}`).join('\n')}` };
  }
  const tail = lines.slice(-want);
  const from = lines.length - tail.length + 1;
  return { text: `${p.rel} (${lines.length} lines), the last ${tail.length}:\n${tail.map((l, k) => `${from + k}\t${l}`).join('\n')}${size > TAIL_CHUNK ? '\n(only the last 2 MB were read)' : ''}` };
}

function fileTree(args, cwd) {
  const from = projectPath(cwd, args.path ?? '.'); if (from.error) return { text: from.error, error: true };
  if (!existsSync(from.abs)) return { text: `There is no ${args.path ?? '.'}.`, error: true };
  const depth = Math.max(1, Math.min(6, Number(args.depth) || 3));
  const lines = [];
  let count = 0;
  let cut = false;
  const walk = (dir, level, prefix) => {
    if (cut) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1)); } catch { return; }
    const keep = entries.filter((e) => !WALK_SKIP.has(e.name));
    for (const [i, e] of keep.entries()) {
      if (count >= MAX_ENTRIES) { cut = true; return; }
      const last = i === keep.length - 1;
      lines.push(`${prefix}${last ? '└─ ' : '├─ '}${e.name}${e.isDirectory() ? '/' : ''}`);
      count += 1;
      if (e.isDirectory() && level + 1 < depth) walk(join(dir, e.name), level + 1, `${prefix}${last ? '   ' : '│  '}`);
      else if (e.isDirectory()) { lines.push(`${prefix}${last ? '   ' : '│  '}… (deeper)`); count += 1; }
    }
  };
  walk(from.abs, 0, '');
  if (!lines.length) return { text: `${args.path ?? '.'} is empty (or holds only what is skipped: ${[...WALK_SKIP].join(', ')}).` };
  return { text: `${args.path ?? '.'}, ${depth} deep${cut ? ` (at most ${MAX_ENTRIES} entries are shown)` : ''}:\n${lines.join('\n')}` };
}

// One call of the file-operation tools: { text, error? } (as the Database tool answers).
export function fileopsTool(name, args = {}, { cwd } = {}) {
  try {
    switch (name) {
      case 'CopyFile': return copyFile(args, cwd);
      case 'MoveFile': return moveFile(args, cwd);
      case 'DeleteFile': return deleteFile(args, cwd);
      case 'MakeDir': return makeDir(args, cwd);
      case 'StatFile': return statFile(args, cwd);
      case 'FindFile': return findFile(args, cwd);
      case 'DiffFiles': return diffFiles(args, cwd);
      case 'ApplyPatch': return applyPatch(args, cwd);
      case 'TailFile': return tailFile(args, cwd);
      case 'FileTree': return fileTree(args, cwd);
      default: return { text: `Unknown file operation ${name}.`, error: true };
    }
  } catch (e) {
    return { text: `${name} failed: ${e.message}`, error: true };
  }
}
