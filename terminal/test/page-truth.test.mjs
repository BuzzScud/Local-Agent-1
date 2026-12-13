// A page that says what is so (13 Dec 2026, the owner's pick "A · Full", after hearth's page of five definitions):
// Read's find brings a whole definition; the app fills in the base styles between a page's marks; the page check
// sends back code quoted wrongly and styles a page uses but never gives; and a request that asks how many steps it
// took gets the app's own count.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-truth-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { execute } = await import('../src/agent/tools.mjs');
const { definitionSpan, definitionsAt, DEF_MAX } = await import('../src/tools/definition.mjs');
const { fillBase, hideBase, realBase, BASE_MARKS } = await import('../src/agent/design-system.mjs');
const { quoteProblems, styleProblems, codeBlocks } = await import('../src/flows/page-truth.mjs');
const { asksForCount, stepCountLine } = await import('../src/agent/agent-said.mjs');
const { Agent } = await import('../src/agent/agent.mjs');
const { systemPrompt } = await import('../src/agent/prompt.mjs');
const { startFakeServer } = await import('./fake-server.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../../models/index.mjs');

// A code file longer than Read shows whole, with the shapes hearth's five names had.
function codeFile() {
  const lines = [];
  for (let i = 1; i <= 200; i++) lines.push(`const filler${i} = ${i};`);
  lines.push(
    '// Read with several paths: each file read as its own Read,',
    '// the model gets them in one result.',
    'export async function readMany(id, paths) {', // 203
    '  const parts = [];',
    '  for (const [k, path] of paths.entries()) {',
    "    if (!path) return { text: 'Interrupted.' };",
    '    const out = await readOne(`${id}_${k + 1}`, path);',
    '    parts.push(out.text);',
    '    if (out.error) parts.push("{ not read }");',
    '  }',
    "  return { text: parts.join('\\n\\n') };",
    '}',
    'export const ROWS = [',
    '  {',
    '    // num_predict: the reply\'s own cap.',
    "    id: 'replyTokens', label: 'Reply length', model: true,", // 216
    '    steps: (m) => [0, 4096, 8192].filter((v) => !v || v <= (m.maxCtx ?? 32768)),',
    '    note: (v) => {',
    '      return `up to ${v}`;',
    '    },',
    '  },',
    '];',
    'export const HEARTH_CTX = 131_072;', // 223
    `export function long() {`, // 224
  );
  for (let i = 0; i < 120; i++) lines.push(`  const x${i} = ${i};`);
  lines.push('}');
  for (let i = 1; i <= 40; i++) lines.push(`const tail${i} = ${i};`);
  return lines;
}

test('Read with find: a hit on the line that defines the name brings the whole definition, its comments too', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-truth-'));
  const lines = codeFile();
  writeFileSync(join(cwd, 'code.mjs'), `${lines.join('\n')}\n`);
  const read = (find) => execute('Read', { path: 'code.mjs', find }, {}, { cwd, request: '' });
  // hearth's readMany came back cut at its loop (6 lines either side); now to its closing brace.
  const many = await read('readMany');
  expect(many.text).toContain('Its definition is whole below');
  expect(many.text).toContain('code.mjs (lines 197-212):'); // 6 lines before it, then to its end
  expect(many.text).toContain("  return { text: parts.join('\\n\\n') };\n}\n");
  expect(many.text).toContain('// Read with several paths');
  // An object row: the object it sits in, from its brace to its end.
  const row = await read('replyTokens');
  expect(row.text).toContain("    id: 'replyTokens'");
  expect(row.text).toContain('      return `up to ${v}`;\n    },\n  },');
  // A one-line value stays the lines around it, as before.
  const one = await read('HEARTH_CTX');
  expect(one.text).toContain('(lines 217-229)');
  // Longer than DEF_MAX: its first DEF_MAX lines, and where the rest is.
  const big = await read('long');
  expect(big.text).toContain(`long (lines 224-345) is 122 lines: its first ${DEF_MAX} are below. Read with offset 304 and limit 42 for the rest.`);
  expect(big.text).toContain('  const x77 = 77;');
  expect(big.text).not.toContain('  const x79 = 79;');
  // A word that is no name, or a hit that defines nothing: the lines around it, as before.
  expect((await read('parts.push')).text).not.toContain('Its definition is whole below');
});

