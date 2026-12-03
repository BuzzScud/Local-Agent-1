// Tool calls' ids, made to be one each (3 Dec 2026, the owner, after a 47-minute run on hearth: "is it wired in correctly?
// audit it"). hearth's seat gateway numbers the calls of each reply from 0, so 59 of that conversation's 77 calls were
// all `call_0`. The app pairs a call's result with its call by that id: the memory's tidy (agent-room.mjs dropSuperseded)
// took 30 outputs of different commands for older runs of the last one and removed them, so the model lost what it had
// found; and the Claude API refuses a conversation whose tool_use ids repeat. Now:
// - a reply's calls get an id the conversation has not used yet (freshIds), whatever the service sends;
// - a result is paired with its call by order, the newest call of that id before it (pairedResults), for a
//   conversation saved before this;
// - the Claude API gets the conversation with every id once (uniqueIds), the results following their calls.
let seq = 0;
export const newCallId = () => `call_${Date.now().toString(36)}_${(seq++).toString(36)}`;

const usedIds = (messages) => {
  const used = new Set();
  for (const m of messages ?? []) for (const tc of m?.tool_calls ?? []) if (tc?.id) used.add(tc.id);
  return used;
};

// A reply's calls, each with an id the conversation has not used: a missing or repeated one gets a new id. The calls
// are changed in place (they are the turn's own), and returned.
export function freshIds(calls, messages = []) {
  const used = usedIds(messages);
  for (const c of calls ?? []) {
    if (!c) continue;
    if (!c.id || used.has(c.id)) c.id = newCallId();
    used.add(c.id);
  }
  return calls;
}

// Each tool result with the call it answers: the newest assistant message before it that has a call of that id.
// → Map(result message → { call, from: that assistant message }).
export function pairedResults(messages) {
  const out = new Map();
  const open = new Map(); // id → { call, from }, from the assistant messages seen so far (a newer one wins)
  for (const m of messages ?? []) {
    if (m?.role === 'assistant') for (const tc of m.tool_calls ?? []) { if (tc?.id) open.set(tc.id, { call: tc, from: m }); }
    else if (m?.role === 'tool' && open.has(m.tool_call_id)) out.set(m, open.get(m.tool_call_id));
  }
  return out;
}

// The conversation with every call's id used once: a repeated id gets a new one, and the results after that message
// that answer it follow it. The messages are copied where they change; the rest are the same objects.
export function uniqueIds(messages) {
  const used = new Set();
  const now = new Map(); // id as stored → id as sent, for the results after the newest call of it
  let changed = false;
  const out = (messages ?? []).map((m) => {
    if (m?.role === 'assistant' && m.tool_calls?.length) {
      let again = false;
      const calls = m.tool_calls.map((tc) => {
        if (!tc?.id) return tc;
        const id = used.has(tc.id) ? newCallId() : tc.id;
        used.add(id);
        now.set(tc.id, id);
        if (id === tc.id) return tc;
        again = true;
        return { ...tc, id };
      });
      if (!again) return m;
      changed = true;
      return { ...m, tool_calls: calls };
    }
    if (m?.role === 'tool' && now.has(m.tool_call_id) && now.get(m.tool_call_id) !== m.tool_call_id) {
      changed = true;
      return { ...m, tool_call_id: now.get(m.tool_call_id) };
    }
    return m;
  });
  return changed ? out : messages;
}
