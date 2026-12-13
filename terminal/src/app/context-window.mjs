// The context window, changed where it is shown (7 Dec 2026, the owner: "can we add a way to change it in the agentic
// coder?"; their pick of four designs, "A1 · Meter"): the ctx pop-up in the window and /context in Terminal show one
// meter (what is used, where the cleanup starts, the service's limit) and the sizes, one click or ←→ enter to change.
// Pure: the sizes, a service's limit, a size typed ("32k", "48k", "65536"), and what the meter and the picker show.
// The change itself is app-context.mjs's (saved for the model on that service, as /effort's Context row does).
import { hearthWindowOf } from '../../../models/index.mjs';

export const CTX_SIZES = [16_384, 32_768, 65_536, 131_072, 262_144];
const FLOOR = 8_192;
export const ctxWord = (n) => (n >= 1024 ? `${Math.round(n / 1024)}k` : String(n));

// The most a service takes. hearth: what its door says this key can use (12 Dec 2026, the owner: "based on hearth"; the
// default, HEARTH_CTX, when it says nothing). Another Ollama-style service: what the model says it holds (its
// context_length), else 256k. Anything else (this Mac, the Claude API, your other computer): null, not
// changed here (/effort on this Mac, /remote's Context row for the others).
export function limitOf({ source = null, ollama = null } = {}) {
  if (source === 'hearth') return hearthWindowOf(ollama);
  if (ollama) return Number(ollama.ctx || 0) || 262_144;
  return null;
}

// "32k", "48K", "65536", "64 k": tokens; null when it is not a size.
export function parseSize(s) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(k)?\s*$/i.exec(String(s ?? ''));
  if (!m) return null;
  const n = Math.round(Number(m[1]) * (m[2] ? 1024 : 1));
  return Number.isFinite(n) && n > 0 ? n : null;
}
export const sizeProblem = (n, limit, name = 'this service') => (!n ? 'say a size: /context 32k' : n < FLOOR ? `${ctxWord(FLOOR)} is the least Agentic Coder works in` : limit && n > limit ? `${name} takes ${ctxWord(limit)} at most` : null);

// What the meter and the picker show. used: tokens in the conversation now; cleanAt: where the cleanup starts (the
// agent's cleanCap × trimAt). → { ctx, used, pct, cleanAt, left, limit, service, sizes: [{ n, word, ok, note, on }] }
export function windowView({ ctx, used = 0, cleanAt = null, limit, service = 'the service', hearth = false }) {
  const note = (n) => (limit && n > limit ? (hearth ? 'not on hearth' : 'past its most') : n === limit ? (hearth ? 'hearth’s most' : 'its most') : n <= 16_384 ? 'fastest' : n < (limit ?? Infinity) ? 'faster' : '');
  const sizes = CTX_SIZES.map((n) => ({ n, word: ctxWord(n), ok: !limit || n <= limit, note: note(n), on: n === ctx }));
  // A size of its own (48k typed) is shown in its place among them.
  if (ctx && !CTX_SIZES.includes(ctx)) { sizes.push({ n: ctx, word: ctxWord(ctx), ok: true, note: 'yours', on: true }); sizes.sort((a, b) => a.n - b.n); }
  const pct = ctx ? Math.min(100, Math.max(0, Math.round((used / ctx) * 100))) : null;
  return { ctx, used, pct, cleanAt, left: cleanAt != null ? Math.max(0, cleanAt - used) : null, limit, service, hearth, sizes };
}

// The words under the sizes: what the picked one means.
export function windowWords(v) {
  if (v.limit && v.ctx === v.limit) return `The most ${v.hearth ? 'hearth' : v.service} takes. Smaller cleans up sooner and reads less each step, so replies start faster.`;
  return `Cleans up at ${(v.cleanAt ?? 0).toLocaleString('en-US')}: each step reads less, replies start sooner.${v.limit ? ` ${ctxWord(v.limit)} is the most ${v.hearth ? 'hearth' : v.service} takes.` : ''}`;
}

// The cursor of /context's picker: ←→ over the sizes that can be picked.
export function stepSize(v, at, dir) {
  const ok = v.sizes.map((s, i) => (s.ok ? i : -1)).filter((i) => i >= 0);
  const k = ok.indexOf(at);
  return ok[Math.max(0, Math.min(ok.length - 1, (k < 0 ? 0 : k) + dir))] ?? at;
}