test('where a definition ends: braces with strings left out, Python by its indent, an object row from its brace', () => {
  const js = ['export function f() {', "  const s = '}';", '  return { a: 1 };', '}', 'x();'];
  expect(definitionSpan(js, 0, 'f', 'a.mjs')).toEqual([0, 3]);
  const py = ['# helper', 'def area(w, h):', '    """Area."""', '', '    return w * h', '', 'print(area(2, 3))'];
  expect(definitionSpan(py, 1, 'area', 'a.py')).toEqual([0, 4]);
  expect(definitionSpan(['const v = f(', '  1,', ');'], 0, 'v', 'a.mjs')).toEqual([0, 2]);
  // A line that mentions it is not one that defines it.
  expect(definitionSpan(['  return readMany(id);'], 0, 'readMany', 'a.mjs')).toBeNull();
  expect(definitionsAt(js, [0], 'this.f', 'a.mjs').spans).toEqual([[0, 3]]);
  expect(definitionsAt(js, [0], 'a|b', 'a.mjs').spans).toEqual([]);
});

const designDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-truth-design-'));
  mkdirSync(join(dir, 'bank'), { recursive: true });
  writeFileSync(join(dir, 'bank', 'base.css'), '/* the bank\'s base */\n:root { --paper: #f7f6f2; }\n.card { padding: 20px; }\n\ntable { width: 100%; }\nth, td { padding: 10px 12px; }\n.toast { position: fixed; opacity: 0; }\n.toast.show { opacity: 1; }\n');
  return dir;
};

test('the base styles: the app fills them in between the marks, one line, read folded, an Edit of the fold means the line', () => {
  const dir = designDir();
  const page = `<!doctype html>\n<head>\n<style>\n${BASE_MARKS}\n.mine { color: red; }\n</style>\n</head>\n<body></body>`;
  const r = fillBase(page, { dir });
  expect(r.html.split('\n')).toHaveLength(page.split('\n').length);
  expect(r.html).toContain('th, td { padding: 10px 12px; }');
  expect(r.html).toContain('.toast.show { opacity: 1; } /* end base */\n.mine { color: red; }');
  expect(r.html).not.toContain("the bank's base"); // its comments left out
  expect(fillBase(r.html, { dir })).toBeNull(); // the same again: nothing to do
  // A copy typed out between the marks, cut short as hearth's was: the whole of it in its place.
  const typed = page.replace(BASE_MARKS, '/* base: DESIGN/bank/base.css */\n:root { --paper: #fff; }\n.card { padding: 20px; }\n/* end base */');
  const t = fillBase(typed, { dir });
  expect(t.html).toContain('.toast.show { opacity: 1; }');
  expect(t.html).not.toContain('#fff');
  // Read sees it folded, with the same line numbers; an Edit naming the fold changes the real line.
  const seen = hideBase(r.html);
  expect(seen).not.toContain('padding: 10px 12px');
  expect(seen.split('\n')).toHaveLength(r.html.split('\n').length);
  const old = seen.split('\n').slice(3, 5).join('\n');
  expect(r.html).toContain(realBase(old, r.html));
  // No marks, or no base.css: nothing.
  expect(fillBase('<style>.a{}</style>', { dir })).toBeNull();
  expect(fillBase(page, { dir: mkdtempSync(join(tmpdir(), 'agentic-truth-none-')) })).toBeNull();
});

