// bun run rules-map: AGENTS-DETAILS-MAP.md from AGENTS-DETAILS.md (rule-imports.mjs rulesMap). CLAUDE.md imports the map,
// so Claude Code reads its headings at the start instead of the whole file.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rulesMap } from '../src/agent/rule-imports.mjs';

const root = join(import.meta.dir, '..', '..');
const map = rulesMap('AGENTS-DETAILS.md', readFileSync(join(root, 'AGENTS-DETAILS.md'), 'utf8'));
writeFileSync(join(root, 'AGENTS-DETAILS-MAP.md'), map);
console.log(`AGENTS-DETAILS-MAP.md: ${map.split('\n').length} lines, ${Math.round(map.length / 1000)}k characters`);
