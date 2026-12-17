// What Agentic Coder can do from this folder, each power checked (17 Dec 2026, the owner: "i want to give it
// everything i can, so it can commit and push and send stuff to the factory and anything else i tell it to do").
// `coding powers` prints it; /powers shows it in the window; /powers signing <key> points git at a key you have.
// Each row says what is so and, when it is not, the one thing that fixes it. Nothing here prints a key, a passphrase
// or a sign-in: it says whether git has one, and what the host lets it do.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { signingAdvice, signingKeys, signingReady, signingStatus } from '../tools/ssh.mjs';
import { apiOf, forgeOf, sendSettings, signInFor } from '../tools/send.mjs';

const git = (cwd, args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 8000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }); return r.status === 0 ? (r.stdout ?? '').trim() : null; };
const tildeOf = (home) => (p) => (p && p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);

// The servers ~/.ssh/config names (Host lines without a * or ?), which ssh, scp and rsync reach with this Mac's keys.
export function sshServers({ home = homedir() } = {}) {
  let text = '';
  try { text = readFileSync(join(home, '.ssh', 'config'), 'utf8'); } catch { return []; }
  return [...new Set(text.split('\n').map((l) => /^\s*Host\s+(.+)$/i.exec(l)?.[1]).filter(Boolean).flatMap((h) => h.trim().split(/\s+/)).filter((h) => !/[*?!]/.test(h)))];
}

// The rows, as /status has them: { mark: ✓ (it can), ! (it cannot yet: the fix is said), · (not here), what, text }.
// mode: the permission mode now. Every outside thing can be handed in, for the tests.
export async function powersRows({ cwd = process.cwd(), mode = 'ask', home = homedir(), sshAdd = '/usr/bin/ssh-add', token, fetchImpl, ask = true } = {}) {
  const tilde = tildeOf(home);
  const rows = [];
  const row = (mark, what, text) => rows.push({ mark, what, text });
  // signing
  let sign = await signingStatus(cwd, { home, sshAdd });
  // not held yet: give the agent the key as the app does before every signed commit (the Keychain's passphrase, or
  // none; never a prompt), then look again, so the row says what the next commit will meet
  if (sign.reason === 'not-in-agent' && await signingReady('git commit', cwd, { home, sshAdd })) sign = await signingStatus(cwd, { home, sshAdd });
  // not set up is a choice (a repo whose commits are not signed): said, with how, but nothing is wrong
  row(sign.ok ? '✓' : sign.reason === 'no-config' ? '·' : '!', 'Signed commits', signingAdvice(sign, { home }));
  if (!sign.ok && ['no-config', 'missing-file'].includes(sign.reason)) {
    const keys = signingKeys({ home });
    row(keys.length ? '·' : '!', 'Keys you have', keys.length ? keys.map((k) => `${tilde(k.key)} (${k.kind.replace(/^ssh-/, '')})`).join(', ') : 'no key in ~/.ssh with its .pub beside it: make one in your own Terminal (ssh-keygen -t ed25519), then /powers signing <key>');
  }
  // the ssh agent: how many keys it holds (ssh-add -l prints fingerprints only)
  const held = spawnSync(sshAdd, ['-l'], { encoding: 'utf8', timeout: 5000 });
  const count = held.status === 0 ? held.stdout.trim().split('\n').filter(Boolean).length : 0;
  row(held.status === 0 ? '✓' : held.status === 1 ? '!' : '·', 'ssh agent', held.status === 0 ? `holds ${count} key${count === 1 ? '' : 's'}: ssh, scp, rsync and signing use them` : held.status === 1 ? 'holds no key: the app gives it the Keychain\'s at the first ssh or signed commit' : 'none runs here');
  const servers = sshServers({ home });
  row(servers.length ? '✓' : '·', 'ssh servers', servers.length ? `${servers.length} named in ~/.ssh/config: ${servers.slice(0, 8).join(', ')}${servers.length > 8 ? ', …' : ''}` : 'none named in ~/.ssh/config; ssh user@address still works in Bypass');
  // this folder's repo
  const root = git(cwd, ['rev-parse', '--show-toplevel']);
  // mode 'terminal': coding powers, in your own Terminal, where a push is yours
  const push = mode === 'terminal' ? 'yours to run here; in the app it asks each time, and Bypass runs it with no question' : mode === 'bypass' ? 'runs with no question, once the repo\'s full check passed (if it has one)' : 'asks each time in this mode; in Bypass it runs with no question';
  if (!root) {
    row('·', 'This repo', `${tilde(cwd)} is not in a git repo: Send, push and pull requests work from a folder that is`);
    row(mode === 'bypass' || mode === 'terminal' ? '✓' : '·', 'git push', push);
    return { head: `What Agentic Coder can do from ${tilde(cwd)}:`, rows };
  }
  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const url = git(root, ['remote', 'get-url', 'origin']);
  const forge = forgeOf(url);
  row(forge ? '✓' : '!', 'This repo', forge ? `${tilde(root)} on ${branch} · ${forge.owner}/${forge.repo} on ${forge.host}` : `${tilde(root)} has ${url ? `an origin that is not GitHub or Gitea (${url})` : 'no origin'}: Send needs one`);
  row(mode === 'bypass' || mode === 'terminal' ? '✓' : '·', 'git push', push);
  if (!forge) return { head: `What Agentic Coder can do from ${tilde(cwd)}:`, rows };
  const key = token === undefined ? signInFor(root, forge) : token;
  row(key ? '✓' : '!', 'Sign-in', key ? `git has a sign-in for ${forge.host} (its credential helper${process.platform === 'darwin' ? ', the Keychain' : ''}); it is never shown` : `git has none for ${forge.host}: push once yourself in Terminal (git asks and keeps it), then look again`);
  const set = sendSettings(root);
  if (key && ask) {
    let ca = null;
    const file = process.env.GIT_SSL_CAINFO || git(root, ['config', '--get-urlmatch', 'http.sslCAInfo', `${forge.scheme}://${forge.host}/`]);
    try { ca = file ? readFileSync(file, 'utf8') : null; } catch {}
    const r = await apiOf(forge, key, { ca, fetchImpl })('GET', '');
    const can = r.data?.permissions;
    const def = r.data?.default_branch;
    row(r.status === 200 && can?.push ? '✓' : '!', 'Pull requests', r.status === 200 ? (can?.push ? `can push to ${forge.owner}/${forge.repo} and open pull requests there` : `the sign-in can read ${forge.owner}/${forge.repo} but not push to it: ask its owner for write access`) : r.status ? `${forge.host} said no (${r.status}) to that sign-in: push once yourself to sign in again` : `${forge.host} did not answer from this Mac`);
    set.def = def ?? null;
  }
  const into = set.base ?? (set.def ? `${set.def} (the repo's default)` : "the repo's default branch");
  row('✓', 'Send', `pull requests go into ${into}${set.labels.length ? ` · labelled ${set.labels.join(', ')}` : ' · no labels'} · set with git config agentic.send.base / agentic.send.labels`);
  return { head: `What Agentic Coder can do from ${tilde(cwd)}:`, rows };
}

// As /status prints its rows (status.mjs statusText): the names in one column.
export const powersText = ({ head, rows }) => {
  const w = Math.max(0, ...rows.map((r) => r.what.length));
  return [head, ...rows.map((r) => `  ${r.mark} ${r.what.padEnd(w)}  ${r.text}`)].join('\n');
};
