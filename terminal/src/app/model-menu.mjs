// What the window's model button lists (12 Dec 2026, the owner: "when i click on the middle button, i want it to bring
// up a dropdown menu too"): the set-ups saved on this Mac (settings.json remotes), each with where it runs and the
// /remote word that connects it, and the efforts of the model in use. The window runs `/remote <word>` and
// `/effort <id>` for a pick, so a pick goes the way the typed command does (its questions and notes too).
import { existsSync } from 'node:fs';
import { sourceOf, thinkingLevel, MODELS, modelPath, serverBinOf, engineOf } from '../../../models/index.mjs';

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

// The models on this Mac, for the same menu's other side (14 Dec 2026, the owner: "update the agentic coder ui too,
// so i can choose between api or a local model on the mac"): every model in /model's list, whether its file and its
// engine are here (`ready`; one that is not says the command that brings it), its size and its measured speeds, and
// the one in use; in use first, then ready, then not here. The window runs `/model <id>` for a pick
// (slash-model.mjs `useLocalModel`).
export function menuLocal(model, { here = existsSync } = {}) {
  const local = model && !model.remote ? model.id : null;
  // The one in use first, then the ones ready to run, then the ones not here yet (each in /model's order).
  const rank = (r) => (r.on ? 0 : r.ready ? 1 : 2);
  return Object.values(MODELS).map((m) => {
    const file = here(modelPath(m)), engine = engineOf(m).python ? true : here(serverBinOf(m));
    const gb = m.bytes ? `${(m.bytes / 1e9).toFixed(1)} GB` : '';
    return { id: m.id, name: m.name, by: m.by ?? '', gb, ready: file && engine, file, engine,
      write: m.measured?.write ?? null, read: m.measured?.read ?? null, on: m.id === local,
      setup: file && engine ? null : `coding setup --model ${m.id}` };
  }).sort((x, y) => rank(x) - rank(y));
}

// A name typed after /model: a model's id, or its name or the start of it, spaces and case aside
// ("bonsai25", "Bonsai 2.5 27B", "bonsai"); null when none or more than one fits.
export function localByWord(word) {
  const w = String(word ?? '').toLowerCase().replace(/\s+/g, '');
  if (!w) return null;
  const all = Object.values(MODELS);
  const exact = all.find((m) => m.id.toLowerCase() === w || m.name.toLowerCase().replace(/\s+/g, '') === w);
  if (exact) return exact;
  const some = all.filter((m) => m.id.toLowerCase().startsWith(w) || m.name.toLowerCase().replace(/\s+/g, '').startsWith(w));
  return some.length === 1 ? some[0] : null;
}
