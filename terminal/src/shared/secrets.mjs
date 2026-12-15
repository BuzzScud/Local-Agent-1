// What looks like a secret (a key, a token, a password) and what a note must not carry (moved from agent/facts.mjs and
// agent/claude-notes.mjs on 14 Dec 2026, so the code map's tool shares them). Imports nothing of the app.
const SECRETS = [
  /\b(api[_-]?key|secret|passw(or)?d|passphrase|token|bearer)\b\s*(is|[:=])\s*\S{6,}/i,
  /\b(ghp_|gho_|github_pat_|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{12,}|xox[abprs]-|AIza[0-9A-Za-z_-]{20,})/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[A-Fa-f0-9]{40,}\b/,
  /\b[A-Za-z0-9+/]{48,}={0,2}(?![A-Za-z0-9+/])/,
];
export const looksSecret = (text) => SECRETS.some((re) => re.test(String(text)));

const HOLDS = /\b(passw(or)?ds?|passcodes?|passphrase|credentials?|api[ _-]?keys?|keychain|bearer|private key|shared secret|secrets?\b(?! scan))|(^|[\s\/`'"(])\.env\b|\b(ssh|scp|sftp)\s+\S|\b(?!127\.0\.0\.1\b|0\.0\.0\.0\b)\d{1,3}(?:\.\d{1,3}){3}\b|\b(access|auth|session|refresh|local|desk)[ _-]?tokens?\b|\btokens?\s*(is|[:=])\s*\S/i;
export const holdsSecret = (line) => looksSecret(line) || HOLDS.test(line);
