// The chat when the remote is the Claude API (/remote, Run on: Claude API):
// the agent's conversation (OpenAI format: role system / user / assistant with
// tool_calls / tool) becomes one Messages API request, and Claude's stream
// comes back as the same events as every other kind (client.mjs).
//   - Its thinking blocks are kept, by the reply they came with, and sent back
//     unchanged with it, as the API asks. The app trims old tool output, so on
//     a model that binds thinking to the conversation a block that no longer
//     matches is dropped rather than refused (block_binding: drop_block).
//   - Effort Low asks for effort low (a model that always thinks thinks
//     little); High thinks first and shows its summarized thinking.
//   - Nothing about sampling is sent (current models refuse it); a JSON answer
//     is held to its schema where the model can; the conversation is cached.
//   - A model that declines a request is retried on Anthropic's fallback
//     model where that is offered (fallbacks: 'default').
import { claudeSdk, claudeClient, claudeCaps } from '../../../models/index.mjs';
import { keptImages, imageLabel } from './images.mjs';
import { retryAfterHeader } from './busy.mjs';
import { uniqueIds } from './tool-ids.mjs';
import { noteLimits, capOf, noteCapped, resetOf, orgOf } from './claude-usage.mjs';

// A picture as Claude takes it (a still-kept one), or a line of text for an older one.
const imageBlock = (img, kept) => (kept.has(img) ? { type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } } : { type: 'text', text: imageLabel(img) });

// Anthropic's own web tools, for WebSearch and WebFetch on the Claude API: they run on
// Anthropic's side, so they are not asked about here (/web's Claude row turns them off).
// The newer ones are called direct: left to their default, they run from code execution
// (dynamic filtering) and the API hands the model its sandbox tools (bash_code_execution…) too.
const DIRECT = { allowed_callers: ['direct'] };
const WEB_SERVER = {
  '20260209': { WebSearch: { type: 'web_search_20260209', name: 'web_search', max_uses: 5, ...DIRECT }, WebFetch: { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 5, ...DIRECT } },
  basic: { WebSearch: { type: 'web_search_20250305', name: 'web_search', max_uses: 5 }, WebFetch: { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 5 } },
};
const SERVER_BLOCK = /^(server_tool_use|mcp_tool_use|mcp_tool_listing|web_search_tool_result|web_fetch_tool_result|.*_tool_result)$/;
// Anthropic's tool search: with many MCP tools (agent/mcp.mjs marks them defer: true), their
// definitions stay out of the context until Claude searches for one; the search runs on Anthropic's side.
const TOOL_SEARCH = { type: 'tool_search_tool_bm25_20251119', name: 'tool_search_tool_bm25' };

// Thinking blocks by the reply they came with: its first tool call's id, or its text.
const THOUGHTS = new Map();
// A whole reply that used a web tool (its searches and pages are in it): sent back as it came.
const WHOLE = new Map();
const MAX_THOUGHTS = 400;
const replyKey = (toolIds, text) => (toolIds[0] ? `tool:${toolIds[0]}` : `text:${String(text ?? '').trim()}`);
function remember(key, blocks, map = THOUGHTS) {
  if (!blocks.length) return;
  map.delete(key);
  map.set(key, blocks);
  if (map.size > MAX_THOUGHTS) map.delete(map.keys().next().value);
}

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('') : '');
const argsOf = (s) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : { value: v }; } catch { return { raw: String(s ?? '') }; } };

// A JSON schema as structured outputs take it: every object closed
// (additionalProperties: false) and no size or number limits (not supported).
const NOT_SUPPORTED = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties'];
export function strictSchema(schema) {
  if (Array.isArray(schema)) return schema.map(strictSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) if (!NOT_SUPPORTED.includes(k)) out[k] = strictSchema(v);
  if (out.type === 'object' || out.properties) { out.additionalProperties = false; out.properties ??= {}; }
  return out;
}

