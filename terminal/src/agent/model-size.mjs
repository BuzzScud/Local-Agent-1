// How big the model is, read from its name (15 Dec 2026, the small-model harness review; the owner: "agentic coder
// steers any model we use right? ensure its correct"). The fixes of that round switch on by what a model is, never by
// which server it is on: a 9B on this Mac, on Ollama, behind an OpenAI-compatible server or behind hearth's door gets the
// same help. Pure: the agent passes its model; abilities.mjs folds the answer in (can.small, can.doneCheck).
//
// Sizes come from the name the server or this Mac gives it: "Qwen3.5 9B", "qwen3.5:9b", "bonsai-2:27b",
// "Qwen3.6:35B-A3B" (35 billion, 3 active), "gemma-4-12b". A mixture of experts counts by what is active.
//   small: at most SMALL_MAX billion (active) — the models the review measured as needing the help.
//   claude: a Claude model (any size), which keeps the lean harness unless chosen otherwise.
//   unknown: no size in the name (a server's alias such as "hearth"), decided by where it runs (abilities.mjs).

export const SMALL_MAX = 32;

const BILLIONS = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)\s*b(?:\b|[^a-z])/gi;
const ACTIVE = /(?:^|[^a-z0-9])a(\d+(?:\.\d+)?)\s*b\b/i;

// The billions in a name: { total, active } (active = total when not a mixture), or null.
export function sizeFromName(name) {
  const s = String(name ?? '').toLowerCase();
  if (!s) return null;
  const active = ACTIVE.exec(s);
  const all = [...s.matchAll(BILLIONS)].map((m) => Number(m[1])).filter((n) => n > 0 && n < 2000);
  if (active) {
    const a = Number(active[1]);
    const total = all.filter((n) => n !== a).sort((x, y) => y - x)[0] ?? a;
    return { total, active: a };
  }
  if (!all.length) return null;
  const total = Math.max(...all);
  return { total, active: total };
}

// What the model is, from the agent's model (a model of this Mac: its name; on another machine: the name the server
// knows it by) and its endpoint's kind. → { billions, small, claude, known }.
export function modelSizeOf(model, { kind } = {}) {
  const names = [model?.remote?.model, model?.remote?.name, model?.name, model?.id].filter(Boolean).map(String);
  const claude = kind === 'claude' || model?.remote?.kind === 'claude' || names.some((n) => /^claude[-\s]|\bclaude-(opus|sonnet|haiku|fable)/i.test(n));
  if (claude) return { billions: null, small: false, claude: true, known: true };
  for (const n of names) {
    const s = sizeFromName(n);
    if (s) return { billions: s.active, total: s.total, small: s.active <= SMALL_MAX, claude: false, known: true };
  }
  return { billions: null, small: false, claude: false, known: false };
}
