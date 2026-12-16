// The slash commands of the model: /start, /stop, /autostart, /model, /tune, /profiles, /subagents, /usage, /stats, /doctor (app-slash.mjs sends each its own).
// Moved word for word out of runSlashFn's switch: the same cases, in the same order.
import { remoteLabel } from '../../../models/index.mjs';
import { kindWord } from './remote-form.mjs';
import { showLimit } from './limits.mjs';
import { openTune, saveTuneNotes, startTuneTest } from './tune-cmd.mjs';
import { useHelperModel } from './subagents-cmd.mjs';
import { existsSync } from 'node:fs';
import { modelPath, serverBinOf, engineOf, MODELS } from '../../../models/index.mjs';
import { saveSettings } from './store.mjs';
import { localByWord } from './model-menu.mjs';

// /model <name>: straight to a model on this Mac (the window's model menu sends it; 14 Dec 2026). From a remote it
// comes back to this Mac with that model (pickHere: the remote stays saved, off); here a different model restarts
// the model server in place, as a pick in /model does. One whose file or engine is not here says how to get it.
export function useLocalModel(self, word) {
  const picked = localByWord(word);
  if (!picked) { self.push({ type: 'note', text: `/model: no model "${word}" on this Mac's list. The models: ${Object.values(MODELS).map((m) => `${m.id} (${m.name})`).join(', ')}.`, tone: 'warn' }); return false; }
  const missing = [!existsSync(modelPath(picked)) && `downloads it (${(picked.bytes / 1e9).toFixed(1)} GB)`, picked.engine && !existsSync(serverBinOf(picked)) && (engineOf(picked).python ? 'sets up its Python (a few minutes)' : 'builds its model server (about 3 minutes)')].filter(Boolean);
  if (missing.length) { self.push({ type: 'note', text: `${picked.name} is not ready on this Mac yet: coding setup --model ${picked.id} ${missing.join(' and ')}. Then pick it again.`, tone: 'warn' }); return false; }
  if (self.model.remote) { self.pickHere(picked); return true; }
  if (picked.id === self.model.id) { self.push({ type: 'note', text: `Already on ${picked.name}, on this Mac.`, tone: 'dim' }); return true; }
  saveSettings({ model: picked.id });
  self.switchModel(picked);
  return true;
}

export const MODEL_COMMANDS = ['start', 'stop', 'autostart', 'model', 'tune', 'profiles', 'subagents', 'alone', 'usage', 'key', 'stats', 'doctor'];

