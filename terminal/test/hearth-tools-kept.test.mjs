// On hearth every tool is offered from the first step and the list is sent the same at every step of a conversation
// (3 Dec 2026, the owner: "the agentic coder is waiting too long"). hearth's models write the tools at the very top of the
// prompt, so a list that moved (a group joining at its end, an MCP server joining because a word matched one of its
// tools, the Screen tool with the model's vision, the App tool with the mode) had the server read the whole conversation
// again: on Poseidon's seats 3-5 minutes for 50k tokens (its log that day: no seat shared the prompt's start). A tool
// kept in the list is still judged when it runs. One word of a tool's name no longer points a request at a server it
// does not name. Each request's line in activity/requests.jsonl says what the top of its prompt was (`top`).
// A conversation on the stand-in Ollama service (fake-ollama.mjs) with the stand-in MCP server (fake-mcp.mjs).
import { test, expect, afterAll } from 'bun:test';
import { mkdtempSync, realpathSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeMcpCommand } from './fake-mcp.mjs';

process.env.AGENTIC_HOME = mkdtempSync(join(tmpdir(), 'agentic-tools-kept-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
process.env.AGENTIC_REMOTE_KEYSTORE = 'file';
delete process.env.AGENTIC_TOOLS_ON_DEMAND;
const { Agent } = await import('../src/agent/agent.mjs');
const { systemPrompt } = await import('../src/agent/prompt.mjs');
const { topOf, activityDir } = await import('../src/agent/activity.mjs');
const { onDemandOf } = await import('../src/agent/tool-groups.mjs');
const { requestHits } = await import('../src/agent/mcp.mjs');
const { McpHub } = await import('../src/tools/mcp.mjs');
const store = await import('../src/app/mcp-store.mjs');
const { MODELS, DEFAULT_MODEL, setEndpoint, dropEndpoint } = await import('../../models/index.mjs');
const { fakeOllama } = await import('./fake-ollama.mjs');

const closing = [];
afterAll(async () => { for (const c of closing) await c(); });
const names = (tools) => (tools ?? []).map((t) => t.function.name);

// Four messages; between them what moved the list in real use: the model's vision comes on, the mode leaves Bypass, and
// a request names the MCP server (its tools are sent back for: the narrowed retry). → every chat request's body.
async function talk({ hearth, setting = 'auto' }) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'agentic-tools-kept-')));
  writeFileSync(join(cwd, 'notes.txt'), 'Hello world\n');
  const c = fakeMcpCommand({});
  const hub = new McpHub({ cwd, startMs: 5000, callMs: 5000, allowed: { print: () => null, remember: () => {} } });
  hub.configure([store.serverOf('shop', { command: c.command, args: c.args, env: c.env, sandbox: false })]);
  closing.push(() => hub.stopAll());
  const fake = await fakeOllama();
  closing.push(() => fake.close?.());
  setEndpoint(fake.url, { remote: true, kind: 'ollama', ollama: true, tools: true, model: 'coder:30b', label: 'svc', ...(hearth ? { hearth: true } : {}) });
  closing.push(() => dropEndpoint(fake.url));
  const agent = new Agent({ url: fake.url, model: MODELS[DEFAULT_MODEL], cwd, system: systemPrompt({ cwd, git: 'test' }), thinking: false, flows: false, verify: false, confirmPlan: false, way: 'model', web: { search: 'off', fetch: true }, mcp: hub, mode: 'bypass', ask: async () => ({ choice: 'yes' }) });
  agent.toolsOnDemand = setting;
  await agent.send('Read the file notes.txt');
  agent.canSee = true;
  agent.mode = 'ask';
  await agent.send('echo ok');
  await agent.send('What does the shop say about note 7?');
  await agent.send('Read the file notes.txt');
  const sent = fake.seen.filter((r) => r.path === '/api/chat' && r.body.tools?.length).map((r) => r.body);
  return { agent, sent };
}

