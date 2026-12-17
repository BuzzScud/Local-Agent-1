// Streams one chat completion from llama-server (OpenAI format) and turns the
// SSE chunks into simple events: reasoning, text, tool-call pieces, done.
// A remote (/remote) is asked the same way, with its API key; an
// OpenAI-compatible one (not llama.cpp) gets only the standard fields, an
// Ollama service its own chat (streamOllama: the only one that takes a context
// size), and the Claude API goes through Anthropic's own Messages API (claude.mjs).
// A server that answers with an error throws one carrying its status: it is up,
// it said no (the agent connects again only when the connection itself broke).
// Bun's fetch gives up on a request that receives nothing for 6 minutes ("The operation
// timed out.", before the first word or mid-reply); a busy service or a long conversation
// read again takes longer, so the model's requests turn that off (timeout: false). Esc
// still stops them (signal).
import { thinkingKwargs, thinkingLevel, endpointOf, authHeaders, isOutOfMemory, hearthList, keyListRefusal, refusalOf } from '../../../models/index.mjs';
import { streamClaude } from './claude.mjs';
import { openAIMessages, ollamaMessages } from './images.mjs';
import { splitThink } from './think-tags.mjs';
import { withBusyRetry, retryAfterHeader, isBusy, isHearthDown, pause } from './busy.mjs';
import { noteServed, noteSpill } from './profile-meters.mjs';
import { recordSpend } from './spend.mjs';
import { recorded, topOf } from './activity.mjs';
import { qwenRawFits, renderQwen35, callOpening } from './qwen-raw.mjs';

// What only llama.cpp's server reads: the slot, its prompt cache, the
// thinking switch and cap, its extra sampling. Not sent to another kind.
const LLAMA_ONLY = ['cache_prompt', 'id_slot', 'chat_template_kwargs', 'thinking_budget_tokens', 'top_k', 'min_p', 'repeat_penalty', 'typical_p', 'n_probs'];
// Standard fields a server may still refuse (an older one, or a model that
// cannot think): named in its error, they are left out of the next call to it.
const OPTIONAL = ['usage', 'reasoning_effort', 'parallel_tool_calls', 'stream_options', 'presence_penalty', 'frequency_penalty', 'top_p', 'temperature', 'seed'];
// llama.cpp's timings.cache_n (and OpenAI's prompt_tokens_details.cached_tokens) as usage.cached_tokens,
// the same field the Claude API already sets, so a step can show "reused 38k of 40k".
function usageWithCache(usage, timings) {
  const cached = Number.isFinite(usage?.cached_tokens) ? usage.cached_tokens
    : Number.isFinite(timings?.cache_n) ? timings.cache_n
    : Number.isFinite(usage?.prompt_tokens_details?.cached_tokens) ? usage.prompt_tokens_details.cached_tokens
    : null;
  if (cached == null) return usage;
  return { ...(usage ?? {}), cached_tokens: cached };
}

// Ollama names the ability, not the field: "\"llama3.2:3b\" does not support thinking".
// Only those words leave the tools out (a 400 about one tool's name must not):
// the model is then asked without them, and answers in words.
const ABILITY = { thinking: 'reasoning_effort', tools: 'tools' };
// What each model refused, by address and model: one service runs many models
// (Ollama), and one that cannot think says nothing about the next.
const refused = new Map(); // `${url} ${model}` → the fields that model refused
const refusedKey = (url, model) => `${url ?? ''}\u0000${model ?? ''}`;
// An error the server answered with (its status kept, and how long it asked to wait: busy.mjs),
// and the one for a model that does not fit (noRoom: summarizing the conversation would not make it fit).
const serverError = (text, status, res) => Object.assign(new Error(text), { status, ...(res?.headers?.get?.('retry-after') ? { retryAfter: retryAfterHeader(res.headers.get('retry-after')) } : {}) });
// A 401 or 403 in the service's own terms (remote.mjs refusalOf): the key, the service's words, or a web server in
// front of it that refused this machine's address.
const refusedError = (ep, url, status, text) => {
  const no = refusalOf(status, text, { hearth: Boolean(ep.hearth) });
  return serverError(no.kind === 'key' ? `the remote model (${ep.label ?? url}) did not accept the API key (${status}); change it in /remote` : `the remote model (${ep.label ?? url}): ${no.text}`, status);
};
const roomError = (ep, status) => Object.assign(serverError(`the service has no room to load ${ep.model} (out of GPU memory): /model picks another, or /effort a smaller Context`, status), { noRoom: true });

