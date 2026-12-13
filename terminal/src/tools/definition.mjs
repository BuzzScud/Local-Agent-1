// Where a definition starts and ends, for Read's find (13 Dec 2026, the owner's pick "A · Full"). hearth was asked
// where five names are defined and to show them; Read's find gave 6 lines either side of each, so readMany came back
// cut at its loop and mcpPlan just before its hearth branch, and the page it wrote closed both with a brace of its own
// under "the exact lines". Now a hit on the line that defines the name brings the whole definition (its comment lines
// above it too), up to DEF_MAX lines; a longer one says where it goes on to.
//   JavaScript and the like: a function, class, method, const or object row, to its closing brace (braces counted
//   with strings and comments left out). Python: def and class, by indentation.

export const DEF_MAX = 80;
const LOOK_BACK = 20; // lines up to the brace an object row sits in (`{` … id: 'name', …)
const LOOK_AHEAD = 400; // a definition that has not closed by then is read as unknown
const COMMENTS_MAX = 12;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A name find can look for: a plain word, or the last part of a dotted one (this.readMany → readMany).
export function nameOf(want) {
  const w = String(want ?? '').trim();
  if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(w)) return null;
  return w.split('.').at(-1);
}

// How this line defines `name`, or null: 'def' (function, class, const …), 'method', 'key' (name: …) or 'row'
// (id: 'name' inside an object: the object is the definition).
export function defines(line, name) {
  const n = esc(name);
  if (new RegExp(`\\b(?:function\\s*\\*?|class|const|let|var|def|interface|type|enum)\\s+${n}\\b`).test(line)) return 'def';
  if (new RegExp(`^\\s*(?:static\\s+)?(?:async\\s+)?(?:get\\s+|set\\s+)?\\*?${n}\\s*\\([^)]*\\)\\s*\\{`).test(line)) return 'method';
  if (new RegExp(`^\\s*(?:id|name|key)\\s*:\\s*(['"\`])${n}\\1`).test(line)) return 'row';
  if (new RegExp(`^\\s*(['"]?)${n}\\1\\s*:\\s*\\S`).test(line)) return 'key';
  return null;
}

// A line's code with strings and a trailing // comment left out, so their braces do not count.
function codeOf(line) {
  return line
    .replace(/\\./g, '__')
    .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '""')
    .replace(/(^|[\s;{}(),])\/\/.*$/, '$1')
    .replace(/\/\*.*?\*\//g, '');
}
const net = (line) => { let n = 0; for (const ch of codeOf(line)) { if (ch === '{') n++; else if (ch === '}') n--; } return n; };
const isComment = (line, py) => (py ? /^\s*#/ : /^\s*(?:\/\/|\/\*|\*)/).test(line);

// Where the statement starting at `from` ends (0-based), by its braces; null when it never closes.
function braceEnd(lines, from) {
  let depth = 0, opened = false, round = 0;
  for (let i = from; i < Math.min(lines.length, from + LOOK_AHEAD); i++) {
    for (const ch of codeOf(lines[i])) {
      if (ch === '{') { depth++; opened = true; } else if (ch === '}') depth--;
      else if (ch === '(' || ch === '[') round++; else if (ch === ')' || ch === ']') round--;
    }
    if (opened && depth <= 0) return i;
    // No brace yet: a one-line value (HEARTH_CTX = 131_072;), or one that goes on (an open bracket, or a line
    // ending in = or =>) until its brackets close.
    if (!opened && depth === 0) {
      const t = codeOf(lines[i]).trim();
      if (round > 0 || /(?:=|=>)$/.test(t)) continue;
      return i;
    }
  }
  return null;
}

// Python: to the last line indented deeper than the def (blank lines inside it kept, the ones after it not).
function indentEnd(lines, from) {
  const ind = (l) => l.match(/^\s*/)[0].length;
  const base = ind(lines[from]);
  let end = from;
  for (let i = from + 1; i < Math.min(lines.length, from + LOOK_AHEAD); i++) {
    if (!lines[i].trim()) continue;
    if (ind(lines[i]) <= base) break;
    end = i;
  }
  return end;
}

// The line of the brace an object row sits in: back from the row while the braces have not opened.
function openingOf(lines, row) {
  let depth = 0;
  for (let i = row - 1; i >= Math.max(0, row - LOOK_BACK); i--) {
    depth += net(lines[i]);
    if (depth > 0) return i;
  }
  return null;
}

// The definition of `name` that the line `hit` (from 0) starts, as [first, last] lines from 0 with its comment
// lines above it, or null when that line does not define it or its end cannot be told.
export function definitionSpan(lines, hit, name, path = '') {
  const line = lines[hit];
  if (line == null || !name) return null;
  const kind = defines(line, name);
  if (!kind) return null;
  const py = /\.py$/i.test(path);
  let start = hit;
  if (kind === 'row') { start = openingOf(lines, hit); if (start == null) return null; }
  const end = py ? indentEnd(lines, start) : braceEnd(lines, start);
  if (end == null || end < hit) return null;
  let first = start;
  // Its comment lines: the ones right above it (an object row: the ones inside its brace above the row too).
  while (first > 0 && start - first < COMMENTS_MAX && isComment(lines[first - 1], py)) first--;
  return [first, end];
}

// The definitions among find's hits: { spans: [[first, last]…] (cut to DEF_MAX lines), notes: [what goes on] }.
export function definitionsAt(lines, hits, want, path = '') {
  const name = nameOf(want);
  const spans = [], notes = [];
  if (!name) return { spans, notes };
  for (const h of hits) {
    const span = definitionSpan(lines, h, name, path);
    if (!span) continue;
    const [a, b] = span;
    if (b - a + 1 <= DEF_MAX) { spans.push([a, b]); continue; }
    spans.push([a, a + DEF_MAX - 1]);
    notes.push(`${name} (lines ${a + 1}-${b + 1}) is ${b - a + 1} lines: its first ${DEF_MAX} are below. Read with offset ${a + DEF_MAX + 1} and limit ${b - a + 1 - DEF_MAX} for the rest.`);
  }
  return { spans, notes };
}
