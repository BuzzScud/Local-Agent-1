// Debugging tools (the extra tool kinds, tools-defs.mjs DEBUG): the end of a log and what is
// new in it, a traced run, an expression evaluated in the project, the traffic a run makes,
// coverage, a CPU or heap profile, crash reports, a saved and replayed failure, a bisect,
// and a Node/Bun debugger driven over the Chrome DevTools protocol (breakpoints, stepping,
// looking at variables while it is paused).
//
// Commands run through runCommand (tools/run.mjs), the door Bash goes through, so the sandbox
// and the fences hold. The debugger is the one stateful thing: one program at a time, started
// with --inspect, talked to over its inspector socket.
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { readFileSync, existsSync, statSync, readdirSync, writeFileSync, mkdirSync, rmSync, unlinkSync, openSync, readSync, closeSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCommand } from './run.mjs';
import { projectPath } from './fileops.mjs';

export const DEBUG = new Set(['LogTail', 'TraceRun', 'EvalRepl', 'NetworkLog', 'Coverage', 'Profiler', 'HeapProfile', 'StackTrace', 'CrashReport', 'Reproduce', 'BisectBug', 'Debugger', 'Breakpoint', 'InspectVar', 'WatchExpr']);
// The ones that only look (permissions.mjs lets them read, as Read reads inside the project).
export const DEBUG_LOOKS = new Set(['LogTail', 'StackTrace', 'CrashReport']);
export const DEBUG_RUNS = new Set(['TraceRun', 'EvalRepl', 'NetworkLog', 'Coverage', 'Profiler', 'HeapProfile', 'Reproduce', 'BisectBug', 'Debugger']);
// The three that work on a debugger session the Debugger tool started (it is the gated one).
export const DEBUG_SESSION = new Set(['Breakpoint', 'InspectVar', 'WatchExpr']);

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const capLines = (lines, max = 150) => (lines.length > max ? [...lines.slice(0, max), `… and ${lines.length - max} more lines`] : lines);

// ---- LogTail: the end of a log, and what is new in it since the last look ----
// Where each log was last looked at, by its real path: { size }.
const tailSeen = new Map();

async function logTail(args, cwd, { signal } = {}) {
  const given = String(args.path ?? '').trim();
  if (!given) return { text: 'LogTail needs "path": the log file.', error: true };
  const pp = given.startsWith('/') ? { abs: resolve(given) } : projectPath(cwd, given);
  if (pp.error) return { text: pp.error, error: true };
  if (!existsSync(pp.abs) || !statSync(pp.abs).isFile()) return { text: `There is no file ${given}.`, error: true };
  const size = statSync(pp.abs).size;
  const seen = tailSeen.get(pp.abs);
  tailSeen.set(pp.abs, size);
  const readFrom = (from, to) => {
    const fd = openSync(pp.abs, 'r');
    try {
      const buf = Buffer.alloc(Math.max(0, to - from));
      if (!buf.length) return '';
      readSync(fd, buf, 0, buf.length, from);
      return buf.toString('utf8');
    } finally { closeSync(fd); }
  };
  let text;
  if (seen == null || size < seen) {
    // First look (or the log was rotated): the last part of it.
    const want = Math.max(1, Math.min(500, Number(args.lines) || 30));
    text = size <= 2_000_000 ? readFileSync(pp.abs, 'utf8') : readFrom(size - 2_000_000, size);
    const lines = text.replace(/\n$/, '').split('\n');
    text = lines.slice(-want).join('\n');
    tailSeen.set(pp.abs, size);
    return { text: text ? `${given}, the last lines:\n${capLines(text.split('\n'), 100).join('\n')}` : `${given} is empty.` };
  }
  // What is new since the last look; follow waits a little for more.
  let fresh = '';
  const waitMs = Math.max(0, Math.min(10_000, Number(args.wait) || (args.follow === true ? 3000 : 0)));
  const t0 = Date.now();
  const grow = () => {
    let now = size;
    try { now = statSync(pp.abs).size; } catch { return ''; }
    if (now > size) {
      const out = readFrom(size, now);
      tailSeen.set(pp.abs, now);
      return out;
    }
    return '';
  };
  fresh = grow();
  while (!fresh && waitMs && Date.now() - t0 < waitMs && !signal?.aborted) {
    await new Promise((r) => setTimeout(r, 250));
    fresh = grow();
  }
  if (!fresh) return { text: `${given}: nothing new since the last look.` };
  const find = typeof args.find === 'string' ? args.find.trim().toLowerCase() : '';
  let lines = fresh.replace(/\n$/, '').split('\n');
  if (find) lines = lines.filter((l) => l.toLowerCase().includes(find));
  const now = tailSeen.get(pp.abs);
  return { text: `${given}, ${now - size} new byte${now - size === 1 ? '' : 's'}${find ? ` matching "${args.find}"` : ''}:\n${capLines(lines, 150).join('\n')}` };
}

