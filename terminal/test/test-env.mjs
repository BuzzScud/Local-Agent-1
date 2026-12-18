// Loaded before every test file (bunfig.toml preload). A hub started by a test
// takes any free port, never 8757, the real hub's: an open Agentic Coder hub tab in
// the browser would otherwise be answered by the test's hub, which has no
// model file, and Weights would say the model is not on this Mac (27 Sep).
import { afterAll } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { needs } from './needs.mjs';
import { cleanRun, makeRunFolder } from './test-tmp.mjs';

process.env.AGENTIC_HUB_PORT = '0';
// Every test process works in a run folder of its own and leaves nothing behind (test-tmp.mjs, 10 Oct
// 2026): TMPDIR points at it, so every throwaway folder the tests make, and every one the app they start
// makes, lands inside it; when the tests are over, the programs started from it are stopped and the folder
// goes. (One day's runs had left 58,000 folders and 101 running apps in the temp folder.)
const run = makeRunFolder();
// Every test process has a throwaway home before anything loads (3 Oct 2026). The models part reads
// its home once; with several files in one `bun test`, a file that imported it first with no
// AGENTIC_HOME froze the real ~/.agentic-coder for the files after it, and one of them deleted the real
// settings.json after each test. AGENTIC_TEST_HOME names this process's own, for a test that must know
// a folder is its own before it deletes in it. (The models part also refuses the real home in a test
// run: models/registry.mjs.)
process.env.AGENTIC_TEST_HOME = mkdtempSync(join(tmpdir(), 'agentic-test-home-'));
// Always this throwaway, even when the shell that ran the tests has an AGENTIC_HOME of its own (18 Nov 2026,
// the audit: `AGENTIC_HOME ??=` ran the whole suite against whatever home that shell named). Only
// AGENTIC_TEST_USE_HOME, a name nothing but a test run reads, points the tests at another folder on purpose.
process.env.AGENTIC_HOME = process.env.AGENTIC_TEST_USE_HOME || process.env.AGENTIC_TEST_HOME;
// Colours as the tests were written against: no FORCE_COLOR from the shell (FORCE_COLOR=3 changed what the
// colour library draws in every file, and beside NO_COLOR node warns on stderr in each process a test starts).
// A FORCE_COLOR that asked for no colour (0, false) stays that wish, as NO_COLOR.
if (/^(0|false)$/i.test(process.env.FORCE_COLOR ?? '')) process.env.NO_COLOR ??= '1';
delete process.env.FORCE_COLOR;
// The one CI trace the tests keep (17 Dec 2026): GitHub's runner has Chrome, but its headless
// Chrome draws differently from a Mac's — animations and transitions do not run as they do here —
// so the real-browser tests name that as a skip there (needs.mjs, ci-browser). Set before the CI
// names are cleared below, which is why the tests themselves never see CI.
if (process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true') process.env.AGENTIC_ON_CI = '1';
// No CI from the machine that runs the tests (6 Dec 2026): GitHub sets CI=true for every step, and an app a test starts
// through the door or in the background inherits it, so Ink drew only its last frame and four door tests waited 30 s for
// "? for shortcuts". The apps a test drives itself already run without it (pty.mjs withoutCi); now every one does, as
// on a Mac. The runner (run-suite.mjs) still sees CI and records nothing there.
for (const k of Object.keys(process.env)) if (k === 'CI' || k === 'CONTINUOUS_INTEGRATION' || k.startsWith('CI_')) delete process.env[k];
// This process's run folder, its home inside it, goes when its tests are over, with every program still
// running from it. A preload's afterAll runs once, after the last file's tests; under bun test the
// process's 'exit' never fires. (A process that ends without it is cleaned by `bun run test`'s sweep.)
afterAll(async () => { try { await cleanRun(run); } catch { /* the temp folder is cleared by macOS anyway */ } });
// A tool a test needs that this Mac lacks is a named skip (needs.mjs); a test of the models part
// reaches it here, since it cannot import a file of the terminal's.
globalThis.needs = needs;
// The context helpers (src/agent/helpers.mjs) are off in the tests unless a
// test turns them on: each test checks the steps it expects, and a helper's
// test run or read would add steps of its own.
process.env.AGENTIC_HELPERS ??= 'off';
// The design examples and the layout check (src/agent/design.mjs,
// src/flows/layoutcheck.mjs) are off in the tests unless a test turns them on:
// the real folder would change what the model is sent, and a browser check
// would add steps and seconds to every test that writes a page.
process.env.AGENTIC_DESIGN ??= 'off';
process.env.AGENTIC_LAYOUT ??= 'off';
// The design studio too (src/agent/studio.mjs): its pieces and its build.
process.env.AGENTIC_STUDIO ??= 'off';
// On an Ollama service (/subagents, 2 Oct 2026): a model's first-pick try-out and letting
// the models go as a window closes are off unless a test turns them on (app-subagents):
// the try-out's three asks would count as replies in the tests that count them.
process.env.AGENTIC_TRYOUT ??= 'off';
// The second look at an answer (src/agent/second-look.mjs, 4 Oct 2026): one more call after real work,
// which the tests that count a stand-in's replies would count. Its own test turns it on.
process.env.AGENTIC_SECOND_LOOK ??= 'off';
// The next message read ahead (src/agent/agent-model.mjs warmNext, 28 Oct 2026): one more request after an
// answer on an Ollama service, which the tests that count a stand-in's replies would count. Its own test turns it on.
process.env.AGENTIC_WARM_NEXT ??= 'off';
// The helpers' smaller model loaded ahead (src/agent/agent-start.mjs warmHelper, 28 Oct 2026): the same, for a
// conversation whose helpers run on another model of its Ollama service.
process.env.AGENTIC_WARM_HELPER ??= 'off';
process.env.AGENTIC_UNLOAD ??= 'off';
// A page asked for "on my desktop" (src/app/App.jsx openPage): no test opens a
// browser, or offers to copy a page to the real Desktop.
process.env.AGENTIC_OPEN ??= 'off';
// Background sessions (src/app/sessions.mjs): an app a test drives runs in its own
// window, as before, unless the test is about sessions (sessions.test.mjs turns them on).
process.env.AGENTIC_SESSIONS ??= 'off';
// The app the tests drive stays in its pretend terminal: never its own window (terminal/src/window/).
process.env.AGENTIC_WINDOW ??= 'off';
// The launcher a test runs never adds its lines to a ~/.zshrc (agentic-coder-launcher.sh on_open_hook).
process.env.AGENTIC_ON_OPEN_HOOK ??= 'off';
// Run from inside the window, an app a test starts never reaches that window's socket (bridge.mjs): each one that
// did made the real window drop its conversation and flash the raw terminal (14 Oct 2026).
delete process.env.AGENTIC_WINDOW_SOCK;
delete process.env.AGENTIC_WINDOW_KEY;
// Nor are they started as the window's own copy (cli.jsx: that copy keeps its folder, whatever settings.json's startFolder says).
delete process.env.AGENTIC_WINDOW_CHILD;
// Nor do they run the `coding` the app itself was started by (the launcher passes these): a session a test started
// from inside the app ran that real launcher, which rebuilt the real app with NODE_ENV=test in it, and every `coding`
// after that opened in the terminal with a throwaway home (18 Oct 2026). Run from Claude Code, none of them is set.
delete process.env.AGENTIC_LAUNCHER;
delete process.env.AGENTIC_REPO;
delete process.env.AGENTIC_RESTART_FILE;
delete process.env.AGENTIC_BUILD;
delete process.env.AGENTIC_BUILT_COMMIT;
// Nor does a launcher a test runs skip GitHub because the app around the tests asked it a moment ago.
delete process.env.AGENTIC_PULLED_AT;
// A window starts in Manual, not in the mode another test's window was left in (store.mjs firstMode).
process.env.AGENTIC_LAST_MODE ??= 'off';
// Lost services brought back at a window's start (saved-services.mjs repairNow): off unless a test turns it on,
// so a test's own settings are what its window shows.
process.env.AGENTIC_SERVICES_REPAIR ??= 'off';
// The ssh agent is never given the Keychain's keys from a test (tools/ssh.mjs keysReady): ssh.test.mjs uses a stand-in.
process.env.AGENTIC_SSH_KEYS ??= 'off';
// No page is opened in WebKit to see what a reader sees (page-read.mjs), unless a test asks for it.
process.env.AGENTIC_PAGE_READ ??= 'off';
// New files stay where the model puts them: a test never writes to the real Desktop (agent.mjs desktopDefault).
process.env.AGENTIC_DESKTOP_DEFAULT ??= 'off';
