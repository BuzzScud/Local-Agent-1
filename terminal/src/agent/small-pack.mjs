// The small-model pack: what the app does around the model's steps when the app decides (way 'app'), built for small
// models on this Mac, and never when the model decides (the lean harness, Claude, hearth since 13 Dec 2026). Before the
// architecture audit of 14 Dec 2026 these steps sat inside work() between the parts every model runs; now work() asks
// the pack once before its loop (packAsk, then packPaths) and once after the opening reads (packRead), and the loop is the same for
// every model. The answer's checks (agent-answer.mjs, agent-checks.mjs) are the pack's too: each is switched by hook(),
// which is off for every one of them when the model decides on the lean harness.
// Its methods are put on Agent.prototype by agent.mjs, so this is the Agent: every this.x() is the agent's own.
import { isSmallTalk, routeByRules } from '../flows/index.mjs';
import { clarify } from '../flows/clarify.mjs';
import { sortBug } from './rules.mjs';
import { EXPLAIN } from './agent-said.mjs';

export class SmallPackPart {
  // Whether this message goes through the pack: the app decides, and it is not the app's own wake.
  packOn({ wake = false } = {}) { return this.way !== 'model' && !wake; }

  // A greeting or thanks: answered as a chat, no steps.
  packChat(text) { return isSmallTalk(text); }

  // Before the loop, first: an unclear request gets one question (flows/clarify.mjs), whose answer travels with it.
  // → { stop } (the turn ends with that reason) or { text } (the request, with the answer when there was a question).
  async packAsk(text, { signal, images, follow }) {
    if (!follow && this.flows && this.mode !== 'plan' && !images?.length) {
      try {
        const c = await clarify(this.flowContext(signal), text);
        if (c?.stop) return { stop: c.stop };
        if (c) {
          this.messages.push({ role: 'assistant', content: c.question });
          this.messages.push({ role: 'user', content: c.answer });
          // The answer is the real request: it goes first, so the paths sort on it.
          text = `${c.answer}\n\n(This answers the question "${c.question}" about the request: ${text})`;
        }
      } catch (e) {
        if (signal?.aborted || e.name === 'AbortError') return { stop: 'interrupted' };
        this.emit('note', { text: `Could not check the request first (${e.message}); starting anyway.`, tone: 'dim' });
      }
    }
    return { text };
  }

  // Then (after the skill is picked, on the request as asked): the focused paths (rename, fix, change) try the work; then
  // the request's kind and, for a bug, its steps. → { ended } (a focused path finished it) or { kind, bug }.
  async packPaths(text, { started, signal, images, follow, skill }) {
    // A model on a service goes straight to step by step (28 Oct 2026): Ollama answers one request at a time, so the
    // paths' tests, drafts and 8 tries ran one after another (30 and 18 minutes, none of 16 tries passing).
    this.carried = null;
    if (!follow && this.flows && this.mode !== 'plan' && !images?.length && !skill && !this.model?.remote) {
      const ended = await this.focusedPaths(text, started, signal);
      if (ended) return { ended };
    }
    // kindFor: what a /agents step is (agents-driver.mjs), so its words are not sorted again.
    const kind = follow ? undefined : this.kindFor ?? this.lastRoute?.kind ?? routeByRules(text)?.kind;
    // A bug brings the steps for its kind (terminal/rules/bug-fixing.md), with this turn's requests, not in the conversation.
    return { kind, bug: kind === 'fix' ? sortBug(text) : null };
  }

  // After the opening reads: the app reads ahead for the model. With helpers on a smaller model a question is searched by
  // one first (handFirst); on hearth with sub agents on, by several side by side (sendHelpersFirst); else what the
  // question is about, or the files closest to the request; then what the other helpers bring (helpers.mjs).
  // → 'interrupted' or null.
  async packRead(text, kind, follow, signal) {
    this.prefetchMap();
    const handed = follow ? false : (await this.sendHelpersFirst(text, kind, signal)) || await this.handFirst(text, kind, signal);
    if (handed === 'interrupted') return 'interrupted';
    if (handed) { /* its report is in the conversation */ } else if (kind === 'question' || (!kind && EXPLAIN.test(text))) await this.prefetch(text);
    else if (!follow && kind !== 'rename') await this.prefetchRanked(text, signal);
    try { await this.bringHelpers(text, kind, signal); } catch (e) {
      if (signal?.aborted || e.name === 'AbortError') return 'interrupted';
      this.emit('note', { text: `The helpers could not bring what they found (${e.message}); starting without it.`, tone: 'dim' });
    }
    return null;
  }
}
