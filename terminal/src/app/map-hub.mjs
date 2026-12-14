// The Map (14 Dec 2026, the owner's ask: "show me the entire project structure of the agentic coder as a flow chart …
// map it like obsidian notes", then "make it all fit on the page" and "add that as a page … name the page Map and add it
// in the code category"). The window's rail has it under Code; the hub serves it:
//   /map                         the page (map.html): Flow chart · Graph · Folders, and a note for every file
//   /map.json?of=folder|agentic  what it draws: every text file of the window's folder (or of Agentic Coder's own code),
//                                its size, the comment at its top, and which file imports which
// Nothing on it is typed in by hand but the Flow chart of Agentic Coder itself (in map.html): the files, the links and
// the counts are read each time the page opens. Any other folder gets a Flow chart drawn from its folders' imports.
// It only reads: git ls-files (else a walk of the folder, capped), and the first 256 KB of each text file.
import shell from './map.html' with { type: 'text' };
import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const tilde = (p) => String(p ?? '').replace(homedir(), '~');
// Files that are not notes: pictures, fonts, archives, binaries, lock files, models.
const SKIP = /\.(png|jpe?g|gif|webp|ico|icns|bmp|tiff?|svgz|mp[34]|mov|wav|m4a|webm|woff2?|ttf|otf|eot|zip|gz|tgz|bz2|xz|7z|tar|rar|jar|pdf|exe|dll|so|dylib|a|o|class|pyc|wasm|bin|gguf|safetensors|onnx|pt|db|sqlite3?|lock|lockb|map|DS_Store)$/i;
const CODE = /\.(mjs|cjs|js|jsx|ts|tsx|mts|cts|py|sh|zsh|bash|rs|go|rb|swift|kt|java|c|h|cc|cpp|hpp|cs|php|lua)$/i;
const JS = /\.(mjs|cjs|js|jsx|ts|tsx|mts|cts)$/i;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'target', '__pycache__', 'venv', '.venv', 'vendor', 'coverage', 'out']);
export const LIMITS = { files: 3000, walk: 6000, bytes: 256 * 1024 };

// Agentic Coder's own code: the launcher passes AGENTIC_REPO; run from the source, the folder three up from this one.
export function agenticRoot() {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const d of [process.env.AGENTIC_REPO, join(here, '..', '..', '..')]) if (d && existsSync(join(d, 'terminal', 'index.mjs')) && existsSync(join(d, 'models', 'index.mjs'))) return d;
  return null;
}