// Every tool_use answered by a tool_result in the next user turn (one the
// agent never ran gets "(not run)"), and no tool_result without its tool_use:
// the API refuses either.
function pairTools(msgs) {
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const prev = out.at(-1);
    if (m.role === 'user') {
      const asked = new Set(prev?.role === 'assistant' ? prev.content.filter((b) => b.type === 'tool_use').map((b) => b.id) : []);
      const content = m.content.filter((b) => b.type !== 'tool_result' || asked.has(b.tool_use_id));
      const answered = new Set(content.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id));
      const missing = [...asked].filter((id) => !answered.has(id)).map((id) => ({ type: 'tool_result', tool_use_id: id, content: '(not run)', is_error: true }));
      // tool_result blocks first, then the rest of the user's turn
      const results = [...missing, ...content.filter((b) => b.type === 'tool_result')];
      const rest = content.filter((b) => b.type !== 'tool_result');
      if (results.length || rest.length) out.push({ role: 'user', content: [...results, ...rest] });
      continue;
    }
    // an assistant turn that asked for tools and was not answered before the next assistant turn
    if (prev?.role === 'assistant') {
      const ids = prev.content.filter((b) => b.type === 'tool_use').map((b) => b.id);
      if (ids.length) out.push({ role: 'user', content: ids.map((id) => ({ type: 'tool_result', tool_use_id: id, content: '(not run)', is_error: true })) });
    }
    out.push(m);
  }
  const last = out.at(-1);
  if (last?.role === 'assistant') {
    const ids = last.content.filter((b) => b.type === 'tool_use').map((b) => b.id);
    // Current models take no prefill: the request always ends with the user's turn.
    out.push({ role: 'user', content: ids.length ? ids.map((id) => ({ type: 'tool_result', tool_use_id: id, content: '(not run)', is_error: true })) : [{ type: 'text', text: 'Continue.' }] });
  }
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: [{ type: 'text', text: '(The conversation so far:)' }] });
  return out;
}

