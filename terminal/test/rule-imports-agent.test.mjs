// A whole message on a stand-in model (10 Dec 2026): the parts of a long imported rules file that fit the request ride
// with it, the file's map is in the instructions, and a subfolder's own rules come with the first file read there.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.AGENTIC_HOME = mkdtempSync(join(tmpdir(), 'agentic-rule-imports-home-'));
const { systemPrompt, projectNotes, notesRoom } = await import('../src/agent/prompt.mjs');
const { Agent } = await import('../src/agent/agent.mjs');
const { startFakeServer } = await import('./fake-server.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../../models/index.mjs');

test('a request brings the parts of the long import it is about; a subfolder\'s rules come with the first read there', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rule-imports-agent-'));
  const proj = join(home, 'proj');
  mkdirSync(join(proj, 'web'), { recursive: true });
  writeFileSync(join(proj, 'AGENTS.md'), '# Proj\nRun the tests.');
  writeFileSync(join(proj, 'CLAUDE.md'), '@AGENTS.md\n@DETAILS.md');
  const filler = Array.from({ length: 60 }, (_, i) => `## Topic ${i}\n- **Item ${i}.** ${'plain filler words go here '.repeat(30)}`).join('\n\n');
  writeFileSync(join(proj, 'DETAILS.md'), `# Details\n\n${filler}\n\n## The tab strip\n- **Colours.** A stopped tab is red, one that waits on you yellow, a done one green.\n`);
  writeFileSync(join(proj, 'web', 'AGENTS.md'), 'Web: use pnpm here.');
  writeFileSync(join(proj, 'web', 'page.js'), 'export const x = 1;\n');
  const fake = await startFakeServer([{ tool: { name: 'Read', args: { path: 'web/page.js' } } }, { text: 'Red means stopped.' }]);
  try {
    const notes = projectNotes(proj, notesRoom(), { memory: false, home }).text;
    expect(notes).toContain('- The tab strip (');
    const a = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd: proj, system: systemPrompt({ cwd: proj, git: 'none', notes }), memory: false, flows: false, verify: false, way: 'app', hooks: [], mode: 'edits', checkIns: false, confirmPlan: false });
    a.look = 'off';
    a.memory = { home }; // where the rules' home is, for the test (no memory is read or saved: recall is off)
    a.memory.recall = false;
    await a.send('what does a red tab colour mean, and a green one?');
    const chats = fake.requests.filter((q) => q.stream);
    const first = chats[0].messages;
    const request = first.filter((m) => m.role === 'user').at(-1).content;
    expect(request).toContain('(Your rules, the parts for this request:\nFrom ~/proj/DETAILS.md (the parts that fit this request):\n## The tab strip\n- **Colours.** A stopped tab is red');
    expect(request).not.toContain('Item 3.');
    const second = JSON.stringify(chats[1].messages);
    expect(second).toMatch(/proj\/web\/AGENTS\.md \(the rules for [^)]*proj\/web, read now that you work there\)/);
    expect(second.match(/read now that you work there/g)).toHaveLength(1); // once a conversation
    expect(second).toContain('Web: use pnpm here.');
  } finally { await fake.close(); }
});
