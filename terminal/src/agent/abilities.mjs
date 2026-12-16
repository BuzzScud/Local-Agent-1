// What the server a conversation talks to can do and needs, in one place (the architecture audit of 14 Dec 2026: the
// agent asked "is this hearth?" in 39 files, so each of hearth's needs was a branch in the core). The agent asks
// `this.can()` a question about the server ("does it re-read a changed prompt top?") and never which server it is; a new
// kind of server is a new entry here, not new branches. The transport itself (how a request is sent and its stream read)
// stays in client.mjs.
//
// ep: the endpoint (models/runtime/remote.mjs endpointOf), or undefined for this Mac's own llama-server.
import { endpointOf } from '../../../models/index.mjs';
import { modelSizeOf } from './model-size.mjs';

export function abilitiesOf(ep) {
  const kind = !ep ? 'local' : ep.hearth ? 'hearth' : ep.kind === 'claude' ? 'claude' : ep.ollama ? 'ollama' : ep.kind ?? 'openai';
  const hearth = kind === 'hearth';
  const sizes = hearth && Array.isArray(ep.hearthSizes) && ep.hearthSizes.length > 0;
  return {
    kind,
    // The prompt's top (instructions, tool list) is read again whole when it changes by a letter: keep it as the
    // conversation started, and send what changed with the next message (agent.mjs systemHeld, toolsHeld). hearth's
    // models write both at the very top; a change there was 3-5 minutes of reading on its seats.
    holdsTop: hearth,
    // A note the app adds after a cut reply goes on the end, so nothing before it is read again.
    appendsNotes: hearth,
    // Between messages tidy late and drop old copies before writing notes (agent-room.mjs lateTidy): behind hearth's
    // door the read-ahead may land on another server.
    tidiesLate: hearth,
    // The most this connection holds, by the server's own word (the door's /api/show), and where cleanup starts.
    window: hearth ? ep.hearthWindow || null : null,
    // A server that sends a tool call whole when it is written: a long Write goes in parts (tools-defs.mjs HEARTH_WRITE_DEF).
    writesInParts: hearth,
    // A reply that went quiet mid-answer is asked for again (agent-model.mjs QUIET_STEP_RESENDS).
    resendsStalls: hearth,
    // A step cut at the thinking cap keeps its thought for the next step (keepPlan).
    keepsCutThought: hearth,
    // The short-steps note goes with each request (agent-notes.mjs HEARTH_STEPS_NOTE).
    shortSteps: hearth,
    // In Bypass the model answers its own Ask (aloneOn) and gets the App tool (permissions.mjs isOwnOpen).
    aloneInBypass: hearth,
    appInBypass: hearth,
    // Smaller model sizes for side jobs and helpers (HEARTH_JOBS: 2b, 4b, 9b), listed by the door.
    sizes,
    // A pull request is opened only when the request asks for one (agent-step.mjs opensPr).
    asksBeforePr: hearth,
    // Thinking stepped down by the app past half a request's time (agent-model.mjs serviceSteppedDown): an Ollama service
    // takes no cap of ours; hearth's door holds its own.
    appStepsDownThinking: kind === 'ollama',
    // A helper's model is loaded ahead on the same service (agent-start.mjs warmHelper).
    warmsHelpers: kind === 'ollama',
    // Every step is a whole trip to a busy shared server: guides are opened only when stuck (agent-checks.mjs), a run of
    // looks brings the tip to hand them to helpers (SUBAGENTS_TIP), and a small helper is told so (smallHelperPrompt).
    costlySteps: hearth,
    // The owner's own server: all of Claude's notes may be seen there, as on this Mac (agent-memory.mjs notesSent).
    ownServer: hearth,
    // /btw is one side job beside the conversation's step (btw.mjs), not a try of the smallest model first.
    btwBeside: hearth,
    // Side jobs ask for no thinking: the door takes no thinking cap, and a side job that thought used its whole reply
    // (helper-models.mjs reviewThink).
    sideJobsThink: !hearth,
    // MCP's way to the model: by name with deferred loading (Claude), held (hearth), or the plan (others).
    mcpFamily: kind === 'claude' ? 'claude' : hearth ? 'hearth' : 'other',
  };
}

// An agent's abilities (Agent.can), or worked out from its url for a part used on its own (a test's stand-in).
export const canOf = (who) => (typeof who?.can === 'function' ? who.can() : abilitiesOf(who?.url ? endpointOf(who.url) : undefined));

// What the model is, beside where it runs (15 Dec 2026, the small-model harness review; the owner: "agentic coder steers
// any model we use right? ensure its correct"). The help of that round goes by these, never by the server's kind, so a
// small model gets it on this Mac, on Ollama, behind an OpenAI-compatible server and behind hearth's door alike.
//   small      at most model-size.mjs SMALL_MAX billion (active); a model of no known size on this Mac or behind
//              hearth's door counts as small (hearth's door names "hearth", and its models are 27b and under).
//   claude     a Claude model: it keeps the lean harness unless you choose otherwise.
//   doneCheck  a "done" after a change is checked by default (the owner's pick: hearth's 27b and every small model,
//              lean or not); doneCheckOf decides with your setting.
//   statusNote the app's "where things stand" lines go with the results (agent-harness.mjs).
export function sizeAbilitiesOf(model, ep) {
  const kind = abilitiesOf(ep).kind;
  const size = modelSizeOf(model, { kind });
  const small = size.small || (!size.known && (kind === 'local' || kind === 'hearth'));
  return { small, claude: size.claude, billions: size.billions, doneCheck: small || kind === 'hearth', statusNote: small || kind === 'hearth' };
}
// The done check on or off: AGENTIC_DONE_CHECK, else settings.json "doneCheck" (on | off | auto). Off is refused for a
// small model (the owner: "never disable it completely for small models"); auto follows doneCheck above.
export function doneCheckOf(can, setting, env = process.env) {
  const v = String(env.AGENTIC_DONE_CHECK ?? setting ?? 'auto').trim().toLowerCase();
  if (env.AGENTIC_HARNESS === 'old') return false; // the before side of a harness A/B: the hooks decide, as before
  if (can.small) return true;
  if (/^(on|1|yes|true)$/.test(v)) return true;
  if (/^(off|0|no|false)$/.test(v)) return false;
  return Boolean(can.doneCheck);
}
