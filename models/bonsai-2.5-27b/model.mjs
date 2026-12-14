// Bonsai 2.5 27B (Prism ML, Nov 2026; Apache 2.0): Qwen3.8 27B with every weight cut to -1, 0 or +1, as
// Bonsai 2 was, retrained; PrismML's 16 tests: 82.1 against the full model's 84.3, tool calling 77.2 / 77.7.
// Back in /model on 14 Dec 2026 (the owner: "lets use bonsai … add a local model and use it on agentic
// coder"; picks: a /model pick, hearth stays the main model, the newest Prism engine). The Mac-tuned
// file (PQ2_0) with its own speed helper inside it (the -mtp build), on Prism's llama.cpp of 10 Dec 2026.
// Bonsai 2 27B's settings, retired 9 Oct 2026, are this file's starting point (test/fixtures/bonsai-2-27b.mjs).
export default {
  folder: 'bonsai-2.5-27b',
  // PQ2_0 runs only on Prism's llama.cpp, so it keeps that engine even when AGENTIC_ENGINE points the
  // others at one. prism25: the build of 10 Dec 2026, released as is (registry.mjs ENGINES).
  engine: 'prism25',
  engineOnly: true,
  id: 'bonsai25',
  name: 'Bonsai 2.5 27B',
  by: 'Prism ML, from Alibaba’s Qwen3.8 27B',
  // Tokens a second on this Mac (the M4, 16 GB), 14 Dec 2026, one chat, 20k window: the median of six
  // 384-token answers with the helper (13.8; 10.6 for Ollama's copy of the plain file), and reading an
  // 18,077-token prompt (53). ~/hearth-speedtest/ac-1214, the before/after page on the Desktop.
  measured: { read: 53, write: 13.8 },
  watch: ['Reads long prompts at ~53 tokens/s on the M4: an 18k-token prompt takes about 5½ minutes.'],
  file: 'Ternary-Bonsai-2.5-27B-PQ2_0-mtp.gguf',
  // Pinned to the repo's revision of 14 Dec 2026, so a later upload cannot change a file under its checksum.
  url: 'https://huggingface.co/prism-ml/Ternary-Bonsai-2.5-27B-GGUF/resolve/28a7093cc25bc151cc2b284c5570f12ce343fdcf/Ternary-Bonsai-2.5-27B-PQ2_0-mtp.gguf',
  sha256: 'ededc9fc0a8a6a8dd30914d107b2d2ce7674d789f1d05a1a481f240609aa6c23',
  bytes: 7_492_338_944,
  // Layout of Qwen3.8-27B, as Bonsai 2's: 64 layers, every 4th keeps a per-token cache (4 KV heads of
  // 256); the other 48 keep a fixed-size running state, with checkpoints to pick a conversation up again.
  attnLayers: 16, kvHeads: 4, headDim: 256, maxCtx: 262_144,
  fixedStateBytes: 0.16e9,
  checkpoints: 3, checkpointBytes: 0.157e9,
  // Two slots, as Bonsai 2: the conversation keeps slot 0, side requests use slot 1.
  slots: 2,
  // The fallback when the helper is off (AGENTIC_HELPER=off): n-grams already in the prompt.
  spec: { type: 'ngram-simple', n: 12, m: 48 },
  // The helper inside the file (Prism's MTP head): it guesses the next word, the model checks it and keeps
  // what it agrees with, so the words are the model's (the greedy answer was the same, word for word, with
  // and without it). PrismML's Mac setting: 1 guess, kept only when it is 60% sure (presets/llama.cpp/
  // mtp-metal.json). Measured here 14 Dec 2026: 12.0 → 13.8 tokens/s, 89% of guesses kept; 2 guesses 11.6.
  draft: {
    inFile: true,
    file: 'Ternary-Bonsai-2.5-27B-PQ2_0-mtp.gguf',
    bytes: 0,
    type: 'draft-mtp',
    nMax: 1,
    nMin: 0,
    pMin: 0.6,
    helpsThinking: true,
    computeBytes: 0.35e9,
  },
  // Its vision add-on (Prism's Q8_0 projector, the same file as Bonsai 2's): loaded only once a picture
  // is attached (--mmproj). computeBytes and minTokens are the Qwen family's, as Bonsai 2's were.
  vision: {
    file: 'Ternary-Bonsai-2.5-27B-mmproj-Q8_0.gguf',
    url: 'https://huggingface.co/prism-ml/Ternary-Bonsai-2.5-27B-GGUF/resolve/28a7093cc25bc151cc2b284c5570f12ce343fdcf/Ternary-Bonsai-2.5-27B-mmproj-Q8_0.gguf',
    sha256: '6807ede61d570bb86ba34b756a0fa109edc33668604de867c6ea6d8f1d631903',
    bytes: 629_246_976,
    computeBytes: 0.3e9,
    minTokens: 1024,
  },
  // Thinking starts off (Low answers straight away, the fastest). Medium is the template's own
  // "medium"; High sends "xhigh", the model's default, which can think for minutes.
  thinkingDefault: false,
  thinkingEffort: 'medium',
  thinkingLevels: [
    { id: 'low', label: 'Low', effort: null, note: 'answers straight away (fastest)' },
    { id: 'medium', label: 'Medium', effort: 'medium', note: 'thinks briefly first' },
    { id: 'high', label: 'High', effort: 'xhigh', note: 'thinks carefully first; can take minutes (stopped at 2,048 tokens)' },
  ],
  // The template writes the effort as the prompt's first line, so a turn keeps one effort (agent.mjs stepEffort).
  effortAtTop: true,
  thinkingBudget: 2048, // ~2½ min at 14 tokens/s; the server ends thinking there
  // PrismML's instruct settings without its presence penalty (it pushes code away from repeating names),
  // and its thinking settings; min_p 0 as PrismML asks (the engine's own default is 0.05).
  sampling: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0 },
  thinkingSampling: { temperature: 1.0, top_p: 0.95, top_k: 20, min_p: 0 },
};
