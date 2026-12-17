// How fast each server reads, kept between sessions (16 Dec 2026): the first step of a session gets a reading time
// from the speed this server read at last time, instead of the window's bare "Waiting…".
import { test, expect, afterAll } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'ac-read-speed-'));
process.env.AGENTIC_HOME = home;
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { savedReadSpeed, saveReadSpeed } = await import('../src/agent/read-speed.mjs');
afterAll(() => rmSync(home, { recursive: true, force: true }));

test('a server and model\'s reading speed is kept, per server and model, and rewritten only when it moved', () => {
  const file = join(home, 'read-speeds.json');
  expect(savedReadSpeed('https://h.example/', 'm1')).toBe(null);
  saveReadSpeed('https://h.example/', 'm1', 3200.44, { now: 1 });
  expect(savedReadSpeed('https://h.example', 'm1')).toBe(3200.4);
  expect(savedReadSpeed('https://h.example', 'm2')).toBe(null);
  // within a tenth: not written again
  saveReadSpeed('https://h.example', 'm1', 3300, { now: 2 });
  expect(JSON.parse(readFileSync(file, 'utf8'))['https://h.example m1']).toEqual({ pps: 3200.4, at: 1 });
  saveReadSpeed('https://h.example', 'm1', 1500, { now: 3 });
  expect(savedReadSpeed('https://h.example', 'm1')).toBe(1500);
  // nothing kept for no speed or no server
  saveReadSpeed('', 'm1', 900);
  saveReadSpeed('https://h.example', 'm3', 0);
  expect(savedReadSpeed('https://h.example', 'm3')).toBe(null);
});
