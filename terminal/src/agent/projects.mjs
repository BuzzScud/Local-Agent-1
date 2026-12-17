// Started in a folder that is not a project (the home folder, say), Agentic Coder can
// go into the project a request names: "fix the chart bug in MAIN2026".
import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, basename } from 'node:path';
import { isCodeProject } from '../flows/index.mjs';

// Folders never searched: the Mac's own, media, and build output.
const SKIP = new Set(['Library', 'Applications', 'Pictures', 'Music', 'Movies', 'Public', 'node_modules', 'dist', 'build']);

// Project folders under `root`, up to `depth` levels down. A project's own
// subfolders are not searched (MAIN2026/desks/chart is part of MAIN2026).
export function findProjects(root = homedir(), depth = 3) {
  const found = [];
  const walk = (dir, left) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.') || SKIP.has(e.name)) continue;
      const p = join(dir, e.name);
      if (isCodeProject(p)) found.push(p);
      else if (left > 1) walk(p, left - 1);
    }
  };
  walk(root, depth);
  return found;
}

const words = (s) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

// A folder name no sentence uses by chance: a digit, a dash, two words, capitals
// (MAIN2026, agentic-coder, Trading Lab). "prime" or "geometry" is an everyday word.
const distinctive = (name) => /[\d_\s-]/.test(name) || /[A-Z]/.test(name);

// The projects a request names: a path into one (~/Desktop/MAIN2026/...), or
// a folder name as a word ("MAIN2026", "coding code" for agentic-coder). An
// everyday word counts only when pointed at: "in prime", "the geometry folder".
export function projectsNamed(text, projects, cwd = homedir()) {
  for (const m of text.matchAll(/(?:^|\s)((?:~\/|\/|[\w.-]+\/)[^\s'"`]*)/g)) {
    const p = m[1].startsWith('~/') ? join(homedir(), m[1].slice(2)) : resolve(cwd, m[1]);
    const hit = projects.filter((d) => p === d || p.startsWith(`${d}/`)).sort((a, b) => b.length - a.length)[0];
    if (hit) return [hit];
  }
  const said = words(text);
  return projects.filter((d) => {
    const name = words(basename(d));
    if (name.trim().length < 3 || !said.includes(name)) return false;
    if (distinctive(basename(d))) return true;
    return new RegExp(` (in|into|inside|open|from)${name}| (the |my )?${name.trim()} (project|app|folder|repo|code|codebase) `).test(said);
  });
}

// The lines that only say where a dropped image is ("([Image #1] is ~/Desktop/Screenshot 2026-12-17 at
// 10.42.14 AM.png, dropped into the window.)"): they point at a file, not a folder to work in, and their
// folder is the Desktop itself. They go before the paths are read, so a start that dropped a screenshot
// of the app's own "Work in <project>?" box no longer asks to move there (17 Dec 2026).
const withoutImageNotes = (text) => String(text ?? '').replace(/\(\[Image #\d+\][^()]*\)/g, ' ');

// Folders a request names by their path, code project or not (4 Oct 2026: "the calculator… this folder?
// '/Users/<name>/Desktop/agent docs/forecast export work 3OCT'", asked from the home folder, where three
// checks are off). A path in quotes may hold spaces. Never the home folder, its Desktop, Documents or
// Downloads themselves, nor the folder you are in or one above it. A named file gives its folder.
export function foldersNamed(text, cwd = homedir(), home = homedir(), skip = null) {
  const found = [];
  const seen = new Set();
  const own = skip ? resolve(skip) : null; // the app's own folder: never offered (17 Dec 2026)
  const body = withoutImageNotes(text);
  const paths = [
    ...[...body.matchAll(/(['"`])((?:~|\/)[^'"`\n]+?)\1/g)].map((m) => m[2]),
    ...[...body.matchAll(/(?:^|\s)((?:~\/|\/)[^\s'"`]+)/g)].map((m) => m[1]),
  ];
  const tooBroad = new Set([home, join(home, 'Desktop'), join(home, 'Documents'), join(home, 'Downloads'), '/']);
  for (const raw of paths) {
    const typed = raw.replace(/[.,;:!?)]+$/, '');
    let p = typed.startsWith('~') ? join(home, typed.slice(1)) : resolve(cwd, typed);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (!st.isDirectory()) p = resolve(p, '..');
    if (seen.has(p) || tooBroad.has(p) || cwd === p || cwd.startsWith(`${p}/`) || (own && (p === own || p.startsWith(`${own}/`)))) continue;
    seen.add(p);
    found.push(p);
  }
  return found.slice(0, 4);
}
