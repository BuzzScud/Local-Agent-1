// The rules files' @imports, read as Claude Code reads them (10 Dec 2026, the owner: "ensure it reads it all like claude
// code, at the start of a message, for its instructions and everything else it needs to complete the task"; their pick
// "Headings + matching parts"). Claude Code reads a CLAUDE.md's `@path` lines as part of it, five deep. This repo's
// CLAUDE.md is `@AGENTS.md` + `@AGENTS-DETAILS.md`, and Agentic Coder had read neither import: AGENTS-DETAILS.md, the
// background to every feature, never reached it. That file is 275 KB, about 69k tokens: more than hearth's whole 64k
// window. So an import that fits the rules room comes whole, as Claude Code gives it; one that does not comes as its map
// (its headings, mapOf) with the rules, and its parts that share the most words with each request come with that
// request (sectionsFor, through agent-memory.mjs rememberRules), whole, as the saved facts do.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { wordsOf } from './recall.mjs';

export const IMPORT_DEPTH = 5; // as Claude Code: an import's own imports, five deep at most
const IMPORT_MAX = 2 * 1024 * 1024; // a file bigger than this is not a rules file
const CODE_FENCE = /^\s*(```|~~~)/;

// The paths a rules file imports: `@path` at a line's start or after a space, outside code blocks and `code`, naming a
// file (with a dot or a slash in it: "@someone" is a name, not a file). → the paths as written.
export function importsOf(text) {
  const out = [];
  let fence = false;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (CODE_FENCE.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const plain = line.replace(/`[^`]*`/g, ' ');
    for (const m of plain.matchAll(/(?:^|\s)@((?:~\/|\.{1,2}\/|\/)?[\w.\-/~]+)/g)) {
      const p = m[1].replace(/[.,;:)]+$/, '');
      if (/[./]/.test(p) && !out.includes(p)) out.push(p);
    }
  }
  return out;
}

// Where an import points, from the file that names it (~ is the home folder).
export function importPath(p, fromDir, home = homedir()) {
  if (p === '~' || p.startsWith('~/')) return join(home, p.slice(2));
  return isAbsolute(p) ? p : resolve(fromDir, p);
}

// Every file a rules file brings in, in order, five deep, each once (already: paths read before, the importer among them).
// → [{ path, text, by }] (by: the file that imported it).
export function importedFiles(path, text, { home = homedir(), already = new Set(), depth = 0 } = {}) {
  const out = [];
  if (depth >= IMPORT_DEPTH) return out;
  already.add(path);
  for (const p of importsOf(text)) {
    const at = importPath(p, dirname(path), home);
    if (already.has(at)) continue;
    let body;
    try { if (!existsSync(at) || !statSync(at).isFile() || statSync(at).size > IMPORT_MAX) continue; body = readFileSync(at, 'utf8').trim(); } catch { continue; }
    already.add(at);
    if (!body) continue;
    // A map that stands for a bigger file (rulesMap: its first line names it): Claude Code reads the map whole, and this
    // app reads the file it maps as before (its map with the rules, its matching parts with each request).
    const of = MAP_MARK.exec(body)?.[1];
    if (of) {
      const src = importPath(of, dirname(at), home);
      try { if (!already.has(src) && statSync(src).isFile() && statSync(src).size <= IMPORT_MAX) { already.add(src); out.push({ path: src, text: readFileSync(src, 'utf8').trim(), by: path }); } } catch { /* the map alone, as written */ }
      continue;
    }
    out.push({ path: at, text: body, by: path });
    out.push(...importedFiles(at, body, { home, already, depth: depth + 1 }));
  }
  return out;
}

// The first line of a map made by rulesMap: `<!-- map of AGENTS-DETAILS.md … -->`.
export const MAP_MARK = /^<!-- map of ([^\s:]+)/;

// A map of a big rules file for Claude Code (bun run rules-map): its ## and ### headings with their size, so a CLAUDE.md
// can import the map instead of the whole file (AGENTS-DETAILS.md is ~300 KB, about 80k tokens read before every
// session's first word). Claude Code opens the part it needs; this app follows the map to the file (importedFiles).
export function rulesMap(name, text) {
  const hs = headingsOf(text).filter((h) => h.level >= 2 && h.level <= 3);
  const lines = hs.map((h) => `${h.level === 2 ? '- ' : '  - '}${h.title} (${Math.max(1, Math.round(h.chars / 1000))}k)`);
  return `<!-- map of ${name}: made by bun run rules-map; terminal/test/rules-map.test.mjs keeps it in step -->
# ${name}, by section

${name} holds how each part of the app works and why (${Math.round(text.length / 1000)}k characters). It is not read
whole at the start. Before you change one of the parts below, open its section in ${name} (search for the heading)
and read it; AGENTS.md says which parts need that.

${lines.join('\n')}
`;
}

// A big file as a map: its ## and ### headings (outside code), a line each, with the size of what is under each.
export function headingsOf(text) {
  const out = [];
  let fence = false;
  let cur = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (CODE_FENCE.test(line)) fence = !fence;
    const m = !fence && /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) { cur = { level: m[1].length, title: m[2], chars: 0 }; out.push(cur); continue; }
    if (cur) cur.chars += line.length + 1;
  }
  return out;
}
export function mapOf(name, text) {
  const hs = headingsOf(text).filter((h) => h.level <= 2);
  const lines = hs.map((h) => `- ${h.title} (${Math.max(1, Math.round(h.chars / 1000))}k)`);
  return `Too long to read whole here (${Math.round(text.length / 1000)}k characters). Its sections are below. The parts of it that fit a request come with that request; open any other part with Read ${name} (search for its heading first).\n${lines.join('\n')}`;
}