test('on hearth: one tool list for the whole conversation, every tool and the MCP server in it from the first step', async () => {
  const { agent, sent } = await talk({ hearth: true });
  expect(sent.length).toBeGreaterThanOrEqual(8);
  expect(new Set(sent.map((b) => JSON.stringify(b.tools))).size).toBe(1);
  const first = names(sent[0].tools);
  expect(first).toEqual(expect.arrayContaining(['WebFetch', 'App']));
  // The MCP server is there from the first step through the Mcp tool's list, none of its tools by name (13 Dec 2026,
  // the owner's pick for hearth: "All behind one Mcp tool").
  expect(first).toContain('Mcp');
  expect(sent[0].tools.find((t) => t.function.name === 'Mcp').function.description).toContain('mcp__shop__');
  expect(first.some((n) => n.startsWith('mcp__shop__'))).toBe(false);
  expect(first).not.toContain('MoreTools');
  // the App tool stayed in the list after the mode left Bypass, and is refused there when it runs
  expect(agent.ownOn()).toBe(false);
  // a new conversation takes the list as things are now
  agent.reset();
  expect(names(agent.tools())).not.toContain('App');
});

test('on hearth "on" keeps tools on demand; "auto" is on demand on other services only', () => {
  expect(onDemandOf('auto', { remote: true, kind: 'ollama', hearth: true }, {})).toBe(false);
  expect(onDemandOf('on', { remote: true, kind: 'ollama', hearth: true }, {})).toBe(true);
  expect(onDemandOf('auto', { remote: true, kind: 'openai' }, {})).toBe(true);
  expect(onDemandOf('auto', { remote: true, kind: 'claude' }, {})).toBe(false);
  expect(onDemandOf('auto', { remote: true, hearth: true }, { AGENTIC_TOOLS_ON_DEMAND: 'on' })).toBe(true);
});

test('another service is as before: groups join on demand and the list follows what is on offer', async () => {
  const { sent } = await talk({ hearth: false });
  expect(names(sent[0].tools)).toContain('MoreTools');
  expect(names(sent[0].tools)).not.toContain('WebFetch');
  expect(new Set(sent.map((b) => JSON.stringify(b.tools))).size).toBeGreaterThan(1);
});

test('one word of a tool\'s name no longer points a request at a server it does not name; two words, its name or the server do', () => {
  const E = [['hearth', 'check_tool'], ['hearth', 'fix_pull_request'], ['hearth-factory', 'get_ready'], ['shop', 'get_ticket'], ['warehouse', 'stock_level']].map(([server, tool]) => ({ server, tool, name: `mcp__${server}__${tool}`, on: true }));
  const hits = (t) => requestHits(t, E).map((h) => `${h.server}:${h.tools.map((e) => e.tool).join('|')}`);
  expect(hits('double check all of your work')).toEqual([]);
  expect(hits('what does ticket 142 say')).toEqual([]);
  expect(hits('run the check tool')).toEqual(['hearth:check_tool']);
  expect(hits('use check_tool on it')).toEqual(['hearth:check_tool']);
  expect(hits('fix the pull request')).toEqual(['hearth:fix_pull_request']);
  expect(hits('stock level of mugs')).toEqual(['warehouse:stock_level']);
  expect(hits('what does shop ticket 142 say')).toEqual(['shop:get_ticket']);
  expect(hits('is the factory PR ready')).toEqual(['hearth-factory:get_ready']);
});