// The body as an OpenAI-compatible server takes it (exported for the tests).
export function openaiBody(body, { model, effort, thinking, url } = {}) {
  const out = { ...body, model };
  for (const k of LLAMA_ONLY) delete out[k];
  if (thinking && effort) out.reasoning_effort = effort;
  for (const k of refused.get(refusedKey(url, model)) ?? []) {
    if (k === 'max_tokens' && out.max_tokens !== undefined) { out.max_completion_tokens = out.max_tokens; delete out.max_tokens; }
    else if (k === 'tools') { delete out.tools; delete out.tool_choice; delete out.parallel_tool_calls; }
    else delete out[k];
  }
  return out;
}

// The field a 400 names as not taken, when it is one we can leave out.
export function refusedField(status, text, body) {
  if (status !== 400 && status !== 422) return null;
  if (/max_tokens/.test(text) && /max_completion_tokens/.test(text) && body.max_tokens !== undefined) return 'max_tokens';
  const ability = /does not support (thinking|tools)\b/.exec(text)?.[1];
  if (ability && body[ABILITY[ability]] !== undefined) return ABILITY[ability];
  return OPTIONAL.find((k) => body[k] !== undefined && new RegExp(`\\b${k}\\b`).test(text)) ?? null;
}

// toolChoice 'none' keeps the tool list in the prompt (so the saved reading of
// the instructions still matches) but lets the model only write text.
// parallel: the model may send several calls in one reply (when the model decides, agent/way.mjs).
// A model whose thinking comes between tags of its own (thinkTags: K2 Horizon)
// has it sorted from its answer on the way (think-tags.mjs).
// A remote that says it is busy is asked again after a wait (busy.mjs): { type: 'busy' } events
// come meanwhile. The wait is shared by every window on the same service (its label).
// use: another model on the same Ollama service for this one call (a /subagents helper):
// { model, numCtx, thinks, tools, family, keepAlive }, laid over the service's endpoint.
// use: another model for this one call (/subagents' helpers on an Ollama service; on the Claude API, the model alone: /btw's lowest one).
// A profile (profiles.mjs) adds its server (use.url, the call goes there), its name (meters) and its
// backup (spill): none of them is the endpoint's. An OpenAI-style service takes another of its models by name too.
const endpointFor = (url, use) => {
  const ep = endpointOf(url);
  if (!ep || !use) return ep;
  const { url: _u, profile: _p, spill: _s, ...u } = use;
  return ep.ollama ? { ...ep, ...u } : u.model && (ep.kind === 'claude' || ep.kind === 'openai') ? { ...ep, model: u.model } : ep;
};

// The conversation's profile, for the calls the agent makes on its model without naming one (a summary,
// the cases, the second look, a check): its backup, its cool-down and its meter, as its steps have them.
// The agent registers it by its address when it follows a profile (agent-model.mjs followProfile).
const routed = new Map(); // address → () => { profile, spill } | { use, profile }
const bare = (url) => String(url ?? '').replace(/\/+$/, '');
export function routeCalls(url, extras) { if (extras) routed.set(bare(url), extras); else routed.delete(bare(url)); }

export async function* streamChat(args) {
  if (!args.profile && !args.use && !args.spill && !args.spilled && routed.size) {
    const x = routed.get(bare(args.url))?.();
    if (x?.use || x?.spill || x?.profile) args = { ...args, ...x };
  }
  // A profile on another server than the conversation's: the call goes to its address.
  if (args.use?.url && args.use.url !== args.url) args = { ...args, url: args.use.url };
  const sp = args.spill ?? args.use?.spill;
  if (sp?.to && !args.spilled) { yield* spilling(args, sp); return; }
  const profile = args.profile ?? args.use?.profile;
  if (profile) { yield* metered(args, profile); return; }
  yield* streamOne(args);
}

// A profile's request, on its meter (profile-meters.mjs): the wait to its first word, its speed, its cost.
async function* metered(args, profile) {
  const t0 = Date.now();
  let first = null;
  for await (const ev of streamOne(args)) {
    if (first === null && ev.type !== 'busy' && ev.type !== 'queued') first = Date.now();
    if (ev.type === 'done') {
      const writing = first ? (Date.now() - first) / 1000 : 0;
      const n = ev.timings?.predicted_n ?? ev.usage?.completion_tokens ?? 0;
      noteServed(profile, { waitS: first ? (first - t0) / 1000 : null, tps: ev.timings?.predicted_per_second ?? (n > 20 && writing > 0.2 ? n / writing : null), usd: ev.usd ?? null });
    }
    yield ev;
  }
}

