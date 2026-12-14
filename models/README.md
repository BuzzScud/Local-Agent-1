# Part 2 · The models

The models Agentic Coder uses and tests, what runs them, and the bench that measures
the agent with each one.

| | |
|---|---|
| `index.mjs` | The one file the terminal imports: the registry, the runtime and setup. This part in turn imports the terminal only through `../terminal/index.mjs`. |
| `registry.mjs` | The list of models (one folder each), where their files live on this Mac (`~/.agentic-coder`), and how to ask a model to think. |
| `runtime/` | `server.mjs` starts, shares and stops llama-server, and finds another copy of the model already loaded (a practice-test run, a speed test); `memory.mjs` picks a context that fits the Mac, and checks one you picked in `/effort`; `warmup.mjs` saves and restores the read-in instructions; `setup.mjs` builds the engine and downloads a model; `engine/` builds llama-server (the official release, or Prism's with our patch for the Bonsai 27B). |
| `qwen3.5-9b/` | The default model: `model.mjs` (its settings; its MTP helper is inside the model file, `draft.inFile`), `results/` (raw runs, on this Mac only). |
| `gemma-4-12b/` | The second model in `/model`: `model.mjs` (its settings), `results/` (raw runs, on this Mac only). |
| `k2-horizon-7b/` | The third model in `/model`, on its own engine (IFM's llama.cpp): `model.mjs` (its settings, its tool-call format and its thinking tags), `results/` (raw runs, on this Mac only). |
| `bge-m3/` | The small model that compares meanings, for the memory: it finds the saved facts that fit a request. `runtime/embed.mjs` runs it in the engine's embedding mode, beside the model in use. |
| `qwen3-reranker-0.6b/` | The reranker behind /effort's Reranker row (off by default): it reads a request together with each of the search's best pieces and orders them. `runtime/rerank.mjs` runs it in the engine's reranking mode (`--rerank`). `README.md` has the 29 Sep bake-off that picked it. |
| `bonsai-2-27b/` | The fourth model in `/model` (the previous default, back since 1 Oct 2026), on Prism's engine only: `model.mjs` (its settings, its helper and its vision add-on), `README.md` (what was measured, with links to its report pages in `docs/`), `results/` (raw runs, kept on this Mac, not in git). |
| `evals/` | The test bench (below). |
| `test/` | Unit tests of this part: the registry, memory math, server flags, warm-up, sharing a server. |

## Models

| Model | Folder | Status |
|---|---|---|
| Gemma 4 12B it QAT (Google, 4-bit QAT, 6.7 GB) | [`gemma-4-12b/`](gemma-4-12b/model.mjs) | **Second model** since 30 Sep 2026 (pick it in `/model`); the default from 28 to 30 Sep. Live-checked on the M4: clean tool calls, reads 126–128 tok/s, writes 13.2. Not yet graded on the 28 tasks. |
| Qwen3.5 9B (Alibaba Qwen, Unsloth UD-Q5_K_XL MTP build, 6.9 GB) | [`qwen3.5-9b/`](qwen3.5-9b/model.mjs) | **In use, the default** since 30 Sep 2026 (added 29 Sep): with thinking on, 24 of 24 practice tasks in 1 h 53 m against Gemma's 22 in 3 h 49 m. Quick check 4/4 (tool calls, High); reads ~190 tok/s; with its own MTP layer writes 18.1 tok/s over 4 kinds of writing (1.12× without it). Only one model fits in 16 GB at a time. Not yet graded on the 28 tasks. |
| K2 Horizon 7B (MBZUAI IFM, Q5_K_M, 6.5 GB; 9.0B in its file) | [`k2-horizon-7b/`](k2-horizon-7b/model.mjs) | **Third model** since 30 Sep 2026 (pick it in `/model`; `coding setup --model k2` downloads it and builds its engine). Artificial Analysis Intelligence Index 21 (Qwen3.5 9B 11, Gemma 4 12B 14). Text only: a picture asks to hand that one message to a model that can see. Runs only on IFM's llama.cpp (`ENGINES.ifm`, `engineOnly`) until llama.cpp merges it. Its own thinking tags and text tool calls are read by `terminal/src/agent/think-tags.mjs` and `toolCallInText`. All 36 layers keep a cache (76 KB a token), so 32k is its practical ceiling on 16 GB. |
| Bonsai 2 27B (Prism ML, ternary PQ2_0, 7.2 GB) | [`bonsai-2-27b/`](bonsai-2-27b/README.md) | **Retired 28 Sep 2026**, file removed to free the disk; the folder is the recipe to bring it back (import it in `registry.mjs`, `coding setup`). Grade B+ as a coding agent on the M4. |
| Bonsai 2.5 27B (Prism ML, ternary PQ2_0 with its own MTP helper, 7.5 GB) | [`bonsai-2.5-27b/`](bonsai-2.5-27b/model.mjs) | **A pick in `/model` since 14 Dec 2026** (hearth stays the main model; the window's model menu has it under This Mac). Runs only on Prism's llama.cpp of 10 Dec 2026 (`ENGINES.prism25`, built as released, no patch of ours). Measured on the M4 the same day, one chat, 20k: writes 13.8 tokens/s with the helper (10.6 for Ollama's copy of the plain file), reads 53; the helper changed no word of a greedy answer. `coding setup --model bonsai25`. |

Earlier, Ternary Bonsai 8B was used in round 1 and removed on 24 Sep 2026; its
numbers live in the 27B's comparison pages.

## Adding a model

1. Make `models/<name>/model.mjs`, starting from `bonsai-2-27b/model.mjs`: the file, its
   download URL and checksum, its layout (for the memory estimate), sampling, effort levels,
   the server options it needs, and `engine` if it needs one other than the default
   (`ENGINES` in `registry.mjs`). A speed helper is `draft`: a file of its own (Gemma's MTP),
   or `inFile: true` when it is a layer inside the model file (Qwen3.5's MTP build).
   Three more lines feed the hub's Harness tab, which shows every listed model beside the
   others: `by` (who made it), `measured` (its reading and writing speed on this Mac, tokens a
   second) and, when there is one, `watch` (what to look out for, seen in use by hand).
2. Import it in `registry.mjs` and add it to the list.
3. `coding setup` fetches it; `/model` in the terminal lists it, and the hub's Harness and Flow
   tab and the Structure tab's Flow page show it by themselves (`coding hub harness`, `coding hub flow`): its own box in the
   flow's drawings, and its own row wherever the model is used, once it has run the same test
   as the others.
4. Test it the way the 27B was: `node models/evals/bench/run.mjs --model <id>` and
   `node models/evals/bench/words/real.mjs --model <id>`; results land in `models/<name>/results/`.

## The test bench (`evals/`)

Each run starts its own llama-server, runs the terminal's agent headless with the model,
and checks the result. Everything is auto-approved inside throwaway copies; Agentic Coder's
questions get scripted answers (`answers.json` per task).

| Script | What it measures |
|---|---|
| `bench/run.mjs` | The 28 practice tasks (`bench/tasks/`): questions, renames, fixes, features, writing, several files, vague requests, a real-sized project. `--think off\|on\|both`, `--effort`, `--reps`, `--set 28` (the 28 that grade a model; 29, the notes page, is an extra), `--only`, `--model`. Control-C (or the hub's Stop) ends the task under way, skips the rest and records what ran as stopped. |
| `tools/verify-tasks.sh` | Proves every task's check fails on the untouched project and passes with its reference answer. |
| `bench/words/real.mjs` | 28 real requests built around trigger words and blocked commands, in three kinds of folder. `--think on` runs them with thinking (High; 12 minutes a request instead of 6). Stops the same way. |
| `run-tests.mjs` | The tests the Arena and `/test` know by name: the checks it runs as they are (the real requests, the long task, the sorting check, Prompt old vs new, the UI component battle, and, with no model, the unit tests and the repo check), and the sets (Practice 28, Work 28, New 28, My tests, and your tests of one level: Easy, Medium, Hard), which the Arena runs test by test and Terminal runs whole on one model. What each is, the command it starts (thinking off, Low, or on, High), how its progress is counted and how its record line is found. `cleanSettings` keeps only the panel's own rows. |
| `tools/speed.mjs`, `soak.mjs`, `reread.mjs` | Engine settings, long conversations and cold starts, what gets re-read each step. |
| `bench/night/start.sh` | All of the above overnight, with a morning report. |
| `battle/` | The Arena (the hub's Arena tab, `/arena`; the Tests tab and the Battle tab as one since 30 Sep 2026): run a test on one model, or battle Gemma and Qwen with it (a blind vote), one model at a time; a battle stops each side at 10 min, a test on one model at its own time (a test of yours: its level's). `arena.html` is the page (the tests on the left, the result in the middle, this run's panel on the right); `runner.mjs` is its own server (8758) with ONE line for everything started: a test on both models is a battle, on one model a run of it alone, a check is one of `run-tests.mjs`'s, a set goes in as its tests. Every run of a test is kept in `~/.agentic-coder/battle/battles/` (so any two can be put side by side), a check's in `runs/`. `run-one.mjs` runs one test on one model; `run-set.mjs` a whole set from Terminal; `checks.mjs` the pass checks; `store.mjs` the files; `new28/`, `work28/` and the Practice 28 are the sets that come with it. Only the page itself may change anything (its requests carry the runner's address as their origin). |
| `battle/builder.mjs`, `suggest.mjs` | The Test builder (a window over the hub's Arena tab: its Test builder button, + New, or Edit on a test of yours; `coding hub builder`): tests of your own made in full, each with a level. **Easy** is worth 1 point and stops at 5 minutes, **Medium** 2 and 10, **Hard** 3 and 20 (a test can have its own limit; a battle stops every test at 10). `suggest.mjs` reads a pasted list (`Prompt 1 — Title`, then its words) and picks the checks that fit each prompt's own words: what the prompt asks for is ticked, what it makes optional is listed with the reason, and the parts only a person can judge are listed as "by eye". A level starts a test with its checks (Easy the basics, Medium adds the layout check, Hard every part the prompt names); ticks made by hand stay. `checks.mjs` has the checks it adds: a page was made, so many buttons or list items, the bar is drawn, and the layout check (the app's own, measured by `runChecksWith`). `builder.mjs` saves, pastes, duplicates, trashes and restores, exports and imports, and tries a test's page checks on a page with no model (one you hand it, or the last page a run of the test made, kept in `battle/pages/`). A test with its design switch on runs with the design folder and the layout fix, as the app does. `run-set.mjs --set mine --level hard` runs one level; a run of your own tests ends with the points it got. |
| `dev/` | Probes and experiments against a running server (see `dev/experiments/README.md`). |

Only one model fits in memory at a time on a 16 GB Mac, so bench runs wait for each other. Whatever runs in the Arena holds the memory while it runs (`~/.agentic-coder/battle/running.json`): an Agentic Coder window waits, or lets its model go when idle and loads it again after.