// The request (exported for the tests). drop: fields a model refused before, left out.
export const CLAUDE_BUDGET = { low: 2048, medium: 4096, high: 8192 };
export function claudeParams({ model, messages, tools, toolChoice = 'auto', thinking, effort, maxTokens, extra = {}, drop = new Set(), parallel = false }) {
  // Every tool_use id once (tool-ids.mjs): the Claude API refuses a conversation that repeats one, and one carried
  // over from hearth's seats may hold call_0 many times.
  messages = uniqueIds(messages);
  const caps = claudeCaps(model);
  const system = messages.filter((m) => m.role === 'system').map((m) => textOf(m.content)).filter(Boolean).join('\n\n');
  const turns = [];
  const kept = keptImages(messages);
  const push = (role, blocks) => {
    if (!blocks.length) return;
    const last = turns.at(-1);
    // Two assistant turns in a row become one; thinking may only lead a turn, so the second's is left out.
    if (last?.role === role) last.content.push(...(role === 'assistant' ? blocks.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking') : blocks));
    else turns.push({ role, content: blocks });
  };
  for (const m of messages) {
    if (m.role === 'user') { const t = textOf(m.content); push('user', [...(t.trim() ? [{ type: 'text', text: t }] : []), ...(m.images ?? []).map((i) => imageBlock(i, kept))]); }
    // A tool result's pictures go inside it (Claude takes pictures in a tool_result).
    else if (m.role === 'tool') push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: m.images?.length ? [{ type: 'text', text: textOf(m.content) || '(no output)' }, ...m.images.map((i) => imageBlock(i, kept))] : textOf(m.content) || '(no output)' }]);
    else if (m.role === 'assistant') {
      const calls = (m.tool_calls ?? []).filter((c) => c?.id && c.function?.name);
      const text = textOf(m.content);
      const key = replyKey(calls.map((c) => c.id), text);
      // A reply with web searches or pages in it goes back whole, as it came, while its text is unchanged.
      const whole = WHOLE.get(key);
      if (whole && whole.filter((b) => b.type === 'text').map((b) => b.text).join('') === text) { push('assistant', whole); continue; }
      const blocks = [...(THOUGHTS.get(key) ?? [])];
      if (text.trim()) blocks.push({ type: 'text', text });
      for (const c of calls) blocks.push({ type: 'tool_use', id: c.id, name: c.function.name, input: argsOf(c.function.arguments) });
      if (blocks.some((b) => b.type === 'text' || b.type === 'tool_use')) push('assistant', blocks);
    }
  }
  const think = Boolean(thinking);
  // An older Claude with a thinking budget (Haiku 4.5, Sonnet 4.5, Opus 4.5 and 4.1): it follows Effort (14 Dec 2026,
  // the owner's pick), 4,096 at Medium and 8,192 at High, where it had been 4,096 at every level.
  const budget = caps.budget && think ? CLAUDE_BUDGET[effort] ?? CLAUDE_BUDGET.high : 0;
  const params = {
    model,
    // Room for the thinking on top of the answer asked for.
    max_tokens: Math.min(64_000, Math.max(1024, (maxTokens ?? 4096) + (think ? 16_000 : caps.alwaysThinks || caps.binding ? 4000 : 0) + budget)),
    messages: pairTools(turns),
    ...(system ? { system } : {}),
  };
  if (!drop.has('cache')) params.cache_control = { type: 'ephemeral' };
  // MCP servers handed to Anthropic's connector (/mcp's "On Claude" row): Claude calls them from
  // Anthropic's side, public https addresses only, tools only; their calls come back as finished steps.
  const connector = drop.has('connector') ? [] : (extra?.mcpServers ?? []);
  if (tools?.length) {
    // WebSearch and WebFetch become Anthropic's own web tools (left out if the model refused them).
    const server = drop.has('web') ? {} : WEB_SERVER[drop.has('webnew') || caps.webTools !== '20260209' ? 'basic' : '20260209'];
    const own = tools.filter((t) => t.function.name !== 'WebSearch' && t.function.name !== 'WebFetch');
    const web = tools.map((t) => server[t.function.name]).filter(Boolean);
    // A deferred tool (many MCP tools) is found with the tool search tool; a model that refuses that gets them all up front.
    const defer = own.some((t) => t.defer) && !drop.has('toolsearch');
    params.tools = [...own.map((t) => ({ name: t.function.name, description: t.function.description ?? '', input_schema: t.function.parameters ?? { type: 'object', properties: {} }, ...(defer && t.defer ? { defer_loading: true } : {}), ...(drop.has('eager') ? {} : { eager_input_streaming: true }) })), ...web, ...(defer ? [TOOL_SEARCH] : [])];
    // Several calls a reply only when the model decides (agent/way.mjs), as with the local models.
    // The web tools are called direct (no programmatic tool calling), so one call a reply holds
    // with them too; once a model refused it, several are allowed.
    const serial = !parallel && !drop.has('serial');
    params.tool_choice = toolChoice === 'none' ? { type: 'none' } : { type: 'auto', disable_parallel_tool_use: serial };
  }
  if (connector.length) {
    params.mcp_servers = connector.map((s) => ({ type: 'url', url: s.url, name: s.name, ...(s.token ? { authorization_token: s.token } : {}) }));
    params.tools = [...(params.tools ?? []), ...connector.map((s) => ({ type: 'mcp_toolset', mcp_server_name: s.name }))];
  }
  if (!drop.has('thinking')) {
    if (caps.adaptive && (think || caps.alwaysThinks || caps.binding)) {
      params.thinking = { type: 'adaptive', display: think ? 'summarized' : 'omitted', ...(caps.binding && !drop.has('binding') ? { block_binding: { prefix_mismatch_behavior: 'drop_block' } } : {}) };
    } else if (caps.budget && think) params.thinking = { type: 'enabled', budget_tokens: budget };
  }
  const config = {};
  if (caps.effort && !drop.has('effort')) config.effort = think ? (effort === 'medium' ? 'medium' : 'high') : 'low';
  const schema = extra?.response_format?.json_schema?.schema;
  if (schema && caps.structured && !drop.has('format')) config.format = { type: 'json_schema', schema: strictSchema(schema) };
  if (Object.keys(config).length) params.output_config = config;
  const stops = (extra?.stop ?? []).filter((x) => String(x).trim());
  if (stops.length) params.stop_sequences = stops;
  const betas = [];
  if (params.thinking?.block_binding) betas.push('thinking-binding-controls-2026-08-01');
  if (caps.fallbacks && !drop.has('fallbacks')) { params.fallbacks = 'default'; betas.push('server-side-fallback-2026-07-01'); }
  if (params.mcp_servers) betas.push('mcp-client-2025-11-20');
  if (betas.length) params.betas = betas;
  return params;
}

