// Two checks of a saved page that need no browser (13 Dec 2026, the owner's pick "A · Full"). hearth was asked for a
// page of five definitions and wrote the code under "the exact lines" cut short, closed with braces of its own; it
// typed base.css out and stopped at line 61, so the toast's .show and the table drew nothing at desktop width. Both
// were sent back by nothing: the layout check measures what the browser draws, not what the page claims.
//   quoteProblems  a code block headed by a file and line ("terminal/src/agent/mcp.mjs:136"), or lines that start
//                  with one, must read as that file does there; a line "…" (or "...") marks lines left out, and "..."
//                  inside a line marks words left out
//   styleProblems  a class the script adds that no style names; classes of the base styles the page uses with no
//                  style for them; a table styled only on a phone

const MAX_QUOTES = 3;
const NEAR = 40; // lines either side of the line a block names, where its first line may be
const LINE_NEAR = 3; // the same for a line that names its own
const GAP_MAX = 200; // how far on a block's next line may be after a "…"

const PATH_LINE = /([\w@~.-]*(?:\/[\w@.-]+)*\.[A-Za-z][\w]{0,5}):(\d{1,6})\b/;
const ELIDED = /^\s*(?:\/\/|#|\/\*)?\s*(?:\.\.\.|…)\s*(?:\*\/)?\s*$/;

export function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

const textOf = (html) => decodeEntities(String(html).replace(/<[^>]+>/g, ''));
const plain = (html) => textOf(html).replace(/\s+/g, ' ').trim();

// The page's code blocks: { code, label } (label: the last "file:line" in the 400 characters before it, or null).
export function codeBlocks(html) {
  const out = [];
  const page = String(html ?? '');
  for (const m of page.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)) {
    const before = plain(page.slice(Math.max(0, m.index - 400), m.index));
    const labels = [...before.matchAll(new RegExp(PATH_LINE.source, 'g'))];
    const last = labels.at(-1);
    out.push({ code: textOf(m[1]), label: last ? { path: last[1], line: Number(last[2]) } : null });
  }
  return out;
}

// A page's line against a file's line: the same once trimmed; a part of it at least FRAGMENT_MIN long (the middle of a
// long line, as a "used by" list quotes it); or "..."/"…" inside it standing for words left out, each piece with a
// word in it found in order (a piece of punctuation alone, such as the "};" closing "export { … }", is let be).
// A line of punctuation alone (a closing "}") is never a part: it must be the file's line.
const FRAGMENT_MIN = 12;
function sameLine(quoted, real) {
  const q = quoted.trim(), r = String(real ?? '').trim();
  if (q === r) return true;
  if (!/\.\.\.|…/.test(q)) return q.length >= FRAGMENT_MIN && /\w/.test(q) && r.includes(q);
  let at = 0;
  for (const piece of q.split(/\.\.\.|…/).map((p) => p.trim()).filter((p) => /\w/.test(p))) {
    const i = r.indexOf(piece, at);
    if (i < 0) return false;
    at = i + piece.length;
  }
  return true;
}

