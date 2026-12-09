// The third watched run of 4 Oct 2026 (Qwen3.6 on a service, from the repo): asked to analyze a
// calculator page, outline approaches and ask up to 5 questions, it answered a question of 30 Sep
// that one of Claude's notes quoted (the note was matched on the request's closing words alone, and
// sat after the request), asked nothing, wrote its page into the repo's own Desktop/ folder, sent a
// path to Map and a List of a file. The owner's picks: everything, questions as choices in the window
// (up to 5), new files on the Desktop unless the request says where (asked when unclear), "no, this is
// wrong" asks what is wrong, and Remember at four moments.
import { test, expect, beforeEach } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-run3-home-'));
process.env.AGENTIC_MEMORY_SAVE = 'off';
const { Agent } = await import('../src/agent/agent.mjs');
const { systemPrompt } = await import('../src/agent/prompt.mjs');
const { desktopDefault } = await import('../src/agent/tools.mjs');
const { topicOf, chasedQuestion, claudeText } = await import('../src/agent/claude-notes.mjs');
const { wantsQuestions, questionLines, askedQuestions, pageWrongQuestion } = await import('../src/agent/questions.mjs');
const { partFor, nearParts } = await import('../src/agent/ladder.mjs');
const { startFakeServer } = await import('./fake-server.mjs');
const { FakeEmbedder } = await import('./fake-embedder.mjs');
const { MODELS, DEFAULT_MODEL } = await import('../../models/index.mjs');

const model = MODELS[DEFAULT_MODEL];
const REQUEST = 'can you analyze the link : http://203.0.113.9:60011/index.html . i want you to learn everything you can about the math and formulas. Investigate the codebase and outline the best implementation approach, step-by-step (from the most comprehensive to the simplest). Ask me up to 5 clarifying questions about my specific requirements, user flow constraints, and edge cases to ensure we have a flawless implementation';
let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agentic-run3-'));
  writeFileSync(join(dir, 'package.json'), '{"name":"calc"}');
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src', 'math.mjs'), 'export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;\n');
  writeFileSync(join(dir, 'src', 'calc.mjs'), 'export const add = (a, b) => a + b;\n');
  writeFileSync(join(dir, 'notes.txt'), 'one\ntwo\n');
});
const agentOn = (url, extra = {}) => new Agent({ url, model, cwd: dir, system: systemPrompt({ cwd: dir, git: 'none' }), memory: false, flows: false, verify: false, mode: 'bypass', confirmPlan: false, way: 'model', hooks: [], ...extra });

test('notes are matched on what a request is about, marked as earlier, and a note\'s question taken for it is caught', () => {
  expect(topicOf(REQUEST)).toBe('can you analyze the link : http://203.0.113.9:60011/index.html . i want you to learn everything you can about the math and formulas.');
  expect(topicOf('Investigate the codebase and outline the best implementation approach.')).toBe('Investigate the codebase and outline the best implementation approach.'); // nothing else: as it was
  const note = 'Asked 30 Sep 2026: "how does agentic coder models update memory?" then "can we improve this?"';
  expect(chasedQuestion('The user wants to know "how does agentic coder models update memory?" based on the notes.', note, REQUEST)).toBe('how does agentic coder models update memory?');
  expect(chasedQuestion('The user wants to know "what formulas does the page use?"', note, REQUEST)).toBe('');
  expect(claudeText([{ id: 'n', name: 'n', type: 'project', part: note }])).toContain('a question or a request a note quotes was asked then, not now, so do not take it up');
});

