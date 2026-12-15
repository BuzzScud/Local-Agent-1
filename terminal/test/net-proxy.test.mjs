// The sites a fenced command may reach (terminal/src/tools/net-proxy.mjs): through this Mac's proxy, only those on the
// list; any other gets a 403 that says how to add it. No test reaches the internet: an allowed site here is a server of
// the test's own on this Mac, and a refused one is refused before any name is looked up.
import { test, expect, afterAll } from 'bun:test';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startNetProxy, netAllowed, netAllowList, NET_DEFAULT, proxyEnv } from '../src/tools/net-proxy.mjs';
import { runCommand } from '../src/tools/run.mjs';
import { sandboxAvailable } from '../src/tools/sandbox.mjs';

const closers = [];
afterAll(async () => { for (const c of closers) await c(); });

test('on the list: the site and the names under it; never an address', () => {
  const list = ['github.com', 'pythonhosted.org'];
  expect(netAllowed('github.com', list)).toBe(true);
  expect(netAllowed('API.github.com', list)).toBe(true);
  expect(netAllowed('files.pythonhosted.org', list)).toBe(true);
  expect(netAllowed('evilgithub.com', list)).toBe(false);
  expect(netAllowed('github.com.evil.io', list)).toBe(false);
  expect(netAllowed('140.82.112.3', [...list, '140.82.112.3'])).toBe(false);
  expect(NET_DEFAULT).toContain('registry.npmjs.org');
});

test('yours are added from settings.json "netAllow"', () => {
  const home = mkdtempSync(join(tmpdir(), 'net-'));
  writeFileSync(join(home, 'settings.json'), JSON.stringify({ netAllow: ['Example.org ', 5, ''] }));
  const list = netAllowList({ home });
  expect(list).toContain('example.org');
  expect(list).toContain('github.com');
  expect(netAllowList({ home: join(home, 'none') })).toEqual(NET_DEFAULT);
});

test('through the proxy: a site on the list answers, another gets the 403 with how to add it', async () => {
  const up = createServer((req, res) => res.end(`up ${req.url}`));
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  closers.push(() => new Promise((r) => up.close(r)));
  const proxy = await startNetProxy({ list: () => ['localhost'] });
  closers.push(proxy.close);
  const via = (host, path) => new Promise((resolve) => {
    const r = request({ host: '127.0.0.1', port: proxy.port, path: `http://${host}:${up.address().port}${path}`, method: 'GET' }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
    r.end();
  });
  expect(await via('localhost', '/a')).toEqual({ status: 200, body: 'up /a' });
  const no = await via('not-on-the-list.example', '/a');
  expect(no.status).toBe(403);
  expect(no.body).toContain('/permissions net add not-on-the-list.example');
  const tunnel = await new Promise((resolve) => {
    const s = connect(proxy.port, '127.0.0.1', () => s.write('CONNECT elsewhere.example:443 HTTP/1.1\r\nHost: elsewhere.example:443\r\n\r\n'));
    let b = ''; s.on('data', (d) => { b += d; if (b.includes('\r\n\r\n')) { s.destroy(); resolve(b); } });
  });
  expect(tunnel).toStartWith('HTTP/1.1 403');
});

test('a fenced command gets the proxy settings; nothing local goes through it', () => {
  expect(proxyEnv(4321)).toMatchObject({ HTTPS_PROXY: 'http://127.0.0.1:4321', https_proxy: 'http://127.0.0.1:4321', NO_PROXY: 'localhost,127.0.0.1,::1' });
  expect(proxyEnv(null)).toEqual({});
});

test.skipIf(!sandboxAvailable())('inside the fence a site off the list is refused by the proxy, not silently', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'net-'));
  const r = await runCommand('curl -sS -m 10 https://not-on-the-list.example/ 2>&1; echo "exit $?"', { cwd });
  const out = r.lines.join('\n');
  expect(out).toMatch(/403/);
  expect(out).not.toMatch(/Could not resolve host/);
}, 30_000);

test('/permissions net: the list, add, remove; the registries always stay', async () => {
  const { changePermissions } = await import('../src/app/perms.mjs');
  const cwd = mkdtempSync(join(tmpdir(), 'net-'));
  expect(changePermissions(cwd, 'net').text).toStartWith(`Sites commands may reach inside the sandbox: ${NET_DEFAULT.length} package registries`);
  expect(changePermissions(cwd, 'net add https://Example.org/path').text).toBe('Commands may reach example.org (and the names under it) from now on, in every folder.');
  expect(netAllowList()).toContain('example.org');
  expect(changePermissions(cwd, 'net add example.org').text).toBe('example.org is on the list already.');
  expect(changePermissions(cwd, 'net remove github.com')).toMatchObject({ tone: 'warn' });
  expect(changePermissions(cwd, 'net add not a site').tone).toBe('warn');
  expect(changePermissions(cwd, 'net remove example.org').text).toBe('example.org is off the list: commands cannot reach it from now on.');
  expect(netAllowList()).not.toContain('example.org');
});
