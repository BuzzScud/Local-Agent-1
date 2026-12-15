// What the conversation holds, in the model's own tokens: one owner for the count every part used to change by hand
// (the architecture audit of 14 Dec 2026: `ctxUsed` was written from nine files, each with its own arithmetic). Parts say
// what happened (something was added, a text was replaced, a cleanup freed some, the server counted) and the ledger keeps
// the number. ledger.test.mjs, and a test that no part writes the count itself.
import { TOK_PER, TOK_PER_MAX, TOK_PER_MIN, tokensAt } from './agent-said.mjs';

export class Ledger {
  used = 0; // tokens the conversation holds now, as best known
  // Characters a token, as this model's server last counted them (learn), TOK_PER until it has.
  per = TOK_PER;
  perOf = null; // the model the rate was learnt on
  learnt = 0;

  tok(s) { return tokensAt(s, this.per); }
  // Something joined the conversation: a text (counted) or a number of tokens, plus any extra (a result's wrapping).
  add(what, extra = 0) { this.used += (typeof what === 'number' ? what : this.tok(what)) + extra; }
  // A text was replaced by another (the instructions rebuilt, a call's arguments mended).
  swap(before, after) { this.used = Math.max(0, this.used + this.tok(after) - this.tok(before)); }
  // A cleanup freed this many tokens.
  free(n) { this.used = Math.max(0, this.used - Math.max(0, n || 0)); }
  // The server's own count after a reply: what it read and wrote.
  served(usage) { if (usage) this.used = (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0); }
  // Counted again from the messages (after a cleanup rewrote them), with room for the tool list.
  recount(messages, room = 1300) {
    this.used = messages.reduce((n, m) => n + this.tok(typeof m.content === 'string' ? m.content : '') + this.tok(m.reasoning_content ?? ''), 0) + room;
  }
  // The rate from a reply's own count of its prompt: chars sent ÷ prompt tokens, blended half and half with what was
  // known, only from 2,000 tokens up and between TOK_PER_MIN and TOK_PER_MAX (a server that counts only the part it had
  // not cached says too few). A new model (key) starts from TOK_PER again. → whether it learnt.
  learn(chars, promptTokens, key = null) {
    if (this.perOf !== key) { this.per = TOK_PER; this.perOf = key; this.learnt = 0; }
    if (!(promptTokens >= 2000) || !(chars > 0)) return false;
    const per = chars / promptTokens;
    if (per < TOK_PER_MIN || per > TOK_PER_MAX) return false;
    this.per = this.learnt ? (this.per + per) / 2 : per;
    this.learnt++;
    return true;
  }
}

// An agent's ledger, or for a part used on its own (a test's stand-in with a plain ctxUsed) one that keeps that number.
export function ledgerOf(who) {
  if (who?.ledger) return who.ledger;
  const l = new Ledger();
  l.used = who?.ctxUsed ?? 0;
  return new Proxy(l, { get(t, k) { const v = t[k]; return typeof v === 'function' ? (...a) => { t.used = who.ctxUsed ?? 0; const r = v.apply(t, a); who.ctxUsed = t.used; return r; } : v; } });
}
