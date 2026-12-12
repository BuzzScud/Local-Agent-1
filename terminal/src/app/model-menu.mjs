// What the window's model button lists (12 Dec 2026, the owner: "when i click on the middle button, i want it to bring
// up a dropdown menu too"): the set-ups saved on this Mac (settings.json remotes), each with where it runs and the
// /remote word that connects it, and the efforts of the model in use. The window runs `/remote <word>` and
// `/effort <id>` for a pick, so a pick goes the way the typed command does (its questions and notes too).
import { sourceOf, thinkingLevel } from '../../../models/index.mjs';

const WORD = { hearth: 'hearth', claude: 'claude', openai: 'service', machine: 'computer' };
const hostOf = (a) => { try { return new URL(String(a)).hostname; } catch { return String(a ?? '').split(/[/:]/)[0]; } };
const local = (h) => /^(localhost|127\.\d+\.\d+\.\d+|::1)$/.test(h);

export function menuModels(settings, model) {
  const inUse = model?.remote ? sourceOf(model.remote) : null;
  return Object.entries(settings?.remotes ?? {})
    .filter(([k, r]) => WORD[k] && r && (r.kind === 'claude' || r.address))
    .map(([k, r]) => {
      const h = r.kind === 'claude' ? '' : hostOf(r.address);
      const where = r.kind === 'claude' ? 'Claude API' : local(h) ? `this Mac · ${h}` : h;
      return { id: k, word: WORD[k], name: String(r.model || (k === 'hearth' ? 'hearth' : WORD[k])), where, on: k === inUse };
    });
}

// The efforts the model in use has ({ id, label }) and the one it runs at.
export function menuEfforts(model, thinking, effort) {
  const levels = (model?.thinkingLevels ?? []).map((l) => ({ id: l.id, label: l.label }));
  let now = null;
  try { now = levels.length ? thinkingLevel(model, thinking, effort).id ?? null : null; } catch {}
  return { efforts: levels, effortLevel: now };
}
