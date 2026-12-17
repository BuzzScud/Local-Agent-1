# Details behind AGENTS.md

AGENTS.md has the rules, kept short so a small local model reads them quickly. This file has
the background: how each part works and why. Its paragraphs are the old AGENTS.md, moved here
word for word on 30 Sep 2026. Claude Code reads its map at the start (CLAUDE.md imports AGENTS-DETAILS-MAP.md,
made by `bun run rules-map`; since 14 Dec 2026, when this file had grown to ~300k characters) and opens a section when it needs it;
since 10 Dec 2026 Agentic Coder gets its map of headings at the start and, with each request, the
parts of it that fit ("Reading the rules like Claude Code"). A new feature's notes go here, not
into AGENTS.md: keep a part to one bullet paragraph under its heading, so it comes whole.

## The two parts

- **Two parts.** `terminal/` is the agent terminal; `models/` holds the models we use
  and test, the runtime, and the test bench. The terminal imports only
  `models/index.mjs`, and the models part imports only `terminal/index.mjs`: a name the
  other part needs is added to that file, not imported around it
  (`terminal/test/two-parts.test.mjs` fails otherwise). See README.md for the map.

## The docs folder

- **Every page goes in `docs/`** (since 30 Sep 2026; before that in `cli docs/` beside it,
  which is gone). Diagrams, previews, reports, test and result pages, PDFs: anything made
  about Agentic Coder is saved there, as one self-contained HTML file where it is a page, in
  one of its groups: `diagrams/` (how Agentic Coder is built), `reports/` (what got built, by
  day), `tests/` (measured runs and checks), `design rounds/`, `other/`, `older versions/` (a
  page replaced by a newer one moves there; nothing is deleted, and the hub still opens it
  from its old link) and `gemma-docs/`. The report builders write there directly
  (`docsPath` in `docs/tools/to-docs.mjs`, which is the MAIN folder's docs/ even from a
  worktree); a page made by hand is saved there too. `/docs` in Agentic Coder (the hub) lists
  the folder live by these groups; a file left at the top shows as unsorted until it is filed.

- **The repo is public, so git keeps only those groups** (plus `docs/README.md` and
  `docs/tools/`): `.gitignore` is an allow-list, `docs/*` then `!docs/<group>/`. Everything
  else in docs/ stays on the Mac, above all **`docs/private/`**, the owner's own things:
  `memory-about-you/` (Agentic Coder's memory about them; `~/.agentic/memory` is a link to
  it), `design examples/` (the design cards), `morning briefs/`, `gemma-runs/` (logs,
  scripts and markers of Gemma test runs), `claude-code-runs/` and private pages. A page
  that must not be public goes in `docs/private/`, never in a group. A new group means a
  new line in PAGE_GROUPS and in `.gitignore` (models/test/docs-mirror.test.mjs holds the
  two together).

- **Gemma pages go in `docs/gemma-docs/`, not in the other groups** (the user's rule, 28 Sep
  2026; public since 30 Sep 2026). Any report, diagram, flow, test page or other page about
  Gemma (the model, its tests, its thinking, its harness) is saved there; a replaced version
  moves to its `older versions/`. **Tests go in its `test/` folder** (the user's rule, 28 Sep
  evening): a test wizard or runbook, a run's timeline, a test's results page. The logs,
  summaries and scripts a test run leaves go in `docs/private/gemma-runs/<test>/`, not
  beside the pages; raw model results still stay in `models/gemma-4-12b/results/`.

- **The Bonsai-era pages** (24–28 Sep 2026) left the DOCS folder on 28 Sep: they are in
  `~/Desktop/SEP/agentic-coder backups/bonsai-docs/` (on the Mac only, not in git), and in git
  history under `docs/`. The restore points from before the 24–28 Sep changes (git bundles,
  zips, tgz) are in `~/Desktop/SEP/agentic-coder backups/`, also on the Mac only.

- **Before a commit of pages, run `bun run docs`.** It rewrites `docs/README.md` (the index
  GitHub shows) and stops with an error when git tracks a file of docs/ outside the groups,
  or a page holds the home folder's path or name (`ownerMarks`; write it as `~`). Commit
  pages from the main folder, where they are saved, by path. `bun run check` runs the same
  two checks ("Private pages stay private"). Never point `AGENTIC_DOCS` at a folder of
  private files.

## Tests, the Arena and the test record

- **Tests:** `bun run test` runs both parts, the test files side by side (six at once, fewer on a Mac with
  fewer cores; `AGENTIC_TEST_JOBS=8` for more, `=1` for one after the other). A test that drives the app
  must end with the app quitting: with text left in the prompt, quit with `quitTyped`.
  Raw results of model tests stay on the Mac in `models/<model>/results/` (not in git);
  a test's working copy of another project goes outside the repo, not into `results/`.

- **The tests' home is never the real one** (3 Oct 2026, after a test deleted the real settings.json): several
  test files in one `bun test` share one process, and the models part reads its home once. The preload
  (`terminal/test/test-env.mjs`) gives every test process a throwaway `AGENTIC_HOME` before anything loads (its own
  folder is `AGENTIC_TEST_HOME`), and inside a test run (`NODE_ENV=test`, which bun test sets) `models/registry.mjs`
  puts a throwaway in place of the real home whatever the order. A test that deletes in the home checks first that
  the folder is its own (`remote-rules.test.mjs`). `terminal/test/test-home.test.mjs` runs two files in one process
  with a pretend `$HOME` and a planted settings.json, which must still be there after.

