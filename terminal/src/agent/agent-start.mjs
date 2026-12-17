// The Agent's first steps with a message, before its loop (agent-work.mjs work()): working instructions and
// prompt files saved since the last task, a picture described for a model that cannot see, and the focused
// paths (rename / fix / change). Its methods are put on Agent.prototype by agent.mjs, so this is the Agent:
// every this.x() is the agent's own. Moved from work() word for word.
import { readInstructions, replaceInstructionBlock, withModelNotes } from './instructions.mjs';
import { describePictures, describedNote } from './helper-models.mjs';
import { runFlows } from '../flows/index.mjs';
import { tallies } from '../flows/llm.mjs';
import { OWN_HELPER_CTX, tokensOf } from './agent-said.mjs';
import { endpointOf, preloadOllama } from '../../../models/index.mjs';
import { abilitiesOf } from './abilities.mjs';
import { ledgerOf } from './ledger.mjs';

export class StartPart {
  loadChanges() {
    // A hub save applies between tasks; in-flight requests keep their snapshot.
    // With the model's own instructions (/tune), which change with a save there or another model.
    const instructions = readInstructions();
    const was = this.workingInstructions?.model ?? '';
    this.workingInstructions = withModelNotes(instructions.sections, this.model?.ownNotes);
    // On hearth a conversation under way keeps its instructions and is told what changed (agent.mjs holdSystem): from the
    // ones waiting to go in, when there are some.
    const before = this.systemNext ?? this.messages[0].content;
    const after = replaceInstructionBlock(before, this.workingInstructions);
    if (after !== before) {
      if (!this.holdSystem(after)) {
        const was = this.messages[0].content;
        this.setSystem(after);
        ledgerOf(this).swap(was, this.messages[0].content);
      }
      const mine = this.workingInstructions.model ?? '';
      this.emit('note', { text: mine !== was ? `${this.model?.remote?.model ?? this.model?.name ?? 'The model'}’s own instructions (/tune) ${mine ? 'loaded' : 'taken out'}.` : 'Updated working instructions loaded.', tone: 'dim' });
    }
    // A save of AGENTS.md, TOOLS.md or SKILLS.md (the hub's Prompt files) applies between tasks too.
    // Not in a helper: its one task keeps the prompt it was handed (the parent's, with its part).
    if (!this.isHelper && this.promptFilesChanged()) {
      const was = this.rulesSetUsed;
      this.refreshNotes();
      this.emit('note', { text: was === this.rulesSetUsed ? 'Updated prompt files loaded (AGENTS.md, TOOLS.md, SKILLS.md).' : this.setNote(), tone: 'dim' });
    }
    // Helpers on another model (agent.mjs helpersElsewhere): the Agent tool and its line come with a conversation's
    // first message, the prompt built again once.
    if (!this.isHelper && Boolean(this.helperLineUsed) !== this.helperLineNow()) {
      this.refreshNotes();
      // On hearth with its sizes, one helper on each (22 Nov 2026, HEARTH_HELPERS): the line names all three, not the 4b alone.
      const sizes = this.hearthUse('lookup') && !String(this.hearthUse('lookup').model).includes('@');
      if (this.helperLineUsed) this.emit('note', { text: sizes ? "Helpers on hearth's 9b (they search, read, change files and run their tests); when its seats are busy, or a job is bigger than they hold, the conversation's own model takes it." : `Helpers on ${this.helpersAway.model}: the Agent tool hands reading and searching to it, and its report comes back (/profiles, Helpers it starts).`, tone: 'dim' });
      if (this.helperLineUsed) this.warmHelper();
    }
  }

  // The conversation's own model on its Ollama service, loaded first: it is about to be asked anyway, and loaded after
  // the helpers' smaller one it was predicted to need more room than was left, so Ollama let the helper's go (28 Oct
  // 2026, 14:01: 9B predicted at 6.4 GB with 5.1 free, after 2B). One load at a time; a refusal changes nothing.
  loadMainFirst() {
    const ep = endpointOf(this.url);
    // hearth's door loads nothing for a tool, and an empty request there is a job in its line like any other.
    if (!abilitiesOf(ep).warmsHelpers) return Promise.resolve();
    return (this.mainLoading ??= preloadOllama({ url: this.url, key: ep.key, model: ep.model, numCtx: ep.numCtx ?? null, keepAlive: ep.keepAlive }).catch(() => {}).finally(() => { this.mainLoading = null; }));
  }
  // The helpers' smaller model on this conversation's own Ollama service, loaded while the conversation reads its
  // first message, at the size its calls name (runHelper: OWN_HELPER_CTX, kept 30 min), so the first helper does not
  // wait for it (28 Oct 2026: 2B's first reply waited 15 s to load). After the conversation's own; not awaited.
  warmHelper() {
    const call = this.router?.helper?.('helpers', { url: this.url, model: this.modelName() });
    const ep = endpointOf(this.url);
    if (!call?.model || !abilitiesOf(ep).warmsHelpers || endpointOf(call.url) !== ep || process.env.AGENTIC_WARM_HELPER === 'off') return;
    this.loadMainFirst().then(() => preloadOllama({ url: this.url, key: ep.key, model: call.model, numCtx: OWN_HELPER_CTX, keepAlive: '30m' })).catch(() => {});
  }

