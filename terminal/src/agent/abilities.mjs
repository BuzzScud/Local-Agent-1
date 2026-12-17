// What the server a conversation talks to can do and needs, in one place (the architecture audit of 14 Dec 2026: the
// agent asked "is this hearth?" in 39 files, so each of hearth's needs was a branch in the core). The agent asks
// `this.can()` a question about the server ("does it re-read a changed prompt top?") and never which server it is; a new
// kind of server is a new entry here, not new branches. The transport itself (how a request is sent and its stream read)
// stays in client.mjs.
//
// ep: the endpoint (models/runtime/remote.mjs endpointOf), or undefined for this Mac's own llama-server.
import { endpointOf } from '../../../models/index.mjs';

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
    // Pictures travel to it as pictures even when the model cannot see them: its own pipeline describes them and
    // hands the words to the model (17 Dec 2026, the probe ~/Desktop/hearth-vision-probe.mjs: the door accepted a
    // picture on all three models and hearth's own picture-reading sub-agent answered for a blind one). So the
    // "not looking at pictures" line is never sent there, and Read and the tools never tell a model to ask for one.
    readsPictures: hearth,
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
