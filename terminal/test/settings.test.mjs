// Settings, layered (src/app/store.mjs): a trusted folder's
// .agentic/settings.json sets mode and effort over the global file;
// anything else in it is ignored, and an untrusted folder sets nothing.
import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AGENTIC_HOME ??= mkdtempSync(join(tmpdir(), 'agentic-settings-home-'));
const { loadSettings } = await import('../src/app/store.mjs');
const { saveTrust } = await import('../src/app/trust.mjs');

function project(fileBody) {
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-settings-'));
  mkdirSync(join(cwd, '.agentic'), { recursive: true });
  writeFileSync(join(cwd, '.agentic', 'settings.json'), fileBody);
  return cwd;
}

test('a trusted folder sets mode and effort; junk keys (layout is gone) and bad values are ignored', () => {
  const cwd = project(JSON.stringify({ mode: 'edits', effort: 'high', layout: 'live', model: 'other', rm: '-rf' }));
  expect(loadSettings(cwd).fromFolder).toBeUndefined(); // not trusted yet
  saveTrust(cwd);
  const s = loadSettings(cwd);
  expect(s.mode).toBe('edits');
  expect(s.effort).toBe('high');
  expect(s.thinking).toBe(true);
  expect(s.layout).toBeUndefined(); // one layout now, like Claude Code: the key is ignored
  expect(s.model).toBe('qwen'); // a folder cannot switch the model (the default, Qwen, stays)
  expect(s.rm).toBeUndefined();
  const bad = project(JSON.stringify({ mode: 'anything-goes' }));
  saveTrust(bad);
  const b = loadSettings(bad);
  expect(b.mode).not.toBe('anything-goes');
});

test('effort low in a folder file means no thinking (and the old name off still works)', () => {
  for (const name of ['low', 'off']) {
    const cwd = project(JSON.stringify({ effort: name }));
    saveTrust(cwd);
    const s = loadSettings(cwd);
    expect(s.thinking).toBe(false);
    expect(s.effort).toBeUndefined();
  }
});

// The audit of 18 Nov 2026: a settings.json that did not parse was read as the defaults, and the next save (the window's
// first, its lastMode) wrote the defaults over it: every service, key end and limit gone. Now it is left as it is.
test('a settings.json that cannot be read is never written over: a copy is kept once, the save holds for the window only', async () => {
  const { saveSettings, settingsProblem, onSettingsRefused, backupsDir, SETTINGS_FILE } = await import('../src/app/store.mjs');
  const broken = '{ "remote": { "url": "http://10.0.0.5:11434" }, "limits": { "steps": 40 }, oops }\n';
  writeFileSync(SETTINGS_FILE, broken);
  const told = [];
  onSettingsRefused((t) => told.push(t));
  try {
    const dir = backupsDir('settings');
    const copies = () => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).length : 0);
    const before = copies();
    const next = saveSettings({ lastMode: 'edits' });
    expect(next.lastMode).toBe('edits'); // this window's own copy has it
    expect(readFileSync(SETTINGS_FILE, 'utf8')).toBe(broken); // the file is as it was
    saveSettings({ meters: true });
    saveSettings((now) => ({ remotes: { ...(now.remotes ?? {}), x: { url: 'http://x' } } }));
    expect(readFileSync(SETTINGS_FILE, 'utf8')).toBe(broken);
    // one copy of this version, not one a save, and one note
    expect(copies()).toBe(before + 1);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatch(/cannot be read .* saves nothing to it: fix or delete it/);
    expect(settingsProblem()).toMatch(/A copy is kept in /);
    // fixed by hand: saves go on as before
    writeFileSync(SETTINGS_FILE, '{ "meters": false }\n');
    expect(settingsProblem()).toBeNull();
    saveSettings({ meters: true });
    expect(JSON.parse(readFileSync(SETTINGS_FILE, 'utf8')).meters).toBe(true);
  } finally { onSettingsRefused(null); rmSync(SETTINGS_FILE, { force: true }); }
});

