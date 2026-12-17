# Agentic Coder

*Formerly Bonsai Code (renamed 28 Sep 2026, when the brain became swappable).*

*Local-Agent-1.* A Claude Code–style coding agent for your terminal, running a local model on
this Mac. Nothing leaves the machine, unless you point it at a model on another machine of
yours with [`/remote`](#a-model-on-another-machine).

## Install

**You need:** a Mac with Apple Silicon (M1 or newer), 16 GB of memory, about 12 GB of free
disk, and an internet connection for the first install.

**Paste this into Terminal:**

```sh
curl -fsSL https://raw.githubusercontent.com/BuzzScud/Local-Agent-1/main/install.sh | sh
```

It does five steps and prints a ✓ after each:

1. **Checks your Mac**: macOS, Apple Silicon, memory, and Apple's command line tools. If the
   tools are missing, a window opens to install them. Finish it, then paste the line again.
2. **Installs Bun** (what builds and runs the app), if you don't have it. It asks first.
3. **Downloads Agentic Coder** into `~/agentic-coder`.
4. **Builds the app** and adds the `coding` command (in `~/.local/bin`, added to your PATH).
5. **Gets the model.** It asks first, then builds the model server (llama.cpp, about 3
   minutes; it offers to install `cmake` with Homebrew if it's missing) and downloads about
   8.2 GB: Qwen3.5 9B plus two small helper models. If you say no, run `coding setup`
   later.

When it says **Done**, open a new Terminal window and start it in any project:

```sh
cd ~/your-project
coding
```

**Terminal only (no model download).** If the model runs somewhere else (another machine of
yours, Ollama, LM Studio, or an API), the installer asks "Where will the model run?": answer
**2**. It skips the 8.2 GB download and the model-server build, then asks for the address (and
the API key, if there is one), checks them, and saves them. To skip the question:

```sh
curl -fsSL https://raw.githubusercontent.com/BuzzScud/Local-Agent-1/main/install.sh | sh -s -- --terminal-only
```

Later, `coding connect` does the same step again, and `/remote` in the app changes it.

You can run the installer again at any time. It updates the code and skips the parts that
are already done. Options: `AGENTIC_DIR=~/somewhere` picks the folder, and `AGENTIC_YES=1`
answers yes to every question (`curl … | AGENTIC_YES=1 sh`).

<details>
<summary>Install by hand instead (the same steps)</summary>

```sh
xcode-select --install                     # Apple's command line tools (skip if you have them)
brew install cmake                         # needed to build the model server
curl -fsSL https://bun.sh/install | bash   # Bun
git clone https://github.com/BuzzScud/Local-Agent-1.git ~/agentic-coder
cd ~/agentic-coder
bun install
bun run install-cli                        # builds the app from GitHub's main, puts `coding` in ~/.local/bin
export PATH="$HOME/.local/bin:$PATH"       # add this line to ~/.zshrc too
coding setup                               # model server + models, about 8.5 GB
```
</details>

**Check that it works:** `coding -p "what is 6 times 7"` should answer 42. The first
answer takes a little longer while the model loads.

<details>
<summary>If something goes wrong</summary>

| You see | Do this |
|---|---|
| `command not found: coding` | Open a new Terminal window, or run `export PATH="$HOME/.local/bin:$PATH"`. |
| `cmake is missing` | `brew install cmake` (Homebrew: [brew.sh](https://brew.sh)), then `coding setup`. |
| `… is damaged (SHA-256 …)` | A download broke. Delete the file it names, then run `coding setup` again. |
| `The first build failed` | Its log is in `~/.agentic-coder/logs/update.log`. |
| The model is slow or won't start | Close other big apps: the model needs most of a 16 GB Mac's memory. |
</details>

**Update:** just start `coding`. The app is always GitHub's main (since 18 Oct 2026): each start
asks GitHub for its main (with no internet, the main this Mac last saw), builds the app from a clean
copy of it when its code changed (`~/.agentic-coder/build/main`), and the door restarts on the new
version. A change in the folder is in the app once it is pushed to main; until then, try it with
`bun run start`. The folder is also fast-forwarded to main for that (only on main, never over files
you changed). `AGENTIC_NO_PULL=1 coding` skips asking GitHub. A launcher from before this needs one
last `bun run install-cli`. `coding status` (or `/status` in the app) shows what runs against
GitHub's main: this app, the `coding` command, the window, the door, this folder's own changes and
your other Macs, and what happens next for any that is not main.
**Commit, push and send:** `coding powers` (or `/powers`) checks what it can do from the folder: signed
commits, the ssh agent and servers, git push, git's sign-in, pull requests and Send, with the fix for
any that is missing. `coding powers signing <key>` points git at a signing key you have (it never makes
one or asks for a passphrase). The Send tool, and `coding send`, push the branch and open its pull
request on the repo's own host, GitHub or Gitea, with git's own sign-in (no `gh`), labelled as
`git config agentic.send.labels` says. A push asks first, but in Bypass.
**Its own window:** with Rust installed (`rustup.rs`), `coding` builds Agentic Coder's Mac window by
itself, in the background (a few minutes the first time), and opens in it from the next start; it
builds it again whenever GitHub's main changes it. Without Rust, `coding` runs in the terminal and
says how to get the window; `AGENTIC_WINDOW=off` keeps the terminal.
**The workbench in the window** (26 Nov 2026): the bar at the window's left edge opens Files, Search and Source control;
a file opens in VS Code's editor part, in tabs and side by side, with the conversation in a column beside it. ⌘P goes to a
file, ⇧⌘P runs a command, ⌘J shows Problems and a terminal in the folder, ⌘S saves. What you type there is the file's,
never the app's. Since 27 Nov 2026 it also follows Agentic Coder as it works and puts each reply's changes up for review
(Keep or Undo, file by file), goes to definitions and renames across files (F12, F2), runs and marks your tests, debugs
a file with breakpoints (F5, F9), previews a page, and writes your commit message.
**Map** (14 Dec 2026): under Code in the window's rail, the folder you work in as a flow chart of its folders, an
Obsidian-style graph of every file and what it imports, and a card per folder, each fitting the window; a click on
anything opens its note (what the file says it does, what it links to and what links back). "Agentic Coder" at the top
maps this app's own code instead, with its flow chart drawn by hand (`terminal/src/app/map-hub.mjs`, `map.html`).
**Uninstall:** delete `~/.local/bin/coding`, `~/.agentic-coder` (the model files and
settings) and `~/agentic-coder`.

## Use it

```
cd any/project
coding                     # start here
coding "fix the tests"     # start with a first prompt
coding -c                  # continue the last conversation in this folder
coding -p "what does x do" # answer once and exit
coding -p "fix the tests" --mode dontask  # for scripts and CI: edits go through, whatever would ask is refused
coding --way model         # the model decides, like Claude Code (/effort shows it as Who decides)
```

### /agents: spec, plan, test-first build, verify, review, ship

`/agents build a Kepler solver: where an orbit is at time t` takes one request through six stages
(after Addy Osmani's agent setup), drawn live as an agent tree (after the agent-tree screen of
Claude Code's /advisor): the main model at the top, the stage's four steps as bars, three helpers,
the second opinion on call down the left, the session log and one status line.

| Stage | Its four steps | What it leaves |
|---|---|---|
| 01 Define | ask · answer · write · check | a short interview, then `SPEC.md` and `CONSTRAINTS.md` |
| 02 Plan | look · split · checks · write | `tasks/plan.md` and `tasks/todo.md`; the second opinion reads it, then your one yes ("looks fine" is not a yes) |
| 03 Build | red · green · check · save | per task: a failing test, the least code to pass it (three tries, then it asks), the whole suite, a rewind point and the second opinion |
| 04 Verify | suite · run · cross · proof | the request run the way you would, and checked a second way (for math: another method) |
| 05 Review | read · find · show · grade | five areas (math gets correctness, stability, precision, speed, readability), each finding with file:line and a fix; a critical one goes back to Build |
| 06 Ship | code · security · tests · merge | three reviewers, `tasks/ship.md`, GO or NO-GO and how to roll it back |

It never commits: every step is a /rewind point, and the report says to read `git diff`. It stops
and asks on the stop list: auth, payments, deploys, migrations, secrets, deletions, a test's
expected value or tolerance changed, a new package, a task over 100 lines or 3 files, and a test
that will not pass after three tries. Verify, Review and Ship only read. The second opinion is the
review model from `/subagents`; without one, the main model with a fresh context.

While its tree is open: 1–3 or ↑↓ enter answer, p pauses, esc shows the chat with one live line
(esc or `/agents` opens the tree again), and a message you type goes with its next step. In
Terminal or iTerm2 the window grows to 112 × 59 while it runs and goes back after
(`AGENTIC_AGENTS_RESIZE=off` leaves it); under 38 rows the tree is drawn as lines. `/agents demo`
shows it on a pretend run, `/agents stop` ends a run, `/agents resume` picks up one that did not
finish (`.agentic/agents/run.json`). `coding -p --agents "…"` runs it with no screen. The Arena's
**Agents check** (`/test agents`) measures it against a plain request. `/morning` gave /agents its
row in the `/` menu and is typed in full now.

### /loop: a message sent again by itself

`/loop` sends a message again without you: every so often, or until its job is done. It is one
command for everything about loops:

- `/loop` alone opens the loop board in this window: your loops, or, with none yet, the Library.
  The Library is a shelf of loops to load: ten ready-made ones (Watch the tests, Fix until green,
  Build and lint guard, Flaky test hunter, Watch CI, Release watch, Dev server check, Log watcher,
  Work digest, Docs keeper), the ones you kept, and a project's own. Typing finds one by name.
  Loading one fills in every step and opens the wizard at its last step to check; a loop that needs
  one thing from you (a page, an address, a log file) asks for it there, with a ready answer.
- `+ New loop` in the Library is the setup wizard: What (pick one of five, or type your own), Where
  (this folder or one of your recent projects), How often, Until, and Start, with a picture of the
  loop beside it that fills in as you answer. At Start, a name under Save as keeps it to load again,
  for you in every project, or in the project (shared through git; a loop that came with a project
  runs only after your Start, once). `^E` on a loop you kept shows every field on one page.
- `/loop` and a loop's name loads it: `/loop watch the tests`.
- `/loop` and a sentence opens the wizard's last step filled in from it, to look at and start:
  `/loop run the tests every 10 min until 6pm`, `/loop fix the failing tests until they pass`,
  `/loop read bun.sh/blog every hour, stop after 5 runs`. The short forms still read the same
  (`/loop test 5m`, `/loop debug`, `/loop web 30m <what to read>`, `/loop 10m <message>`).
- `/loop stop`, `/loop pause`, `/loop run` (all, or one loop's number) and `/loop 2 every 7m`
  change loops without opening anything.

A loop belongs to the window it was made in: it works in the folder picked at Where, in the mode the
window was in, and ends when the window closes, when a run says its job is done, or after 24
hours. A fixing loop's "done" is checked: the app then runs the project's tests itself, and the loop
ends only if they pass (else the next run is told which still fail). Each run is a fresh conversation, told how the last runs ended. With the model off, Start
turns it on; a loop's runs wait while the model loads or the window itself is answering. On
this Mac's model one run goes at a time; on a service, three.

The board (`coding loops` shows it in any terminal) has a card per loop: what it is doing now,
how its last run ended, when it runs next and what became of your last note, with its buttons
under them (Run now, Pause, Stop, Undo, Open; Yes, Always, No when a run asks; Go and Skip when it
waits for your go). `←→` picks a button and `enter` presses it; `↑↓` picks a loop. Typing always
goes in the box under the cards: a note to the picked loop (its run reads it at its next step;
between runs, the next run starts with it), or a `/loop …` line. `tab` (or `^N`) is the Library;
esc goes back to the chat, and the loops go on.

A debugging run that ends with fewer failing tests than it started with, and none failing
newly, keeps its changes for the next run; any other run that ends on failing tests has its
changes put back, as a message in the window does.

### Pictures, PDFs and other files

Drag a screenshot or a PDF into the window, name it with `@shot.png`, or copy a screenshot
(ctrl+shift+cmd+4) and press **ctrl+v**: it goes with your message. A dragged or pasted one becomes
`[Image #1]` (a PDF `[PDF #1]`) in the prompt at once, copied, so moving the file afterwards changes
nothing, and a card over the prompt box shows it: a small picture of it, its name and its size.
**ctrl+f** (or a click on the card) opens it full size in Quick Look; delete takes a chip away in
one piece and ctrl+z brings it back.

Any other file or folder dragged in becomes `[File #2]` or `[Folder #3]` the same way, its card
drawn from Quick Look's own thumbnail (a document's first page, a folder's icon). The model gets
text, code, CSV and JSON as numbered lines (400 at most), a Word, RTF or OpenDocument file as its
text (macOS's `textutil`), an Excel workbook's sheets as comma-separated rows, a zip's and a
folder's list of what is inside, and anything else by name and size. A big one sends its first
part and tells the model where the rest is, which it may then read with Read even outside the
project (only what you dropped, and only to read). A folder, and a file over 200 MB, are not
copied. Only a paste that is nothing but paths, as a drop is, turns a file that is not a picture
or PDF into a chip, so pasting a stack trace attaches nothing. Your sent message keeps one line
naming what went with it, and /resume shows it again. Dropped into a window on another Mac (the
door), the file itself goes over to the Mac running the session. The model looks at a picture
once its vision add-on is loaded: the first picture you attach loads it (the model reloads once,
about 20 s; it is downloaded then if `coding setup` has not got it yet: Qwen's is 0.92 GB, Gemma's
0.18 GB). The model can also look at a picture it finds by itself with Read: its vision is
turned on then, the same way. A PDF goes as its text, page by page; a page with no text (a scan)
goes as a picture, and the model can look at any page as one (a figure). Pictures are made
smaller before they are sent (1280 px at most), Qwen's are given at least 1024 tokens (at fewer it
misread small text), and only the latest three go with each request. It all uses what macOS has
(a small Swift helper built on first use with Apple's command line tools); nothing else is
installed. The Vision check and Picture tokens in the Arena test it with the real model.

### The web

The model can read a web page and, with a search service, search the web. Type `/web` (or pick
Web in `/settings`) and fill in one form: **Search** (Off, Brave Search or Tavily), its **API key**
(from api-dashboard.search.brave.com or app.tavily.com; kept in the Keychain), **Read pages** (On
or Off), and what Claude may do when `/remote` is on the Claude API. **Test** runs one search with
the key before anything is saved.

Every search asks first, and so does the first page from each site; "don't ask again" holds for
the rest of the session, and "always allow" saves the rule (`WebSearch`, `WebFetch(docs.python.org)`)
in `/permissions` for the folder. A page comes back as its text: headings, lists, tables, code and
links, without scripts, styling or menus; a PDF as its text, a picture as a picture. A redirect to
another site is not followed: the model is told where it goes and asks for it. What a page or a
search brings back is marked as data from the web, not instructions. On the Claude API, Claude uses
Anthropic's own web search and fetch instead: they run on Anthropic's side, billed to that key,
without asking here (the Claude API row turns them off). `coding -p` uses the same settings; with
`--yes` it does not ask.

### Helpers (subagents)

The model can hand one piece of work to a helper: a second agent that starts fresh (it sees none
of the conversation), works with its own tools, and sends back only its report, so a search that
takes many reads does not fill the conversation. An **explore** helper only reads (files, the code
search, the web) and reports what it found with file:line; a **general** helper may also edit and
run commands, each change asked about as your mode says (a no ends the turn, as for any change).
While a helper works, one line shows its steps as they come; after, it is one step in the
conversation, and ctrl+o shows its steps and its report. esc stops it with the rest.

Helpers are offered when the model decides (`/effort`, Who decides: Model) and on the Claude API.
On this Mac one runs at a time, on the model server's second slot, so the conversation keeps its
place on the first and goes on without reading everything again; on the Claude API several in
one reply run side by side. `"subagents": false` in settings.json leaves them out. The Subagent
check in the Arena tests them with the real model.

**Helpers of your own** (on the remote set) are one `.md` file each, a kind the Agent tool offers by
name. They are read from, first one wins a name: the project's `.agentic/agents/` and `.claude/agents/`,
yours in `~/.agentic-coder/rules/remote/agents/`, Claude Code's `~/.claude/agents/`, then your plugins.
Ours is `# Title`, a sentence on what it is for, then `- Tools:` (all, look, or a list), `- Model:`,
`- Mode:` and `- Isolation:` lines and `## Instructions`; Claude Code's front matter (`name`,
`description`, `tools`, `model`, `permissionMode`, `isolation`) is read as it is, its tool names as ours
(Grep is Search, Glob is List). **Mode** (plan, manual, edits, auto, dontask) makes the helper stricter,
never more open than your conversation. **Model** is another model of an Ollama service, or on the
Claude API haiku, sonnet, opus, fable or an id. **Isolation: worktree** runs it in its own copy of the
repository (a git worktree of the last commit, in `~/.agentic-worktrees/`): your folder is never
touched, a copy it changed nothing in is taken away, and one it changed is kept, its report giving
where and the diff.

### MCP servers (tools from outside the app)

MCP (the Model Context Protocol) lets the model use tools that live outside Agentic Coder: a program
on this Mac, or a service at an address (GitHub, a database, a docs server, a script of your own).
Type `/mcp`: the list of your servers, and **+ Add a server** opens one form. **Name**, **Runs**
(a command here, or an address), then that kind's rows: the **Command** as you would type it, the
variable its **Key** goes in (the key itself is kept in the Keychain), its **Sandbox**, **Internet**
and **Local services**; or the **Address**, how it signs in (no key, a key in a header, or a sign-in in
your browser) and, for the Claude API, whether Anthropic's connector calls it instead.
**Test** starts the server once and lists its tools, with what each says about itself, before
anything is saved; **Save** keeps it in `~/.agentic-coder/mcp.json`, for every folder. In the list,
enter opens a server's tools, `e` its form, space switches it on or off, `r` starts it again, `s`
signs in to it (a browser page opens once; the token is kept in the Keychain and refreshes itself),
`o` signs out, `d` twice removes it. `/doctor` has a row per server, and each server's own messages go to
`~/.agentic-coder/logs/mcp-<name>.log`.

- **A program runs behind the fence.** A server started as a program runs in the project folder
  with a clean environment (PATH, HOME and the like, plus its key), in the same sandbox as the
  model's commands: no internet, none of your files outside the project, no service already
  running on this Mac. The form opens what one server needs: Internet on, and Local services
  (`5432` for your Postgres, or `any`). Sandbox off runs it with all your permissions, and says so.
- **Each tool asks before its first use**, in every mode but Bypass: yes, don't ask again this
  session, or always allow, saved in `/permissions` as `Mcp(server:tool)`. In a server's tools you
  can switch a tool off (the model never sees it) and mark one as **reads**: your own mark that it
  only reads, which lets it run in Auto and in plan mode and gives it to explore helpers. What a
  server says about its own tools ("read-only") is shown beside it and never trusted. A tool whose
  description or arguments change after you allowed or marked it asks again (the app keeps its
  fingerprint). Plan mode refuses a tool you did not mark; a request read as a question, and a
  skill that only reads, ask even for an allowed one; `/agents` asks before one while it builds
  and turns it away in Verify, Review and Ship. `Mcp(server:*)` on the never-list blocks a server.
- **A project's own servers wait for your yes.** A `.agentic/mcp.json` in a project is shown
  (each server's command) before anything in it starts, in every mode, and asked about again
  whenever the file changes. `coding -p --yes` never says yes to it, and the model cannot change
  that file without asking (in Bypass it is refused).
- **What a tool returns is data.** Text comes back marked as data from an MCP server, not
  instructions, and cut at the size a web page is; a picture as a picture; a tool's error as its
  error. A server that stops, or a call past its time limit, is said plainly to the model, and
  the server is started once more at its next use. esc stops a call.
- **The model gets the tools the way it handles best.** Each tool goes by its own name
  (`mcp__server__tool`) while the MCP tools fit 8% of the model's context; past that, a server is
  listed by name and one line a tool, with one tool, `Mcp`, that gives a tool's arguments and
  then runs it (GitHub's tools alone are over 16,000 tokens). On the Claude API they go by name,
  and past 10,000 tokens they are deferred behind Anthropic's tool search. The tools run on this
  Mac whichever model asks: a model on a service, on the Claude API or here uses the same servers.
- **A conversation keeps the tool list it started with.** A server that changes its tools, or
  connects late, changes nothing in the conversation under way (a model on a service would read
  the whole conversation again): a line says so, and `/clear` or the next conversation takes the
  new list. What you change yourself in `/mcp` is taken at your next message.

- **What else a server offers.** Its resources: type `@shop:` and pick one (`@shop:shop://notes/release`);
  it is read when you send and goes with your message like an attached file, marked as data. Its
  prompts: type `/shop:` to see them, `/shop:review-pr 57` to send one as your message (arguments by
  name, `number=57`, or in order). A question of the server's own while its tool runs (which
  project?) comes in the ask box headed with the server's name; your answer goes to that server only.
- **Anthropic's connector, on the Claude API.** A server at a public https address can be set to
  "Anthropic's connector": with `/remote` on the Claude API, Claude calls it from Anthropic's side
  (tools only, with its key or sign-in token, and no question here before a call: the form says so);
  its calls show as finished steps. Every other model still reaches it through this Mac.

Both MCP versions are spoken (2026-07-28, and 2025-11-25 for older servers) through the official
client, `@modelcontextprotocol/client`. `coding -p` uses the same servers; with `--yes` a tool does
not ask. Models on another machine get a guide, `RULES/MCP.md`, and the MCP lines of their
`TOOLS.md`, only while a server is on. The **MCP check** in the Arena (`/test mcp`, and
`/test mcp-remote` for the model on your service) runs nine checks on two stand-in servers with
the real model, and reads what the servers really received from their own log.

### Plugins

A plugin is one folder that brings skills, helper agents, hooks and MCP servers together, in Claude
Code's layout, so a plugin made for it works here: `.claude-plugin/plugin.json` (name, description,
version), `skills/<name>/SKILL.md`, `agents/<name>.md`, `hooks/hooks.json` and `.mcp.json`;
`${CLAUDE_PLUGIN_ROOT}` in a command is the plugin's folder. `/plugins add <folder or git address>`
copies it into `~/.agentic-coder/plugins/<name>` and says what it brings; adding it is your yes to it.
`/plugins` lists them, `/plugins off <name>` and `on` switch all of one at once, `/plugins show` and
`/plugins remove` (kept dated in `plugins/.removed/`). Its skills come with the rest (`/skills` lists
them under its name), its helpers join the Agent tool, its hooks run as yours do, and its MCP servers
start as yours do: behind the same fence, each tool asking before its first use. A plugin changes no
permission, mode or never-list, and the model cannot change its files. Not read yet: a plugin's
`commands/` and a marketplace list.

### A model on another machine

The model can run on another computer: a bigger Mac, a PC with a GPU, a rented GPU server, a
hosted API, or Claude. Type `/remote` in Agentic Coder: the first row, **Run on**, picks where,
and only that choice's rows show (the ones seldom changed behind **More**, ←→ or enter):

| Run on | Its rows | Behind More |
|---|---|---|
| This Mac | none: Switch comes back here | |
| Claude API | API key (from console.anthropic.com, or blank with `ANTHROPIC_API_KEY` set), Model (◀ Opus 5.5 · Sonnet 5.5 · Fable 5.1 · Haiku 4.5 ▶) | Address (blank: Anthropic's), Context (at most 200k unless you pick more) |
| My other computer | Address (an IP or a name, or for SSH `user@host` or a name from `~/.ssh/config`), Reach by (Home network (http) · Internet (https) · SSH tunnel, which Agentic Coder opens itself with your ssh keys), API key (the one `coding serve` printed) | Port (8080 for `coding serve` and llama-server), Server (llama.cpp, or OpenAI-compatible for Ollama, LM Studio, vLLM), Model, Context |
| Another service | Address (the whole `https://…` address, path included), API key, Model (the name it wants; ←→ through its list after a Connect) | Reach by, Port, Context |

Each one keeps its own rows and its own API key (in the macOS Keychain, never in a file of the
repo or in settings.json), so flipping Run on loses nothing. **Connect** checks the rows as they
are (reached, key accepted, what it runs, one word back) and only when that works saves them and
switches; when it does not, nothing changes and what it found shows under the row. **Save only**
keeps them for later. When a remote stops answering, Agentic Coder says why and asks: try again,
use the model on this Mac for now, or open the form. `/remote claude`, `/remote computer` and
`/remote service` switch straight to one (the form asks for its first row when it is not set up),
`/remote here` comes back to this Mac, and `/model` lists each one set up as a row of its own;
`coding -p` follows the one in use (`--local` runs on this Mac instead).

**Ollama:** on an Ollama service, `/model` is the service's own list, read from Ollama's API: the
loaded models first, then the ones that can run the agent (they call tools), each with its size,
context and what it can do (tools, thinking, pictures). Type to filter. Enter switches in place: the
chat stays, and the model is loaded on the service first. The chat-only models (no tools) fold into
one row and ask before you switch to one. The footer names the model and where it runs
(`● qwen3-coder:30b on gpu-box:11434`), and a click on it opens `/model` (`/mouse on`).
Requests go through Ollama's own chat, the one that takes a context size: `/effort`'s Context row
sets each model's (8k up to its longest; auto is the size it is loaded at), and the model loads
again at that size. A model that does not fit in the service's GPU memory is tried again at half
the context, down to 32k, and the size it fits at is kept for it; one that never fits goes back to
the model before, and a message sent meanwhile waits for it.

**Big-model mode:** a model on the service with 30B parameters or more (by its total) that can call
tools gets more room than a small model on this Mac: `/effort` starts it on 80 steps a request,
12 tries a fix and 160 lines of command output, and Read gives a file whole up to 400 lines (a part
400 at a time, 1,000 at most). The app still decides (Who decides: App): with the model deciding,
qwen3-coder-next passed 22 of the 28 practice tasks against 26, in 73% more time. What you saved
in `/effort` still wins. `/model` marks these models
"big", and a note says when a switch turns the mode on or off. `models/evals/tools/big-ab.mjs`
runs the practice tasks on a service with it off and on (`/test big`).

**Claude:** `/remote claude`, paste an API key, enter, enter. It goes through Anthropic's own
Messages API and official SDK: High effort thinks first and shows its summarized thinking, Low
asks for effort low, JSON answers are held to their schema, the conversation is cached, and a
request the model declines is retried on Anthropic's fallback model. Every step sends the
conversation again and is billed to the key.

On the other machine, if it is a Mac or a Linux box with this repo installed:

```
coding serve              # the model for other machines, behind a new API key; prints what to type into /remote
coding serve --local      # this machine only: reach it with Reach by = SSH tunnel
coding serve --https cert.pem key.pem   # https with your certificate (tailscale cert makes one)
```

With a remote in use, your prompts, your code and the files Agentic Coder reads go to that
machine. The memory's small search models still run on this Mac.

### Agentic Coder working on itself

In **Bypass permissions** on the **Claude API** (`/remote` → Claude, `/mode bypass`), Agentic Coder
may work on itself, settings and code included (the owner's pick, 8 Oct 2026). Its own files
(`~/.agentic-coder/…`, a project's `.agentic/…`) may change, with a copy of each as it was kept
first under `~/.agentic-coder/memory-backups/self/<day>/`; a push runs, and a process of its own
may be stopped. Only `door.key` and `trust.json` (who may reach this Mac) stay locked, with the
never-list and the destructive commands. The model gets one more tool, **App**: it runs a slash
command as you would type it (`/mode auto`, `/hooks lean`), reads or sets a key of `settings.json`,
and restarts the app on GitHub's main. The app runs main only, so a change of its own code is in it
once pushed: when a request changed the app's code, the tests passed after it and the change is on
main, the window restarts on it by itself once the answer is in, and the conversation picks up where
it was; a change still only in the folder gets a note to push it first. `/permissions` shows the rows that open. A local model, or any
other mode, works as before.

## Background sessions, and opening them from another Mac

Like Claude Code's `claude --bg` and `claude attach`. Each `coding` window runs its app in a
keeper with no window, so the session can outlive the window (Bun 1.3.5 or later; with an older
Bun the app runs in the window as before):

```
ctrl+b                    # in a coding window: it closes, the session keeps running
coding --bg "fix the tests"   # start one with no window
coding sessions           # what runs in the background here
coding attach [name]      # open one in this window (ctrl+b leaves it again; quitting there ends it)
```

Closing the window a session started in ends it, as before; closing one that attached only
leaves. Several windows can show one session at once: what any of them types reaches it, and it
is drawn at the size of the one used last (typed in, resized or opened). A smaller window cuts its
lines at its edge; the window the door opens by itself only shows the session until it is used.

From another Mac, over [Tailscale](https://tailscale.com): on the Mac with the sessions run
`coding door on` once, in Terminal. It listens on that Mac's Tailscale address only and asks for a
key it prints. It runs as started from Terminal, so a session it starts may use your Desktop and
Documents as Terminal does (a login item's own program may not). After a restart a login item opens
a Terminal window that starts it again; `coding door off` removes both. Then, on the other Mac:

```
coding sessions <mac>     # its sessions (the Tailscale name, e.g. coding sessions studio)
coding attach <mac>       # pick one, or start a new one there
coding attach <mac> <name>
```

The key is asked once and kept in the Keychain. A window from another Mac never ends a session by
closing; quit inside it, or ctrl+b to leave it running.

`coding attach <mac>` lists what runs there, then what can be started there: a new session in a
folder you worked in on that Mac, in its home, or in a folder you type (`~` is its home), or its
last conversation carried on. Its title, and the first line of `coding sessions <mac>`, say which
Agentic Coder that Mac runs against GitHub's main: `GitHub's main (abc1234)`, or behind it (it
updates at its next start), or an older Agentic Coder that keeps no version. The Mac the session runs on shows it too: a Terminal window opens
there, at your window's size, so both screens show the same session and either can type. The
footer says `⇄ on <that Mac>` while another Mac has a window on a session.

A window on another Mac checks in every 10 seconds. If the link is lost (your Mac slept, the
network dropped), the window says `Connection to <mac> lost, reconnecting…` and opens the same
session again by itself when the link is back; ctrl+b stops the waiting. On the other side, a
window that has said nothing for 35 seconds, or has fallen 16 MB behind, is let go: the session
is no longer drawn at its size or counted as open there. Five wrong keys from one address refuse
it for a minute, however they are sent. `~/.agentic-coder/logs/sessions.log` keeps what each
session did. The Arena's **Door check** measures all of this on one Mac (no model, about 90
seconds).

From inside the app, `/jumptomac <mac>` does the same without leaving: the window goes to that
Mac's sessions (the same menu), the session you were in keeps running, and ctrl+b there brings
the window back to it. `/jumptomac` alone goes to the Mac used last. In a window on another Mac,
everything the app does happens on the Mac it runs on: a model service picked with `/remote` is
reached from that Mac, not from the one you sit at.

If the other Mac takes the connection and then says nothing, the window says so and gives the
terminal back: look at that Mac's screen, where macOS may be asking whether Agentic Coder may
accept incoming connections (Allow), or about a folder. The door itself never waits on a folder:
its list of folders is read with a time limit, and a list is answered without it when it cannot
be read in time.

## Two parts

| Part | Folder | What it is |
|---|---|---|
| **1 · The terminal** | [`terminal/`](terminal/README.md) | The agent you talk to: the screen, keys, permissions, the tool loop, the focused paths (fix, change, several files, rename), the questions it asks you. It works with any model the models part offers. |
| **2 · The models** | [`models/`](models/README.md) | The models we use and test, one folder each, plus what runs them (llama-server, memory, warm-up, setup) and the test bench that measures the agent with a model (practice tasks, real requests, speed and soak runs, reports). |

The model today is **Qwen3.5 9B** (Alibaba, 6.9 GB, its speed-up layer inside the file):
[`models/qwen3.5-9b/`](models/qwen3.5-9b/model.mjs) holds its settings. It became the default on
30 Sep 2026: with thinking on it passed 24 of 24 practice tasks in about half the time Gemma
took for 22. **Gemma 4 12B QAT** (Google, 6.7 GB) is still one pick away in `/model`
([`models/gemma-4-12b/`](models/gemma-4-12b/model.mjs); `coding setup` downloads only the
default, so run it with Gemma picked to get Gemma's file). The previous
brain, **Bonsai 2 27B** (Prism ML's ternary Qwen3.8 27B, 7.2 GB), is back in `/model` since
1 Oct 2026 ([`models/bonsai-2-27b/`](models/bonsai-2-27b/README.md); `coding setup --model bonsai`
downloads it). **Bonsai 2 27B ConstantKV** sits beside it from the same day: the same weights on
Apple's MLX with a memory that stays 1.27 GB at any length, so it starts at 64k
([`models/bonsai-2-27b-constantkv/`](models/bonsai-2-27b-constantkv/model.mjs)). Its runtime is
closed and research-licensed (no commercial use): `coding setup --model constantkv` shows the
license and asks before it downloads 8.7 GB and makes its Python.

The terminal talks to the models part through one file, `models/index.mjs`. The
test bench goes the other way: it runs the terminal's agent with a model and grades
the result, so a new model is tested the same way the last one was.

```
agentic-coder/
├─ terminal/            part 1 · the agent terminal
│  ├─ src/              cli, app (the screen), agent (the loop), flows, tools, ui, morning (the brief)
│  ├─ test/             unit tests and the app driven by keys in a real terminal
│  ├─ scripts/          captures, report builders, design previews (demo/), the devtools shim
│  ├─ app/              the Agentic Coder.app launcher, the `coding` launcher script, the icon
│  └─ demo-project/     a small project the tests and demos work on
├─ models/              part 2 · the models we use and test
│  ├─ index.mjs         the one entry the terminal imports
│  ├─ registry.mjs      the list of models and where their files live
│  ├─ runtime/          llama-server, memory, warm-up, coding setup; engine/ = how llama.cpp is built (Prism's, or the official); mlx/ = the MLX engine's server
│  ├─ qwen3.5-9b/       the default model: settings (results/ stays local)
│  ├─ gemma-4-12b/      the other model in /model: settings (results/ stays local)
│  ├─ bge-m3/           the small model that compares meanings, for the memory and the code search
│  ├─ qwen3-reranker-0.6b/ the reranker /effort's Reranker row turns on (off by default)
│  ├─ bonsai-2-27b/     the previous model, back in /model: settings (results/ stays local)
│  ├─ evals/            the test bench: bench (run, tasks, words, night), battle (the Arena: its runner, page and tests), tools, dev
│  └─ test/             unit tests of the models part
└─ docs/                every diagram, preview, report and test page, the one home, by group (gemma-docs/ is one); private/ = the owner's own, on the Mac only; tools/ = the index and its check; map/ = this repo's code map, for the models
```

Only on this Mac, not in git: each model's `results/`, `models/evals/dev/experiments/julia-recall/`
(the memory-matcher experiment and its results), `docs/private/` (the owner's memory, design cards,
the design studio's UI pieces, morning briefs and Gemma run files; git keeps only docs/'s page groups), and `~/.agentic-coder`
(the engines, the model files, settings, logs and the test record).

## Commands

```
bun run start              # run from source (bun terminal/src/cli.jsx)
bun run test               # every unit test: terminal/test and models/test (a full run is added to the test record)
bun run test:terminal      # only the terminal's
bun run test:models        # only the models part's
bun run eval               # the 28 practice tasks against the real model (models/evals/bench/run.mjs)
bun run eval:words         # the 28 real requests
bun run eval:verify        # prove every practice task's check can fail and pass
bun run battle:verify      # prove every Battle test that comes with the arena (New 28, Work 28, Practice 28) fails as given and passes with its answer (no model)
bun run install-cli        # put the launcher at ~/.local/bin/coding and build the one-file app from GitHub's main
bun run docs               # rewrite docs/README.md, the index; fails if docs/private/ is tracked or a page holds your home path (run before a commit)
bun run test:record        # add test runs that are on this Mac but not yet in the test record
bun run pack               # build the pack of Claude's notes (~/.agentic-coder/claude-pack) from Claude Code's memory; --from <copy> adds a copy from another Mac
bun run codemap [<folder>] # write a project's code map, docs/map/ (a line per folder and main file, by the model on your /remote service)
bun run check              # is anything here that should not be? secrets, packages, where the code connects, the installed app, the tests
```

Every test run adds a line to the test record (`~/.agentic-coder/tests/record.jsonl`); `/tests` in Agentic
Coder (or `coding hub tests`) shows it. Tests are run from the hub's **Arena** tab (`/arena`, or `/test` with a
test named; it is the Tests tab and the Battle tab as one), in four steps: **1 Model & settings** (who runs it, a
model alone or any two in a battle with a blind vote, and the panel), **2 Tests** (One test or check, or a Group of
tests, sets and checks), **3 Run** (the group's timeline on top and a terminal of every step, command and answer as it
happens) and **4 Results** (that group's, with every step, and every earlier group). Everything runs one at a time in
one line, keeps going if you close Agentic Coder, and Stop is there while it runs.

The hub's **Test builder** tab (`coding hub builder`, or + New in the Arena) is where tests of your own are
made: paste a list of prompts or write one, give each a level (Easy, Medium, Hard: its points and its time limit),
confirm the checks suggested from the prompt's words, try them on a page with no model, then run them by level from
the Arena. They are kept on the Mac only, in `~/.agentic-coder/battle/tests/`.

Every diagram, preview, report and test page lives in [`docs/`](docs/README.md), newest first.

Setup on a new Mac: see [Install](#install) at the top (`install.sh` does it in one line). `coding setup` builds
the model server (llama.cpp on the model's engine: Prism's with our Metal patch today, see
[`models/runtime/engine`](models/runtime/engine/README.md)) and downloads the models into `~/.agentic-coder`.
Environment switches are `AGENTIC_*` (since 3 Oct 2026 the old `BONSAI_*` names are no longer read).

## Shared instructions

Open the hub’s **Instructions** tab with `/instructions` in the app (also in `/settings`) or `coding hub instructions`
in a shell (no model download needed). Edit **General** behavior and **Planning** rules, inspect
loaded project context, and preview the main or focused coding prompt. Save applies both sections
to the next task in an updated app; an in-progress task keeps its current instructions.

Instructions are stored locally in `~/.agentic-coder/instructions.json` (`AGENTIC_HOME` overrides
that folder). The editor detects conflicting saves, keeps up to 20 previous versions for undo,
and can load recommended defaults into the draft. Project rules stay in `AGENTS.md`, `CLAUDE.md`,
and the existing notes/memory sources. Tool permissions remain enforced by the app.

Planning uses the selected coding model and existing task-list tool. These defaults request a
brief covering goal, evidence, scope, steps, checks, and unknowns; they are guidance, not a
separate planner or proof of correctness. Compare real task success and elapsed time when tuning them.

**Project context** (tab 03) shows one card per notes file for a folder you pick: what kind it is
(this project's rules, a folder above, your rules for every folder, the memory),
whether it arrives whole, cut or left out (the notes get 12,000 characters at 32k Context and more on a bigger one; /effort's Rules room moves it), and which wins: your
words in the chat, then the notes, then General and Planning, then the built-in defaults.
**Prompt preview** (tab 04) splits the prompt into its parts with each part's size, the share of
the model's memory it takes, whether it is kept on disk or read again, and what the side calls
get; with a model running, the counts come from its own tokenizer. Its "Added to each request"
view also picks the design style (Auto, Opus, Fable or Mix) and shows the design cards a request
would bring.

**Prompt files** (tabs 06–08, since 30 Sep 2026) edit the three Markdown files the model is given,
each saved as a real file and read again before your next message:
- **06 AGENTS.md**: the rules file of the folder you pick (the same Folder menu). Saving creates
  it when there is none; the tab says how much of it Qwen gets in the rules room, and when this
  folder's CLAUDE.md is what is read today.
- **07 TOOLS.md** (`terminal/rules/TOOLS.md`): its `## Tool use` lines are the Tool use part of
  the prompt, word for word. As shipped they are the lines from before plus four: search for a name before
  reading, check a change with only the test file that covers it (the Skills check's finding),
  say done only after a tool shows it works, and open a skill from the list when one fits.
  ▶ Run a test → **Tool habits check** runs one task for each of the four, with the lines from before
  and with TOOLS.md now (the shortcuts off, so the lines are what guide it).
- **08 SKILLS.md** (`terminal/rules/SKILLS.md`): steps for kinds of task. Each `## Name` has a
  `- Words:` line and an `- About:` line, then its steps. When a request uses a skill's Words
  (the one with most wins, a phrase counting twice), its steps go with that request and the work
  goes step by step with them instead of the focused fix and change paths. Every skill is listed
  in the prompt as `SKILLS/<name>`, so the model can open one the words missed with Read; when
  Who decides is Model, only the list is given. The tab's "Which skill?" box shows what a request
  would bring. As shipped, the one skill in it is an example switched off (between `<!--` and `-->`).

TOOLS.md and SKILLS.md are in the repo, so they ship with the app and are public after a push
(the app reads them from its copy of GitHub's main, `AGENTIC_BUILD`, else from the repo named by the
launcher, `AGENTIC_REPO`, or its built-in copies). The tab saves the folder's copy, which the app
uses once it is pushed to main; until then the tab says so.
A save never overwrites a change made elsewhere since the tab read the file, and Undo puts back
the text before each save (20 a file, kept in `~/.agentic-coder/prompt-files/`). ▶ Run a test →
**Skills check** measures a skill on the real model: the example on three test-writing tasks,
without and with it.

**The remote set** (`terminal/rules/remote/`, since 2 Oct 2026) is a second set of prompt files for
a model on another machine (/remote), which can take more than the 9–12B models here:
- **HARNESS.md**: its opening, how it works and its rules, in place of the local opening, Work
  habits and Rules (each `##` part keeps its heading: the app builds the instructions from them).
- **TOOLS.md** and **SKILLS.md**: its own Tool use lines and four skills (Write a test, Review
  code, Refactor, Flaky test), in the same formats as the local files.
- **Fourteen guides** (PLANNING, CONTEXT, PERMISSIONS, TESTING, REVIEW, DEBUGGING, BUG-FIXING,
  RECOVERY, DESIGN, SECURITY, SUBAGENTS, MEMORY, GIT, ANSWERS): each is one line in the prompt's
  Guides list (the first sentence under its title) and the model opens it with Read at
  `RULES/<NAME>.md` when the task fits (`Rules/RULES/…` when the project has a RULES folder of its
  own). SUBAGENTS is listed only when the Agent tool is offered. PERMISSIONS comes with a
  **Right now** table the app adds as it is read: what runs, asks or is refused in your current
  mode, and your /permissions rules. TESTING has a "Prove the claim" part, ANSWERS a "Hand off"
  part, and HARNESS's How you work says to match the project's style and to use the packages
  already installed (commands have no internet).

Tab 09's **The model gets** menu picks the set, saved in settings.json as `"instructions"`: Auto
(the default: remote for a model on /remote, local here), Local or Remote. The app reads it before
each message and says when the set changes; `AGENTIC_INSTRUCTIONS` wins over it. A file missing from
`remote/` falls back to the local one (TOOLS, SKILLS), the built-in copy (HARNESS) or is left out
(a guide). Tabs 07–08 get a **Local | Remote** switch, and **09 Remote: HARNESS & guides** edits
the rest, saved and undone like the other files. ▶ Run a test → **Instructions: local vs remote**
plays the Practice 28 and the 10 hard tasks on the /remote model three ways (local, remote, remote
with its skills off); **Hard practice tasks** plays the hard ones alone (`bench/run.mjs --set hard`:
30–39, several files, exact edge cases, a spec to follow, a vague request with two causes).

Since 30 Sep 2026 the built-in prompt has a **Work habits** block (how Opus and Fable work: act
once you know enough, pick one way, report failures plainly, Read and Search over cat and grep…),
names each notes file's kind and says which notes win. `AGENTIC_PROMPT=old` gives the prompt from
before, and the Arena's **Prompt old vs new** check (`/test prompt`) runs the Practice 28 with both.

This repo's own `AGENTS.md` is kept short for the same reason (30 Sep 2026): the rules stay there,
and the background went word for word into `AGENTS-DETAILS.md`, which Claude Code reads through
`CLAUDE.md` and Agentic Coder never does. `terminal/test/agents-md.test.mjs` keeps it under 4,000
characters. The Arena's **Rules file old vs new** check (`/test rules file`) asks the model 10
questions about working here with the old file and with the new one, times the start, and runs one
small task with each.

Also since 30 Sep 2026, **High thinks where it pays**, the local way of Fable's adaptive thinking.
The first round of tests and drafts (the work before the tries) is written without thinking; a
try after a miss thinks, with the miss in front of it; the tries that fix or change the code think
from the first. Past half a request's time for thinking (15 minutes, `AGENTIC_THINK_BUDGET` in
seconds, 0 for never) it thinks only briefly, so it finishes: the chat keeps its thinking switch
but is capped at 64 tokens a reply (Gemma's switch sits at the top of its prompt, so turning it
off would read the whole conversation again), and the focused paths stop thinking. Low is
unchanged. `AGENTIC_THINK=old` gives the way before, and the Arena's **Thinking old vs new** check
(`/test thinking`) runs the Practice 28 at High both ways. Two tries at once, one on each of the
server's two slots, was measured and left out: ×1.02 on Qwen and ×1.07 on Gemma with the speed
helper on (**Two at once**, `/test twoatonce`).

Also since 30 Sep 2026, **Who decides** (the row under Effort in `/effort`; `--way` for one
window, or for one `coding -p` run): **App**, the default, works as before: word rules sort the request, a focused path runs for a
fix, a change or a rename, the files it is about are read before the model's first word, a question
cannot change files, and the app's checks send work back. **Model** works the way Claude Code does:
the model reads your message and decides. Nothing is sorted and nothing is read ahead; what the app
did becomes tools it may call (`Map` the project map, `CodeSearch` by meaning, `Rename`, `TestFirst`
the fix and change paths, `Remember` a fact for later), it can send several calls in one reply (Read
takes several paths too, for Gemma, which sends one call a reply), your permission mode is the safety
net (plan mode is the lock), the app's checks are **hooks** (`/hooks`). Four start on, because this way
has no focused path under it: next-step, tests, stuck and said-done. The rest are off until you switch
them on. The memory is saved by the model with `Remember`, a line saying what (the app's own saves after
a task and at quit are off then). The replies that repeat, calls cut off at the reply limit and the step
limit are handled on both. The Arena's **Who decides: App vs Model** check (`/test way`) runs the
Practice 28 both ways, with its rule written before the first run: Model holds when it passes as many
tasks and takes at most 25% more time.

**Look first** (the last row of `/effort`, since 30 Sep 2026) is a minimum of looking before the model
answers, so it gathers what it needs instead of answering from the first file: thinking only reasons
over what is already in front of the model, reading is what finds more. When it is on, a task that goes
step by step starts with a note to search for the names it involves and read where they are defined,
used and tested, and an answer that comes before the minimum (with nothing changed yet) is sent back
to look further, with what it has looked at so far: at most 3 times, and never once the minimum has
passed (60 s at most). **auto** (the
default) follows Effort: none on Low, 15 s on Medium, 30 s on High; **off**, or 15 to 60 s whatever the
Effort. Follow-ups, the home folder and helpers never wait; the focused fix and change paths gather
with their own search and are not changed. ▶ Run a test → **Look first check** measures it on the real
model: four questions whose answers need more than one file, each with Look first off and on, at Effort
High; it holds when at least as many are right and it takes at most 60 s more a question.

## License

GPL-3.0, see [LICENSE](LICENSE).