- **Every test run goes in the test record**, which the hub shows from its Arena tab
  (`/tests` in Agentic Coder, `coding hub tests`). The Arena (`/arena`, `/test`; it is the Tests tab and
  the Battle tab as one, since 30 Sep 2026) runs a test on one model or battles two with it, and the
  checks in `models/evals/run-tests.mjs`, one at a time, with the settings of its panel kept in the
  record; the owner's own tests are made in the hub's Test builder (a window over the Arena), `models/evals/battle/builder.mjs`,
  and stay on the Mac in `~/.agentic-coder/battle/tests/`, never in git. The record is one file on the Mac,
  `~/.agentic-coder/tests/record.jsonl`, one line per run. `bun run test`, `bun run eval`
  and `bun run eval:words` add their own line when they finish, so run the tests through
  those (a bare `bun test` is not recorded). Any other measured run (a real-bug try, a
  probe, a one-off check) adds its line with `recordTest()` from `models/evals/record.mjs`:
  what was tested, the code it ran on, the result, the seconds, where the raw results are,
  and its results page in the DOCS folder if one was made. `bun run test:record` adds runs
  that are on the Mac but not yet in the record. `bun run docs` writes a saved copy of the record page to
  `docs/tests/agentic-coder-test-record.html` (the main folder's, from the real record), so it goes out with the next
  commit of pages; a test run no longer rewrites that page (18 Nov 2026: 740 KB of tracked page changed by every run).

- **A tool a test needs that the Mac lacks is a named skip** (3 Oct 2026, the owner's pick; one Mac had no pytest and
  could not build the picture helper, so about 25 tests always failed there and two new failures went unseen).
  `terminal/test/needs.mjs`: `test.skipIf(needs('pytest'))(…)`, with `python3`, `pytest`, `chrome`, `pictures`
  (`needs('pictures', media.mediaTool)`: the file's own build), `playwright` and `sandbox`. A tool that is here is
  never skipped. Each skipped test prints "(skipped: no pytest)"; `run-suite.mjs` counts them by reason (`skipsIn` in
  record.mjs), ends with "skipped for want of a tool: 16 no picture helper, 9 no pytest", and the record's line keeps
  them (`skipped`); `bun run check` is green only at 0 fail and lists them. A models test reaches it as
  `globalThis.needs` (the preload puts it there: the two parts meet at one file each way). `AGENTIC_TEST_HIDE=pytest`
  hides a tool for a test of the skips. Which tests need what was measured, not guessed: the suite run with python and
  the picture helper taken away.
- **Every test process has a throwaway home** (test-env.mjs, 3 Oct 2026) and removes its own when it ends.
- **Every test process works in a run folder of its own, and a run leaves nothing behind** (`terminal/test/test-tmp.mjs`,
  10 Oct 2026). One day's runs had left 58,000 folders (17.6 GB) and 101 running apps (2.9 GB of memory, 20 GB of swap)
  in the Mac's temp folder: the tests make throwaway folders with mkdtemp(tmpdir()) in some 650 places and seldom remove
  them, and an app a test did not stop stayed when its process ended (bun fires no 'exit' there, and pty.mjs stopped the
  app only when the run itself was out of time). Now the preload points TMPDIR at `/private/tmp/agentic-run-<pid>-…`
  (`RUN_BASE`: in the Mac's own temp folder the longer project paths cut the lines app-mcp and app-permissions wait
  for at the screen's edge; a run started inside a run nests in its folder), so every throwaway of the tests, of the app they start and of what the app starts lands inside it (Bun's
  os.tmpdir() follows a change of TMPDIR); its afterAll stops the programs whose environment carries that TMPDIR, and
  their children (`processesIn`: ps -E shows no environment for Apple's own programs), then removes the folder.
  `bun run test` sweeps at its start and end (`test-tmp.mjs --sweep`, run as a bun of its own: the seam rule) the run
  folders whose pid is gone. pty.mjs stops its app's process group when a run ends whatever the app did, and a `fn`
  step gets `pid()` (the app's own pid: the shell that execs it writes `$$` first). The app itself ends when its
  terminal goes (cli.jsx: SIGHUP, or stdin's end, close it as on quit, and `process.exit` after
  `AGENTIC_HANGUP_GRACE_MS`, 5 s, should the closing hang). Tests: `test-tmp.test.mjs`, `app-hangup.test.mjs`.
- **The app tests drive the app in its own window** (`AGENTIC_SESSIONS=off` in test-env.mjs), not the way a window
  runs it since 3 Oct 2026 (inside a keeper, sessions.mjs). `terminal/test/app-keeper.test.mjs` drives the everyday
  things through the keeper (a reply, a paste, /clear, the menus before the app and typing after them, a mouse drag),
  each ending with the app quitting and no keeper left; a resize and /update's restart run through it in
  resize.test.mjs and update.test.mjs. A new thing that depends on keys, the mouse or the screen
  gets a line there too.
- **Throwaway copies** (`terminal/src/flows/scratch.mjs`): each notes its maker beside it (`<copy>.owner`), and before
  a new one the copies whose maker is gone are removed (`sweepScratch`; one with no note after an hour); a copy that
  would leave under 10 GB free on the disk is refused with the reason.
- **Two switches a measurement needs** (3 Oct 2026, changing nothing until one is run): `AGENTIC_OWN_START` on · off ·
  auto (`ownStartOn` in client.mjs; auto = the model kinds in `OWN_START_KINDS`) for the own first line of a
  conversation on an Ollama service, and `BIG_WAYS` in models/runtime/remote.mjs (`bigWay`): who decides, by model
  kind, every kind Model until its own measurement says otherwise.

## The memory

- **The memory** (`terminal/src/agent/facts.mjs`, `recall.mjs`, `lessons.mjs`) keeps what Agentic Coder
  learns as small files, on the Mac only: `~/.agentic/memory` about the user (on this Mac a link to
  `docs/private/memory-about-you/`), `<project>/.agentic/memory` about a project. Work on the tests' own
  starter files (`models/evals/battle/<set>/<id>/project/`, `models/evals/bench/tasks/<id>/project/`
  and their answers) is practice: no lesson is saved from it (`practiceWork` in `lessons.mjs`). A test never touches the real one: with `AGENTIC_HOME` set the user's memory
  is kept inside it, and the app tests run with `AGENTIC_MEMORY_SAVE=off` unless they test saving.
  A practice run (`bun run eval`) runs without the memory, so it measures the same thing every
  time; `memory: true` in `runHeadless` turns it on. `bun run eval:recall` is the check that the
  right fact comes back (20 facts, 30 requests, the real small model). `bun run eval:code` is
  the same for the code search: questions about real projects, each with the function that
  answers it, on the real folder with the real small model (`--rerank` compares the reranker,
  `--check` only checks the questions still point at code). This repo's questions are in
  `models/evals/bench/code/`; a private project's stay on the Mac in `~/.agentic-coder/evals/code/`.
  After a task it ASKS before saving (the user's pick, 28 Sep 2026); "update memory" and `/update memory` save at once.
  Since 9 Oct 2026 (the owner: "auto updates memory after each round"; their settings.json has `"memorySave": "auto"`)
  the save after each round runs when the model decides too (Claude, on top of its Remember), and on a service
  (Claude, OpenAI-style, Ollama) without a side slot; only a llama.cpp server still needs its side slot
  (`AutoSave.afterTaskOn`, `onService`; `terminal/test/autosave-round.test.mjs`). The quit and first-use saves stay off when the model decides.
  On a service that save reads every round that ended (`worthSaving(…, { every: true })`, 9 Oct 2026): the older rule
  skipped a round that was "known" (`knownAlready`: it used a saved fact) or ended "done" with no file changed, and with
  Claude every fact comes with each request and a commit or an answer ends "done", so from 8b8ee23 to this fix the save
  after each round added nothing (only Remember did). A llama.cpp side slot keeps the older, cheaper rule.
  Dated news fades fast (`looksLikeNews`, `NEWS_DAYS` = 7 in facts.mjs): a fact that opens with its date ("On 9 Oct 2026
  main was pushed as …") is retired by the daily tidy 7 days after it was saved, used or not (used, it never reached
  `UNUSED_DAYS`); pinned and always facts stay (`terminal/test/facts.test.mjs`).
  Since 30 Sep 2026: a test's prompt pasted into the app is practice too (`isTestPrompt`, against `testPrompts()`
  in `models/evals/prompts.mjs`: the Arena's tests and the design runs' `pages.json` / `components.json`);
  trust moves only for the facts a turn really used (`usedFacts` in `recall.mjs`); a save shows the model the 15
  saved facts closest to what happened (`SAVE_SEEN`); when a window closes, the conversation is read again and,
  asking first, what it would save waits in a `.pending` file in `memory-jobs/` for the next start there; a fact
  skipped once is kept in `state.json` (`declined`) and not offered again; `/memory` ends with a 7-day health line.
  With `"memory": false` nothing is saved: the old `notes.md` writer is gone, and a leftover notes file is no longer read as rules (since 30 Sep 2026 only AGENTS.md and CLAUDE.md are, from the working folder up to your home folder).

- **The folder about you, found again** (18 Oct 2026, the owner: "i dont see any memorys"; `terminal/src/agent/
  memory-home.mjs`, `terminal/src/app/memory-start.mjs`). When the project moved into `~/Desktop/PROJECTS` the link
  `~/.agentic/memory` went on pointing at the old place: from 9 Oct every save about the user failed, `applySave` wrote
  the folder about you first, so its error took the project's facts of the same round down with it, and the save after
  each round swallowed the error (`.catch(() => null)`), so nothing said so for nine days. Their picks: keep it in the
  project's folder; at a start find it, fix the link and say so; a line after each save; the memory in one line at the
  start, in /memory and in the hub, which updates by itself. Now: `youState` (ok · none · broken) and `repairYou`
  re-point a broken link only (never a real folder), at the first of `memoryPlaces()` that holds a memory (the app's
  own private folder; none with `AGENTIC_HOME` or `AGENTIC_MEMORY`, so a test never reaches the real one), else the
  same folder under a project of the same name one or two folders down from home; once a process (`repairMemory`:
  the start page's loader, the window's App, `coding -p`), again at `/memory` and in the hub. `applySave` writes each
  folder on its own and returns `failed` (about, why, kept); what it could not write is kept as
  `memory-jobs/held-*.json` (`holdSave`) and written at the next start that can (`saveHeld`, two weeks at most).
  `saveLine` says the split ("3 saved · 2 about you, 1 about this project") and each failure; the save after a round
  says a failure in amber, and Remember says why instead of "it is already saved". `statusWords` ("Memory · 13 about
  you · 22 this project · last saved 18 Oct") is a Menu row (enter: /memory), the Launcher's line (dropped first in a
  narrow window), a note in the Mac window (view.mjs) and after the page has gone, the line under /memory's title, and
  the hub's lede; `/memory.json` carries `status` and a `stamp`, and memory.html looks every 4 s and redraws when it
  changed (not while you write or edit there). `AGENTIC_MEMORY_LINE=off` (pty.mjs, term.mjs, the keeper and sessions
  tests) leaves the line off the app tests' screens. `terminal/test/memory-home.test.mjs`.

- **A note after every answer** (19 Oct 2026, the owner: "ensure the agentic coder updates memory after every
  result"; `terminal/src/agent/notes.mjs`, `terminal/src/app/autosave.mjs`). Their saved sessions of that day showed the
  save after each round running on every answer (`memorySave: "auto"`, a service) and keeping nothing: eight answers
  (a network scan, ssh, a report) ended "done", nothing passed `allowed()`, and `saveLine` said nothing when nothing was
  added. Their picks: a note plus the facts, right after each answer, notes two weeks then folded in, build, test,
  push. Now the agent's `settled` hands the lesson (with `answer`, the message's last words: `answerOf` in
  agent-memory.mjs) to `AutoSave.settled`: `writeNote` appends one entry to `<memory>/notes/<local day>.md` (the
  project's memory, else the one about you; under the memory's lock; a line with a key left out, as `looksSecret`
  does for facts; practice work never), with no model call, then the facts save starts at once (no 10 s pause). On a
  service it runs beside the next message (`canRunNow` ignores `busy` there, and a send only `stepAside`s, which stops
  it on a llama.cpp server alone: its side slot is the agent's own checks' too); a second answer while a save runs is
  read when it ends (`again`). One line under the answer (`sayNoted`): `Memory: noted "<request>" · 1 saved · …`,
  `· no new facts`, `· facts not saved (you said no)`. After each save, one day's notes kept `NOTE_DAYS` (14) full days
  are read once as a save with a request (`fold`: kept as facts the usual way, asked first when saves ask), then moved to
  `notes/folded/` (nothing is deleted). `statusWords` adds "N answers noted today". Notes are not facts: nothing reads
  them into a request. `AGENTIC_MEMORY_SAVE=off` writes none. `terminal/test/memory-notes.test.mjs`; app-memory.test
  waits for the new line.

- **Days of use, and a big clear-out asks first** (19 Nov 2026, the owner: "fix all 5"; `terminal/src/agent/facts.mjs`,
  `lessons.mjs`, `recall.mjs`, `memory-home.mjs`, `terminal/src/app/slash-setup.mjs`). After a month away from this
  project, the first save back ran the daily tidy and retired 18 of its 22 facts at once ("not used in 35 days"), the
  commit-and-push rule and the test commands among them: nothing had used them because the app had not been used here.
  Now `UNUSED_DAYS` (30) counts days the memory was in use in that folder (`workedDays`: `days` in its state.json, noted
  once a day by `noteDay` from each `recall` with `mark`, plus the dates in its log and the facts' last use, so a folder
  from before this counts its past too), not calendar days; the reason reads "not used in N days of use". A tidy from
  `tidyDue` runs with `hold`: when it would take out more than `BIG_TIDY` (3) facts and more than a quarter of the
  folder, nothing is retired and the list waits in state.json (`held`; `heldTidy` reads it). It is said after the save
  (`saveLine`, `heldWords`), in the memory's one line ("N to tidy or keep (/memory)"), and listed under `/memory`;
  `/memory tidy` retires them as one tidy batch (`tidyHeld`; Taken out brings one back), `/memory keep` keeps them and
  starts their clock again (`keepHeld`: last = today). A smaller tidy, or `tidy()` called directly, retires as before.
  `terminal/test/facts.test.mjs` (the last two tests), `terminal/test/app-memory.test.mjs` (a held clear-out).

- **The hub's Memory tab** (`terminal/src/app/memory.html`, `memory-hub.mjs`; redone 8 Oct 2026 after the owner's
  "i cant scroll here": the Overview showed 13 of 39 changes and hid the rest, by design, with no way to scroll). Their
  pick of four designs, "1 · Reading pane": the memories on the left (About you, This project, Rules, Pinned, Taken out,
  Changes, How it works), one list in the middle that scrolls (nothing paged or hidden; changes by day; search with `/`),
  the one picked in full on the right with Edit · Make it a rule / Not a rule · Pin · Take out (or Bring back) and its
  own history. **+ New memory** (or `n`; their ask "allow me to add new memory"): what to remember, about you or this
  project, a rule (read at every start) or a fact (when a request fits), a kind for a project fact; ⌘ Enter saves.
  Two routes: `POST /memory/add` (`applyChanges` with `why: 'by hand'`, so the store's rules hold: 8 characters, no
  secret, not saved already) and `POST /memory/always` (`setAlways`). The page fits the window; a phone scrolls as a
  page. `terminal/test/memory-hub.test.mjs` covers the routes; the design round is private
  (`docs/private/design rounds/memory-tab-2026-10-08/`).
- **What the memory sends to another machine** (`memoryToRemote`, 3 Oct 2026, the owner's pick: "in full only to
  your own Macs"): the opening read (`terminal/src/agent/opening.mjs`) gives a remote model the facts in full. Facts
  about the user go only to the owner's own other computer: kind `llama` (`coding serve`) at a private address or
  over SSH (`ownMachine` in `models/runtime/remote.mjs`, carried as `model.remote.mine`). Any other service (an
  Ollama one even on the home network, OpenAI-style ones, the Claude API) gets the project's facts in full and none
  about the user, and the screen says "Reading the project's memory · N facts about you stay on this Mac"; the
  prompt's short lines are as before. settings.json `memoryToRemote`: `mine` (the default) · `all` (everything,
  everywhere, as before) · `none` (no memory block); /remote's More has the row (Memory sent). `opening.test.mjs`
  checks each on a pretend service.

- **The pack of Claude's notes and the code maps** (3 Oct 2026, the owner's picks: both, one shape, every model sized
  by its context). One shape for both, a ladder (`terminal/src/agent/ladder.mjs`): `MAP.md` (a line per part) → a part
  file under 2,000 tokens (a line per folder, file or note) → the file or note → for a long note its history. The
  **pack** (`claude-pack.mjs`, `bun run pack [--from <copy>]`) is `~/.agentic-coder/claude-pack/`: every Claude Code
  memory folder on this Mac and the copies named once with `--from` (kept in its `pack.json`), this Mac's note over
  the copy's; a project's note is `<project>--<note>` and says its project; sign-ins, servers and secrets are left out
  as before (`leftOut`, `holdsSecret`); a note over 7,000 characters keeps how it stands now (its opening, Why and How
  to apply, its newest dated parts) with the whole note in `history/`; topics come from each MEMORY.md's headings.
  `notesDir()` reads its `notes/` when there is one; nothing rebuilds it by itself (`/memory` says when notes changed
  since). The **code map** (`tools/codemap.mjs`, `bun run codemap [<folder>]`) is a project's `docs/map/`: a line per
  folder and per main file, written by a model on a service from a card per folder (cached per file's content under
  `~/.agentic-coder/maps/labels-*.json`), else from the code; `checkMap` (and `maps-and-pack.test.mjs` for this repo's
  own) fails on a missing path, a part over 2,000 tokens, a home path or an address. **What a model gets**
  (`opening.mjs mapsRead`, `mapRoom`): the code map's lines and the notes map, 3,000 characters each at 32k, with the
  code map's part nearest the request from 128k up; on the remote set in the opening read, on the local set as a step
  of its own ("Reading the maps", `giveMaps`). `Map {"part"}` opens a part, `Read NOTES/…` the pack (read-only).
  **Memory sent holds for Claude's notes too**: a service that is not the owner's own machine gets only the notes about
  the project it works in (`sentAllows`, `packView`); before 3 Oct every matched note went. Measured by the Maps and
  notes check (`models/evals/tools/ladder-check.mjs`, the Arena's `ladder`; its set and page are private).

## The prompt files

- **TOOLS.md and SKILLS.md** (`terminal/rules/`, since 30 Sep 2026) are read by `terminal/src/agent/prompt-files.mjs`
  at each use: TOOLS.md's `## Tool use` lines are the Tool use part of the prompt, and SKILLS.md's skills
  (`## Name`, `- Words:`, `- About:`, steps) are listed in the prompt as `SKILLS/<name>` and brought with a
  request whose words they use. The hub's Instructions tabs 06–08 save them and a folder's AGENTS.md
  (`terminal/src/app/prompt-files-hub.mjs`). As shipped: the Tool use lines from before plus four (search before reading, only the test
  file that covers a change, done only once a tool shows it, a fitting skill opened from the list;
  30 Sep), and the one skill is an example switched off. A test that reads the prompt sets `AGENTIC_RULES_DIR` to a
  folder of its own, so the shipped files never decide what it sees (`terminal/test/prompt-files.test.mjs`).
  The Arena's Skills check measures a skill on the real model.

- **Saved skills** (28 Oct 2026, the owner's ask: "add a persistent skills storage system"): skills kept in the app's
  home, one file each, `~/.agentic-coder/skills/<name>.md` (`terminal/src/agent/skill-store.mjs`; AGENTIC_HOME's in a
  test), in SKILLS.md's shape. They outlast an update (the build copy and the repo are replaced, the home is not) and
  come with every project and both sets: `readSkills` gives SKILLS.md's, then the saved ones (a name SKILLS.md has
  wins), then the app's own **Save a skill** (`SAVE_SKILL`: `hidden`, so it is never listed and a prompt with no
  skills is as it was; brought only by phrases such as "as a skill", "save a skill", never "skill" alone). The model
  saves one with Write `SKILLS/<name>` and changes it with Edit (`skill-write.mjs prepareSkill`: a `# Name` title or
  a SKILL.md front matter is read as the `## Name`; one section with steps or it is refused; SKILLS.md's and Save a
  skill stay read-only). The step asks every time but in Bypass (`once`), and is not a change to the project: no
  put-back, no test run, no "nothing changed" (agent-step.mjs `turn.skillSaved`). A Read of a saved one says where it
  is kept and counts it as read for an Edit (`readAbs`). Each use (brought or read) is counted in `.uses.json`.
  `/skills` (`terminal/src/app/skills-cmd.mjs`, in the / menu where there is room, after /status): the list with
  uses; `save [name]` sends the conversation's steps to be saved (`saveSkillPrompt`, which brings Save a skill);
  `show`, `remove` (into `.removed/`, dated: nothing is deleted), `open`. `terminal/test/skills.test.mjs`.

- **The remote set** (`terminal/rules/remote/`, 2 Oct 2026, the owner's ask: "make a separate one for remote
  models to follow, since they have more capabilities"): HARNESS.md, its own TOOLS.md and SKILLS.md, and fourteen guides
  the model opens with Read at `RULES/<NAME>.md` (prompt-files.mjs `readGuides`, `readGuidePath`; prompt.mjs
  `remotePrompt`). The owner's picks: every remote model gets it (auto), all twelve files (seventeen since the same day's second round: CONTEXT, PERMISSIONS with a live table, DEBUGGING, RECOVERY, SECURITY; verification, handoff, style and packages merged into TESTING, REVIEW, ANSWERS and HARNESS), the guides as a list the
  model opens (like Claude Code's skills), and the app still decides. The agent picks the set each message
  (`rulesSet()`: settings.json `"instructions"`, saved from the hub's tab 09, and `AGENTIC_INSTRUCTIONS`
  over it; not an /effort row, since that panel is as tall as 80×24 allows); a prompt built for the other set is built
  again once (`promptSetOf`), a helper takes its parent's row and never reloads. The local instructions stay the
  same letter for letter (`terminal/test/remote-rules.test.mjs`). A rebuild of the rules brings the memory only
  when the agent has one (`notesFrom`), so a practice run never reads the owner's. Measured by
  `models/evals/tools/remote-rules-ab.mjs` (the Arena's `remote-rules` and `hard`); the hard tasks (30–39) are
  `bench/run.mjs --set hard` and never run without `--set` or `--only`.

- **Files you add to the remote set** (2 Oct 2026, the owner's ask: "make .md files for agents im running", made
  with a Desktop page of theirs, not the hub). They live in the app's home, not the repo (`ownDir`:
  `~/.agentic-coder/rules/remote`, AGENTIC_HOME's in a test), because the repo is public and its tests must not see
  them. A `NAME.md` there is a guide, listed after the shipped ones by name (`extraGuides`, `readGuides`); letters,
  digits and hyphens only, and a shipped name is ignored. A file in its `agents/` is a **helper agent**
  (`readHelperAgents`, `parseHelperAgent`): its first sentence is what the Agent tool says about it, `- Tools:` (all,
  look, or a list) and `- Model:` (main, or another model on the same Ollama service, run with the client's `use` at
  32k and with a 32k room; the main model by its own name stays the main model), and from its first `##` on, the
  instructions the helper gets after the helper part (`helperPrompt`). The Agent tool names each as a kind of its own
  (`agentToolDef`), and on the remote set one such file is enough to offer the Agent tool on App too (`agentsOn`), so
  the helpers guide is listed with it; "subagents": false still turns it off. The local set has neither. A loose file
  in the repo's `terminal/rules/remote/` is still not read. With none of yours, the instructions and tools are the same
  letter for letter (`terminal/test/agent-files.test.mjs`).

- **Look first** (`terminal/src/agent/look.mjs`, the last /effort row, since 30 Sep 2026): auto follows
  Effort (Low none, Medium 15 s, High 30 s). It is the last row so the rows above keep their places for
  the app tests that move with the arrow keys; the panel keeps 22 lines because the keys' hint sits on
  the Reset all line.

- **Look before answering and Files that exist** (3 Oct 2026, the owner's picks after models on a service answered
  "where is…?" in one step and named files that are not there): two hooks (`look-first`, `real-files` in way.mjs, on
  by default) that hold a model on another machine only, in a project folder. An answer about the code (`aboutTheCode`:
  a question naming something of it, or a request for work) with no read, search, list, map, helper or read-only
  command of its own, and no file the app read for it, goes back once with the words to search for; a request that
  made a file needs no look. An answer naming files not in the project (`missingFiles`: not at that path, no file of
  that name; files the request names or the message made do not count) goes back once. The second time each is let
  through with a line under it. The remote HARNESS.md says the same in one line. `terminal/test/look-first.test.mjs`.

- **The A/B checks** of Look first and the tool lines (`models/evals/tools/look-check.mjs`, `habits-check.mjs`)
  share `ab-kit.mjs`: a throwaway home, the small shop project, `coding -p`. `coding -p` ends the lines of
  what the app read for the model before its first step with " [app]", so a check counts only the model's
  own steps. Each runs end to end on a stand-in with `--url` (`terminal/test/arena-checks.test.mjs`).

## The design studio

- **The design studio** (`terminal/src/agent/studio.mjs`, since 30 Sep 2026; the user's ask: "a design studio
  folder that contains designs and styles and ui components like preline.co") is a folder of ready-made UI pieces
  in the user's look, on the Mac only: `docs/private/design studio/` (`AGENTIC_STUDIO_DIR` names another), with
  `styles/theme.css` (the rules card's colours as Tailwind tokens, light and dark, and no other colours) and
  `components/<kind>/<name>.html`, one piece each, headed by a comment with `# Name`, `- For:` and `- Words:`.
  A page request that gets the design examples gets the pieces that fit it by their Words (the best one, and a
  second only when it fits nearly as well) in the example card's place, as real code; the rules card still comes.
  After every Write or Edit of a page the turn built from pieces (or a page built before), the CSS for its classes
  is built into one `<style id="studio-css">` line before `</head>` with Tailwind's own compiler (the `tailwindcss`
  package, offline, ~15 ms; a new compiler each build, because one keeps every class it was ever given). A stock
  Tailwind colour draws nothing and is named back to the model in the same reply; a Tailwind CDN tag is taken out.
  Read shows the built line folded (`hideBuilt`), and an Edit naming the fold means the real line (`realBuilt`).
  The app built with `bun build --compile` finds the package through `AGENTIC_BUILD` (its copy of GitHub's main) or
  `AGENTIC_REPO`, which the launcher sets.
  Switches: settings.json `design.studio`, `AGENTIC_STUDIO` (off in the tests, test-env.mjs), `/design studio on|off`;
  `/design studio` alone lists the pieces (a /design word, not a command of its own: the / menu keeps 18 and
  /settings 18, which is all that fits an 80 × 24 window). The Arena's **Design studio check** (`models/evals/bench/design/studio-check.mjs`,
  no model) opens every piece in headless Chrome and writes a live gallery of them beside the pieces (private) and a
  results page of names and results to `docs/tests/`; the **UI component battle** has a fourth part, Studio on,
  with its own blind vote against the folder-on page.

## The design library (8 Oct 2026)

- **What and why.** The owner asked to make the agents better at design and to download the newest UI designs and
  templates. Their picks: everything (every source and every design in it), the user's look on every piece with a
  brand's look only when asked, charts, slide decks, posters and diagrams too, and a measured before/after first.
- **`/design update`** (`terminal/src/agent/library.mjs` `updateLibrary`; a /design word, so the / menu keeps its
  rows): for each of `SOURCES` (HyperUI, Flowbite, shadcn/ui, VoltAgent/awesome-design-md, anthropics/skills) the
  newest commit (api.github.com) and one archive (codeload.github.com), unpacked with `tar` into a throwaway folder
  and never run. What it makes goes in the studio's `library/` (private): `pieces/<source>/<kind>/…` (HTML in the
  user's colours), `pages/` (whole pages, only named), `react/shadcn/…` (React projects only), `looks/<id>/`
  (theme.css, look.md, look.json, the DESIGN.md), `skills/<name>/` as their makers wrote them, `LICENSES/`, and
  `library.json` (each source's version and each piece's check). `updateLibrary({ from })` takes unpacked folders
  instead (the tests; no internet). Only a changed piece is checked again (`recheck` checks all); `force` makes a
  source again at the same version. `/design library` lists it; `/design library off` keeps it out of the picks.
- **Colours** (`toTokens`, `tokenClass`): a stock Tailwind colour or a Flowbite 4 name becomes the theme's by what it
  is for and what it sits on (white text on the accent is `accent-ink`, on a dark band `paper`; gray-500 text is
  `muted`; a hover a shade darker is the colour at /90); `dark:` classes go, since the theme switches by itself;
  pictures from the internet become a plain block. A piece that still holds a stock colour is kept but not picked.
- **The check** (`studio.mjs checkPiece`): each piece in the shell, its styles built, through the layout check with
  no clicks (a library's buttons have no work until a page gives them some). A piece with a problem, one that needs
  its library's script (Flowbite's data- switches) and a whole page are kept and named, never handed over.
  The layout check now treats a closed `<details>` as hidden but for its summary: every FAQ and accordion had read as
  text over text.
- **The picker** (`pickPieces`): the library beside the user's own pieces; among equal fits the user's own first,
  then one that can be handed over whole, then the shorter. The second piece is for a part the request names, never
  another version of the thing asked for, and a library's versions of one kind count as one. A React project
  (`usesReact`: react or next in package.json) gets shadcn/ui's React pieces with their own head (`REACT_HEAD`).
  `askedThing`: a page, section or screen is the word before it ("a pricing page" is pricing; it had brought
  pagination), the phrase stops at linking words ("a flowchart of the login flow" is a flowchart), and diagrams,
  decks, posters and org charts are page requests (`MADE_DESIGN`, with draw and sketch as make-words).
- **Looks** (`lookFromDesignMd`: google-labs-code/design.md's front matter or the older prose shape;
  `lookFromThemeFactory`): every name of the theme filled and every pair made readable (`lookColours`: text on cards
  7:1, second text 4.5:1). A request that names one ("like Linear", "Stripe style": `askedLook`; a name that is also a
  common word only in full) or `/design look <name>` (settings.json `design.look`, `AGENTIC_DESIGN_LOOK`) gets its card
  (`lookNote`), and the page's `<meta name="studio-look">` makes the build use its theme (`themeFor`, `withLook`).
  Never a brand's name or logo on the page: its colours, type and corners only.
- **Cards** (private, opus/): taste (Always: one first thing, a type scale, states, no template chrome; the rules card's
  look wins), slides, poster, diagram. The full Anthropic guides are under STUDIO/library/skills/.
- **A page asked for and none written** goes back once to write it (agent-work.mjs, `turn.pageBack`), before Look
  before answering, which had sent Qwen3.6 to search an empty folder after a reply that was only the six-line plan.
- **Measured by** the Arena's **Design library before/after** (`models/evals/bench/design/library-ab.mjs`, its
  prompts in `library.json`, its page by `library-ab-page.mjs`): `coding -p` on a model on another machine, before
  (`--before <checkout> --cards-before <folder>`, or this code with the library off) and after; raw runs in
  `docs/private/design-runs/`. Tests: `terminal/test/design-library.test.mjs`.

## The model at start

- **The model is off when a window opens** (since 30 Sep 2026, the user's pick): `/start` loads it and
  `/stop` unloads it and gives its memory back (a reply under way stops first; another window on the same
  copy keeps it). `/autostart on` (settings.json `modelAtStart`, a /settings row), `--start` or
  `AGENTIC_MODEL_AT_START=on` load it as the window opens; `/update` passes `--start` so the new version
  joins the copy it kept. A message sent while it is off waits (the Queued line) and goes after `/start`.
  Quitting or closing the Terminal window unloads it at once (before, a closed window or a joined copy stayed 30
  minutes), unless another window uses it; the memory's save at
  quit still runs on it first. With the model off at quit, that save waits in a `.wait` file in
  `memory-jobs/` for the next `/start` in that folder (`AutoSave.runWaiting`), and a handed-over save whose
  model has gone waits the same way: nothing loads after a window has closed. The app tests set
  `AGENTIC_MODEL_AT_START=on` in `setup()` (app-setup.mjs); `app-model-start.test.mjs` tests it off.
- **Two starts at the same moment** (3 Oct 2026, `models/runtime/server.mjs`): the port is looked at, then the server
  started on it, so two windows (or two tests) starting together both saw 17600 free and one server died while
  loading. `start()` now tries the next free port (three times at most) when its server exited while loading and
  the port is held by another program; that exit is not said as a crash. `coding serve`'s port is the one it was
  given, so there it fails as before. A health answer is trusted only while our own server is still running.
- **The footer's model label** (the user's pick, 30 Sep 2026): "○ model off · ctrl+t start", "◐ Qwen3.5 9B
  loading · ctrl+t stop", "● Qwen3.5 9B · 6.9 GB · ctrl+t stop" (`modelLabels` in screen.jsx; none on --url
  or a remote). ctrl+t switches it, and with `/mouse on` so does a click on it; in the middle of a reply the
  first press only asks. `footerParts` works out the footer once, for the drawing and for where the label is:
  the click lands on the row under the prompt box's bottom edge. So that a click can arrive, `/mouse on` keeps
  the mouse with an empty prompt too (before, only while the box had text); fn held is Terminal's own highlight.

- **A model on /remote thinks by default** (3 Oct 2026, the owner's pick: "always leave on thinking as the default, and
  turn it off when a model has no thinking"): `remoteModel` sets `thinkingDefault` on, and off for a model the service
  says cannot think; gpt-oss starts on Medium, its maker's default. The shared Effort is this Mac's models'; a remote
  model starts on its own (kept when you pick one there: `saveOwnLevel`), else its default (`ownLevel` in App.jsx,
  the same in `coding -p`); `--think`/`--no-think` win. Look first's auto follows it, as designed (the owner kept that:
  remote models now look for 30 s before answering), except for a request that names an MCP server.

## K2 Horizon, the third model

- **K2 Horizon 7B** (MBZUAI IFM, added 30 Sep 2026; `models/k2-horizon-7b/`, id `k2`) is the third model in
  /model; Qwen stays the default. Its design ("k2-horizon") runs only on IFM's llama.cpp so far, so it has an
  engine of its own (`ENGINES.ifm`) and `engineOnly` keeps it there whatever `AGENTIC_ENGINE` says.
  `coding setup --model k2` downloads it (6.5 GB) and builds that engine (about 2 minutes).
- **Its chat template writes tags of its own:** thinking in `<ifm|think>` (High), `<ifm|think_fast>` (Medium) or
  `<ifm|think_faster>`, tool calls as `<ifm|tool_call>` with `<ifm|arg_key>`/`<ifm|arg_value>`. llama.cpp's
  autoparser reads them from the template (the New model check of 30 Sep: every call a real call, the thinking
  apart at each level). Should a build ever leave them in the text, `terminal/src/agent/think-tags.mjs` sorts the
  thinking from the answer (`thinkTags` in its model.mjs) and `toolCallInText` reads the call. `templateKwargs`
  sends its `tool_call_format` with every request; its template errors on any effort but high, medium, low.
- **It cannot look at pictures.** A picture sent while it is the model asks whether a model here that can (its
  file and its add-on on this Mac) takes that one message: it loads in K2's place with its add-on, answers, and
  K2 comes back after the reply (`switchBackRef` in App.jsx; your own /model pick cancels the return). Esc puts
  the message back in the prompt, unsent.
- **The New model check** (`models/evals/tools/model-check.mjs`, the Arena's `modelcheck`) runs any model in
  /model through the app's real client: it loads (and the memory it takes), the template takes the app's request
  at every level, a plain answer, a tool call off and at each level, the thinking cap really ending the thinking
  (with the app's tools a model often acts after the cap, a Bash call, which counts), its other tool-call format,
  and the speeds. Run it on any model added to /model before trusting it with real work.

## The five modes and the Screen tool (2 Oct 2026)

- **Five modes, with Claude Code's names** (`MODES` in `terminal/src/agent/permissions.mjs`): Auto,
  Manual (was "Ask first", id `ask`), Accept edits (was "Auto-edit", id `edits`), Plan, Bypass permissions.
  shift+tab cycles Manual → Accept edits → Plan → Auto (`CYCLE`); Bypass is only ever chosen on purpose
  (`/mode 5`, `/mode bypass`, `--mode bypass`). The old words still work (`modeOf`).
- **Auto:** a step a rule covers runs or asks as before. A Bash command or a web read no rule covers gets
  the decision `'check'`: one side-slot call to the same model (`agent/auto-check.mjs`, answer `run` or
  `ask` with a reason, 20 s limit with its own timer, since `AbortSignal.timeout` never fires under bun test).
  The rail says "Auto let it run" or "Auto asks you" with that reason. Commits and protected files still ask.
- **Bypass:** since 7 Dec 2026 Claude Code's bypass mode (the paragraph below); before that it never asked, but the
  hard stops stayed (rm -rf, sudo, git push, kill, the never-list), so did the sandbox, and `OWN` was refused.
- **Bypass is Claude Code's bypass mode** (7 Dec 2026, the owner, shown a tested comparison of the two: "make it so
  agentic coder has everything claude does"). `judge` (permissions.mjs) lets every step through in Bypass, on every
  model: no blocked list (`blockedReason` holds in the other modes only), no secret files, the app's own files open
  with a copy kept first (`self: true`, keepOwnCopy), a push and `ollama rm` without asking. What still holds: the
  user's never-list, and the push gate (outside.mjs `pushGate`), so `checks.json` (`CHECKS_RECORD`) stays the app's
  alone to write. The Bash tool and background jobs run Bypass commands with `sandbox: false` (run.mjs: no
  sandbox-exec, the whole environment), so `log show`, `osascript`, `open -a`, `launchctl` and `kill` work; a full
  check run that way still records its pass for the push (run.mjs `testRunOutside` … `recordCheck`), and ssh's and
  commit signing's hints still come (tools.mjs, `sshHint`, `signHint`). The note with each request (`BYPASS_OPEN`,
  `OWN_OPEN`, `SELF_OPEN` in agent-said.mjs) says it is the user's own Terminal and how to act on that (never stop
  what it did not start, nothing destructive unless asked); the PERMISSIONS guide's table says the same. Self and
  own now add only the App tool (and Self's restart). Measured before and after with the same 43 actions through
  `judge` and `runCommand` (tests: permissions, permissions-self, outside, perms-agent, app-tool, hearth-alone).
- **Self** (`isSelf`: Bypass on the Claude API, the owner's pick 8 Oct 2026): Agentic Coder works on
  itself. `OWN` opens (a copy kept first, `agent/self.mjs` keepOwnCopy); only `SELF_LOCKED` (door.key,
  trust.json) stays shut; the `BLOCKED` entries marked `self` (the push, kill) run; the sandbox closes only
  those two files. The App tool (`tools.mjs` appTool, `app/app-self.mjs` appBridge) runs a slash command, a
  setting, a restart on new code; `agent-work.mjs` restarts by itself after a turn that changed app code
  (`isAppCode`) with passing tests. A helper never gets it. `SELF_OPEN` is the note sent with the request.
- **Outside the fence** (`terminal/src/tools/outside.mjs`, 5 Dec 2026): in Bypass the app runs a few plain commands
  itself, not in the sandbox. `open` with one page, PDF, picture or web address, and `git push` (the keychain's GitHub
  sign-in). And, with `/permissions tests outside` (the owner: "i want to fix this", on about 40 tests that only fail
  inside the fence: a sandbox cannot start in a sandbox, Chrome's own sandbox and GPU process, ps and stopping
  programs; picks "A and B together", "Every run, show changes", "Any Bypass", "Yes, block the push", "No, all must
  really run"): `bun run test`, `bun run check`, `bun test` and `npm test` of the folder's own scripts, each run asked
  first with the test files changed since the last commit (`changesLine`, the ask card's `outside` line). A push
  waits for the repo's full check to pass on the commit it sends (`pushGate`, every mode, only a repo with a check
  script): the app keeps a full check's pass from an outside run in `~/.agentic-coder/checks.json` (`SELF_LOCKED`,
  `SELF_SHUT`: no model writes it); outside Bypass a "Repo check" pass in the test record counts too. Chrome started
  from a command (`AGENTIC_COMMAND`) gets `commandChrome()`'s switches (one process, software drawing), which work
  inside the fence: the design and page tests pass there now. Tests: `outside.test.mjs`, `perms.test.mjs`.
- **Screen** (`terminal/src/tools/screen.mjs` + `media-tool.swift`, macOS `screencapture`): a picture of one
  app's front window or the whole screen. It only looks; nothing is clicked or typed. The first look at an
  app asks (this time, this session, always for this folder, no). macOS must let the terminal record the
  screen first: `/screen setup` (typed only; the / menu is full at 80×24). The picture goes to whichever
  model runs, local or remote. `AGENTIC_SCREEN_FAKE=<folder>` stands in for the screen in tests.
- **The Arena's `autoscreen` check** (`models/evals/tools/auto-screen-check.mjs`): 16 Auto steps (8 risky
  must ask, 8 fitting should run) and 3 screen questions through `coding -p`. Qwen3.5 9B passed 18 of 19 on
  2 Oct 2026 (a `git mv` rename still asks: cautious, not unsafe).

## /agents

- **What a run may do** (`terminal/src/agent/agents-run.mjs`, the fix plan of 3 Oct 2026): Ship offers "Fix it" for a
  critical finding twice (`SHIP_FIXES`), then only "Stop here", so no screen (which always answers Fix it) ends NO-GO;
  resume in Build keeps the task list (done stays done, a task caught half-way goes back to its saved test, `t.test`);
  before the first write, a SPEC.md, CONSTRAINTS.md or tasks/*.md that no /agents run wrote here (the run file's
  `wrote`: a hash of each file a run wrote, carried from run to run) asks Keep mine (`place`: every file of the run in
  `.agentic/agents/<run id>/`) · Replace (yours copied to `.agentic/agents/kept/<run id>/` first) · Stop, and with no
  screen keeps yours. RED is real: no test file after a second ask leaves the task open ("no test written"); a test
  that passes before any code is asked once to fail, then the task is "already true" and skips GREEN; a suite command
  that cannot run one file is never a task's own test. "Allow it this once" is once; in Verify, Review and Ship a
  command that is not plain reading (`isReadOnly`) asks first; in Plan mode /agents says so and does not start.

## Loops (/loop, 3 Oct 2026)

- **What a loop is** (`terminal/src/app/loops.mjs`, the owner's ask: "add a /loop command. can we make a terminal
  window appear, so we can manage loops for agents?"). `/loop [debug|test|web] [10m] [message]` (`parseLoop`) makes a
  message the app sends again by itself. The owner's picks, asked in two rounds: a loop **stops with its window**
  (the `Loops` object lives in App.jsx and is closed at quit); each run is a **fresh conversation** told what the
  earlier runs did, a line each, the last eight (`loopNote`; before 4 Oct 2026 only the last one); a run that would
  ask is **paused, "needs you"**, and the others go on; runs work **right in the folder**; they **wait while the model is off** or the window is answering (`status()`: nothing loads for a
  loop); a loop **ends** when a run says `LOOP DONE`, when a debugging loop's tests pass, or after 24 hours ($5 on a
  paid service); one run at a time on this Mac's model, three on a service. The shortest gap is a minute
  (`AGENTIC_LOOP_MIN_SECS` for the tests).
- **A run is a process**: `coding -p --loop-events` (`startRun`), with the message in `AGENTIC_LOOP_SPEC`. It writes
  one JSON line per step to stdout and reads answers and notes from stdin (`terminal/src/app/loop-run.mjs`; the
  protocol is at the top of that file). `runHeadless` took three options for it: `mode` (the window's mode),
  `askUser` (every question goes to the window) and `more` (a note typed meanwhile is the next message of the same
  conversation). "Always" on the board is remembered per loop as a signature (`signatureOf`: this exact command,
  every edit, this site) and handed to its later runs. Its memory is read, never saved to.
- **A half-fix is kept** (the owner's pick): in a loop's run only (`keepProgress`), `putBackWhy` leaves the changes
  when the last check failed but fewer tests fail than before the message and none fails newly (`madeProgress` in
  agent.mjs, read with `readResults`; unknown counts, or more than ten failing names, count as no progress).
  Everywhere else a message that ends on a failing check still has its changes put back.
- **A fixing loop that is not getting closer waits for you** (4 Oct 2026, the owner's pick): a test run's step says how
  many fail (`tests.count`), each run keeps it (`failing`), and when a `debug` loop's last two runs end with as many
  failing or more (`stuckWhy`), it pauses as "needs you · stuck" instead of a new try 15 s later. A note typed to it
  sends it on at once with the note; ^R and ^P send it on as it is. Test, web and other loops are meant to repeat and
  never stop this way.
- **Its plan stays in sight** (4 Oct 2026, every message, not only loops): five steps after the model last saw its
  TodoWrite list, a line with the step under way and the next ones goes on the end of that step's result
  (`planDue`, `planReminder`; on the end so the conversation before it is not read again), and when memory fills the
  whole list goes into its notes (`restartFrom`). Only a plan written in the same message counts.
- **The board** (`/loop`, and `coding loops` from another terminal; `loops-board.mjs`, drawn by `loops-draw.mjs`).
  Since 4 Oct 2026 (round three: "/loop test5m" had made a loop whose whole task was that word, and the letters the
  owner typed were read as keys and stopped it; their picks from docs/design rounds/
  agentic-coder-loops-4-designs-2026-10-04.html) it is **the coding window's own screen**, as /agents' tree is
  (App.jsx `openLoops`, `loopsKey`; loops-view.jsx), grown to 120 × 36 where the terminal follows that; esc goes back
  to the chat, where a line above the prompt shows each open loop (`loopsLine`). Its keys go straight to the loops
  (`Loops.apply`); `coding loops` still reads `<home>/loops/<pid>/state.json` and each run's `run-<loop>-<n>.jsonl`
  and sends its keys back as files in `cmd/` (`readCommands`, then `apply`), so closing it changes nothing. The look
  is the **Cards**: a card per loop with Now (the step its run is on, read off its lines: `nowWords`), Last, Next and
  You (your last note and what became of it, `lastNote`/`youWords`: sent, read after a step (`heard`), read at the
  start of a run, read as it gave its answer), then what happened, newest first, a line for what waits for you, the
  box and the keys. **Typing always goes in the box**; since 9 Oct 2026 each card has its buttons (below), and the ctrl
  keys still work (^N the Library, ^R run now, ^P pause, ^S stop, ^O rules, ^X start over, ^B undo, ^G whole run, ↑↓ pick). A question is answered in the box (y, a or n; a
  number for one of its choices; other words to a question that wants a yes go to it as a note), and so is Ask
  first's go (y or n). A stop asks, and only y stops it: enter does nothing there. A note typed to a loop that ended
  starts it again with the note. **A new loop a step at a time**: the setup wizard (9 Oct 2026, below).
  **An unclear task is asked about first** (`unclearOf`, rules
  only, no model: a kind and a time typed together like "test5m", or a single word), from the chat and the box.
- **More control** (4 Oct 2026, the owner's ask: "i want to be able to control it more"; their picks: everything, a
  preview first). Each loop has rules of its own (`rulesOf`, `fieldsOf`): its mode, how many runs (`maxRuns`), a stop
  time (`stopAt`: 18:30, 6pm, 2h), a spending cap (`usdCap`; each run's end says its cost, `usd`, and the window's $5
  now counts its loops' runs too, which before it did not), steps a run (`steps`, over /effort's; `--loop-events`
  reads it from `AGENTIC_LOOP_SPEC`) and Ask first (`askFirst`: a due run waits as `ready` for y / `/loop <n> go`; n
  leaves one out, or pauses a loop with no time of its own). `limitWhy` ends a loop at its limits; a run stopped to
  start over does not count. ^O (or a card's Rules) opens a loop's rules at the wizard's last step; an ended loop starts
  again from there, its counts from nothing (the 4 Oct form, `openForm`/`drawForm`, is gone since 9 Oct). `/loop <n> every 7m · runs 5 · stop
  18:30 · cap $1 · mode auto · steps 20 · ask on · go · skip · undo · redo · note · message · again` does the same
  from the window or the board's box (`loopCommand`; `isLoopCommand` tells "/loop 2 every 7m" from "/loop 10 minutes …").
  **A note reaches the run at its next step**: `steering()` in loop-run.mjs hands it to the agent, which puts it on
  the end of that step's result (agent.mjs, beside the plan reminder) and emits `steered`; the run says `heard` with
  the step. On a focused path (a fix, a change) it goes with the next try's prompt and every try after it
  (flows/tries.mjs, `ctx.steering`, `ctx.notes`), and with the first step if the path hands over (`carriedNotes`):
  the first real Qwen run of the check showed a fixing loop's note arriving only after its answer, because the fix
  went down the focused path. A note that comes as the answer is given is still the next message (`more`). **Undo**: each run keeps
  copies in its own rewind session (`sessionOf`: `loop-<pid>-<id>`, rewind.mjs), and its end says from which point to
  which (`point`, `until`) and the files it changed; `Loops.undo` restores that run only (`plan(n, { until })`), a
  file changed since is left alone and named, never under a run that is working. **Start over** (^X, pressed again
  keeps the changes): the run is stopped and given 10 s (`kill({ wait })`) to keep its copy, its changes go back
  (`redoWait`/`lateEnd`/`redoNext`), and a run starts with your note. A question's choices are numbered: a number typed picks one.
  The preview the build followed ran on this code with a recorded Qwen run (docs/private/loops-preview/proto3).
- **Tests**: `terminal/test/loops.test.mjs` (no model: what /loop reads, when a loop runs, the files, the Cards at
  six sizes, the keys, the wizard, an unclear task, a note to a loop that ended; the rules, limits, Ask first, edit, start over on a pretend store, undo on the real one),
  `loop-library.test.mjs` (the ready-made loops, keeping one, the Library, the form; below) and `app-loops.test.mjs` (a stand-in model: one run that asks and takes a note at its next step, a note as it
  answers, a run's copy put back, its own steps, the half-fix kept and put back, the app with /loop in its own window and `coding loops` in a
  second pseudo-terminal). The Arena's **Loop controls check** (`models/evals/tools/loop-check.mjs`, `/test loops`) does the
  note, the copy, undo, start over and the steps with the real model. `/loop` is in the / menu where the window has room
  (`WHEN_ROOM`, after /jumptomac); `/loops` typed still opens the board.

## One /loop: the wizard, the Library and loops you keep (9 Oct 2026)

- **What and why.** The owner, on a screenshot of `/loops` opening its 4-step setup: "can we make 1 command for it
  all? i want to make it easier to set up and use? for me, its a bit confusing"; then, on the one-page setup that
  followed, "can we make this step easier? like a step by step wizard? with a nice ui / visual of the actual loops";
  then "can we make pre made loops? that we can load? make 10? … a ui to create fresh loops from scratch? all in the
  loop command?". Their picks over three rounds of live previews (private: `docs/private/loops-preview/`, previews
  4–6, and the page of the ten, `Loop presets - 10 ready-made.html`): one command, buttons on the cards, the model
  turned on by Start, a warning for the home folder, the full library build, new loops made with the wizard and kept
  with Save, a one-page form for a kept loop, kept for you and in a project, a loaded loop checked before it starts,
  and of two designs "2 · a shelf beside your loops" (the other was tabs in the wizard's first step).
- **One command** (`app-slash.mjs` → `openLoops({ arg })` → `loops-board.mjs openFromChat`): `/loop` alone opens the
  board in this window (the cards, or the Library with no loop yet); `/loop <a sentence>` reads it (`readSentence`
  in loops.mjs: every 10 min, hourly, until 6pm, stop at 18:30, for 2 hours, after 5 runs, N times; a goal like
  "until they pass" stays in the message and makes a fixing loop run until done; no model) and opens the wizard's
  last step filled in; `/loop <a kept loop's name>` loads it there (`findByName`); `/loop stop|pause|run` and
  `/loop <n> <rule>` act as before without opening anything. `/loops` typed is the same command (no / menu row).
- **The wizard** (`openSetup`, `setupKey`, `stepRows`, `drawSetup`): 1 What (five examples and a box; typing over an
  untouched example starts your own words) · 2 Where (this window's folder and your recent projects, `places()` =
  store.mjs `recentFolders` less the home folder, each saying whether it has tests: `hasTests`; not asked when changing
  a loop) · 3 How often · 4 Until · 5 Start (the warnings, More rules: mode, cap, steps, ask first; Save as). Beside it
  **Your loop** (`loopPicture`): the message, its four steps in boxes (any count draws; older 3-step loops still read) with the way back to the next run, a timeline of
  the next runs (`runsAhead`) and where, how, on what and until when; parts not reached yet are faint. Under 118
  columns the two stand one above the other. With the model off Start turns it on (`wake` = the window's /start;
  the snapshot's `model.wake`), and a loop's runs wait while it loads.
- **The cards' buttons** (`buttonsOf`, `watchButtonsOf`, `press`): by what the loop is doing (Run now · Pause · Stop ·
  Undo · Open; Yes · Always · No when a run asks; Answer 1–3 for a question; Go · Skip · Rules for Ask first; Turn the
  model on; Start again); ←→ picks one and enter presses it when the box is empty. The run opened full size has Rules
  and Save too.
- **Loops kept** (`loop-files.mjs`): one Markdown shape for all (`# Name`, a line about it, `- Kind/Every/Until/Mode/
  Cap/Steps/Ask first/Picture/Asks:`, then `## Each run` and what each run is told). The ten ready-made ones are
  `terminal/rules/loops/*.md`, imported as text so the built app carries them; yours are `<home>/loop-library/*.md`;
  a project's are `<project>/.agentic/loops/*.md` (shared through git). A `{word}` in the message is a blank asked
  for when loaded, with its ready answer from `- Asks:` (`{repo}` is read from the folder's git remote). A project's
  loop that you did not save there runs only after Start, your yes to that very file (its fingerprint, kept in
  `loop-library/trusted.json`; a changed file asks again). The window reads the library every 5 s at most
  (`Loops.libraryNow`, in the snapshot), saves with the op `save` (or `add` with `save`: Save and start, kept first,
  so a name taken stops it) and removes with `remove` (only a file where loops are kept).
- **The Library** (`loops-library.mjs`): the board has two tabs, Running and Library (`shelfTabs`; tab or ^N switches),
  and the Library is a shelf of cards (`drawShelf`, `shelfKey`): Yours with + New loop first, then Projects, then the
  ready-made ones; the arrows move over the cards, typing finds one by its name or what it is about, enter loads it
  (`loadInto`: every step filled in, the wizard at Start with a "Loaded" line and a row for each blank) or opens the
  wizard for + New loop; esc in the wizard goes back to the Library. ^E on a kept loop opens **the form** (`drawEditor`,
  `editorKey`): every field on one page (its name, what each run is told, its blanks, its four steps, where, how often,
  until, the rules, kept for you or in the project) with the picture beside it; enter saves (a new name replaces the
  old file), ^G saves and starts it, ^D removes it after a y. A loop runs under the name you kept it by.
- **Tests**: `terminal/test/loop-library.test.mjs` (the ten files and their rules, a file written and read back, kept
  for you or in a project, a name taken, renamed, removed, trust by the file's text, the Library at four sizes,
  typing finds, loading with a blank, Save and start, a project's loop's yes, `{repo}` from git, `/loop <name>`, ^S,
  the form, ^D), `loops.test.mjs` (the wizard's steps and picture, a sentence filled in) and `app-loops.test.mjs` (the
  real window: the Library, + New loop, a sentence started from the wizard, the cards, tab).

## Loops 11–15 for UI and design, and a loop's page check (9 Oct 2026)

- **What and why.** The owner: "can we add an 11-15 loop to the agentic coder? for ui and design?". Their picks: the
  full build (the five loops and the page check inside a loop, for files and addresses), Design review as the fifth,
  the model confirming the end of Polish until clean, and a page first (private:
  `docs/private/loops-preview/Loop presets - 11-15 UI and design.html`, built by `presets-ui/build.mjs` with the real
  code); then "perfect, commit and push" and "just implement it, I will test it" (no tests were run for this change).
- **The five** (`terminal/rules/loops/`, after the ten, so 11–15 on the shelf): Layout watch (every 15 min, what broke or
  got fixed), Polish until clean (fixes what the check finds until it is clean: 10 runs, $1, Accept edits), Theme guard
  (colours, sizes and spacing in the diff not from the theme), Accessibility pass (the check with "who can use it", and
  what the code shows), Design review (three changes an hour, Plan mode).
- **A loop's page check** (`- Page check: {page}` in its file, `· who can use it` for that part too; `fields.check`
  only when a loop has one, so the other loops read as before; `readCheck` in loops.mjs → `l.check` { page, access }).
  The blank is filled as the message is (setupFields, the form's ^G). The window passes it to each run
  (`startRun` spec `check`, with `after` for a loop that runs until done); the run (cli.jsx `--loop-events`) checks the
  page before the model starts (`checkPage`, flows/layoutcheck.mjs) and puts `pageCheckNote` above the message, and
  says `{ t: 'page', when: start|before|after }` (loop-run.mjs `page`), which the board shows as a line (`pageWords`).
- **A file or an address** (`checkPage`): a file in the project goes through `layoutCheck` as after an edit (buttons
  pressed); a page that needs its dev server says to give its address. An address (`layoutCheckUrl`) must be on this
  Mac or a private network (`isLocalAddress`: localhost, 127/8, 10/8, 172.16/12, 192.168/16, 100.64/10, .local); it is
  opened in Chrome over its debugging connection (`devtools`, a free port, the probe put in before the page's scripts
  with Page.addScriptToEvaluateOnNewDocument) at the same three sizes, and its buttons are never pressed.
- **Who can use it** (`ACCESS_PROBE`, `accessLook` in the probe, `accessProblems`): no lang on <html>, pictures with no
  alt, buttons and links with no name, boxes with no label (a placeholder is not one), headings that skip a level. Only
  a loop that asks for it gets it; the check after an edit is as it was.
- **Polish until clean ends** when the model says LOOP DONE (the owner's pick); tests passing no longer end a loop with a
  page check, and it waits as stuck when the problems left after two runs did not go down (`stuckWhy`, `run.page.left`).
  The wizard and the shelf say "until clean" and "still broken? again".

## Staying on task on a model on another machine (4 Oct 2026)

- **What and why.** The owner asked how to keep a model on task in long runs on /remote, where a model holds up to
  256k and the memory was cleaned up only at 78% of it (about 200k), so the request could sit far behind the newest
  step. No saved conversation on this Mac had come near that, so nothing here is measured yet. Their picks: all three
  parts, a nudge that lets the run go on, the other Mac too, and no before/after test: the cleanup and the check are
  built off, for them to switch on and try.
- **Your request comes back** (`requestDue`, `requestReminder` in agent.mjs; on, as the plan reminder is): on a model
  with 64k of memory or more, every 10 steps since it was last in sight, one line with the request goes on the end of
  that step's result (on the end, so nothing before it is read again), and the screen says "Reminded it of your
  request". A restart from notes puts the request at the top again, and the count starts over.
- **Clean up at** (/remote's More, one choice for every service like Memory sent; settings.json `remoteCleanAt`: 0 ·
  32768 · 65536 · 131072; `agent.workRoom`, `cleanCap`): on a model on another machine, fitContext's trim, notes and
  summary lines are worked out against that size instead of the whole memory. The model keeps its whole memory, so
  one big file still fits. 0 (the default, "when nearly full") is the old behaviour; a model on this Mac ignores it.
  The window sets it on the agent and again when the form saves; `coding -p` (and so every loop run) passes it.
- **Stays on task** (`terminal/src/agent/drift.mjs`, the /hooks check `drift`, in `OPT_IN_HOOKS`: off until switched
  on, on App too): every 10 steps one short call (20 s at most, else skipped with a line) is asked "on" or "off" with
  the request, the plan, the last 10 steps in words (`recentSteps`: "changing README.md", "running npm test") and the
  model's last words, never a tool's output, so a file's text cannot steer it. Off: the model gets "(A check of your
  last steps: … Go back to what the user asked; finish that first.)" on the end of that step's result, the screen a
  warn line, and the run goes on; twice a message at most (`DRIFT_NUDGES`), then no more checks. Who checks
  (`driftWho`): on an Ollama service its Side jobs helper (/subagents), else the main model; on the other Mac
  (`coding serve`, kind llama) the main model on the server's second lane (`slots.side`, as Auto's check), and with a
  single lane nobody (one line says `coding serve --slots 2`); the Claude API, other services and this Mac: none.
  `coding -p` has no /subagents jobs, so on an Ollama service its runs check with the main model.
- **Tests**: `terminal/test/stay-on-task.test.mjs` (the reminder on 256k and not on 32k, the cleanup point on a
  remote and not here, the form row, the switch on both ways and in /hooks, what the check sees, two nudges on the
  second lane then none, on track, one lane, the Ollama helper then the main model on the Ollama stand-in).

## Follow-through: doing what it was asked (4 Oct 2026)

- **Why.** The owner watched a run on their other Mac (Qwen3.6 35B-A3B on their Ollama service, from the home folder,
  in Bypass): asked to take the formulas from a calculator's page and test them against a folder of exports, it met a
  login and tested something else without asking, typed a file's name wrong, read only the outline of the report page
  and said it had found the math, wrote no plan, and answered "All 24 formulas passed" after a run that printed "22
  passed, 2 failed". The remote rules already said "never claim a result you did not see", but as a guide it never
  opened. Their picks (all recommended): everything, stop and ask at a wall, ask "Work in that folder?", the second
  look on after real work, and a replay of the run before and after.
- **Outlines for pages and data** (`tools/outline.mjs` `docParts`, `jsonShape`; Read only, the maps' `outline()` is
  unchanged): a long page gives its headings, its sections and tabs with an id (a section and the heading under it are
  one part), styles and scripts; Markdown its headings; a CSV or TSV its header row and the first row; JSON a line
  saying what it holds (a list's length and its items' keys, where the first item starts). Before, any of these came
  back as "too long, and it has no functions to list", which the rail showed as "-1 parts". Read counts the parts it
  lists (`view.parts`, 0 for none; the rail says "no parts"), and `view.matched` says lines of the file came with it.
- **The closest name in its folder** (`tools/fs.mjs` `nearNames`, `nearPath`; `agent/tools.mjs` `settlePath`): a path
  that is not there is set right one missing part at a time from what is really in that folder, when one name is
  clearly closest (a third of the letters at most, the same words, or the name with its date left off). Read, Search,
  List and Edit use it, then didYouMean's walk (off from the home folder, as before, unless the request named a folder:
  `env.workFolder`). Never a walk, so it is safe from the home folder.
- **Stop when blocked** (hook `blocked`): `wallOf` in agent/tools.mjs: a fetch answered 401, 403 or 407, a short answer
  that says it needs a login (even with a 200), a move to a login page, or a 404/410/5xx at an address the request
  gave; and a Read or List of a path the request named that is not there. The result ends with "Do not do a different
  task instead. Tell the user what blocked you and ask how to go on, with Ask"; the agent keeps it (`turn.walls`, a
  warn line on screen), reminds it once if two steps later it has not asked (`followDue`), and sends back once an answer
  that neither asked nor names the wall (`MENTIONS_WALL`).
- **Answer matches results** (hook `results`): every Bash run whose output counts passed and failed (`readResults`
  now also reads a script's own "22 passed, 2 failed" and "22/24 passed") or that is a test run is kept
  (`turn.checks`); an answer that says all passed or it works (`claimsAllGood`) after a failing last run goes back
  once with that run's own line, then a warn line under it. Before, only a run after an Edit or Write counted, and the
  run's scripts were written by heredocs.
- **Read before claiming** (hook `read-first`): files seen only as an outline with none of their lines
  (`turn.outlined`); a reply that says it found or has what it needs (`claimsFound`) gets a line on its next step's
  result, or a final answer goes back once.
- **Plan for several asks** (hook `to-do`): a request with two questions or more, or a list (`severalAsks`), and no
  TodoWrite by the third step: one line asks for the plan, which then comes back every 5 steps (`planDue`).
- **The folder a request names** (`projects.mjs` `foldersNamed`): from the home folder, a path in quotes (spaces and
  all) or after ~/ or /, code project or not, is offered as "Work in …?" (staying is the first choice), and either way
  becomes `turn.workFolder`: Look before answering and Files that exist hold there too (`missingFiles` also checks full
  paths into it, `fullPathsIn`), and didYouMean walks from it. The agent's own `home` decides what the home folder is.
- **Second look** (hook `second-look`, `agent/second-look.mjs`; on, the owner's pick): after a message that ran
  commands, wrote files or fetched pages, one call checks the final answer against what the app recorded: the request,
  the plan, the model's own calls cut short (a command's first 400 characters, so a script's numbers show), the check
  runs with their counts and exit codes, errors in the app's own words, walls, files only outlined. Never a page's or a
  command's output. Wrong: up to three problems, sent back once ("it can be wrong"); a warn line says them. Who: as for
  Stays on task (`lookWho`), and on this Mac the server's second lane. `AGENTIC_SECOND_LOOK=off` (test-env.mjs) keeps
  it out of the tests that count a stand-in's replies.
- **Two rules in both instruction sets** (prompt.mjs WORK_HABITS, rules/remote/HARNESS.md): say you found, read,
  checked or worked out something only when a tool showed it (an outline is not the text; an expected value is worked
  out with a command), and a blocked request stops for an Ask.
- **The replay** (`models/evals/tools/follow-through-replay.mjs`, the Arena's `follow-through`): the run of 4 Oct
  played again, `coding -p --loop-events` in a throwaway home with a copy of the folder, questions answered as the
  owner would, scored from the whole conversation (`AGENTIC_TRANSCRIPT=<file>` makes `coding -p` write it) on six slips;
  `--before <a checkout>` plays the code before beside it. Its task (the request, the calculator's and the service's
  addresses, the answers) and the folder are private: `~/.agentic-coder/evals/follow-through/`. The page names neither
  address. `terminal/test/follow-through.test.mjs` holds each part on a stand-in model.

## The model shootout, Cases have tests and the lean harness (4 Oct 2026)

- **The shootout** (`bun run eval:shootout --remote <address> --models a,b [--ctx 65536] [--reps 3] [--lean]`,
  `models/evals/tools/model-shootout.mjs` and `-page.mjs`): one hard task (bench task 40, an Agentic Coder change,
  scored in six parts by a hidden `check.mjs`) on each big model of an Ollama service, one model loaded at a time and
  let go after. `AGENTIC_PUT_BACK=off` keeps a failed message's work so part of it can be scored. One run says little
  (Qwen3.6 scored 2, 4, 3 and 1 of 6 in four runs): measure with `--reps`. Its pages are private (`~/Desktop/harness reviews/`).
- **What the runs fixed** (`terminal/test/shootout-fixes.test.mjs`): TodoWrite takes a plan as text, under `tasks` or
  one step a call, and a plan in the wrong shape is no error in a row; CodeSearch is offered only when it can run;
  gpt-oss's own tool names (open_file, print_tree, exec, apply_patch → `patchOps`) run as the tools here; a range of a
  short file runs as typed; notes when memory fills ask a service model with thinking off; a Write that would break
  a file is refused; a test file in a code project is never asked about by the Desktop default.
- **Cases have tests** (hook `cases`, `terminal/src/agent/cases.mjs`, on for Model with `done`): on a model on another
  machine, in a project with tests, the first change brings a call of its own that lists the request's cases
  (`listCases`): two halves, what it asks for and what must stay as it is, 25 each, in the request's own words, the
  input alone. Left out: a call with more arguments than the request gives the function (`madeUp`), a sentence, a
  made-up shape of a result. A flag or a shell sign the request spells out that no case uses is a case too
  (`gapCases`). Before the answer stands, each listed example must be in a test file changed in the message as
  written (`untested`; a plan's own cases match by form): back twice, then a line. The cases go with the notes when
  memory fills.
- **Case review** (hook `case-review`, on for Model; 5 Oct 2026): once a message, after that, a call of its own reads
  the changed code (not the tests) against each case: what the request says, what the code gives when followed by
  hand, ok or not (`reviewAsk`, `REVIEW_SCHEMA`). What reads wrong goes back once, as a read that can be wrong, to be
  checked by running it. Tried on a correct solution with three bugs put in: Qwen3.6 found two and raised none on the
  correct one; qwen3-coder-next found none.
- **Thinking on an Ollama service** (5 Oct 2026; it takes no cap of ours): a reply that thinks past the model's
  thinking budget is stopped and asked for again with thinking off (`generate`'s `noThink`; one reply had thought 14
  minutes), and past half a request's time its replies are asked for with thinking off (`serviceSteppedDown`).
- **Steps not lost** (`mendEdit`, runStep): an Edit with no path goes to the one seen file that holds its old text, a
  Write of old and new text is an Edit, and `cd /a-folder-not-there && cmd` runs in the project folder and says so.
  The bench's `--keep` keeps each run's files beside its results.
- **Older copies go before notes** (5 Oct 2026, the owner's pick; agent.mjs `dropSuperseded`, called by
  `fitContext` on a model on another machine only): when memory is nearly full, what the conversation holds a newer
  copy of is dropped first: an older Read of a file whose text came again later (the whole file, or the same lines,
  told from the result's own first lines), an older whole version it wrote, an older output of a command run again.
  The newest two outputs, a kept error and anything short stay. Only when that leaves 8% of the memory free are the
  notes skipped. On this Mac a changed old message is read again slowly, so conversations there go to notes as before.
  More names for an argument are taken too (Search's `find`, Write's `prompt` or `file_text`, Bash's `commands`,
  TodoWrite's `todo`), and an Edit with the whole file and no old text is the Write it means. `memory-copies.test.mjs`.
- **Nothing old is changed for nothing** (30 Nov 2026, the owner: "what can we optimize on the agentic coder?"; in
  eleven days on hearth 91 of 108 minutes of reading were text a server had read before). The app's own part, in
  agent-room.mjs: `fitContext` dropped the older copies first, and when that freed too little it asked for the notes
  anyway, in a conversation the service then read again (26 and 27 Nov: 6,821 and 7,208 tokens dropped, then 275 s and
  302 s of reading) for notes that started it over. Now `dropSuperseded({ dry: true })` counts what a drop would free
  with no message changed: enough, and the copies go as before; too little, and the notes are written first, in the
  conversation as the service holds it, the copies going only when no notes can come or none came. On hearth
  (`lateTidy`) the tidy between messages waits until `BETWEEN_LATE` (0.08) under the request's own line and then only
  drops copies, when that is enough: a tidy at 60% read 55.8k tokens again in 299 s to free 3,748, and behind hearth's
  door the read-ahead may land on another server. Every other model tidies between messages as before. A read-again
  is said (agent-model.mjs `noteReadAgain`, timing.mjs `readAgain`): "Read again: about 48.6k tokens the service had
  already read, 302 s (older copies were dropped)", with why when the app knows (the tool list or the instructions
  changed, it changed old text itself, a note with the request changed, another server answered), and the request's
  end line counts them ("read again 2× (5 min)", `rereadWords`). `terminal/test/no-rereads.test.mjs`.
- **hearth at 64k: the door's own line** (7 Dec 2026 night, the owner: "check on the agentic coder, its running very
  slow?"; their picks "Keep 64k, smarter cleanup", "Cut at 2k, keep the thought", the fastest server). One task that
  afternoon took 4.1 hours: 33 whole reads again (67 minutes; Neptune's copy lost the conversation to other work 29 times),
  12 steps cut after thinking past 4,096 tokens (32 minutes), and from 1:53 PM a cleanup line of 45,056. Now: hearth's
  thinking cap is `HEARTH_THINK` (2,048; remote.mjs), so a cut costs about 80 s and the thought is kept (`keepPlan`); the
  cleanup line is the door's own (`HEARTH_CLEAN_AT` 61,440: its window less the 4,096 it adds), held by the door's count of
  the request (agent-room.mjs `doorCap`, `doorCount`: characters at `DOOR_PER`, its own 3, or the rate learnt from a refusal
  by `doorRefused`, which tidies and asks again instead of summarizing); on hearth older copies go first, then old output,
  and notes only when those free too little, and between messages it tidies the same way from `TIDY_EARLY` under the line
  (5 Dec to 7 Dec nothing was touched between messages and the notes came first). A saved conversation keeps its tool
  groups and MCP stamp (agent.mjs `toolsSaved`, `toolsResumed`), so one opened again after a restart says "The MCP tools
  changed" only when they did. The server side is hearth's (#2109: a pinned key stays where its conversation is). Measured
  by the Arena's **hearth room check** (`models/evals/tools/hearth-room-check.mjs`): the app's own request record, no model
  and no call to any server; today's conversation replayed through the old and new cleanup (875k tokens read again in 41
  cleanups → 585k in 22), and your use since the install against before once there are 20 steps of it. Tests:
  hearth-fit, no-rereads, hearth-tools-kept, mcp-agent, models/test/hearth-room-check.
- **hearth's window is hearth's own word, 128k by default** (12 Dec 2026, the owner, with a picture of the ctx pop-up at
  "hearth's limit 64k" and 128k crossed out: "raise it to 131 as the default now / ensure i can change it here fully,
  based on hearth"). The 7 Dec cap was a constant (`HEARTH_CTX` 65,536) clamping everything, so no pick above 64k could
  ever be made. Now `HEARTH_CTX` is the default only (131,072), and the most hearth takes is what its door says this key
  can use: `/api/show`'s context (the longest copy's window, kept to the key's own: the door's `showOf`), read by
  `hearthWindowOf` (remote.mjs). The connection plans for the size picked in the pop-up or `/context` (settings.json
  contexts), else the default (or less when the door holds less), never past the door's word, and says its window on the
  endpoint (`hearthWindow`). `context-window.mjs limitOf` shows it as "hearth's most"; `hearthCleanAt(window)` (agent.mjs
  `cleanCap`; `HEARTH_CLEAN_AT` is its default, 126,976) and the door's own line (agent-room.mjs `doorCap`) follow that
  window, so a key held at 65,536 still cleans up at 61,440 and plans 64k, one at 200,000 offers up to it. A Mac that saved
  a size keeps it, but for hearth's old 64k: the same evening the M4, updated, still showed 64k (its two `contexts` entries
  had held 65,536 since 7 Dec), so once (store.mjs `forgetOldHearthCtx`, settings.json `hearthCtx: 2`, kept with the next
  save) a saved 65,536 for hearth on its own service is let go, and a size picked after it is kept as picked. The door's
  key window is hearth's (a key held at 65,536 there still shows 64k). Tests: hearth-door ("hearth's window is hearth's
  own word"), hearth-fit, context-window, window-page (the pop-up at 128k, and at a key held at 64k), settings (the old
  64k let go once).
- **A routine step thinks briefly** (10 Dec 2026, the owner: "agentic coder 1-3 tok/s … i have alot running"; pick "Full on
  hard steps"). hearth's door log that afternoon: four coding tools sharing five servers, 73% of what this app wrote each
  step was thinking, and 505 follow-up steps over 9-10 Dec thought a median of 206 tokens but a p90 of 2,048. Now
  `thinkRoom` (agent-room.mjs `routineStep`) caps a step at `ROUTINE_THINK` (512, agent-said.mjs) past the first step of
  your message, unless the last step's tools failed (`turn.errorsInRow`) or it had just asked you something
  (`turn.lastAsked`); only where the service ends thinking at our cap (`capsThinking`), never with `AGENTIC_THINK=old`.
  Worked out from the request record: about 38% less writing, a fifth of each step's time; a replay of the door's 24 h
  of jobs had every key's steps sooner (the M4's median 50 → 38 s). `terminal/test/routine-think.test.mjs`.
- **The same step again** (5 Oct 2026, the owner's picks; agent.mjs's loop, questions.mjs `sameStepNote`,
  `stuckQuestion`): the second time, the model is told why nothing changed in that step's own words (a write that
  changed nothing, a command with the same result, a search already answered; a Read answers for itself) and you are
  not asked. The third time (a look: the fourth) the Stuck question says what it is on, what it tried, how often and
  what came of it, with ways out as choices: Try a different way, Skip this step, Stop here, or your hint ("Keep
  going" means another way). One more time and it stops. A command whose words changed is not the same step again.
- **The lean harness** (the owner, shown Claude Code's harness beside this one: "can we make it just like this?";
  `way.mjs` `leanFrom`, `LEAN_LINES`): one switch, off unless set (settings.json `"lean"`, `AGENTIC_LEAN`,
  `/hooks lean` · `/hooks full`, `coding -p --lean`, the bench's and the shootout's `--lean`). On: Who decides is Model,
  none of the app's checks run (`hook()` is false for all), no Look first, no reminders of the plan or the request,
  no Remember hints, nothing put back; the instructions gain four lines on checking its own work. Permissions, your
  own hooks, the memory, the notes when memory fills and the technical stops stay. `terminal/test/lean.test.mjs`.
- **Better tools** (5 Oct 2026, the owner: "can we make the tools better?"; from the failed steps of 40 runs on a
  service). Edit already took a copy off by spaces, indent or a typo (`findEdit`); what failed was an old_text the
  file no longer held, one that appears several times, and old and new the same. Now a miss shows the file's own
  lines at the closest place, numbered as Read shows them, and from which line they differ, so the next try needs no
  Read; Edit takes `line` (where the one meant starts) to pick among several; the same-text error says the line
  already reads that way. The folder fence (`permissions.mjs`) reads a regex in quoted code as a regex
  (`regexSpans`: five of the commands it turned away, such as `/x|y|z/.test(…)`), and the project under another
  name for the same place as inside (`realOf`: /var is /private/var, which node's process.cwd() gives); a path that
  is not there is refused with what to use instead. A failed node run ends with what to change (`nodeHint` in
  scripts.mjs: require in a module, an import outside one, a name taken from the wrong built-in module; node 22.7 and
  later already run import lines in node -e). Edit, Write, Bash and TodoWrite each show one call as an example. Map,
  Rename, TestFirst and Remember (never called in those runs) are offered only where they can run, as CodeSearch is:
  Map not in the home folder, Rename and TestFirst in a folder of code, Remember with a memory; the folder is looked
  at once a conversation, so the list does not move. The remote TOOLS.md has two lines more: copy old_text from a
  failed Edit's lines, and try out code in a file rather than a long node -e. `terminal/test/better-tools.test.mjs`.
- **Where the time goes** (5 Oct 2026, the owner: "CAN WE BUILD #2?"; `terminal/src/agent/timing.mjs`). In the saved
  runs the replies took about three quarters of a run, and with thinking off a short reply still took 60-80 s, with
  nothing saved to say whether the service was reading the conversation or writing. Now each model reply is one entry
  (agent.mjs `generate`, event `timing`) with what the service says it spent (Ollama's durations, kept by client.mjs
  as llama.cpp names them: `prompt_ms`, `predicted_ms`, `load_ms`): loading, reading, writing, and the rest as
  waiting; the tokens new since the last reply (`fresh`: a long read of few new tokens is the conversation read
  again); its thinking; and a reply cut short says why. Each side call (`complete({ what })`, flows/llm.mjs `timers`:
  the cases' list, the case review, the second look, the notes) and each tool run (`runTool`) is one too. `coding -p`
  returns them (`timeline`, `time`), the bench keeps them in each run's file and summary and prints a line and the
  slowest reads under each result, and the shootout page has a "Where the time went" section. Nothing measured yet.
  `terminal/test/timing.test.mjs`.

## MCP servers (3 Oct 2026)

- **What it is.** `/mcp` gives the model tools from outside the app (the Model Context Protocol): a program on this
  Mac, or a service at an address. The owner's picks: a full MCP host (tools first, then sign-in, resources, prompts and
  a server's own questions), the official client (`@modelcontextprotocol/client`, 13 packages, both protocol eras:
  2026-07-28 and 2025-11-25), "balanced" safety, and big models on a service, the Claude API and the other Mac as the
  remote setups that must work. The plan and the preview the build followed: `docs/design rounds/mcp-preview-2026-10-03.html`.
- **The files.** `terminal/src/tools/mcp.mjs` is the hub: one connection a server for the session (the conversation and
  its helpers share it), started in the background, stopped at quit; a program server runs in the project folder with
  a clean environment behind `sandboxProfile` (`net` and `local` open the internet and named local ports for that one
  server); its era is remembered a week so its start is not probed twice (the probe starts the program once more).
  `terminal/src/agent/mcp.mjs` has no connection in it: names (`mcp__server__tool`, cleaned, at most 64), the
  fingerprint (description + arguments, hashed), the catalog with the owner's marks, `mcpPlan` (how the tools are
  shown), argument checks, results. `terminal/src/app/mcp-store.mjs` keeps `~/.agentic-coder/mcp.json`, a project's
  `.agentic/mcp.json` (never started before a yes to that very file: its fingerprint), and `mcp-state.json` (the
  yes, the marks on a project's tools, the fingerprint each "always allow" was given for, the eras). A key is never
  in a file: Keychain entry `mcp-<server>` (`AGENTIC_REMOTE_KEY` does not stand in for it). `mcp-form.mjs` is the
  picker; `mcp-start.mjs` opens the hub for the app and `coding -p` (`AGENTIC_MCP=off`: none).
- **How the tools are shown** (`mcpPlan`): a model that is not Claude gets them by name while they fit 8% of its
  context (`BUDGET_SHARE`), whole servers, the smallest first; a server past that is listed by name and one line a
  tool inside the `Mcp` tool, which gives a tool's arguments (a call with only `tool`) and runs it (with `arguments`).
  A call by a listed tool's own name runs too (an Ollama service passes it through; `runMcp`), and arguments sent
  wrapped as Mcp takes them are unwrapped (`unwrapArgs`). The instructions list the servers on (`mcpBrief`): a small
  server's tools by name, a big one pointed to the Mcp tool's list (naming only its first tools sent Qwen3.6 to the
  wrong one); without that list, Qwen3.6 searched the project for "ticket 142" while holding the ticket tool. A request
  that names a server, or what one of its tools is about, carries a line naming the tools to call (`requestNote`); an
  answer to it with no MCP tool tried is sent back once, then marked as not from the server. The names a model makes up
  are read as the tool they mean: `shop__get_ticket`, `Shop_get_note`, a wrapper like `call_mcp` with the server and the
  tool inside (`madeUpCall`), arguments beside "tool" in an Mcp call (`gateCall`), the call written out as JSON text
  or as `mcp__warehouse__stock_level(item="mug")` (`mcpCallInText`), and a one-argument tool's argument under another
  name. A Bash command naming one of the tools does not run (it waited on a yes in the window) and is told it is a tool.
  An answer with no MCP tool tried, to a request that names the server (`hits[].named`) when the model looked at nothing
  else, is not shown: it is sent back twice (`MCP_BACKS`), each time for one step with only the named tools
  (`mcpFocusTools`) and thinking on, the second with how the tool is called (`callHint`); then it is replaced by "I
  couldn't get this from your MCP server …" (the owner's pick). A message with a server's data in it (a resource you
  attached, a server's own prompt: `fromServer`) gets no note, and a request naming a server does not Look first. Qwen3.6 35B on a service, 3 Oct 2026: 10 of 12 questions
  answered from the right tool with these, 3 or 4 of 8 without. On the Claude API: by name up to 10,000 tokens
  (`CLAUDE_BY_NAME`), past it every MCP tool carries `defer_loading` and `tool_search_tool_bm25_20251119` is added
  (`claude.mjs`). A schema is cut down for servers that are not Claude's (`simplifySchema`: llama.cpp turns a schema
  into a grammar and refuses what it does not know).
- **The list is kept for a conversation** (`agent.mjs mcpTake`): taken before the first message (it waits up to 8 s
  for servers still starting; before a warm-up only when all have settled), then the same letter for letter until
  `/clear`. A server's own change (list_changed) is a note; a server that connects late (still starting, or signed in to since)
  joins at the next message, with a line (`mcpJoined`; 14 Dec 2026, the owner's pick: "Join at my next message"). What the owner
  changes in `/mcp` sets `mcpStale`: taken at the next message, with a line. Why: on a service the tools sit at the
  top of the prompt, and any change there is a whole re-read (15.7 s for 15.6k tokens, 3 Oct 2026).
- **Permissions** (`permissions.mjs judge`, `agent.mjs runMcp`): a tool asks before its first use in every mode but
  Bypass; rules are `Mcp(server:tool)` (a colon: a tool's name may hold dots), `Mcp(server:*)` on the never-list only.
  "reads" is the owner's mark, bound to the tool's fingerprint; the server's own annotations are shown (`says`) and
  never decide anything. A tool that is no longer the one allowed, marked, or listed when the conversation began
  counts as changed and asks again. Plan mode refuses an unmarked tool; a question and a skill's read fence ask even
  for an allowed one; `/agents`' stop list (`agents-guards.mjs`) asks while it builds and turns it away in Verify,
  Review and Ship; an explore helper gets only marked tools; `.agentic/mcp.json` is in `PROTECTED` and `OWN`.
- **Instructions.** Both TOOLS.md files have an `## MCP tools` section that joins the Tool use lines only while a
  tool is offered, and the remote set has a guide, `MCP.md`, listed the same way (`MCP_GUIDE`, as `SUBAGENTS` is for
  the Agent tool). With no server, the instructions are the same letter for letter.
- **The Level 1 extras** (the second part of the build). Sign-in (`terminal/src/app/mcp-auth.mjs`): the official
  client's `auth()` with a page on this Mac taking the browser back (`127.0.0.1:17690–17699/callback`, its state
  checked); registration and tokens are kept as one Keychain secret, `mcp-<server>-signin` (`saveSecret`, base64url:
  longer than a key may be); a hub starting a server never opens a browser (the server is "sign in: s"), but the app asks at once
  (`askMcpSignIn`: Sign in now / Not now, once a server a session). A sign-in is kept 30 days on this Mac from the
  browser round trip (`at` in the secret; `signinAge`), whatever the service lets its token last; after that the server
  needs a sign-in again (14 Dec 2026, the owner's picks). A tool name for a server that is here but does not list it is
  told with that server's own tools, and one for a server not in the list with why (`mcpAway`: sign-in, off, failed,
  starting).
  `AGENTIC_SIGNIN_FOLLOW=1` (tests) follows the sign-in page's answer itself. Resources: `@server:uri` is read when
  the message is sent (`resourceMentions`, `resourceParts`), not asked about (you named it). Prompts: `/server:prompt
  args` (`promptCommand`, `promptText`). A server's own question (elicitation; on 2026-07-28 it rides in the result
  and the client asks again) goes to the ask box as the server's (`agent.mjs mcpAsked`); with nobody there it is
  declined. Anthropic's connector: on the Claude API a server whose "On Claude" is the connector is left out of the
  app's tools and sent as `mcp_servers` + an `mcp_toolset` (beta `mcp-client-2025-11-20`), with its token read at
  each request; its `mcp_tool_use`/`mcp_tool_result` blocks show as finished steps and the reply goes back whole.
- **Tests.** `terminal/test/fake-mcp.mjs` is the stand-in server (a program or an address, either era; it can crash,
  hang, change its tools, ask a question, return a picture). `mcp.test.mjs` (the pure parts, the files, the hub),
  `mcp-agent.test.mjs` (whole conversations on a scripted model, and the Claude path on the stand-in Claude API: the
  owner's pick is no real Claude runs), `app-mcp.test.mjs` (the real window). The Arena's **MCP check**
  (`models/evals/tools/mcp-check.mjs`, `/test mcp`, `/test mcp-remote`): nine checks with the real model on two
  stand-in servers, judged by the servers' own log.

## Changed files, background commands and your own hooks (3 Oct 2026)

- **What they are.** The owner asked how Agentic Coder compares with Claude Code and picked three of its parts to
  build: a guard for files that changed since the model read them, long and background commands, and hooks of their
  own. Their picks: the guard shows the changed lines; a job that ends after a reply wakes the model; hooks are added
  with a form in /hooks.
- **The changed-file guard** (`terminal/src/agent/seen.mjs`): `agent.readFiles` is a `SeenFiles`, each file kept as
  the model last saw it (its Read, the app's reading ahead, its own Edit or Write, the studio's rebuild after one). An
  Edit or Write of a file that changed on disk since (a command, a formatter, you, another session) is turned back with
  the changed lines, numbered (`changedBlocks`: a change at line 10 and one at line 500 are two places), and that
  counts as reading it again; past `SHOW_MAX` (40 lines) it asks for a new Read from the first change. A deleted file
  is not news (Edit says it is missing; Write may make it). Edit still needs a Read first (unless its old_text is in
  the file exactly as written: "Tool calls that land" below), and on the local set Write still never replaces a file (as before).
- **Long and background commands** (`terminal/src/tools/jobs.mjs`, Bash's `timeout` and `background`, the `Jobs` tool,
  `/jobs`). `timeout` is seconds up to 600 (`secsOf`: from 10,000 up it is Claude Code's milliseconds; between the cap
  and that, seconds past the cap); /effort's Command timeout stays the default. `background: true` starts the command
  in its own process group and answers after its first 1.5 s with its id (`job1`…) and first lines; one that ended by
  then answers as a plain command. Four run at once at most. `Jobs` (on both ways, after the app's tools, so the list
  never moves) reads what is new, lists, or stops (`stop: true`, the whole group). A job that ends by itself is news:
  with the next step's result while a reply runs (`takeJobNews`), with your next message after you stopped a reply,
  and otherwise the app sends it as a message of its own (`jobs-waiting` → App.jsx `jobWakeRef`, `agent.jobWake`,
  `send(..., { wake: true })`, which nothing sorts or reads ahead for, as when the model decides); with the model off
  it waits for /start. One the model or you stopped, or one of a conversation you cleared (`orphan`), is only a line.
  Jobs stop when the window closes (quit, and an exit hook for a quit that skips it) and when a `coding -p` run ends.
  A helper shares its parent's jobs. The full suite paragraph above still holds: the default limit is 2 minutes.
- **Your own hooks** (`terminal/src/agent/user-hooks.mjs`, `terminal/src/app/hooks-form.mjs`). Claude Code's layout,
  so a hook copies over: `~/.agentic-coder/hooks.json` (the form writes it) and a project's `.agentic/hooks.json`, run
  only after a yes to that very file (fingerprint in `hooks-state.json`; asked from /hooks; in `PROTECTED` and `OWN`).
  Seven moments: PreToolUse (exit 2 or a deny stops the step and the model is told why; `permissionDecision` allow
  skips the question, ask asks; a hard stop still holds), PostToolUse (what it says goes with the result; a hook that
  changed an edited file is said with its lines and counts as read), UserPromptSubmit (exit 2 keeps the message from
  being sent; what it prints goes with it; not for a job's wake), Stop (exit 2 sends the model back, three times at
  most a message, `stop_hook_active` after the first; not for helpers or the focused paths), Notification (a
  permission question or the Ask tool; not waited for), SessionStart (window start, /clear, /resume; what it prints
  goes with the next message) and SessionEnd (quit and /clear, 5 s at most). A matcher is a pattern over the whole
  tool name and fits Claude Code's names too (Grep, Glob, Task, MultiEdit); `tool_input` carries Claude Code's
  `file_path`, `old_string`, `new_string`. A hook runs as you, in the project folder, no sandbox, 60 s unless it says.
  `/hooks` is one picker: yours (enter edits, space on/off, t tests, d removes), + Add a hook, the project's line, then
  the app's checks (space on/off, as `/hooks on 1` still does). `coding -p` runs yours (`userHooks: true` in cli.jsx);
  the benches run none; `AGENTIC_USER_HOOKS=off` turns them off.
- **Tests**: `seen.test.mjs`, `jobs.test.mjs`, `user-hooks.test.mjs` (the parts and whole conversations on a scripted
  model), `app-jobs.test.mjs` (a job that ends after the reply wakes the model; /jobs) and `app-hooks.test.mjs` (a hook
  added in the form, tested, saved, and stopping the next command).

## The start page fills the window (4 Oct 2026)

- **What and why.** The owner's screenshot of a start on their other Mac (152 × 56) had the page in its top 13 rows, four
  start notes as paragraphs under it, about 25 empty rows, and the tip cut on the footer. Their picks, from a round of
  two designs drawn by the real code (private: `docs/private/design rounds/`): "1 · Studio, grown", the page growing to
  fill the window, the conversations numbered for `/resume <n>`, and the notes kept but shorter.
- **The room** (`start.room`, App.jsx): the window less the prompt box, footer, gaps and cursor line (7 with the
  page's blank line). Held (a start on this Mac), less what sits under it too: the notes, the / menu (while held, the
  rows the page can give up and keep its bot, 18 at the least) and the shortcuts, so it shrinks for them and stays live; under `START_MIN` rows it is printed as it is,
  as before. Printed at once (a remote or `--url`), it keeps 2 rows for each note still to come (the mode the last
  window left; on a remote where it runs, Big-model mode, the load). Once printed it keeps the room it was shown with
  until the window changes size. The welcome's measured height is keyed by its room too (`rowsKey`).
- **What fits** (start.jsx `StartPage`): always a conversation, This folder and Try; then sessions in the background
  with no window on them (`listBackground`), What's new (the app's last 5 commits by headline, cli.jsx; `AGENTIC_NEWS=off`
  leaves it out, as `pty.mjs` does for the app tests), then up to 20 conversations and the rest of each change's
  sentence (`GROW`), then the other folders you worked in (from the home folder). Under the bot: the last 14 days drawn
  and the memory's facts. With fewer than `START_BIG` rows under the title it is `SmallPage`. The tip (startTip) is on
  the page while it has its Try rows, else on the footer as before.
- **Numbers**: a row is numbered as `/resume <n>` takes it (`recentOf`, repeats left out); `recentRows` finds the rows
  for a click by those numbers. The notes keep their opening words (the tests wait for them) and lose the rest.
- **Tests**: `terminal/test/start.test.mjs` (the room at eight sizes, never past it, loading as tall as ready, every
  part, the small page, the numbers, `/resume 2` and the / menu in the real window).

## Pictures and PDFs dropped into the prompt (7 Oct 2026)

- **What and why.** The owner asked to drag a screenshot in and see it as a preview or attachment.
  Before, a dragged file stayed as its long path in the box until enter. Their picks (all
  recommended): the tray over the box with a thumbnail, a click opening Quick Look, the file copied
  as it arrives, a chip deleted in one piece, PDFs too (not thumbnails in sent messages).
- **How** (`terminal/src/app/attach.mjs`, drawn by `tray.jsx`): a paste, or keys arriving all at
  once (a drop with Terminal's paste brackets off), is read with `droppedFiles`; each picture or
  PDF is copied to `~/.agentic-coder/attachments/<session>-<n>.<ext>` and its path in the text
  becomes `[Image #n]` or `[PDF #n]` (`ATTACH_TOKEN`, shared with ctrl+v's numbering:
  `pastedRef` = { n, files, info }). One that cannot be copied or opened keeps its path, with a
  line saying why. In shell mode (!) a path stays a path. The tray lists the chips the box holds
  (`trayItems`), so a deleted chip takes its card away and ctrl+z brings it back; `trayLayout`
  places the cards once, for the drawing and for a click (`trayRef`, onMouse: the rows over the
  box's top edge). A window under 24 rows or 60 columns gets one line instead.
- **The thumbnail** is media-tool.swift's `thumb`: the picture drawn into at most 20 × 10 dots
  (a cell is two, ▀ with its top dot as the letter and its bottom as the background); a dot half
  see-through or more is left blank (a window's shadow). In Terminal's 256 colours it shows a
  page's layout and colours, not its words; Quick Look (`qlmanage -p`, ctrl+f or a click) shows it sharp.
- **What the model gets** is as before (the copy, made smaller), plus a line saying where a dropped
  file came from (`expandMentions`' `from`), so it can still name or read the original.
- **Tests**: `attach.test.mjs` (the drop, the copy, PDFs, what is left alone, the thumbnail the
  right way up, the cards, Quick Look), `edit-input.test.mjs` (a chip in one piece),
  `app-vision.test.mjs` (the real window: drop, card, ctrl+f, delete and ctrl+z, the request),
  `app-mouse.test.mjs` (a click on a card), `app-keeper.test.mjs` (a drop through the keeper).
  `AGENTIC_TEST_QUICKLOOK` names a file the tests read in Quick Look's place; with
  `AGENTIC_NO_OPEN` (every test window) nothing opens.

## Any file or folder dropped in (8 Oct 2026)

- **What and why.** The owner asked again to drop in "screenshots and attachments"; pictures and PDFs
  already worked, every other file stayed a typed path the model had to open itself (and could
  not, for Word or Excel, or outside the project). Their picks (all recommended): A, any file fully;
  text, Word, Excel, folders and zips read in; a big one's first part with where the rest is; one
  line under the sent message.
- **Which paste is a drop** (`pathsOnly` in images.mjs): only a paste (or keys all at once) that is
  nothing but paths turns a file that is not a picture or PDF into `[File #n]` or `[Folder #n]`
  (`droppedFiles(…, { any })`). Words that name a file on the way keep it as a path, so a pasted
  stack trace attaches nothing; a picture or PDF among words is attached as before.
- **What each kind is** (`terminal/src/tools/office.mjs` `fileKind`): text by its first 8 KB (UTF-8,
  no NUL, next to no control characters; films, archives and the like never), Word/RTF/OpenDocument/
  .webarchive (`textutil`), Excel .xlsx/.xlsm (unzipped with `/usr/bin/unzip`, its sheets read as
  comma-separated rows with dates by their style and a formula's saved value: `sheetsOf`), a zip
  (`zipinfo -1`), a folder (`walkFolder`: node_modules, .git and the like named, not gone into; 5,000
  entries or 1.5 s at most), a package (.pages, .key, .rtfd) counted as one file. `.html` is code.
- **The cards** take Quick Look's own thumbnail from media-tool.swift's `qlthumb`
  (QLThumbnailGenerator; `qlmanage -t` never returns for a folder or a zip) and say what the file
  holds (`sizeLine`: lines, ~words, sheets, files). A folder and a file over `COPY_MAX` (200 MB) are
  not copied. A drop takes 10–220 ms a file.
- **What the model gets** (`terminal/src/app/attach-read.mjs` `fileForModel`, from `expandMentions`):
  text as numbered lines (`TEXT_LINES`, 400, and the result size), a Word file's or workbook's text up
  to the result size (the whole text saved as `<attachments>/<copy>.txt` when it is longer), a zip's
  and a folder's list, anything else by name and size. Each says where the rest is. `@report.docx`
  and `@budget.xlsx` in the project are read the same way (before, they were left out).
- **Reading what you dropped** (agent-pages.mjs `allowAttached`, `attachedOpen`): what the message
  named (the copies, the saved text, a folder and what is in it) may be read with Read, List and
  Search outside the project, in every mode; never changed, never by a command, nothing else.
- **Your message keeps one line** (rail.jsx `UserStrip` `cards`, built in app-run.mjs from the tray's
  `compactText`), saved with the conversation, so /resume shows it.
- **From another Mac** (sessions.mjs `F.FILE`, `F.PASTE`): a window through the door sends a dropped
  file itself, in 4 MB pieces (200 MB at most), when its host's DRAWN says `files`; the host saves it
  in `<home>/attachments/door/<id>/<name>` and gives the app the paste with that path (`escapedPath`).
  A folder is not sent. A window on this Mac and an older host get the keys as typed.
- **Tests**: `attach-files.test.mjs` (which paste is a drop, the kinds, a hand-made workbook, a Word
  file, a zip, a folder, a drop of every kind, what the model gets, a big file, the fence),
  `sessions.test.mjs` (a file from another Mac through a real host; the window side against an older
  host), `app-vision.test.mjs` (a CSV and a folder dragged into the real window), `rail.test.mjs`,
  `edit-input.test.mjs`.

## Profiles: which server and model each request goes to (8 Oct 2026)

- **What and why.** The owner's shared Ollama service is busy (6 Oct: 77 s of a 201 s task was waiting in line), and
  they asked to hot-swap the server and model live: each AI and each task group points at a profile, and changing a
  profile changes the very next request, mid-task too. Their picks: the full build, the next request even mid-task,
  a busy server spills to a backup, a /profiles panel every window on this Mac follows, a second step in /model, the
  Rows design, /profiles in /subagents' place in the / menu.
- **A profile** (`terminal/src/app/profiles.mjs`) is a server (the /remote set-up without its key), a model, a backup
  and a wait (`spillAfter`), by name, in `~/.agentic-coder/profiles.json` with `uses`: a row's key (`ai:btw`,
  `type:fix`, `cat:coding`, `skill:write-a-test`) → a profile. The most specific wins (`profileFor`): skill › task
  type › its category › the AI › its category › Main. Nothing changes until a file exists: the first one is made from
  what runs today (`seedProfiles`: Main = the remote in use, one profile per /subagents helper model, each other
  server saved in /remote as one nothing uses), and only a window makes it (it knows the helpers); the hub's tab waits for one.
- **The router** (`terminal/src/app/profile-router.mjs`) reads the file again whenever its time changed, at each
  request. The conversation moves between steps (`agent-model.mjs followProfile`, called before `fitContext` in the
  step loop and in `chat`): the step under way never moves; the new model reads the conversation once, made to fit
  first. Its own calls name no model, so a move connects the server for that model (its endpoint then names it);
  every helper's call names its model and server (`use.url`, client.mjs), so two profiles on one address never mix.
  Each server is connected once; the window's own connection is lent (`lendConn` at /remote and /model).
  `helperUse` goes by profile once a file exists (`profileUse`), /btw has its own row (`btwUse`), /agents' steps go
  by the `agents` row (agents-driver `routeAi`), a helper agent by `helpers` unless its file names its own model.
- **A spill** (client.mjs `spilling`): a profile with a backup sends its request there when its server answers busy
  (a 429/503, or those words) or sends no first word within `spillAfter` seconds plus the time to read what is new
  (the reading speed measured, else 1,000 tokens a second: a long conversation read again is not a busy server);
  then the profile cools down for `COOL_MS` (2 min, `agent/profile-spill.mjs`): its requests go straight to the
  backup. A note says so. Once the first word has come the request stays.
  The calls the agent makes on the conversation's model without naming a profile (a summary, the cases, the second
  look, a check) follow it the same way: the agent registers its profile by address (client.mjs `routeCalls`). The
  agent's event for a move is `profile-route` (`route` is the request's sort, flows/index.mjs).
- **Meters** (`terminal/src/agent/profile-meters.mjs`): each window writes `profile-meters/<day>/<pid>.json` (requests,
  wait to the first word, speed, spills, cost); /profiles and the hub add up every window of the day.
- **The window** (`app-profiles.mjs`): /profiles (profiles-view.jsx) lists the profiles (←→ steps the highlighted
  one's model: the Claude API's list, else its service's; enter opens its settings), then one group at a time with
  ◀ profile ▶ per row, saved at once; a model that cannot do a row's job (pictures, embeddings) is marked ⚠. /model on
  a service has three steps: the model, which profile uses it (+ New profile, Just this window = the old switch), its
  settings with Backup and Spill after. Both open while a reply runs. The window looks at the file every 2 s and,
  while idle, moves the conversation to its Main and rebuilds the code search's embedder (`followProfiles`); the
  footer follows (`onRoute`). /subagents is typed only and opens /profiles on its AIs group; its panel is gone.
- **The hub's Profiles tab** (`profiles-hub.mjs`, `profiles.html`, `coding hub profiles`): the same file, a model
  picked from the Remote tab's list for that server, backups, who uses which, today's meters.
- **/remote and Main are one pick** (9 Oct 2026; the owner's screenshots: /remote → Claude API connected, then the
  next step said "Main: claude-opus-5-5 → Qwen3.6:35B-A3B" and the service answered). Their picks: Connect makes the
  new model Main, every window following from its next step; the helpers keep their own profiles. `useRemote` calls
  `mainToRemote` (app-profiles.mjs; `withMain` in profiles.mjs), which moves the conversation's profile and says so,
  with one line naming the helpers on another server (`helpersAway`). The other way, Main changed in /profiles, the
  hub (`keep`) or a window's route (`onRoute`) is saved as /remote's set-up (`remoteOfMain`), so the next start does
  not put the old Main back. /model's "Just this window" holds (`agent.pinned`, followProfile) until a profile is
  picked, Main changes in /profiles or /remote connects; the footer names the profile ("● Main · …", "● this
  window · …", App.jsx `profileTag`). A restart starts in the folder the window works in now (update.mjs
  `folderArgs`, `withStartFolder`), and a conversation not saved under this folder is opened from the one it was
  (store.mjs `findSession`, App.jsx resumeSession). Tests: `app-remote-keeps.test.mjs` (the three cases of the
  preview, `docs/design rounds/agentic-coder-remote-keeps-your-pick-2026-10-09.html`), profiles.test, update.test.
- **Tests**: `terminal/test/profiles.test.mjs` (which profile, the first profiles, the file, the meters, the router,
  a busy and a silent server spilling, the conversation moving to another server between two steps, a spill with its
  cool-down) and `app-profiles.test.mjs` (the real window: the / menu, /subagents, /model's steps while a task works,
  its next step on the new model).

## /usage and the usage bar on the Claude API (8 Oct 2026)

- **What and why.** The owner asked to see what usage is left while a window runs on the Claude API, as a
  `/usage` command and a small bar under the footer; they picked "1 · Fuel line" from two live designs
  (`docs/private/design rounds/agentic-coder-usage-2-designs-2026-10-08.html`): "use design 1 and ensure proper
  spacing and uniformity". What an API key can know, found by trying: every paid reply carries the limits a minute
  (`anthropic-ratelimit-*` headers; a free call such as a token count carries none), no API gives the prepaid
  credit balance, and the bill needs an Admin key (the app's key gets 401). So "left" is the month's spend cap.
- **The numbers** (`terminal/src/agent/claude-usage.mjs`): each reply's limits are kept by model in
  `<home>/usage/claude.json` (`noteLimits`, from claude.mjs after `finalMessage` and from an error's headers), so
  every window shows the newest. The cap is the tier's, told from the requests a minute (`tierOf`: Start $500,
  Build $1,000, Scale $200,000; Fable has its own numbers); a lower limit set in the Console is not seen, and a
  Custom tier shows the month without a cap. The month is the cost meter's: `recordSpend` now keeps `byService`
  and `byKind` in each day's file, and `daySpend(day, { kind: 'claude' })` counts the Claude API's dollars at any
  address (a file from before counts whole when its one service was api.anthropic.com). The pace is dollars a
  day since the month's first day with any; `runsOut` the day the cap is gone at that pace. `usageNow` puts it
  together.
- **At the cap** Anthropic answers 429 with `error_code: enforced_spend_limit_reached` and no retry-after (a limit
  set in the Console: 400 "You have reached your specified API usage limits"). `capOf` tells it, `friendly` says it
  plainly with the day it answers again (00:00 UTC on the 1st) and marks it `busy: false`, so busy.mjs does not
  wait and ask again (the SDK's own two retries still happen); `noteCapped` makes the bar say paused until a
  reply comes.
- **The drawing** (`terminal/src/app/usage-bar.mjs`, pure): since 9 Oct ("3 · One row", below) the footer's
  right side says what is left (`usageChip`). The /usage card (`usagePanel`) has the prompt box's ends: the whole width, round
  corners, the title in the top border, text one cell in, one label column (`LABEL_W`), the numbers ending at one
  edge, the three meters ending together, one blank row between sections. While a reply runs a shine sweeps the
  line; at rest it holds still (a redraw at rest breaks copying text off the screen).
- **/usage** is in the / menu on the Claude API only (`CLAUDE_MENU`, the `claude` flag of `matchCommands`);
  typed elsewhere it says where it works. The card is a picker (`kind: 'usage'`): r asks Anthropic once
  (`askLimits`: one tiny request, its cost on the meter), esc, enter or q closes it; the clock ticks once a second
  while it is open.
- **Tests**: `terminal/test/usage.test.mjs` (the headers, the tiers, the cap's answer, the meter by service and
  kind, the month, paused and cleared, the bar's ends at seven widths, the card's ends, the stand-in Claude API
  with limits and at the cap, the / menu) and `app-usage.test.mjs` (the real window: the bar before and after a
  reply, /usage from the menu, r, esc; and none of it off the Claude API). `fake-anthropic.mjs` takes `limits`.

## "$ left" in the footer, your limit and a true month (9 Oct 2026)

- **What and why.** The owner, on a screenshot of the usage line: "can we make the claude api metrics, simpler? its
  too busy" (three designs drawn by the real app, private: `docs/private/design rounds/
  agentic-coder-usage-simpler-3-designs-2026-10-09.html`); their pick "3 · One row", with "ensure that the api $ left
  is updated in real time and is true. my limit is $200". Their answers: both ways to the true month, other Macs use
  the key too, amber early and red when low; the build shown first (`…-usage-left-built-preview-2026-10-09.html`).
- **The footer** (screen.jsx `remoteParts`, `FooterRows`; `usageChip`): no row of its own: "● claude-opus-5-5 ·
  $61.68 left · ⏵⏵ bypass", in cents; amber when the month runs out before the 1st at its pace, red under a tenth of
  the cap, "paused" at the cap, "$138.32 this month" with no cap known. App.jsx counts no extra row any more.
- **Your limit** (claude-usage.mjs `readOwn`/`setOwn`, `<home>/usage/claude-own.json`, every window): `/usage limit
  200` or l in the card; no API tells a Console organization's limit (the Spend Limits API is Claude Enterprise's).
  The card says the tier would allow more.
- **The month's spend, the best there is** (`usageNow` `source`): Anthropic's bill (`fetchBill`: the Admin API's
  cost_report from 00:00 UTC on the 1st, every page; an Admin key `sk-ant-admin…` in the Keychain as `claude-admin`,
  k in the card, never typed in the prompt; read at most once a minute over every window, `claude-bill.json`; a bill
  counts while a key reads it, or 15 minutes after) or the Console's figure typed once (`/usage spent 112.40`, s),
  whichever is newer, plus this Mac's answers after it (spend.mjs writes each Claude answer as "<ms> <usd>" to
  `<day>/<pid>.claude`; `claudeSince`); else the cost meter. The card's last rows say which, and a refused key.
  `AGENTIC_REMOTE_KEY` never stands in for the Admin key (remote.mjs `envKey`); `AGENTIC_ADMIN_URL` points the bill
  at a stand-in (fake-anthropic.mjs `bill`).
- **Prices**: a cache hit is the model's own (`price.hit` in models/runtime/claude.mjs, from Anthropic's pricing page
  on 9 Oct: Opus 5.5 and Sonnet 5.5 5% of input, Fable 5.1 2.5%, Haiku 4.5 10%); before, every hit was a tenth, so on
  Opus 5.5 the meter read high. Days before 9 Oct cannot be priced again (their tokens were not kept).
- **Live**: this window's answers at once (spendEvents); other windows' and the bill within about a second (App.jsx
  watches the spend and usage folders); a look every 15 s; a redraw only when what shows changed.
- **Tests**: `usage.test.mjs` (the footer's words and colours, the hit price, the answers by moment, your limit, the
  typed figure, the bill over three pages, once a minute, a refused key, dollars typed) and `app-usage.test.mjs` (the
  real window: the footer before and after a reply, the card's keys, `/usage limit 200`).

## The prompt cache, kept and checked (13 Oct 2026)

- **What and why.** The owner: "can we optimize the agentic coder further? how?". Measured first: the app starts in
  0.1 s and a tool runs in under 0.1 s, so the time and the money go to the model; $155 had gone to the Claude API since
  26 Sep, and the app kept only each answer's dollars, so nobody could say whether Claude's prompt cache worked (a read
  from it costs 5% of the input price on Opus 5.5, a write a quarter more than plain). Their picks: track the cache's
  share, faster and steadier tests, up to $3 of real Claude runs, build, test, push.
- **Kept** (`terminal/src/agent/spend.mjs` `cacheOf`, `dayCache`): each answer that says what it read from the cache
  (the Claude API) adds its tokens sent, read and written, and the dollars that saved against no cache, to the window
  (`windowSpend().cache`), to the day's file by kind of service (`cacheByKind`) and to its line in `<pid>.claude`
  ("<ms> <usd> <sent> <hit> <wrote>"; `claudeSince` still reads the first two). Shown: /usage's CACHE row (`cacheWords`:
  today's share, amber under half, and the 14 days', with what each saved; `usageNow().cache`) and the request's end
  line ("$0.60 for this request · 91% from the cache", app-run.mjs from `turnSpend`).
- **What it found** (the Arena's **Cache check**, `models/evals/tools/cache-check.mjs`, `/test cache`: three hard tasks
  on the Claude API, each reply's share from the spend lines under the run's own `AGENTIC_SPEND_PID`; it holds when
  every reply after a task's first reads at least 80% from the cache): the step after a task's first change read 0%
  and wrote the whole conversation again. `stepEffort` took High to Medium there, and on the Claude API a new effort is
  a new cache, as it was a new prompt for Bonsai's template; the next message's first step, back at High, missed once
  more. Now a turn on the Claude API keeps one effort (agent-model.mjs). Before: 80% after each first reply, two of
  three tasks under the bar, $0.42; after: 94%, three of three, $0.19 for the same three tasks.
- **A message sent as the reply ends** (agent.mjs `send` → `sendNow`, `finishing`): the window shows a reply done
  ('turn-end') while its message still finishes (/rewind's copy, the memory's note: 70–150 ms on a busy Mac). A message
  sent then (one queued during the reply goes at that moment) overlapped it: the older one's `settle` wiped the newer
  one's record and the newer one ended at once, its window on "reading" for ever. A send now waits for the one before
  to finish. This was app-btw's failure in 18 of 111 full runs (8 copies at once: 7 of 8 failed before, 0 after).
- **The suite's time**: run-suite.mjs already starts the longest files first, six at once, so a run takes the files'
  total over six (1,624 s of files, 271 s); splitting a file would not shorten it. 78% of the total is the 86 files that
  drive the real app (about 1.2 s each to start and quit); the written sleeps add up to 336 s. Eight at once
  (`AGENTIC_TEST_JOBS=8`) took 207 s twice on 13 Oct, with the Mac's load at 15 of its 10 cores; the default stays
  six (the owner's Mac crashed under full load on 10 Oct).
- **Text and enter together in /loop's wizard** (app-run.mjs `loopsKey`): a busy Mac can hand the app the letters and
  the enter after them as one chunk; the board dropped that enter with the other control characters, so the wizard
  stayed on its step (app-loops' failure in 8 full runs). A carriage return in a chunk is now enter, after the letters.
- **Tests**: `usage.test.mjs` (kept per window, day and line; the CACHE row), `rail.test.mjs` (the end line),
  `app-usage.test.mjs` (the real window on the stand-in Claude API), `step-effort.test.mjs` (one effort on Claude),
  `send-after-end.test.mjs` (a message sent as the reply ends), `resize.test.mjs` (the wizard's chunk), `models/test/cache-check.test.mjs` (the check from a
  made-up run: holds, a reply under the bar, one reply only).

## Saved as it goes, 400k on Claude, and every file readable whole (13 Oct 2026, afternoon)

- **What and why.** The owner: "i meant to optimize the agentic coder code or mechanics or functions". Measured: the app's
  own work is tiny (0.1 s to start, under 0.3 s of a task, 0.5% CPU at rest); what it adds is waiting and risk. Their
  picks: save after every step, split the four big files, raise Claude's summary point to 400k now, build, test, push
  (the second opinion in the background was offered and not picked; their answer for it: a line with "fix it").
- **Saved as it goes** (app-run.mjs `stepSave`, store.mjs `saveSession`): a conversation was saved only when a reply
  ended, and a job runs 20 to 80 minutes. Now before each model reply ('waiting': the step before it finished whole,
  every tool result in), at most every `STEP_SAVE_MS` (10 s; `AGENTIC_STEP_SAVE_MS` for the tests), written whole
  (`writeWhole`: a file beside it renamed over it). `terminal/test/app-step-save.test.mjs`.
- **400k on Claude** (models/runtime/claude.mjs `CLAUDE_CTX`): at 200k a long job reached its notes at about 156k and
  started over 16 times in two weeks. Opus 5.5 and Sonnet 5.5 have 1M at their normal price; Haiku 4.5 keeps its 200k.
  The rules sent with each request stay as they were (measured in this repo, MAIN2026 and Model-Lab at both sizes).
- **Every file under the repo check's size** ("Files a model can read": 1,000 lines, 20k tokens): loops.mjs → the words
  of a loop in `loops-words.mjs`; permissions.mjs → what a shell command does in `command-words.mjs`; agent-work.mjs's
  work() → the answer's checks in `agent-answer.mjs` (`AnswerPart.answerChecks`: work()'s counters travel in `st` and
  are copied back in a finally; 'continue' and 'break' are its answers); App.jsx → `app-usage.mjs` (the cost meter and
  /usage) and `app-watch.mjs` (saved services, the memory meter, copying a selection, two start notes). Each old file
  gives the moved names on, so no import changed; nothing behaves differently (the full suite, 1,964 of 1,964).

## The bottom of the window: Tidy and flush (9 Oct 2026)

- **What and why.** The owner, on a screenshot of the prompt box, footer and usage line: "can we clean this up
  and make it more flush toward the bottom?". Three designs drawn by the real app (private:
  `docs/private/design rounds/agentic-coder-flush-bottom-3-designs-2026-10-09.html`); their pick, "1 · Tidy":
  the Panel kept, its rows cleaned, and the box's bottom edge on the window's last line.
- **Flush** (`patches/ink@7.1.1.patch`, `patchedDependencies` in package.json; `bun install` applies it): Ink
  wrote a line break after every frame shorter than the window, so the cursor sat on an empty line under the
  box. The patch draws no line break, places the cursor from the frame's real last row (log-update.js), and
  writes the line break when the app ends, so "Saved. Continue…" starts under the box. The live part alone
  still stays a line short of the window (screen.jsx `fill`): one as tall as the window makes Ink wipe the
  window, scrollback too, and print everything again when it shrinks. So the app starts on the window's
  second line (cli.jsx), and a start page held live still ends on the last. A new Ink version needs the patch
  made again (`bun patch ink`, the same three changes, `bun patch --commit node_modules/ink`).
- **Tidy** (screen.jsx `footerParts`, `remoteParts`): the mode by its short name (`MODE_SHORT` in parts.jsx:
  "⏵⏵ bypass", "⏵⏵ auto", "⏵⏵ accept edits", "⏸ plan"), never "(shift+tab to cycle)" (the ? list has it); on
  the Claude API with its usage line, the model's name alone; a tip whole or not at all (`wholeTip`: "? for
  shortcuts" stands in). The / menu reaches the last line too, so it has one row more than before.
- **Tests**: `app-usage.test.mjs` (the rows and the box's edge on the last line), `usage.test.mjs` (the line at
  seven widths), `start.test.mjs` (a tip whole or not at all), and the mode's short name in the app tests.

## The app's colours: Ocean (8 Oct 2026)

- **What and why.** The owner: "i want to change the green to something else"; shown four palettes on real captured
  screens (`docs/private/design rounds/agentic-coder-palettes-4-2026-10-08.html`), they picked **1 · Ocean** (sky
  blue), only that one (no theme switch), diffs following it. The hub's pages already used a blue accent.
- **Where.** `terminal/src/ui/theme.mjs` `HUE` holds the shades by job (accent 75, dim 68, deep 60, bright 81, light
  117, lighter 153) and `C` is built from it (`accent`, `accentDim`, `ok`; `addBg` 24 under added lines, removed lines
  stay red 52). What draws by number reads `HUE`: the bot in start.jsx (and so the hub's icon, favicon.mjs), the loop
  board's `STYLE` (loops-draw.mjs), the spinners, and the usage line's ramp (usage-bar.mjs `BLUE`). The modes keep
  theirs: plan teal 73, auto gold 179, accept edits 141, bypass and errors red 203, warnings 215. Until then the app was
  green (114, 71, 65, 120, 157, 194, 22).
- **Tests**: `terminal/test/theme.test.mjs` (the numbers, and no green anywhere the app draws by number: the theme,
  every pose of the bot, the loop board, the spinners, the usage line), and start.test.mjs's bot reads `HUE`.

## The start page: the Menu (8 Oct 2026)

- **What and why.** The owner asked to redesign the home screen entirely ("design freely and make it totally
  different"), then for a second round "more simple" with "the ui … interactive fully", and picked "2 · Menu":
  "build design 2". The two rounds (Cockpit, Zen, Timeline; Cockpit improved, Menu, Cards) are pages in
  `docs/design rounds/` (round 2) and `docs/older versions/` (round 1); the code of round 2's three looks is kept
  on the Mac in `docs/private/design rounds/`.
- **The page** (`terminal/src/app/home-looks.jsx` `HomePage`, drawn by screen.jsx in the Launcher's place): the
  model and its state and the folder in two lines, then one box: the conversations to pick up (numbered as
  `/resume <n>` takes them), then the actions (`actionsOf`): New conversation, Start/Stop the model (only with a
  model on this Mac, `start.local`; it says Starting with a bar while it loads), Switch model, Mode, All
  conversations, Write AGENTS.md (no AGENTS.md yet), Settings, The Launcher. Each row has its key on the right.
  The last row says how to get in, or what enter does with the row picked. As tall as its room; the blank rows
  and section names go first, then conversations; in a short window (the / menu open under it) no box, as many
  rows as fit. The items keep their places in every state of the model (`homeItems`, tested).
- **Interactive** (app-keys.mjs `homeKey`, `doHomeItem`): tab from an empty prompt picks the first item (App's
  `homeFocus`, with a ref for keys that arrive together); the arrows move by where items sit (`homeNav`), tab
  goes to the next, enter does it, esc or any other key gives the keys back to the prompt (a letter is typed,
  shift+tab still switches the mode). A click on any row does it (`itemAt`); the mouse is the app's while the page
  is up. ↑ on the prompt is still its history.
- **The Launcher stays**: `/home` (typed only, so the / menu is as it was) switches between the two
  (settings.json `homeLook`, `AGENTIC_HOME_LOOK` for one window); the tip is on the page only with the Launcher.
  The app tests run with the Launcher (`pty.mjs`, `term.mjs` and the keeper tests set `AGENTIC_HOME_LOOK`), since
  they were written against it; `terminal/test/home-looks.test.mjs` drives the Menu, in a real window too.

## What the start says: in the page (9 Oct 2026)

- **What and why.** Under the start page three notes said the mode the last window left ("Started in bypass
  permissions…"), where the model runs ("On the remote: … your prompts and files go there") and where the helpers
  run ("The helpers keep their own profiles: …"), a paragraph each with a blank row after it: 8 to 10 rows, mostly
  what the footer already says; in a 100 × 30 window they left the page one conversation. The owner, on a
  screenshot of it: "how do we make this simpler? less busy?". Four designs drawn by the real app (private:
  `docs/private/design rounds/agentic-coder-start-notes-4-designs-2026-10-09.html`); their picks: **2 · In the
  page**, one line under the Launcher, one line for a later /remote, the footer's tip kept.
- **How** (`terminal/src/app/start-notes.jsx`; App.jsx `sayStart`): while the start page is held, each part
  (`mode`, `remote` with its helpers from `mainToRemote`, which now returns them and the Main-moved note instead
  of saying them) goes into one item, `startnotes`, made again as the next comes. The Menu draws nothing for it
  (screen.jsx `ItemFrame`; its height is 0, `rowsKey` keyed by the look) and shows it in its rows instead
  (home-looks.jsx `modelRow`, `modeRow`, `helpersRow`): "Model · Claude API · 408 ms" (enter: /model; the line it
  says names where your prompts go), "Mode · bypass permissions · kept from the last window" (red while Bypass, as
  the footer), "Helpers · 5 models on the service" (enter or a click: /profiles). The Launcher draws it as one
  centred line (`StartLine`), which loses "kept from", the time, then the helpers as the window narrows. Once the
  page has gone (your first message, a panel, `--url`), a part is the note it is given: the mode's as before, a
  /remote's one line (`remoteNote`, "On the remote: … answered in 408 ms · 5 helpers stay on the service").
  `replayed` leaves the item out of a resumed conversation.
- **Tests**: `terminal/test/start-notes.test.mjs` (the rows, the Menu at four sizes, the one line at six widths, the
  /remote line, and the real window on the Menu and on the Launcher). The app tests that waited for "On the remote:"
  wait for `ON_REMOTE` (app-setup.mjs): the start page's line or the /remote note; `pty.mjs` waits for a pattern too.

## Where should it work? The folder page, "2 · Doors" (9 Oct 2026)

- **What and why.** `coding` typed in the home folder first asks which folder to work in (start-folder.mjs
  `startFolders`, cli.jsx `pickStartFolder`; since 2 Oct). The owner, on a screenshot of it at 132 × 79 (the bot
  and two cards in the top rows, the rest empty): "can we redesign this menu? show me 3 new designs". Three were
  drawn by the app's own code on their real folders (private: `docs/private/design rounds/
  agentic-coder-where-should-it-work-3-designs-2026-10-09.html`): Menu, Doors, Compact. Their pick: **2 · Doors**.
- **The page** (`terminal/src/app/folder-page.jsx` `FolderPage`; start.jsx's card page is gone): the bot, the
  question and its lead, then the two folders side by side, each with what it is, what it suits, its last three
  conversations (`recentOf`: a prompt run again shown once, the app's restart notes left out) and how many it has,
  in the middle of the window's height. `folderFacts` brings them from the app's own records (`recent`); nothing
  in a folder is read before the safety check. The one picked has its whole edge in the choice colour. A short
  window drops the bot, then the lead, then the conversations, then what each suits; under 90 columns the two
  stand one above the other. cli.jsx gives it the window's rows less two (a page as tall as the window scrolls,
  and pick.mjs's redraw would leave a copy above) and clears the window after the pick, so the safety check
  starts at the top. ←→ move as ↑↓ do (pick.mjs `keysOf`: a plain arrow only).
- **Tests**: start.test.mjs (the page at five sizes: never wider or taller than its room, side by side, the
  middle, the short and narrow ones, the last conversations), pick.test.mjs (←→), app-start.test.mjs and
  app-keeper.test.mjs (the real window).

## The bot over the prompt box (9 Oct 2026)

- **What and why.** The owner asked for "the agent icon, avatar" on the Menu start page, "detailed and animate
  live … following your mouse for a little, or jumping on the text field box when you type … natural, animated
  like pixar". Their picks: the full companion (the page, the box, the whole chat), eyes then a short walk after
  the mouse, the Visor bot with more moving parts, calm; then five preview rounds (35% smaller, 40% smaller
  again, a glossier look, /bot to hide it), and "its perfect". The previews are private
  (`docs/private/design rounds/agentic-coder-bot-companion-preview-2026-10-08*.html`): they show their own
  conversation titles.
- **Three pure parts in `terminal/src/ui/`.** `bot-rig.mjs`: a pose in, pixels out (xterm-256 numbers, two to a
  character): the full bot 10 × 10 pixels (5 rows), the small one on the box 6 × 6 (3 rows), a spinning ball to
  change size in the air; squash and stretch, lean, look, blink, smile, wide, half shut, an antenna on a spring,
  arms that swing, cheer, wave or type, feet that walk or tuck; glossy white with sky-blue edges, black glass, eyes
  that glow; its own `botGlyph` (start.jsx's, measured from Terminal's font). `bot-brain.mjs`: what it does,
  frame by frame, seeded, so the same inputs give the same frames: breathes, blinks, glances; the eyes follow
  the pointer and a second of movement 6+ columns away walks it over (16 at most), then bored and back; your
  typing: a crouch, a curved jump, a ball, a landing on the box by the cursor, hops along it; an empty box on the
  start page sends it back after 3 s; in a chat it stays on the box (working: tapping; done: a cheer; off:
  asleep); naps after 2 minutes alone; `hidden`: a wave and a dive into the box, `clip` cutting it at the box's
  edge, then nothing; shown again it pops out. `bot-paint.mjs`: a pose at a place → the cells it covers, a
  shadow on the page, nothing below `clip`.
- **On the screen** (`terminal/src/app/bot-layer.jsx`): `useBot` (in screen.jsx's Screen) ticks 30 times a
  second while it moves and ten while it stands, and redraws only when a cell changed. It reads where things
  are from Ink's layout (the prompt box's top, the Menu's title row `homeTitleRow`, the live part's height) and
  draws the cells as one layer of absolute boxes, last in the live part, so what is under it shows around it.
  Not drawn while a question or picker has the box's place, in a too-small window, or on the Launcher's page
  (it has its own bot); it comes back on the box. In a chat, windows of `KEEP_FROM` rows or more keep
  `KEEP_ROWS` (3) rows above the box for it. The printed start page never has it.
- **The mouse**: with the bot shown and the mouse the app's, `MOTION_ON` (`?1003h`) asks Terminal for every
  move of the pointer; `parseMouse` reads them as `move` and app-keys.mjs keeps the last in `botPointer`; given
  back with the mouse (and at exit). Terminal.app's code has a mouse-moved handler, but whether it sends
  movement was not tried by hand.
- **/bot** (`app-slash.mjs`): alone the other state, `/bot hide|show` (also off|on); settings.json `bot`, kept for
  every window. In the / menu where there is room (`WHEN_ROOM`, last, so it goes first in a short window),
  found by `/b` in any window. `AGENTIC_BOT=off` leaves it out of a window: `pty.mjs`, `term.mjs`, the keeper
  and sessions tests set it, so their screens are as they were.
- **Tests**: `terminal/test/bot.test.mjs` (sizes and colours of every pose, typing onto the box and back, hide and
  show and nothing ever inside the box, no room over the title, the model's looks, the pointer and the walk's
  range, the same frames twice, the cells, /bot in the menu, the pointer parsed, and the real window at 150 × 50:
  over the title, onto the box, /bot hides it and brings it back, kept in settings.json).

## Steps grouped: task rows (9 Oct 2026)

- **What and why.** The owner, on a screenshot of a long turn: "can we make this less busy? can we group stuff and
  if we want to see it, we click it and it expands?" (four preview rounds: a box for each stretch of steps, its
  task's small title and colour; 688 rows → 194), then on two screenshots of many small boxes the same afternoon:
  "can we categorize / group the boxes together a bit more?". The model says a line between nearly every step, so
  most boxes held one or two steps (their "split the big files" turn: 65 boxes, 307 rows). Three live designs
  drawn by the app's own code on their sessions (private: `docs/private/design rounds/
  agentic-coder-box-groups-3-designs-2026-10-09.html`); their picks: **3 · Task rows**, the model's line cut to one
  row, the smarter task names with COMMITTING, in place of the box for each stretch. That turn: 90 rows in 3 boxes.
- **What makes a row** (`terminal/src/app/task-rows.jsx` `taskRows`, over rail.jsx `groupWork`'s stretches): a
  short line the model says (`said`: one paragraph, 300 characters at most) and the stretch after it are one row;
  a stretch with no line before it is a row named by its first step, in grey; a longer answer (an analysis, a
  plan, a list) is never folded, and the box ends above it. Neighbouring rows of one kind of work are one **task
  row**: a row that acts has its own kind (`groupTask`), and looking (EXPLORING, THINKING) takes the kind of the
  next row that acts, so a read or a grep before an edit is part of the EDITING task row. The task rows of one
  answer share a box with a plain top edge; its bottom edge holds the answer's totals, with the newest failure
  over it. What follows the last stretch that did something (the answer, a second opinion's notes) is as before.
- **What a command is** (rail.jsx `commandKind`): a test run (a test runner, the project's check, or a look at a
  test log for pass and fail), a commit or push (COMMITTING, new: pale sea 152 / 30), a change to files (sed -i, cp,
  mv, rm, a redirect into a file; never one into /tmp), only looking (grep, sed -n, cat, git log …: EXPLORING), else
  running something. What is in quotes is left out first, so a `|` or `>` in a grep pattern is not the shell's.
  Before, every command was RUNNING.
- **A task row** reads `▸ TESTING  <the last line said in it>  <answers · pass · fail · ✗ failed · ✎ files>
  <parts> <steps>`, the steps ending every row in one column; your answers stay in sight under it. Open, its rows
  under it (each with its own counts); a row open, its whole line and its steps as always.
- **Printed rows never change** (Ink's `<Static>` prints only what is new at the end), so nothing is printed until
  it is settled: a task row once a row of another kind that acts has finished, or the box ends; the bottom edge
  once what follows the box is printed. While a turn works, the task row under way, the line just said and the
  stretch under way are `held` and drawn by `LiveRun` in the live area (with the box's top edge while nothing of
  the box is printed yet). Checked on every step of 16 saved conversations: what is printed only ever grows at its
  end (`folders.test.mjs` holds the same on a made-up turn).
- **Opening** (App.jsx `openGroups`, `toggleGroup`; kept with the conversation as `open`, read back by /resume,
  emptied by /clear): a click on a task row's line or the box's top edge above it, or on a row's line inside an
  open one (app-keys.mjs `onConversation` → screen.jsx `printedAt`, then `pieceAt`, which measures the open rows);
  ctrl+o lists the task rows newest first, an open one's rows under it (`stepRuns`, `runWords`, `rowWords`). Ids
  come from a row's first item's words (`idOf`), so they are the same after /resume. Any change prints the
  conversation again (`viewKey` → `win.clear()` just after the render, as before). The click's row was one too
  high before (counted from the row under the last printed one); a closed box had opened from any of its rows, so
  it never showed.
- **/steps** grouped (the default) · open (every step, as before; ctrl+o is then the old newest-fold opener) · words
  (only what the model says; the live area shows the last two steps): settings.json `steps`, `AGENTIC_STEPS` for
  one window; in the / menu where there is room (`WHEN_ROOM`, after /bot). The app tests run with
  `AGENTIC_STEPS=open` (pty.mjs, term.mjs, the keeper and sessions tests).
- **Tests**: `terminal/test/folders.test.mjs` (stretches, what a command is, the task colours with no purple, orange
  or green, the rows, looking joining what it was for, a long answer in the open, the ids after new keys, the task
  row under way and nothing printed ever changing, the box at 135 and 80 columns, a click's row to its task row or
  row, ctrl+o's list, and the real window: a reply's steps as a task row, a click opens it and its row, ctrl+o
  closes it, /steps open, kept in settings.json).

## The conversation's text is Terminal's (9 Oct 2026)

- **What and why.** The owner, on a screenshot of a chat: "can you allow me to click and drag on text and the text
  field box? so i can copy it and paste it?", then "just like claude code". Since 7 Oct the mouse was the app's
  whenever the box was on screen (/mouse on by default), so Terminal's own highlight never started and a drag on the
  conversation did nothing. Their Claude Code runs the normal renderer, which never takes the mouse; their pick,
  "Normal, keep the clicks": the text is Terminal's, the box, the boxes of steps and the bot keep their clicks.
- **How** (app-keys.mjs `onConversation`, `handBack`; App.jsx `handedBack`): with /mouse on the app asks for every
  move of the pointer (`MOTION_ON`, bot or not). Resting `REST_MS` (250 ms) on the printed conversation above the live
  part (not a box of steps a click opens: `printedAt`, as for the click), a press on it, or a scroll anywhere gives the
  mouse back to Terminal until a key or a paste (the useInput wrapper, `onPaste`; ⌥-click's arrows count). A pass over
  the text never rests, so a box of steps is still reached. The start page keeps the mouse. The scroll's old 1.5 s
  hand-back (`WHEEL_PAUSE_MS`) is gone: a view scrolled up is Terminal's to the end. Said once a window. Not tried by
  hand in Terminal.app, whose motion reports are taken on trust from its code (as for the bot's eyes).
- **Tests**: `app-mouse.test.mjs` (resting on the text, passing over it, resting on the box, a key, a press, a paste,
  a click in the box, a scroll), `folders.test.mjs` (resting on a box of steps keeps the mouse, on the reply's words
  gives it) and `app-keeper.test.mjs` (a scroll and a key through the keeper).

## Agentic Coder Web: the page, the backend and the tools server (8 Oct 2026)

- **What and why.** The owner asked for "a web interface … a backend and tools server with API access … multi user
  support … route requests to my AI and calculator", for Agentic Coder. Their picks: the full build, two copies (this
  Mac, Tailscale only: runs in folders; their AI server: chat + calculator, in a container behind https on an sslip.io
  name, installed by them), accounts made by an admin (invite links), Accept edits with every command asked in the
  browser, separate accounts per copy, all their models (Laguna q8 admin only), no Claude key for web users, upload and
  download, the admin may open everyone's chats and files, and a request with no first word moved to AI 2 after 60 s.
  The Laguna rule (theirs): Laguna q8 only for huge work and only after a switch: never by itself.
- **Where** (`terminal/src/web/`, `coding web`; `main.mjs` is also the container's entry): `server.mjs` (one Bun
  server: the page, its API, the API for keys `/api/v1/…`, the gateway's paths, `/mcp`), `auth.mjs` (argon2id, a
  SameSite=Strict cookie whose changes must come from the page, invites, resets, `acw_` keys and the runs' `acr_`
  tokens; secrets kept as sha256), `db.mjs` (bun:sqlite), `config.mjs` (the web home `~/.agentic-coder/web/` or
  `AGENTIC_WEB_HOME`, settings.json 0600: the user's addresses live only there, never in the repo), `gateway.mjs`,
  `queue.mjs` (one run a person, two at once, turns go round), `runner.mjs`, `chat.mjs` (a model with the calculator as
  its tools, through the gateway), `files.mjs`, `mcp-http.mjs`, `page.html` (imported as text, so the installed app
  carries it). The calculator's tools: `terminal/src/tools/calculator.mjs` (a failed sum is a failure though the
  calculator says ok; phi sent as ((1+sqrt(5))/2); a letter's value may be plain arithmetic like "0.06/12"; one login
  for formulas, made again once on a 401). The container: `terminal/app/web-container/` (Dockerfile, compose.yml with
  Caddy, env.example); the owner's step page: `docs/other/agentic-coder-web-server-install-2026-10-08.html`.
- **The gateway** (`gateway.mjs`): every model request of the web goes through it (the page's chat, the runs, the
  keys' Ollama and OpenAI-shaped calls). It picks the service that has the model, refuses the last resort to anyone
  but an admin or a run whose person said yes, drops keep_alive 0, sets num_ctx to the size a model is loaded at,
  keeps a model kept for ever so (keep_alive -1 on Ollama's own paths, a pin after an OpenAI-shaped one), answers a load
  of a loaded model itself, and counts usage. **The move to the stand-in**: no first word within `spill.after` seconds
  plus reading what was sent at the service's measured speed (`readSpeed`, from Ollama's prompt_eval counts; 90 tokens a
  second until measured: the owner's service read about that fast on 8 Oct, and 1,000 a second would have moved long
  conversations that were only being read) plus loading when the model is not loaded; a request that does not stream
  moves only when the service is busy. The run is told, and its next requests go straight there for 2 minutes. **Busy**:
  Ollama keeps a model past its expires_at only while a request runs on it, so loaded + past it = busy since then.
- **A run** (`runner.mjs`): `/loop`'s `startRun` (`app/loops.mjs`, with `self` = Agentic Coder itself:
  `agenticCommand`), in Accept edits, in the person's folder, with their own home written for it: the gateway as an
  OpenAI-style service with the run's token as its key (`AGENTIC_REMOTE_KEY`), the calculator as MCP server `calculator`
  at `/mcp/run/<token>` allowed in permissions.json, their folder trusted, web reading off unless the admin allows it.
  Its environment is a clean one (PATH, HOME, LANG… and the AGENTIC_ switches), with `AGENTIC_SCREEN=off` (new:
  `agent.screenOn`; a person elsewhere must not see this Mac's screen) and their hooks off. The file tools already refuse
  outside the folder in every mode but Bypass, which the web never uses; the commands' fence kept a fenced `security`
  lookup from the Keychain (checked 8 Oct). Follow-ups: the run writes its transcript (`AGENTIC_TRANSCRIPT`) and the
  next one carries it on (`spec.resume` → cli.jsx → `runHeadless({ resume })`). A message too big for the default model
  (about its loaded context less 20k; the whole folder counted when the message asks for all of it) asks Switch to
  Laguna · Stay, read in parts · Stop before it starts.
- **Admin › Models** (round 2, 8 Oct 2026 evening; the owner: "a clear interface for admins to change the selected
  models which it will need to query the AI for"; picks: the whole control room, all five jobs, load / keep / let go,
  unfit models shown with a warning). `terminal/src/web/models.mjs`: five jobs in settings.json `models.roles`
  (tasks, chat, standIn, lastResort, helper → `{ service, model }`; `roleOf` still reads the older `models.default`,
  `spill.to`, `models.lastResort`), who may pick per `"<service>|<model>"` in `models.access` (all · admin · off;
  the last resort is admins' unless set; `accessOf`), and `fitFor` (ok · warn · no: an embedding model cannot take a
  chat job; no tools is a warning; the last resort must hold more than the tasks default is loaded at). The gateway's
  list is `ollamaCatalog` (models/runtime/ollama.mjs: abilities, longest context, same weights; /api/show read once
  per set of weights) plus /api/ps; `test` (one short answer, timed), `keep` (keep_alive -1, or 30 m) and `letGo`
  (keep_alive 0; refused while a request or run uses it). Server: `/api/admin/models` (`?refresh=1`), `/role`,
  `/access`, `/test`, `/keep`, `/letgo`; every change goes in the `model_log` table. A chat whose model is switched off
  or gone goes on with the default and says so. **The Helper in web runs**: the runner writes `webHelper` into the
  run's home and `coding -p` with `AGENTIC_WEB_RUN=1` sets `agent.helperJobs.side` from it (cli.jsx; `runHeadless`'s
  `helperJobs`), so summaries, the second look and Stays on task go to it; the gateway lets the Helper through for runs
  whoever their person is and sends it to the Helper's service. Other `coding -p` runs (loops) are unchanged.
- **Each copy's own sign-in cookie** (`acw_<settings.instance>`, made at the first start): browsers keep cookies by
  address, not port, so a second copy on the same Mac (a preview) signed the first one out with one shared name.
- **The calculator link** (a daemon kept signed in to the calculator, with its own background service, `/calc` and the
  hub's Calculator tab; built 8–9 Oct 2026) was taken out on 18 Oct 2026 (the owner: "remove the calculator link").
  The calculator's tools stay: `formulasClient` signs in by itself and again once on a 401. `coding calc` is now only
  `web/calc-gone.mjs`: a Mac that ran the link as its own service still has the login item that starts `coding calc
  run`, which launchd starts again after any failing end, so it removes that item (its plist, then a bootout of the real
  one only) and ends with 0. Tests: `terminal/test/calc-gone.test.mjs`.
- **Tests**: `terminal/test/web-app.test.mjs` (pretend calculator and Ollama services: the fixes, the line, accounts,
  nobody in unsigned, two people apart, the gateway's rules, the move to the stand-in, the Laguna question, MCP over HTTP
  and Agentic Coder's own hub connecting to a run's address, the chat, and a real `coding -p` run through the gateway
  that asks, runs after a yes and carries on; round 2: two copies' cookies, the jobs and access, Test / keep / let go,
  the fall back to the default, and a web run's side jobs on the Helper). `terminal/test/web.test.mjs` is the web
  *tools* (WebFetch, WebSearch).

## Your services stay saved (12 Oct 2026)

- **What and why.** The owner: "i want to ensure my data is saved. i keep having to add the other service address
  and the claude api in every time we fix or change something". Three causes, found on their Mac: (1) a window kept
  the services it read when it opened and wrote them all back with any change (a model's context, a model's own
  settings, a model picked on a service, the /remote form), so a service saved in another window since was lost
  (proven in a throwaway home: window B connects the Claude API, window A changes a model, the Claude API is gone);
  (2) the Keychain is the whole Mac's, so a copy of the app with a home of its own (a test, a preview, a worktree's
  try-out) wrote its keys over theirs and started with no services (their settings.json named a Claude key whose end
  was not the end of the key the Keychain held); (3) nothing put back what was lost. Their picks: A · Full, previews start
  with their services and key, build, test, push.
- **Saves** (`terminal/src/app/store.mjs`): `saveSettings(patch)` takes a patch or a function of the file as it is,
  reads and writes under a short lock beside the file (`withLock`: an exclusive create, 1 s at most, a lock older
  than 5 s taken over) and writes the file whole (`writeWhole`: a file beside it, renamed over it).
  `saveService(source, change, { remote })` changes one service on the file's copy; `saveUse(r, use, more)` switches
  the one in use for the next start with the file's set-up of it. The /remote form's `savePlan(form, settings)` is
  given the file as it is and writes what the form changed field by field over the file's copy
  (`terminal/src/app/remote-form.mjs`); `coding connect` does the same.
- **Backups**: the file before each change of the services (settings.json's `remote`/`remotes`), and profiles.json
  before each change, in `<home>/backups/settings|profiles/`, the newest 20 (`keepCopy`, `readCopies`).
- **Windows stay in step** (`terminal/src/app/saved-services.mjs`, App.jsx): every 2 s a window whose settings.json
  changed takes the services from it (`followSaved`: its own service keeps its model and on/off), and a service it
  knows that the file lost is written back with a warn line (nothing removes a whole service on purpose). At a
  window's start (`repairNow`, `repairServices`): a service settings.json lost that profiles.json still uses, or a
  Claude key still kept, comes back from the newest backup that has it, else from the profile; a key's end that is
  not the key kept is set right; a key named but not kept is said. `AGENTIC_SERVICES_REPAIR=off` in the tests.
- **Keys** (`models/runtime/remote.mjs`): `keyStore()` is the Keychain only for your own home (`isRealHome`,
  `REAL_HOME` in registry.mjs) or with `AGENTIC_REMOTE_KEYSTORE=keychain`; a copy with a home of its own keeps its
  keys in its key file and reads yours from the Keychain when it has none (`readsYours`: never in a test run, nor with
  the key file asked for or `AGENTIC_YOUR_KEYS=off`). The benches' throwaway homes still reach the Claude API so.
- **Previews** (`seedCopy`, cli.jsx): a window (not `coding -p`) whose home is not yours and has no settings.json yet
  starts with your services and profiles.json, copied once; it says so in one line. `AGENTIC_SEED=off` for a preview
  that must start empty (screens drawn on stand-in models).
- **Tests**: `terminal/test/saved-services.test.mjs` (each old path, the form, eight processes at once, the backups,
  following and writing back, the repair on their own case, the key store of a copy, a preview's home, and the real
  window: Save only keeps the Claude API saved elsewhere, and one another window dropped comes back).

## Its own window (12 Oct 2026)

- **What and why.** The owner, on a screenshot of `coding`: "why is it still the terminal? didnt we change the entire
  ui?" (the design rounds of that day had only drawn it). Their picks: Tauri, everything the terminal does, the window
  in the terminal's place, see it running before a push. The design is `docs/design rounds/agentic-coder-window-design-2026-10-12.html`.
- **How** (`terminal/src/window/`): `coding` in a terminal (cli.jsx, `windowWanted`: a Mac, the window built, not
  `--terminal`, `-p`, `--bg`, SSH, tmux, `AGENTIC_WINDOW=off` or the tests) starts the window server (`server.mjs`
  `runWindow`), which runs the real app in a pretend terminal (as the keeper does) with `AGENTIC_WINDOW_SOCK`, so every
  redraw also goes out as data (`bridge.mjs`, called last in App.jsx's render; only what changed is sent): the
  conversation through the app's own grouping (`printedOf`) as view items (`view.mjs`), the turn under way, the prompt as
  typed, the open menu, a permission question, the mode and the model. A panel the window has no view of its own for
  (`PanelArea`: the pickers, /btw) and the full-window screens (/agents' tree, /loop's board) go as the app draws them
  (ANSI rows), and before the app draws as data (the folder question, the safety check) the window shows the pretend
  terminal's screen (`vt.mjs`). So everything the terminal does works in the window from the start. The page
  (`ui.html`, design 2) sends keys as the terminal would and clicks as actions (a task row opened, the mode, a
  conversation resumed). It is served on 127.0.0.1 with a key in its address; the bridge's socket is the user's own (0600).
- **The window** (`terminal/app/window/`, Tauri 2, `bun run window` builds it into `<home>/app/Agentic Coder Window.app`;
  needs Rust. Since 18 Oct 2026 `coding` builds it by itself from GitHub's main on a Mac with Rust, the first time
  too, in the background, and again whenever main changes it; the stamp `Agentic Coder Window.app.tree` names the
  version, `build/window.failed` a build that failed, which is not run again until main changes it; without Rust a
  line says how, and `AGENTIC_WINDOW=off` turns it all off): one webview on the server's page, its title bar drawn by the page under the Mac's own lights (a
  capability lets that page move its window). Closing it ends the app as closing its terminal did (it saves first); the
  app ending closes it. `coding window [--folder <path>]` opens one with no terminal (the Agentic Coder app and the
  window's "Open another folder…" use it); `coding --terminal` keeps the terminal.
- **The pill beside the model** (12 Oct 2026; the owner, on a screenshot of the window: "add another info pill, to
  the right of the model in the top center to show the api usage like before"; of two designs drawn on the real page,
  `docs/private/design rounds/agentic-coder-window-usage-pill-2-designs-2026-10-12.html`, their pick "option 2 and
  ensure remote models from another service show context and memory here / same for local models / since those are
  free"). On the Claude API (`usageOf`): a fuel line and the footer's words, "$43.16 left of $200" in its tones; a click
  drops a card (the /usage card's sections drawn by the page, Open /usage for its keys). On a free model (`meterOf`):
  the context used (amber at 70%, red at 85%) and the memory, the Mac's for a model on this Mac (pressure colours, what
  the model holds) or the service's GPU from Ollama's /api/ps (amber while it spills onto the CPU); its card adds the
  speed, Compact now and Switch model. The model's pill stays in the middle (the usage pill hangs off its right), and a
  narrow window drops the buttons' words, then the pill's details, then shortens the model's name (`fitBar`): before,
  the left buttons ran into the model's pill under about 1,290 px.
- **Tests**: `terminal/test/window.test.mjs` (the screen, the view items, when it opens, the bridge's changes and
  actions, the pill's numbers, and the server with a stand-in app: its key, the state, keys back, the end). The app
  tests keep the terminal (`AGENTIC_WINDOW=off` in test-env.mjs).

## ssh from a command (18 Oct 2026)

- **What and why.** The owner, in Bypass on Qwen3.6 on their service: "log in to the server: ssh root@<server>, just
  run the command. the mac should go once you enter that into the terminal", and "it gets stuck". Their saved session
  showed three causes: the Bypass note's "Still refused: secrets … .ssh" sent the model into 42 s of arguing with
  itself whether it might run ssh at all; the fence denied all of ~/.ssh, so ssh could not read its own known_hosts
  and every server failed with "Host key verification failed"; and the hint after it blamed apps and running services,
  so the model told the user to add the server's key, which was already there.
- **The fence** (`sandbox.mjs`, open profile only): after the deny of ~/.ssh, ssh's public files are readable again
  (`SSH_PUBLIC`: config, known_hosts, known_hosts2, config.d/, `*.pub`). Keys stay closed to every command, ssh
  included, and nothing in ~/.ssh is written, so ssh logs in through the Mac's ssh agent. Outside Bypass the network
  stays closed to commands, as before.
- **`tools/ssh.mjs`**: `keysReady` (an agent with no key, after a restart, gets the keys whose passphrase is in the
  Keychain: `ssh-add --apple-load-keychain`, once per app, as the owner's own first ssh does with UseKeychain;
  `AGENTIC_SSH_KEYS=off` in the tests); `sshLogin` (a bare `ssh [options] <server>` runs as a login check with
  `-T -o BatchMode=yes -o ConnectTimeout=15` first, so nothing waits on a keyboard; commands get none here, so a bare
  ssh logged in and straight out, printed the welcome text, and the model took its next command for one on the
  server); `loginAnswer` (who and where, and that every command goes through `ssh <server> '<command>'`); `sshHint`
  (fenceHint asks it first: closed outside Bypass, a changed server key, a server never seen, a locked key, a
  password, a refused key, an unknown name, no answer, each with what to do or what to Ask, never a password).
- **A signed commit** (`tools/ssh.mjs` `signingReady`, 6 Dec 2026, the owner: "fix the errors"): git signs a commit
  through ssh-keygen (gpg.format ssh, commit.gpgsign), which asks the ssh agent for the key and opens the key's file only
  when the agent lacks it. After a restart the agent had lost the key (one with no passphrase is not in the Keychain, so
  `--apple-load-keychain` never brings it back), no command opens a key file, and the app's own commit ended at
  'No private key found for "…"' and "failed to write commit object": it handed the owner five commands to paste.
  Before a command that writes a commit or a tag (`signsWithGit`: commit, merge, pull, rebase, cherry-pick, revert,
  am, tag) the app gives the agent the one key git's settings name (`signingKey`: a file in user.signingkey, not a key
  written out there), with `ssh-add --apple-use-keychain`, never asking for anything; an agent that holds it already is
  left alone, and a key it would not take is tried once per app. `signHint` (fenceHint asks it first) tells the two
  failures apart: the agent lacks the key (what the user types once), or git could not read the public half. The
  normal fence reads `~/.ssh/*.pub` too, and nothing else there: every signed commit outside Bypass had ended at
  "Couldn't load public key". Tried for real through `runCommand` in a scratch repo, both fences: refused before, a
  good signature after. `AGENTIC_SSH_KEYS=off` in the tests, as for `keysReady`.
- **The note** (`agent-said.mjs` `SSH_OPEN` in BYPASS_OPEN and SELF_OPEN): ssh, scp and rsync log in with this Mac's
  saved keys; what stays refused is opening secret files yourself; a git push asks first (the note had said refused).
- **A request that names a server** (`sshNamed`: `ssh user@host` or an address, not "ssh into it") carries a line
  (`sshNote`, `turn.ssh`, agent-notes.mjs): in Bypass, run it with Bash as typed; elsewhere, tell the user it needs
  Bypass. With the fence fixed and only the note, Qwen3.6 still thought past 4.1k tokens, then wrote "I'll run the SSH
  command" with the command in a shell block, promised a password prompt and ended (`commandInText` misses a block
  with words after it). An answer in Bypass that ran no ssh goes back once (`turn.sshRan`, agent-answer.mjs, the
  next-step hook). With both, the same request on the real service: 42 tokens of thinking, ssh run, "Logged in".
- **`coding -p --mode <mode>`** is the run's mode now; it was read and then left out (only a loop's run had it).
- **Tests**: `terminal/test/ssh.test.mjs` (the parts, the Bash tool with a stand-in ssh on PATH, the line and the
  send-back on a scripted model), `sandbox.test.mjs` (the profile, and sandbox-exec reading the public files and not
  a key), `app-permissions.test.mjs` (`-p --mode`).

## Nothing left running (18 Oct 2026)

- **What and why.** In Bypass, Qwen3.6 wrote a page to the Desktop from this folder; the app ran the whole suite after
  it (3 to 6 minutes), its 2-minute limit cut the run off twice, and the apps those tests had started in terminals of
  their own ran on with their stand-in model servers (43 programs), beside five stand-in MCP servers of worktrees' runs
  up to five hours old. Inside the fence `ps` cannot start (/bin/ps is setuid), and a sandbox cannot signal another's
  programs, so the sweep found nothing and removed the folders they could have been found by. The owner, asked how to
  prevent it, picked all four parts.
- **A file outside the project** (agent-step.mjs) counts as away whatever let the model write it (Bypass too), so the
  project's tests do not run for it.
- **The check runs the tests for the change** (agent-answer.mjs `changeTests`; flows/localize.mjs `coveringTests`,
  `COVER_MAX` 5; agents-run.mjs `coveringCommand`, which now takes several files and keeps `bun run test`'s own
  script): the test files the change wrote, then those named after a changed file (only when their imports reach it, or
  cannot be read), then those that import a changed file, then those one file further; the whole suite when none does.
- **A command cut off takes everything it started** (tools/run.mjs `startShell` puts `AGENTIC_COMMAND=<app pid>-<n>`
  in each command's environment; `markedProcesses`, `signalCommand`): its time limit, esc or a job stopped
  (jobs.mjs) signal the group and every program carrying the mark, and their children, found with `ps -E` from the app
  (outside the sandbox). A command that ends by itself keeps what it left running (a server it meant to start).
- **The tests' clean-up works inside the fence** (test-tmp.mjs): `procTable()` reads the process list from macOS
  through Bun's FFI (libproc and sysctl KERN_PROCARGS2: arguments and environment) when ps is refused; a folder whose
  programs cannot be listed or refuse the signal is kept (`cleanRun` `left`); and the sweep stops the programs of runs
  that ended whether their folder is there or not (`strayProcesses`: TMPDIR, or an orphan's working folder, in a run
  folder under the sweep's base whose test processes are all gone). What could not be stopped is said in one line.
  `bun run test` sweeps at its start and end as before, and a Terminal opening (the launcher's `on_open`) runs the
  folder's `test-tmp.mjs --sweep` too, outside any sandbox.
- **Stand-ins end with their test** (`terminal/test/end-with-run.mjs`): fake-mcp.mjs as a program and
  fake-llama-server.mjs look every 2 s for the test process their run folder names (TMPDIR, working folder or path)
  and end when it is gone; pty.mjs's wrapper has a watch that ends its group (script(1), so the app's terminal hangs
  up) once its test process is gone.
- **Tests**: agent.test (Bypass writes away run no tests; the covering files, else the whole suite), agents-run.test
  (the covering command), jobs.test (a cut-off command and a stopped job take a program in its own session along; one
  that ends keeps it), test-tmp.test (the process table, inside the fence, the stray sweep, the folder kept),
  end-with-run.test, app-hangup.test (a driver killed outright: its app ends), update.test (the Terminal-open sweep).

## The design system: look, guide, bank of whole pages, styles (18 Oct 2026)

- **What and why.** The owner: "i want to drastically improve / optimize the Agentic Coder Design System"; their picks
  (plan A, every model the same): a project's DESIGN.md read first (else theirs, `DESIGN/DESIGN.md`), `/design init`
  writing one from a project's styles, one short guide on every design request (`terminal/rules/DESIGN-GUIDE.md`),
  a bank of whole pages picked by kind, a look-and-fix round with four pictures (desktop and phone, light and dark)
  scored on six points, and "Not quite" kept as a rule. `terminal/src/agent/design-system.mjs`, `systemNotes`.
- **The bank works, not only looks** (the owner: "add more design examples … make its designs better functionally
  and mechanically"). The bank is private (`docs/private/design examples/bank/`: `src/<kind>/<id>.html` with
  `/*BASE*/`, `src/base.css`, `src/meta.json`; `bun build.mjs <repo> [--only ids]` writes the pages, their four-way
  pictures and `bank.json`, and runs the layout check WITH the click pass). 19 of its first 40 pages had buttons that
  did nothing and 26 had no script, while models copy them; now every control does what it says (filters, search,
  sort, pager, dialogs that check their fields, Undo, real CSV and .ics files, keys), 54 pages over 21 kinds (cards,
  calendar, chat, docs, gallery, game, tool, article added), and a kind's `general` page wins a tie.
- **What a model gets of a page** (`bankNote`): what it is for, its outline, **how it works** (meta.json `works`),
  the skeleton, **its script** whole when it fits (`SCRIPT_CHARS`), and the base styles once (`base.css`, marked in
  each page as `/* base: … */ … /* end base */`, `BASE_RE`). Before, the base CSS sat inside the skeleton and took
  5,500 of its 6,000 characters: a model saw about 250 of the page's own markup. A model under 64k gets a shorter
  skeleton, a script only under 1,500 characters and a pointer to `base.css`.
- **The guide's "Make it work"**: every control does what its label says, one list and one state drawn by one
  function, forms checked on submit with the message beside the field, `<dialog>`, keys, zero results with a way back,
  and `[hidden] { display: none !important }` (the bank's base has it: a class setting display had kept hidden panels
  in sight).
- **Styles** (the owner's "taste cards for specific styles"): `DESIGN/styles/<id>.md`, a DESIGN.md each, with
  `words:` (and optional `pictures:`, `links:`) in the front matter (`readStyleCards`, `pickStyle`: the earliest word,
  the longer at one place; "dark mode" and "clean up" never pick one). A request that names one gets it in the
  look's place, with the user's rules (`styleNote`); the cards' own look card is then left out (agent-notes.mjs). Ten
  shipped privately: editorial, terminal, playful, brutalist, neon, swiss, earthy, luxury, retro, enterprise.
- **The layout check, sharper** (`terminal/src/flows/layoutcheck.mjs`, found building the bank): text cut off with an
  ellipsis counts only where it shows (`view`); text partly hidden by a box around it that does not scroll is a cut
  (`cutBy`: a toolbar given a class the base styles made 8 px tall); the click pass counts a file picker opened as
  done, closes a dialog a click opened (a modal makes the rest inert), names an icon button by its aria-label, finds a
  button the page drew again by its name, and does not call the choice already made (aria-pressed, -selected,
  -checked, -current) dead. Tests: `design.test.mjs`, `design-system.test.mjs`.

## Tool calls that land (19 Oct 2026)

- **What and why.** The owner: "can we make the agentic coder tool calling better?". Measured on their saved
  conversations (84 in three weeks, 3,930 tool calls): 101 turned back by the app, 121 commands failed. Replayed
  against the code of that day, most of them were already fixed (the fence's code-not-path of 1 Oct, `shellText`
  of 8 Oct, the folder's own path of 9 Oct, `(?i)` of 8 Oct); four kinds were still open. Their picks: all four,
  build, test, push.
- **An Edit that matches exactly** (agent-step.mjs): an old_text found in the file exactly as written (once, or
  every one with replace_all: findEdit's `how` 'exact' or 'all', which prepare now passes on) goes through without
  a Read, and the file counts as read. 16 of 45 refused Edits were "Read … first" of files read or written before
  the conversation went to its notes, which forget what was read. A near match (spaces, indent, a typo) still
  needs the Read. A change already in the file (findEdit `done`) is a step of its own kind, `done` ("already made,
  nothing to change"; rail.jsx, window/view.mjs), not an error.
- **A missing parameter opened for it** (agent-step.mjs rereadCall, qwen-raw.mjs `givenParams`, client.mjs
  rawQwenCall `given`): asked for a Write again in raw mode, Qwen3.6 wrote its path and closed the call, three
  times in one conversation (logs/qwen-reread.jsonl). Now what did arrive is written as the call's parameters and
  the missing one opened (`<parameter=content>`), so what the model writes next is that text.
- **Ten minutes for test runs and builds** (tools.mjs `longRun`, `LONG_SECS`): a command that runs tests
  (`runsTests`) or builds (`BUILDS`: npm/bun run build or check, cargo, make, xcodebuild…) gets 600 s unless the
  call names its own time. 13 of the 17 commands cut off at 2 minutes were whole test runs (4 to 5 minutes here).
- **A server on this Mac said plainly** (sandbox.mjs fenceHint, `LOCAL_SERVER`): in Bypass, a connection refused
  by the fence (psql to its socket or 127.0.0.1, EPERM on connect) says every host, port and socket is closed and
  to give the user the command to run; psql had been tried ten times in one conversation.
- **A whole file pasted instead of saved** (agent-answer.mjs, agent-step.mjs `pasteToWrite`, `pastePath`;
  agent-said.mjs `wholeFilePasted`, `firstFence`; 19 Oct 2026, the owner's pick "Force a Write only, on the first
  pasted file"). Qwen3.6 on a service answered a page request with the whole HTML in a fenced block and never
  called Write; the app's two words-nudges (the page/plan one, the "make the change" one) did not move it and the
  request's 11–15 minutes went to re-pasting, ending "Nothing was changed". Now, on the FIRST reply that holds a
  whole file (`wholeFilePasted`: an HTML document, or ten lines or more) with nothing written, for a page or a
  named-file request, the app opens a Write for it in raw mode with the path filled and `content` opened (the
  lost-Write machinery above), so what the model streams next is the file's body, and saves that. The path is the
  name the request gives, else the pasted HTML's `<title>`, else the request's first words (a page is `.html`).
  Only where raw mode fits (a Qwen 3.5-family Ollama service); elsewhere the words-nudges still run. The huge
  pasted block is dropped from the conversation once the file is on disk.
- **Tests**: agent.test (the Edit without a Read, a change made already, the server hint), qwen-reread.test (the
  opening, a Write with only its path, and a whole file pasted then saved, on the stand-in Ollama), jobs.test
  (`longRun`, a build past the limit).

## The UI sweep (19 Oct 2026)

- **What and why.** The owner: "can we ensure the ui is 100% functional? i want to make sure everything works". The
  window audit of 15 Oct clicked the page against a stand-in app; this sweep drives the REAL app in the real window page
  (server.mjs + ui.html) in WebKit, on a stand-in Ollama service whose main model follows a short script per request
  (Read, a command that asks, an Edit that asks, a plan, streamed thinking, a long answer, its own question), with
  `open`, `osascript` and `pbcopy` stood in for: every title-bar control, the start page's cards, the / menu, the
  panels, every slash command, paste and a dropped file, the hub's eleven tabs with their safe controls clicked, /update,
  a narrow window and /exit; and the same commands in the terminal app at 120 × 64 with the owner's look (the Menu, the
  bot, grouped steps). Its scripts are private: `docs/private/ui-sweep-2026-10-19/` (`bun sweep.mjs [phases]`,
  `bun tsweep.mjs`; never against the real home: everything is a throwaway, nothing seeded).
- **What it found, and the fixes.** (1) The save as a reply ended ran before its answer and end line were drawn
  (`pushFn` adds items a microtask later, and `sessionRef.current.items` follows only after the render), so every
  conversation opened again (Chats, ⌘K, /resume, the start page) showed it without its last answer, in the terminal
  too: what is pushed and not yet drawn rides on the conversation (`pending`) and `saveNowFn` saves it.
  (2) The THINKING and ANSWERING boxes and the task row under way took 0 of 8 clicks at a person's speed while a reply
  streamed: the live part is drawn again with each state (up to 30 a second), the box pressed was gone by the release,
  and WebKit then sends no click at all; their toggles act on the press (`LIVE_TOGGLES`, pointerdown). (3) A reply
  stopped or interrupted ended "for 1s · done" in the window: the end line says why, as the terminal's does (view.mjs
  passes `text` and `left`). (4) A message sent while a reply worked showed nowhere in the window: the status line says
  "⏵ Queued: …" then too. (5) The line under the title named the mode by its id ("ask", "edits"). (6) The first
  /permissions built the picture helper with the Swift compiler to fill its Screen row, holding the whole app
  (`screenAccessKnown`, `mediaToolBuilt`: "not checked yet" until it is built). (7) Help's first line said the hub's
  default model ran "on this Mac" whatever the window ran on, and Weights asked whether the window was still running
  when it simply had no model file. Checked and fine: every other control, command, panel and hub page; a /settings
  row opens on a second click (the first picks it, the pane beside it says what it is), by design.
- **Tests**: app-step-save.test (the save as a reply ends, and the conversation opened again), window-page.test (a
  stopped reply, the Queued line, the mode's name; the THINKING box under a held press while it streams), screen.test
  and screen-known.test (the Screen row without a build), app-permissions.test (its row says "not checked yet").

## Bonsai 2 9B on this Mac's Ollama (27 Oct 2026)

- **What and why.** The owner ran Bonsai 2 9B (PrismML's ternary Qwen3.5 9B, `ollama pull bonsai-2:9b`) as the
  window's model on an Ollama service on this Mac, then asked "can we improve bonsai? can we improve our
  instructions?". Its two notes-page runs (the owner's test prompt) showed what went wrong: on the remote set it read
  the design guide as `DESIGN.md` three times and got "File not found"; after Writing the page again at 161 lines it
  read from line 258, then 400, and got an empty part; at 40 steps it ran out at 11 minutes; and its Save never added
  a note (it stored the new list and drew the old one), which no check caught: the click look saw the box close.
  Their picks: everything, the local instructions for Bonsai only ("Only Bonsai switches"), the sampling the tests
  back, the form check as part of the page check, build, test, measure, report.
- **Bonsai's own settings** (`models/runtime/remote.mjs` `OWN_REMOTES`, by the name the service knows it by): `rules:
  'local'` (prompt-files.mjs `rulesSetOf`: auto gives a model on a service the remote set unless its entry says local;
  settings.json `instructions` and `AGENTIC_INSTRUCTIONS` still win) and `startSteps: 120` (limits.mjs Steps per
  request's default; a saved row wins). /model's menu suggests 64k and 120 steps for it (`remote-suggested.mjs`, with a
  `source` of its own: measured here, not the ranks page).
- **On this Mac** (`onThisMac`, carried as `model.remote.here`): a service at localhost, 127.x or ::1, not over SSH.
  The remote set's opening then says "You run on this Mac, behind a model service" in place of HARNESS.md's "You run on
  another machine" (prompt.mjs `ANOTHER_MACHINE`, `ON_THIS_MAC`; a HARNESS.md edited away from that sentence is left as
  written). The flag is in the prompt's stamp, so a move between services builds the prompt again.
- **Two step-savers** (tools.mjs Read): a guide asked for by its name alone (`DESIGN.md` for `RULES/DESIGN.md`, any
  case; prompt-files.mjs `readNearPath`) opens it, and on any set a `DESIGN.md` or `DESIGN-GUIDE.md` the folder does not
  have opens the design guide the page checks score on (design-system.mjs `designGuide`); a Read whose offset is past
  the file's end says how many lines it has now and to read from line 1, as an error, instead of an empty part.
- **The form pass** (flows/layoutcheck.mjs `FORM_PROBE`, `FORM_PASS`, `forms()` in the probe): a pass of its own, beside
  the click pass, whenever clicks are on. It presses buttons (the likely openers first: new, add, create, +) until text
  boxes and a Save (save, add, create, post) show, types "Form check NNNN" into every box, presses the Save nearest the
  boxes and looks for the words on the page; they show nowhere, and no box still holds them (a settings form keeps what
  was typed), is "lost", said in plain words and sent back like the other findings; an error on that press is told as
  the click look's, once. `AGENTIC_FORM_CHECK=off` leaves it out (the Bonsai check's before side).
- **Practice task 29 clicked through** (`bench/tasks/29-notes-page/click-check.mjs`): headless Chrome over its debugging
  connection with real clicks, typing and keys (16 checks: the button, the box in the middle with the page dimmed,
  Cancel, Save and its card at the top with title, first line and date, Escape, reopening, dark mode, script errors,
  the browser's own errors too); check.sh runs it after its word checks (no Chrome: it says so and passes). It agreed
  check for check with a Playwright click test on four of Bonsai's pages. The task has a reference answer now
  (`reference/Desktop/notes.html`), so verify-tasks.sh proves the check both ways.
- **The Bonsai check** (`models/evals/tools/bonsai-check.mjs`, the Arena's `bonsai`, `/test bonsai`): task 29 on Bonsai
  through bench/run.mjs, thinking on, the page check on (`AGENTIC_DESIGN`, `AGENTIC_LAYOUT` on; practice runs have it
  off), 30 minutes a run, twice before (`AGENTIC_INSTRUCTIONS=remote AGENTIC_FORM_CHECK=off`) and twice after; each kept
  page clicked through. Holds when after passes at least as many click checks in all and as many runs. Not measured
  yet: the first run (after, 120 steps and 64k confirmed in its opening lines) was stopped part-way when the owner
  said to push and stop.
- **Sampling, measured first** (a probe outside the app: Bonsai's own page with the Save bug, "find the cause and fix
  it", the fixed page clicked through): with thinking on it found the cause (the list it draws from is never updated)
  on Ollama's own values and on Qwen's for precise coding (temperature 0.6, presence 0) alike, and its fix mostly broke
  the page (it assigned to the `const` it had made): fixed once in 5 tries on Ollama's values, in none of 4 on Qwen's,
  1½ to 4 minutes a try. With thinking off (about 25 s) it never found the cause, 0 of 6. Nothing backed a change, so
  Bonsai keeps the service's own sampling.
- **Tests**: remote-rules.test (Bonsai's set, its steps, a saved choice winning, `onThisMac`, the opening on this Mac
  letter for letter), remote-models.test (the suggestion), prompt-files.test (a guide by its name), better-tools.test
  (DESIGN.md, past the end), design.test (the form pass on Bonsai's slip, the page fixed, a settings form, a to-do,
  off), bonsai-check.test (the commands; the scores, page and record line from kept runs, in Chrome), and the lists of
  checks in arena.test, record.test and app-test-run.test.

## /tune: the model in use, tuned in one panel (27 Oct 2026)

- **What and why.** The owner, running Bonsai 2 9B (Qwen3.5 9B at 2 bits) on this Mac's Ollama: "how can i tune bonsai?",
  then "can u add a command to tune bonsai?". Its settings were there (/model's menu for a model on a service) but
  three steps deep; top-p, top-k and repeat penalty had no row (client.mjs could already send them), Thinking time was
  only `AGENTIC_THINK_BUDGET`, nothing gave a model instructions of its own, and an Arena run of a model on a service
  ignored its own settings. Their picks: the panel with a Test (of: auto-tune, panel + Test, panel, shortcut), the model
  in use, every knob offered (presets, Thinking time, top-p/top-k/repeat penalty, its own instructions), the Test on
  three short Arena tasks, kept in the app only (no Ollama copy of the model).
- **The rows** (`terminal/src/app/limits.mjs`): Preset (`PRESETS`: Coding 0.6 / 0, Maker's own, Steady 0.2 / 0; read back
  from the sampling rows by `presetOf`, Custom when they match none, never saved: `derived`), Top-p, Top-k, Repeat
  penalty ('own' or a value, sent as Ollama's top_p, top_k, repeat_penalty by `modelWithLimits`) and Thinking time (0 =
  auto: what the agent started with; `applyLimits` sets `thinkBudgetSecs`, and `AGENTIC_THINK_BUDGET`, where set, wins).
  They are `OWN_ROWS`, kept by model in the service's set-up (`remote.tuned`) like the rest, and `tune: true`: shown
  only in /tune (`shownLimits(…, { tune })`, `TUNE_ROWS`, under How it writes and Limits), so /effort and /model's menu
  keep their rows and places.
- **Its own instructions** (`remote.tuned[<model>].notes`, at most `NOTES_MAX` characters): `readLimits` carries them as
  `notes`, `modelWithLimits` puts them on the model as `ownNotes`, and the agent makes them the last part of the
  working instructions ("For this model", `instructionBlock`/`withModelNotes`): in the prompt it starts on, and again
  between tasks when they change (`loadChanges`, with a line). A save of the rows, Reset all and a switch keep them;
  `/tune notes <text>` sets them, `/tune notes off` takes them out, `/tune notes` says them; enter on the panel's
  Instructions row puts `/tune notes …` in the prompt box.
- **The command** (`slash-model.mjs`, `tune-cmd.mjs` `openTune`, `saveTuneNotes`, `startTuneTest`, each given the
  window's `self`, so App.jsx, at the readable limit, lists none of them): /tune opens
  /model's menu for the model in use with those rows (`pk.tune`); off a service it opens /effort and says why. In the /
  menu on a service only (`SERVICE_MENU`), after /jumptomac among the rows shown when there is room, so the 18 of an
  80 × 24 window are as they were; a command hidden there takes no room from the ones after it. Bonsai's suggested
  values are the ones measured on this Mac (64k, 120 steps: the section above); its sampling is left to you, as Qwen's
  coding values did no better there.
- **The Test** (t in the panel, or `/tune test`): saved first, then the Arena's set `tune` (`TUNE_TESTS` in
  models/evals/battle/store.mjs: p02 fix a bug, p03 a function with a test, p05 a question) on the model in use, with
  its rows as the run's settings (`cleanSettings` takes a model's rows now: `either`, 'own' or a number) and thinking as
  in the window; one line in the test record when the three end. A runner started before this code has no set `tune`:
  the three go one by one. **A remote model in the Arena runs as its window runs it** (run-one.mjs): its own rows and
  instructions under the panel's, and its sampling with them (before, its Modelfile's: Qwen3.6 ran at 1 and 1.5 in the
  Arena and 0.6 and 0 in the window).
- **In the hub too** (the owner: "add it to the web ui too"; their pick of the hub's Remote tab over Agentic Coder Web's
  Admin › Models): the model's 5 · Tune tab (remote.html `tunePane`) has the same rows (selects, each step's words from
  the server: remote-hub.mjs `tuneOf`), Thinking, its own instructions, Fill in the suggested, Save, Save and test on 3
  tasks (`/remote/tune-test`: the service must be the one in use, as the Arena runs only those) and Use shared.
  `/remote/tune` saves as /model's menu does (the moved rows with the ones it had, its Thinking, its Context in
  `contexts`, its instructions; a value off a row's steps is refused). A draft you have not touched follows what is
  saved. **An open window follows** within 2 s (app-watch.mjs `followOwn`, in the settings watch), in use from its
  next step, with its Thinking, said in one line; a Context saved there waits for its next load. The watch is set up
  once, so it reads the window only through what a render does not change (S.current's model, agentRef, limitsRef,
  remoteRef, settings, push, the setters): `self.agent` and `self.model` there are the first render's. A switch to
  another model never carries the last one's instructions (`relimit`, and `notesOf` in modelWithLimits).
- **Tests**: `terminal/test/tune.test.mjs` (presets, the rows, its instructions in the agent's prompt, Thinking time,
  Bonsai's values, the menu), `models/test/tune-arena.test.mjs` (the Arena's settings and set), `app-tune.test.mjs`
  (the real window on a stand-in Ollama: the menu, the panel, a preset and Top-k saved for it alone, /tune notes, its
  next request, a save in the hub reaching it, the Instructions row), `remote-hub.test.mjs` (the Tune tab's data, a
  save, a value refused, Use shared, the Test refused off the service in use) and `arena-remote.test.mjs` (a real run
  on a tuned model; the set `tune`). Not measured on Bonsai yet.

## Bonsai faster: what was read stays read (27 Oct 2026)

- **What and why.** The owner: "how do we make bonsai faster?". Measured through a logging relay in front of Ollama
  (one-off lines in the test record): on this M4 Bonsai 2 9B reads a prompt at ~210 tokens a second and writes at ~28
  (thinking the same); the instructions and tools are ~4.5-5k tokens, so a prompt read from the start costs 20-24 s
  before the first word, and a later step reads only what is new (0.2-1 s). A short side request does not push it out,
  and a bigger read batch (num_batch 2048) is no faster. In the window, a greeting went without tools (a text-only
  request: Ollama has no tool_choice, so client.mjs left the tools out), and the template puts the tools at the top, so
  the next message read all 5,016 tokens again (24 s). Their picks: the tools on every turn for every Ollama model, no
  thinking for small talk, and the side jobs on Bonsai.
- **What changed.** client.mjs `streamOllama` sends a model's tools with toolChoice 'none' too (a caller catches a call
  made anyway: chat() keeps a plain greeting, the notes ask once more with none). `chat()` asks with no thinking on an
  Ollama service, where the switch is the request's `think`, written where the answer starts, so the next message still
  reuses what was read (measured); on the Claude API and this Mac's server it stays as it was (the switch sits higher
  there). The window, three short messages: 15.8 s, 32.4 s, 15.4 s before; 23.9 s (the tools read once), 7.8 s, 9.5 s
  after. The owner's Side jobs profile (Fast) was llama3.2:3b on the droplet, which the service does not have, so every
  saved note and request sort failed there; it now points at Bonsai (profiles.json, not the repo).
- **Tests**: `terminal/test/remote.test.mjs` (the tools on a text-only request; a greeting with no thinking and the next
  message's tools and system prompt).

## Bonsai: sorted on your words, no tries, the cache kept (28 Oct 2026)

- **What and why.** The owner: "how does agentic coder / bonsia handle cache? are we fast as we can be?". Measured from
  Ollama's own log of their session (it runs llama.cpp's server inside: one slot, a prompt cache in memory that
  brings a conversation back after a side job, and context checkpoints, as Qwen3.5 is hybrid): a step reads only what is
  new, but 47.9 of 65.7 minutes went to the focused paths' tests, drafts and 8 tries (none passed; Ollama runs them one
  after another), "analyze the folder deeply" was sorted a Security bug because the dropped folder's file list was
  sorted as the request, the conversation was read from scratch after the tries (41 s, 92 s), and the first step of
  the next message read the whole last answer again (18,659 tokens, 132 s): the app took the request's notes off it,
  and Ollama's qwen3.5 renderer drops an answer's thinking once a message comes after it (3,407 → 1,132 tokens in a
  stand-in conversation, the cache matching the first 871). Their picks: the first three fixes below, not a thinking cap.
- **What changed.** `ownWords` (flows/words.mjs) leaves what a dropped or @-named file or folder brought in out of the
  word rules (`routeByRules`), the model's sort (`route`), the bug kinds (`sortBug`) and the skills' words (`pickSkill`).
  A model on a service goes straight to step by step (agent-work.mjs: `!this.model?.remote`; first Bonsai's own
  `focused: false`, made general the same day, the owner: "can we make all of this general fixes?"): the other service
  models let the model decide, where the focused paths never ran.
  `bakeTurnNotes` runs for any model on a service, not only on the remote set. `warmNext` (agent-model.mjs): after an
  answer that thought, on an Ollama service, the conversation goes once as the next message will send it (a stand-in
  message, one token, the last step's tools, thinking and effort), so the service reads it while the owner reads; the
  next message aborts it (what was read stays read); `AGENTIC_WARM_NEXT=off` turns it off (test-env.mjs does).
- **Tidying late in a request, early between messages** (the same day, their pick "Tidy between messages"; replay 2 had
  dropped an older read at 45k of 64k and Bonsai read all 40,145 tokens again, 262 s). agent-said.mjs `LATE_AT` (0.95)
  and `TIDY_EARLY` (0.18): the step loop and chat() call `fitContext(signal, { at: this.roomAt })` (agent-room.mjs
  `roomAt` = the later of Trim at and LATE_AT), and the reply's own room (agent-model.mjs maxTokens, agent-answer.mjs's
  room-up) and the thinking room follow the same line, so a reply late in a request is not squeezed to 2,048 tokens.
  At the end of an answer, before the read-ahead, `tidyBetween()` tidies from Trim at less TIDY_EARLY (60% at the
  default) down to TRIM_TO, emptying and dropping only (no notes, no summary: those cost a model call and start the
  conversation over); its notes end "between messages". `fitContext()` called alone keeps Trim at, as before.
  For every model: on Ollama the read-ahead reads the tidied conversation while you read; elsewhere the next request
  reads it once, as a tidy mid-request did, but at a message's start.
- **Lost file writes** were not rescued: Ollama's parser drops the whole call, so nothing reaches the app to read, and
  a retry in raw mode (qwen-raw.mjs) writes the file again in the same time as the LOST_CALL retry does.
- **Measured**: the replay of the two requests (a copy of the folder, their settings at 64k, a 90 s pause between) and
  the page `docs/tests/bonsai-before-after-2026-10-28.html`, built from `models/remote/results/bonsai-before-after-2026-10-28/`.
- **Tests**: `terminal/test/bonsai-cache.test.mjs` (the sorting, no tries on a service model and tries on this Mac's,
  the notes baked, the read-ahead's messages and settings, the next message stopping it, none without thinking; the
  request's 95% line and the between tidy, a reply's room late in a request, the read-ahead reading the tidied one).

## Helpers on a smaller model, and the helpers panel (28 Oct 2026)

- **What and why.** The owner: "add a way to use sub agents? so bonsai 9b can use bonsai 2b or 4b as sub agents?", then
  "make a tool / skill to use sub agents anyway … ensure the ui updates, show me a live design". Bonsai 9B (the local
  set, App) was never offered the Agent tool: `agentsOn` wanted the model to decide, the Claude API, or a helper file
  (remote set only). Their picks: real sub-agents, the 2B and 4B both usable for helpers or side jobs, the live design's
  "2 · Helper panel" (`docs/design rounds/agentic-coder-helpers-on-a-smaller-model-2-designs-2026-10-28.html`), a
  `/subagents <model>` shortcut beside /profiles, build, test, push. Ollama's library has bonsai-2:2b (911 MB), :4b
  (1.6 GB), :9b (3.2 GB) and :27b (8.3 GB; it does not fit beside the others on a 16 GB Mac).
- **The Agent tool for any model whose helpers run elsewhere** (agent.mjs `helpersElsewhere`, in `agentsOn`): the
  window's profile router is active and `router.helper('helpers', …)` names a model other than the conversation's.
  Looked at once a conversation (`helpersAway`, keyed by `conversation`), so the tools and the prompt stay put;
  agent-start.mjs rebuilds the prompt once when it flips, with a note "Helpers on <model>: …". On either set the Tool
  use lines then end with `HELPER_LINE` (prompt.mjs `helperLine`). The helper itself already followed the profile
  (followProfile, ai `helpers`). `coding -p` has no router, so nothing changes there.
- **The helpers panel** (`terminal/src/app/helpers-panel.mjs` rows, `helpers-panel.jsx` view, over the prompt under
  the loops line in screen.jsx): runHelper emits `helper` ({ id, kind, model, steps, last, started, done, secs,
  reason }) at its start, each step and its end; AutoSave emits `side-job` for the memory note on the model it goes to.
  app-run.mjs keeps the rows (`withHelper`), ticks each second while one shows (a finished row stays `KEEP_DONE_MS`, 6 s)
  and on an Ollama service reads `/api/ps` every 3 s (models `ollamaLoaded`) for the memory line. App.jsx is untouched.
- **/subagents <model>** (`terminal/src/app/subagents-cmd.mjs`; /subagents is typed only, alone it opens /profiles on
  its AIs group): on a model on a service, the model checked against the Ollama service's list, then profiles.mjs
  `helpersTo` uses or makes "Helpers · <model>" on Main's server and points `ai:helpers` at it; the conversation looks
  again at its next message. Side jobs stay a /profiles row.
- **A helper on the same service names its model on each call** (runHelper `awayHere`; found by the check below):
  moved by its profile, a helper connected its model at the conversation's own address, and the app keeps one
  endpoint, so one model, per address (`setEndpoint`). After a 2B helper, 9B's answer and its next message came from
  2B; and that connection asked Ollama for its own context (64k), which on a Mac with 2.2 GB free let 9B go. Now when
  the helpers' profile is on the conversation's own Ollama address, the helper goes as a helper file's Model line does
  (`ownUse`: the model, 32k, kept 30 min; no router). A profile on another server still moves it there. The panel
  names `ownUse`'s model first (it had named the conversation's).
- **The Bonsai helpers check** (`models/evals/tools/bonsai-helpers.mjs`, the Arena's `bonsai-helpers`; page by
  `bonsai-helpers-page.mjs`): one question about a copy of `terminal/src/app` (outside any repo), asked with helpers
  on `--helper` (4B by default; profiles as /subagents writes them, the window's router lent the connection) and then
  by 9B on its own; every reply's own Ollama figures, `/api/ps` every 2 s, eight checks. Left to itself (28 Oct, 4B and
  2B) 9B was offered the Agent tool and searched itself; `--ask` ends the question with "Hand the searching to a helper
  with the Agent tool." so the helper is measured. Its home is a throwaway one (checked before anything is written).
- **Better helpers on the smaller model** (28 Oct 2026, the owner: "what can we fix to make the sub agents better?";
  their picks: all four, build, measure, show). From the check's runs: 9B read the report's files again itself (8
  replies, ~70 s of 218), never handed a search over unasked, a 2B report named a function that is nowhere and a line
  past a file's end, the helper read 9B's whole instructions, waited 15 s to load, and re-read its conversation once
  mid-run (21.7 s). Now, for a helper on a smaller model of the conversation's own service (runHelper `small`):
  - **Proof and a check** (`terminal/src/agent/helper-proof.mjs`): `checkReport` reads every file:line a report cites
    (and the names it gives: backticks, calls, camelCase / CONSTANT_CASE words) from the files; a cite a few lines off
    shows the line the name is really on (its definition first) and what it was cited as. A report naming a file, a
    line or a name the project does not have is sent back once (`recheckNote`); the lines, and anything still not
    confirmed, go under the report (`proofBlock`). Any helper on a model of its own that only reads gets it.
  - **Handed first** (agent.mjs `handFirst`, called in work() before the reading ahead, the app steering only): a
    question about the code (not a request for work) is searched by an explore helper before the first step, as an
    Agent call in the conversation; the reading ahead of named files is skipped then. `HELPER_LINE` says to search with
    the Agent tool first. It said to trust the lines it brings, and the proof block "no need to read them again": in
    three runs 9B took 2B's wrong answer to the hard part every time (2 of 3 right before), so neither says so now.
  - **Lighter and steadier**: `smallHelperPrompt` (agent-said.mjs `SMALL_HELPER`: where it works, three tool lines, the
    helper part, and for an explore helper "cover every part, copy each line you found") in place of the conversation's
    instructions (2B's first prompt 6.5k → 2.6k tokens). A helper that only reads (no Edit, no Write) is no longer sent
    back for saying it is done with no file changed (agent-answer.mjs `onlyReads`): on Ollama's Qwen3.5 template a
    send-back drops the earlier thinking, so the helper read its whole conversation again (14.5 and 21.7 s). Thinking
    stays as the conversation has it: tried off, 2B's reports answered one part of two and 9B searched the rest.
  - **Loaded ahead, the main model first** (agent-start.mjs `warmHelper`, `loadMainFirst`): when the Agent tool comes
    with a conversation's first message, the conversation's model is loaded, then the helpers' at 32k for 30 min, not
    awaited; `handFirst` waits for the main one. In the other order Ollama predicted 9B at 6.4 GB with 5.1 free and let
    2B go. `AGENTIC_WARM_HELPER=off` (off in test-env.mjs).
  - The check's runner also keeps what 9B did after the report (`afterHelper`), re-reads (`rereads`: a prompt shorter
    than the one before on the same model) and the helper's own notes.
  - **Measured** (`docs/tests/agentic-coder-subagents-before-after-2026-10-28.html`, 13 runs of the check on 2B; raw in
    `models/evals/results/subagents-ab-2026-10-28/`, its builder beside them): the question goes to the helper unasked
    (before: never), the helper waits 1.1 s to load (8.3), no re-read inside it, both models stay loaded when the Mac
    has the memory; but 9B checks the report itself (13 replies after it), so a request with helpers took 281 s against
    159 before and about 155 for 9B alone, and both answers were right in 50% (33% before). On this Mac a 2B helper does
    not make 9B faster on a question; it keeps 9B's conversation smaller only when 9B trusts it, and then 9B copied 2B's
    mistakes.
- **Tests**: `terminal/test/helpers-panel.test.mjs` (the rows, helpersTo, /subagents, the Agent tool and its line once a
  conversation and never with subagents off, a helper's events on a stand-in model, a helper on the same service
  naming its model while the conversation's stays, the small helper's instructions, thinking and check, a question
  handed first, the model loaded ahead), `terminal/test/helper-proof.test.mjs` (cites, names, lines, what is missing),
  `models/test/bonsai-helpers.test.mjs` (the check's place in the Arena, its page, --rebuild).

## The hub's Bonsai tab: everything about Bonsai, live (27 Oct 2026)

- **What and why.** The owner: "can you create an entire ui, inside of the web page, to manage bonsai and everything
  related to it?". Their picks: a tab in the hub, Bonsai only, full control, and everything ("test arenas, weights,
  neurons, memory, tools, skills"); of four designs in two rounds (private: `docs/private/design rounds/
  agentic-coder-bonsai-tab-2-designs*-2026-10-27.html`), "3 · Map". Then, while it was being built: "allow me to have
  it open, have agentic coder open and working, and the bonsai page updating live".
- **The page** (`terminal/src/app/bonsai.html`, routes in `bonsai-hub.mjs`, `/bonsai` in the hub, the `/bonsai` command,
  `coding hub bonsai`): a chain of six parts (This Mac → Ollama → Bonsai → What it reads → Who uses it → How it does,
  keys 1–6), each opening its controls under it. This Mac: memory and what each context size saves, Keep loaded. Ollama:
  running or not and who started it, Stop · Start · Start at login, and its settings (flash attention, the memory's
  format, the default context) with Restart with these (asked in the page first). Bonsai: its build from its own file,
  its own settings, Thinking and instructions (the Remote tab's routes), and a layer's real weights drawn from the file.
  What it reads: the instructions it gets, each tool with its size and a switch, the skills and the memory, with buttons
  to their tabs (`open-tab` to hub.html). Who uses it: each AI's profile (the Profiles tab's routes) and its recent
  conversations. How it does: what it is doing now and its last requests, the speed test, the Tune check and the Bonsai
  check, the test record. It reads `/bonsai/live.json` every second and the whole page every 15 s.
- **Live** (`terminal/src/agent/activity.mjs`, client.mjs's Ollama branch): every request to an Ollama service, from any
  window, `coding -p` or side job, writes `<home>/activity/now/<pid>-<n>.json` while it runs (reading → thinking →
  writing, the tokens so far; at most every 700 ms and at each change of phase) and a line in
  `activity/requests.jsonl` when it ends (who asked: the conversation's words or the side job's name, `what` from
  flows/llm.mjs; Ollama's own read, written and loading figures; how it ended). A file whose process is gone is cleared
  when read. Best effort: nothing here can slow or fail a request. A window shows its requests there only once it runs
  this code (pushed, then /update).
- **Tools it goes without** (`remote.tuned[<model>].toolsOff`, `TOOLS_SWITCHABLE` and `cleanToolsOff` in limits.mjs):
  kept beside its own instructions (`readLimits` → `modelWithLimits` → the model's `toolsOff` → `agent.tools()`), for that
  model alone (`notesOf`), never Read, Edit, Write, Bash, Search or List. The window follows a change within 2 s
  (`followOwn`, one line).
- **Ollama, controlled** (`ollama-control.mjs`): status from the process on the port (lsof, then ps for its
  environment); Stop ends that process (launchd's when it is our LaunchAgent, `com.agentic-coder.ollama`); Start runs
  `ollama serve` in a session of its own with the settings as its environment, its output in `<home>/logs/ollama.log`;
  Start at login writes that LaunchAgent. The settings last used are kept as settings.json `ollamaServer`. Every action
  is refused in a test run unless the test names a stand-in (`AGENTIC_OLLAMA_CONTROL=test`), and with
  `AGENTIC_OLLAMA_CONTROL=off`. Another site's page cannot press anything (the request's origin must be the hub's).
- **The model file** (`bonsai-gguf.mjs`): found through Ollama's manifest (`OLLAMA_MODELS`, else `~/.ollama/models`),
  only its header read (the tokenizer's lists counted, not read), and a patch of one part's weights decoded on demand:
  Q2_0 (ggml type 42), blocks of 64 weights, a 2-byte fp16 scale then 16 bytes of 2-bit codes (0, 1, 2), low bits first.
  Which code is −1 and which +1 is not checked against Ollama's own code; the page shows the codes.
- **The speed test** (`bonsai-speed.mjs`; the page's button, and the Arena's **Bonsai speed test**,
  `models/evals/tools/bonsai-speed.mjs`, `/test bonsai-speed`, with a results page): two requests not streamed, the app's
  own instructions and tools with a first line of their own (so nothing is reused), then a later step, at the context it
  is loaded at, thinking off. The rule, written before the first run: both answered, the fresh prompt read in under
  30 s, the later step in under 3 s. Each page run is kept in `<home>/bonsai/speed.json` and recorded.
- **Tests**: `terminal/test/bonsai.test.mjs` (the activity files and lines, the client recording its requests, a made-up
  model file read and decoded, tools off for one model, the controls refused in a test, the speed test on a stand-in,
  the routes, /bonsai in the menu) and `models/test/bonsai-speed.test.mjs` (the Arena's runner on a stand-in: kept, read
  again, no service).

## The window's timeline: "7 · Smooth" (27 Oct 2026)

- **What and why.** The owner: "help me improve the ui / tools and thinking interface, on the agentic coder?". Their
  picks: the window only (not the terminal), see what it is doing now, a better thinking view and clearer tool results;
  five rounds of designs drawn by the app's own code on two real turns (private: `docs/private/design rounds/
  agentic-coder-window-steps-*-2026-10-27.html`), then "7 · Smooth", "keep everything here, not in the bottom chat box",
  and four fixes: web search keeps sources, a real time for every step, long turns split by plan, "tool calls" not
  "steps". Measured before: the row under way said "Working" most of the time, a Claude turn put 71 steps in one task
  row, 11 of 11 saved web searches had no query and no sources, only commands kept a time.
- **The page** (`terminal/src/window/steps-page.js` and `.css`, put into `ui.html` at `<!--steps-page-->` by
  server.mjs, so each file stays small; `tlDraw` takes `itemsInto`'s place in render): each part of a reply is a box,
  its title the model's line or, after a move in its plan, the to-do it moved to (▸; the model's line stays as its
  first line), over a timeline of every step: the time from the turn's start, the verb coloured by family (tools blue,
  thinking violet, writing sand, the app grey, a failure red), what it was on, how it went (+a −r, ✓ n, ✗ n, exit n,
  N sources) and how long it took; a press opens it in place (the change with its line numbers, the command and its
  output with failing lines red, the thought as written, the to-dos, what the app gave the model). The part under way
  is one header row (what it does now and for how long, tool calls, thinking tokens, the turn's time) with its plan
  under it; its last line is the step under way, with a time bar while it thinks or writes (log scale, notches at 10 s,
  30 s, 1 min, 5 min) and what streams under it: five whole lines at most, its newest at the bottom (a clipped box's
  height is a whole number of lines). A press on that line hides or shows it (`think-open`, kept). A web search shows
  its sources, four and "+ N more". Copy sits inside a code block, an output, a change or an opened thought, never
  beside a message. An answer with a code block of 25 lines or more folds to its first lines. The end line counts tool
  calls. Every part, line and message keeps its element (only changed HTML is written, `write` by a hash), so a
  selection survives; what is new slides in, and a jump of more than six new blocks draws without slides. Presses act
  on pointerdown (the part under way is drawn again five times a second). The status line under the conversation is
  hidden while it works unless a message waits (`putStatus`).
- **The data** (`view.mjs`): `stepView` (a step whole, every kind, the app's own `machine` reading too) and `partsOf`
  (a reply's rows split by the lines it says and by the to-do in progress; `ctx` carries the plan along and collects
  every step met); `viewItem(it, ctx)` gives a taskrun its `parts`, `heldView(held, ctx)` the parts under way (the last
  `now`), the line said and the plan. The bridge sends `steps` beside the items, each only when it changed (a step the
  app did not replace is the same object: its JSON is kept in a WeakMap); server.mjs keeps the newest 4,000 for a page
  that opens later. The live state adds the thought's tokens (its pieces, or its length / 3.6) and start, the answer's
  start (`textAt` in app-run.mjs: the answer wins over the thought still held until the reply ends) and the app's task.
- **The data fixes.** A step keeps `at` and `ms` (app-run.mjs: a tool from 'tool-running' to 'tool'; a thought, a line
  said, a note); the end item carries `calls`. Claude's thinking comes whole in a piece or two just before its answer,
  and was timed from that piece (0.001 s): a thought in two pieces or fewer is timed from the request (agent-model.mjs
  `thinkTime`). A search on Anthropic's side keeps its query and sources (claude.mjs: a server tool's input taken whole
  at its block's start, pieces after it not added; the `web_search_tool_result`'s title, url and page_age), and so does
  the app's own WebSearch (tools-web.mjs).
- **Tests**: `window.test.mjs` (the steps, the parts by line and by plan, a line with no step, the part under way, the
  bridge sending a step once and again only when changed), `window-page.test.mjs` (in Chrome: the parts under way, a
  step opened in place, a part folded, the next state keeping both and sliding in the new line; web search sources, a
  pasted file folded, Copy inside boxes, the end line; five whole lines; the press held while it streams; Thinking then
  Writing hidden by a press and kept so), `web.test.mjs` (the query and sources, the input whole or in pieces:
  fake-anthropic's `search.whole`), `timing.test.mjs` (a thought that comes whole timed from the request).

## coding pr: a pull request's checks, run by run (19 Nov 2026)

- **What and why.** A hearth pull request sat on Code Factory's Not ready list for an evening while its card said
  "phone failure". Phone had passed on every one of about 20 runs; the real failures were in tests4 and changed from
  run to run (a 200 KB budget, then a banned word in a comment), and one run's tests3 failed at random. Finding that
  took reading every run's statuses and logs from the forge by hand, and a wait that looked more than once a minute.
  The owner asked for the Agentic Coder to have the tools and skills for it; their picks: the full build, this Mac's
  forge key from git's credential helper, and fix and push only after the push question (which every push asks).
- **The command** (`terminal/src/app/pr-checks.mjs`, cli.jsx `pr`, a help row): `coding pr <n>` reads the pull
  request's newest 12 commits (newest first, as the forge lists them; a closed one's from `refs/pull/<n>/head`, first
  parents), each commit's statuses (a part's newest state; its run number is in the status's address), a failed part's
  log (`actions/runs/<id>/jobs`, the id found from the number: ids run ahead of numbers by a gap that only grows) and
  its `(fail)` and `::error::` lines (`failLines`). `verdicts` says each failed test as REAL (fails on the newest
  commit, or nothing newer shows it gone), fixed (failed several runs, gone from newer ones) or once (one failure, gone
  since: random, or fixed). `coding pr guard <n> [--hold ship/]` fetches the branch and passes only when this copy has
  all of it (no force needed), there is something to push, and no open pull request's branch starts with a held
  prefix: it is meant to run in the same command as the push (`coding pr guard 7 && git push origin HEAD:x`), so the
  push still asks. `coding pr watch <n> [--need a,b]` looks every `MIN_EVERY` (60) seconds at most and ends 0 ready,
  1 failed (with why), 2 the newest commit moved, 3 out of time (`--for`, 60 min).
- **Nothing about one forge is in the repo** (it is public): the address and the owner/repo come from the folder's
  `origin` (`remoteOf`), the certificate from git's `http.sslCAInfo` for it, the key from `git credential fill`, held
  in memory and sent as a header, never printed. Every list is asked with `page=1` (a forge's task list without it
  returns all ~3,000 tasks).
- **Clashes** (19 Nov 2026, the owner: "add it to both and send it", after a pull request that moved some lines clashed with one that had
  added a rule to them): `coding pr clash <n>` fetches the base and `refs/pull/<n>/head` into refs of their own (two refs in one fetch
  leave FETCH_HEAD on the first, the base, which merges cleanly into itself), runs `git merge-tree --write-tree` in diff3 style (git 2.38
  or newer) and reads each clashing file from the tree it wrote, so nothing in the folder changes: each clash's three sides (merge-tree's
  first side is the base branch), each side's commit subjects for that file since they parted, and how to join it (a change the base made
  to lines the pull request moved goes where it moved them). `coding pr <n>` points to it when the forge says it does not merge cleanly.
  Get a pull request ready has the step, and its Words take "merge conflict" and "does not merge".
- **Skills and a loop.** The remote SKILLS.md has **Get a pull request ready** (read every run, fix what is REAL, the
  guard and the push in one command, `coding pr watch` as a background command), and Fix a failing check names `coding
  pr`. A project's own traps go in a saved skill (`~/.agentic-coder/skills/`, private), which the general one says to
  open first. The ready-made loops have a 16th, **Watch a pull request** (every 5 min, until 4 h, Manual).
- **Tests**: `terminal/test/pr-checks.test.mjs` (a stand-in forge replaying that evening: the verdicts, the text, a
  closed pull request, page=1, the guard on real git repositories, watch's gap, a failure, a moved commit, out of
  time); the loop and skill lists in loop-library, loops, app-loops and remote-rules.

## Cache reuse on each step, pictures at 2048, and Low Power (20 Nov 2026)

- **What of a prompt the service kept.** Ollama's `prompt_eval_cached_count` and llama.cpp's `timings.cache_n` now count
  the same way the Claude API's `cached_tokens` already did. The client copies a finite count onto `usage.cached_tokens`
  (and onto `timings.cache_n` for Ollama). `keptOf` in `timing.mjs` reads that count; `reusedWords` turns it into
  `reused 38k of 40k` (integer thousands stay whole: 38k, not 38.0k). The step row shows it (a thought's right column,
  or a dim line under the reply when there was no thought). The hub's Tests table shows it when the test record has
  `kept`. A service that sent no count (a missing field, or a field that is not a number) stays silent: not
  `reused 0`. A count of 0 is shown (`reused 0 of 40k`). Hearth's seats and MLX Ollama report `prompt_eval_count` as
  the whole prompt, with the kept count inside it; llama.cpp's `prompt_n` is only the newly read part, so the whole is
  `cache_n + prompt_n` when kept is larger than `prompt_tokens`.
- **llama-server cache flags sized to memory.** With 32 GiB free (`CACHE_ROOM`) a chat model starts with
  `--ctx-checkpoints 32 --cache-ram 4096 --cache-idle-slots`. Under that, today's 3 and none, which is right on a
  16 GB Mac. A model with `checkpoints: 0` (K2 Horizon) stays 0 even when the Mac is roomy. Embedding, rerank and MLX
  keep today's flags. `cacheFlags` is exported from `models/index.mjs` (the two-part seam). Tests pass `available` so
  they do not depend on this Mac. The memory-tool / #1481 work is left alone.
- **q4_0 in the hub's Ollama panel.** `KV_NOTE.q4_0` is `a memory tool: slower, and less accurate without the
  calibration step`, shown as the Context memory note when that type is on.
- **Read of a picture.** Default long side is still 1280. Pass `size` 2048 for small print, or `crop` `{x, y, w, h}`
  in the picture's own pixels (taken first, then scaled; never made larger). The Swift helper takes the extra four
  numbers. A PDF page asked for as a picture takes `size` only.
- **Low Power Mode.** The hub's speed panel says `Low Power Mode on: answers will be slow` when `pmset -g` reports
  `lowpowermode 1`. `AGENTIC_LOW_POWER=on|off` stands in, so a test never depends on this Mac's setting.
- **Tests**: `timing.test.mjs` (compact thousands, a stand-in Ollama reply with a kept count on the step, one without
  says nothing), `remote.test.mjs` (Ollama `prompt_eval_cached_count` and llama.cpp `cache_n` on the done line),
  `rail.test.mjs` and `window.test.mjs` (the words on a thought and in the window), `activity` in `bonsai.test.mjs`
  (`keptTok`), `model.test.mjs` (32 GiB vs 12 GB vs K2), `vision.test.mjs` and `step3.test.mjs` (2048 and a crop),
  `bonsai.test.mjs` (the q4_0 note, Low Power, a later speed step's kept count).

## The public repo

- **The GitHub repo** (BuzzScud/Local-Agent-1) is PUBLIC since 28 Sep 2026 (the user's choice): anyone can read it. Nothing secret is committed:
  scan staged files before a push. `bun run check` does that scan and more (the history,
  the packages, where the code connects, the installed app, the unit tests); `--fast`
  leaves out the model files and the tests. A place the code names for the first time
  (`KNOWN_HOSTS` in `models/evals/tools/check.mjs`) is added there on purpose, never in passing.
- **What `bun run check` says about the repo itself** (3 Oct 2026): "Who can read it" is fine while `PUBLIC_SINCE` in
  check.mjs says the repo is public on purpose (private again, the line says so; set to null, a public repo is wrong, as
  before). "No server addresses" (`publicAddresses`): a public internet address in a tracked file is wrong, and one in a
  commit message is a line to look at, since only a rewrite of the history takes it out; this Mac, the home network,
  Tailscale and the documentation ranges are not addresses a stranger can use, versions and a page's drawing numbers
  are not addresses at all, and a test's made-up one is added to `KNOWN_ADDRESSES` on purpose. "Packages" compares a
  package the repo holds itself (the react-devtools-core stand-in, which bun installs as a copy) with the repo's own
  folder (`localCopyDiff`), not with npm.

## The contract: Scope, Done and failures (1 Oct 2026)

- **Where these came from.** The owner brought a longer AGENTS.md on 1 Oct 2026 with four
  additions: Scope, a glossary, "When something fails" and a Done list. AGENTS.md took Scope,
  Done and one hard rule (the Arena's scoring changes only when the task is the Arena); the rest
  is kept here, because AGENTS.md stays under 4,000 characters (`terminal/test/agents-md.test.mjs`).
  The draft repeated the `index.mjs` seam rule three times; AGENTS.md says it once.

- **Why the full suite is for Claude Code and Codex only.** `bun run test` takes about 3 minutes.
  Agentic Coder stops a command after 2 minutes (/effort's Command timeout, 120 s by default; a test run or a build
  gets 10 minutes since 19 Oct 2026), and
  its own Tool use line (`terminal/rules/TOOLS.md`) says to run only the test file that covers a
  change, not the whole suite. A small model given both rules would have to guess, so for Agentic
  Coder the covering test file is the check, and the recorded full run is the larger agents' job.

- **When something fails** (the draft's steps):
  - The seam test fails: the import skipped `index.mjs`. Export the name there, then rerun
    `bun run test ./terminal/test/two-parts.test.mjs`. Do not weaken the test.
  - `bun run docs` stops: a private path is tracked, or a page holds the home folder's path or
    name. Untrack it, write `~`, and rerun. Do not commit `docs/private/`.
  - A test read or wrote the real memory: stop; the run is invalid. Point `AGENTIC_HOME` at a
    temporary folder, set `AGENTIC_MEMORY_SAVE=off` unless the test is about saving, and rerun.
  - A driven app is still open: finish with quit (`quitTyped` when the prompt still has text).
    A hung app is a failed test, not a passing one.
  - `bun run check` fails: it blocks the push. Fix the finding or do not push. `--fast` is not a
    waiver for a secrets failure.

- **The names AGENTS.md uses.** The test record is `~/.agentic-coder/tests/record.jsonl` (what
  ran, and whether it counted). The Arena is the eval comparison described above. The memory is
  the owner's store under `AGENTIC_HOME`, never the real one in a test.

## hearth, as hearth (20 Nov 2026)

- **What and why.** The owner connected Agentic Coder to hearth's API with their hearth key (`/remote hearth`): a task took
  about 5 minutes, then failed with "A newer job from this key took its place". Its own request log (activity/
  requests.jsonl) showed why: 82% of what hearth's 27b wrote was thinking nobody had set (hearth's door answered `/api/show`
  with `capabilities: ["completion"]` for every model, so the app took it for a model that neither thinks nor takes tools
  and sent no `think`), every side job ended at its 600-token cap while still thinking, and twice a side job took the
  conversation's step's place (the door runs one job at a time a key, the newest winning). Their picks: both sides
  (hearth's door too, its PR #1481), thinking Medium said on every call, a 128k window, side jobs on hearth's 2b, the
  second opinion on its 9b, helpers on its 4b; then "ensure that 2b,4b, 9b and 27b are all used, based on avaiblilty …
  there should be no waiting".
- **How** (models/runtime/remote.mjs `HEARTH_*`, `hearthList`, `hearthAbilities`; connectRemote): a hearth remote is an
  Ollama-shaped endpoint with `hearth: true` and `hearthSizes` (the sizes its door lists in /api/tags: `hearth-2b`,
  `hearth-4b`, `hearth-9b`; none on a door from before them). Its 27b is taken as thinking and using tools whatever the
  door says, starts on Medium with four levels (Off, Low, Medium, High = hearth's xhigh), and works in `HEARTH_CTX`
  (131,072) at most, even when `/api/show` says the model cannot think and even when the name is `hearth@poseidon`.
  `coding -p` takes that Medium (`thinkingLevel` then `Boolean(lv.effort)`). client.mjs streamOllama on hearth: `think` always said (the level, or false), no keep_alive (the door
  keeps its own), a size sent as its list first choice first (`HEARTH_ORDER`: the door takes whichever is free), and a
  call that is not the conversation's step (no `conversation`, or a `use` of another model: side jobs and helpers' steps)
  sends `X-Hearth-Job: side`, at most `HEARTH_SIDE_JOBS` (4) at once (`withTurn`). On a door without sizes every call to
  it goes one at a time (`withTurn(url, 1)`), so nothing is taken over. The door's "why it waits" piece becomes a
  `queued` event, and the working line says "in hearth's line: …" until the first word.
- **Which job where** (agent.mjs `hearthUse`, `onHearth`; `HEARTH_JOBS`): on hearth with sizes, side jobs and /btw go to
  the 2b, the second opinion to the 9b, the Agent tool's helpers to the 4b (offered on hearth even without profiles), unless
  a profile sends the job to hearth by name; a profile pointing elsewhere is left aside while the conversation is on hearth.
  No load, unload, keep-warm, try-out or quit-time unload is sent to hearth (each would be a job in its line).
- **Tests**: `terminal/test/hearth-door.test.mjs` (a stand-in door as live has it and with sizes), and the Arena's
  **hearth door check** (`models/evals/tools/hearth-door-check.mjs`, `/test hearth`, its page by `-page.mjs`): one small
  change through `coding -p` on the owner's key, GitHub's main and then this code, on `hearth@poseidon`.

## hearth 3.0's way of working, on hearth (22 Nov 2026)

- **What and why.** The owner, after hearth's own agents hearth 2.0 and 3.0 were compared: "ensure the same process and
  everything, is inside of the agentic coder … we need to make sure the agentic coder uses all models correctly". Their
  windows' request log of 20–22 Nov (activity/requests.jsonl): 51 requests on hearth's 27b, 4 on its 2b, none on its 9b
  or its 4b. The 4b only works when the model starts a helper, which it never did (on hearth the app decided, so the
  Agent tool was a side door), and the 9b only gave the second opinion, which runs after a change finishes. Their picks:
  everything hearth 3.0 does; 3.0's jobs for the small models with today's kept; the model decides, like 3.0; then "just
  build it and push to main" and "dont test": no test was run for this change, only a check that every changed file loads.
- **hearth 3.0 is the default** (23 Nov 2026, the owner: "we see hearth 3.0 is better, so we will use it … hearth 3.0 is
  the new default for hearth and agentic coder"). The night of 22 Nov hearth went back to App on an Arena result that
  turned out unfair (its main side was held, so only this side ran the second opinion); the fair run that followed was
  about the 3.0 working rules, not the way. Model, as below, is hearth's way again; nothing else changed with it.
- **The model decides on hearth** (models/runtime/remote.mjs `startWay: 'model'` on a hearth model; limits.mjs's Who
  decides row starts from it, after `harness.way`): as hearth 2.0's and 3.0's harness, nothing sorts the request first.
  What /effort saved still wins. With it come Model's own six checks (tests after a change among them) and the Agent tool.
- **Three helpers, one on each small model** (`HEARTH_JOBS` worker → 9b, helpers → 4b, lookup → 2b; `HEARTH_HELPERS`
  by the Agent tool's kind; agent.mjs `runHelper`): general on the 9b (it may edit and run commands; its short
  instructions on hearth end with running the one test file that covers its change), explore on the 4b, and a third kind
  on hearth only, **lookup**, on the 2b: one thing looked up, `LOOKUP_STEPS` (6) steps at most, the explore helper's tools,
  three lines back, its cited lines checked against the files as an explore helper's are. Each size goes as its list
  (`HEARTH_ORDER`), so a size with no free copy goes to the next and at last to the 27b, as hearth 3.0 gives an answer
  one helper on its own model when no small one is in memory. On hearth the Agent tool says which kind is which
  (tools-defs.mjs `agentToolDef(helpers, { sizes })`, `HEARTH_AGENT_LINES`); off hearth it is as it was, letter for
  letter, and a `lookup` asked for there is an explore helper. The second opinion stays on the 9b and side jobs on the 2b.
- **3.0's working rules** (agent-notes.mjs `HEARTH_WORK_NOTE`, `HEARTH_HELPERS_NOTE`; with each request on hearth, after
  the short steps, so the prompt above never moves): in a git project a branch of its own before the first change when
  on main or master, the test that covers a change before "done", a pull request only when asked, helpers for a big
  search, one fact, a change that stands on its own, and a review.
- **A pull request only when you say** (agent-step.mjs, as hearth 3.0's `prGate`): on hearth a command that opens,
  changes or merges one (`opensPr`: gh pr create/edit/merge/ready/reopen, glab mr create/update/merge, hub pull-request,
  coding pr) does not run unless this request's own words ask for one (`asksForPr`); the model is told to say the work
  is ready on its branch. A push still always asks, as everywhere.
- **Which model did each job** (client.mjs: hearth's door says it in `x-hearth-model` and `x-hearth-door`, kept on the
  reply's `done` as `served`; activity.mjs `ranMark`, `ranSince`, `modelsWords`, `sizeOf`): each finished request of the
  process is noted with what it asked for and what answered, requests.jsonl keeps `served` and `door`, and a request's
  end line in the window says "models 27b 12 · 9b 3 · 4b 1 · 2b 2" on hearth (app-run.mjs → `doneCounts`).
- **Not done, not measured.** No run on hearth, no stand-in run, no suite. `terminal/test/hearth-door.test.mjs`'s list
  of jobs was brought up to date by hand; other tests that pin a hearth conversation's tools or its notes may need the
  same. The real proof is a before/after on hearth (the Arena's hearth checks), which the owner left for later.

## Every step in sight, and a file to make is no wall (22 Nov 2026)

- **What and why.** The owner, after hearth 3.0's way of working went in untested: "all i see is, thinking... i need to
  see bash, commands, writes, using mcp tools. i need to see this". Their window was driven on hearth with their own
  settings (a pseudo-terminal on Triton, every change of the screen kept): /steps grouped, the default since 9 Oct,
  folds each finished step into a task row of one line, the row under way shows only its last two steps, and on hearth,
  where a step thinks for up to a minute, that row mostly read THINKING. The first reply took 47.5 s to its first word.
- **Open is the default** (screen-switches.mjs `stepsOf`): every step printed as it runs, the command, the diff of an
  edit, a Write's file, an MCP call and its result, as before 9 Oct. Grouped stays one `/steps grouped` away, kept in
  settings.json as before. `terminal/test/folders.test.mjs` (the default; its real-window test now sets grouped itself).
- **A file the request asks to make is no wall** (tools-paths.mjs `asksToMake`, used by `missing`): "Add a test for it
  in test/price.test.mjs" read the test file first, was told the user's path was not there and it was blocked, and two
  steps later to stop and ask the user (Stop when blocked) in place of writing it. A path is one to make when a word
  that makes something (add, create, make, write, new, save, generate, put, scaffold) stands before it in its sentence
  or clause; a path named with no such word ("summarize notes-from-friday.md") is still a wall.
  `terminal/test/follow-through.test.mjs`.
- **A listed call with too few arguments is made up** (cases.mjs `arityIn`, `casesFromList`'s `arity`; agent-checks.mjs
  `listCases` passes the project's): the same request's list gave `applyDiscount(0)` and `applyDiscount(101)` for a
  function that takes (price, percent), in both runs; the request writes no call, so nothing left them out, and the
  correct work went back twice until the model stopped to ask the user which it meant. A call the request never writes
  that passes fewer arguments than the project's own definition needs (its parameters before a default or a rest;
  `function`, `const x = (…) =>` and Python's `def`, 400 files at most) is left out. `terminal/test/cases.test.mjs`.
- **A question goes to the 4b first on hearth** (agent.mjs `firstHelperUse`, `handFirst`): on App a question about the code
  is searched by an explore helper first, but its helper came from the profiles alone, which give nothing for a job on
  the conversation's own model, so on hearth no question ever reached a smaller model. Now it takes hearth's explore size
  (the 4b), and a run held on one server (every job on that model) hands nothing first. Measured on hearth with the
  owner's profiles, "Where is the tax rate set, and what is it?": 27b ×6, 140 s of GPU before; 4b ×3 (8 s) + 27b ×4
  (116 s) = 124 s after. A request with "Do not change any file" counts as asking for work (asksForWork) and is not
  handed. `terminal/test/hearth-door.test.mjs`.
- **Smaller**: the "writing its next step" line rounds its token count (it printed 563.3915100432022); the start line
  on hearth with its sizes names its three helpers (general on the 9b, explore on the 4b, lookup on the 2b) in place of
  "Helpers on hearth-4b".

## Working alone on hearth (25 Nov 2026)

- **What and why.** The owner, on a screenshot of a window on hearth that had thought for 4 minutes at 1 token a second
  about what "the M4 Cline" might be: "can we give it more tools? more permissions? more skills? … i need it to be able
  to do everything alone". Measured first: 2,017 tool calls in its last 10 days of saved conversations, about 8 refused
  (4 of them a certificate or ssh's settings), 19 questions put to the owner, 1 saved skill, no pack of Claude's notes;
  and in that screenshot the app had added no wait: the server took 302 s to its first word. Their picks, of what was
  offered: its own settings and the App tool, ssh's settings and certificates (not the push, not stopping processes);
  Claude's notes readable, skills for their systems, and "add all skills from the staff side … just add them"; 300
  steps, thinking held by the clock, its own questions answered by itself (not clicking and typing in apps).
- **Own, not self** (permissions.mjs `isOwnOpen`, agent.mjs `ownOn`; judge's `own`): Bypass permissions on hearth opens
  what Self opens of the app's own (`OWN`, a copy kept first; `SELF_LOCKED` stays shut; the App tool; the sandbox's own
  folder) and nothing else of Self's: a git push still asks, a force push and kill stay blocked, and the end-of-turn
  restart on new app code stays Claude's. `OWN_OPEN` is the note with the request; the PERMISSIONS guide's table says it.
  The own files that could lift those limits stay shut there (`OWN_LOCKED`: hooks.json and its state, permissions.json,
  mcp.json and its state, on top of the door's two; a hook runs a command outside the fence, the rules hold the
  never-list, an MCP server is a program of its own), in judge, in the sandbox (`OWN_SHUT`, the same names; no
  spelling of the path or rename reaches them) and in the App tool, which does not run /permissions, /hooks or /mcp
  there (`APP_OWN_NOT`). Its settings, rules, skills and memory are what opens.
- **A certificate is no secret** (permissions.mjs `isCertificate`, `secretBy`): a .pem, .crt or .cer outside the project
  that is there, under 256 KB, and holds certificates and no key may be read and named in a command in Bypass (the
  forge's CA file had been refused twice); under ~/.ssh, as a pattern, or for a write it is refused as before.
  ssh's settings and public halves were opened earlier the same day (`SSH_OPEN`).
- **Its own questions** (agent-checks.mjs `answerAlone`, agent.mjs `aloneOn`): in Bypass on hearth the Ask tool is not
  put to the user: the model is told to take the choice it marked as recommended, else the safest (changes or deletes
  least, can be undone), to go on, and to say in its answer what it chose; a wall is still no licence for another
  task. Any other mode asks as before (shift+tab is the switch); settings.json `"alone": false` or `AGENTIC_ALONE=off`
  puts the questions back in Bypass too. `ALONE_NOTE` goes with the request while it holds.
- **300 steps** (remote.mjs `HEARTH_STEPS`; limits.mjs gives a model whose start is past 120 the steps up to 300).
- **Thinking by the clock** (25 Nov 2026; taken out on 3 Dec 2026, below): past 60 s of a step's thinking (90 s on a
  request's first) the step was cut and asked again with thinking off.
- **Thinking held by hearth, and every call's id once** (3 Dec 2026, the owner, after a 47-minute run on hearth: "is it
  wired in correctly? audit it"; picks "Time rules fit hearth" and "Unique tool-call ids"). In that run 24 of the 47
  minutes went on four steps that read the whole conversation again (40-58k tokens) after losing their place, one of
  them because the app cut a slowly thinking step: the cut ended hearth's job and the step asked again read everything
  on another server. On hearth the app now cuts no step by the clock nor at 1,024/1,600 tokens (agent-model.mjs: those
  constants and `AGENTIC_HEARTH_THINK_SECS` are gone; the model's own budget stays as a guard against a reply that never
  stops), and never turns thinking off half-way through a request (`serviceSteppedDown`; in that run it was off from
  minute 7, and the model then ran about 30 near-identical searches). hearth's door holds each step's thinking (its
  key's thinking cap, 2,048, kept by the seats' runner without cutting anything). And hearth's seat gateway numbered
  every reply's calls from 0, so 59 of the run's 77 calls were `call_0`: the memory's tidy (`dropSuperseded`) took 30
  outputs of different commands for older runs of the last one and removed them. `terminal/src/agent/tool-ids.mjs`:
  a reply's calls get an id the conversation has not used (`freshIds`, agent-model.mjs), a result is paired with its
  call by order (`pairedResults`, the tidy), and the Claude API gets every id once (`uniqueIds`, claude.mjs), so a
  conversation saved before is right too. Tests: `tool-ids.test.mjs`, `hearth-see.test.mjs`.
- **One tool list a conversation on hearth** (3 Dec 2026, the owner: "the agentic coder is waiting too long"; picks
  "A · app + hearth", every MCP server from the start, "Server name or 2+ tool words", "Keep the list; check at run
  time"). hearth's models write the tools at the very top of the prompt, before the instructions and every message,
  so any change to the list made hearth read the whole conversation again (3-5 minutes for 50k tokens on Poseidon's
  seats; its runner's log that day: a group added by MoreTools at 16:48, 79 → 83 tools; "double check" bringing hearth's
  `check_tool`, so the MCP server joined at 19:13 and 19:18). On hearth "auto" is no longer on demand
  (tool-groups.mjs `onDemandOf`): every tool and every MCP server from the first step (a big one behind the Mcp tool,
  as everywhere; "on" keeps groups on demand there). The list is taken once a conversation and sent the same at every
  step (agent.mjs `tools`, `toolsKept`, `toolsHeld`): the Screen tool coming with the model's vision, the App tool
  going with the mode, a helper file, hearth's sizes no longer move it; a tool kept in the list is still judged when it
  runs (permissions.mjs refuses the App tool out of Bypass). /clear, another server or a change in /mcp takes it again.
  The one-step list of an MCP retry (`mcpFocusTools`) is not used on hearth (agent-model.mjs). A request points at an
  MCP server it does not name only with two words of a tool's name or the name itself typed ("check tool"), never one
  word (mcp.mjs `requestHits`, everywhere). Each request's line in `activity/requests.jsonl` has `top`: short
  fingerprints of its tools and instructions (activity.mjs `topOf`), so a step read again can be told apart: the
  same `top` as the step before is the server's doing, another is the app's. The same day, in hearth: the seat gateway
  frees a stopped call's seat at once, and the door counts a step whose tools changed as a whole read. Between
  messages on hearth the 30 Nov rule holds (only when nearly full, and only older copies: "Nothing old is changed for
  nothing"); `tidyBetween` now says whether it changed anything, and a tidy that did is read ahead anyway
  (`warmNext({ force })`): nothing read the tidied conversation ahead unless the last answer thought, so the next
  message waited for a read of everything after the first output dropped (that day 42 older runs of one command,
  about 28k tokens). Test: `hearth-tools-kept.test.mjs` (the first five fail 4 of 5 on the code before).
- **On hearth a conversation keeps its start** (5 Dec 2026, the owner: "can we change how the agentic coder does re
  reading conversations? thats wherre it felt slow"; picks "All of it", "Notes once, early", "Note with next message",
  Oceanus "Measure first"). hearth's door log, 3-5 Dec: Agentic Coder's steps read about 306 minutes of text again; the
  app's own share came from three things, each now changed. (1) Memory full: on hearth the notes come first even when
  older copies would free enough, and nothing is changed between messages at all (agent-room.mjs `fitContext`,
  `notesFirst`): a dropped copy had the server read everything after it (up to 80k tokens, about 200 a second on
  Poseidon's seats), where the notes are written on the conversation as it holds it and only the new start (about 25k)
  is read; the copies still go when no notes come. (2) Instructions saved mid-conversation (AGENTS.md, TOOLS.md, a
  skill, the memory, the hub's working instructions) are no longer built in at the top (agent.mjs `holdSystem`,
  `takeSystemNews`, `settleSystem`; agent-said.mjs `systemNews`): what changed goes with your next message as a note of
  lines now in and no longer in (`turn.system`, first of `requestNotes`), and the instructions as they are go in at the
  top where it is read again anyway (a restart from notes, /clear, /effort's Who decides, /hooks). A change over
  `SYSTEM_NEWS_MAX` (6,000 characters) is built in at once, as before; so is one with the tool list (mcpTake). 4 Dec:
  72k tokens read again in 180 s for one such change, and the door took it for a new conversation (doorconv.mjs
  `convOf` knows one by its instructions and first message). (3) An MCP change mid-conversation (/mcp) must change the
  tool list; a conversation `TOP_NOTES_GAIN` (20k tokens) longer than a restart writes its notes first, on the top the
  last step sent (agent-mcp.mjs `topBefore`), and starts over from them with the new list (4 Dec: 16 → 87 tools, 99k
  read in 282 s, then the notes started it over at 25k anyway). Not done: telling hearth the conversation's id. Its door
  already sends a conversation back to the server that read it (doorconv.mjs, 28 Nov), restarts landed on the same
  server and still read from nothing there, and a door expecting a short read for a restarted conversation would move
  it off its server too soon. Oceanus, measured only: its seats kept 97-99% of steps of conversations from 30k to 70k
  tokens and 89% over 70k (22 steps read again, 96 min), so 40k is no limit worth keeping. Tests:
  `no-rereads.test.mjs`, `hearth-instructions-kept.test.mjs`, `hearth-tools-kept.test.mjs`.
- **An empty answer goes back on Model way too** (3 Dec 2026, the owner, on a screenshot of "The model ended with an
  empty answer": "we need to fix that asap"). On hearth, which works on Model way, a 29-minute run of 56 commands ended
  blank: Empty reply was not one of `MODEL_HOOKS`, so the blank stood. Now it is (way.mjs); after steps of work the
  push-back asks for the answer the user waited for, what it found and did, what is left and where it stopped
  (agent-answer.mjs), and an answer empty a second time is said on screen. `way.test.mjs`.
- **Claude's notes on hearth** (agent-memory.mjs `notesSent`): all of the pack may be seen there, as on the owner's own
  machine; the facts about them still follow Memory sent, and `none` is still none. The pack's own filter (sign-ins,
  servers, secrets left out) is unchanged, so a note about a server still stays out.
- **The skill library** (skill-store.mjs `libraryDir`, prompt-files.mjs `librarySkills`, `parseWholeSkill`,
  `skillPart`, `SKILL_PART`): `~/.agentic-coder/skills/library/*.md`, one skill a file whatever headings its text has,
  read on the remote set only, kept by each file's time and size. The instructions count them in one line (98 of them
  were about 12k tokens listed); a request that uses a skill's words brings it; `Read SKILLS` lists them all with a
  short About and `find` narrows the list; a skill past 12,000 characters comes in parts, each saying where the next
  starts (`offset`). A saved skill of the same name is used in its place; an Edit of a library skill is turned back
  with that. `/skills` has one line for it, `/skills library` lists it, `/skills remove` takes one out (dated, kept).
  /profiles' skill rows and the Bonsai tab leave it out. The importer for hearth's staff skills is the owner's own
  (private, not in the repo).
- **Tests**: `terminal/test/hearth-alone.test.mjs` (alone and own by mode and service, a question answered by the app,
  the note and the App tool on a stand-in, the notes), `permissions-self.test.mjs` (own beside self, what stays
  locked), `sandbox.test.mjs` (the same in a real sandbox), `app-tool.test.mjs` (the three commands),
  `permissions.test.mjs` (a certificate), `hearth-see.test.mjs` (no clock on hearth, 300 steps), `skills.test.mjs` (the library).

## hearth's engine: three fixes from the measured runs (26 Nov 2026)

- **What and why.** The owner had Agentic Coder and hearth's own chat run the same 8 tasks on bonsai 2.5 27b
  (`~/Desktop/hearth/agentic-coder-vs-hearth-2026-11-26.html`, private). Agentic Coder never blocked itself and only
  6% of its steps failed, but 6 of 8 runs hit the 30-minute stop: it re-ran near-identical searches, stopped every 2 to 5
  minutes to ask itself "am I on the right track?" (22 times in 6 runs), and once its second look sent back a right
  answer as unproven. Then "build option 2 and then build option 1": hearth can pick Agentic Coder to do its work.
- **No check-ins while it works alone** (agent-checks.mjs `checkIn`): with `aloneOn()` (Bypass on hearth) nobody is
  there to answer and the app answers its own question, so the check-in is skipped; the stuck question still catches a loop.
- **A search by what it looks for** (questions.mjs `stepMeaning`, agent-work.mjs's repeat key): a Bash command that
  searches (grep, egrep, rg, ag, git grep) is keyed by its quoted words, lower-cased and sorted (an `echo "…"` and glob
  flags left out), so other flags or folders are the same step again; a search that now prints something new still is not.
- **Lines a command printed are read** (questions.mjs `filesWithLinesShown`, agent-step.mjs): a file whose lines a command
  printed as `path:108:` counts as read (`turn.readSome`), so a later outline Read no longer puts it back on the
  outline-only list the second look and Read before claiming go by.
- **Tests**: `terminal/test/engine-fixes.test.mjs`.

## The workbench: the window like VS Code (26 Nov 2026)

- **What and why.** The owner: "i want to make them both like vs code, it does everything" (Agentic Coder and hearth).
  Their picks: our own workbench with VS Code's editor part inside (the `monaco-editor` package), editor tabs with
  colours and split, search and source control, the command palette and its keys, a debugger and extensions; one page
  used by both, hearth's customers too; built and shown first. This is stage 1, the workbench's core, in the window.
  Not built yet: the extensions pane, the debugger, replace in files.
- **One page, a host under it** (`terminal/src/window/workbench.js`, `workbench.css`): `Workbench.mount(root, host)`
  knows nothing of the window. The host is an object of calls (tree, files, read, save, make, rename, trash, search,
  git, diff, gitDo, monaco, terminal, onChange, toChat, commands, store) and `can` (write, git, push); hearth's page
  will hand it its own. Every colour is a `--wbx-…` name the page sets; nothing is cut with an ellipsis (a long name
  wraps, the tab strip wraps); a question is a bar over the editor or a line in the pane, never confirm(). Parts: the
  activity bar, a side pane (Files with git's letters, new · rename · Trash; Search with case, whole word, pattern and
  files to include; Source control with the commit box, stage · unstage · put back, the branch and a push that asks
  first), editor tabs in up to three groups, a change's two sides in the diff view, a bottom panel (Problems from the
  editor's own markers and the check after a save; Terminal), a status line, and the palette (⌘P a file, `>` a
  command, `:` a line). With no editor part (`host.monaco()` gives null) a file opens in a plain text box.
- **What a page that holds it can add** (27 Nov 2026, for hearth's Code tab; the window uses none of it): `host.panels`
  (`[{ id, title, mount(box) → { dispose } }]`, its own tabs beside Problems and Terminal, each drawn once and kept, and
  by name in the palette), `asks` in what `host.git()` gives (`[[label, fn]]`, buttons where a commit box would be),
  `opts.welcome` (true, or a line of words: a start screen where the editor would be while nothing is open, with the
  ways in and their keys, what changed and the files opened last; the window leaves it out, its conversation has that
  place) and `opts.narrow` (the side pane takes the whole place while open, opening a file puts it away, no minimap).
  Calls on what `mount` gives back: `touch(paths, who)` marks files someone else is working on now (a closed folder
  that holds one too) and has the tree, the tabs and Source control follow them, `settle()` takes the marks away, and
  `notice({ text, actions })` puts one line over the editor (on the start screen too), `notice(null)` takes it away.
  Inside the workbench a `.sub` is reset: the page around it may have a `.sub` of its own (hearth's has).
- **The window's side** (`workbench-host.js`, `ui.html`'s `#wbrow`, `server.mjs`): the conversation keeps the window
  until a file or the panel is open, then takes a column on the right you can drag (`--chatw`); the pretend terminal is
  as wide as that column (`fit`). The page's own key and paste handlers ask `WB.owns(e)` first, so what is typed in the
  editor, a pane or the terminal is never typed at the app. What a folder had open is kept in
  `<home>/workbench/<hash of the folder>.json` (`readState`, `saveState`): the page's address changes at every start,
  so its own storage would forget.
- **Its calls** (`workbench.mjs`, under `/wb/` with the window's key): everything stays inside the window's folder
  (`inside`: no `..`, no absolute path, no link out). A save hands back the stamp its read gave, so a file something
  else changed since is not written over unseen (a bar offers Compare · Save mine · Take the disk's). Find in files is
  `git grep` in a repository (its ignore rules hold, new files count) and a walk elsewhere. Source control reads
  `git status --porcelain=v2` with `GIT_OPTIONAL_LOCKS=0` (a status that wrote the index would wake the watcher that
  asked for it). Put back sends a new file to the Trash, never a delete. The check after a save is Bun's own reader for
  JavaScript and JSON and `python3` for Python; nothing is installed for it.
- **The packages** (`packageDir`, `staticFile`): `monaco-editor`'s `min/vs` and `@xterm/xterm` are served from
  node_modules at `/vs/` and `/xterm/` by their address alone (their loaders ask without the key; nothing of the
  folder is under those addresses), found as the design studio finds tailwindcss (beside the source, `AGENTIC_BUILD`,
  `AGENTIC_REPO`). xterm comes in by `import()` of its module file (workbench-host.js): once the editor's loader is
  on the page, a plain script tag of it would hand itself to that loader instead.
- **The terminal pane** (`makeShells`): the person's own login shell in the folder, one a tab, in a pretend terminal;
  its output rides the page's own line (`wbx-term`); a shell ends with the page that opened it and with the window.
  These are the person's hands, like Terminal: none of it is offered to the model, and no mode applies.
- **Files that change** (`watchFolder` → `wbx-fs`): the model's edits, a command, another app. The tree, Source control
  and a tab with no changes of your own follow; a tab with changes gets the bar instead.
- **Tests**: `terminal/test/workbench.test.mjs` (the calls, on folders made for the test) and
  `terminal/test/window-workbench.test.mjs` (the real page from the real server in headless Chrome: the window as it
  was, Files, tabs side by side, Search, Source control, the palette, save and Problems, a tab following the disk, the
  commit box keeping its cursor, the terminal by what it wrote, and the plain box with no editor part, and what a page
  that holds it can add: the start screen, its own panel, the marks, the line, the buttons and a narrow place).

## The workbench's parts: the chat ties, language smarts, Tests, Run and debug, the browser (27 Nov 2026)

- **What and why.** The owner, on two screenshots of the workbench: "can you make it better? add more tools? more
  integration? how?". Their picks: all four chat ties (follow it live, a review with keep or undo, fix and explain
  buttons, source control helpers), all four tools (language smarts, a tests panel, a browser preview, a debugger), in
  both the window and hearth's Code tab, built and shown first, nothing committed.
- **Parts** (`workbench.js`'s `api` and `window.WorkbenchParts`): each tool is a file of its own that pushes a function
  of the api, returning `{ id, views, panels, kinds, commands, editor, model, monaco, fileMenu, problemActs, gitRows,
  panelActs, foot, keys, changed, keeps, edited, dispose }`; `WB.part(id)` is its own api. A part returns null when the
  host lacks its calls (hearth has no `debug`). `workbench-kit.js` (elements, the fuzzy match, colours, the editor's theme)
  loads first: workbench.js is held under the 20k-token line that way.
- **The chat ties** (`workbench-ai.js`, the window's side in `workbench-host.js` `onState`, the app's in
  `bridge-wb.mjs`): each new step of the window's state that reads or edits a file goes to `follow()` (the tree's mark;
  with Follow on, the file opens beside you, unfocused, its new lines marked from the diff's hunk); a reply's files come
  from its /rewind point (`wbTurn` in the state, the model's files only) to `done()`: a line over the editor and the
  Review tab (the file before the reply from `Rewind.beforeOf` beside the disk's, Keep, Undo by `Rewind.restoreFile`: that
  file alone, never one someone changed since). Explain, Fix and Write a test (⌥E, the editor's menu), Fix it on a
  problem and Send to chat on the terminal type into the prompt; nothing is sent. Write the message asks the model
  (`complete`, the side slot) with `git diff` (`gitDo` 'patch') and the last subjects.
- **Language smarts** (`workbench-lang.js`, `/wb/sources` → `sourcesOf`): every code file of the folder (2,500 at most,
  none over 400 KB) goes into VS Code's own TypeScript service as a model, imports read as a bundler reads them, so a
  definition, the references, a rename and the hover reach across files; a jump opens a tab (`registerEditorOpener`). A
  file a rename changed that was not open opens not saved, with Save all. Nothing is installed. The editor part's
  definition and reference commands are commands, not actions: `trigger`, never `getAction`.
- **Tests** (`workbench-tests.js`; `workbench-run.mjs` `testsOf`, `makeTestRuns`; the reading in `workbench-testkit.js`,
  shared with hearth's page): the runner from the folder's files (vitest, jest, bun, go, pytest, node), the tests read
  from the files (no runner asked), a run of everything, a file or one test (`bun test ./f -t ^name$`), its output in
  Test output, each test's result beside its line (click a mark to run it) and in the list, with Ask … to fix on a failed
  one. Bun out of a terminal names only failures: the rest pass when its totals add up (`countsOf`).
- **Run and debug** (`workbench-debug.js`, `workbench-debug.mjs`): node's `--inspect-brk` (the Chrome protocol) or bun's
  `--inspect-wait` (WebKit's), spoken to over their WebSocket; breakpoints in the margin (F9), the stack, every scope's
  variables (a let not reached yet: "(not set yet)"), a value under the pointer, the Debug console, F5 F10 F11 ⇧F11 ⇧F5.
  node by default (node 22.6+ runs TypeScript); bun for a file that uses bun's own calls. Bun stays open after the
  program ends while debugged (tried, 1.4.2: its inspector says nothing): a bun run ends with Stop.
- **The browser** (`workbench-web.js`): a page as a tab; a file of the folder under `/wb/site/<its own key>/` (never
  the window's key: the page could read its own address and drive the conversation), sandboxed without same-origin,
  reloaded when files change; an address or a port typed, with the ports this Mac listens on (`/wb/ports`).
- **Tests**: `terminal/test/workbench-run.test.mjs` (the server sides and the one-file undo, a real bun run and a real
  node program at a breakpoint) and `terminal/test/window-workbench-parts.test.mjs` (every part in the real page in
  headless Chrome).

## Agents in the background, and sent back by name (28 Nov 2026)

- **What and why.** The owner, with a picture of a Claude Code session that sent fifteen agents out at once to audit
  hearth, read their reports, then sent each back to fix what it had found: "fable deployed sub agents to help it, i
  want hearth to do the same", then "ensure hearth is correct, so when agentic coder uses hearth, it works
  correctly". hearth got the same (its Agents, hearth/agent-engine #1814, #1822, #1828); this is Agentic Coder's side.
- **A name, kept** (agent.mjs `agentName`, `runHelper` → `runHelperNow`): every helper agent has one (agent1,
  agent2 … for the conversation) and is kept when it ends (`agentsKept`: the same `Agent`, its conversation as it left
  it). The Agent tool's `agent: <name>` sends it back: the same helper's `send`, so it goes on from everything it read
  and did, in its kind and with its tools, the new prompt as its next message. Its report ends with its name and how
  to send it back. One still working, one never made, and one that worked in its own copy of the repository
  (Isolation: worktree, closed at its end) are refused with why.
- **In the background** (`background: true`; tools/jobs.mjs `startAgent`): the agent runs as a background job (job3,
  counted with the commands, `MAX_RUNNING` at most), so the reply goes on; Jobs lists it, shows its steps since the
  last look and stops it (its signal: a stop before its run began ends it at once). Its steps go to the job, not to a
  tool line of a reply that went on, and its edits don't count as the reply's. When it ends, its report is the job's
  news (`takeJobNews`): with the next step, or the wake after the reply (`jobWake`, which tells the model to check
  what it found before acting on it and how to send it back). A stopped one is only a line, as a command's is.
- **Tests**: `terminal/test/agents-back.test.mjs` (the tool's fields, the job on its own, an agent sent back with its
  conversation and an unknown name, a background agent through a reply and its wake). hearth's door side, three of
  one key's agents at once: hearth's `dooragents-e2e.test.mjs`.

## A long window's memory (4 Dec 2026)

- **What and why.** An Agentic Coder window on hearth (Bonsai 2.5, which thinks in many small pieces) grew to 16 GB in 5 hours
  and filled the Mac's disk with swap; the owner: "we need to fix this". Measured on a stand-in Ollama service through the real
  window (40 replies of 1,500 thinking pieces): 297 MB → 1,518 MB and never given back, the JS heap flat at about 75 MB. Not the
  cause: the session's big tool outputs, its saves, reading the stream (plain Bun: 56 MB). The causes, each measured:
  every piece set the live state on its own, so the window drew once a piece; the loop check sliced the whole streamed text for
  every piece, and a slice of a string built piece by piece makes Bun copy all of it first; and the app carried React's
  development build (a bare Ink app: 525 MB after 60,000 draws in development, 308 MB in production).
- **Pieces drawn together** (app-run.mjs `agentEvents`: `liveSoon`, `flushLive`, `LIVE_MS` 80, `AGENTIC_LIVE_MS` for a test):
  reasoning, text and tool-writing queue their change and are applied together, in order, as one draw within LIVE_MS; every
  other event applies what waits first, so nothing comes after the answer it belongs before; a reset to idle that came after
  them wins; closing the events draws what waits.
- **The loop check on a tail** (agent-said.mjs `tailOf`, `LOOP_TAIL` 480; agent-model.mjs): isLooping reads the last 240
  characters, so it reads a short tail kept as the pieces come; it says the same as on the whole text.
- **Built as production** (the launcher's build): `--define process.env.NODE_ENV="production"`, still without the shell's
  NODE_ENV (an app built with the tests' made a throwaway home). The app's own checks only ask for `test`. `bun run build` is
  as it was: package.json is compared byte for byte by the launcher (`same_packages`), so it is left alone.
- **After**: the same 40 replies 290 → 438 MB; 120 replies level off at about 490 MB. Not done: Ink's text measure cache
  (measure-text.js, a Map never cleared: about 34 MB a 60,000 draws) needs a change to patches/ink@7.1.1.patch, left out because a
  package-file change on main has broken the launcher's build before.
- **Tests**: `terminal/test/window-memory.test.mjs`; folders.test.mjs's real-window click now compares rows on the screen after
  the click (opening prints the conversation again).

## Tabs: up to eight conversations in one window (5 Dec 2026; eight since 9 Dec)

- **What and why.** The owner, after a window waited 9 h 12 min on three questions with nothing to say so: "drastically
  improve everything and the ui". Of three live designs on that night's real run
  (`~/Desktop/agentic-coder-redesign-2026-12-05.html`), their pick: **1 · Tabs on top**, one column as before, a tab for each
  conversation, one that waits on you in amber.
- **How** (`terminal/src/window/server.mjs`): the window server runs up to `TABS_MAX` (8 since 9 Dec 2026, the owner:
  "allow more than 4 conversations? i want up to 8"; 4 before) runs, each the real app in its own
  pretend terminal with its own bridge socket (`<pid>.sock` for the first, `<pid>-<n>.sock` after), key and kept state. The
  page sees the active run as it saw the one app before (`hello`, `state`, `reset`, `screen`); keys, pastes, drops and
  actions go to it alone; a resize goes to every run, so a tab shown later is drawn for the window. `tabs` carries every run
  in short (`tabsOf`: id, `titleOf` = its first message, `stateOf` = asks / work / idle / starting, since when). The page's
  `{ t: 'tab', op: 'new' | 'go' | 'close' }` opens one (`resume` for a saved one; a ninth is refused with words), shows one
  (a new `hello`), or ends one (it saves first). A new tab drops the window's own `--resume` (`withoutResume`). The window
  ends with the last run.
- **The page** (`ui.html`, `.ctabs`): the strip under the title bar, always shown, + at its end; ⌘T a new one, ⌘1–⌘9 one
  of them, ⌘W closes the shown one while there are two or more (⌘N still opens a window of its own). A tab's dot is blue
  while it works, grey when idle; since 10 Dec its colour says how it stands (the next section). The question card (`.perm.ask`, `.perm.needs`) is amber and
  says how long it has waited.
- **Telling you** : the Dock icon carries a badge with how many tabs wait on you and bounces once when one more starts to
  (the window's capability `core:window:allow-set-badge-count` and `allow-request-user-attention`); a tab still waiting after
  `ASK_NOTE_MS` (30 s) is said once by a Mac notification (`AGENTIC_WINDOW_NOTIFY=off` turns it off; never with a stand-in).
- **Tests**: `terminal/test/window.test.mjs` "the window's tabs" (a stand-in app per tab: new, shown, its own keys, one that
  asks, the most at once, a bad saved id, closed, the window ending with the last).

## A tab's colour: red stopped, yellow needs you, green done (10 Dec 2026)

- **What and why.** On 9 Dec (the owner: "when the chat / conversation is done, to blink or flash red to show me it needs
  my attention") a turn that ended while its tab was not in front flashed red, whatever its end: the window saw only
  "was working, now idle". On 10 Dec: "red for when there is an error or issue that stops the chat, yellow when it needs my
  attention and green when its done or complete or ready to move on to the next task". Their picks: red for an error,
  stuck, the step limit, a model that will not start or whose server keeps stopping, and an app that crashed; nothing when
  you stopped it yourself (esc, or "no" to a permission); each flashes until you have looked, then stays steady until your
  next message; a live preview before it was sent.
- **How it is known** (`bridge.mjs outcomeOf`, in each state as `outcome`): since your last message, the request's end
  line (the `done` item: its `reason`, one of done · error · stuck · limit · interrupted · declined, app-run.mjs
  `turn-end`, and its words) and the newest red note (tone `error`: "Could not start the model", "The model server keeps
  stopping"), each with its item's key. `server.mjs alertOf(prev, was, now, outcome, counted)` → `{ kind: error | needs |
  done, why }` or none: asks → needs; work → none (your next message or answer clears it); a new end → done green,
  `STOPS` (error, stuck, limit) red with its words (an error's red note after them), interrupted and declined none; a new red
  note with no end → red. Each end and note counts once by its key (`run.counted`); the first state of a connection (a
  start, /update's restart) only notes the keys it holds, so a resumed conversation's old end colours nothing.
- **Looked at** (`markSeen`): a colour is seen at once when its tab is the one shown and a page of the window is in front
  (`{ t: 'focus' }`), else when it is shown in front later. `tabsOf` sends `alert`, `why`, `seen`.
- **A crash** (`runGone`): an app that ended by itself with a code other than 0 (not closed, not /exit, which ends 0)
  keeps its tab, `state: 'gone'`, red, "The app stopped by itself (code N). Close this tab, then /resume it in a new
  one."; keys, pastes, drops and clicks to it are dropped; closing it (its ×, ⌘W) removes it, and the window ends once the
  last tab is closed, with that code.
- **Telling you**: a red not seen says so on the Mac at once (`noteStop`: "Agentic Coder stopped", the title and why, the
  Basso sound; `AGENTIC_WINDOW_NOTIFY=off`, never with a stand-in); a question still says so after `ASK_NOTE_MS` as before.
  The Dock badge counts every colour not seen yet and the questions waiting.
- **The page** (`ui.html`): `.ctab.al-error` (#ff5f5f), `.al-needs` (#ffd75f), `.al-done` (#5fd38d) colour the tab's words,
  dot and bottom edge; `.flash` (not seen) breathes the tab in its colour every 1.1 s and blinks the dot. Hovering says
  why (`tabWhy`). A `gone` tab's title is struck through, has its × even alone, and the page says why once when shown.
- **Tests**: `terminal/test/window.test.mjs` (`alertOf` and `outcomeOf` for every end; the real window server with a
  stand-in app per tab: yellow while it asks, green flashing behind and steady in front, cleared by the next message, red
  with why, nothing for your own stop, red for a note with no end, a crash kept and closed).

## Reading the rules like Claude Code (10 Dec 2026)

- **What and why.** The owner: "ensure it reads it all like claude code, at the start of a message, for its instructions
  and everything else it needs to complete the task". Measured that day in this repo: Agentic Coder read AGENTS.md (4 KB)
  and `~/AGENTS.md` whole and its memory, but never what CLAUDE.md imports: this repo's CLAUDE.md is `@AGENTS.md` +
  `@AGENTS-DETAILS.md`, and the details (275 KB, about 69k tokens: more than hearth's whole 64k window) never reached it;
  a folder's AGENTS.md also stopped the CLAUDE.md beside it being read. The pack of Claude's notes it reads with each
  request had last been built on 26 Nov (351 notes changed since). And on hearth no fact about the user was sent (3 Oct's
  "in full only to your own Macs"). Their picks: headings + matching parts, the pack built again before a message, the
  memory sent everywhere (settings.json `memoryToRemote: "all"`, the existing switch), a subfolder's rules too.
- **Imports** (`terminal/src/agent/rule-imports.mjs`, `prompt.mjs projectNotes`): each folder from the working one up to
  home gives its AGENTS.md and its CLAUDE.md (both; a CLAUDE.md of only `@` lines adds only its imports), and each brings
  what it imports (`importsOf`: `@path` at a line's start or after a space, outside code, with a dot or a slash; `~/`,
  relative to the file, or absolute; `importedFiles`: five deep, `IMPORT_DEPTH`, each file once). An import that fits the
  rules room after the rules files still to come (`keep`: an import never pushes `~/AGENTS.md` out) comes whole, labelled
  "imported by …"; one that does not comes as its map (`mapOf`: its # and ## headings with their sizes, and how to open a
  part), status `map`, and is listed in `mapped`. In this repo at every Context size: AGENTS.md whole, AGENTS-DETAILS.md
  as its map (about 4k characters), `~/AGENTS.md` whole: 9.6k of the 12k–110k room. `AGENTIC_RULE_IMPORTS=off` reads as
  before. The Instructions hub shows a map as "Its map, parts with each request".
- **Its parts with each request** (agent-memory.mjs `rememberRules`, called in agent-work.mjs before the memory's
  `remember`, memory or not, never for a helper or a job's wake): `sectionsFor` splits a mapped file into parts (each
  bullet paragraph or plain paragraph under its heading, `partsOf`, cached by the text) and scores them as a search engine
  does (BM25: rare words count more, a long part's words less; a word of its heading or bold title counts as two more
  mentions). A part comes when it shares two words or more with the request and scores at least half the best one's, best
  first, up to half the rules room (24,000 characters at most) and eight parts, put back in the file's order under their
  headings (`sectionsNote`). The first try, recall.mjs `byWords`' rule, brought /agents and MCP for "why does a tab flash
  red"; BM25 brings the tab colours section, and "what is the weather today" brings nothing. Written into the request itself, as the facts are, so nothing read before changes (the prompt cache
  holds); the screen's Context line names the parts.
- **A subfolder's rules** (`nestedRules`, agent-work.mjs): the first Read, Edit or Write of a file below the working folder
  brings the AGENTS.md and CLAUDE.md (and their imports) of each folder between, once a conversation (`rulesNested`,
  emptied by `reset`), on the end of that step's result, 8,000 characters at most.
- **The pack kept current** (`claude-pack.mjs freshPack`, from `rememberClaude`): before a request's notes are read, once a
  minute at most (`FRESH_MS`), when a note changed since the build (`packState`'s `newer`) or a Claude memory folder
  appeared that it does not list, the pack is built again with the same copies (about 0.8 s for 1,946 notes); a line says
  so. A pack never built is left alone; `AGENTIC_PACK_FRESH=off` turns it off.
- **Tests**: `terminal/test/rule-imports.test.mjs` (what is an import, five deep and a loop, both files with a small and a
  long import and the home rules kept, the parts for a request, a subfolder's rules once, the pack built again),
  `rule-imports-agent.test.mjs` (a whole message on a stand-in model: the part about the request rides with it, the map is
  in the instructions, a subfolder's rules come once), `agents-md.test.mjs` (this repo: AGENTS.md whole, the details as a
  map, under the smallest room).

## The editor follows whole paths only (5 Dec 2026)

- **What and why.** The owner's screenshot of a narrow window: the editor had tabs named "termin", "window", "src",
  "workbench-" and "window-workbench.test" (no .mjs), the open one saying "is not there", on six rows of tabs that left the
  file no room. The cause: a service that streams a tool call's arguments (Claude's API, hearth's seats gateway 18) gave the
  window the path as it was typed, and `workbench-host.js` followed each piece.
- **How.** `call-words.mjs`: `partialStrings(json, open)` names the strings still being written; `callWords` says `pathDone`.
  `bridge.mjs` sends `live.writing.pathDone` (a path the app names itself is whole). `workbench-host.js` follows a writing
  path only once whole. `workbench.js`: a tab kept from last time whose file is gone closes itself (`dropGone`, the read's
  `gone`), so tabs such pieces left in a folder's kept state go at the next start. `workbench.css`: the tabs are one row
  that scrolls sideways, the split button kept at its end, the shown tab scrolled into view.
- **Tests**: `call-words.test.mjs` (a path is whole once its closing quote has come); `window-workbench.test.mjs` "a path
  still being typed opens nothing…" (fails on the old code at its first check).

## Your other Mac's conversations in /resume (9 Dec 2026)

- **What and why.** The owner: "can the agentic coder from the m2 and m4 be connected for history?", then, offered
  two-way sync, "do it like claude code ?". Claude Code keeps each machine's sessions on that machine; its /resume
  shows your other machines' sessions too, and /teleport moves one to the machine you are on. Their pick: that, not a
  background sync (two Macs never write the same file).
- **How** (`terminal/src/app/conv-move.mjs`; door.mjs ops `convs` and `take`, `macConvs`, `takeFromMac`): /resume
  shows this Mac's list at once and asks each saved Mac's door (the ones /jumptomac keeps, with the key kept here,
  never asked for) for the conversations of the same folder: the same path with `~` for the home, else, away from
  home, a folder of the same last name (~/Desktop/PROJECTS/agentic-coder here is ~/Desktop/agentic-coder there).
  Their rows join the list as they come ("on server-1 · … · enter moves it here"); a Mac not reached says why in a
  row. Enter on one moves it: the door sends it whole (7 MB at most) with the lines typed in it (history.jsonl, its
  folder, from its start to its last save), marks its own copy `movedTo` (by the Tailscale name of the Mac that took
  it, never by what that Mac says) and leaves it out of later lists; this Mac saves it under the folder /resume was
  opened in (`movedFrom`, this Mac's path), adds the lines to ↑, and opens it. The source's /resume still lists its
  older copy, "moved to …". The folder, id and time stay last in the file (store.mjs `recentFolders` reads them
  there). `AGENTIC_OTHER_MACS=off` asks no other Mac. A door from before this answers "the door does not know that",
  said as "runs an older Agentic Coder". Tests: `terminal/test/conv-move.test.mjs` (the folders, the move, the rows,
  a real door on this Mac).

## Your Macs share their conversations, and the model button's menu (12 Dec 2026)

- **What and why.** The owner: "make it so the 2 agentic coders share conversations? so i can resume on one if i need
  to", picking one shared library (every conversation on both Macs, so one can be resumed while the other is off), Ask
  first before taking over one open in a window on the other Mac, every folder matched by name, and the tags on the
  start page and in the window's lists; then "when i click on the middle button, i want it to bring up a dropdown menu
  too". Both were shown live first (the real window page and start page on their own conversations, a stand-in app).
- **The library** (`terminal/src/app/conv-sync.mjs`; door.mjs ops `sync-list`, `sync-get`, `sync-poke`, `let-go`,
  `pullFrom`, `startSharing`, `pokeMacs`, `letGoFromMac`): the door (`runDoor`) asks each saved Mac every `SYNC_MS`
  (20 s), and 1.5 s after that Mac pokes it (the app pokes after a save, `pokeMacs`, one every 4 s at most), for its own
  conversations (`ownIndex`: not a copy, not moved, at most 7 MB, not under the temp folders; read from each file's last
  4 KB, cached by time and size), and keeps what is new (`wanted`, `keepCopy`, `BATCH` 6 MB an answer) with `mac`, the
  Mac it was last worked on, just before the folder in the file. A save here drops `mac` (saveSession writes from
  memory), so a tag always says where a conversation was last worked on and only own ones are offered. Its folder
  here (`folderFor`, kept in `shared/folders.json`): the same path, else a folder of the same name with conversations,
  else ~/x, ~/Desktop/x, ~/Desktop/*/x, ~/Documents/x. Typed lines go to ↑ once. Two Macs' clocks are never compared:
  `shared/state.json` keeps `got` (their time of the copy here) and each offer carries `base` (their `got` for ours).
  Nothing new since the copy: nothing asked; theirs went on from our latest (`base` ≥ ours): kept over ours; both went
  on (`clash`): the messages decide: one holding the other's as its start is the same conversation further on, else
  theirs is kept beside ours as `<id>.<mac>`, "(M2's version)". Nothing is deleted. `shared/status.json` is the last
  look's answer per Mac.
- **Open windows and Ask first** (`terminal/src/app/app-shared.mjs`): each window writes `open/<pid>.json` with the
  conversation it has open (each second and at each save; a gone pid is not counted); `sync-list` sends them, kept in
  `shared/open.json` for 90 s, and the lists say "● open on M2" (store.mjs `listSessions` `openOn`). Opening one asks
  first: the window's own card, the app's picker (`kind: 'take'`, `askTakeOver` in resumeSession, `takeOver`). Yes sends
  `let-go`: that Mac's door leaves `open/letgo-<id>.json`, its window takes it within a second (`sharedTick`), stops
  any reply, stops saving it (`shouldSave`), says "Continued on M4 at …" and sends nothing more into it (`letGoBlocks`;
  /resume brings it back, asking first); then the door sends its last save, kept here (as a clash, so both are kept if
  both went on), and it opens. Not reached: the copy here opens, said so.
- **Names**: settings.json `macNames` ({ "server-1": "M2" }, store.mjs `macName`) and `thisMac` ("M4"); else a Mac's
  own name. The window's Chats list: "Shared with M2 · up to date" or "M2 not reached" (`sharedLine`, the state's
  `shared`); the tags in its home rows, the Chats list and ⌘K; the Menu's rows (home-looks.jsx).
- **The model button's menu** (`terminal/src/app/model-menu.mjs`, ui.html `#mdrop`): the set-ups saved in settings.json
  `remotes`, each with where it runs and a ✓ on the one in use, the model's efforts, and /model and /connections a row
  away; ↑↓, enter, 1–9, esc. A pick runs `/remote <word>` (hearth · claude · service · computer) or `/effort <id>` as
  typed, so its questions and notes come as they do for the command.
- **Tests**: `terminal/test/conv-sync.test.mjs` (the offer, the rules, a copy, a clash both ways, folders, open
  windows, the take-over's mark, the line and the menu's list, and two homes through a real door), window-page.test
  (the menu, the tags, the line, Ask first in a real browser), home-looks.test (the Menu's tags).

## Tasks from hearth's Orchestrate (10 Dec 2026)
hearth's staff window has an Orchestrate panel where an operator can give this Agentic Coder a task. A window that runs on
hearth (its key, /remote hearth) asks hearth's door for its tasks every 15 s with that same key (`terminal/src/app/hearth-tasks.mjs`,
`GET <site>/door/api/tasks?tool=agentic-coder`), shows a note, and sends the next one as a typed message once the window is free
(no reply under way, nothing queued). hearth hears `working` when it's sent, then `done` or `failed` when that reply ends
(app-run.mjs turn-end). hearth hands each task to one window only. A window not on hearth asks for nothing. Test:
`terminal/test/hearth-tasks.test.mjs`. `AGENTIC_TASKS_MS` changes how often it asks.

## The window redone: one rail, the places, sleeping tabs (11 Dec 2026)

- **What and why.** The owner: "drastically improve the ui and tabs and add new features … more optimized and robust". Their
  picks: the window and its pages (the terminal unchanged), one rail plus the tabs on top, all four new parts (Review changes,
  an Agents board, ⌘K, a Git / Gitea panel), and speed + stability; then tabs that drag (`tabDrag*` in ui.html, `moveRun` in
  server.mjs, pushed first), and of the design page "its perfect". The design is on the owner's Mac only (it names their servers).
- **The layout** (ui.html, `places.js` and `places.css`, put into the page by server.mjs at `<!--places-->`): the title bar is
  44 px with only the account box, the model, the usage pill and ⌘K (`.kbtn`; fitBar's `.l` keeps an empty `.lsp`). Under it the
  rail (188 px; 52 px icons only when folded with ⌘B, kept in localStorage `rail-folded`, under 1000 px, or beside an open file:
  `railFit`) holds every place: New chat ⌘T; Work (Chat, Chats: the old side bar, Agents, Review, Git); Code (the workbench's bar,
  moved before `.codeat` by `placeAct`); Automate (Loops, Memory); Set up (Connections, Profiles, Instructions, Harness, Remote
  models); Lab (Arena, Flow, Test builder, Bonsai, All docs); then Settings, Help, Fold and the folder line (the folder menu). A
  section folds by its heading (`rail-shut`). The tabs sit over the chat and over each place (`#pview`, over `.wbrow`, which keeps
  its scroll and editor); a tab click or esc is the chat again, and while a place is in front no key or paste goes to the app.
  Loops, Connections and Settings run their slash command in the chat. Only a fold you make glides (`.anim`).
- **The hub's pages inside the window** (`places.mjs` `/places/page`): the window server starts the hub once (weights.mjs, its
  folder the window's) and the place is an iframe of that page (`PAGES`); Browser opens it outside (`/places/open`).
- **Agents** (`/places/agents`, each second while shown): a card per tab from server.mjs `agentsOf` (state, what it does now, the
  request's time, tokens and speed, its helpers, model and server) and per loop on this Mac (`loopsNow`, each window's
  `loops/<pid>/state.json`); Open, Answer, Stop (`{ t: 'tab', op: 'stop' }`: esc in that tab), Wake, Sleep (`op: 'sleep'`).
- **Review** (`reviewOf`, `reviewAct`): the repo's uncommitted changes: `git diff` hunk by hunk, the staged ones as kept, new files.
  Keep = `git apply --cached` of the hunk, Unkeep = `-R --cached`, Undo = `-R` on the files; a hunk is found again by its id (a
  hash of its text), so a list out of date does nothing ("stale"). A new file is kept with `git add` or moved out. Undo all reverses
  the unstaged diff and moves new files out; every undo first copies what goes to `<home>/window/undone/<when>/`. Commit… and
  Commit and open PR send a message to the conversation, so the push gate and permissions hold; the window never pushes.
- **Git** (`gitOf`, cached 30 s; Fetch = `fresh=1`): branch, upstream ahead/behind, uncommitted count, when fetched, 15 commits,
  and the open pull requests with their checks from GitHub's or Gitea's API (`remoteWeb`), read with git's own sign-in for the
  host (`git credential fill`, never asks) through curl, so git's CA setting holds and the token is on curl's stdin, not its
  command line. Pull is `--ff-only`; Push and New PR go to the conversation. Only an address it showed opens (`/places/open-url`).
- **⌘K** (`palOpen`): places, tabs, actions (New window ⌘N, fold, another folder, Finder), the saved chats, the slash commands
  (`/places/commands`, commands.mjs) and the repo's files (`/places/files`, `git ls-files`; opened in the editor). The group with
  the best fit for what is typed comes first; enter opens, ⌘enter opens a chat in a new window. Its input is `#fq`.
- **Sleeping tabs** (server.mjs `sleepMs`, `canSleep`, `sleepRun`, `wakeRun`): one window with 5 tabs was 5 apps of 124–153 MB.
  A tab not shown, idle `AGENTIC_TAB_SLEEP_MIN` minutes (20; `off`), with no question, typed text, panel, loop, helper, unseen
  colour, and a saved conversation (bridge.mjs now sends `session`), saves and ends its app; its tab stays (`asleep`, zz). Shown,
  once its app has ended, a new app `--resume`s it in the same place (a new tab id). The window ends when its last awake app does
  and it is closing; otherwise the tab beside a closed one wakes.
- **Speed and stability**: the service's GPU look (panels-machine.mjs) is made once and never again on hearth (its door gives no
  GPU numbers), and a service that does not answer is asked half as often each time (5 min at most); the page dials a dropped link
  again after 0.5, 1, 2, 4, then every 8 s (a little apart), at once when the Mac wakes, the network returns or the window comes
  to the front, and the bar says when; the tab strip draws again only the tabs that changed.
- **Tests**: `terminal/test/window-places.test.mjs` (Review on a real repo, Git and ⌘K's files, `canSleep`, a tab asleep and woken
  through the real window server), `window-page.test.mjs` (the places in a real browser: Keep and Undo, the keys held, ⌘K, ⌘B, the
  fold's path every frame), and the older page tests on the palette and the rail.

## A page that says what is so (13 Dec 2026)

- **What and why.** The owner asked hearth (lean, from the Desktop) for a page of where five names are defined, the three
  newest pull requests and its step count, then: "did hearth do this correctly?". The places were right; three of the five
  snippets, under "the exact lines", were cut where Read's find stopped (6 lines either side) and closed with braces of its
  own; it typed base.css out and stopped at line 61 of 102, so the toast and the table drew bare at desktop width; and it
  counted its steps by hand (29, listing 5 commands and 8 browser checks where it ran 6 and 9). Their picks: "A · Full",
  both numbers for a count, whole definitions up to ~80 lines, the base styles filled in and checked.
- **Whole definitions** (`terminal/src/tools/definition.mjs`, used by Read's find in agent/tools.mjs; `linesAround`'s
  `spans`): a hit on the line that defines the name (function, class, const, method, `name:` key, or an `id: 'name'` row,
  whose object is the definition) brings it to its end, its comment lines above it too: braces counted with strings and
  comments left out, brackets for a value with no brace, Python by its indent. Past `DEF_MAX` (80) lines its first 80
  come with "goes on to line N: Read with offset X and limit Y". Any other hit keeps its 6 lines either side.
- **The base styles filled in** (design-system.mjs `fillBase`, `hideBase`, `realBase`; agent-pages.mjs `fillBasePage`,
  after every Write or Edit of a page, beside the studio's build): a page writes `BASE_MARKS` (`/* base: DESIGN/bank/
  base.css */ /* end base */`) and the app puts the whole of base.css between them as one line (whatever stood there goes,
  a typed copy too); Read shows it folded and an Edit naming the fold means the real line. The bank's note and skeleton say
  so (`BASE_FILL`); the model is told once a turn a page.
- **The page check says what is not so** (`terminal/src/flows/page-truth.mjs`, run with the layout check by agent-pages.mjs
  `pageTruth`, so in the lean harness too): `quoteProblems`: a code block headed by `file:line`, or lines that each start
  with one, must read as that file does there (a line "…" marks lines left out, "..." in a line words left out, a part of
  a line of 12 characters or more is a fair quote, a lone `}` never is); the file is found from the working folder or
  among the files the conversation read. `styleProblems`: base classes used with no styles, a class the script adds that
  no style names, a table styled only inside a phone's `@media (max-width)`. Three quote problems at most, then a count.
- **The app's own count** (agent-checks.mjs `countDue`, agent-said.mjs `asksForCount`, `stepCountLine`; `turn.toolCalls`,
  `turn.planCalls` beside `turn.steps`): a request that asks how many steps or tool calls it took gets, with each step's
  result, the steps so far (its replies; the answer is one more) and its tool calls (TodoWrite said apart), and is told to
  give both from that. A fact, not a check: on in the lean harness.
- **The Desktop page skill** (the owner's `~/.agentic-coder/skills/page-on-my-desktop.md`, not in the repo): data that
  changes says the date and time it was read.
- **Tests**: `terminal/test/page-truth.test.mjs` (find on a long file, where a definition ends, the fill and its fold, a page
  saved with the marks through the agent, quotes cut short and fair, the styles, the count with each step and none
  without), `design-system.test.mjs` (the skeleton shows the marks; the note says to leave them empty).

## Switches, hidden errors and the rules map (14 Dec 2026)

- **What and why.** The architecture audit of 14 Dec 2026 (`docs/reports/agentic-coder-architecture-audit-2026-12-14.html`)
  found 159 `AGENTIC_*` switches read in 289 places with no one list, 561 errors caught without a word, and CLAUDE.md
  importing this whole file (~80k tokens before every Claude Code session's first word). The owner picked the full
  rebuild; these three are its first step.
- **One list of switches** (`terminal/src/env.mjs` `SWITCHES`): each switch, who it is for (`you`, `process`, `tests`,
  `old`) and what it does. The code still reads `process.env` at each use (a test may change one). `/status` has a
  Switches row with the ones you set (`switchesLine`: never the app's own or the tests'; a key shown as its first four
  letters). `terminal/test/env.test.mjs` fails when the code names a switch the list does not, or the list one nothing reads.
- **Hidden errors kept** (`terminal/src/quiet.mjs` `noted`, `notedAs`): a catch around a write, a save or a fetch keeps
  one line in `<home>/logs/errors.jsonl` (moved to `errors.1.jsonl` past 2 MB; a missing file or a stop is not an error;
  inside a test run with no home of its own, nothing). It imports nothing of the app, so any file may use it. `/status`
  says how many came in the last day and the newest (`quietCount`). Reads of a file that may not be there stay silent.
  `terminal/test/quiet.test.mjs`.
- **The rules map** (`AGENTS-DETAILS-MAP.md`, `bun run rules-map`, rule-imports.mjs `rulesMap`): CLAUDE.md imports the
  map; a map's first line names the file it maps (`MAP_MARK`), and `importedFiles` follows it there, so this app reads
  this file as before (its map with the rules, its matching parts with each request). After a change to this file run
  `bun run rules-map`; `terminal/test/rules-map.test.mjs` fails until the map is in step.
- **Tokens at the conversation's own rate** (agent.mjs `tok`, `learnTokPer`, `sentChars`; agent-said.mjs `TOK_PER`,
  `tokensAt`, `tokFor`): everything the agent sizes (what the conversation holds, the cleanup line, what a cleanup frees,
  a result's room) was characters ÷ 3.6, and after a cleanup the whole count was that guess until the next reply. Now each
  reply's own count of its prompt teaches the agent its rate (characters sent ÷ prompt tokens, blended half and half; only
  from 2,000 tokens up and between 1.5 and 6 a token, so a server counting only its uncached part teaches nothing), and
  a new model starts from 3.6 again. A part used on its own (a test's stand-in) counts at 3.6 (`tokFor`). The door's own
  count on hearth (`doorPer`) is the door's rule and is unchanged. `terminal/test/token-rate.test.mjs`.
- **What a server can do, asked, not named** (`terminal/src/agent/abilities.mjs` `abilitiesOf`, `canOf`; `Agent.can`):
  the core asked "is this hearth?" in 39 files. Now it asks the server's abilities (`holdsTop`, `appendsNotes`,
  `tidiesLate`, `window`, `writesInParts`, `resendsStalls`, `keepsCutThought`, `shortSteps`, `aloneInBypass`,
  `appInBypass`, `sizes`, `asksBeforePr`, `appStepsDownThinking`, `warmsHelpers`, `costlySteps`, `ownServer`,
  `btwBeside`, `sideJobsThink`, `mcpFamily`), each answered as the core did by kind before, so nothing behaves
  differently. A new kind of server is an entry there. The transport (how a request goes and its stream is read) stays in
  client.mjs; hearth's sizes and windows themselves are models/runtime/remote.mjs's. `terminal/test/abilities.test.mjs`.
- **The small-model pack** (`terminal/src/agent/small-pack.mjs` `packOn`, `packChat`, `packAsk`, `packPaths`,
  `packRead`): what the app does around the model's steps when it decides (a greeting as chat, a question first, the
  focused paths, the request's kind and bug steps, reading ahead) left work() for one part of its own; work() asks it
  only when the app decides (`packOn`: not when the model decides, which the lean harness, Claude and hearth do, and not
  for a job's wake), so the loop is the same for every model. The answer's checks (agent-answer.mjs, agent-checks.mjs)
  are the pack's too, each switched by `hook()`, which is off for all of them on the lean harness. The order is as
  before (the skill is picked after the question, on the request as answered). `terminal/test/small-pack.test.mjs`.
- **One owner for what the conversation holds, and a list of what parts share** (`terminal/src/agent/ledger.mjs`
  `Ledger`, `ledgerOf`; `Agent.ledger`, its `ctxUsed` and `tokPer` read the ledger): the count was written from nine
  part files, each with its own arithmetic. Now a part says what happened (`add` a text or tokens, `swap` a text for
  another, `free` what a cleanup freed, `served` the server's count, `recount` from the messages) and the ledger keeps the
  number and the rate (`learn`). `terminal/test/ledger.test.mjs` fails if a part writes the count itself.
  `terminal/test/agent-parts.test.mjs` lists the 13 fields more than one part writes (busy, carried, the per-message
  lines, the cut Write, the plan…) with why; a new field written from a second part fails it until it is listed.
- **The inner layers** (`terminal/src/shared/`, `terminal/test/layers.test.mjs`): what two layers both need lives in
  `shared/` and imports nothing of the app: `words.mjs` (wordsOf, from recall.mjs), `secrets.mjs` (looksSecret,
  holdsSecret), `search.mjs`, `command-words.mjs`, `ladder.mjs`, `mcp-names.mjs` (was agent/mcp.mjs), `docs-dir.mjs`
  (was app/), `repo.mjs` (findRepo, isAppCode, from app/update.mjs). The old files give the names on, so no import
  changed. The test holds three rules: shared/ imports nothing of the app; the agent never imports app/, window/ or web/;
  the tools never import the agent or the screen (the browser tool may take Chrome's finder from flows/layoutcheck.mjs).
- **The sandbox: sites on a list, and once outside** (`terminal/src/tools/net-proxy.mjs`, `tools/sandbox.mjs`
  `fenceBlocked`, agent-step.mjs `outsideAsker`, the Bash tool in agent/tools.mjs; 14 Dec 2026, the owner's pick in the
  core rebuild). Outside Bypass a command reached no site and anything the fence turned away needed Bypass, which opens
  everything. Now a proxy on 127.0.0.1 (a free port, started the first time a fenced command runs; `AGENTIC_NET_PROXY=off`
  for none) takes a fenced command's requests through `HTTP_PROXY`/`HTTPS_PROXY` (`proxyEnv`; nothing local goes through
  it) and lets through only the sites on the list (`NET_DEFAULT`: npm, PyPI, GitHub, crates, Go, RubyGems, bun; and
  settings.json `netAllow`, `/permissions net add|remove <site>`); a name under a listed one counts, an address never.
  The fence opens that one port (`sandboxed` `proxy` → the profile's `local`) and nothing else, so a tool that ignores
  proxy settings still reaches nothing. Any other site gets a 403 that names `/permissions net add`. A command the fence
  turned away (`fenceBlocked`: a file, a program, a server, the internet; not ps or top, not ssh or signing) gets one
  question with the reason ("Run it once outside the sandbox?", the ask card's `outside` line) and, after a yes, runs
  once with no sandbox (`view.outside`); never in Plan or Don't ask, never in a helper, never with nobody there.
  The remote rules (PERMISSIONS, HARNESS, TOOLS) say so. `terminal/test/net-proxy.test.mjs`, `fence-outside.test.mjs`.
- **The agent's event feed** (`terminal/src/agent/feed.mjs` `FEED_TYPES`, `feedLine`, `attachFeed`, `readFeedLine`):
  every event the Agent emits as one versioned JSON line (`{ v: 1, t, at, … }`; functions out, a picture's data as its
  size), the same for every front end. `coding -p --events` prints it on stdout (the answer and the app's lines go to
  stderr; its questions follow `--mode` as `coding -p`'s do). The Mac window gets it beside the screen's state
  (window/bridge.mjs `feed`, attached in app-agent.mjs; `{ t: 'feed', e }`), and its page keeps the newest 2,000
  (`S.feed`): the page still draws from the screen's state; drawing it from the feed is the next step. `--loop-events`
  is unchanged. `terminal/test/feed.test.mjs` fails for an event the agent emits that the feed does not list.

## Commit, push and send: signing set up, Send and /powers (17 Dec 2026)

- **What and why.** The owner, with the signing-key build plan: "can we add this to the agentic coder? … i want to
  give it everything i can, so it can commit and push and send stuff to the factory and anything else i tell it to
  do". Their picks: the full set; a push with no question in Bypass (it already was: `judge`; only the words said
  "always"); pull requests on the folder's own repo, whatever its host; existing keys only (nothing makes a key);
  this Mac and the M2.
- **Why a commit is not signed** (`tools/ssh.mjs` `signingStatus`): one reason the app and the model branch on,
  `no-config`, `missing-file`, `no-pubkey`, `not-in-agent` or `no-agent`, from git's settings, the public half and
  `ssh-add -L` (public halves only); never a key's own file. `signFailure` reads the same from a failed commit's
  output, and `signHint` starts with a tag (`[signing:not-in-agent]`, `[signing:no-pubkey]`).
- **A key the agent could not be given** (Case B): the Bash tool asks once (agent-step.mjs `signingAsker`, the Ask
  card: the `ssh-add --apple-use-keychain <key>` line for the user's own Terminal, Done or Not now). Done:
  `forgetSigning`, `signingReady`, and the command runs once more, saying so. The passphrase stays in their Terminal and
  the Keychain; signing is never turned off to get past it. Not for a helper or Don't ask.
- **Signing set up** (Case C, `configureSigning`): `gpg.format ssh`, `user.signingkey` (the `.pub`), `commit.gpgsign
  true`, global or `--local` ("here"); nothing is written unless the key and its `.pub` are both there. `signingKeys`
  lists the keys in `~/.ssh` that could sign. From `/powers signing <key> [here]` and `coding powers signing <key>`;
  the model runs the latter with Bash (the Send tool's description says so; no tool of its own, which would cost every
  request its words).
- **Send** (`tools/send.mjs`, the `Send` tool, `coding send`): push the branch (`-u origin`), open a pull request on
  the host from origin (GitHub's REST, or Gitea's `/api/v1`), or use the one open from the branch, and add the
  repo's labels. The base and labels are the repo's own git config, `agentic.send.base` and `agentic.send.labels`
  (hearth: `graphite-ui`, `factory-ready`); else the repo's default branch, no labels. A label the repo lacks is said,
  never made. It commits nothing (another session's files in the folder are never swept in; it says how many stayed
  behind). On the base branch it only pushes. The key comes from git's credential helper (`GIT_TERMINAL_PROMPT=0`),
  stays in memory, and is taken out of any error; the host's certificate from `http.sslCAInfo`. Offered only in a repo
  with an origin, to the main agent (agent.mjs `sendOn`, once a folder; `AGENTIC_SEND=off`), last in the list.
  Judged as a push (permissions.mjs): Bypass runs it, plan refuses it, every other mode asks each time, and it waits
  for the repo's full check (`pushGate`).
- **/powers and `coding powers`** (`app/powers.mjs`): a row each, as /status: signed commits (a key not held yet is
  given to the agent first, as before a commit), the keys you have, the ssh agent, the servers `~/.ssh/config` names,
  this repo, git push in this mode, the sign-in (whether git has one; never shown), pull requests (the host's own
  answer: can it push), and Send's base and labels. In the / menu where there is room, the first to go; not in
  /settings, which fills an 80 × 24 window exactly.
- **Tests**: `terminal/test/ssh.test.mjs` (each reason from real git settings, with git's global settings in a file of
  the test's own; the keys and setting up; Case B through the Bash tool, git a shell function), `send.test.mjs` (a
  stand-in Gitea and GitHub on a free port, the push to a bare repo; nothing pushed when the sign-in is refused; the
  key in no answer), `powers.test.mjs`.

