// The window's side of shared conversations (conv-sync.mjs; 12 Dec 2026, the owner's picks): it says which conversation
// it has open, so the other Mac marks it "● open on M4" and asks first; it lets one go when the other Mac takes it over
// (stops saving it and says where it went); and it asks first before taking over one open in a window there.
import { HOME } from '../../../models/index.mjs';
import { noteOpen, takeLetGo, openOn, syncStatus } from './conv-sync.mjs';
import { letGoFromMac, pokeMacs } from './door.mjs';
import { macName, loadSettings } from './store.mjs';

// One window = one app process: what it let go, by id ({ id, to, at }), and its once-a-second look.
let gone = null;
let ticking = null;
const timeOf = (iso) => { const d = new Date(iso ?? Date.now()); return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
const nameOf = (host) => { try { return macName(host); } catch { return host; } };

// Each second: the open conversation said (or none, after /clear), and a take-over from the other Mac seen.
export function sharedTick(self, { home = HOME, every = 1000 } = {}) {
  if (ticking) return;
  const look = () => {
    const s = self.sessionRef?.current;
    const id = s?.title ? s.id : null;
    if (gone && gone.id !== id) gone = null;
    noteOpen(gone ? null : id, { home });
    if (!id) return;
    const m = takeLetGo(id, { home });
    if (!m) return;
    gone = { id, to: nameOf(m.to), at: m.at };
    noteOpen(null, { home });
    if (self.agent?.busy) { try { self.interrupt?.(); } catch {} }
    self.push?.({ type: 'note', text: `Continued on ${gone.to} at ${timeOf(gone.at)}. This window stopped saving it, so nothing splits. /resume brings it back here (it asks ${gone.to} first).`, tone: 'warn' });
  };
  ticking = setInterval(look, every);
  ticking.unref?.();
  process.once('exit', () => { try { noteOpen(null, { home }); } catch {} });
  look();
}

// A save here: none for a conversation let go; else the window says it has it open, and the other Macs are told.
export function shouldSave(self) {
  const id = self.sessionRef?.current?.id;
  if (gone && gone.id === id) return false;
  sharedTick(self);
  noteOpen(id);
  pokeMacs();
  return true;
}

// A message typed into a conversation the other Mac took over: not sent, said why.
export function letGoBlocks(self) {
  const id = self.sessionRef?.current?.id;
  if (!gone || gone.id !== id) return false;
  self.push({ type: 'note', text: `This conversation went on on ${gone.to}. /resume brings it back here (it asks ${gone.to} first), or /clear starts a new one.`, tone: 'warn' });
  return true;
}

// Ask first (the owner's pick): a conversation open in a window on the other Mac opens here only after a yes.
// true when it asked (resumeSession stops there).
export function askTakeOver(self, id, { home = HOME } = {}) {
  const host = openOn(id, { home });
  if (!host) return false;
  const mac = nameOf(host);
  let me = 'this Mac';
  try { me = loadSettings().thisMac || me; } catch {}
  self.setPicker({ title: `Open on ${mac} right now`, kind: 'take', index: 0, items: [
    { key: `take:${host}:${id}`, label: 'Take it over here', desc: `${mac}'s window stops saving it and says it continued on ${me}` },
    { key: 'cancel', label: 'Cancel', desc: `leave it on ${mac}` },
  ] });
  return true;
}
// The yes: the other Mac lets it go and its last save comes here, then it opens. Not reached: the copy here opens,
// said as such (if both go on, both are kept).
export async function takeOver(self, key) {
  const m = /^take:([^:]+):(.+)$/.exec(String(key));
  if (!m) return;
  const [, host, id] = m;
  const mac = nameOf(host);
  self.push({ type: 'note', text: `Taking it over from ${mac}…`, tone: 'dim' });
  let said;
  try { const k = await letGoFromMac(host, id); said = k === 'both' ? `Taken over from ${mac}. It had gone on here too, so ${mac}'s version is kept beside it in /resume.` : `Taken over from ${mac}: its window stopped saving it, and it goes on here.`; } catch (e) { said = `${mac} did not answer (${e.message}). This is the copy last shared from it; if its window goes on too, both are kept.`; }
  if (self.resumeSession(id, { takeOver: true })) self.push({ type: 'note', text: said, tone: 'dim' });
}

// The window's "Shared with M2 · up to date" line: the saved Macs by name and how the door's last look went (read at
// most every 5 s). null with no Mac saved.
let lineAt = 0, line = null;
export function sharedLine(settings, { home = HOME, now = Date.now() } = {}) {
  if (now - lineAt < 5000) return line;
  lineAt = now;
  const macs = settings?.macs ?? [];
  if (!macs.length) return (line = null);
  const st = syncStatus({ home });
  const names = macs.map((h) => String(settings.macNames?.[h] ?? h));
  const bad = macs.filter((h) => st[h] && st[h].ok === false);
  return (line = { with: names.join(', '), me: settings.thisMac || 'this Mac', ok: !bad.length && macs.some((h) => st[h]?.ok), why: bad.length ? st[bad[0]].why ?? null : null });
}
// A take-over asked for by id (the window's Ask first card): to whichever Mac has it open.
export function takeOverId(self, id, { home = HOME } = {}) {
  const host = openOn(id, { home });
  if (!host) return self.resumeSession(id, { takeOver: true });
  return takeOver(self, `take:${host}:${id}`);
}