// A profile with a backup (profiles.mjs spillAfter): when its server says it is busy, or sends nothing
// for sp.after seconds, this request goes to the backup instead (sp.to(why) gives its { url, use,
// model, name }), with a 'spill' event first. Once the first word has come, the request stays.
async function* spilling(args, sp) {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  args.signal?.addEventListener('abort', onAbort, { once: true });
  if (args.signal?.aborted) ctl.abort();
  const it = streamChat({ ...args, spill: null, use: args.use?.spill ? { ...args.use, spill: undefined } : args.use, profile: args.profile ?? args.use?.profile, signal: ctl.signal })[Symbol.asyncIterator]();
  let timer = null;
  const late = sp.after > 0 ? new Promise((ok) => { timer = setTimeout(() => ok({ late: true }), sp.after * 1000); timer.unref?.(); }) : null;
  // You asked for another server before the first word (the window's "try another server", agent-model.mjs sendElsewhere).
  const asked = args.spillAsk ? new Promise((ok) => { if (args.spillAsk.aborted) ok({ late: true, asked: true }); else args.spillAsk.addEventListener('abort', () => ok({ late: true, asked: true }), { once: true }); }) : null;
  let next = it.next();
  next.catch(() => {});
  let first;
  try {
    first = await Promise.race([next, late, asked].filter(Boolean));
    // A wait in the service's line is no word yet: passed on, and you can still send the step elsewhere.
    while (asked && !first.late && !first.done && first.value?.type === 'queued') {
      yield first.value;
      next = it.next();
      next.catch(() => {});
      first = await Promise.race([next, asked]);
    }
  } catch (e) {
    if (args.signal?.aborted || !isBusy(e)) { clearTimeout(timer); args.signal?.removeEventListener('abort', onAbort); throw e; }
    first = { busy: e };
  }
  clearTimeout(timer);
  const why = first.asked ? 'you asked for another server' : first.late ? `no first word in ${sp.after} s` : first.busy || first.value?.type === 'busy' ? 'its server said it is busy' : null;
  // No backup to go to (it is the same, or it cannot be reached): this request goes on waiting where it is,
  // not sent again from the back of the line.
  const to = why ? await sp.to(why).catch(() => null) : null;
  if (!to) {
    if (first.busy) { args.signal?.removeEventListener('abort', onAbort); throw first.busy; }
    try {
      if (first.late) first = await next;
      if (!first.done) yield first.value;
      for (let r = await it.next(); !r.done; r = await it.next()) yield r.value;
    } finally { args.signal?.removeEventListener('abort', onAbort); it.return?.().catch?.(() => {}); }
    return;
  }
  ctl.abort();
  it.return?.().catch?.(() => {});
  args.signal?.removeEventListener('abort', onAbort);
  noteSpill(sp.name);
  yield { type: 'spill', from: sp.name, to: to.name, why };
  yield* streamChat({ ...args, url: to.url, use: to.use, model: to.model ?? args.model, profile: to.name, spill: null, spilled: true });
}

