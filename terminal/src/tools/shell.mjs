// Terminal tools beyond Bash (the extra tool kinds, tools-defs.mjs SHELL): a persistent shell
// session that keeps its place between calls, running a script file, the processes and the
// ports, the environment, which, watching a command, retrying one, and the shell history.
//
// One-shot commands run through runCommand (tools/run.mjs), the same door Bash goes through,
// so the sandbox and the fences hold. The session is the one thing that keeps state: a zsh
// that lives between calls, so a cd, an export or a REPL stays as the model left it.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, statSync, readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runCommand } from './run.mjs';
import { capLines } from './jobs.mjs';
import { projectPath } from './fileops.mjs';

export const SHELL = new Set(['ShellSession', 'RunScript', 'ListProcesses', 'KillProcess', 'PortTool', 'EnvTool', 'Which', 'WatchCmd', 'RetryCmd', 'CmdHistory']);
// The ones that only look (permissions.mjs lets them; CmdHistory reads the user's own history, so it asks).
export const SHELL_READS = new Set(['ListProcesses', 'PortTool', 'Which', 'EnvTool']);
export const SHELL_RUNS = new Set(['RunScript', 'WatchCmd', 'RetryCmd', 'ShellSession', 'KillProcess', 'CmdHistory']);

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const cap = (lines, max = 120) => (lines.length > max ? [...lines.slice(0, max), `… and ${lines.length - max} more lines`] : lines);
const SECRET = /SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIAL|API_?KEY/i;
const mask = (name, value) => (SECRET.test(String(name)) ? '****' : String(value ?? ''));

// ---- the persistent session ----
// A zsh per session, its output kept like a job's (the newest KEEP chars); read shows what is
// new since the last look. At most SESSIONS_MAX at once; they stop when the app does.
const sessions = new Map();
let sessionN = 0;
const SESSIONS_MAX = 3;
const SESSION_KEEP = 200_000;
let sessionHooked = false;
function hookSessions() {
  if (sessionHooked) return;
  sessionHooked = true;
  process.on('exit', () => { for (const s of sessions.values()) { try { s.child.kill('SIGKILL'); } catch {} } });
}

function startSession(args, cwd) {
  if (sessions.size >= SESSIONS_MAX) return { text: `${sessions.size} shell sessions are open already, the most there may be. Stop one (action stop) first.`, error: true };
  const where = args.cwd ? projectPath(cwd, args.cwd) : { abs: cwd, rel: '.', error: null };
  if (where.error) return { text: where.error, error: true };
  if (!existsSync(where.abs) || !statSync(where.abs).isDirectory()) return { text: `${args.cwd} is not a folder.`, error: true };
  const shell = process.env.SHELL && /zsh|bash$/.test(process.env.SHELL) ? process.env.SHELL : '/bin/zsh';
  const child = spawn(shell, ['-f'], { cwd: where.abs, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PS1: '' } });
  const n = ++sessionN;
  const s = { id: `sh${n}`, child, cwd: where.abs, out: '', seen: 0, ended: null, code: null, started: Date.now() };
  sessions.set(s.id, s);
  hookSessions();
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  const take = (d) => {
    s.out += d;
    if (s.out.length > SESSION_KEEP) s.out = s.out.slice(s.out.length - SESSION_KEEP);
    s.seen = Math.min(s.seen, s.out.length);
  };
  child.stdout.on('data', take);
  child.stderr.on('data', take);
  child.on('close', (code, sig) => { s.ended = Date.now(); s.code = code ?? (sig ? 128 : null); });
  child.on('error', (e) => { s.ended = Date.now(); s.code = 1; s.out += String(e.message ?? e); });
  return { text: `Opened ${s.id} in ${where.rel === '.' ? 'the project folder' : where.rel}. Send it commands with action send, read what it printed with action read; it keeps its place (a cd, an export, a REPL) until you stop it.` };
}

const getSession = (id) => sessions.get(String(id ?? '').trim()) ?? null;

