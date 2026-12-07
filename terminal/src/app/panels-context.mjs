// The window's panels, /context (7 Dec 2026, the owner's pick "A1 · Meter"; context-window.mjs has the sizes and the
// meter's numbers): the context window changed where it is shown. /context opens the meter and the sizes (←→, enter),
// /context 32k sets it at once, and the window's ctx pop-up sends the same change (bridge.mjs act 'ctx-set').
// A change is /effort's Context row on a service (panels-effort.mjs saveEffortLimits): kept for the model on that
// service (settings.json contexts), and this window's connection, agent and rules take it at once. On hearth nothing
// loads again (its door picks the copy); on another Ollama service the model loads again at the new size.
import { setEndpoint, endpointOf, sourceOf, remoteLabel } from '../../../models/index.mjs';
import { limitOf, windowView, parseSize, sizeProblem, ctxWord, stepSize } from './context-window.mjs';

export function panelsContext(self) {
  // What the meter shows now: null when this window is not on a service whose window can be changed here.
  const ctxWindowNow = () => {
    const conn = self.remoteRef.current?.conn;
    if (!self.model?.remote || !conn) return null;
    const source = sourceOf(self.settings.remote ?? {});
    const ollama = conn.info?.ollama ?? null;
    const limit = limitOf({ source, ollama });
    if (!limit) return null;
    const a = self.agent;
    const cleanAt = a ? Math.round((a.cleanCap ?? a.ctx) * (a.trimAt ?? 0.9)) : null;
    return windowView({ ctx: self.agent?.ctx ?? conn.ctx, used: Number(self.stats?.ctxUsed) || 0, cleanAt, limit, service: remoteLabel(self.settings.remote ?? {}), hearth: source === 'hearth' });
  };

  // The change, from the picker, /context 32k or the window. Answers the words said (a note), or null.
  const setContextWindow = (n) => {
    const conn = self.remoteRef.current?.conn;
    const v = ctxWindowNow();
    if (!v || !conn) { self.push({ type: 'note', text: self.model?.remote ? 'This service’s window is changed in /remote (More ▸ Context).' : 'On this Mac the context is /effort’s Context row.', tone: 'dim' }); return null; }
    const problem = sizeProblem(n, v.limit, v.hearth ? 'hearth' : v.service);
    if (problem) { self.push({ type: 'note', text: `The context window stays ${ctxWord(v.ctx)}: ${problem}.`, tone: 'warn' }); return null; }
    if (n === v.ctx) { self.setPicker((p) => (p?.kind === 'context' ? null : p)); return null; }
    // A model that must load again at the new size waits for a quiet window (as /effort's Context row does); hearth does not load anything.
    const reload = !v.hearth && Boolean(conn.info?.ollama);
    if (reload && self.busyNow()) { self.push({ type: 'note', text: 'Agentic Coder is busy (a reply, or a model loading): change the window when it is done. Nothing was changed.', tone: 'warn' }); return null; }
    const name = self.model.remote.model;
    const from = v.ctx;
    self.setServiceCtx(name, n);
    conn.numCtx = n;
    setEndpoint(conn.url, { ...endpointOf(conn.url), numCtx: n });
    conn.ctx = n;
    self.agent.ctx = n;
    self.setCtx(n);
    self.agent.syncRules?.();
    const text = `Context window ${ctxWord(from)} → ${ctxWord(n)} for ${name}${v.hearth ? ' on hearth' : ''}: kept for it, and the next request uses it${reload ? ' (it loads again on the service at that size)' : ''}.`;
    self.push({ type: 'note', text, tone: 'dim' });
    if (reload) { conn.info.ollama = { ...conn.info.ollama, loaded: false }; self.preloadRemote?.(conn); }
    self.setPicker((p) => (p?.kind === 'context' ? null : p));
    return text;
  };

  // /context: the meter and the sizes; /context 32k: set at once.
  const contextCommand = (arg = '') => {
    const a = String(arg ?? '').trim();
    if (a) { setContextWindow(parseSize(a) ?? 0); return; }
    const v = ctxWindowNow();
    if (!v) { setContextWindow(0); return; }
    self.setPicker({ kind: 'context', at: Math.max(0, v.sizes.findIndex((s) => s.on)) });
  };
  const contextKeys = (pk, ch, key) => {
    const v = ctxWindowNow();
    if (!v || key.escape || ch === 'q') { self.setPicker(null); return; }
    if (key.leftArrow || key.rightArrow) { self.setPicker({ ...pk, at: stepSize(v, pk.at, key.rightArrow ? 1 : -1) }); return; }
    if (key.return) { const s = v.sizes[pk.at]; if (s?.ok) setContextWindow(s.n); }
  };
  return { ctxWindowNow, setContextWindow, contextCommand, contextKeys };
}
