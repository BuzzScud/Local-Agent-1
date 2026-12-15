import { noted } from '../quiet.mjs';
// Orchestrate's tasks (10 Dec 2026, hearth's Orchestrate panel: the owner's "orchestrate everything coming in", Design B). An
// operator on hearth gives this Agentic Coder a task; a window running on hearth (its key, /remote hearth) asks hearth's door for
// its tasks every TASKS_EVERY_MS with that same key (GET <site>/door/api/tasks?tool=agentic-coder), sends the next one as a
// message once the window is free, and tells hearth how it went (POST …/api/tasks/<id>: working, then done or failed when the
// reply ends). hearth hands each task to one asker only, so two windows never both run it. Nothing runs while the window is
// not on hearth.
export const TASKS_EVERY_MS = Number(process.env.AGENTIC_TASKS_MS) || 15000;
export const TOOL = 'agentic-coder';

// The door's tasks address on the same site as the window's hearth address (https://employee.hearth.monster/door/v1 → …/door/api/tasks).
export function tasksUrl(url) {
  try { return `${new URL(url).origin}/door/api/tasks`; } catch { return null; }
}
// What goes into the chat: the task's words, with where to work first when the operator named a folder.
export function taskText(t) {
  const text = String(t?.text ?? '').trim();
  const folder = String(t?.folder ?? '').trim();
  return folder && folder !== 'where it is now' ? `Work in the ${folder} folder. ${text}` : text;
}
// How a reply's end reads to hearth: (reason from the turn-end event) → [state, note].
export function endOf({ reason, secs, steps } = {}) {
  if (reason === 'interrupted') return ['failed', 'stopped in Agentic Coder before it finished'];
  const n = Number(steps) || 0;
  return ['done', `finished in Agentic Coder${secs ? ` in ${Math.round(secs)} s` : ''}${n ? ` · ${n} ${n === 1 ? 'step' : 'steps'}` : ''}`];
}

// urlOf(): the window's hearth address, or null when it isn't on hearth. headersOf(url): its key's header. busy(): a reason the
// window can't take a message now, or null. send(text): sends it as a typed message. say(text): a note in the window.
export function hearthTasks({ urlOf, headersOf, busy, send, say = () => {}, fetchFn = (...a) => fetch(...a), every = TASKS_EVERY_MS, timers = { setInterval, clearInterval } } = {}) {
  const pending = [];
  let running = null;
  let asking = false;
  const report = async (url, id, state, note) => {
    const base = tasksUrl(url);
    if (!base) return;
    try {
      await fetchFn(`${base}/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headersOf(url) }, body: JSON.stringify({ state, note: String(note ?? '').slice(0, 280) }) });
    } catch (e) { noted('hearth-tasks fetch', e); /* hearth hears nothing; its panel shows the task as quiet after a while */ }
  };
  const tick = async () => {
    if (asking) return;
    const url = urlOf();
    if (!url) return;
    asking = true;
    try {
      const r = await fetchFn(`${tasksUrl(url)}?tool=${TOOL}`, { headers: headersOf(url) });
      if (r?.ok) for (const t of (await r.json())?.tasks ?? []) if (t?.id && !pending.some((p) => p.id === t.id)) pending.push({ ...t, url });
    } catch (e) { noted('hearth-tasks fetch', e); /* offline for a moment: the next tick asks again */ }
    finally { asking = false; }
    if (running || !pending.length || busy()) return;
    const t = pending.shift();
    running = { id: t.id, url: t.url };
    say(`A task from hearth's Orchestrate${t.folder ? ` (${t.folder})` : ''}: ${String(t.text).slice(0, 160)}`);
    await report(t.url, t.id, 'working', 'started in Agentic Coder');
    try { send(taskText(t)); } catch (e) { await report(t.url, t.id, 'failed', `it couldn't be sent: ${e?.message ?? e}`); running = null; }
  };
  const timer = timers.setInterval(() => { tick().catch(() => {}); }, every);
  timer?.unref?.();
  return {
    tick,
    pending,
    get running() { return running; },
    // The window's reply ended (app-run.mjs turn-end): the task it was on is done, or stopped.
    async turnEnded(ev) {
      if (!running) return;
      const r = running;
      running = null;
      const [state, note] = endOf(ev);
      await report(r.url, r.id, state, note);
    },
    stop() { timers.clearInterval(timer); },
  };
}