const quiet = (s, ms = 2000) => new Promise((resolve) => {
  const start = s.out.length;
  const t0 = Date.now();
  const tick = () => {
    if (s.out.length !== start || Date.now() - t0 > ms) return resolve();
    setTimeout(tick, 120);
  };
  tick();
});

async function sendToSession(args) {
  const s = getSession(args.session);
  if (!s) return { text: `There is no session ${args.session ?? ''}. The open ones: ${[...sessions.keys()].join(', ') || 'none'}. Start one with action start.`, error: true };
  if (s.ended) return { text: `${s.id} has ended (exit code ${s.code}). Start a new one with action start.`, error: true };
  const command = String(args.command ?? '').trim();
  if (!command) return { text: 'ShellSession send needs "command": what to run in the session.', error: true };
  if (!s.child.stdin.writable) return { text: `${s.id} cannot take more input.`, error: true };
  const before = s.out.length;
  s.child.stdin.write(`${command}\n`);
  await quiet(s);
  const fresh = capLines(s.out.slice(before), 80);
  return { text: `Sent to ${s.id}.${fresh.length ? `\n${fresh.join('\n')}` : '\n(nothing printed yet — read it again after it works)'}` };
}

function readSession(args) {
  const s = getSession(args.session);
  if (!s) return { text: `There is no session ${args.session ?? ''}. The open ones: ${[...sessions.keys()].join(', ') || 'none'}.`, error: true };
  const fresh = s.out.slice(s.seen);
  s.seen = s.out.length;
  const lines = capLines(fresh, 120);
  return { text: lines.length ? lines.join('\n') : `${s.id}: nothing new since the last read.` };
}

function stopSession(args) {
  const s = getSession(args.session);
  if (!s) return { text: `There is no session ${args.session ?? ''}.`, error: true };
  if (s.ended) { sessions.delete(s.id); return { text: `${s.id} had already ended; it is closed.` }; }
  s.child.kill('SIGTERM');
  setTimeout(() => { if (!s.ended) { try { s.child.kill('SIGKILL'); } catch {} sessions.delete(s.id); } }, 2000).unref?.();
  return { text: `Stopped ${s.id}.` };
}

function shellSession(args, cwd) {
  const action = String(args.action ?? 'list');
  if (action === 'start') return startSession(args, cwd);
  if (action === 'send') return sendToSession(args);
  if (action === 'read') return readSession(args);
  if (action === 'stop') return stopSession(args);
  const open = [...sessions.values()].map((s) => sessionLine(s));
  return { text: open.length ? `Open shell sessions:\n${open.join('\n')}` : 'No shell sessions are open. Start one with action start: it keeps its place between calls.' };
}

function sessionLine(s, now = Date.now()) {
  const state = !s.ended ? `running ${Math.max(1, Math.round((now - s.started) / 1000))} s` : `ended, exit code ${s.code ?? '?'}`;
  return `${s.id} · ${state} · in ${s.cwd}`;
}
// ---- the one-shot tools ----

const RUNNERS = { '.sh': 'sh', '.bash': 'bash', '.zsh': 'zsh', '.js': 'node', '.mjs': 'node', '.cjs': 'node', '.ts': 'bun', '.tsx': 'bun', '.py': 'python3' };

