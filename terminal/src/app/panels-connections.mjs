// The window's panels, /connections (7 Dec 2026, the owner's pick "B · Like phone widgets"; connections.mjs has the
// cards): the board, its keys, the checks that colour its cards, and a refused key put right in place.
// A card's own set-up is the panel it always had (/remote's form, /mcp, /web, /profiles, /jumptomac): the board opens
// it. A new key typed on a card goes through /remote's own Connect (connectForm): checked first, kept in the Keychain
// only when it works, then this window connects; a key that does not work leaves /remote's form open with what it found.
import { probe, claudeProbe, readKey, keyIdOf, directUrl, CLAUDE_HOST, sourceOf, modelById, MODELS, DEFAULT_MODEL } from '../../../models/index.mjs';
import { cardsOf, openBoard, moveBoard, enterOf, keyProblem, colsFor } from './connections.mjs';
import { remotesOf, openForm } from './remote-form.mjs';
import { readProfiles } from './profiles.mjs';
import { webSettings } from './web-form.mjs';
import { readState, doorRunning, savedMacs } from './door.mjs';

// A check asks the service for its list of models, never a reply: no tokens, no model loaded.
const CHECK_MS = 6000;

export function panelsConnections(self) {
  // What the board knows beyond the files: the last check of each service, and the door (its look runs ps, so it is
  // read when the board opens and at r, not at every drawing).
  const st = () => (self.connRef.current ??= { live: {}, door: null, checks: 0 });

  const doorNow = () => {
    const d = readState();
    return { on: Boolean(d.on), running: d.on ? doorRunning(d) : false, macs: savedMacs(self.settings) };
  };

  // The cards as they are now. Read at each drawing and each key, from what the window holds.
  const boardNow = () => {
    const settings = self.settings;
    const saved = remotesOf(settings);
    let profiles = null;
    try { profiles = readProfiles(settings); } catch { profiles = null; }
    const remote = self.remoteRef.current;
    const win = remote.on && settings.remote ? { source: sourceOf(settings.remote), state: remote.conn ? 'on' : self.S.current.remoteState === 'down' ? 'down' : 'connecting', why: remote.why ?? null } : null;
    // This Mac's model by name before it was ever loaded (the remote-down question names it the same way).
    const local = self.localModelRef.current ?? modelById(settings.model) ?? MODELS[DEFAULT_MODEL];
    const here = { name: local?.name ?? null, gb: local?.bytes ? local.bytes / 1e9 : null, on: !remote.on && !self.modelOffNow?.() };
    const mcp = self.mcpHub ? self.mcpHub.status() : null;
    return cardsOf({ settings, saved, profiles, live: st().live, win, mcp, web: webSettings(settings.web), door: st().door ?? { on: false, running: false, macs: [] }, here });
  };

  // One service checked: its address and saved key, the list of models (never a reply).
  const checkOne = async (src, r) => {
    const key = r.key ? readKey(keyIdOf(r)) : src === 'claude' ? process.env.ANTHROPIC_API_KEY ?? null : null;
    if (r.key && !key) return { ok: false, why: 'its API key is missing from the Keychain' };
    const signal = AbortSignal.timeout(CHECK_MS + 1000);
    if (r.kind === 'claude') {
      const res = await claudeProbe({ url: r.address ? directUrl(r) : `https://${CLAUDE_HOST}`, key, model: r.model, reply: false, signal, timeoutMs: CHECK_MS });
      return res.ok ? { ok: true, ms: res.ms } : { ok: false, why: res.error };
    }
    const res = await probe({ url: directUrl(r), kind: r.kind, key, model: r.model, reply: false, autoPick: false, signal, timeoutMs: CHECK_MS, hearth: src === 'hearth' });
    return res.ok ? { ok: true, ms: res.ms } : { ok: false, why: res.error };
  };
  // Every saved service checked at once (one through an SSH tunnel is checked when it is used). The board is drawn
  // again as each answer comes; a board closed meanwhile is left closed.
  const checkAll = () => {
    const s = st();
    const n = ++s.checks;
    s.door = doorNow();
    const saved = remotesOf(self.settings);
    for (const [src, r] of Object.entries(saved)) {
      if (!r || r.connect === 'ssh') continue;
      s.live = { ...s.live, [src]: { state: 'checking' } };
      checkOne(src, r).catch((e) => ({ ok: false, why: e.message })).then((res) => {
        if (s.checks !== n) return;
        s.live = { ...s.live, [src]: res };
        self.setPicker((p) => (p?.kind === 'connections' ? { ...p, stamp: Date.now() } : p));
      });
    }
  };

  // /connections, or the remote-down question's "Paste a new key" (keyFor: the service whose key it opens on).
  const openConnections = ({ focus = null, keyFor = null } = {}) => {
    st().door = doorNow();
    const { cards } = boardNow();
    self.setPicker(openBoard({ cards, focus: focus ?? keyFor, keyFor }));
    checkAll();
  };

  // What enter (or a click in the window) does on a card.
  const doCard = (pk, card) => {
    const go = enterOf(card);
    if (go.do === 'key') { self.setPicker({ ...pk, view: 'key', keyFor: go.source, typed: '', note: null }); return; }
    if (go.do === 'remote') { self.openRemoteForm({ source: go.source }); return; }
    if (go.do === 'mcp') { self.openMcpPicker(); return; }
    if (go.do === 'web') { self.openWebPicker(); return; }
    if (go.do === 'door') { self.openJumpBox(); return; }
    if (go.do === 'add') self.openRemoteForm({});
  };

  // The key field's enter: looked at, then handed to /remote's Connect for that service.
  const submitKey = (pk) => {
    const typed = String(pk.typed ?? '').trim();
    const problem = keyProblem(pk.keyFor, typed);
    if (problem) { self.setPicker({ ...pk, note: problem }); return; }
    const f = openForm(self.settings, { on: Boolean(self.remoteRef.current.on), source: pk.keyFor, mac: self.sharedRef.current });
    self.connectForm({ ...f, keys: { ...f.keys, [pk.keyFor]: typed } });
  };

  const connectionsKeys = (pk, ch, key) => {
    if (pk.view === 'key') {
      if (key.escape) { self.setPicker({ ...pk, view: 'board', keyFor: null, typed: '', note: null }); return; }
      if (key.return) { submitKey(pk); return; }
      if (key.backspace || key.delete) { self.setPicker({ ...pk, typed: pk.typed.slice(0, -1), note: null }); return; }
      if (ch && !key.ctrl && !key.meta && !/[\r\n\x1b]/.test(ch)) self.setPicker({ ...pk, typed: (pk.typed + ch).replace(/\s+/g, ''), note: null });
      return;
    }
    const { cards } = boardNow();
    if (key.escape || ch === 'q') { self.setPicker(null); return; }
    if (key.return) { doCard(pk, cards[pk.index]); return; }
    if (ch === 'r') { self.setPicker({ ...pk, note: 'Checking every service again…' }); checkAll(); return; }
    if (ch === 'j') { self.openProfilesPanel({ group: 'ai' }); return; }
    if (ch === 'a') { self.openRemoteForm({}); return; }
    const next = moveBoard(pk, cards, key, colsFor(self.columns ?? 100));
    if (next !== pk) self.setPicker({ ...next, note: null });
  };
  // A paste into the key field (a key is pasted far more than typed); on the board, a paste does nothing.
  const connectionsPaste = (pk, text) => {
    if (pk.view !== 'key') return;
    self.setPicker({ ...pk, typed: (pk.typed + String(text ?? '')).replace(/\s+/g, ''), note: null });
  };
  // A click in the window (bridge.mjs act): a card picked, its fix, a check, the key field.
  const connectionsAct = (m) => {
    const pk = self.S.current.picker;
    if (pk?.kind !== 'connections') return;
    const { cards } = boardNow();
    if (m.do === 'conn-close') { self.setPicker(null); return; }
    if (m.do === 'conn-check') { checkAll(); return; }
    if (m.do === 'conn-jobs') { self.openProfilesPanel({ group: 'ai' }); return; }
    if (m.do === 'conn-card') {
      const i = cards.findIndex((c) => c.id === m.id);
      if (i < 0) return;
      const at = { ...pk, index: i, view: 'board', keyFor: null, typed: '', note: null };
      if (m.open) doCard(at, cards[i]); else self.setPicker(at);
      return;
    }
    if (m.do === 'conn-key-cancel') { self.setPicker({ ...pk, view: 'board', keyFor: null, typed: '', note: null }); return; }
    if (m.do === 'conn-key' && pk.view === 'key') submitKey({ ...pk, typed: String(m.key ?? '') });
  };
  return { openConnections, connectionsKeys, connectionsPaste, connectionsAct, boardNow, checkConnections: checkAll };
}
