// open <a page or a web address> and git push, run by the app outside the command fence in Bypass only (outside.mjs,
// 5 Dec 2026, the owner: "can we add the ability to have agentic coder push and commit and open pages and the browser?").
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { outsideFence, plainWords } from '../src/tools/outside.mjs';
import { runCommand } from '../src/tools/run.mjs';
import { fenceHint } from '../src/tools/sandbox.mjs';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'agentic-outside-')));
const home = join(dir, 'home');
mkdirSync(join(home, 'Desktop'), { recursive: true });
writeFileSync(join(home, 'Desktop', 'page.html'), '<!doctype html><meta charset="utf-8"><p>hi</p>');
writeFileSync(join(dir, 'report.pdf'), '%PDF-1.4');
writeFileSync(join(dir, 'run.sh'), 'echo hi');
mkdirSync(join(dir, 'Thing.app'));
const BYPASS = { open: true, self: true };
const at = (command, sandbox = BYPASS) => outsideFence(command, { cwd: dir, sandbox, home });

test('open: a page, a PDF or a web address, alone and in Bypass only', () => {
  expect(at('open ~/Desktop/page.html')).toEqual({ file: '/usr/bin/open', args: [join(home, 'Desktop', 'page.html')], cwd: dir });
  expect(at('open "report.pdf"')).toEqual({ file: '/usr/bin/open', args: [join(dir, 'report.pdf')], cwd: dir });
  expect(at('open https://github.com/BuzzScud/Local-Agent-1')).toEqual({ file: '/usr/bin/open', args: ['https://github.com/BuzzScud/Local-Agent-1'], cwd: dir });
  // not in the other modes: there the fence keeps open shut, as before
  expect(at('open report.pdf', {})).toBe(null);
  expect(at('open report.pdf', { open: false })).toBe(null);
  expect(at('open report.pdf', false)).toBe(null);
});

test('open never starts an app, a script, a folder or a missing file, and never with more after it', () => {
  for (const c of ['open -a Terminal report.pdf', 'open -a Terminal', 'open Thing.app', 'open run.sh', 'open .', 'open missing.html',
    'open report.pdf ~/Desktop/page.html', 'open report.pdf && echo done', 'open report.pdf; osascript -e 1', 'open $HOME/x.html',
    'open `echo report.pdf`', 'open file:///etc/passwd', 'open ~root/page.html', 'open "report.pdf']) expect(at(c)).toBe(null);
});

test('git push runs as the user\'s git; a force push, a delete and git\'s own settings stay in the fence', () => {
  expect(at('git push origin HEAD:main')).toEqual({ file: 'git', args: ['push', 'origin', 'HEAD:main'], cwd: dir });
  expect(at(`git -C ${home} push`)).toEqual({ file: 'git', args: ['push'], cwd: home });
  expect(at("git -C '~/Desktop' push origin main")).toEqual({ file: 'git', args: ['push', 'origin', 'main'], cwd: join(home, 'Desktop') });
  for (const c of ['git push --force', 'git push -f origin main', 'git push --force-with-lease', 'git push origin +main', 'git push origin HEAD:+main',
    'git push origin :main', 'git push --delete origin x', 'git push --mirror', 'git push --receive-pack=/tmp/x', 'git -c core.sshCommand=x push',
    'git commit -m x', 'git push && rm -r x', 'git push origin main | cat', 'git -C /no/such/folder push']) expect(at(c)).toBe(null);
  expect(at('git push', {})).toBe(null);
});

test('plain words: quotes keep spaces; anything a shell does more with is not plain', () => {
  expect(plainWords(`open "a b.html"`)).toEqual(['open', 'a b.html']);
  expect(plainWords("git  -C 'x y'  push")).toEqual(['git', '-C', 'x y', 'push']);
  for (const c of ['a | b', 'a > b', 'a\nb', 'a $(b)', 'a\\ b', 'echo *', '']) expect(plainWords(c)).toBe(null);
});

test('in Bypass a push really runs outside the fence, to the remote', async () => {
  const bare = join(dir, 'remote.git'), work = join(dir, 'work');
  const git = (args, cwd) => spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  git(['init', '-q', '--bare', '-b', 'main', bare], dir);
  git(['clone', '-q', bare, work], dir);
  writeFileSync(join(work, 'a.txt'), 'a\n');
  git(['add', 'a.txt'], work);
  git(['commit', '-q', '-m', 'a'], work);
  const r = await runCommand('git push origin HEAD:main', { cwd: work, sandbox: BYPASS });
  expect(r.code).toBe(0);
  expect(r.fenced).toBe(false);
  expect(git(['log', '--oneline', '-1', 'main'], bare).stdout).toContain(' a');
});

test('the hint for a blocked open says how open works in Bypass, and stays as it was elsewhere', () => {
  expect(fenceHint('zsh:1: operation not permitted: open', { open: true })).toContain('open ~/Desktop/page.html');
  expect(fenceHint('zsh:1: operation not permitted: open')).toContain('Apps cannot be started from here, so do not try again');
});