// Which field a 400 names, when it is one a model may not take: it is left
// out from then on for that model (Haiku 4.5 and effort, say).
const REFUSED = new Map(); // model → Set of fields
function refusedField(message, params) {
  const m = String(message ?? '');
  if (params.fallbacks && /fallback/i.test(m)) return 'fallbacks';
  if (params.thinking?.block_binding && /block_binding|prefix_mismatch/i.test(m)) return 'binding';
  if (params.thinking && /thinking|budget_tokens|adaptive/i.test(m)) return 'thinking';
  if (params.output_config?.effort && /effort/i.test(m)) return 'effort';
  if (params.output_config?.format && /format|json_schema|schema/i.test(m)) return 'format';
  if (params.tools?.some((t) => t.defer_loading) && /defer_loading|tool_search/i.test(m)) return 'toolsearch';
  if (params.mcp_servers && /mcp_servers|mcp_toolset|mcp-client|mcp server/i.test(m)) return 'connector';
  if (params.tools?.some((t) => t.type) && /web_(search|fetch)/i.test(m)) return params.tools.some((t) => /_2026/.test(t.type ?? '')) ? 'webnew' : 'web';
  if (params.tools?.[0]?.eager_input_streaming && /eager_input_streaming/i.test(m)) return 'eager';
  if (params.tool_choice?.disable_parallel_tool_use && /disable_parallel_tool_use|programmatic tool calling/i.test(m)) return 'serial';
  if (params.cache_control && /cache_control/i.test(m)) return 'cache';
  return null;
}

// The error in plain words, shaped so the agent does what it does for any
// server: a connection lost is retried (reconnect), a full context is summarized.
function friendly(e, Anthropic) {
  // The month's spend cap (the tier's, or a limit set in the Console): no wait helps, so it is said
  // plainly and not asked again (busy: false), and /usage and the bar say paused (claude-usage.mjs).
  const cap = e instanceof Anthropic.APIError ? capOf(e) : null;
  if (cap) {
    noteCapped(cap.kind, Date.now(), orgOf(e.headers));
    const back = new Date(resetOf()).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    return Object.assign(new Error(cap.kind === 'tier' ? `the Claude API stopped: this month's spend cap is reached, and it answers again on ${back} (UTC) · /usage` : `the Claude API stopped: the spend limit you set in the Console is reached · raise it there, or wait for ${back} · /usage`), { status: e.status, busy: false });
  }
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new Error(`the remote model (Claude API) did not accept the API key (${e.status}); change it in /remote`);
  // Busy (a rate limit, or 529 overloaded) keeps its status and the wait it asked for: the client waits and asks again (busy.mjs).
  const after = retryAfterHeader(typeof e?.headers?.get === 'function' ? e.headers.get('retry-after') : e?.headers?.['retry-after']);
  if (e instanceof Anthropic.RateLimitError) return Object.assign(new Error('the Claude API is rate limiting this key (429): wait a moment, then ask again'), { status: 429, ...(after != null ? { retryAfter: after } : {}) });
  if (e instanceof Anthropic.APIError && e.status === 529) return Object.assign(new Error(`Claude API 529: overloaded (${String(e.message).slice(0, 200)})`), { status: 529, ...(after != null ? { retryAfter: after } : {}) });
  if (e instanceof Anthropic.APIConnectionError) return new Error(`fetch failed: the Claude API could not be reached (${e.message})`);
  if (e instanceof Anthropic.BadRequestError && /too long|too many tokens|context/i.test(e.message)) return new Error(`the conversation exceeds the model's context window (${e.message.slice(0, 200)})`);
  if (e instanceof Anthropic.APIError) return new Error(`Claude API ${e.status ?? ''}: ${String(e.message).slice(0, 300)}`);
  return e;
}

const PAUSES = 5;
const FINISH = { end_turn: 'stop', stop_sequence: 'stop', tool_use: 'tool_calls', max_tokens: 'length', pause_turn: 'stop', refusal: 'stop' };