test('with notes after it, the request comes again at the end; a request for questions gets the Ask note', async () => {
  const notes = mkdtempSync(join(tmpdir(), 'agentic-run3-notes-'));
  writeFileSync(join(notes, 'MEMORY.md'), '# notes\n- [Calculator math](calc-math.md) — the formulas of the calculator page and how they are checked\n');
  writeFileSync(join(notes, 'calc-math.md'), '---\nname: calc-math\ndescription: The math and formulas of the calculator page, how they are checked\nmetadata:\n  type: project\n---\n\nAsked 30 Sep 2026: "how does agentic coder models update memory?" The calculator formulas are checked against the exports.\n');
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-you-'));
  const fake = await startFakeServer([{ text: 'Here is the outline.' }]);
  try {
    const a = agentOn(fake.url, { memory: { embedder: new FakeEmbedder(), home, save: false, claude: { dir: notes, store: mkdtempSync(join(tmpdir(), 'agentic-run3-store-')) } }, home });
    await a.send(REQUEST);
    const sent = fake.requests.find((r) => r.stream).messages.find((m) => m.role === 'user').content;
    expect(sent).toContain("(From Claude's notes.");
    expect(sent).toContain(`(This message's request, the one to answer; what is above it is background: "${REQUEST.slice(0, 60)}`);
    expect(sent.lastIndexOf("This message's request")).toBeGreaterThan(sent.lastIndexOf('how does agentic coder models update memory'));
    expect(sent).toContain('The request asks for questions. Put them to the user with the Ask tool, never as text');
  } finally { await fake.close(); }
});

test('a note\'s question taken for the request: the next step brings the request back, once', () => {
  const a = agentOn('http://127.0.0.1:9');
  a.claudeSaid = 'From Claude\'s notes. Asked 30 Sep 2026: "how does agentic coder models update memory?"';
  a.turn = { request: REQUEST, task: REQUEST };
  const notes = [];
  a.on('note', (n) => notes.push(n.text));
  const line = a.noteChaseDue('The user wants to know "how does agentic coder models update memory?"');
  expect(line).toStartWith('(The question "how does agentic coder models update memory?" is quoted in Claude\'s notes from an earlier conversation; it is not this request, so leave it. This message\'s request: "can you analyze the link');
  expect(notes[0]).toContain("It took a question from Claude's notes for your request");
  expect(a.noteChaseDue('The user wants to know "how does agentic coder models update memory?"')).toBe('');
});

test('questions asked for go through Ask: up to 5; written as text they go back once; an Ask beside a question in the text is kept', async () => {
  expect(wantsQuestions(REQUEST)).toBe(true);
  expect(wantsQuestions('fix the cart total')).toBe(false);
  expect(questionLines('Outline…\n1. Which formulas matter most?\n2. Who uses the page?\nDone.')).toBe(2);
  expect(askedQuestions({ question: 'a?', more: [{ question: 'b?' }, { question: 'c?' }, { question: 'd?' }, { question: 'e?' }, { question: 'f?' }] }).map((q) => q.question)).toEqual(['a?', 'b?', 'c?', 'd?', 'e?']);
  const five = { question: 'Which formulas first?', options: ['All', 'Pricing'], more: ['Who uses it?', 'Which browsers?', 'Offline too?', 'How exact?'].map((q) => ({ question: q, options: ['Yes', 'No'] })) };
  const fake = await startFakeServer([
    { text: 'Approach A, then B.\n\n1. Which formulas matter most?\n2. Who uses the page?' },
    { text: 'Approach A, then B. Which do you prefer?', tool: { name: 'Ask', args: five } },
    { text: 'Thanks, building A.' },
  ]);
  const asked = [];
  try {
    const a = agentOn(fake.url, { ask: async (req) => { asked.push(req.args?.question); return { choice: 'answer', text: 'All' }; } });
    const notes = [];
    a.on('note', (n) => notes.push(n.text));
    await a.send(REQUEST);
    expect(notes).toContain('It wrote its questions as text; asked it to put them in the picker (Ask).');
    expect(fake.requests[1].messages.at(-1).content).toContain('Put them to the user with the Ask tool now');
    expect(asked).toEqual(['Which formulas first?', 'Who uses it?', 'Which browsers?', 'Offline too?', 'How exact?']);
  } finally { await fake.close(); }
});