// ---- TraceRun: a run with its steps traced ----
async function traceRun(args, cwd, { signal, bypass = false } = {}) {
  const command = String(args.command ?? '').trim();
  if (!command) return { text: 'TraceRun needs "command": what to run traced.', error: true };
  const mode = String(args.mode ?? 'shell');
  const timeoutMs = Math.max(1000, Math.min(600_000, (Number(args.timeout) || 120) * 1000));
  let full = command;
  if (mode === 'node') full = `NODE_OPTIONS='--trace-warnings --unhandled-rejections=strict --trace-events-enabled' ${command}`;
  else if (mode !== 'shell') return { text: `TraceRun mode is "shell" (every command, traced) or "node" (warnings and unhandled rejections); not "${mode}".`, error: true };
  const r = await runCommand(`bash -x -c ${shq(full)}`, { cwd, timeoutMs, maxLines: 250, signal, ...(bypass ? { sandbox: false } : {}) });
  const body = r.lines.join('\n');
  return { text: `${body || '(no output)'}\n(exit code ${r.code}${r.timedOut ? ', stopped' : ''})`, ...(r.code !== 0 && !r.timedOut ? { error: true } : {}) };
}

// ---- EvalRepl: one expression or snippet, run in the project ----
async function evalRepl(args, cwd, { signal, bypass = false } = {}) {
  const code = String(args.code ?? '');
  const file = String(args.file ?? '').trim();
  if (!code.trim() && !file) return { text: 'EvalRepl needs "code" (a snippet to run) or "file" (a file in the project to run).', error: true };
  const runtime = String(args.runtime ?? 'bun');
  if (!['bun', 'node'].includes(runtime)) return { text: `EvalRepl runtime is "bun" or "node"; not "${runtime}".`, error: true };
  let target;
  if (file) {
    const pp = projectPath(cwd, file);
    if (pp.error) return { text: pp.error, error: true };
    if (!existsSync(pp.abs)) return { text: `There is no ${file}.`, error: true };
    target = pp.abs;
  } else {
    target = join(tmpdir(), `agentic-eval-${Date.now()}.${runtime === 'bun' ? 'ts' : 'mjs'}`);
    writeFileSync(target, code.endsWith('\n') ? code : `${code}\n`);
  }
  try {
    const timeoutMs = Math.max(1000, Math.min(300_000, (Number(args.timeout) || 60) * 1000));
    const r = await runCommand(`${shq(runtime)} ${shq(target)}`, { cwd, timeoutMs, maxLines: 150, signal, ...(bypass ? { sandbox: false } : {}) });
    const body = r.lines.join('\n');
    return { text: `${body || '(no output)'}\n(exit code ${r.code})`, ...(r.code !== 0 ? { error: true } : {}) };
  } finally {
    if (!file) { try { unlinkSync(target); } catch {} }
  }
}
// ---- crash reports (macOS) ----
const crashDirs = () => [join(homedir(), 'Library', 'Logs', 'DiagnosticReports'), '/Library/Logs/DiagnosticReports'].filter((d) => existsSync(d));