const short = (s, n = 70) => { const t = String(s).trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// A block of lines under one file:line, against the file: null when it reads as the file does, else what differs.
function blockProblem(code, label, file) {
  const quoted = code.split('\n').filter((l) => l.trim());
  if (!quoted.length) return null;
  const real = file.lines;
  const nonBlank = (from, to) => { const xs = []; for (let i = Math.max(0, from); i < Math.min(real.length, to); i++) if (real[i].trim()) xs.push(i); return xs; };
  // Its first line: nearest to the line it names.
  const firstAt = nonBlank(label.line - 1 - NEAR, label.line + NEAR).filter((i) => sameLine(quoted[0], real[i])).sort((a, b) => Math.abs(a - (label.line - 1)) - Math.abs(b - (label.line - 1)))[0];
  const where = `the code under "${label.path}:${label.line}"`;
  if (firstAt === undefined) return `${where[0].toUpperCase()}${where.slice(1)} does not start as ${file.rel} does near line ${label.line}: its first line "${short(quoted[0])}" is not there.`;
  let at = firstAt;
  let skip = false;
  for (let k = 1; k < quoted.length; k++) {
    const q = quoted[k];
    if (ELIDED.test(q)) { skip = true; continue; }
    const ahead = nonBlank(at + 1, at + 1 + (skip ? GAP_MAX : 1 + 50)).slice(0, skip ? undefined : 1);
    const hit = ahead.find((i) => sameLine(q, real[i]));
    if (hit === undefined) {
      const next = ahead[0];
      const has = next === undefined ? `${file.rel} ends there` : `${file.rel} line ${next + 1} has "${short(real[next])}"`;
      return `${where[0].toUpperCase()}${where.slice(1)} is not the file as it is: after its line ${k} the page has "${short(q)}" where ${has}.`;
    }
    at = hit;
    skip = false;
  }
  return null;
}

// Lines that each start with their own file:line ("used by" lists): each against its file, near that line.
function lineProblems(code, find) {
  const out = [];
  for (const raw of code.split('\n')) {
    const m = new RegExp(`^\\s*${PATH_LINE.source}\\s+(\\S.*)$`).exec(raw);
    if (!m) continue;
    const file = find(m[1]);
    if (!file) continue;
    const n = Number(m[2]);
    let ok = false;
    for (let i = Math.max(0, n - 1 - LINE_NEAR); i < Math.min(file.lines.length, n + LINE_NEAR); i++) if (sameLine(m[3], file.lines[i])) { ok = true; break; }
    if (!ok) out.push(`The line given as "${m[1]}:${n}" ("${short(m[3])}") is not in ${file.rel} near line ${n}.`);
  }
  return out;
}

// What the page quotes wrongly, at most MAX_QUOTES. find(path) → { rel, lines } of the file a label names, or null
// (a path that is not there is left alone: the check is for quotes, not for names).
export function quoteProblems(html, { find } = {}) {
  if (typeof find !== 'function') return [];
  const out = [];
  for (const b of codeBlocks(html)) {
    const own = lineProblems(b.code, find);
    if (own.length || /^\s*[\w@~.-]*(?:\/[\w@.-]+)*\.[A-Za-z]\w{0,5}:\d+\s+\S/m.test(b.code)) { out.push(...own); continue; }
    if (!b.label) continue;
    const file = find(b.label.path);
    if (!file) continue;
    const p = blockProblem(b.code, b.label, file);
    if (p) out.push(p);
  }
  if (!out.length) return [];
  const told = out.slice(0, MAX_QUOTES);
  if (out.length > MAX_QUOTES) told.push(`(and ${out.length - MAX_QUOTES} more like these)`);
  return [...told.slice(0, -1), `${told.at(-1)} Quote code as the file has it (Read those lines with offset and limit), or mark what you left out with a line "…"; never close it with lines of your own.`];
}

// ---- styles --------------------------------------------------------------------------------------------------------

// The page's CSS (every <style>), comments out.
const cssOf = (html) => [...String(html ?? '').matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, ' ');

// The classes a stylesheet's selectors name.
export function styledClasses(css) {
  const out = new Set();
  for (const m of String(css ?? '').replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/([^{}]+)\{/g)) {
    if (/^\s*@/.test(m[1]) && !/[.#]/.test(m[1].replace(/\([^)]*\)/g, ''))) continue;
    for (const c of m[1].matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) out.add(c[1]);
  }
  return out;
}

// The CSS with its narrow-screen @media blocks left out (what a desktop window draws).
function wideCss(css) {
  let out = '';
  for (let i = 0; i < css.length;) {
    const at = css.indexOf('@media', i);
    if (at < 0) { out += css.slice(i); break; }
    out += css.slice(i, at);
    const open = css.indexOf('{', at);
    if (open < 0) break;
    let depth = 1, j = open + 1;
    while (j < css.length && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    if (!/max-width/i.test(css.slice(at, open))) out += css.slice(at, j);
    i = j;
  }
  return out;
}

const scriptsOf = (html) => [...String(html ?? '').matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n');
const quotedIn = (args) => [...String(args).matchAll(/(['"`])([\w-]+)\1/g)].map((m) => m[2]);

// The classes a page uses: { marked } (class="…" and classList/className in its script) and { added } (what the
// script adds or toggles on, which only shows through a style).
export function usedClasses(html) {
  const page = String(html ?? '');
  const marked = new Set(), added = new Set();
  const body = page.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  for (const m of body.matchAll(/\bclass\s*=\s*(["'])([^"']*)\1/gi)) for (const w of m[2].split(/\s+/)) if (/^[_a-zA-Z][\w-]*$/.test(w)) marked.add(w);
  const js = scriptsOf(page);
  for (const m of js.matchAll(/classList\.(add|toggle|replace|remove|contains)\(([^)]*)\)/g)) {
    const names = quotedIn(m[2]);
    const on = m[1] === 'add' || m[1] === 'toggle' ? names : m[1] === 'replace' ? names.slice(1) : [];
    for (const n of on) { added.add(n); marked.add(n); }
  }
  for (const m of js.matchAll(/className\s*\+?=\s*(['"`])([^'"`]*)\1/g)) for (const w of m[2].split(/\s+/)) if (/^[_a-zA-Z][\w-]*$/.test(w)) marked.add(w);
  return { marked, added };
}

const names = (xs) => xs.map((c) => `.${c}`).join(', ');

// What the page's styles leave out. base: the base stylesheet's text (DESIGN/bank/base.css), or ''.
export function styleProblems(html, { base = '' } = {}) {
  const out = [];
  const css = cssOf(html);
  const styled = styledClasses(css);
  const { marked, added } = usedClasses(html);
  const baseClasses = base ? styledClasses(base) : new Set();
  const missingBase = [...marked].filter((c) => baseClasses.has(c) && !styled.has(c));
  if (missingBase.length) {
    out.push(`The page uses ${names(missingBase.slice(0, 6))}${missingBase.length > 6 ? ` and ${missingBase.length - 6} more` : ''} from the base styles but has no styles for ${missingBase.length === 1 ? 'it' : 'them'}, so ${missingBase.length === 1 ? 'it draws' : 'they draw'} bare. Put the line /* base: DESIGN/bank/base.css */ /* end base */ first in the page's <style> and Agentic Coder fills in the whole of base.css there; do not type it out.`);
  }
  const unstyled = [...added].filter((c) => !styled.has(c) && !missingBase.includes(c));
  if (unstyled.length) out.push(`The script puts the class ${names(unstyled)} on the page, but no style names ${unstyled.length === 1 ? 'it' : 'them'}, so that change shows nothing. Add the style it is for.`);
  if (/<table\b/i.test(String(html ?? '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''))) {
    const wide = wideCss(css);
    const tableStyled = [...wide.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/([^{}]+)\{/g)].some((m) => /(^|[\s,>+~(])(table|thead|tbody|tr|th|td)\b/i.test(m[1]));
    const tableClassed = /<table\b[^>]*\bclass\s*=\s*["'][^"']*["']/i.test(String(html)) && [...String(html).matchAll(/<table\b[^>]*\bclass\s*=\s*["']([^"']*)["']/gi)].some((m) => m[1].split(/\s+/).some((c) => styledClasses(wide).has(c)));
    if (!tableStyled && !tableClassed) out.push(`The table has no styles at desktop width${/<style[\s\S]*@media[^{]*max-width[^{]*\{[\s\S]*\b(td|th|table)\b/i.test(String(html)) ? ': the page styles it only for a phone (@media max-width)' : ''}, so at 1440 px it shows as a bare browser table. Give table, th and td their styles outside the phone's @media too.`);
  }
  return out;
}