test('Map takes a path for a part, and names the nearest parts when none fits', () => {
  const ladder = { parts: ['docs.md', 'terminal.md', 'terminal--src.md', 'terminal--src--agent.md', 'models.md', 'models--evals--battle--new28.md'].map((file) => ({ file })) };
  expect(partFor(ladder, 'docs/map/docs/tools.md')).toBe('docs');
  expect(partFor(ladder, 'terminal/src/agent/tools.mjs')).toBe('terminal--src--agent');
  expect(partFor(ladder, 'docs/map/terminal--src.md')).toBe('terminal--src');
  expect(partFor(ladder, 'nowhere')).toBeNull();
  expect(nearParts(ladder, 'agent tools')).toEqual(['terminal--src--agent', 'docs', 'terminal', 'models']);
});

test('a new file goes to the Desktop unless the request says where; a new code file in a code project is asked about', () => {
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home2-'));
  const at = (p, request = 'make a report', code = true) => desktopDefault(p, { cwd: dir, home, request, code });
  expect(at('report.html')).toEqual({ to: join(home, 'Desktop', 'report.html') });
  expect(at('Desktop/notes.md')).toEqual({ to: join(home, 'Desktop', 'notes.md') });
  expect(at('helper.mjs')).toEqual({ ask: true, name: 'helper.mjs' });
  expect(at('helper.mjs', 'make a helper', false)).toEqual({ to: join(home, 'Desktop', 'helper.mjs') }); // not a code project: the Desktop
  for (const [p, request] of [['src/new.mjs', 'x'], ['README.md', 'x'], ['notes.txt', 'x'], ['report.html', 'save report.html in this folder'], [join(dir, 'abs.html'), 'x'], ['~/x.html', 'x']]) expect(at(p, request)).toBeNull();
});

test('in a conversation: a page lands on the Desktop; a code file is not asked about: it stays in the project, and one line says so', async () => {
  const was = process.env.AGENTIC_DESKTOP_DEFAULT;
  process.env.AGENTIC_DESKTOP_DEFAULT = 'on';
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home3-'));
  mkdirSync(join(home, 'Desktop'));
  const fake = await startFakeServer([
    { tool: { name: 'Write', args: { path: 'report.html', content: '<p>the formulas</p>\n' } } },
    { tool: { name: 'Write', args: { path: 'helper.mjs', content: 'export const x = 1;\n' } } },
    { text: 'Done.' },
  ]);
  const asked = [];
  const notes = [];
  try {
    // Accept edits: nothing is asked where (9 Dec 2026, "make it automatic"); Bypass sends it to the Desktop (below).
    const a = agentOn(fake.url, { home, mode: 'edits', ask: async (req) => { asked.push(req.args?.question ?? req.name); return { choice: 'yes', text: 'yes' }; } });
    a.on('note', (n) => notes.push(n.text));
    await a.send('make a report page and a helper');
    expect(readFileSync(join(home, 'Desktop', 'report.html'), 'utf8')).toBe('<p>the formulas</p>\n');
    expect(existsSync(join(dir, 'report.html'))).toBe(false);
    expect(asked.filter((q) => /Where should/.test(String(q)))).toEqual([]);
    expect(existsSync(join(dir, 'helper.mjs'))).toBe(true);
    expect(existsSync(join(home, 'Desktop', 'helper.mjs'))).toBe(false);
    expect(notes).toContain('New file in this project: helper.mjs (beside its code). Say "on my Desktop" to put it there.');
  } finally { process.env.AGENTIC_DESKTOP_DEFAULT = was; await fake.close(); }
});

test('in Bypass permissions a code file is not asked about: it goes to the Desktop', async () => {
  const was = process.env.AGENTIC_DESKTOP_DEFAULT;
  process.env.AGENTIC_DESKTOP_DEFAULT = 'on';
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home4-'));
  mkdirSync(join(home, 'Desktop'));
  const fake = await startFakeServer([{ tool: { name: 'Write', args: { path: 'calc.mjs', content: 'export const y = 2;\n' } } }, { text: 'Done.' }]);
  const asked = [];
  try {
    const a = agentOn(fake.url, { home, ask: async (req) => { asked.push(req.args?.question ?? req.name); return { choice: 'yes', text: 'yes' }; } });
    await a.send('make a calculator module');
    expect(asked).toEqual([]);
    expect(readFileSync(join(home, 'Desktop', 'calc.mjs'), 'utf8')).toBe('export const y = 2;\n');
    expect(existsSync(join(dir, 'calc.mjs'))).toBe(false);
  } finally { process.env.AGENTIC_DESKTOP_DEFAULT = was; await fake.close(); }
});

