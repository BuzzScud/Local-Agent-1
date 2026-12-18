// The checkpoint of a long task on disk (src/agent/checkpoint.mjs): a plan update and a set of notes each
// write the folder's file, the next task writes over it, /clear clears it, and a write that fails is never a
// failed step over.
import { test, expect, beforeEach, afterEach } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveCheckpoint, readCheckpoint, clearCheckpoint, checkpointFile } from '../src/agent/checkpoint.mjs';

let oldHome, home;
beforeEach(() => { oldHome = process.env.AGENTIC_HOME; home = mkdtempSync(join(tmpdir(), 'agentic-checkpoints-')); process.env.AGENTIC_HOME = home; });
afterEach(() => { if (oldHome === undefined) delete process.env.AGENTIC_HOME; else process.env.AGENTIC_HOME = oldHome; rmSync(home, { recursive: true, force: true }); });

test('a checkpoint holds the request, the plan with its left count, the notes and the steps', () => {
  const file = saveCheckpoint({ cwd: '/Users/x/projects/demo', conversation: 'ab12cd34', request: 'make the report', todos: [{ text: 'read the data', status: 'done' }, { text: 'write the report', status: 'in_progress' }, { text: 'check it', status: 'pending' }], notes: 'GOAL: make the report', steps: 12 });
  expect(file).toBe(checkpointFile('/Users/x/projects/demo'));
  const text = readFileSync(file, 'utf8');
  expect(text).toContain('make the report');
  expect(text).toContain('- [x] read the data');
  expect(text).toContain('- [ ] write the report');
  expect(text).toContain('2 of 3 left');
  expect(text).toContain('GOAL: make the report');
  expect(text).toContain('Steps taken: 12');
  expect(readCheckpoint('/Users/x/projects/demo')).toBe(text);
});

test('the folder is the key: another folder has its own checkpoint, and the next task writes over it', () => {
  saveCheckpoint({ cwd: '/a/one', request: 'first task', steps: 1 });
  saveCheckpoint({ cwd: '/a/two', request: 'second task', steps: 2 });
  expect(readCheckpoint('/a/one')).toContain('first task');
  expect(readCheckpoint('/a/two')).toContain('second task');
  saveCheckpoint({ cwd: '/a/one', request: 'third task', steps: 3 });
  const text = readCheckpoint('/a/one');
  expect(text).toContain('third task');
  expect(text).not.toContain('first task');
});

test('a write that fails is said nowhere: null back, no throw, and a clear is quiet', () => {
  // checkpoints/ made a file instead of a folder, so the mkdir inside saveCheckpoint fails.
  writeFileSync(join(home, 'checkpoints'), 'not a dir');
  expect(saveCheckpoint({ cwd: '/a/one', request: 'x', steps: 1 })).toBe(null);
  expect(readCheckpoint('/a/one')).toBe(null);
  expect(() => clearCheckpoint('/a/one')).not.toThrow();
});