// The parts of a big file: each bullet paragraph (a "- " line and the lines under it) or plain paragraph, with the
// heading it sits under. Cached by the file's text.
const partsCache = new Map();
export function partsOf(text) {
  if (partsCache.has(text)) return partsCache.get(text);
  const out = [];
  let heading = '';
  let fence = false;
  let cur = [];
  const flush = () => {
    const t = cur.join('\n').trim();
    if (t) {
      const ws = wordsOf(t);
      const tf = new Map();
      for (const w of ws) tf.set(w, (tf.get(w) ?? 0) + 1);
      // a part's own title (its bold opening) and its heading count as more of its words
      const title = /^[-*]\s+\*\*([^*]+)\*\*/.exec(t)?.[1] ?? '';
      const head = new Set([...wordsOf(heading), ...wordsOf(title)]);
      out.push({ heading, text: t, tf, len: ws.length, head, words: new Set([...tf.keys(), ...head]) });
    }
    cur = [];
  };
  for (const line of String(text).split(/\r?\n/)) {
    if (CODE_FENCE.test(line)) fence = !fence;
    const h = !fence && /^#{1,3}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) { flush(); heading = h[1]; continue; }
    if (!fence && (/^[-*]\s+\S/.test(line) || !line.trim())) flush();
    if (line.trim() || fence) cur.push(line);
  }
  flush();
  if (partsCache.size > 20) partsCache.clear();
  partsCache.set(text, out);
  return out;
}

// The parts of a big file that fit a request, best first, up to room characters, then put back in the file's order.
// Scored as a search engine does (BM25: a rare word counts for more, a word said again for a little more, a long part's
// words for less), with a word of its heading or its bold title counting as two more mentions. A part comes when it
// shares two words or more with the request and scores at least half the best part's, so a request about nothing in the
// file brings nothing and a near miss does not ride along with the right part. → [{ heading, text }].
const K1 = 1.2, B = 0.75, HEAD = 2;
export function sectionsFor(text, request, room) {
  const parts = partsOf(text);
  if (!parts.length || room <= 0) return [];
  const q = new Set(wordsOf(request));
  if (!q.size) return [];
  const df = new Map();
  for (const p of parts) for (const w of p.words) if (q.has(w)) df.set(w, (df.get(w) ?? 0) + 1);
  const avg = parts.reduce((n, p) => n + p.len, 0) / parts.length || 1;
  const N = parts.length;
  const scored = parts.map((p, i) => {
    const shared = [...q].filter((w) => p.words.has(w));
    if (shared.length < 2) return { p, i, score: 0 };
    const score = shared.reduce((s, w) => {
      const f = (p.tf.get(w) ?? 0) + (p.head.has(w) ? HEAD : 0);
      const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5));
      return s + idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * p.len) / avg)));
    }, 0);
    return { p, i, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  const best = scored[0]?.score ?? 0;
  const floor = Math.max(best / 2, Math.log(1 + N) / 2);
  const take = [];
  let used = 0;
  for (const x of scored) {
    if (x.score < floor) break;
    const size = x.p.text.length + x.p.heading.length + 8;
    if (used + size > room) continue;
    take.push(x);
    used += size;
    if (take.length >= 8) break;
  }
  return take.sort((a, b) => a.i - b.i).map((x) => ({ heading: x.p.heading, text: x.p.text }));
}

// The note that goes with a request: each mapped file's parts, under their headings.
export function sectionsNote(files, request, room) {
  const blocks = [];
  let left = room;
  for (const f of files) {
    const got = sectionsFor(f.text, request, left);
    if (!got.length) continue;
    let last = null;
    const lines = [`From ${f.name} (the parts that fit this request):`];
    for (const s of got) { if (s.heading !== last) { lines.push(`## ${s.heading}`); last = s.heading; } lines.push(s.text); }
    const block = lines.join('\n');
    blocks.push(block);
    left -= block.length;
    if (left <= 500) break;
  }
  return blocks.join('\n\n');
}

// A subfolder's own rules (10 Dec 2026): Claude Code reads a CLAUDE.md below the working folder when it reads a file
// there. The AGENTS.md and CLAUDE.md of each folder between the working folder (left out: its rules are read at the
// start) and a file the model reads or changes, outermost first, each once a conversation (seen: the paths given),
// with what they import. A long one is cut to room with where the rest is. → the text to put on that step's result, or ''.
export function nestedRules(file, cwd, seen, { home = homedir(), room = 8000 } = {}) {
  if (!file || !cwd) return '';
  const at = resolve(cwd, String(file).replace(/^~(?=\/)/, home));
  const base = resolve(cwd);
  if (!at.startsWith(`${base}/`)) return '';
  const dirs = [];
  for (let d = dirname(at); d.startsWith(`${base}/`) && d !== base; d = dirname(d)) dirs.unshift(d);
  const out = [];
  let left = room;
  for (const d of dirs) {
    for (const name of ['AGENTS.md', 'CLAUDE.md']) {
      const p = join(d, name);
      if (seen.has(p)) continue;
      let text;
      try { if (!existsSync(p)) continue; text = readFileSync(p, 'utf8').trim(); } catch { continue; }
      seen.add(p);
      const all = [{ path: p, text }, ...importedFiles(p, text, { home, already: new Set(seen) })];
      for (const f of all) {
        seen.add(f.path);
        if (!f.text || left <= 200) continue;
        const shown = f.path.replace(home, '~');
        const body = f.text.length <= left ? f.text : `${f.text.slice(0, left - 120)}\n… (cut to fit; the rest: Read ${shown})`;
        out.push(`From ${shown} (the rules for ${d.replace(home, '~')}, read now that you work there):\n${body}`);
        left -= body.length;
      }
    }
  }
  return out.length ? `\n\n(${out.join('\n\n')})` : '';
}
