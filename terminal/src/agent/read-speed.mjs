// How fast each server reads a prompt (tokens a second), kept between sessions (16 Dec 2026, the owner: "can we change
// the ui to include what its actually doing? instead of it looking like its frozen?"). The first step of a session had
// no reading speed yet, so the window could only say "Waiting… for the model to read what is new"; with the speed this
// server read at last time, it says how much it reads and about how long that takes from the first step on.
// In Agentic Coder's home (AGENTIC_HOME, read at each use, so a test's own home holds it), one number per server+model.
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { HOME } from '../../../models/index.mjs';

const speedFile = () => join(process.env.AGENTIC_HOME ?? HOME, 'read-speeds.json');
const keyOf = (url, model) => `${String(url ?? '').replace(/\/+$/, '')} ${model ?? ''}`.trim();
const readAll = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')) ?? {}; } catch { return {}; } };

// The speed this server and model read at last time (tokens a second), or null.
export function savedReadSpeed(url, model, { file = speedFile() } = {}) {
  const v = Number(readAll(file)[keyOf(url, model)]?.pps);
  return v > 0 ? v : null;
}

// Kept after a reply whose server said how fast it read (its timings). Written only when it moved by a tenth or more,
// so a window does not rewrite the file after every step.
export function saveReadSpeed(url, model, pps, { file = speedFile(), now = Date.now() } = {}) {
  if (!(pps > 0) || !url) return;
  const all = readAll(file), k = keyOf(url, model), was = Number(all[k]?.pps);
  if (was > 0 && Math.abs(pps - was) / was < 0.1) return;
  all[k] = { pps: Math.round(pps * 10) / 10, at: now };
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(all));
    renameSync(tmp, file);
  } catch { /* a speed not kept only costs the next session's first estimate */ }
}