test('"no, this is wrong" about a page asks what is wrong, then sends it back with that and the request', async () => {
  expect(pageWrongQuestion('math.html').options).toEqual(['Not what I asked', 'Parts are missing', 'Wrong place', 'It looks wrong']);
  const fake = await startFakeServer([{ tool: { name: 'Write', args: { path: 'math.html', content: '<p>memory</p>\n' } } }, { text: 'Saved math.html.' }, { text: 'Remade it.' }]);
  const asked = [];
  try {
    const a = agentOn(fake.url, { pageAsk: true, ask: async (req) => { asked.push(req.args?.question); return { choice: 'answer', text: /What is wrong/.test(req.args?.question) ? 'Not what I asked' : 'no this is wrong' }; } });
    await a.send('make a page of the calculator formulas, math.html');
    expect(asked.some((q) => /What is wrong with math\.html\?/.test(q))).toBe(true);
    const back = fake.requests.at(-1).messages.at(-1).content;
    expect(back).toContain('The user answered: no this is wrong');
    expect(back).toContain('What is wrong, in their words: Not what I asked');
    expect(back).toContain('Their request, to hold the page against: "make a page of the calculator formulas, math.html"');
  } finally { await fake.close(); }
});

test('a List of a file reads it; your answers to its questions bring a Remember line', async () => {
  const fake = await startFakeServer([{ tool: { name: 'List', args: { path: 'notes.txt' } } }, { tool: { name: 'Ask', args: { question: 'Which formulas?', options: ['All', 'Some'] } } }, { text: 'ok' }]);
  try {
    const home = mkdtempSync(join(tmpdir(), 'agentic-run3-me-'));
    const a = agentOn(fake.url, { memory: { home, recall: false }, home, ask: async () => ({ choice: 'answer', text: 'All' }) });
    const tools = [];
    a.on('tool', (e) => tools.push(e.name));
    await a.send('what is in notes.txt, and ask me which formulas');
    expect(tools).toContain('Read');
    const results = a.messages.filter((m) => m.role === 'tool' && !m.opening).map((m) => String(m.content));
    expect(results[0]).toContain('one');
    expect(results.find((r) => r.startsWith('The user answered: All'))).toContain('If one of these answers will hold next time too, save it with Remember: one short sentence.');
  } finally { await fake.close(); }
});

// 5 Oct 2026, the owner's session from the home folder in Bypass: "download it to my desktop". Qwen3.6 did not
// know the user's name and wrote /Users/Shared/Desktop/Thesis_API_Docs.html; the app made that folder, called the
// file "../Shared/Desktop/…", and the model rewrote it there three times.
test('a Desktop that is not this user\'s means their own, unless the request names that folder', () => {
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home4-'));
  const at = (p, request = 'download it to my desktop') => desktopDefault(p, { cwd: home, home, request, code: false });
  expect(at('/Users/Shared/Desktop/Thesis_API_Docs.html')).toEqual({ to: join(home, 'Desktop', 'Thesis_API_Docs.html'), notYours: '/Users/Shared/Desktop' });
  expect(at('/home/user/Desktop/api/tabs.md')).toEqual({ to: join(home, 'Desktop', 'api', 'tabs.md'), notYours: '/home/user/Desktop' });
  expect(at('/Users/yourname/Desktop/x.html')).toEqual({ to: join(home, 'Desktop', 'x.html'), notYours: '/Users/yourname/Desktop' });
  expect(at(join(home, 'Desktop', 'x.html'))).toBeNull(); // their own Desktop, by its full path
  expect(at('/Users/Shared/Desktop/x.html', 'save it in /Users/Shared/Desktop for everyone')).toBeNull();
  // A page or a document sent to a folder that is not the user's at all: their Desktop too (that session's first writes).
  expect(at('/Users/Shared/Thesis_API_Docs.md')).toEqual({ to: join(home, 'Desktop', 'Thesis_API_Docs.md'), notYours: '/Users/Shared' });
  expect(at('/tmp/page.html')).toEqual({ to: join(home, 'Desktop', 'page.html'), notYours: '/tmp' });
  expect(at('/Users/Shared/reports/x.html', 'put it in /Users/Shared/reports')).toBeNull(); // the request names it
  expect(at('/Users/Shared/tool.mjs')).toBeNull(); // not a page or a document
  expect(at('/Volumes/USB/report.html', 'save it to my USB drive')).toBeNull(); // a drive it was sent to
  expect(at(join(home, 'Documents', 'report.html'))).toBeNull(); // a folder of their own
});