// One reply, streamed as the events client.mjs yields for every kind.
export async function* streamClaude({ url, ep, messages, tools, toolChoice, thinking, effort, maxTokens, signal, extra, parallel = false, onServed }) {
  const Anthropic = await claudeSdk();
  const client = await claudeClient(url, ep.key);
  const refused = REFUSED.get(ep.model) ?? new Set();
  // A reply paused by the server in the middle of its web searches (pause_turn) is sent
  // back as it is and goes on, at most PAUSES times; its parts make one reply.
  const parts = [];
  let usedTotal = { in: 0, out: 0 };
  for (let tries = 0; ; tries++) {
    const params = claudeParams({ model: ep.model, messages, tools, toolChoice, thinking, effort, maxTokens, extra, drop: refused, parallel });
    if (parts.length) params.messages = [...params.messages, { role: 'assistant', content: parts.flat() }];
    let started = false;
    try {
      const stream = client.beta.messages.stream(params, { signal });
      const tool = new Map(); // content block index → tool index
      const server = new Map(); // content block index → { name, input } of a web tool call
      let wrote = false;
      let usageIn = null, usageOut = 0, finish = null;
      for await (const ev of stream) {
        started = true;
        if (ev.type === 'message_start') { usageIn = ev.message?.usage ?? null; if (!tries && ev.message?.model) onServed?.({ model: ev.message.model }); }
        else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
          tool.set(ev.index, tool.size + parts.flat().filter((b) => b.type === 'tool_use').length);
          yield { type: 'tool', index: tool.get(ev.index), id: ev.content_block.id, name: ev.content_block.name, args: '' };
        } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'server_tool_use') {
          // Its input may come whole with the block (27 Oct 2026: every saved search's query was empty: the app waited for
          // pieces of it that never came); pieces that do come after a whole input are not added to it.
          const inp = ev.content_block.input;
          const whole = Boolean(inp && Object.keys(inp).length);
          server.set(ev.content_block.id, { name: ev.content_block.name, json: whole ? JSON.stringify(inp) : '', whole, index: ev.index });
        } else if (ev.type === 'content_block_start' && /^web_(search|fetch)_tool_result$/.test(ev.content_block?.type ?? '')) {
          // A web search or page done on Anthropic's side: shown as a finished step.
          const b = ev.content_block;
          const call = server.get(b.tool_use_id);
          let input = {};
          try { input = JSON.parse(call?.json || '{}'); } catch {}
          const err = b.content?.type?.endsWith('_error') ? b.content.error_code ?? 'error' : null;
          yield b.type === 'web_search_tool_result'
            // its query and sources kept (27 Oct 2026, the owner's pick "Web search keeps sources": 11 of 11 kept neither)
            ? { type: 'server', id: b.tool_use_id, name: 'WebSearch', args: { query: input.query ?? '' }, view: err ? { kind: 'error', message: `the search did not work (${err})` } : { kind: 'websearch', count: Array.isArray(b.content) ? b.content.length : 0, service: 'Anthropic', query: input.query ?? '', sources: (Array.isArray(b.content) ? b.content : []).map((r) => ({ title: r.title ?? '', url: r.url ?? '', age: r.page_age ?? null })) }, error: Boolean(err) }
            : { type: 'server', id: b.tool_use_id, name: 'WebFetch', args: { url: input.url ?? b.content?.url ?? '' }, view: err ? { kind: 'error', message: `the page could not be read (${err})` } : { kind: 'fetched', url: b.content?.url ?? input.url ?? '', status: 200 }, error: Boolean(err) };
        } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'mcp_tool_use') {
          // A tool of an MCP server called through Anthropic's connector: its input comes as it streams.
          const b = ev.content_block;
          server.set(b.id, { name: b.name, server: b.server_name, json: b.input && Object.keys(b.input).length ? JSON.stringify(b.input) : '', index: ev.index });
        } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'mcp_tool_result') {
          const b = ev.content_block;
          const call = server.get(b.tool_use_id);
          let input = {};
          try { input = JSON.parse(call?.json || '{}'); } catch {}
          const text = (Array.isArray(b.content) ? b.content : []).map((c) => (c?.type === 'text' ? c.text : `[${c?.type ?? 'content'}]`)).join('\n');
          const said = Object.entries(input).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ').slice(0, 70);
          yield { type: 'server', id: b.tool_use_id, name: 'Mcp', shown: { label: `${call?.server ?? 'MCP'} · ${call?.name ?? 'tool'}`, arg: said }, view: { kind: 'mcp', lines: text ? text.split('\n').length : 0, content: text, connector: true }, error: Boolean(b.is_error) };
        } else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_search_tool_result') {
          // A search for tools done on Anthropic's side: shown as a finished step, with what it loaded.
          const b = ev.content_block;
          let input = {};
          try { input = JSON.parse(server.get(b.tool_use_id)?.json || '{}'); } catch {}
          const found = (b.content?.tool_references ?? []).map((r) => r.tool_name).filter(Boolean);
          const err = String(b.content?.type ?? '').endsWith('_error') ? b.content.error_code ?? 'error' : null;
          yield { type: 'server', id: b.tool_use_id, name: 'ToolSearch', shown: { label: 'Tool search', arg: String(input.query ?? input.pattern ?? '') }, view: err ? { kind: 'error', message: `the tool search did not work (${err})` } : { kind: 'toolsearch', tools: found }, error: Boolean(err) };
        } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'input_json_delta' && [...server.values()].some((c) => c.index === ev.index)) {
          const c = [...server.values()].find((x) => x.index === ev.index);
          if (!c.whole) c.json += ev.delta.partial_json ?? '';
        } else if (ev.type === 'content_block_delta') {
          const d = ev.delta;
          if (d.type === 'text_delta' && d.text) { wrote = true; yield { type: 'text', text: d.text }; }
          else if (d.type === 'thinking_delta' && d.thinking) yield { type: 'reasoning', text: d.thinking };
          else if (d.type === 'input_json_delta' && d.partial_json && tool.has(ev.index)) yield { type: 'tool', index: tool.get(ev.index), args: d.partial_json };
        } else if (ev.type === 'message_delta') {
          finish = ev.delta?.stop_reason ?? finish;
          usageOut = ev.usage?.output_tokens ?? usageOut;
        }
      }
      const final = await stream.finalMessage();
      // The limits each reply carries: /usage and the bar under the footer (claude-usage.mjs), and the account
      // (organization) it names, which the answer's dollars are kept under (spend.mjs).
      noteLimits(stream.response?.headers, ep.model, Date.now(), ep.key);
      const org = orgOf(stream.response?.headers);
      const u = final.usage ?? {};
      const inTok = (u.input_tokens ?? usageIn?.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      // cached: the part of the input read from the prompt cache, which costs a tenth; written: the part
      // written to it, which costs a quarter more (the cost meter, spend.mjs).
      usedTotal = { in: inTok, out: usedTotal.out + (u.output_tokens ?? usageOut), cached: u.cache_read_input_tokens ?? 0, written: u.cache_creation_input_tokens ?? 0 };
      parts.push(final.content);
      // Paused in the middle of its web searches: send it back and let it go on.
      if (final.stop_reason === 'pause_turn' && parts.length <= PAUSES) { tries = -1; continue; }
      const content = parts.flat();
      // Its thinking goes back with this reply next time, unchanged; a reply that used the web goes back whole.
      const thoughts = content.filter((b) => b.type === 'thinking' || b.type === 'redacted_thinking');
      const ids = content.filter((b) => b.type === 'tool_use').map((b) => b.id);
      const text = content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      remember(replyKey(ids, text), thoughts);
      if (content.some((b) => SERVER_BLOCK.test(b.type))) remember(replyKey(ids, text), content, WHOLE);
      if (final.stop_reason === 'refusal' && !wrote) yield { type: 'text', text: `(Claude declined this request${final.stop_details?.category ? `: ${final.stop_details.category}` : ''}. Say it another way, or pick another model in /remote.)` };
      yield { type: 'done', finish: FINISH[final.stop_reason ?? finish] ?? 'stop', usage: { prompt_tokens: usedTotal.in, completion_tokens: usedTotal.out, cached_tokens: usedTotal.cached ?? 0, cache_write_tokens: usedTotal.written ?? 0, ...(org ? { org } : {}) }, timings: null };
      return;
    } catch (e) {
      if (signal?.aborted) throw e;
      if (e?.headers) noteLimits(e.headers, ep.model, Date.now(), ep.key);
      const field = !started && tries < 4 && e instanceof Anthropic.BadRequestError ? refusedField(e.message, params) : null;
      if (field) { refused.add(field); REFUSED.set(ep.model, refused); continue; }
      throw friendly(e, Anthropic);
    }
  }
}