const run = (cwd, args) => { try { return execFileSync('git', ['-c', 'core.quotePath=false', '-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } }); } catch { return null; } };

// The folder's files, relative to it: git's list when it is a repo (what is committed or added), else a walk.
export function listFiles(root) {
  const out = run(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (out != null) return { git: true, files: [...new Set(out.split('\0').filter(Boolean))].filter((f) => { try { return statSync(join(root, f)).isFile(); } catch { return false; } }) };
  const files = [];
  const walk = (dir, rel, depth) => {
    if (files.length >= LIMITS.walk || depth > 8) return;
    let ents; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (files.length >= LIMITS.walk) return;
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(join(dir, e.name), r, depth + 1); else if (e.isFile()) files.push(r);
    }
  };
  walk(root, '', 0);
  return { git: false, files, capped: files.length >= LIMITS.walk };
}

function head(path) {
  let fd; try {
    fd = openSync(path, 'r'); const buf = Buffer.alloc(LIMITS.bytes); const n = readSync(fd, buf, 0, LIMITS.bytes, 0);
    const b = buf.subarray(0, n); if (b.includes(0)) return null; // binary
    return b.toString('utf8');
  } catch { return null; } finally { if (fd != null) closeSync(fd); }
}

// The comment a file starts with (after a #! line), as one line of words: what the file says it is.
export function describe(text, path) {
  if (/\.md$/i.test(path)) {
    const para = text.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith('#'));
    return para ? para.replace(/\s+/g, ' ').trim().slice(0, 360) : '';
  }
  if (!CODE.test(path)) return '';
  const out = []; let started = false;
  for (const l of text.split('\n').slice(0, 40)) {
    const s = l.trim();
    if (s.startsWith('#!') || (!started && s === '')) continue;
    const m = /^(\/\/+|#|\*|\/\*\*?|<!--|""")\s?(.*)$/.exec(s);
    if (!m || s.startsWith('#include')) break;
    const t = m[2].replace(/\*\/\s*$|-->\s*$|"""\s*$/, '').trim();
    if (t.startsWith('@')) continue;
    started = true;
    if (t) out.push(t); else if (out.length) break;
    if (out.join(' ').length > 320) break;
  }
  return out.join(' ').slice(0, 360);
}

const IMPORT_JS = /(?:import\s[^'"]*?from\s*|import\s*\(\s*|export\s[^'"]*?from\s*|require\(\s*|^import\s+)['"]([^'"]+)['"]/gm;
const IMPORT_PY = /^\s*(?:from\s+(\.*)([\w.]*)\s+import\s+([\w*, ]+)|import\s+([\w.]+))/gm;
// What a file imports: the files of the folder it names (resolved), and the packages.
export function importsOf(path, text, has) {
  const to = new Set(), pkgs = new Set();
  const dir = posix.dirname(path);
  const first = (cands) => cands.find((c) => has.has(c));
  if (JS.test(path) || /\.(html|vue|svelte)$/i.test(path)) {
    for (const m of text.matchAll(IMPORT_JS)) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        const b = posix.normalize(posix.join(dir, spec));
        const hit = first([b, ...['.mjs', '.js', '.jsx', '.ts', '.tsx', '.cjs', '.mts'].map((e) => b + e), ...['index.mjs', 'index.js', 'index.ts', 'index.tsx'].map((i) => b + '/' + i)]);
        if (hit && hit !== path) to.add(hit);
      } else if (!/^[a-z]+:\/\//i.test(spec) && JS.test(path)) pkgs.add(spec.startsWith('node:') || spec.startsWith('bun:') ? spec : spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/'));
    }
  } else if (/\.py$/i.test(path)) {
    for (const m of text.matchAll(IMPORT_PY)) {
      const dots = m[1] ?? '', mod = m[2] ?? m[4] ?? '';
      let base = dots ? dir.split('/').slice(0, Math.max(0, dir.split('/').length - (dots.length - 1))).join('/') : '';
      if (dir === '.' && dots) base = '';
      const rel = mod.replace(/\./g, '/');
      const roots = dots ? [base] : ['', dir === '.' ? '' : dir];
      let hit = null;
      for (const r of roots) {
        const b = [r, rel].filter(Boolean).join('/');
        hit = first([b + '.py', b + '/__init__.py']);
        if (!hit && m[3] && !m[3].includes('*')) for (const name of m[3].split(',').map((x) => x.trim()).filter(Boolean)) { const c = [b, name].filter(Boolean).join('/'); const h = first([c + '.py', c + '/__init__.py']); if (h) { to.add(h); hit = hit ?? h; } }
        if (hit) break;
      }
      if (hit && hit !== path) to.add(hit); else if (!hit && !dots && mod) pkgs.add(mod.split('.')[0]);
    }
  }
  return { to: [...to], pkgs: [...pkgs].sort() };
}

// A folder of task data (many folders of a few files each, e.g. a bench's 40 tasks): one note, not hundreds of dots.
function bulkFolders(files) {
  const sub = new Map(), count = new Map();
  for (const f of files) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i++) {
      const d = parts.slice(0, i).join('/');
      count.set(d, (count.get(d) ?? 0) + 1);
      if (i < parts.length - 1) { if (!sub.has(d)) sub.set(d, new Set()); sub.get(d).add(parts[i]); }
    }
  }
  const bulk = [...count].filter(([d, n]) => n >= 100 && (sub.get(d)?.size ?? 0) >= 20).map(([d]) => d).sort((a, b) => a.length - b.length);
  return bulk.filter((d, i) => !bulk.slice(0, i).some((p) => d.startsWith(p + '/')));
}

const memo = new Map();
// What the page draws, for one folder. `of`: 'folder' (the window's) or 'agentic' (Agentic Coder's own code).
export function mapData(cwd, { of = 'folder' } = {}) {
  const agentic = agenticRoot();
  const root = of === 'agentic' && agentic ? agentic : cwd;
  const sha = run(root, ['rev-parse', '--short', 'HEAD'])?.trim() || '';
  const branch = run(root, ['rev-parse', '--abbrev-ref', 'HEAD'])?.trim() || '';
  const key = root + '\0' + sha;
  const was = memo.get(key);
  if (was && Date.now() - was.at < 15_000) return was.data;
  const { git, files: all, capped } = listFiles(root);
  const pages = {}, skipped = { binary: 0, big: 0, over: 0 };
  const bulk = bulkFolders(all);
  const bulkCount = Object.fromEntries(bulk.map((d) => [d, 0]));
  let keep = [];
  for (const f of all) {
    const b = bulk.find((d) => f.startsWith(d + '/'));
    if (b) { bulkCount[b]++; continue; }
    // pages about the project (html, pdf under docs/) are counted, not drawn: they are not code and they are many
    if (/(^|\/)docs\//.test(f) && /\.(html?|pdf)$/i.test(f)) { const g = f.split('/').slice(f.split('/').indexOf('docs') + 1, -1)[0] ?? '(index)'; pages[g] = (pages[g] ?? 0) + 1; continue; }
    if (SKIP.test(f) || basename(f) === 'package-lock.json') { skipped.binary++; continue; }
    keep.push(f);
  }
  if (keep.length > LIMITS.files) { keep.sort((a, b) => Number(CODE.test(b)) - Number(CODE.test(a))); skipped.over = keep.length - LIMITS.files; keep = keep.slice(0, LIMITS.files); }
  const has = new Set(keep);
  const nodes = [], edges = [];
  for (const f of keep) {
    const text = head(join(root, f));
    if (text == null) { skipped.binary++; has.delete(f); continue; }
    const n = { id: f, lines: text.split('\n').length, desc: tilde(describe(text, f)), kind: (/\.([\w]+)$/.exec(basename(f))?.[1] ?? basename(f)).toLowerCase() };
    const { to, pkgs } = importsOf(f, text, has);
    if (pkgs.length) n.ext = pkgs;
    nodes.push(n);
    for (const t of to) edges.push([f, t]);
  }
  const ids = new Set(nodes.map((n) => n.id));
  const data = {
    of: root === agentic ? 'agentic' : 'folder', root: tilde(root), name: basename(root), agenticRoot: agentic ? tilde(agentic) : null,
    folderIsAgentic: Boolean(agentic) && cwd === agentic,
    ref: sha ? `${branch && branch !== 'HEAD' ? branch + ' ' : ''}${sha}` : '', git, capped: Boolean(capped),
    flow: ids.has('terminal/index.mjs') && ids.has('models/index.mjs') && ids.has('terminal/src/cli.jsx') ? 'agentic' : 'folders',
    total: all.length, nodes, edges: edges.filter(([a, b]) => ids.has(a) && ids.has(b)).sort(),
    bulk: bulk.map((d) => ({ id: d, count: bulkCount[d] })), docs: pages, skipped,
  };
  memo.set(key, { at: Date.now(), data });
  return data;
}

const noStore = { 'cache-control': 'no-store' };
export function mapRoute(url, cwd) {
  if (url.pathname === '/map.json') {
    try { return Response.json(mapData(cwd, { of: url.searchParams.get('of') === 'agentic' ? 'agentic' : 'folder' }), { headers: noStore }); }
    catch (e) { return Response.json({ error: String(e?.message ?? e) }, { status: 500, headers: noStore }); }
  }
  if (url.pathname === '/map') return new Response(shell, { headers: { 'content-type': 'text/html; charset=utf-8', ...noStore } });
  return null;
}