test('in a conversation: the file lands on the real Desktop, and the model is told where it is', async () => {
  const was = process.env.AGENTIC_DESKTOP_DEFAULT;
  process.env.AGENTIC_DESKTOP_DEFAULT = 'on';
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home5-'));
  mkdirSync(join(home, 'Desktop'));
  const fake = await startFakeServer([
    { tool: { name: 'Write', args: { path: '/Users/agentic-nobody-here/Desktop/Thesis_API_Docs.html', content: '<p>the api</p>\n' } } },
    { text: 'It is on your Desktop.' }, { text: 'again' },
  ]);
  try {
    const a = agentOn(fake.url, { home, mode: 'bypass' });
    const notes = [];
    a.on('note', (e) => notes.push(e.text));
    await a.send('download it to my desktop');
    expect(readFileSync(join(home, 'Desktop', 'Thesis_API_Docs.html'), 'utf8')).toBe('<p>the api</p>\n');
    expect(existsSync('/Users/agentic-nobody-here')).toBe(false);
    const out = String(a.messages.filter((m) => m.role === 'tool' && !m.opening).pop().content);
    expect(out).toContain('Created ~/Desktop/Thesis_API_Docs.html');
    expect(out).toContain("(/Users/agentic-nobody-here/Desktop is not this user's Desktop, so the file is on their own Desktop: ~/Desktop/Thesis_API_Docs.html. Use that path from here on.)");
    expect(notes).toContain('/Users/agentic-nobody-here/Desktop is not your Desktop: written to your own Desktop, ~/Desktop/Thesis_API_Docs.html.');
    // In Bypass the request says where the user's own folders are.
    const sent = JSON.stringify(fake.requests.find((r) => r.stream && r.messages).messages);
    expect(sent).toContain(`The user's home folder is ${home}; their Desktop is ${join(home, 'Desktop')}.`);
  } finally { process.env.AGENTIC_DESKTOP_DEFAULT = was; await fake.close(); }
});