async function runScript(args, cwd, { signal, bypass = false } = {}) {
  const p = projectPath(cwd, args.path);
  if (p.error) return { text: p.error, error: true };
  if (!existsSync(p.abs)) return { text: `There is no ${args.path}.`, error: true };
  if (!statSync(p.abs).isFile()) return { text: `${args.path} is not a file.`, error: true };
  const dot = p.abs.lastIndexOf('.');
  const ext = dot > p.abs.lastIndexOf('/') ? p.abs.slice(dot) : ''; // no dot in the file's own name: it has no extension
  const runner = RUNNERS[ext.toLowerCase()];
  if (!runner && !(statSync(p.abs).mode & 0o111)) return { text: `There is no runner for ${ext || args.path} (and it is not executable). Known: ${Object.keys(RUNNERS).join(', ')}.`, error: true };
  const argsPart = Array.isArray(args.args) ? args.args.map(shq).join(' ') : String(args.args ?? '').trim();
  const command = `${runner ? shq(runner) + ' ' : ''}${shq(p.abs)}${argsPart ? ` ${argsPart}` : ''}`;
  const timeoutMs = Math.max(1000, Math.min(600_000, (Number(args.timeout) || 120) * 1000));
  const r = await runCommand(command, { cwd, timeoutMs, maxLines: 150, signal, ...(bypass ? { sandbox: false } : {}) });
  const body = r.lines.join('\n');
  return { text: `${body || '(no output)'}\n(exit code ${r.code}${r.timedOut ? `, stopped after ${Math.round(timeoutMs / 1000)} s` : ''})`, ...(r.code !== 0 && !r.timedOut ? { error: true } : {}) };
}

function listProcesses(args) {
  const r = spawnSync('ps', ['-axo', 'pid,ppid,%cpu,%mem,etime,command'], { encoding: 'utf8', timeout: 10_000 });
  if (r.status !== 0) return { text: `Could not list processes: ${(r.stderr || '').trim() || `exit code ${r.status}`}`, error: true };
  const all = r.stdout.trim().split('\n');
  const header = all.shift();
  const filter = String(args.filter ?? '').trim().toLowerCase();
  const rows = filter ? all.filter((l) => l.toLowerCase().includes(filter)) : all;
  return { text: rows.length ? [header, ...cap(rows, 60)].join('\n') + (rows.length > 60 ? `\n… and ${rows.length - 60} more (pass filter to narrow)` : '') : `No process matches "${args.filter}".` };
}

function killProcess(args) {
  const sig = args.force === true ? 'KILL' : ['TERM', 'INT', 'HUP', 'QUIT'].includes(String(args.signal ?? '').toUpperCase()) ? String(args.signal).toUpperCase() : 'TERM';
  if (args.pid != null && String(args.pid).trim() !== '') {
    const pid = Number(args.pid);
    if (!Number.isInteger(pid) || pid <= 1) return { text: `That is not a process to stop (${args.pid}).`, error: true };
    const r = spawnSync('kill', [`-${sig}`, String(pid)], { encoding: 'utf8', timeout: 10_000 });
    if (r.status !== 0) return { text: `Could not stop ${pid}: ${(r.stderr || '').trim() || `exit code ${r.status}`}`, error: true };
    return { text: `Sent SIG${sig} to ${pid}.` };
  }
  const name = String(args.name ?? '').trim();
  if (!name) return { text: 'KillProcess needs "pid" or "name".', error: true };
  if (name.length > 120 || /[\n;]/.test(name)) return { text: 'That is not a process name to match.', error: true };
  const r = spawnSync('pkill', [`-${sig}`, '-f', name], { encoding: 'utf8', timeout: 10_000 });
  if (r.status === 1) return { text: `No process matches "${name}".` };
  if (r.status !== 0) return { text: `Could not stop processes matching "${name}": ${(r.stderr || '').trim() || `exit code ${r.status}`}`, error: true };
  return { text: `Sent SIG${sig} to the processes matching "${name}".` };
}

