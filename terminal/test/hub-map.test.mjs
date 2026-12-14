// The Map (src/app/map-hub.mjs, map.html): every file of the window's folder, or of Agentic Coder's own code, read
// live as notes and links; the hub serves it at /map, and the window's rail opens it under Code.
import { test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { startWeightsServer } from '../src/app/weights.mjs';
import { mapData, describe, importsOf, listFiles } from '../src/app/map-hub.mjs';

const put = (root, files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), text); } };
const project = (git = true) => {
  const root = mkdtempSync(join(tmpdir(), 'agentic-map-'));
  put(root, {
    'src/a.mjs': "// The start: reads b and prints it.\nimport { b } from './b.mjs';\nimport React from 'react';\nimport { x } from '@scope/pkg/deep';\nexport const a = b;\n",
    'src/b.mjs': '/** What b is: a number. */\nexport const b = 2;\n',
    'src/c.jsx': "import { a } from './a';\nconst lazy = () => import('./b.mjs');\n",
    'app.py': '"""The app."""\nfrom pkg.mod import run\nimport os\nfrom . import helpers\n',
    'pkg/__init__.py': '', 'pkg/mod.py': '# Runs it.\ndef run(): pass\n',
    'README.md': '# Demo\n\nA small project for the map.\n',
    'docs/reports/page.html': '<html></html>', 'logo.png': 'not really a picture',
    'node_modules/dep/index.js': 'module.exports = 1;\n', '.hidden/x.mjs': 'export const x = 1;\n',
  });
  for (let i = 0; i < 25; i++) for (let j = 0; j < 4; j++) put(root, { [`tasks/t${i}/f${j}.txt`]: 'data\n' });
  if (git) { spawnSync('git', ['init', '-q'], { cwd: root }); writeFileSync(join(root, '.gitignore'), 'node_modules/\n'); }
  return root;
};

test('the map of a folder: its files as notes, what each imports (JS and Python), its packages, task data as one note, pages counted', () => {
  const root = project();
  const d = mapData(root);
  const ids = d.nodes.map((n) => n.id).sort();
  expect(ids).toEqual(['.gitignore', '.hidden/x.mjs', 'README.md', 'app.py', 'pkg/__init__.py', 'pkg/mod.py', 'src/a.mjs', 'src/b.mjs', 'src/c.jsx']);
  expect(d.edges).toEqual([['app.py', 'pkg/mod.py'], ['src/a.mjs', 'src/b.mjs'], ['src/c.jsx', 'src/a.mjs'], ['src/c.jsx', 'src/b.mjs']]);
  const by = Object.fromEntries(d.nodes.map((n) => [n.id, n]));
  expect(by['src/a.mjs'].desc).toBe('The start: reads b and prints it.');
  expect(by['src/b.mjs'].desc).toBe('What b is: a number.');
  expect(by['README.md'].desc).toBe('A small project for the map.');
  expect(by['src/a.mjs'].ext).toEqual(['@scope/pkg', 'react']);
  expect(by['app.py'].ext).toEqual(['os']);
  expect(by['src/a.mjs'].lines).toBe(6);
  expect(d.bulk).toEqual([{ id: 'tasks', count: 100 }]);
  expect(d.docs).toEqual({ reports: 1 });
  expect(d.skipped.binary).toBe(1); // logo.png
  expect(d.flow).toBe('folders');
  expect(d.of).toBe('folder');
  expect(d.git).toBe(true);
  expect(JSON.stringify(d)).not.toContain(homedir() + '/');
});

test('a folder that is not a repo is walked: no node_modules, no hidden folders', () => {
  const root = project(false);
  const { git, files } = listFiles(root);
  expect(git).toBe(false);
  expect(files).toContain('src/a.mjs');
  expect(files.some((f) => f.startsWith('node_modules/') || f.startsWith('.hidden/'))).toBe(false);
  expect(mapData(root).edges).toContainEqual(['src/a.mjs', 'src/b.mjs']);
});

test('describe and importsOf: the top comment, a #! line skipped; a path that is not there is no link', () => {
  expect(describe('#!/usr/bin/env bun\n// One.\n// Two.\n\n// Not this.\ncode()', 'x.mjs')).toBe('One. Two.');
  expect(describe('const x = 1; // later', 'x.mjs')).toBe('');
  expect(describe('# Title\n\nWords\nmore.', 'x.md')).toBe('Words more.');
  const has = new Set(['a/b.mjs', 'a/c/index.mjs']);
  expect(importsOf('a/x.mjs', "import './b'; import y from './c'; import z from './gone.mjs'; import fs from 'node:fs';", has)).toEqual({ to: ['a/b.mjs', 'a/c/index.mjs'], pkgs: ['node:fs'] });
});

test("Agentic Coder's own map: its flow chart, the seam's links, the Arena's tasks as one note each, no home path", () => {
  const d = mapData(mkdtempSync(join(tmpdir(), 'agentic-map-other-')), { of: 'agentic' });
  expect(d.of).toBe('agentic');
  expect(d.flow).toBe('agentic');
  expect(d.folderIsAgentic).toBe(false);
  expect(d.edges).toContainEqual(['terminal/src/agent/agent.mjs', 'models/index.mjs']);
  expect(d.edges).toContainEqual(['terminal/src/app/weights.mjs', 'terminal/src/app/map-hub.mjs']);
  expect(d.edges.some(([a, b]) => a.startsWith('terminal/') && b.startsWith('models/') && b !== 'models/index.mjs')).toBe(false); // the seam rule, seen from the map
  expect(d.bulk.map((b) => b.id)).toEqual(expect.arrayContaining(['models/evals/battle/work28', 'models/evals/battle/new28', 'models/evals/bench/tasks']));
  expect(d.nodes.length).toBeGreaterThan(500);
  expect(JSON.stringify(d)).not.toContain(homedir() + '/');
});

test('the hub serves the page and its data; the window has it in its rail under Code; the page\'s script parses and loads nothing from outside', async () => {
  const root = project();
  const s = startWeightsServer({ path: null, docsDir: null, port: 0, cwd: root });
  try {
    const base = s.url.replace(/\/$/, '');
    const r = await fetch(base + '/map');
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain("fetch('map.json?of=' + OF)");
    expect(html).not.toMatch(/<(script|link|img)[^>]+(src|href)="https?:/);
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    expect(() => new Function(script)).not.toThrow();
    const j = await (await fetch(base + '/map.json')).json();
    expect(j.edges).toContainEqual(['src/a.mjs', 'src/b.mjs']);
    const ac = await (await fetch(base + '/map.json?of=agentic')).json();
    expect(ac.flow).toBe('agentic');
  } finally { s.stop(); }
  const { PAGES } = await import('../src/window/places.mjs');
  expect(PAGES.map).toBe('/map');
  const src = readFileSync(join(import.meta.dir, '..', 'src', 'window', 'places.js'), 'utf8');
  const rail = src.slice(src.indexOf('const RAIL = ['), src.indexOf('const MOVED = ['));
  expect(rail).toContain("{ sec: 'Code', key: 'code' }, { codeat: true },\n    { id: 'p:map', ic: 'map', tx: 'Map' },\n    { sec: 'Automate'");
  expect(src).toMatch(/ map: \['Map', /);
  expect(src).toMatch(/\n    map: svg\(/);
});
