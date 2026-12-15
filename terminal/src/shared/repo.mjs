// Where Agentic Coder's own code lives and which of its files are the app (moved from app/update.mjs on 14 Dec 2026, so
// the agent's self.mjs needs nothing of the screen's code). Imports nothing of the app.
import { statSync } from 'node:fs';
import { join } from 'node:path';

// The files a rebuild picks up: the same list the launcher checks (agentic-coder-launcher.sh
// app_code_between), so the badge and the rebuild agree. The package files; the files under evals/ that
// are part of the app: the test record, the list of tests the Arena and /test know (a new test is there
// only once the app is rebuilt), the test prompts (models/index.mjs) and the arena's own files the hub's
// Test builder runs (models/evals/battle/*.mjs, not its sets); and the code under terminal/src,
// terminal/rules and models, with the text files the app reads in (a font, the Swift media helper, the
// MLX server script), not tests, results or READMEs.
export function isAppCode(path) {
  if (/^(package\.json|bun\.lock|bunfig\.toml)$/.test(path) || path.startsWith('patches/')) return true;
  if (/^models\/evals\/(record|run-tests|prompts)\.mjs$/.test(path) || /^models\/evals\/battle\/[^/]+\.mjs$/.test(path)) return true;
  if (!/^(terminal\/src|terminal\/rules|models)\//.test(path)) return false;
  if (/(^|\/)(node_modules|results|evals|test)\//.test(path)) return false;
  if (/(^|\/)README\.md$/.test(path)) return false;
  return /\.(mjs|js|jsx|json|md|html|txt|swift|py)$/.test(path);
}

// Where Agentic Coder's code lives: the launcher passes AGENTIC_REPO; run from the
// source (bun run start), it is the repo this file sits in.
export function findRepo() {
  const tries = [process.env.AGENTIC_REPO, join(import.meta.dir, '..', '..', '..')].filter(Boolean);
  return tries.find((d) => { try { return statSync(join(d, 'terminal', 'src', 'cli.jsx')).isFile(); } catch { return false; } }) ?? null;
}
