// The agent's event feed: one JSON line per thing that happens, versioned, the same for every front end (the architecture
// audit of 14 Dec 2026: the Mac window copied the terminal's screen, the web started runs of its own, and only a loop's
// run had a feed, cut short to what the loop board shows). Every event the Agent emits goes out whole, as data: the turn
// starting and ending, what the model writes and thinks as it streams, each step and its result, a question for you, the
// plan, notes, the context and timing lines. `coding -p --events` prints it; the Mac window gets it beside the screen
// (window/bridge.mjs). Answers come back the way a loop's run takes them (app/loop-run.mjs: { t: 'answer', id, choice }).
export const FEED_VERSION = 1;

// Every event the Agent emits (agent.mjs and its parts), in the order a turn meets them. A new event is added here; the
// feed test fails for one the agent emits that is not listed.
export const FEED_TYPES = [
  'turn-start', 'sorted', 'route', 'context', 'memory', 'waiting', 'read-why', 'queued', 'busy', 'served', 'profile-route',
  'reasoning', 'text', 'tool-writing', 'reply-dropped', 'assistant', 'tool-ask', 'auto-check', 'tool-running', 'tool',
  'todos', 'flow-step', 'tries-done', 'steered', 'helper', 'note', 'timing', 'stats', 'compacted', 'jobs-waiting',
  'turn-end', 'settled', 'mode', 'way', 'lean', 'cwd', 'state', 'screen-setup', 'end',
];

// An event as data: functions and circular parts left out, a picture's bytes as their size, a Set or Map as a list.
export function feedData(value, seen = new WeakSet(), depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (typeof value === 'bigint') return String(value);
  if (typeof value !== 'object') return value;
  if (depth > 12 || seen.has(value)) return undefined;
  seen.add(value);
  if (value instanceof Set) return [...value].map((v) => feedData(v, seen, depth + 1));
  if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [String(k), feedData(v, seen, depth + 1)]));
  if (value instanceof Error) return { error: value.message };
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return { bytes: value.byteLength };
  if (Array.isArray(value)) return value.map((v) => feedData(v, seen, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    // A picture's data (a base64 string) is its size here: the feed says what happened, not every byte of it.
    if (k === 'data' && typeof v === 'string' && v.length > 2048) { out.dataBytes = v.length; continue; }
    const d = feedData(v, seen, depth + 1);
    if (d !== undefined) out[k] = d;
  }
  return out;
}

// One line of the feed for an event.
export function feedLine(type, ev, at = Date.now()) {
  const data = ev && typeof ev === 'object' && !Array.isArray(ev) ? feedData(ev) : { value: feedData(ev) };
  return JSON.stringify({ v: FEED_VERSION, t: type, at, ...data });
}

// Every event of an agent, as lines to write(line). → a function that stops it.
export function attachFeed(agent, write) {
  const offs = FEED_TYPES.map((type) => {
    const on = (ev) => { try { write(feedLine(type, ev)); } catch { /* the reader is gone */ } };
    agent.on(type, on);
    return () => agent.off(type, on);
  });
  return () => offs.forEach((off) => off());
}

// A line read back: the event, or null for a line that is not the feed's (or a version this reader does not know).
export function readFeedLine(line) {
  try {
    const o = JSON.parse(line);
    return o && o.v === FEED_VERSION && typeof o.t === 'string' ? o : null;
  } catch { return null; }
}