const crashFiles = (procFilter) => {
  const out = [];
  for (const dir of crashDirs()) {
    let entries;
    try { entries = readdirSync(dir); } catch { continue; }
    for (const name of entries) {
      if (!/\.(ips|crash|spin|diag)$/.test(name)) continue;
      if (procFilter && !name.toLowerCase().includes(procFilter.toLowerCase())) continue;
      const abs = join(dir, name);
      try { out.push({ abs, name, mtime: statSync(abs).mtimeMs }); } catch { /* gone while we looked */ }
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
};

// An .ips report: a JSON header on its first line, a JSON body after it (the older .crash is
// plain text). → { header, body } or { text }.
function parseIps(abs) {
  const text = readFileSync(abs, 'utf8');
  const nl = text.indexOf('\n');
  if (nl < 0) return { text };
  try {
    return { header: JSON.parse(text.slice(0, nl)), body: JSON.parse(text.slice(nl + 1)) };
  } catch {
    return { text };
  }
}

// The story of a crash body, in lines: what failed, where, the frames of the faulting thread.
function crashStory(body) {
  const lines = [];
  const proc = body?.procName;
  if (proc) lines.push(`process: ${proc}${body.pgrp ? ` (pid ${body.pid})` : ''}`);
  if (body?.bug_type) lines.push(`bug type: ${body.bug_type}`);
  const exc = body?.exception;
  if (exc) {
    lines.push(`exception: ${exc.type ?? '?'}${exc.signal ? ` (signal ${exc.signal})` : ''}`);
    if (exc.subtype) lines.push(`subtype: ${exc.subtype}`);
  }
  const term = body?.termination;
  if (term) lines.push(`termination: ${term.namespace ?? ''}${term.namespace ? ': ' : ''}${term.reason ?? ''}`.trim());
  const faulting = body?.faultingThread;
  const threads = body?.threads ?? [];
  const used = body?.usedImages ?? [];
  if (typeof faulting === 'number' && threads[faulting]) {
    lines.push(`faulting thread ${faulting}, its first frames:`);
    for (const f of threads[faulting].frames?.slice(0, 15) ?? []) {
      const image = used[f.imageIndex]?.name ?? '?';
      const sym = f.symbol ? ` ${f.symbol} + ${f.symbolLocation ?? ''}` : '';
      lines.push(`  ${image}  ${f.imageOffset ?? ''}${sym}`);
    }
  }
  return lines;
}

// ---- NetworkLog: the traffic a run makes, through a small proxy of our own ----
// One proxy at a time: plain HTTP goes through it and is logged whole; HTTPS is a CONNECT
// tunnel, so only its host and port are seen (nothing is decrypted).
let netLog = null; // { server, entries, seen, port }

async function networkLog(args) {
  const action = String(args.action ?? 'start');
  if (action === 'stop') {
    if (!netLog) return { text: 'No proxy is running.' };
    try { netLog.server.close(); netLog.server.closeAllConnections?.(); } catch {}
    const n = netLog.entries.length;
    netLog = null;
    return { text: `Stopped the proxy (${n} request${n === 1 ? '' : 's'} were logged).` };
  }
  if (action === 'read') {
    if (!netLog) return { text: 'No proxy is running. Start one with action start, then run your commands with HTTP_PROXY and HTTPS_PROXY set to it.', error: true };
    const fresh = netLog.entries.slice(netLog.seen);
    netLog.seen = netLog.entries.length;
    return { text: fresh.length ? capLines(fresh.map((e) => e.line), 150).join('\n') : 'No new requests since the last read.' };
  }
  // start
  if (netLog) return { text: `The proxy is already running on port ${netLog.port}. Read it with action read; stop it with action stop.` };
  const entries = [];
  const server = http.createServer((req, res) => {
    const at = new Date().toISOString().slice(11, 19);
    const host = String(req.headers.host ?? '?');
    entries.push({ line: `${at} ${req.method} http://${host}${req.url ?? ''}` });
    const [h, p] = host.split(':');
    const upstream = http.request({ host: h, port: Number(p) || 80, method: req.method, path: req.url, headers: { ...req.headers, via: '1.1 agentic-logger' } }, (ur) => {
      let bytes = 0;
      ur.on('data', (c) => { bytes += c.length; });
      ur.on('end', () => { if (entries.length) entries[entries.length - 1].line += ` → ${ur.statusCode} (${bytes} B)`; });
      res.writeHead(ur.statusCode, ur.headers);
      ur.pipe(res);
    });
    upstream.on('error', (e) => { if (entries.length) entries[entries.length - 1].line += ` → error: ${e.message}`; res.destroy(); });
    req.pipe(upstream);
  });
  server.on('connect', (req, clientSocket, head) => {
    const at = new Date().toISOString().slice(11, 19);
    entries.push({ line: `${at} CONNECT ${req.url} (https; only the host is seen)` });
    const [host, port] = String(req.url).split(':');
    const upstream = net.connect(Number(port) || 443, host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    const drop = () => { clientSocket.destroy(); upstream.destroy(); };
    clientSocket.on('error', drop);
    upstream.on('error', drop);
  });
  const port = Number(args.port) || 8899;
  server.on('error', () => { if (netLog?.server === server) netLog = null; });
  // Wait for the listening: a port already taken answers with an error event, not a throw, and
  // the model must not be told the proxy is on when it is not.
  const listenErr = await new Promise((done) => {
    const onError = (e) => { server.removeListener('listening', onListening); done(e); };
    const onListening = () => { server.removeListener('error', onError); done(null); };
    server.once('error', onError);
    server.once('listening', onListening);
    try { server.listen(port, '127.0.0.1'); } catch (e) { done(e); }
  });
  if (listenErr) { try { server.close(); } catch { /* it never opened */ } return { text: `Could not start the proxy on port ${port}: ${listenErr.message}. Pass another port.`, error: true }; }
  netLog = { server, entries, seen: 0, port };
  return { text: `Proxy on 127.0.0.1:${port}. Run your commands with HTTP_PROXY=http://127.0.0.1:${port} HTTPS_PROXY=http://127.0.0.1:${port} (Bash or RunScript); read what they sent with action read. HTTPS shows only its host and port — nothing is decrypted.` };
}

// ---- Coverage: the tests with their coverage ----
async function coverage(args, cwd, { signal, bypass = false } = {}) {
  let command = String(args.test ?? '').trim();
  if (!command) {
    // What the project runs for its tests, with coverage added.
    let script = '';
    try { script = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))?.scripts?.test ?? ''; } catch { /* no package.json */ }
    if (/bun\s+test/.test(script)) command = 'bun test --coverage';
    else if (/vitest/.test(script)) command = 'bunx vitest run --coverage';
    else if (/jest/.test(script)) command = 'npx jest --coverage';
    else if (existsSync(join(cwd, 'test')) || existsSync(join(cwd, 'tests'))) command = 'node --experimental-test-coverage --test';
    else command = 'bun test --coverage';
  }
  const timeoutMs = Math.max(1000, Math.min(600_000, (Number(args.timeout) || 300) * 1000));
  const r = await runCommand(command, { cwd, timeoutMs, maxLines: 200, signal, ...(bypass ? { sandbox: false } : {}) });
  const body = r.lines.join('\n');
  return { text: `${body || '(no output)'}\n(exit code ${r.code})`, ...(r.code !== 0 ? { error: true } : {}) };
}

// ---- Profiler / HeapProfile: a run under Node's (or Bun's) profilers ----
async function profileRun(args, cwd, { kind, signal, bypass = false } = {}) {
  const script = String(args.script ?? '').trim();
  if (!script) return { text: `${kind} needs "script": the file to run (${kind === 'HeapProfile' ? 'only Node has a heap profiler' : 'a .js, .mjs or .ts file'}).`, error: true };
  const pp = projectPath(cwd, script);
  if (pp.error) return { text: pp.error, error: true };
  if (!existsSync(pp.abs)) return { text: `There is no ${script}.`, error: true };
  const runtime = String(args.runtime ?? 'node');
  const dir = join(tmpdir(), `agentic-${kind.toLowerCase()}-${Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const argsPart = Array.isArray(args.args) ? args.args.map(shq).join(' ') : String(args.args ?? '').trim();
  let command;
  if (kind === 'HeapProfile') {
    if (runtime !== 'node') return { text: 'The heap profiler is Node\'s: pass runtime "node" (Bun has no --heap-prof).', error: true };
    command = `node --heap-prof --heap-prof-dir=${shq(dir)} --heap-prof-name=profile ${shq(pp.abs)}${argsPart ? ` ${argsPart}` : ''}`;
  } else if (runtime === 'node') {
    command = `node --cpu-prof --cpu-prof-dir=${shq(dir)} --cpu-prof-name=profile ${shq(pp.abs)}${argsPart ? ` ${argsPart}` : ''}`;
  } else {
    command = `bun --cpu-prof ${shq(pp.abs)}${argsPart ? ` ${argsPart}` : ''}`;
  }
  const timeoutMs = Math.max(1000, Math.min(600_000, (Number(args.timeout) || 120) * 1000));
  const r = await runCommand(command, { cwd, timeoutMs, maxLines: 100, signal, ...(bypass ? { sandbox: false } : {}) });
  let found = null;
  try { found = readdirSync(dir).find((f) => /\.(cpuprofile|heapprofile)$/.test(f)); } catch { /* nothing written */ }
  const where = found ? join(dir, found) : null;
  const body = r.lines.join('\n');
  return { text: `${body || '(no output)'}\n(exit code ${r.code})${where ? `\nThe profile is ${where}: open it at https://trace.corbt.dev or in chrome://inspect (DevTools, Memory/CPU).` : '\n(no profile file was written)'}`, ...(r.code !== 0 ? { error: true } : {}) };
}
// ---- Reproduce: a failing command, saved and replayed ----
// Saved under the app's home (~/.agentic-coder/reproduce), not in the project: they outlive
// the conversation and never touch the folder being worked on.
const reproDir = (home) => join(home ?? homedir(), '.agentic-coder', 'reproduce');

function reproLoad(home) {
  const dir = reproDir(home);
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
      try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return null; }
    }).filter(Boolean).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  } catch { return []; }
}

async function reproduce(args, cwd, { home, signal, bypass = false } = {}) {
  const action = String(args.action ?? 'save');
  const dir = reproDir(home);
  if (action === 'save') {
    const command = String(args.command ?? '').trim();
    if (!command) return { text: 'Reproduce save needs "command": the command that fails.', error: true };
    mkdirSync(dir, { recursive: true });
    const all = reproLoad(home);
    const n = all.reduce((m, r) => Math.max(m, Number(String(r.id).replace(/\D/g, '')) || 0), 0) + 1;
    const id = `repro${n}`;
    const timeoutMs = Math.max(1000, Math.min(600_000, (Number(args.timeout) || 300) * 1000));
    const r = await runCommand(command, { cwd, timeoutMs, maxLines: 80, signal, ...(bypass ? { sandbox: false } : {}) });
    const entry = { id, command, note: String(args.note ?? '').trim(), created: new Date().toISOString(), code: r.code, tail: r.lines.slice(-60) };
    writeFileSync(join(dir, `${id}.json`), `${JSON.stringify(entry, null, 2)}\n`);
    return { text: `Saved ${id}: "${command}"${entry.note ? ` (${entry.note})` : ''}. It ran once: exit code ${r.code}.${r.code !== 0 ? ' That is the failure to fix; fix it, then run Reproduce action run with this id to check.' : ''}\nList them with action list; replay one with action run.` };
  }
  const all = reproLoad(home);
  if (action === 'list') {
    if (!all.length) return { text: 'Nothing is saved. Save a failing command with action save.' };
    return { text: all.map((r) => `${r.id} · exit ${r.code} · ${r.command}${r.note ? ` — ${r.note}` : ''} (${String(r.created).slice(0, 10)})`).join('\n') };
  }
  if (action === 'run') {
    const id = String(args.id ?? '').trim();
    const entry = all.find((r) => r.id === id);
    if (!entry) return { text: `There is no saved case ${id || ''}. The saved ones: ${all.map((r) => r.id).join(', ') || 'none'}.`, error: true };
    const timeoutMs = Math.max(1000, Math.min(600_000, (Number(args.timeout) || 300) * 1000));
    const r = await runCommand(entry.command, { cwd, timeoutMs, maxLines: 80, signal, ...(bypass ? { sandbox: false } : {}) });
    entry.code = r.code;
    entry.tail = r.lines.slice(-60);
    entry.lastRun = new Date().toISOString();
    writeFileSync(join(dir, `${entry.id}.json`), `${JSON.stringify(entry, null, 2)}\n`);
    const body = r.lines.join('\n');
    if (r.code === 0) return { text: `${entry.id} passes now (exit code 0): "${entry.command}"\n${body || '(no output)'}` };
    return { text: `${entry.id} still fails (exit code ${r.code}): "${entry.command}"\n${body || '(no output)'}`, error: true };
  }
  if (action === 'clear') {
    const id = String(args.id ?? '').trim();
    if (id) {
      const f = join(dir, `${id}.json`);
      if (!existsSync(f)) return { text: `There is no saved case ${id}.`, error: true };
      unlinkSync(f);
      return { text: `Cleared ${id}.` };
    }
    rmSync(dir, { recursive: true, force: true });
    return { text: `Cleared all saved cases (${all.length}).` };
  }
  return { text: `Reproduce action is save, list, run or clear; not "${action}".`, error: true };
}
// ---- BisectBug: git bisect, guided ----
function bisectBug(args, cwd) {
  const action = String(args.action ?? 'start');
  const run = (a, ms = 120_000) => {
    const r = spawnSync('git', a, { cwd, encoding: 'utf8', timeout: ms, maxBuffer: 8 * 1024 * 1024 });
    return { code: r.status ?? 1, out: String(r.stdout ?? ''), err: String(r.stderr ?? '') };
  };
  const say = (r, what) => {
    const out = `${r.out}${r.err}`.trim();
    if (r.code !== 0) return { text: `${what} failed (exit code ${r.code}):\n${out || '(no output)'}`, error: true };
    return { text: out || `${what}: done.` };
  };
  if (action === 'start') {
    const bad = String(args.bad ?? '').trim();
    const good = String(args.good ?? '').trim();
    if (!bad || !good) return { text: 'BisectBug start needs "bad" (the commit or version that fails) and "good" (one that passed).', error: true };
    const r1 = run(['bisect', 'start']);
    if (r1.code !== 0) return say(r1, 'git bisect start');
    const r2 = run(['bisect', 'bad', bad]);
    if (r2.code !== 0) return say(r2, `git bisect bad ${bad}`);
    const r3 = run(['bisect', 'good', good], 300_000);
    if (r3.code !== 0) return say(r3, `git bisect good ${good}`);
    return { text: `Bisecting between ${good} (good) and ${bad} (bad). Mark the current commit with action good or bad, or hand it a test with action run; git bisect log (action log) shows where it is.` };
  }
  if (action === 'good' || action === 'bad') return say(run(['bisect', action]), `git bisect ${action}`);
  if (action === 'skip') return say(run(['bisect', 'skip']), 'git bisect skip');
  if (action === 'reset') return say(run(['bisect', 'reset']), 'git bisect reset');
  if (action === 'log') return say(run(['bisect', 'log'], 30_000), 'git bisect log');
  if (action === 'run') {
    const command = String(args.command ?? '').trim();
    if (!command) return { text: 'BisectBug run needs "command": the test that exits 0 when the commit is good and nonzero when it is bad.', error: true };
    return say(run(['bisect', 'run', 'sh', '-c', command], 600_000), 'git bisect run');
  }
  return { text: `BisectBug action is start, good, bad, skip, run, log or reset; not "${action}".`, error: true };
}

// ---- StackTrace / CrashReport: what crashed and where ----
function stackTrace(args) {
  const proc = String(args.process ?? '').trim();
  const files = crashFiles(proc);
  if (!files.length) return { text: `No crash reports${proc ? ` for "${proc}"` : ''} in ${crashDirs().map((d) => d.replace(homedir(), '~')).join(' or ') || '(none that exist)'}. A program that died quietly leaves nothing here; run it under TraceRun or the Debugger to see where it fails.` };
  const f = files[0];
  const parsed = parseIps(f.abs);
  const head = `${f.name} (${new Date(f.mtime).toISOString()})`;
  if (parsed.text) return { text: `${head}:\n${capLines(parsed.text.split('\n'), 80).join('\n')}` };
  return { text: `${head}:\n${capLines(crashStory(parsed.body), 60).join('\n')}\n(The whole report is ${f.abs.replace(homedir(), '~')}; CrashReport parses it further.)` };
}

function crashReport(args) {
  const limit = Math.max(1, Math.min(50, Number(args.limit) || 10));
  const files = crashFiles(String(args.name ?? '').trim());
  if (!files.length) return { text: `No crash reports${args.name ? ` for "${args.name}"` : ''}.` };
  if (args.name) {
    const parsed = parseIps(files[0].abs);
    if (parsed.text) return { text: `${files[0].name}:\n${capLines(parsed.text.split('\n'), 100).join('\n')}` };
    return { text: capLines(crashStory(parsed.body), 80).join('\n') };
  }
  const lines = files.slice(0, limit).map((f) => {
    const parsed = parseIps(f.abs);
    const proc = parsed.body?.procName ?? f.name.replace(/\.(ips|crash)$/, '');
    return `${new Date(f.mtime).toISOString().slice(0, 16).replace('T', ' ')} · ${proc} · ${f.name}`;
  });
  return { text: `The newest crash reports (pass name to parse one whole):\n${lines.join('\n')}` };
}

// ---- the debugger: one program under Node's or Bun's inspector, driven over CDP ----
// A small Chrome DevTools Protocol client: send(method, params), events through on().
class Cdp {
  constructor(url) { this.url = url; this.next = 1; this.pending = new Map(); this.listeners = []; this.ws = null; this.ready = null; }
  connect() {
    if (this.ws && this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('the inspector socket would not open'));
      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(String(ev.data)); } catch { return; }
        if (m.id && this.pending.has(m.id)) {
          const { resolve: res, reject: rej } = this.pending.get(m.id);
          this.pending.delete(m.id);
          if (m.error) rej(new Error(m.error.message)); else res(m.result);
        } else if (m.method) for (const fn of this.listeners) { try { fn(m.method, m.params); } catch { /* a listener's own trouble */ } }
      };
      ws.onclose = () => {
        this.ws = null; this.ready = null;
        for (const [, p] of this.pending) p.reject(new Error('the program ended'));
        this.pending.clear();
      };
    });
    return this.ready;
  }
  send(method, params = {}) {
    return this.connect().then(() => new Promise((resolve, reject) => {
      const id = this.next++;
      this.pending.set(id, { resolve, reject });
      try { this.ws.send(JSON.stringify({ id, method, params })); } catch (e) { this.pending.delete(id); reject(e); }
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`${method} timed out`)); } }, 10_000);
    }));
  }
  on(fn) { this.listeners.push(fn); }
  close() { try { this.ws?.close(); } catch { /* already gone */ } this.ws = null; this.ready = null; }
}

// The one session at a time: { cdp, child, port, script, runtime, started, paused, callFrameId, breakpoints, watches, ended, code, wsUrl }
let debugSession = null;

const debuggerStatus = () => {
  if (!debugSession) return 'No program is under the debugger. Start one with Debugger action start: it runs the program with --inspect-brk and stops at its first line.';
  const s = debugSession;
  if (s.ended) return `${s.script} ended (exit code ${s.code}). Start it again with action start.`;
  return `${s.script} is under the debugger on port ${s.port}${s.paused ? ', paused' : ', running'}; ${s.breakpoints.length} breakpoint${s.breakpoints.length === 1 ? '' : 's'}, ${s.watches.length} watched expression${s.watches.length === 1 ? '' : 's'}. Breakpoint sets them, InspectVar looks, WatchExpr watches, Debugger continues or steps, action stop ends it.`;
};

async function debuggerTool(args, cwd) {
  const action = String(args.action ?? 'status');
  if (action === 'status') return { text: debuggerStatus() };
  if (action === 'start') {
    if (debugSession && !debugSession.ended) return { text: `${debugSession.script} is already under the debugger (port ${debugSession.port}). Stop it first (action stop), or use it.`, error: true };
    const script = String(args.script ?? '').trim();
    if (!script) return { text: 'Debugger start needs "script": the file to run (a .js, .mjs, .ts for bun, or any executable).', error: true };
    const pp = projectPath(cwd, script);
    if (pp.error) return { text: pp.error, error: true };
    if (!existsSync(pp.abs)) return { text: `There is no ${script}.`, error: true };
    const runtime = String(args.runtime ?? 'node');
    if (!['node', 'bun'].includes(runtime)) return { text: `Debugger runtime is "node" or "bun"; not "${runtime}".`, error: true };
    const port = Math.max(1024, Math.min(65_535, Number(args.port) || 9229));
    const extra = Array.isArray(args.args) ? args.args.map(String) : String(args.args ?? '').trim() ? String(args.args).trim().split(/\s+/) : [];
    const flag = runtime === 'bun' ? `--inspect-brk=${port}` : `--inspect-brk=127.0.0.1:${port}`;
    const child = spawn(runtime, [flag, pp.abs, ...extra], { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    const s = { cdp: null, child, port, script: pp.rel, runtime, started: Date.now(), paused: false, callFrameId: null, breakpoints: [], watches: [], ended: null, code: null, wsUrl: null };
    debugSession = s;
    let wsUrl = null;
    const grab = (d) => { const m = /Debugger listening on (ws:\/\/\S+)/.exec(String(d)); if (m) wsUrl = m[1]; };
    child.stderr.on('data', grab);
    child.stdout.on('data', grab);
    child.on('close', (code, sig) => { s.ended = Date.now(); s.code = code ?? (sig ? 128 : null); s.cdp?.close(); if (debugSession === s) s.cdp = null; });
    child.on('error', () => { s.ended = Date.now(); s.code = 1; if (debugSession === s) debugSession = null; });
    const t0 = Date.now();
    while (!wsUrl && Date.now() - t0 < 8000 && !s.ended) await new Promise((r) => setTimeout(r, 150));
    if (!wsUrl) {
      try { child.kill('SIGKILL'); } catch {}
      if (debugSession === s) debugSession = null;
      return { text: `${runtime} did not open its inspector on port ${port} within 8 s (is something else on it? pass another port).`, error: true };
    }
    s.wsUrl = wsUrl;
    s.cdp = new Cdp(wsUrl);
    s.cdp.on((method, params) => {
      if (method === 'Debugger.paused') { s.paused = true; s.callFrameId = params.callFrames?.[0]?.callFrameId ?? null; }
      if (method === 'Debugger.resumed') { s.paused = false; s.callFrameId = null; }
    });
    try { await s.cdp.send('Runtime.enable'); } catch { /* it answers when it is ready */ }
    return { text: `${s.script} is under the debugger on port ${port}; it stopped at its first line (--inspect-brk). Set a breakpoint (Breakpoint action set), then Debugger action continue. Its output goes to its own terminal; read variables with InspectVar while it is paused.` };
  }
  if (action === 'stop') {
    if (!debugSession) return { text: 'No program is under the debugger.' };
    const s = debugSession;
    debugSession = null;
    s.cdp?.close();
    try { s.child.kill('SIGTERM'); } catch {}
    setTimeout(() => { try { s.child.kill('SIGKILL'); } catch {} }, 2000).unref?.();
    return { text: `Stopped the debugger${s.ended ? ` (${s.script} had already ended)` : `; ${s.script} was stopped`}.` };
  }
  if (!debugSession || debugSession.ended) return { text: 'No program is under the debugger. Start one with action start.', error: true };
  const s = debugSession;
  if (!s.cdp) return { text: 'The debugger lost its connection to the program. Stop it and start again.', error: true };
  try {
    if (action === 'continue') {
      if (!s.paused) return { text: `${s.script} is not paused; it is running. (Debugger action continue resumes it once it is paused.)` };
      await s.cdp.send('Debugger.resume');
      return { text: 'Continued.' };
    }
    if (action === 'step') {
      const kind = String(args.kind ?? 'over');
      const method = { over: 'Debugger.stepOver', into: 'Debugger.stepInto', out: 'Debugger.stepOut' }[kind];
      if (!method) return { text: `Debugger step kind is over, into or out; not "${kind}".`, error: true };
      await s.cdp.send(method);
      return { text: `Stepping ${kind}; when it pauses, look with InspectVar or WatchExpr.` };
    }
    return { text: `Debugger action is start, stop, status, continue or step; not "${action}".`, error: true };
  } catch (e) {
    return { text: `The debugger call failed: ${e.message}`, error: true };
  }
}

// The session the three below work on: { session } or { error }.
const liveSession = () => {
  if (!debugSession || debugSession.ended || !debugSession.cdp) return { error: 'No program is under the debugger. Start one with Debugger action start first.' };
  return { session: debugSession };
};

// Evaluate one expression where the program is: in the paused frame's scope when it is
// paused, else in its global scope. → a string of the value.
async function evalIn(session, expression) {
  try {
    const r = session.paused && session.callFrameId
      ? await session.cdp.send('Debugger.evaluateOnCallFrame', { callFrameId: session.callFrameId, expression, returnByValue: true })
      : await session.cdp.send('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) return `throws: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`;
    const v = r.result;
    if (v?.value !== undefined) return typeof v.value === 'object' ? JSON.stringify(v.value)?.slice(0, 400) : String(v.value);
    return v?.description ?? '(no value)';
  } catch (e) {
    return `could not evaluate: ${e.message}`;
  }
}
async function breakpointTool(args, cwd) {
  const { session, error } = liveSession();
  if (error) return { text: error, error: true };
  const action = String(args.action ?? 'set');
  if (action === 'list') {
    if (!session.breakpoints.length) return { text: `No breakpoints are set on ${session.script}. Set one with action set.` };
    return { text: session.breakpoints.map((b) => `${b.id} · ${b.file}:${b.line}${b.condition ? ` — if ${b.condition}` : ''}`).join('\n') };
  }
  if (action === 'clear') {
    const id = args.id != null ? Number(args.id) : null;
    const gone = id == null ? session.breakpoints : session.breakpoints.filter((b) => b.id === id);
    if (!gone.length) return { text: id == null ? 'No breakpoints to clear.' : `There is no breakpoint ${id}.`, ...(id != null ? { error: true } : {}) };
    for (const b of gone) { try { await session.cdp.send('Debugger.removeBreakpoint', { breakpointId: b.breakpointId }); } catch { /* the program may have moved on */ } }
    session.breakpoints = id == null ? [] : session.breakpoints.filter((b) => b.id !== id);
    return { text: id == null ? `Cleared all ${gone.length} breakpoints.` : `Cleared breakpoint ${id}.` };
  }
  // set
  const file = String(args.file ?? '').trim();
  const line = Number(args.line);
  if (!file) return { text: 'Breakpoint set needs "file": the file of the program under the debugger.', error: true };
  if (!Number.isInteger(line) || line < 1) return { text: 'Breakpoint set needs "line": the line to stop at, from 1.', error: true };
  try {
    const url = pathToFileURL(resolve(cwd, file)).href; // the program runs in the project, so its files are named from there
    await session.cdp.send('Debugger.enable');
    const r = await session.cdp.send('Debugger.setBreakpointByUrl', { url, lineNumber: line - 1, ...(args.condition ? { condition: String(args.condition) } : {}) });
    const id = session.breakpoints.length ? Math.max(...session.breakpoints.map((b) => b.id)) + 1 : 1;
    session.breakpoints.push({ id, file, line, condition: String(args.condition ?? ''), breakpointId: r.breakpointId });
    return { text: `Breakpoint ${id} set at ${file}:${line}${args.condition ? ` (if ${args.condition})` : ''}. ${session.paused ? 'The program is paused; Debugger action continue to run to it.' : 'Debugger action continue to run; it stops there.'}` };
  } catch (e) {
    return { text: `Could not set the breakpoint: ${e.message}. (The file must be one the program loads.)`, error: true };
  }
}

async function inspectVarTool(args) {
  const { session, error } = liveSession();
  if (error) return { text: error, error: true };
  const expression = String(args.expression ?? '').trim();
  if (!expression) return { text: 'InspectVar needs "expression": what to look at (a variable, a.field, a call).', error: true };
  const value = await evalIn(session, expression);
  return { text: `${expression} = ${value}${session.paused ? '' : '\n(The program is not paused: this ran in its global scope. Pause it — a breakpoint or Debugger action step — to see its locals.)'}` };
}

async function watchExprTool(args) {
  const { session, error } = liveSession();
  if (error) return { text: error, error: true };
  if (args.add != null && String(args.add).trim()) {
    const add = String(args.add).trim();
    if (session.watches.includes(add)) return { text: `${add} is already watched.` };
    if (session.watches.length >= 12) return { text: 'At most 12 expressions are watched; starting the debugger again clears the list.', error: true };
    session.watches.push(add);
  }
  const list = Array.isArray(args.expressions) ? args.expressions.map(String) : session.watches;
  if (!list.length) return { text: 'Nothing is watched. Pass "add": an expression to watch it every read, or "expressions": a list to check once.' };
  const lines = [];
  for (const e of list) lines.push(`${e} = ${await evalIn(session, e)}`);
  return { text: `${session.paused ? 'Paused — the values now:' : 'Running (global scope) — the values now:'}\n${lines.join('\n')}` };
}

// One call of the debugging tools: { text, error? } (the ones that run are async).
export async function debugTool(name, args = {}, { cwd, home, signal, bypass = false } = {}) {
  try {
    switch (name) {
      case 'LogTail': return logTail(args, cwd, { signal });
      case 'TraceRun': return traceRun(args, cwd, { signal, bypass });
      case 'EvalRepl': return evalRepl(args, cwd, { signal, bypass });
      case 'NetworkLog': return networkLog(args);
      case 'Coverage': return coverage(args, cwd, { signal, bypass });
      case 'Profiler': return profileRun(args, cwd, { kind: 'Profiler', signal, bypass });
      case 'HeapProfile': return profileRun(args, cwd, { kind: 'HeapProfile', signal, bypass });
      case 'StackTrace': return stackTrace(args);
      case 'CrashReport': return crashReport(args);
      case 'Reproduce': return reproduce(args, cwd, { home, signal, bypass });
      case 'BisectBug': return bisectBug(args, cwd);
      case 'Debugger': return debuggerTool(args, cwd);
      case 'Breakpoint': return breakpointTool(args, cwd);
      case 'InspectVar': return inspectVarTool(args);
      case 'WatchExpr': return watchExprTool(args);
      default: return { text: `Unknown debugging tool ${name}.`, error: true };
    }
  } catch (e) {
    return { text: `${name} failed: ${e.message}`, error: true };
  }
}