function portTool(args) {
  const action = String(args.action ?? 'list');
  if (action === 'list') {
    const r = spawnSync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN'], { encoding: 'utf8', timeout: 15_000 });
    if (r.status !== 0 && !r.stdout) return { text: `Could not list ports: ${(r.stderr || '').trim() || `exit code ${r.status}`}`, error: true };
    const lines = r.stdout.trim().split('\n');
    return { text: lines.length > 1 ? cap(lines, 60).join('\n') : 'Nothing is listening on a TCP port.' };
  }
  const port = Number(args.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return { text: 'PortTool free needs "port": the number of the port to free.', error: true };
  const find = spawnSync('lsof', [`-tiTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8', timeout: 15_000 });
  const pids = String(find.stdout ?? '').trim().split('\n').filter(Boolean);
  if (!pids.length) return { text: `Nothing is listening on port ${port}.` };
  const sig = args.force === true ? 'KILL' : 'TERM';
  for (const pid of pids) spawnSync('kill', [`-${sig}`, pid], { timeout: 10_000 });
  return { text: `Sent SIG${sig} to ${pids.length} process${pids.length === 1 ? '' : 'es'} on port ${port} (${pids.join(', ')}).` };
}
function envTool(args) {
  const action = String(args.action ?? 'list');
  const name = String(args.name ?? '').trim();
  if (action === 'get') {
    if (!name) return { text: 'EnvTool get needs "name": the variable.', error: true };
    if (!(name in process.env)) return { text: `${name} is not set.` };
    return { text: `${name}=${mask(name, process.env[name])}` };
  }
  if (action === 'set') {
    if (!name) return { text: 'EnvTool set needs "name": the variable.', error: true };
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return { text: `That is not a valid variable name (${name}).`, error: true };
    process.env[name] = String(args.value ?? '');
    return { text: `${name} is set${SECRET.test(name) ? ' (its value stays hidden here)' : ` to ${args.value ?? ''}`}. Commands run from now on see it.` };
  }
  if (action === 'unset') {
    if (!name) return { text: 'EnvTool unset needs "name": the variable.', error: true };
    if (!(name in process.env)) return { text: `${name} was not set.` };
    delete process.env[name];
    return { text: `${name} is unset.` };
  }
  const names = Object.keys(process.env).sort();
  const lines = names.map((k) => `${k}=${mask(k, process.env[k])}`);
  return { text: `${names.length} variables are set (the values of the secret-looking ones stay hidden):\n${cap(lines, 150).join('\n')}` };
}

function which(args) {
  const name = String(args.name ?? '').trim();
  if (!name) return { text: 'Which needs "name": the command to look for.', error: true };
  if (!/^[\w.+-]+(?:\/[\w.+-]+)*$/.test(name)) return { text: `That is not a command name (${name}).`, error: true };
  const r = spawnSync('sh', ['-c', `command -v ${shq(name)}`], { encoding: 'utf8', timeout: 10_000 });
  if (r.status !== 0 || !r.stdout.trim()) return { text: `${name} is not on the PATH.` };
  const at = r.stdout.trim().split('\n')[0];
  const lines = [`${name} is ${at}`];
  const v = spawnSync(at, ['--version'], { encoding: 'utf8', timeout: 5000 });
  const first = String(v.stdout ?? v.stderr ?? '').trim().split('\n')[0];
  if (first) lines.push(`version: ${first.slice(0, 120)}`);
  return { text: lines.join('\n') };
}

async function watchCmd(args, cwd, env) {
  const command = String(args.command ?? '').trim();
  if (!command) return { text: 'WatchCmd needs "command": what to run again and again.', error: true };
  if (!env?.jobs) return { text: 'Background jobs are not available here, so a command cannot be watched. Run it once with Bash instead.', error: true };
  const interval = Math.max(0.5, Math.min(60, Number(args.interval) || 2));
  const times = Math.max(1, Math.min(500, Number(args.times) || 30));
  const loop = `for i in $(seq 1 ${times}); do printf '\\n== run %s/%s %s ==\\n' "$i" "${times}" "$(date +%H:%M:%S)"; { ${command} }; sleep ${interval}; done`;
  const r = await env.jobs.start(loop, { cwd, description: `watch: ${command.slice(0, 60)}` });
  if (r.error) return { text: r.error, error: true };
  return { text: `Watching: ${r.job.id} runs "${command}" every ${interval} s, ${times} time${times === 1 ? '' : 's'}. Jobs shows what it printed and stops it; you are told when it ends.` };
}

async function retryCmd(args, cwd, { signal, bypass = false } = {}) {
  const command = String(args.command ?? '').trim();
  if (!command) return { text: 'RetryCmd needs "command": what to run until it passes.', error: true };
  const tries = Math.max(1, Math.min(10, Number(args.tries) || 3));
  const delay = Math.max(0, Math.min(30, Number(args.delay) || 2));
  const eachMs = Math.max(1000, Math.min(300_000, (Number(args.timeout) || 120) * 1000));
  const t0 = Date.now();
  let last = null;
  for (let i = 1; i <= tries; i++) {
    if (signal?.aborted) return { text: 'Stopped by the user.', error: true };
    last = await runCommand(command, { cwd, timeoutMs: eachMs, maxLines: 60, signal, ...(bypass ? { sandbox: false } : {}) });
    if (last.code === 0) return { text: `Passed on try ${i} of ${tries}.\n${last.lines.join('\n') || '(no output)'}` };
    if (i < tries && Date.now() - t0 < 300_000) await new Promise((r) => setTimeout(r, delay * 1000));
  }
  const body = last.lines.join('\n');
  return { text: `Failed on all ${tries} try${tries === 1 ? '' : 'ies'} (exit code ${last.code}):\n${body || '(no output)'}`, error: true };
}
// The user's own shell history (zsh's extended format: ": <time>:<elapsed>;<command>", with
// commands that hold newlines continued). Read only; it can hold anything they ever typed,
// so permissions.mjs asks before the first read.
function cmdHistory(args) {
  const file = String(process.env.HISTFILE ?? '').trim() || join(homedir(), '.zsh_history');
  if (!existsSync(file)) return { text: `There is no shell history at ${file.replace(homedir(), '~')}.` };
  const size = statSync(file).size;
  let text;
  if (size <= 4_000_000) text = readFileSync(file, 'utf8');
  else {
    const buf = Buffer.alloc(4_000_000);
    const fd = openSync(file, 'r');
    try { readSync(fd, buf, 0, 4_000_000, size - 4_000_000); } finally { closeSync(fd); }
    text = buf.toString('utf8');
  }
  const entries = [];
  for (const line of text.split('\n')) {
    const m = /^: \d+:\d+;(.*)$/.exec(line) ?? /^: \d+;(.*)$/.exec(line);
    if (m) entries.push(m[1]);
    else if (line && entries.length && !line.startsWith(':')) entries[entries.length - 1] += `\n${line}`;
    else if (line && !entries.length) entries.push(line); // a plain (bash-style) history
  }
  const find = String(args.find ?? '').trim().toLowerCase();
  const hits = find ? entries.filter((e) => e.toLowerCase().includes(find)) : entries;
  const limit = Math.max(1, Math.min(200, Number(args.limit) || 30));
  const shown = hits.slice(-limit);
  if (!shown.length) return { text: find ? `Nothing in the history matches "${args.find}".` : 'The history is empty.' };
  return { text: `${hits.length} entr${hits.length === 1 ? 'y' : 'ies'}${find ? ` match"${args.find}"` : ''} (the last ${shown.length}):\n${shown.map((e) => e.replace(/\n/g, ' ⏎ ')).join('\n')}` };
}

// One call of the terminal tools: { text, error? } (ShellSession send and the runners are async).
export async function shellTool(name, args = {}, { cwd, signal, jobs, bypass = false } = {}) {
  try {
    switch (name) {
      case 'ShellSession': return shellSession(args, cwd);
      case 'RunScript': return runScript(args, cwd, { signal, bypass });
      case 'ListProcesses': return listProcesses(args);
      case 'KillProcess': return killProcess(args);
      case 'PortTool': return portTool(args);
      case 'EnvTool': return envTool(args);
      case 'Which': return which(args);
      case 'WatchCmd': return watchCmd(args, cwd, { jobs });
      case 'RetryCmd': return retryCmd(args, cwd, { signal, bypass });
      case 'CmdHistory': return cmdHistory(args);
      default: return { text: `Unknown terminal tool ${name}.`, error: true };
    }
  } catch (e) {
    return { text: `${name} failed: ${e.message}`, error: true };
  }
}
