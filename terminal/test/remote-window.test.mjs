// A window connects again to its OWN service (3 Dec 2026, the owner: "fix this asap"). A window on hearth lost its
// connection mid-reply; connecting again read the saved settings, which another window had switched to the Claude
// API since, so the window went on at api.anthropic.com with hearth's model names ("credit balance is too low",
// then 404 "model: hearth-2b"). Connecting again, a model switch on the service and "Try again" now go to the
// service the window connected with (agent.remoteConf), else the one it last tried, and only then the saved one.
import { test, expect } from 'bun:test';
import { fakeOllama } from './fake-ollama.mjs';
import { windowRemote, remoteConfOf } from '../src/app/app-common.mjs';
import { remotePart } from '../src/app/app-remote.mjs';

const svcOf = (url, model = 'coder:30b') => ({ source: 'openai', address: url, port: null, connect: 'http', kind: 'openai', model, context: 0, key: false, keyEnd: '', keyId: 'openai' });

test('windowRemote: the service the window connected with, else the one it last tried, else the saved one; "Try again" asks for the last tried first', () => {
  const mine = svcOf('http://127.0.0.1:1');
  const tried = svcOf('http://127.0.0.1:2');
  const saved = { source: 'claude', kind: 'claude', connect: 'https', address: '', model: 'claude-opus-5-5', key: true, keyId: 'claude' };
  expect(windowRemote({ agent: { remoteConf: mine }, remoteRef: { current: { tried } }, settings: { remote: saved } })).toBe(mine);
  expect(windowRemote({ agent: { remoteConf: mine }, remoteRef: { current: { tried } }, settings: { remote: saved } }, { tried: true })).toBe(tried);
  expect(windowRemote({ agent: { remoteConf: null }, remoteRef: { current: { tried } }, settings: { remote: saved } })).toBe(tried);
  expect(windowRemote({ agent: { remoteConf: null }, remoteRef: { current: {} }, settings: { remote: saved } })).toBe(saved);
  expect(windowRemote({})).toBe(null);
  // the newest saved settings of the window's own service, on the window's model
  const newer = { ...svcOf('http://127.0.0.1:1', 'tiny:3b'), contexts: { 'coder:30b': 131072 } };
  expect(windowRemote({ agent: { remoteConf: mine }, settings: { remote: saved, remotes: { claude: saved, openai: newer } } })).toEqual({ ...newer, model: 'coder:30b' });
  expect(windowRemote({ agent: { remoteConf: mine }, settings: { remote: { ...newer, use: true } } })).toEqual({ ...newer, use: true, model: 'coder:30b' });
  // the same name pointed at another address since: not the window's service
  expect(windowRemote({ agent: { remoteConf: mine }, settings: { remote: { ...svcOf('http://127.0.0.1:9'), use: true }, remotes: { openai: svcOf('http://127.0.0.1:9') } } })).toBe(mine);
});

test('connecting again mid-reply goes to the window’s own service, not to the one another window saved since', async () => {
  const own = await fakeOllama();
  const other = await fakeOllama();
  const notes = [];
  const states = [];
  const r = svcOf(own.url);
  const self = {
    agent: { remoteConf: remoteConfOf(r), url: null },
    remoteRef: { current: { conn: null, tried: remoteConfOf(r) } },
    // What another window saved since: a different service.
    settings: { remote: { ...svcOf(other.url), use: true } },
    setRemoteState: (s) => states.push(s),
    push: (n) => notes.push(n),
    openChoice: () => {},
  };
  try {
    const { reconnect } = remotePart(self);
    await reconnect();
    expect(states).toEqual(['reconnecting', 'on']);
    expect(self.agent.url.startsWith(own.url)).toBe(true);
    expect(notes.at(-1).text).toContain(own.url.replace('http://', ''));
    expect(own.seen.length).toBeGreaterThan(0);
    expect(other.seen).toEqual([]); // the saved one was never asked
    self.remoteRef.current.conn?.stop?.();
  } finally {
    await own.close();
    await other.close();
  }
});
