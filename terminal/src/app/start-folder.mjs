// Where to start (2 Oct 2026, the owner's ask). `coding` typed in the home folder, where a new
// Terminal window opens, first asked which folder to work in: the home folder or Agentic
// Coder's own (the repo the launcher passes); since 9 Dec 2026 it picks by itself (autoStartFolder). From the home folder a run once guessed a
// notes.txt, and Read found one seven folders down in a test project. Typed anywhere else,
// or with -c, --resume or --folder, nothing is asked. The safety check then asks about the
// folder picked (cli.jsx), and a restart after /update comes back to it (--folder).
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { findRepo } from './update.mjs';
import { listSessions } from './store.mjs';
import { isTrusted } from './trust.mjs';
import { noted } from '../quiet.mjs';

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
const short = (p, home) => (p === home ? '~' : p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);

// The folder coding starts in when none is named (14 Oct 2026, the owner's ask: "make sure that the default
// folder is always the desktop"): settings.json "startFolder" (~/Desktop; ~ and a path under the home folder
// work), wherever coding was typed, so the home-folder question above is not asked either. --folder still
// wins: the Dock app's pick or a dropped folder, a restart after /update, "Open another folder…". Unset, or
// not a folder: where coding was typed, as before (the tests, which run in folders of their own).
export function startFolderOf(settings, { home = homedir(), cwd = process.cwd() } = {}) {
  const want = typeof settings?.startFolder === 'string' ? settings.startFolder.trim() : '';
  if (!want) return cwd;
  const at = resolve(home, want.replace(/^~(?=\/|$)/, home));
  try { return statSync(at).isDirectory() ? at : cwd; } catch { return cwd; }
}

// The folders to offer, [{ path, shown, what, good }], or null when nothing is asked. Compared with
// links resolved (a Terminal's folder is the real path); offered as spelled, so the start page
// still shows them under ~.
export function startFolders(opts, { home = homedir(), repo = findRepo() } = {}) {
  if (opts.continueLast || opts.resumeId || opts.folder) return null;
  if (!repo || real(opts.cwd) !== real(home) || real(repo) === real(home)) return null;
  return [
    { path: home, shown: '~', what: 'your home folder', good: 'general questions, Desktop files' },
    { path: repo, shown: short(repo, home), what: 'Agentic Coder', good: 'its code, tests and docs' },
  ];
}

// What the app already knows of a folder, for its door (folder-page.jsx): the conversations had there,
// when the last one was, the newest few (their titles), and whether a yes covers it (then no safety check
// follows). All from the app's own records: nothing in the folder is read before the safety check.
export function folderFacts(f, { sessions = listSessions, trusted = isTrusted } = {}) {
  const list = sessions(f.path);
  return { ...f, convs: list.length, last: list[0]?.updated ?? null, recent: list.slice(0, 12), trusted: trusted(f.path) };
}

// A row of the menu: the folder as you would type it, then what it is.
export const folderOption = (f) => `${f.shown} · ${f.what}`;

// Not asked any more (9 Dec 2026, the owner: "when it asks where to work, can we make it automatic?"): it starts in
// the folder you last worked in (last-folder in the app's folder: written at each start, and by the Dock app), when
// that is still a folder; else the first one offered, your home folder (the question's own first answer).
// { path, why }: why is 'last' or 'home', for the line that says where it started.
export function autoStartFolder(folders, { last = null } = {}) {
  const at = typeof last === 'string' ? last.trim().replace(/(.)\/+$/, '$1') : '';
  try { if (at && statSync(at).isDirectory()) return { path: at, why: 'last' }; } catch {}
  return { path: folders[0].path, why: 'home' };
}
// The last folder worked in: the Dock app's double-click opens it too (app/agentic-coder.applescript).
export const lastFolderFile = (appHome) => join(appHome, 'last-folder');
export function readLastFolder(appHome) { try { return readFileSync(lastFolderFile(appHome), 'utf8').trim() || null; } catch { return null; } }
export function saveLastFolder(appHome, at) { try { mkdirSync(appHome, { recursive: true }); writeFileSync(lastFolderFile(appHome), at); } catch (e) { noted('start-folder mkdirSync', e); } }
