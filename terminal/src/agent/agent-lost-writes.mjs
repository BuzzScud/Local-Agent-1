// Calls that came incomplete and files that never got saved (agent-step.mjs runStep): a Write with its content but
// no path kept for the next Write, a call Ollama's parser cut asked for again in raw mode, a whole file pasted into
// the reply instead of saved opened as a Write, and the helpers they share. Its methods are put on Agent.prototype by
// agent.mjs, so this is the Agent: every this.x() is the agent's own. Moved from agent-step.mjs word for word
// (4 Dec 2026, the owner: "split all 3": that file was over what a model reads whole, 1,000 lines or about 20k tokens).
import { needsText, parseArgs, sentArgs } from './tools.mjs';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { firstFence, tokensOf } from './agent-said.mjs';
import { rawQwenCall } from './client.mjs';
import { givenParams, qwenRawFits, readCallText } from './qwen-raw.mjs';
import { HOME, endpointOf } from '../../../models/index.mjs';
import { noted } from '../quiet.mjs';
import { ledgerOf } from './ledger.mjs';

// A fenced block's language → the file extension a pasted file of that kind takes (pastePath).
const EXT_OF = { html: 'html', htm: 'html', md: 'md', markdown: 'md', json: 'json', js: 'js', javascript: 'js', jsx: 'jsx', mjs: 'mjs', ts: 'ts', typescript: 'ts', tsx: 'tsx', css: 'css', py: 'py', python: 'py', sh: 'sh', bash: 'sh', txt: 'txt', text: 'txt', xml: 'xml', svg: 'svg', yaml: 'yaml', yml: 'yaml' };
// A name from a title or a request: lower-case, words joined by hyphens, the first six (tags stripped first).
const slugName = (s) => String(s ?? '').toLowerCase().replace(/<[^>]*>/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').filter(Boolean).slice(0, 6).join('-');
// The one line a Write kept without its path shrinks to in the conversation (keepWrite), and that line sent back.
const keptMark = (lines) => `[${lines} lines, kept by Agentic Coder]`;
const KEPT_MARK = /^\s*\[\d+ lines?, kept by Agentic Coder\]\s*$/;
const isOn = (v) => v === true || v === 'true' || v === 1 || v === '1';

export class LostWritesPart {
  // A Write with its content but no path: the content is kept, the call in the
  // conversation shrinks to one line, and the next Write that sends only a path
  // writes the kept content. On 28 Sep Gemma wrote a whole notes page this way
  // twice (2,157 and 3,085 tokens); each time it was told only 'Write needs
  // "path".', and the first draft filled its memory and was lost at the restart.
  // The kept call's line copied back as the content is no content (23 Nov 2026, hearth's 27b: told to send
  // only "path", it sent the path with content "[51 lines, kept by Agentic Coder]", and that one line replaced
  // the whole 121-line sales-dashboard.html). hearth's append (tools-defs.mjs HEARTH_WRITE_DEF) is kept with
  // the content: the lost call was a page's second part, so writing the kept lines without it would have
  // replaced the page as well.
  keepWrite(call, parsed) {
    const sent = sentArgs('Write', call.args) ?? {};
    const text = typeof sent.content === 'string' && sent.content.length ? sent.content : null;
    const mark = text !== null && KEPT_MARK.test(text);
    const content = mark ? null : text;
    const path = sent.path !== undefined && sent.path !== null && String(sent.path).trim() ? String(sent.path) : null;
    const append = sent.append === undefined || sent.append === null ? null : isOn(sent.append);
    if (content && !path) {
      this.keptWrite = { content, append: append === true };
      const lines = content.split('\n').length;
      this.shrinkCall(call.id, JSON.stringify({ content: keptMark(lines), ...(append ? { append: true } : {}) }));
      const named = this.fileNamed();
      return {
        error: `${needsText('Write', 'path')} Your content (${lines} lines${append ? ', to add to the end of the file' : ''}) is kept, so do not write it again: send Write with only "path"${named ? ` (the request names "${named}")` : ''} and no "content", and the kept content is written there.`,
        shown: `Write needs "path"; its ${lines} lines are kept until it names the file`,
      };
    }
    if (path && !content && this.keptWrite) {
      const add = append ?? this.keptWrite.append;
      return { args: { path, content: this.keptWrite.content, ...(add ? { append: true } : {}) }, fromKept: true };
    }
    if (mark) {
      return {
        error: `"${text.trim()}" is the line Agentic Coder put in place of a Write it kept; it is not the file's text${this.keptWrite ? '. Send Write with only "path" and no "content", and the kept content is written there.' : ', and nothing is kept now, so nothing was written. Send Write with the file\'s real content.'}`,
        shown: 'Write sent the kept-content line as its content; nothing was written',
      };
    }
    // A Write with its path and no content at all, nothing kept: the content was most likely written
    // and lost on the way. Qwen3.6 on the service (8 Oct 2026) wrote for 38 s and nothing arrived, then
    // sent Write of README.md twice with only "path"; told to send "content", it sent the same call.
    if (path && (sent.content === undefined || sent.content === null) && parsed.error === needsText('Write', 'content')) {
      return {
        error: 'Write needs "content": the full file content. Your call arrived with only "path": the text of the file was lost on the way (a long file in one call can be dropped by the model server), so the same call again loses it again. Write a short first version of the file now (under 80 lines: its outline and first part), then add the rest with Edit, one part at a time.',
        shown: 'Write came without its content (lost on the way); asked for a short first version',
      };
    }
    return parsed;
  }

  // A call asked for again (8 Oct 2026, the owner's pick: "read calls ourselves"). Ollama's parser leaves out a
  // part of a call it cannot read, without a word: Qwen3.6's Writes came with only "path", its Edits without
  // "old_text". In Ollama's raw mode (client.mjs rawQwenCall) the model writes the same call once more, from
  // the step's own thinking and words, and it is read here (qwen-raw.mjs readCallText). Answers { call, found }:
  // call when it now has what was missing (its arguments replace the ones in the conversation), found the names
  // that came; null where it does not apply. What came is kept in logs/qwen-reread.jsonl: it shows whether
  // the model or the parser lost the text.
  async rereadCall(call, missing, signal) {
    const at = this.messages.findIndex((m) => m.role === 'assistant' && m.tool_calls?.some((t) => t.id === call.id));
    const ask = this.lastAsk;
    const def = ask?.tools?.find((t) => t.function?.name === call.name);
    if (at < 1 || !def) return null;
    const msg = this.messages[at];
    const started = Date.now();
    // What came is written for it, and the missing parameter opened: asked for the whole call, it wrote the
    // same path-only call again (logs/qwen-reread.jsonl, 19 Oct 2026).
    let sent = {};
    try { sent = JSON.parse(call.args || '{}'); } catch { /* none came whole */ }
    const given = givenParams(sent && typeof sent === 'object' ? sent : {}, missing);
    const r = await rawQwenCall({ url: this.url, conversation: this.conversation, messages: this.withTurnNotes(this.messages.slice(0, at)), tools: ask.tools, thinking: ask.thinking, effort: ask.effort, model: this.model, sampling: ask.sampling, maxTokens: ask.maxTokens, reasoning: msg.reasoning_content ?? '', before: typeof msg.content === 'string' ? msg.content : '', name: call.name, given, signal,
      onStart: () => this.emit('note', { text: `Its ${call.name} came without "${missing}": asking the model for that call once more and reading it here…`, tone: 'dim' }) });
    if (!r) return null;
    r.text = given + r.text;
    const args = readCallText(r.text, def);
    const json = JSON.stringify(args);
    const whole = !parseArgs(call.name, json, this.way).error;
    const found = Object.keys(args);
    try {
      mkdirSync(join(HOME, 'logs'), { recursive: true });
      appendFileSync(join(HOME, 'logs', 'qwen-reread.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), model: this.model?.remote?.model ?? null, tool: call.name, missing, sent: call.args.slice(0, 2000), raw: r.text.slice(0, 20000), found, whole, tokens: r.tokens, finish: r.finish, secs: Math.round((Date.now() - started) / 1000) })}\n`);
    } catch (e) { noted('agent-lost-writes mkdirSync', e); /* the log is for looking back; the step goes on without it */ }
    this.emit('note', whole
      ? { text: `Its ${call.name} came without "${missing}"; asked for it once more and read it here: it was whole (${found.join(', ')}), so it runs.`, tone: 'warn' }
      : { text: `Its ${call.name} came without "${missing}"; asked for it once more and read it here: ${found.length ? `still no "${missing}" (it came with ${found.join(', ')})` : 'nothing came'}.`, tone: 'warn' });
    if (!whole) return { call: null, found };
    // The conversation holds the call as it really was, so later steps read the whole of it.
    const c = msg.tool_calls.find((t) => t.id === call.id);
    ledgerOf(this).add(Math.max(0, ledgerOf(this).tok(json) - ledgerOf(this).tok(c.function.arguments ?? '')));
    c.function.arguments = json;
    return { call: { ...call, args: json }, found };
  }

  // A whole file pasted into the reply instead of saved (19 Oct 2026, Qwen3.6 on an Ollama service wrote the
  // page as a fenced block across 11 minutes and never called Write; two words-nudges did not move it). Rather
  // than nudge again, open a Write for it in raw mode with the path filled and "content" opened (the lost-Write
  // machinery, rereadCall), so what the model streams next is the file's body, and save that. Answers true when
  // it was saved; null to let the words-nudges run (another service, no body came, or the Write was refused).
  async pasteToWrite(text, turn, signal) {
    if (!qwenRawFits(endpointOf(this.url))) return null;
    const ask = this.lastAsk;
    const def = ask?.tools?.find((t) => (t.function?.name ?? t.name) === 'Write');
    const at = this.messages.length - 1;
    const msg = this.messages[at];
    if (!def || at < 1 || msg?.role !== 'assistant' || msg.tool_calls) return null;
    const path = this.pastePath(text);
    if (!path) return null;
    const given = givenParams({ path }, 'content');
    const reasoning = String(turn?.reasoning ?? msg.reasoning_content ?? '');
    const started = Date.now();
    this.emit('note', { text: `It pasted the whole file into its reply instead of saving it; opening a Write to ${path} and reading the file from the model here…`, tone: 'warn' });
    const r = await rawQwenCall({ url: this.url, conversation: this.conversation, messages: this.withTurnNotes(this.messages.slice(0, at)), tools: ask.tools, thinking: ask.thinking, effort: ask.effort, model: this.model, sampling: ask.sampling, maxTokens: ask.maxTokens, reasoning, before: '', name: 'Write', given, signal }).catch(() => null);
    if (!r) return null;
    const args = readCallText(given + r.text, def);
    const content = this.unfence(typeof args.content === 'string' ? args.content : '');
    try {
      mkdirSync(join(HOME, 'logs'), { recursive: true });
      appendFileSync(join(HOME, 'logs', 'qwen-reread.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), model: this.model?.remote?.model ?? null, tool: 'Write', missing: 'content', from: 'paste', path, raw: r.text.slice(0, 20000), chars: content.length, tokens: r.tokens, finish: r.finish, secs: Math.round((Date.now() - started) / 1000) })}\n`);
    } catch (e) { noted('agent-lost-writes mkdirSync', e); /* the log is for looking back; the step goes on without it */ }
    if (content.trim().length < 40) { this.emit('note', { text: 'No file body came back; keeping the nudge.', tone: 'dim' }); return null; }
    const id = `call_${Date.now()}`;
    const callArgs = JSON.stringify({ path, content });
    // The pasted reply's giant code block is no longer needed in the conversation (the file is on disk now):
    // a one-line placeholder in its place, then the Write call and its result.
    msg.content = '[The whole file was pasted into this reply; Agentic Coder saved it with the Write below.]';
    delete msg.reasoning_content;
    this.messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: 'Write', arguments: callArgs } }] });
    const out = await this.runTool({ id, name: 'Write', args: callArgs }, signal);
    this.messages.push({ role: 'tool', tool_call_id: id, content: out.text });
    if (out.error) { this.emit('note', { text: `Could not save it (${String(out.text).replace(/\s+/g, ' ').slice(0, 120)}); keeping the nudge.`, tone: 'warn' }); return null; }
    this.emit('note', { text: `Saved it as ${path} — the model had pasted the whole file into its reply.`, tone: 'warn' });
    return true;
  }

  // Where a pasted file goes: the name the request itself gives, else the pasted HTML's <title> (a page), else
  // the first words of the request; a page is .html, anything else keeps the fenced block's own language.
  pastePath(text) {
    const named = this.fileNamed();
    if (named) return named;
    const block = firstFence(text);
    const body = block?.body ?? '';
    if (/<!doctype|<html[\s>]/i.test(body) || this.turn?.type === 'page') {
      const title = /<title[^>]*>([^<]+)<\/title>/i.exec(body)?.[1];
      return `${slugName(title) || slugName(this.turn?.request) || 'page'}.html`;
    }
    const ext = EXT_OF[String(block?.info ?? '').toLowerCase().split(/\s+/)[0]] ?? 'txt';
    return `${slugName(this.turn?.request) || 'file'}.${ext}`;
  }

  // The file's text as the model streamed it for "content": if it wrapped it in a ```lang … ``` fence again
  // (raw mode usually does not, but a model may), the fence is taken off; the file ends with one newline.
  unfence(s) {
    const m = /^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(String(s ?? ''));
    const body = (m ? m[1] : String(s ?? '')).replace(/\s+$/, '');
    return body ? `${body}\n` : '';
  }

  // Replace a call's arguments in the conversation (the model reads the shorter
  // version from then on) and take the saved tokens off the count.
  shrinkCall(id, args) {
    for (let i = this.messages.length - 1; i > 0; i--) {
      const c = this.messages[i].tool_calls?.find((t) => t.id === id);
      if (!c) continue;
      ledgerOf(this).free(ledgerOf(this).tok(c.function.arguments) - ledgerOf(this).tok(args));
      c.function.arguments = args;
      return;
    }
  }

  // The first file name the request itself names ("notes.html"), if any.
  fileNamed() {
    return /(?:^|[\s"'`(])([\w.-]+\.(?:html?|md|txt|csv|json|jsx?|mjs|cjs|tsx?|css|py|sh|rb|go|rs|java|swift|ya?ml|toml|xml|svg))\b/i.exec(this.turn?.request ?? '')?.[1] ?? null;
  }
}
