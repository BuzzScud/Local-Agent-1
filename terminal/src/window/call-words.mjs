// The call the model is writing, read as it comes (4 Dec 2026, the owner's pick "the words as the model writes them":
// the window said only "✎ Writing" while a file or an edit was written). A tool call's arguments stream as JSON text that
// is not whole until the call is: partialStrings reads the string fields of its top level written so far, the last one
// perhaps cut in its middle; callWords keeps what the window's card shows of it: the file, the edit's old and new text,
// a whole file's text or a command, each by its last lines (KEEP_LINES, at most KEEP_CHARS), with how many lines it has.
// A service that sends a call whole (hearth today) gives it all at once, when it is done.

export const KEEP_LINES = 14;
export const KEEP_CHARS = 4000;

const ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };

// A JSON string from its opening quote at `at`: { value, end } (end: past its closing quote, or null where the text stops
// first). A \u escape cut off at the end is left out.
function readString(text, at) {
  let out = '';
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '"') return { value: out, end: i + 1 };
    if (c !== '\\') { out += c; continue; }
    const e = text[i + 1];
    if (e === undefined) break;
    if (e === 'u') {
      const hex = text.slice(i + 2, i + 6);
      if (hex.length < 4 || !/^[0-9a-fA-F]{4}$/.test(hex)) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 5;
      continue;
    }
    out += ESC[e] ?? e;
    i++;
  }
  return { value: out, end: null };
}

// Past a value that is not a string (a number, true, an object, a list), strings inside it included: its end, or null.
function skipValue(text, at) {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { const s = readString(text, i); if (s.end == null) return null; i = s.end - 1; continue; }
    if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { if (depth === 0) return i; depth--; if (depth === 0) return i + 1; }
    else if (c === ',' && depth === 0) return i;
  }
  return null;
}

// The string fields at the top of a JSON object written so far: { key: text }. Never throws. open: a Set that gets the keys
// whose text is still being written (no closing quote yet), so a path is used only once it is whole.
export function partialStrings(json, open = null) {
  const text = String(json ?? '');
  const out = {};
  let i = text.indexOf('{');
  if (i < 0) return out;
  i++;
  while (i < text.length) {
    while (i < text.length && /[\s,]/.test(text[i])) i++;
    if (text[i] !== '"') break;
    const key = readString(text, i);
    if (key.end == null) break;
    i = key.end;
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text[i] !== ':') break;
    i++;
    while (i < text.length && /\s/.test(text[i])) i++;
    if (i >= text.length) break;
    if (text[i] === '"') {
      const v = readString(text, i);
      out[key.value] = v.value;
      if (v.end == null) { open?.add(key.value); break; }
      i = v.end;
    } else {
      const end = skipValue(text, i);
      if (end == null) break;
      i = end;
    }
  }
  return out;
}

// Its last lines and how many there are; null for none.
export function lastLines(t, lines = KEEP_LINES, chars = KEEP_CHARS) {
  if (t == null) return null;
  const all = String(t).split('\n');
  let text = all.slice(-lines).join('\n');
  if (text.length > chars) text = text.slice(-chars);
  return { lines: all.length, text };
}

// What the card shows of a call being written: an edit (old then new), a file's text, a command, or only its file.
// pathDone: its path is whole (5 Dec 2026: the window's editor opened "termin", "workbench-" and a test file without its
// .mjs as the model typed them, each a tab saying "is not there").
export function callWords(name, args) {
  const open = new Set();
  const s = partialStrings(args, open);
  const pathKey = ['path', 'file_path', 'filePath'].find((k) => s[k] != null) ?? null;
  const path = pathKey ? s[pathKey] : null;
  const pathDone = Boolean(pathKey) && !open.has(pathKey);
  const done = (o) => ({ ...o, pathDone: o.path != null && pathDone });
  const oldText = s.old_text ?? s.old_string;
  const newText = s.new_text ?? s.new_string;
  if (oldText != null || newText != null) return done({ kind: 'edit', name: name ?? null, path, old: lastLines(oldText), new: lastLines(newText) });
  const content = s.content ?? s.file_text;
  if (content != null) return done({ kind: 'write', name: name ?? null, path, text: lastLines(content) });
  if (s.command != null) return { kind: 'command', name: name ?? null, path: null, pathDone: false, text: lastLines(s.command) };
  return done({ kind: 'other', name: name ?? null, path });
}
