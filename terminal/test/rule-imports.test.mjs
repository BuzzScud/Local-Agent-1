// The rules files read as Claude Code reads them (10 Dec 2026, the owner: "ensure it reads it all like claude code, at the
// start of a message, for its instructions and everything else it needs to complete the task"): both AGENTS.md and
// CLAUDE.md, their @imports five deep, a long import as its map with its parts brought by each request, a subfolder's
// rules once a conversation, and the pack of Claude's notes built again when a note changed.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { importsOf, importedFiles, mapOf, sectionsFor, sectionsNote, nestedRules, IMPORT_DEPTH } from '../src/agent/rule-imports.mjs';
import { projectNotes, notesRoom } from '../src/agent/prompt.mjs';
import { buildPack, freshPack, readIndex } from '../src/agent/claude-pack.mjs';

const tmp = (n) => mkdtempSync(join(tmpdir(), `${n}-`));

test('what a rules file imports: @paths outside code, never a name', () => {
  const t = 'See @AGENTS.md and @docs/style.md.\n@~/shared/RULES.md\nmail me at a@b.com, ping @someone\n`@not/this.md`\n```\n@nor/this.md\n```\n@../up.md';
  expect(importsOf(t)).toEqual(['AGENTS.md', 'docs/style.md', '~/shared/RULES.md', '../up.md']);
});

test('imports five deep, each once, a loop stopped', () => {
  const d = tmp('imports');
  writeFileSync(join(d, 'CLAUDE.md'), '@a.md');
  for (let i = 0; i < 8; i++) writeFileSync(join(d, `${String.fromCharCode(97 + i)}.md`), `level ${i}\n@${String.fromCharCode(98 + i)}.md\n@CLAUDE.md`);
  const got = importedFiles(join(d, 'CLAUDE.md'), '@a.md', { home: d });
  expect(got.length).toBe(IMPORT_DEPTH);
  expect(got.map((f) => f.text.split('\n')[0])).toEqual(['level 0', 'level 1', 'level 2', 'level 3', 'level 4']);
});

test('projectNotes: AGENTS.md and CLAUDE.md both, a small import whole, a long one as its map, the home rules never pushed out', () => {
  const home = tmp('rules-home');
  const proj = join(home, 'proj');
  mkdirSync(proj);
  writeFileSync(join(home, 'AGENTS.md'), '# Home\nAlways say which Mac.');
  writeFileSync(join(proj, 'AGENTS.md'), '# Proj\nRun bun run test.');
  writeFileSync(join(proj, 'CLAUDE.md'), '@AGENTS.md\n@STYLE.md\n@DETAILS.md');
  writeFileSync(join(proj, 'STYLE.md'), '# Style\nTwo spaces.');
  const details = ['# Details', ...Array.from({ length: 40 }, (_, i) => `## Part ${i}\n- **Thing ${i}.** ${'words about the tab colours and more '.repeat(40)} marker${i}`)].join('\n\n');
  writeFileSync(join(proj, 'DETAILS.md'), details);
  const n = projectNotes(proj, 12000, { memory: false, home });
  expect(n.sources.map((s) => [s.name, s.status])).toEqual([['~/proj/AGENTS.md', 'whole'], ['~/proj/STYLE.md', 'whole'], ['~/proj/DETAILS.md', 'map'], ['~/AGENTS.md', 'whole']]);
  expect(n.text).toContain('From ~/proj/STYLE.md (imported by ~/proj/CLAUDE.md):\n# Style');
  expect(n.text).toContain('- Part 39 (');
  expect(n.text).toContain('Always say which Mac.');
  expect(n.text.length).toBeLessThanOrEqual(12000);
  expect(n.mapped.map((m) => m.name)).toEqual(['~/proj/DETAILS.md']);
  // the switch back
  process.env.AGENTIC_RULE_IMPORTS = 'off';
  try { expect(projectNotes(proj, 12000, { memory: false, home }).sources.map((s) => s.name)).toEqual(['~/proj/AGENTS.md', '~/AGENTS.md']); } finally { delete process.env.AGENTIC_RULE_IMPORTS; }
  // the map's words
  expect(mapOf('~/proj/DETAILS.md', details)).toStartWith('Too long to read whole here');
});