test('a page saved with the marks gets the base styles at once, and the model is told so once', async () => {
  const dir = designDir();
  const prev = process.env.AGENTIC_DESIGN_DIR;
  process.env.AGENTIC_DESIGN_DIR = dir;
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-truth-page-'));
  const page = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><style>\n${BASE_MARKS}\n</style></head><body><div class="card">Hi</div></body></html>`;
  const fake = await startFakeServer([{ tool: { name: 'Write', args: { path: 'page.html', content: page } } }, { text: 'Saved.' }]);
  try {
    const agent = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd, system: systemPrompt({ cwd, git: 'none' }), memory: false, flows: false, mode: 'bypass', confirmPlan: false, thinking: false, lean: true, ask: async () => ({ choice: 'yes' }) });
    await agent.send('write page.html');
    expect(readFileSync(join(cwd, 'page.html'), 'utf8')).toContain('.toast.show { opacity: 1; }');
    const result = agent.messages.find((m) => m.role === 'tool' && /filled in the whole of DESIGN\/bank\/base\.css/.test(String(m.content)));
    expect(result).toBeTruthy();
  } finally {
    await fake.close();
    if (prev === undefined) delete process.env.AGENTIC_DESIGN_DIR; else process.env.AGENTIC_DESIGN_DIR = prev;
  }
});

// The file the quotes name, as hearth's page named agent-read.mjs from the repo's root.
const source = ['  // Read with several paths.', '  async readMany(id, paths, signal) {', '    const parts = [];', '    for (const [k, path] of paths.entries()) {', "      if (signal?.aborted) return { text: 'Interrupted.' };", '      const out = await this.runTool({ id, path }, signal);', '      parts.push(out.text);', '    }', "    return { text: parts.join('\\n\\n') };", '  }'];
const lines = [...Array.from({ length: 330 }, (_, i) => `// line ${i + 1}`), ...source];
const find = (p) => (p === 'terminal/src/agent/agent-read.mjs' ? { rel: p, lines } : null);
const block = (label, code) => `<div class="snippet-head"><span class="mono">${label}</span></div><pre><code>${code.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</code></pre>`;

test('quoted code: a block under a file and line reads as the file does; cut short and closed by hand is sent back', () => {
  // hearth's: the loop's first line, then a brace of its own.
  const cut = block('terminal/src/agent/agent-read.mjs:332', "  async readMany(id, paths, signal) {\n    const parts = [];\n    for (const [k, path] of paths.entries()) {\n      if (signal?.aborted) return { text: 'Interrupted.' };\n    }");
  const [p] = quoteProblems(cut, { find });
  expect(p).toContain('The code under "terminal/src/agent/agent-read.mjs:332" is not the file as it is: after its line 4 the page has "}" where terminal/src/agent/agent-read.mjs line 336 has "const out = await this.runTool({ id, path }, signal);"');
  expect(p).toContain('or mark what you left out with a line "…"');
  // The same with the cut marked, the whole of it, or "..." inside a line: nothing to say.
  expect(quoteProblems(block('terminal/src/agent/agent-read.mjs:332', "  async readMany(id, paths, signal) {\n    const parts = [];\n    …\n  }"), { find })).toEqual([]);
  expect(quoteProblems(block('terminal/src/agent/agent-read.mjs:332', source.slice(1).join('\n')), { find })).toEqual([]);
  // Lines that name their own file and line ("used by"): a part of the line, or words left out with "...", is fine.
  const used = '<pre>terminal/src/agent/agent-read.mjs:336  const out = await this.runTool(...);\nterminal/src/agent/agent-read.mjs:337  parts.push(out.text);\nterminal/src/agent/agent-read.mjs:336  const out = readMany(path);</pre>';
  expect(quoteProblems(used, { find })).toEqual(['The line given as "terminal/src/agent/agent-read.mjs:336" ("const out = readMany(path);") is not in terminal/src/agent/agent-read.mjs near line 336. Quote code as the file has it (Read those lines with offset and limit), or mark what you left out with a line "…"; never close it with lines of your own.']);
  // A file that is not there, or a block with no file and line over it: left alone.
  expect(quoteProblems(block('other/thing.mjs:3', 'nothing like it'), { find })).toEqual([]);
  expect(codeBlocks('<pre>x</pre>')[0].label).toBeNull();
});

test('styles: base classes with no styles, a class the script adds that nothing styles, a table styled only on a phone', () => {
  const base = '.toast { opacity: 0; }\n.toast.show { opacity: 1; }\n.card { padding: 20px; }\ntable { width: 100%; }';
  // hearth's page: the base typed out up to .card, a toast and its script, a table styled in the phone's @media only.
  const page = `<style>.card { padding: 20px; }\n@media (max-width: 720px) { table { display: block; } td { display: block; } }</style>
<div class="card"><table><tr><td>a</td></tr></table></div><div class="toast" id="toast"></div>
<script>document.getElementById('toast').classList.add('show');</script>`;
  const [missing, table] = styleProblems(page, { base });
  expect(missing).toStartWith('The page uses .toast, .show from the base styles but has no styles for them, so they draw bare. Put the line /* base: DESIGN/bank/base.css */ /* end base */ first');
  expect(table).toBe('The table has no styles at desktop width: the page styles it only for a phone (@media max-width), so at 1440 px it shows as a bare browser table. Give table, th and td their styles outside the phone\'s @media too.');
  // A class the script adds that no style names, base or not.
  expect(styleProblems('<style>.box{}</style><div class="box"></div><script>el.classList.toggle("open")</script>', { base })).toEqual(['The script puts the class .open on the page, but no style names it, so that change shows nothing. Add the style it is for.']);
  // Styled: nothing to say (a class used only as a hook, with no style anywhere, is no problem either).
  const fine = `<style>${base}\nth, td { padding: 8px; }\n.show { outline: 0; }</style><div class="card hook"><table><tr><td>a</td></tr></table></div><div class="toast"></div><script>t.classList.add('show')</script>`;
  expect(styleProblems(fine, { base })).toEqual([]);
});

test('a request that asks how many steps it took gets the app\'s own count with each step; another request does not', async () => {
  expect(asksForCount('At the end, tell me how many steps you took.')).toBe(true);
  expect(asksForCount('what is the tool call count?')).toBe(true);
  expect(asksForCount('add steps to the wizard')).toBe(false);
  expect(stepCountLine(3, 5, 1)).toBe("(Agentic Coder's own count so far: 3 steps (each reply of yours is one: your next reply, the answer too, is step 4) and 5 tool calls (1 of them TodoWrite). When you say how many steps you took, give both numbers from this count, never a count of your own.)");
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-truth-count-'));
  writeFileSync(join(cwd, 'a.txt'), 'hello\n');
  const run = async (request) => {
    const fake = await startFakeServer([
      { tools: [{ name: 'Read', args: { path: 'a.txt' } }, { name: 'TodoWrite', args: { todos: [{ text: 'read', status: 'done' }] } }] },
      { tool: { name: 'List', args: { path: '.' } } },
      { text: 'Done in 3 steps.' },
    ]);
    const agent = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd, system: systemPrompt({ cwd, git: 'none' }), memory: false, flows: false, mode: 'bypass', confirmPlan: false, thinking: false, lean: true, ask: async () => ({ choice: 'yes' }) });
    await agent.send(request);
    await fake.close();
    return agent.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  };
  const counted = await run('Read a.txt, list the folder, and tell me how many steps you took.');
  expect(counted.at(-1)).toContain("(Agentic Coder's own count so far: 2 steps (each reply of yours is one: your next reply, the answer too, is step 3) and 3 tool calls (1 of them TodoWrite).");
  expect((await run('Read a.txt and list the folder.')).some((t) => t.includes("Agentic Coder's own count"))).toBe(false);
});