// The same session: it never opened the link. No web tool was called; a "mockup" of what the page might hold
// was written to three places, and the answer said it could not reach the internet.
test('a page the request names is read before anything is written about it, and an answer that never tried goes back', async () => {
  const { createServer } = await import('node:http');
  const site = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<html><body><main><h1>Thesis API</h1><p>POST /calculate takes a formula.</p></main></body></html>'); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${site.address().port}/api/docs`;
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home6-'));
  mkdirSync(join(home, 'Desktop'));
  const page = '<p>POST /calculate takes a formula.</p>\n';
  const fake = await startFakeServer([
    { tool: { name: 'Write', args: { path: 'docs.html', content: '<p>a mockup</p>\n' } } },
    { text: 'I cannot access external URLs.' },
    { tool: { name: 'WebFetch', args: { url } } },
    { tool: { name: 'Write', args: { path: 'docs.html', content: page } } },
    { text: 'The page is read and saved.' }, { text: 'again' },
  ]);
  try {
    const a = agentOn(fake.url, { home, mode: 'bypass', hooks: ['look-first'], web: { search: 'off', fetch: true } });
    const notes = [];
    a.on('note', (e) => notes.push(e.text));
    await a.send(`scrape everything on ${url} and save it`);
    const tool = a.messages.filter((m) => m.role === 'tool' && !m.opening).map((m) => String(m.content));
    // The write before the page was read did not happen, and said why.
    expect(tool[0]).toContain(`Nothing was written: you have not read ${url} yet. WebFetch is one of your tools`);
    expect(notes.some((t) => t.includes(`It began to write before reading ${url}`))).toBe(true);
    // The answer that never tried went back once, with the tool to use.
    const back = a.messages.filter((m) => m.role === 'user' && String(m.content).includes('You answered without reading'));
    expect(back).toHaveLength(1);
    expect(String(back[0].content)).toContain('do not say you cannot reach the internet without trying');
    // After the fetch, the write goes through.
    expect(tool.some((t) => t.includes('POST /calculate takes a formula'))).toBe(true);
    expect(readFileSync(join(dir, 'docs.html'), 'utf8')).toBe(page);
    expect(a.messages.at(-1).content).toBe('The page is read and saved.');
  } finally { await fake.close(); site.close(); }
});

// 18 Oct 2026, the owner, after the same slip with ssh: an answer that ends with a question to the user ended the
// message before the send-back above was looked at, so a page never tried went unread.
test('an answer that asks the user about a page it never tried goes back to read it first', async () => {
  const { createServer } = await import('node:http');
  const site = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<html><body><main><h1>Thesis API</h1><p>POST /calculate takes a formula.</p></main></body></html>'); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${site.address().port}/api/docs`;
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home8-'));
  const fake = await startFakeServer([
    { text: "I can't open web pages from here. Could you paste the page's text, or tell me what you need from it?" },
    { tool: { name: 'WebFetch', args: { url } } },
    { text: 'The page says POST /calculate takes a formula.' }, { text: 'again' },
  ]);
  try {
    const a = agentOn(fake.url, { home, mode: 'bypass', hooks: ['look-first'], web: { search: 'off', fetch: true } });
    const notes = [];
    a.on('note', (e) => notes.push(e.text));
    await a.send(`what does ${url} say about calculate?`);
    const back = a.messages.filter((m) => m.role === 'user' && String(m.content).includes('You answered without reading'));
    expect(back).toHaveLength(1);
    expect(notes).toContain(`It answered without reading ${url}; told it to read the page with WebFetch.`);
    expect(a.messages.filter((m) => m.role === 'tool' && !m.opening).some((m) => String(m.content).includes('POST /calculate takes a formula'))).toBe(true);
    expect(a.messages.at(-1).content).toBe('The page says POST /calculate takes a formula.');
  } finally { await fake.close(); site.close(); }
});

test('a command that names a Desktop that is not this user\'s runs with their own, and says so', async () => {
  const was = process.env.AGENTIC_DESKTOP_DEFAULT;
  process.env.AGENTIC_DESKTOP_DEFAULT = 'on';
  const home = mkdtempSync(join(tmpdir(), 'agentic-run3-home7-'));
  mkdirSync(join(home, 'Desktop'));
  const fake = await startFakeServer([
    { tool: { name: 'Bash', args: { command: 'echo saved > /Users/agentic-nobody-here/Desktop/out.txt' } } },
    { text: 'Saved.' }, { text: 'again' },
  ]);
  try {
    const a = agentOn(fake.url, { home, mode: 'bypass' });
    await a.send('save the word saved on my desktop');
    expect(readFileSync(join(home, 'Desktop', 'out.txt'), 'utf8')).toBe('saved\n');
    const out = String(a.messages.filter((m) => m.role === 'tool' && !m.opening).pop().content);
    expect(out).toStartWith(`(/Users/agentic-nobody-here/Desktop is not this user's Desktop; the command ran with their own, ${join(home, 'Desktop')}.`);
  } finally { process.env.AGENTIC_DESKTOP_DEFAULT = was; await fake.close(); }
});
