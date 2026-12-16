// Archiving and deleting conversations (src/app/store.mjs): archive moves a conversation's file into an
// archive/ subfolder (off the start page, kept for /archived), restore brings it back, delete removes it for
// good. The archive/ folder is never in the active list: listSessions reads only the .json files of the
// session dir, so the subfolder is invisible to it.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const unitHome = mkdtempSync(join(tmpdir(), 'agentic-archive-delete-'));
process.env.AGENTIC_HOME = join(unitHome, 'home');
const { saveSession, listSessions, listArchivedSessions, archiveSession, restoreSession, deleteSession, archiveDirOf, sessionsDirOf } = await import('../src/app/store.mjs');
const { HOME } = await import('../../models/index.mjs');

const msgs = (n) => [{ role: 'system', content: 'sys' }, ...Array.from({ length: n }, (_, i) => [{ role: 'user', content: `ask ${i}` }, { role: 'assistant', content: `answer ${i}` }]).flat()];
const folder = (...p) => { const f = join(unitHome, ...p); mkdirSync(f, { recursive: true }); return f; };
const ids = (s) => s.map((c) => c.id).sort();

test('the tests run in a throwaway home', () => {
  expect(HOME.startsWith(unitHome)).toBe(true);
});

test('archive moves a conversation into archive/, off the active list', () => {
  const cwd = folder('shop');
  saveSession(cwd, '2026-12-01T10-00-00-000Z', { title: 'fix the cart', messages: msgs(2) });
  saveSession(cwd, '2026-12-02T10-00-00-000Z', { title: 'write the docs', messages: msgs(1) });
  expect(ids(listSessions(cwd))).toEqual(['2026-12-01T10-00-00-000Z', '2026-12-02T10-00-00-000Z']);

  // Archive one: it leaves the active list and appears in the archive.
  expect(archiveSession(cwd, '2026-12-01T10-00-00-000Z')).toBe(true);
  expect(ids(listSessions(cwd))).toEqual(['2026-12-02T10-00-00-000Z']);
  expect(ids(listArchivedSessions(cwd))).toEqual(['2026-12-01T10-00-00-000Z']);
  // The file is in the archive/ subfolder, not the session dir.
  expect(existsSync(join(sessionsDirOf(cwd), '2026-12-01T10-00-00-000Z.json'))).toBe(false);
  expect(existsSync(join(archiveDirOf(cwd), '2026-12-01T10-00-00-000Z.json'))).toBe(true);
  // Archiving it again does nothing.
  expect(archiveSession(cwd, '2026-12-01T10-00-00-000Z')).toBe(false);
  // The archive keeps the conversation's title and turns.
  expect(listArchivedSessions(cwd)[0].title).toBe('fix the cart');
  expect(listArchivedSessions(cwd)[0].turns).toBe(2);
});

test('restore brings an archived conversation back to the active list', () => {
  const cwd = folder('shop');
  saveSession(cwd, '2026-12-01T10-00-00-000Z', { title: 'fix the cart', messages: msgs(2) });
  saveSession(cwd, '2026-12-02T10-00-00-000Z', { title: 'write the docs', messages: msgs(1) });
  expect(archiveSession(cwd, '2026-12-01T10-00-00-000Z')).toBe(true);
  // Restore it: back in the active list, out of the archive.
  expect(restoreSession(cwd, '2026-12-01T10-00-00-000Z')).toBe(true);
  expect(ids(listSessions(cwd))).toEqual(['2026-12-01T10-00-00-000Z', '2026-12-02T10-00-00-000Z']);
  expect(ids(listArchivedSessions(cwd))).toEqual([]);
  // Restoring one that is not archived does nothing.
  expect(restoreSession(cwd, '2026-12-02T10-00-00-000Z')).toBe(false);
});

test('delete removes a conversation for good, whether active or archived', () => {
  const cwd = folder('shop');
  saveSession(cwd, '2026-12-01T10-00-00-000Z', { title: 'fix the cart', messages: msgs(2) });
  saveSession(cwd, '2026-12-02T10-00-00-000Z', { title: 'write the docs', messages: msgs(1) });
  // Delete the active one: gone from the active list.
  expect(deleteSession(cwd, '2026-12-01T10-00-00-000Z')).toBe(true);
  expect(ids(listSessions(cwd))).toEqual(['2026-12-02T10-00-00-000Z']);
  // Delete the archived one: gone from the archive.
  expect(archiveSession(cwd, '2026-12-02T10-00-00-000Z')).toBe(true);
  expect(deleteSession(cwd, '2026-12-02T10-00-00-000Z')).toBe(true);
  expect(ids(listSessions(cwd))).toEqual([]);
  expect(ids(listArchivedSessions(cwd))).toEqual([]);
  // Deleting one that is not there does nothing.
  expect(deleteSession(cwd, '2026-12-03T10-00-00-000Z')).toBe(false);
});

test('archiveDirOf is the archive/ subfolder of the session dir', () => {
  const cwd = folder('shop');
  expect(archiveDirOf(cwd)).toBe(join(sessionsDirOf(cwd), 'archive'));
});