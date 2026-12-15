// CLAUDE.md imports AGENTS-DETAILS-MAP.md, not the whole AGENTS-DETAILS.md (about 80k tokens): the map must stay in step
// with the file it maps, and this app must still read the file itself through the map (its map with the rules, its
// matching parts with each request), as it did when CLAUDE.md imported it.
import { test, expect } from 'bun:test';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rulesMap, importedFiles, MAP_MARK } from '../src/agent/rule-imports.mjs';

const ROOT = join(import.meta.dir, '..', '..');

test('AGENTS-DETAILS-MAP.md is the map of AGENTS-DETAILS.md as it is now (bun run rules-map)', () => {
  const now = rulesMap('AGENTS-DETAILS.md', readFileSync(join(ROOT, 'AGENTS-DETAILS.md'), 'utf8'));
  expect(readFileSync(join(ROOT, 'AGENTS-DETAILS-MAP.md'), 'utf8')).toBe(now);
});

test('CLAUDE.md imports the map, and the map is small', () => {
  expect(readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8').trim().split('\n')).toEqual(['@AGENTS.md', '@AGENTS-DETAILS-MAP.md']);
  expect(readFileSync(join(ROOT, 'AGENTS-DETAILS-MAP.md'), 'utf8').length).toBeLessThan(12_000);
});

test('this app follows the map to the file it maps', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-map-'));
  const details = '# D\n\n## Part one\n\n- one\n\n## Part two\n\n- two\n';
  writeFileSync(join(dir, 'D.md'), details);
  writeFileSync(join(dir, 'D-MAP.md'), rulesMap('D.md', details));
  const claude = '@AGENTS.md\n@D-MAP.md\n';
  writeFileSync(join(dir, 'AGENTS.md'), 'rules');
  writeFileSync(join(dir, 'CLAUDE.md'), claude);
  const got = importedFiles(join(dir, 'CLAUDE.md'), claude, { home: dir });
  expect(got.map((f) => f.path)).toEqual([join(dir, 'AGENTS.md'), join(dir, 'D.md')]);
  expect(got[1].text).toBe(details.trim());
  expect(MAP_MARK.exec(rulesMap('D.md', details))[1]).toBe('D.md');
});