  // Gives back the message and its pictures as they go to the model.
  async picturesFirst(text, images, signal) {
    // hearth (abilities readsPictures, 17 Dec 2026): its door reads pictures itself and hands the words to the model,
    // so they go as pictures even when this model cannot see them.
    if (images?.length && !this.canSee && this.can().readsPictures) return { text, images };
    // A picture this model cannot see, and a Pictures helper on the service: it describes
    // the picture first, and the words go in its place (/subagents, 2 Oct 2026).
    const lookUse = images?.length && !this.canSee ? this.helperUse('pictures') : undefined;
    if (lookUse) {
      this.emit('note', { text: `Pictures: ${lookUse.model} looks at ${images.length === 1 ? 'the picture' : `the ${images.length} pictures`} first…`, tone: 'dim' });
      try {
        const d = await describePictures({ url: this.url, use: lookUse, images, question: text, signal });
        this.emit('note', { text: `Pictures: ${lookUse.model} described ${images.length === 1 ? 'it' : 'them'} (${d.secs.toFixed(0)} s): ${d.text.replace(/\s+/g, ' ').slice(0, 160)}${d.text.length > 160 ? '…' : ''}`, tone: 'dim' });
        text = `${text}\n\n${describedNote(images, lookUse.model, d.text)}`;
      } catch (e) {
        if (signal?.aborted) throw e;
        this.emit('note', { text: `Pictures: ${lookUse.model} could not look (${e.message}); the message goes with a line saying a picture was attached.`, tone: 'warn' });
        text = `${text}\n\n(The user attached ${images.length === 1 ? 'a picture' : `${images.length} pictures`} (${images.map((i) => i.path).join(', ')}), but this model is not looking at pictures now.)`;
      }
      images = undefined;
    }
    return { text, images };
  }

  // Gives back how the turn ended when a path did the work; nothing when the loop is to do it.
  async focusedPaths(text, started, signal) {
    // Every focused call's tokens, for the done line (the loop counts its own).
    const counted = { steps: 0, tokens: 0, thinkTokens: 0 };
    const tally = ({ tokens, thought }) => { counted.steps++; counted.tokens += tokens + thought; counted.thinkTokens += thought; this.stats.outTokens += tokens + thought; };
    tallies.add(tally);
    const fctx = this.flowContext(signal);
    try {
      const r = await runFlows(fctx, text);
      if (r) {
        this.emit('flow-step', null);
        this.messages.push({ role: 'assistant', content: r.summary });
        this.emit('assistant', { text: r.summary, reasoning: '', secs: 0, thinkSecs: 0, tokens: 0, final: true });
        this.busy = false;
        this.happened.flow = { done: r.done, summary: String(r.summary ?? '').slice(0, 300) };
        const reason = signal?.aborted ? 'interrupted' : r.declined ? 'declined' : 'done';
        if (reason === 'interrupted') this.messages.push({ role: 'user', content: '[The user interrupted you. Wait for their next message.]' });
        tallies.delete(tally);
        this.emit('turn-end', { reason, secs: (Date.now() - started) / 1000, flow: true, done: r.done, steps: counted.steps, reads: 0, thinkTokens: counted.thinkTokens, tokens: counted.tokens });
        return reason;
      }
      tallies.delete(tally);
      this.carriedNotes = [...fctx.notes]; // notes a path read before it handed over go with the first step
    } catch (e) {
      tallies.delete(tally);
      this.carriedNotes = [...fctx.notes]; // notes a path read before it gave up go with the first step
      this.emit('flow-step', null);
      if (signal?.aborted || e.name === 'AbortError') {
        this.busy = false;
        this.messages.push({ role: 'user', content: '[The user interrupted you. Wait for their next message.]' });
        this.emit('turn-end', { reason: 'interrupted', secs: (Date.now() - started) / 1000 });
        return 'interrupted';
      }
      this.emit('note', { text: `The focused path failed (${e.message}); working step by step instead.`, tone: 'warn' });
    }
  }
}