// A server that keeps the connection open and sends nothing (18 Nov 2026, the audit: requests had no time limit,
// so coding -p, a helper or a side call waited for ever on a stalled server). Reading a long conversation again
// can take minutes before the first word, so the first wait is long; after it, a quiet stretch is a stall.
// AGENTIC_FIRST_WORD_SECS and AGENTIC_QUIET_SECS change them.
// whole: hearth's door, which sends a tool call whole once it is written. Once its answer has begun, a long quiet
// stretch is a big call being written, not a stall (21 Nov 2026: hearth wrote a dashboard file for 5 minutes and the
// request was stopped for it), so it gets AGENTIC_WHOLE_QUIET_SECS, 10 minutes (the owner's pick); a big file goes in
// parts there (tools-defs.mjs HEARTH_WRITE_DEF), each well under it.
const secsEnv = (name, d) => { const n = Number(process.env[name]); return (Number.isFinite(n) && n > 0 ? n : d) * 1000; };
const ANSWERING = new Set(['reasoning', 'text', 'tool']);
export async function* watched(make, signal, what, { whole = false } = {}) {
  const ac = new AbortController();
  const onAbort = () => ac.abort(signal.reason);
  if (signal?.aborted) ac.abort(signal.reason); else signal?.addEventListener('abort', onAbort, { once: true });
  let timer = null;
  let fired = null;
  const arm = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => { fired = `${what} sent nothing for ${ms >= 120_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} s`}, so the request was stopped`; ac.abort(new Error(fired)); }, ms);
    timer.unref?.();
  };
  arm(secsEnv('AGENTIC_FIRST_WORD_SECS', 1200));
  let answering = false;
  try {
    // A wait in a service's line (hearth's door says why: 'queued'; a busy service asked again: 'busy') is no word: it
    // keeps the first wait running (21 Nov 2026, the hearth fit audit: each ping re-armed the quiet limit, so a request
    // in line was never stopped, and the first ping cut the first wait to the quiet one).
    for await (const ev of make(ac.signal)) {
      if (ev?.type !== 'queued' && ev?.type !== 'busy') {
        answering ||= whole && ANSWERING.has(ev?.type);
        arm(answering ? secsEnv('AGENTIC_WHOLE_QUIET_SECS', 600) : secsEnv('AGENTIC_QUIET_SECS', 300));
      }
      yield ev;
    }
  } catch (e) {
    if (fired && !signal?.aborted) throw Object.assign(new Error(fired), { stalled: true });
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function* streamOne(args) {
  const ep = endpointFor(args.url, args.use);
  const once = () => watched((sig) => {
    const a = { ...args, signal: sig };
    const tags = args.model?.thinkTags;
    if (!tags?.length || ep?.kind === 'claude') return streamRaw(a);
    return splitThink(streamRaw(a), tags, { thinking: Boolean(args.thinking) });
  }, args.signal, ep?.label ?? 'The model server', { whole: Boolean(ep?.hearth) });
  if (!ep?.remote) { yield* once(); return; }
  // Each answer's cost goes on the meter (spend.mjs), whoever asked: the conversation, a flow, a side job.
  for await (const ev of withBusyRetry(once, { key: ep.label ?? args.url, signal: args.signal, outage: ep.hearth ? isHearthDown : null })) {
    if (ev.type === 'done' && ev.usage) { const usd = recordSpend(ep, ev.usage); yield usd == null ? ev : { ...ev, usd }; continue; }
    yield ev;
  }
}

// Whether hearth's door answers now: its model list with this key (the staff agent answers it itself; no model server is
// asked). False when hearth is away (its front door holds the call, then a 503) or the network is down.
export async function hearthAnswers(url, signal, timeoutMs = 20_000) {
  try {
    const t = AbortSignal.timeout(timeoutMs);
    const res = await fetch(`${bare(url)}/v1/models`, { headers: authHeaders(url), signal: signal ? AbortSignal.any([signal, t]) : t });
    await res.body?.cancel?.();
    return res.ok;
  } catch { return false; }
}
// Waits until hearth's door answers (a look every `everyMs`), calling onWait(ms away) before each wait. False when stopped.
export async function waitForHearth(url, signal, { everyMs = Number(process.env.AGENTIC_HEARTH_LOOK_MS) || 30_000, onWait = null, answers = hearthAnswers } = {}) {
  const t0 = Date.now();
  for (;;) {
    if (signal?.aborted) return false;
    if (await answers(url, signal)) return true;
    if (signal?.aborted) return false;
    onWait?.(Date.now() - t0);
    await pause(everyMs, signal);
  }
}

// hearth's door runs at most this many side jobs of a key at once (its SIDE_JOBS): more wait their turn here, not as a
// "busy" the whole service would wait out.
export const HEARTH_SIDE_JOBS = 4;
// Requests to one place, at most `limit` at a time, the rest in order; one stopped while it waits leaves the line.
const turns = new Map(); // key → { running, waiting: [{ ok, dead }] }
export async function* withTurn(key, limit, signal, make) {
  const t = turns.get(key) ?? { running: 0, waiting: [] };
  turns.set(key, t);
  let held = false;
  if (t.running < limit) { t.running++; held = true; }
  else {
    const w = { ok: null, dead: false, granted: false };
    await new Promise((ok) => { w.ok = ok; t.waiting.push(w); signal?.addEventListener('abort', () => { if (!w.granted) { w.dead = true; ok(); } }, { once: true }); });
    held = w.granted;
  }
  try {
    if (!held) throw signal?.reason ?? new Error('The operation was aborted.');
    yield* make();
  } finally {
    if (held) {
      t.running--;
      while (t.waiting.length && t.running < limit) { const w = t.waiting.shift(); if (w.dead) continue; t.running++; w.granted = true; w.ok(); }
      if (!t.running && !t.waiting.length) turns.delete(key);
    }
  }
}

// onServed: called once a reply has begun, with the model that answers and, on hearth, the server it runs on (4 Dec 2026,
// the owner: "ensure the model is always shown as what is connected"; the window's strip and title bar say it). A call,
// not an event, so nothing that counts the stream's events (the first word, a spill, a stall) sees it.
// stopWhy: () => why the asker stopped it, for the request record (activity.mjs); a stall says its own words.
const whyStopped = (signal, stopWhy) => {
  const r = signal?.reason;
  if (r instanceof Error && r.name !== 'AbortError' && r.message) return r.message;
  return signal?.aborted || stopWhy ? stopWhy?.() ?? null : null;
};
async function* streamRaw({ url, messages, tools, toolChoice = 'auto', thinking, effort, model, sampling, maxTokens, thinkCap, slot, signal, extra, parallel = false, use, conversation, what, subagents, onServed, onWriting, stopWhy }) {
  const ep = endpointFor(url, use);
  // The Claude API speaks its own Messages API (claude.mjs).
  if (ep?.kind === 'claude') { yield* streamClaude({ url, ep, messages, tools, toolChoice, thinking, effort, maxTokens, signal, extra, parallel, onServed }); return; }
  // On an Ollama service each request is recorded as it goes, for the hub's Bonsai tab (agent/activity.mjs):
  // your conversation's steps carry it (`conversation`), a side job its name (`what`, flows/llm.mjs).
  if (ep?.ollama) {
    // On hearth (models/runtime/remote.mjs HEARTH_CTX): a side job, or a step on another of its models (a helper's), says
    // so and runs beside the conversation's step; a door without side jobs (it lists no sizes) takes one at a time from
    // here, since each new job from a key took the running one's place there.
    // use.side: a helper's step on the conversation's own model (a run held on one server, agent.mjs hearthUse) is one too.
    const side = Boolean(ep.hearth) && (!conversation || Boolean(use?.side) || Boolean(use?.model && use.model !== endpointOf(url)?.model));
    const sent = ownStartOn(ep) ? ownStart(messages, conversation) : messages;
    const make = () => streamOllama({ url, ep, side, subagents: ep.hearth && conversation ? subagents : undefined, messages: sent, tools, toolChoice, thinking, effort, model, sampling, maxTokens, signal, extra, onServed, onWriting });
    const stream = !ep.hearth ? make() : ep.hearthSizes?.length ? (side ? withTurn(`${url} side`, HEARTH_SIDE_JOBS, signal, make) : make()) : withTurn(url, 1, signal, make);
    yield* recorded(stream, { model: ep.model, url, who: conversation ? 'conversation' : what, messages, tools: tools?.length ?? 0, think: Boolean(thinking), top: topOf(tools, sent), why: () => whyStopped(signal, stopWhy) });
    return;
  }
  let body = {
    model: 'coding',
    // Pictures beside the text go in as the server takes them (images.mjs).
    messages: openAIMessages(messages),
    stream: true,
    max_tokens: maxTokens,
    ...sampling,
    chat_template_kwargs: thinkingKwargs(model, Boolean(thinking), effort),
    stream_options: { include_usage: true },
    cache_prompt: true,
  };
  // Which of the server's slots keeps this conversation (see server.mjs).
  if (slot !== undefined) body.id_slot = slot;
  // A smaller thinking cap for this call than the server's --reasoning-budget
  // (llama-server ends the thinking there, as it does at the server's cap).
  if (thinking && thinkCap) body.thinking_budget_tokens = thinkCap;
  if (tools?.length) { body.tools = tools; body.tool_choice = toolChoice; body.parallel_tool_calls = Boolean(parallel); }
  if (extra) Object.assign(body, extra);
  // The effort the model's level carries; a level without one (a model that cannot think) sends none.
  if (ep?.kind === 'openai') body = openaiBody(body, { model: ep.model, effort: body.chat_template_kwargs?.reasoning_effort ?? (thinking && !model?.thinkingLevels?.length ? effort : null), thinking, url });
  // A service whose model list carries prices (OpenRouter) says what each answer cost when asked
  // (its usage accounting): the cost meter's own figure (spend.mjs).
  if (ep?.kind === 'openai' && ep.price) body.usage = { include: true };
  let res;
  for (let tries = 0; ; tries++) {
    res = await fetch(`${url}/v1/chat/completions`, {
      method: 'POST', signal, timeout: false, headers: { 'content-type': 'application/json', ...authHeaders(url) }, body: JSON.stringify(body),
    });
    if (res.ok) break;
    const text = await res.text().catch(() => '');
    const field = ep?.kind === 'openai' && tries < 4 ? refusedField(res.status, text, body) : null;
    if (field) {
      const k = refusedKey(url, ep.model);
      refused.set(k, new Set([...(refused.get(k) ?? []), field]));
      body = openaiBody(body, { model: ep.model, url });
      continue;
    }
    if (ep && isOutOfMemory(text)) throw roomError(ep, res.status);
    if (ep && (res.status === 401 || res.status === 403)) throw refusedError(ep, url, res.status, text);
    throw serverError(`${ep ? `remote model server (${ep.label ?? url})` : 'model server'} ${res.status}: ${text.slice(0, 300)}`, res.status, res);
  }
  const decoder = new TextDecoder();
  let buf = '';
  let finish = null;
  let usage = null;
  let timings = null;
  // A service of models (OpenRouter and the like) names in each piece the model that answers, which may not be the one asked
  // for; this Mac's llama.cpp server names its own stand-in, so only an OpenAI-style service is believed.
  let named = ep?.kind !== 'openai' || !onServed;
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let j;
      try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw serverError(`model server: ${j.error.message ?? JSON.stringify(j.error)}`, res.status);
      if (!named && typeof j.model === 'string' && j.model) { named = true; onServed({ model: j.model }); }
      if (j.usage) usage = j.usage;
      if (j.timings) timings = j.timings;
      const ch = j.choices?.[0];
      if (!ch) continue;
      const d = ch.delta ?? {};
      // llama.cpp and vLLM call the thinking reasoning_content; OpenRouter and Ollama, reasoning.
      const thought = d.reasoning_content || (typeof d.reasoning === 'string' ? d.reasoning : '');
      if (thought) yield { type: 'reasoning', text: thought };
      if (d.content) yield { type: 'text', text: d.content };
      for (const tc of d.tool_calls ?? []) {
        yield { type: 'tool', index: tc.index ?? 0, id: tc.id, name: tc.function?.name, args: tc.function?.arguments ?? '' };
      }
      if (ch.finish_reason) finish = ch.finish_reason;
    }
  }
  yield { type: 'done', finish, usage: usageWithCache(usage, timings), timings };
}

// A conversation's own first line on an Ollama service (conversation: the agent's id for it, new with
// /clear). Qwen3.6 35B there (qwen35moe: three layers in four are recurrent) answered from another
// conversation that had the same instructions: mid-task, its thinking turned to "fix report.py", another
// practice task's request (3 Oct 2026, in 5 of 9 hard tasks). With a first line of their own, two
// conversations share no start the service could take one's saved state for. Such a model reads the
// instructions again for each conversation anyway, so this costs nothing there.
// AGENTIC_OWN_START: on (the default: every model of an Ollama service, as since 3 Oct 2026) · off ·
// auto (only the model kinds where the mixing was seen, OWN_START_KINDS). The line costs a model that
// can reuse a conversation's saved start that reuse, and "costs nothing" was measured on one kind
// only: the switch is there so the cost can be measured on the others (the fix plan's M2).
export const OWN_START_KINDS = ['qwen35moe'];
export function ownStartOn(ep, env = process.env) {
  const v = String(env.AGENTIC_OWN_START ?? 'on').toLowerCase();
  if (['off', '0', 'false'].includes(v)) return false;
  if (v !== 'auto') return true;
  return OWN_START_KINDS.includes(String(ep?.family ?? '').toLowerCase());
}
export function ownStart(messages, conversation) {
  if (!conversation || messages?.[0]?.role !== 'system' || typeof messages[0].content !== 'string') return messages;
  return [{ ...messages[0], content: `Conversation ${conversation}.\n${messages[0].content}` }, ...messages.slice(1)];
}

// An Ollama service (ep.ollama, set by connectRemote): its own /api/chat, the only
// one that takes a context size. num_ctx goes with every request (the model would
// otherwise be loaded again at the service's own), the thinking as `think` (true or
// false; gpt-oss its level, as it cannot turn it off), the tools only for a model
// that can use them. Its stream is one JSON object a line, and a tool call comes
// whole, so it becomes one tool event with all of its arguments.
// The tools go with a text-only request too (toolChoice 'none': a greeting, the notes): Ollama has no tool_choice, and
// its template writes the tools at the top of the prompt, so a request without them was read again from the start,
// and so was the next one with them (27 Oct 2026, Bonsai 2 9B: 5,016 tokens, 24 s, after a "hello"). A call made
// anyway is the caller's to catch (chat() keeps a plain greeting, the notes ask once more with none).
const SAMPLING = ['temperature', 'top_p', 'top_k', 'min_p', 'repeat_penalty', 'presence_penalty', 'frequency_penalty', 'seed'];
// onWriting: a tool call while hearth writes it (4 Dec 2026, the owner's pick "Two stages", the second): a door whose server
// sends what is new of a call's arguments as `hearth_call` { index, name, more } on its lines (the seats gateway, version 18;
// Ollama itself sends a call only whole): added up here, a call's arguments so far go to onWriting.
// A preview for the window's card, never a call: the call still comes whole in tool_calls, and is run from there.
async function* streamOllama({ url, ep, side = false, subagents, messages, tools, toolChoice, thinking, effort, model, sampling, maxTokens, signal, extra, onServed, onWriting }) {
  const lv = thinkingLevel(model ?? {}, Boolean(thinking), effort);
  const gptoss = /gpt-?oss/i.test(`${ep.family ?? ''} ${ep.model}`);
  // A helper may say for itself whether it thinks (use.think: the second opinion does).
  // hearth: always said, by its level (low, medium, high) or false: left unsaid, its 27b thought at its own default on
  // every call, side jobs too, which then spent their whole reply thinking (20 Nov 2026).
  const think = ep.think !== undefined ? ep.think : ep.hearth ? (thinking ? lv.effort || 'medium' : false) : gptoss ? (lv.effort ?? 'low') : lv.effort ? true : ep.thinks ? false : undefined;
  const options = {};
  for (const k of SAMPLING) if (sampling?.[k] !== undefined) options[k] = sampling[k];
  if (maxTokens) options.num_predict = maxTokens;
  if (ep.numCtx) options.num_ctx = ep.numCtx;
  if (extra?.stop) options.stop = extra.stop;
  const body = {
    // hearth: a size goes as its list, first choice first, and the door gives the request whichever is free.
    // Only names its key lists (ep.hearthIds); none left, the conversation's own model takes the job.
    model: ep.hearth ? hearthList(ep.model, ep.hearthSizes ?? [], { ids: ep.hearthIds ?? [], own: endpointOf(url)?.model }) : ep.model, messages: ollamaMessages(messages), stream: true, options,
    // How long the service keeps it loaded after this request (connectRemote: the main model for
    // as long as the window is open; a helper half an hour). Ollama's own is 5 minutes. hearth's door keeps its own.
    ...(ep.keepAlive !== undefined && !ep.hearth ? { keep_alive: ep.keepAlive } : {}),
    ...(think !== undefined ? { think } : {}),
    ...(tools?.length && ep.tools !== false ? { tools } : {}),
    ...(extra?.response_format?.json_schema?.schema ? { format: extra.response_format.json_schema.schema } : {}),
  };
  // What this model refused before (an Ollama too old to list its abilities says so at the first ask).
  const k = refusedKey(url, ep.model);
  const drop = () => { for (const f of refused.get(k) ?? []) { if (f === 'tools') delete body.tools; if (f === 'reasoning_effort') delete body.think; } };
  drop();
  let res;
  for (let tries = 0; ; tries++) {
    res = await fetch(`${url}/api/chat`, { method: 'POST', signal, timeout: false, headers: { 'content-type': 'application/json', ...authHeaders(url), ...(side ? { 'x-hearth-job': 'side' } : {}), ...(subagents ? { 'x-hearth-subagents': subagents } : {}) }, body: JSON.stringify(body) });
    if (res.ok) break;
    const text = await res.text().catch(() => '');
    const field = tries < 2 ? refusedField(res.status, text, { reasoning_effort: body.think, tools: body.tools }) : null;
    if (field) { refused.set(k, new Set([...(refused.get(k) ?? []), field])); drop(); continue; }
    if (isOutOfMemory(text)) throw roomError(ep, res.status);
    if (res.status === 401 || res.status === 403) throw refusedError(ep, url, res.status, text);
    const notOnKey = ep.hearth ? keyListRefusal(res.status, text, body.model) : null;
    if (notOnKey) throw serverError(notOnKey, res.status, res);
    throw serverError(`remote model server (${ep.label ?? url}) ${res.status}: ${text.slice(0, 300)}`, res.status, res);
  }
  // hearth's door says which model answered and on which server (a size goes as a list, and the door takes the first
  // free): kept with the reply's end, so the window can say which model did each job (activity.mjs modelsWords).
  const served = ep.hearth && res.headers?.get?.('x-hearth-model') ? { model: res.headers.get('x-hearth-model'), ...(res.headers.get('x-hearth-door') ? { door: res.headers.get('x-hearth-door') } : {}) } : null;
  // said at once, not only at the reply's end: the window names who answers while it works (onServed, streamRaw)
  if (served) onServed?.(served);
  const decoder = new TextDecoder();
  let buf = '';
  let finish = null, usage = null, timings = null, calls = 0;
  const per = (n, ns) => (n && ns ? n / (ns / 1e9) : undefined);
  const ms = (ns) => (Number.isFinite(ns) ? ns / 1e6 : undefined);
  // One line of the stream as events (the last one also says how it ended and what it cost).
  const pieces = {}; // a call's arguments so far, by its index (hearth_call)
  let movedTo = null; // the server hearth's door last said it moved this reply to (j.hearth.moving)
  const read = (line) => {
    if (!line.trim()) return [];
    let j;
    try { j = JSON.parse(line); } catch { return []; }
    if (j.error) { const why = typeof j.error === 'string' ? j.error : j.error.message ?? JSON.stringify(j.error); throw isOutOfMemory(why) ? roomError(ep, res.status) : serverError(`model server: ${why}`, res.status); }
    const evs = [];
    // hearth's door, while the request waits in its line: why (the API page's own words).
    if (ep.hearth && typeof j.hearth?.waiting === 'string') evs.push({ type: 'queued', why: j.hearth.waiting.slice(0, 300), ahead: Number(j.hearth.ahead) || 0 });
    // hearth's door moved the reply to a faster server mid-answer (hearth's doormove.mjs, 9 Dec 2026): said once a move, and the
    // server it is on now, so the window names the right one (onServed).
    const mv = ep.hearth ? j.hearth?.moving : null;
    if (mv && typeof mv.to === 'string' && mv.to !== movedTo) { movedTo = mv.to; onServed?.({ ...(served ?? {}), model: served?.model ?? null, door: mv.to, moved: { from: String(mv.from ?? ''), to: mv.to, name: String(mv.name ?? mv.to) } }); }
    const hc = ep.hearth ? j.hearth_call : null;
    if (hc && typeof hc.more === 'string') { const i = Number(hc.index) || 0; pieces[i] = (pieces[i] ?? '') + hc.more; onWriting?.({ name: String(hc.name ?? ''), args: pieces[i] }); }
    const m = j.message ?? {};
    if (m.thinking) evs.push({ type: 'reasoning', text: m.thinking });
    if (m.content) evs.push({ type: 'text', text: m.content });
    for (const tc of m.tool_calls ?? []) {
      const a = tc.function?.arguments;
      evs.push({ type: 'tool', index: calls, id: tc.id ?? `call_${Date.now().toString(36)}_${calls}`, name: tc.function?.name, args: typeof a === 'string' ? a : JSON.stringify(a ?? {}) });
      calls++;
    }
    if (j.done) {
      finish = j.done_reason === 'length' ? 'length' : calls ? 'tool_calls' : 'stop';
      usage = { prompt_tokens: j.prompt_eval_count ?? 0, completion_tokens: j.eval_count ?? 0 };
      // prompt_eval_cached_count is what of the prompt the service already held. Absent: leave it off,
      // so a step row that never got a count says nothing (not "reused 0").
      if (Number.isFinite(j.prompt_eval_cached_count)) usage.cached_tokens = j.prompt_eval_cached_count;
      // With what it spent, as llama.cpp names it (agent/timing.mjs): reading the conversation, writing, loading the model.
      timings = { prompt_n: j.prompt_eval_count, prompt_per_second: per(j.prompt_eval_count, j.prompt_eval_duration), predicted_n: j.eval_count, predicted_per_second: per(j.eval_count, j.eval_duration), prompt_ms: ms(j.prompt_eval_duration), predicted_ms: ms(j.eval_duration), load_ms: ms(j.load_duration) };
      if (Number.isFinite(j.prompt_eval_cached_count)) timings.cache_n = j.prompt_eval_cached_count;
    }
    return evs;
  };
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      yield* read(line);
    }
  }
  yield* read(buf);
  yield { type: 'done', finish, usage, timings, ...(served ? { served } : {}) };
}

// One call of a step asked for again on an Ollama service's Qwen 3.5 family, in Ollama's raw mode, so its
// parser does not stand between the model and us (qwen-raw.mjs): the prompt is the step's own (rendered as
// Ollama does), then the step's thinking and words and the opening of a call to `name`. Answers { text,
// tokens }: the call's parameters as the model wrote them, up to </function>; null where it does not apply
// (another model or service, a picture in the conversation: raw mode would need its placeholders).
export async function rawQwenCall({ url, conversation, messages, tools, thinking, effort, model, sampling, maxTokens, reasoning, before, name, given, signal, onStart }) {
  const ep = endpointOf(url);
  if (!qwenRawFits(ep)) return null;
  const sent = ollamaMessages(ownStartOn(ep) ? ownStart(messages, conversation) : messages);
  if (sent.some((m) => m.images?.length)) return null;
  // Whether the step thought, as streamOllama decided it (Ollama's renderer takes no value as yes).
  const lv = thinkingLevel(model ?? {}, Boolean(thinking), effort);
  const think = ep.think !== undefined ? ep.think : lv.effort ? true : ep.thinks ? false : undefined;
  const thinks = think === undefined ? true : Boolean(think);
  const prompt = renderQwen35(sent, tools ?? [], { thinking: thinks }) + callOpening({ thinking: thinks && Boolean(String(reasoning ?? '').trim()), reasoning, before, name, given });
  const options = { stop: ['</function>', '<|im_end|>'] };
  for (const k of SAMPLING) if (sampling?.[k] !== undefined) options[k] = sampling[k];
  if (maxTokens) options.num_predict = maxTokens;
  if (ep.numCtx) options.num_ctx = ep.numCtx;
  onStart?.();
  const res = await fetch(`${url}/api/generate`, { method: 'POST', signal, timeout: false, headers: { 'content-type': 'application/json', ...authHeaders(url) }, body: JSON.stringify({ model: ep.model, prompt, raw: true, stream: false, options, ...(ep.keepAlive !== undefined ? { keep_alive: ep.keepAlive } : {}) }) });
  if (!res.ok) throw serverError(`remote model server (${ep.label ?? url}) ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`, res.status, res);
  const j = await res.json();
  return { text: String(j.response ?? ''), tokens: j.eval_count ?? 0, finish: j.done_reason ?? null };
}