test('the App tool never reaches past settings.json: __proto__, constructor and prototype are refused, a broken file is said', async () => {
  const { appBridge } = await import('../src/app/app-self.mjs');
  const { SETTINGS_FILE } = await import('../src/app/store.mjs');
  const app = appBridge({});
  try {
    for (const key of ['__proto__.polluted', 'constructor.prototype.polluted', 'a.__proto__.mode', '__proto__.mode']) {
      const r = await app.setting(key, 'yes');
      expect(r.error).toMatch(/not a setting/);
    }
    expect({}.polluted).toBeUndefined();
    expect((await app.setting('__proto__')).error).toMatch(/not a setting/);
    expect((await app.setting('mode', 'bypass')).error).toMatch(/use \/mode/);
    expect((await app.setting('meters', 'true')).value).toBe(true);
    expect((await app.setting('meters')).value).toBe(true);
    writeFileSync(SETTINGS_FILE, '{ nope');
    expect((await app.setting('meters', 'false')).error).toMatch(/cannot be read/);
    expect(readFileSync(SETTINGS_FILE, 'utf8')).toBe('{ nope');
  } finally { rmSync(SETTINGS_FILE, { force: true }); }
});

// The audit of 18 Nov 2026: a save that failed was swallowed and the window still ended with "Saved." (cli.jsx).
test('a conversation save that fails is kept as the reason (cli.jsx says it in place of Saved); the next good save clears it', async () => {
  const { saveSession, lastSessionSave, logAppError } = await import('../src/app/store.mjs');
  const { HOME } = await import('../../models/index.mjs');
  const cwd = mkdtempSync(join(tmpdir(), 'agentic-settings-save-'));
  const slug = cwd.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(-100);
  mkdirSync(join(HOME, 'sessions'), { recursive: true });
  writeFileSync(join(HOME, 'sessions', slug), 'a file where its folder goes');
  expect(() => saveSession(cwd, 'one', { title: 't', messages: [] })).toThrow();
  expect(lastSessionSave()).toMatch(/\S/);
  rmSync(join(HOME, 'sessions', slug));
  saveSession(cwd, 'one', { title: 't', messages: [] });
  expect(lastSessionSave()).toBeNull();
  logAppError('unhandled rejection', new Error('nobody waited'));
  expect(readFileSync(join(HOME, 'logs', 'app-errors.log'), 'utf8')).toMatch(/unhandled rejection: Error: nobody waited/);
});

// 12 Dec 2026 (the owner, on the M4 after it updated to the 128k default: "the context still shows 64k"): hearth's old
// 64k, saved for it since the 7 Dec cap, is let go once, so the default and the door decide; a size picked after stays.
test('a saved 65,536 for hearth is let go once; another size, another service and a size picked after it stay', async () => {
  const { SETTINGS_FILE, loadSettings, saveService, forgetOldHearthCtx, HEARTH_CTX_STEP } = await import('../src/app/store.mjs');
  const hearth = (ctx) => ({ source: 'hearth', kind: 'openai', model: 'hearth', contexts: { hearth: ctx, 'hearth-9b': 32768 } });
  try {
    writeFileSync(SETTINGS_FILE, JSON.stringify({ remote: hearth(65536), remotes: { hearth: hearth(65536), openai: { source: 'openai', kind: 'openai', contexts: { hearth: 65536 } } } }));
    const s = loadSettings();
    expect(s.hearthCtx).toBe(HEARTH_CTX_STEP);
    expect(s.remote.contexts).toEqual({ 'hearth-9b': 32768 });
    expect(s.remotes.hearth.contexts).toEqual({ 'hearth-9b': 32768 });
    expect(s.remotes.openai.contexts).toEqual({ hearth: 65536 }); // not hearth's service: its own pick
    // The next save keeps the step, so 64k picked again in the pop-up stays 64k.
    saveService('hearth', (r) => ({ ...r, contexts: { ...r.contexts, hearth: 65536 } }));
    const file = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'));
    expect(file.hearthCtx).toBe(HEARTH_CTX_STEP);
    expect(file.remote.contexts.hearth).toBe(65536);
    expect(loadSettings().remotes.hearth.contexts.hearth).toBe(65536);
    // Any other size saved before is kept by this step (hearthCtxFromDoor lets it go: the test below).
    writeFileSync(SETTINGS_FILE, JSON.stringify({ hearthDoor: 1, remote: hearth(131072), remotes: { hearth: hearth(32768) } }));
    expect(loadSettings().remote.contexts.hearth).toBe(131072);
    expect(loadSettings().remotes.hearth.contexts.hearth).toBe(32768);
    expect(forgetOldHearthCtx({})).toEqual({ hearthCtx: HEARTH_CTX_STEP });
  } finally { rmSync(SETTINGS_FILE, { force: true }); }
});

