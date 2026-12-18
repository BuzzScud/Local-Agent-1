// The plan and progress of a long task, kept on disk while it works (17 Dec 2026, the owner: "i want it to be
// good at long horizon tasks over all"): a TodoWrite update and a set of notes each write this folder's
// checkpoint, so a task that died with the window still has where it stood on disk. Keyed by the folder (the
// sessions' own slug), one per folder: the next task in the folder writes over it, and /clear clears it. The
// conversation's own save (/resume, after every step) is the way back; this is the record that survives a save
// that never landed, and the plan a folder opened again can read at a glance.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const checkpointHome = () => process.env.AGENTIC_HOME ?? join(homedir(), '.agentic-coder');
const slug = (cwd) => String(cwd ?? '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(-100) || 'root';
export const checkpointFile = (cwd, { home = checkpointHome() } = {}) => join(home, 'checkpoints', `${slug(cwd)}.md`);

// What the checkpoint holds: the request, the plan as TodoWrite last had it (done and left), the notes of the
// last memory-full (when there was one), and the step count. Written whole every time; a write that fails is
// said nowhere and never fails a step over (null back).
export function saveCheckpoint({ cwd, conversation, request, todos, notes, steps }, { home = checkpointHome() } = {}) {
  try {
    const file = checkpointFile(cwd, { home });
    mkdirSync(join(home, 'checkpoints'), { recursive: true });
    const plan = (todos ?? []).map((t) => `- [${t.status === 'done' ? 'x' : ' '}] ${t.text}`).join('\n');
    const left = (todos ?? []).filter((t) => t.status !== 'done').length;
    writeFileSync(file, [
      `# Checkpoint — ${new Date().toISOString()}`,
      '',
      `Conversation: ${conversation ?? '?'}`,
      `Request: ${String(request ?? '').slice(0, 600)}`,
      '',
      `## Plan (${left} of ${(todos ?? []).length} left)`,
      plan || '(no plan yet)',
      '',
      '## Notes',
      String(notes ?? '').trim() || '(none yet)',
      '',
      `Steps taken: ${steps ?? 0}`,
      '',
    ].join('\n'));
    return file;
  } catch { return null; }
}

// The checkpoint of a folder as text, or null when there is none.
export function readCheckpoint(cwd, { home = checkpointHome() } = {}) {
  try { const f = checkpointFile(cwd, { home }); return existsSync(f) ? readFileSync(f, 'utf8') : null; } catch { return null; }
}

// /clear and a new conversation: the folder's checkpoint goes with the conversation it belonged to.
export function clearCheckpoint(cwd, { home = checkpointHome() } = {}) {
  try { rmSync(checkpointFile(cwd, { home }), { force: true }); } catch { /* nowhere to clear */ }
}