test('the parts of a long file that fit a request: two shared words or more, best first, in room, in the file\'s order', () => {
  const text = ['## Tabs', '- **Colours.** A tab turns red, yellow or green: red stopped, yellow waits, green done.', '- **Close.** ⌘W closes a tab.',
    '## Memory', '- **Saving.** The memory saves after each round.', '- **Pack.** The pack of Claude notes is built again when a note changed.'].join('\n');
  expect(sectionsFor(text, 'why is the tab red and not green?', 4000).map((s) => s.heading + ': ' + s.text.slice(0, 15))).toEqual(['Tabs: - **Colours.** ']);
  expect(sectionsFor(text, 'when is the pack of notes built again?', 4000).map((s) => s.heading)).toEqual(['Memory']);
  expect(sectionsFor(text, 'hello there', 4000)).toEqual([]);
  expect(sectionsFor(text, 'tab red green yellow', 20)).toEqual([]); // no room
  const note = sectionsNote([{ name: '~/D.md', text }], 'the tab colours: red, yellow, green', 4000);
  expect(note).toStartWith('From ~/D.md (the parts that fit this request):\n## Tabs\n- **Colours.**');
});

test('a subfolder\'s own rules, once a conversation, with the first file read there', () => {
  const home = tmp('nested-home');
  const proj = join(home, 'proj');
  mkdirSync(join(proj, 'web', 'src'), { recursive: true });
  writeFileSync(join(proj, 'AGENTS.md'), 'top rules');
  writeFileSync(join(proj, 'web', 'CLAUDE.md'), 'Web: use pnpm.\n@STYLE.md');
  writeFileSync(join(proj, 'web', 'STYLE.md'), 'Web style: tabs.');
  const seen = new Set();
  const first = nestedRules('web/src/app.js', proj, seen, { home });
  expect(first).toContain('From ~/proj/web/CLAUDE.md (the rules for ~/proj/web, read now that you work there):\nWeb: use pnpm.');
  expect(first).toContain('Web style: tabs.');
  expect(first).not.toContain('top rules'); // the working folder's own came at the start
  expect(nestedRules('web/src/other.js', proj, seen, { home })).toBe('');
  expect(nestedRules('/etc/hosts', proj, new Set(), { home })).toBe('');
  expect(nestedRules('app.js', proj, new Set(), { home })).toBe('');
});

test('the pack is built again when a note changed or a memory folder appeared, once a minute at most, never before its first build', () => {
  const home = tmp('pack-home');
  const mem = join(home, '.claude', 'projects', '-x', 'memory');
  mkdirSync(mem, { recursive: true });
  writeFileSync(join(mem, 'MEMORY.md'), '# Notes\n- [One](one.md) — the first\n');
  writeFileSync(join(mem, 'one.md'), '---\nname: one\ndescription: the first note\nmetadata:\n  type: project\n---\nThe first note.\n');
  const dir = join(home, 'pack');
  expect(freshPack({ dir, home, force: true })).toBe(null); // never built
  buildPack({ home, out: dir });
  const built = readIndex(dir).built;
  expect(freshPack({ dir, home, force: true })).toBe(null); // nothing changed
  writeFileSync(join(mem, 'two.md'), '---\nname: two\ndescription: the second note\nmetadata:\n  type: project\n---\nThe second note.\n');
  const later = new Date(Date.now() + 5000);
  utimesSync(join(mem, 'two.md'), later, later); // written after the build
  const r = freshPack({ dir, home, force: true });
  expect(r).toMatchObject({ rebuilt: true, newer: 1 });
  expect(readIndex(dir).built > built).toBe(true);
  expect(existsSync(join(dir, 'notes'))).toBe(true);
  expect(freshPack({ dir, home })).toBe(null); // inside the minute
});