test('each request says what the top of its prompt was: the same tools and instructions give the same fingerprints', async () => {
  const tools = [{ type: 'function', function: { name: 'Read' } }];
  const msgs = [{ role: 'system', content: 'You are' }, { role: 'user', content: 'hi' }];
  const a = topOf(tools, msgs);
  expect(a).toEqual(topOf(tools, [...msgs, { role: 'user', content: 'more' }]));
  expect(a.tools).not.toBe(topOf([...tools, { type: 'function', function: { name: 'Write' } }], msgs).tools);
  expect(a.sys).not.toBe(topOf(tools, [{ role: 'system', content: 'You are not' }]).sys);
  expect(a.tools).toMatch(/^[0-9a-f]{8}$/);
  // the conversation's own steps on the stand-in wrote it to the activity log
  await talk({ hearth: true });
  const lines = readFileSync(join(activityDir(), 'requests.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.who === 'conversation');
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.at(-1).top).toEqual({ tools: expect.stringMatching(/^[0-9a-f]{8}$/), sys: expect.stringMatching(/^[0-9a-f]{8}$/) });
});

// Between messages (agent-room.mjs tidyBetween): elsewhere from 60% of the memory, where a service reads the tidied
// conversation while you read; on hearth from TIDY_EARLY under the request's line (7 Dec 2026 night; no-rereads.test.mjs). A tidy
// that changed it is read ahead even after an answer that didn't think (3 Dec 2026: 42 older runs of one command, about
// 28k tokens, were dropped between messages and nothing read it ahead, so the next message waited for the whole read).
test('on hearth a tidy between messages that changed the conversation says so, and what it changed is read ahead', async () => {
  const { BETWEEN_LATE, LATE_AT, TIDY_EARLY, tokensOf } = await import('../src/agent/agent-said.mjs');
  const url = 'http://127.0.0.1:9/kept-tidy';
  setEndpoint(url, { remote: true, kind: 'ollama', ollama: true, hearth: true, model: 'hearth' });
  const cmd = 'grep -rn "seats" web/src/employee';
  // share: of the room hearth works in (cleanCap: HEARTH_CLEAN_AT under the model's 100k)
  const fill = (a, share) => {
    a.messages.push({ role: 'user', content: 'find the seats' });
    const each = Math.floor((a.cleanCap * share * 3.6) / 6);
    for (let i = 0; i < 6; i++) {
      a.messages.push({ role: 'assistant', content: '', tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'Bash', arguments: JSON.stringify({ command: cmd }) } }] });
      a.messages.push({ role: 'tool', content: `run ${i}: `.padEnd(each, 'x'), tool_call_id: `c${i}` });
    }
    a.messages.push({ role: 'assistant', content: 'Found them.' });
    a.ctxUsed = Math.round(a.cleanCap * share) - a.messages.slice(-2).reduce((n, m) => n + tokensOf(m.content), 0);
    a.turn = { requestMsg: a.messages[0] };
  };
  const make = () => new Agent({ url, model: { ...MODELS[DEFAULT_MODEL], remote: { model: 'hearth' } }, cwd: realpathSync(tmpdir()), system: 'x', ctx: 100000, thinking: false, memory: false });
  const dropped = (a) => a.messages.filter((m) => String(m.content).startsWith('[older output removed')).length;
  // Not yet within TIDY_EARLY of the request's line, the reply's room counted (66%, and 70%): nothing changes, nothing to
  // read ahead.
  for (const share of [0.66, LATE_AT - TIDY_EARLY - 0.07]) {
    const early = make();
    fill(early, share);
    expect(await early.tidyBetween()).toBe(false);
    expect(dropped(early)).toBe(0);
  }
  // Nearly full, with older runs of the same command to drop: they go now (7 Dec 2026 night; from 5 Dec they stayed), and
  // what changed is read ahead (agent-work.mjs forces it on hearth when the tidy changed the conversation).
  const late = make();
  fill(late, LATE_AT - BETWEEN_LATE + 0.02);
  expect(await late.tidyBetween()).toBe(true);
  expect(dropped(late)).toBeGreaterThan(0);
  // read ahead: forced, it goes though the answer didn't think; not forced, as before
  const was = process.env.AGENTIC_WARM_NEXT;
  process.env.AGENTIC_WARM_NEXT = 'on';
  late.lastAsk = { thinking: false, tools: [], sampling: {} };
  late.messages.push({ role: 'user', content: 'next' }, { role: 'assistant', content: 'Done.' });
  expect(late.warmNext()).toBe(false);
  expect(late.warmNext({ force: true })).toBe(true);
  late.warmCtl?.abort();
  await late.warming;
  if (was === undefined) delete process.env.AGENTIC_WARM_NEXT; else process.env.AGENTIC_WARM_NEXT = was;
  dropEndpoint(url);
});

// An MCP server joined mid-conversation (/mcp, 5 Dec 2026): the top the last step sent is kept for the notes the next step may
// write first (agent-room.mjs fitContext, no-rereads.test.mjs); another service keeps nothing.
test('on hearth an MCP change mid-conversation keeps the top the server holds; elsewhere nothing is kept', async () => {
  for (const hearth of [true, false]) {
    const { agent } = await talk({ hearth });
    const sentTools = agent.lastAsk.tools;
    const sentSys = agent.lastSent.sys;
    const c = fakeMcpCommand({});
    agent.mcp.configure([store.serverOf('desk', { command: c.command, args: c.args, env: c.env, sandbox: false })]);
    agent.mcpStale = true;
    await agent.mcpTake();
    if (!hearth) { expect(agent.topBefore).toBe(null); continue; }
    expect(agent.topBefore).toEqual({ system: { role: 'system', content: sentSys }, tools: sentTools });
    expect(names(agent.tools())).not.toEqual(names(sentTools));
  }
});