export function slashModel(self) {
  return async (cmd, arg, busy, line) => {
    switch (cmd) {
      case 'start':
        self.startFnRef.current();
        break;
      case 'stop':
        await self.stopFnRef.current();
        break;
      case 'autostart': {
        if (!arg.trim()) { self.openChoice('autostart'); break; }
        self.applyChoice('autostart', /^(on|yes|true)$/i.test(arg.trim()) ? 'on' : 'off');
        break;
      }
      case 'model': {
        if (arg.trim()) { useLocalModel(self, arg.trim()); break; }
        self.openModelPicker();
        break;
      }
      // /tune: the panel (tune-cmd.mjs openTune); /tune notes <text> or off: the model's own instructions;
      // /tune test: its settings on the Arena's three short tasks (t in the panel does the same after saving).
      case 'tune': {
        const m = /^notes?(?:\s+([\s\S]*))?$/i.exec(arg.trim());
        if (m && !m[1]?.trim()) { const notes = (self.limitsRef.current.notes ?? ''); self.push({ type: 'note', text: notes ? `${self.model.remote?.model ?? self.model.name}’s own instructions: ${notes}` : 'No instructions of its own: /tune notes <what it should do> gives it some.', tone: 'dim' }); break; }
        if (m) { saveTuneNotes(self, m[1]); break; }
        if (/^test$/i.test(arg.trim())) { await startTuneTest(self); break; }
        openTune(self);
        break;
      }
      case 'profiles': {
        self.openProfilesPanel();
        break;
      }
      // /subagents is a row group of /profiles now (8 Oct 2026, the owner's pick): typed, it opens there.
      case 'subagents': {
        // /subagents on | off | toggle: the sub agents switch (4 Dec 2026, panels-settings.mjs applyChoice).
        if (/^(on|off|toggle)$/i.test(arg.trim())) { self.applyChoice('subagents', arg.trim().toLowerCase()); break; }
        // /subagents <model> (subagents-cmd.mjs): the helpers on that model; alone, /profiles on its AIs group.
        if (arg.trim()) { await useHelperModel(self, arg.trim()); break; }
        self.openProfilesPanel({ group: 'ai' });
        break;
      }
      // /alone (16 Dec 2026): working alone on hearth in Bypass (agent.mjs aloneOn, agent-checks.mjs answerAlone).
      // /alone on | off | toggle: flip the switch (panels-settings.mjs applyChoice); alone, open the picker.
      case 'alone': {
        if (/^(on|off|toggle)$/i.test(arg.trim())) { self.applyChoice('alone', arg.trim().toLowerCase()); break; }
        self.openChoice('alone');
        break;
      }
      case 'usage': {
        // The Claude API's usage (claude-usage.mjs, usage-bar.mjs): a card over the prompt, esc closes it.
        if (self.model.remote?.kind !== 'claude') { self.push({ type: 'note', text: `/usage shows what the Claude API has cost; this window runs on ${self.model.remote ? self.model.remote.label : 'this Mac'}. /remote claude connects it.`, tone: 'dim' }); break; }
        // /usage spent 112.40 (off takes it out) · /usage key opens the card to paste an Admin key. (/usage balance and
        // /usage limit went on 19 Nov 2026, the owner: "remove the balance overall": no "left" is shown.)
        const [what, ...rest] = arg.trim().split(/\s+/);
        if (/^(balance|limit)$/i.test(what ?? '')) { self.push({ type: 'note', text: '/usage no longer keeps a balance or a limit: Agentic Coder shows only what was spent. The Console’s Billing page has your balance.', tone: 'dim' }); break; }
        if (/^spent$/i.test(what ?? '') && rest.length) { self.saveUsageEdit({ id: what.toLowerCase(), value: rest.join(' ') }); break; }
        if (/^(spent|key)$/i.test(what ?? '')) { self.setPicker({ kind: 'usage', asking: false, editing: { id: what.toLowerCase(), value: '', cursor: 0 } }); break; }
        self.setPicker({ kind: 'usage', asking: false });
        break;
      }
      // /key (19 Nov 2026): your Claude API keys, by name (app-claude-keys.mjs).
      case 'key':
        self.keyCommand(arg);
        break;
      case 'stats':
        self.push({ type: 'panel', title: 'Stats', pad: 20, rows: [
          ['model', `${self.model.name}${self.model.edited ? ` · ${self.model.edited.edits.length} edit${self.model.edited.edits.length === 1 ? '' : 's'} · saved ${new Date(self.model.edited.saved).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}`],
          ['context used', `${(self.stats.ctxUsed ?? self.agent.ctxUsed).toLocaleString()} of ${self.agent.ctx.toLocaleString()} tokens`],
          ['writing speed', self.stats.tps ? `${self.stats.tps.toFixed(1)} tokens/s (last reply)` : '—'],
          ['reading speed', self.stats.pps ? `${Math.round(self.stats.pps)} tokens/s (last long read)` : '—'],
          ['written so far', `${(self.stats.outTokens ?? 0).toLocaleString()} tokens in ${self.stats.requests ?? 0} replies`],
          ['memory', `${self.ramGb ? `${self.ramGb.toFixed(1)} GB` : '—'}${self.memoryNote.current ? ` · ${self.memoryNote.current}` : ''}`],
          ['pictures', self.agent.canSee ? 'on: it can look at pictures' : self.model.vision ? 'off: turns on when you attach one (ctrl+v, a dragged file, @file.png)' : 'this model cannot look at pictures'],
          ['search', `embedder ${showLimit('embedder', self.limitsRef.current.embedder)} · retriever ${showLimit('retriever', self.limitsRef.current.retriever).toLowerCase()} · reranker ${showLimit('reranker', self.limitsRef.current.reranker)}${self.agent.reranker?.last ? ` (last ${(self.agent.reranker.last.ms / 1000).toFixed(1)} s for ${self.agent.reranker.last.pieces})` : ''} · /effort moves them`],
          ['limits', `context ${showLimit('context', self.limitsRef.current.context)} · thinking cap ${showLimit('thinking', self.limitsRef.current.thinking)} · ${self.limitsRef.current.tries} tries · ${self.limitsRef.current.steps} steps · /effort moves them`],
          ['loaded', self.modelOffNow() ? 'no: the model is off · /start loads it' : self.model.remote || self.opts.url ? 'not by Agentic Coder' : `yes · until /stop or you quit${self.settings.modelAtStart ? ' · loads as a window opens (/autostart)' : ''}`],
          ['server', self.model.remote ? `remote ${remoteLabel(self.settings.remote)} · ${kindWord(self.settings.remote?.kind)}${self.remoteRef.current.conn ? '' : ' · not connected'}` : self.serverRef.current?.port ? `port ${self.serverRef.current.port} · restarts ${self.serverRef.current.restarts}` : self.opts.url ?? (self.modelOffNow() ? 'off' : '—')],
        ] });
        break;
      case 'doctor':
        self.doctor();
        break;
    }
  };
}