// 13 Dec 2026: the M2's Reply length (4,096) was cleared in remotes.hearth and stayed in remote, which the app reads.
test("a service's own settings follow its set-up: a value cleared there is gone from the copy the app reads", async () => {
  const { SETTINGS_FILE, loadSettings, followServiceTuned } = await import('../src/app/store.mjs');
  const { ownOf } = await import('../src/app/limits.mjs');
  const hearth = (limits) => ({ source: 'hearth', kind: 'openai', model: 'hearth', tuned: { hearth: { level: 'high', limits } } });
  try {
    writeFileSync(SETTINGS_FILE, JSON.stringify({ remote: { ...hearth({ replyTokens: 4096, summarizeAt: 0.9 }), use: true }, remotes: { hearth: hearth({ summarizeAt: 0.9 }) } }));
    const s = loadSettings();
    expect(ownOf(s, 'hearth').limits).toEqual({ summarizeAt: 0.9 });
    expect(s.remote.use).toBe(true); // the rest of the copy stays
    // A value saved in the set-up reaches the copy too.
    writeFileSync(SETTINGS_FILE, JSON.stringify({ remote: hearth({}), remotes: { hearth: hearth({ replyTokens: 16384 }) } }));
    expect(ownOf(loadSettings(), 'hearth').limits.replyTokens).toBe(16384);
    // No set-up saved for the service (or none with own settings): the copy is kept as it is.
    const alone = { remote: hearth({ replyTokens: 8192 }) };
    expect(followServiceTuned(alone)).toBe(alone);
    const bare = { remote: hearth({ replyTokens: 8192 }), remotes: { hearth: { source: 'hearth', kind: 'openai' } } };
    expect(followServiceTuned(bare)).toBe(bare);
    expect(followServiceTuned({})).toEqual({});
  } finally { rmSync(SETTINGS_FILE, { force: true }); }
});

// 14 Dec 2026 (the owner, on "a thinking cap (4096) and an unverified declared context"; picks "Follow effort" and
// "Always the door's"): once, a Thinking cap saved before and any size saved for hearth on its own service are let go,
// so Effort and hearth's door decide; a cap or a size picked after the step is kept as picked.
test('a saved Thinking cap and a size saved for hearth are let go once; picked after, they stay', async () => {
  const { SETTINGS_FILE, loadSettings, saveSettings, saveService, hearthCtxFromDoor, thinkingFollowsEffort, HEARTH_DOOR_STEP, THINK_AUTO_STEP } = await import('../src/app/store.mjs');
  const hearth = (ctx) => ({ source: 'hearth', kind: 'openai', model: 'hearth', contexts: { hearth: ctx, 'hearth-9b': 32768 } });
  try {
    writeFileSync(SETTINGS_FILE, JSON.stringify({ limits: { thinking: 4096, outputLines: 40 }, remote: hearth(131072), remotes: { hearth: hearth(131072), openai: { source: 'openai', kind: 'openai', contexts: { hearth: 131072 } } } }));
    const s = loadSettings();
    expect([s.hearthDoor, s.thinkAuto]).toEqual([HEARTH_DOOR_STEP, THINK_AUTO_STEP]);
    expect(s.limits).toEqual({ outputLines: 40 }); // the rest of the limits stay
    expect(s.remote.contexts).toEqual({ 'hearth-9b': 32768 });
    expect(s.remotes.hearth.contexts).toEqual({ 'hearth-9b': 32768 });
    expect(s.remotes.openai.contexts).toEqual({ hearth: 131072 }); // not hearth's service: its own pick
    // Picked after the step (the next save keeps it), each stays.
    saveService('hearth', (r) => ({ ...r, contexts: { ...r.contexts, hearth: 65536 } }));
    saveSettings((now) => ({ limits: { ...now.limits, thinking: 2048 } }));
    const again = loadSettings();
    expect([again.remotes.hearth.contexts.hearth, again.limits.thinking]).toEqual([65536, 2048]);
    expect(hearthCtxFromDoor({})).toEqual({ hearthDoor: HEARTH_DOOR_STEP });
    expect(thinkingFollowsEffort({})).toEqual({ thinkAuto: THINK_AUTO_STEP });
  } finally { rmSync(SETTINGS_FILE, { force: true }); }
});
