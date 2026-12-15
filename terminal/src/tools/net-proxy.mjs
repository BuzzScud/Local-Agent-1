// The sites a command inside the sandbox may reach (14 Dec 2026, the core rebuild's sandbox step). The fence closes the
// internet to commands (sandbox.mjs), so `npm install`, `pip install` or `git clone` from GitHub needed Bypass, which opens
// everything. Now a small proxy on this Mac (127.0.0.1, a free port, started the first time a fenced command runs) takes
// every request a command makes through HTTP_PROXY / HTTPS_PROXY and lets through only the sites on the list: the package
// registries and code hosts below, and the ones you add (`/permissions net add <site>`, settings.json "netAllow"). Any
// other site gets a 403 that says why. The fence still closes every other way out; the proxy's own port is the one
// local port it opens. Tools that ignore the proxy settings still cannot reach the internet.
import { createServer, request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

// The registries and code hosts package managers need (bare names: a site and every name under it).
export const NET_DEFAULT = [
  'registry.npmjs.org', 'registry.yarnpkg.com', 'npm.pkg.github.com',
  'pypi.org', 'files.pythonhosted.org',
  'github.com', 'api.github.com', 'codeload.github.com', 'objects.githubusercontent.com', 'raw.githubusercontent.com',
  'crates.io', 'static.crates.io', 'index.crates.io',
  'proxy.golang.org', 'sum.golang.org',
  'rubygems.org', 'bun.sh',
];

// The list as it stands: the defaults and settings.json "netAllow" (read at each request, so an addition counts at once).
export function netAllowList({ home = process.env.AGENTIC_HOME || join(homedir(), '.agentic-coder') } = {}) {
  let own = [];
  try { own = JSON.parse(readFileSync(join(home, 'settings.json'), 'utf8')).netAllow ?? []; } catch { /* none of yours */ }
  return [...new Set([...NET_DEFAULT, ...own.filter((h) => typeof h === 'string').map((h) => h.trim().toLowerCase()).filter(Boolean)])];
}

// A host is let through when it is on the list or under a name on it (files.pythonhosted.org under pythonhosted.org).
export function netAllowed(host, list) {
  const h = String(host ?? '').toLowerCase().replace(/\.$/, '');
  if (!h || /^\d+\.\d+\.\d+\.\d+$|^\[?[0-9a-f:]+\]?$/i.test(h)) return false; // an address, not a name: never
  return list.some((a) => h === a || h.endsWith(`.${a}`));
}

const refuse = (host) => `Agentic Coder's sandbox lets commands reach only the sites on its list; ${host} is not on it. Ask the user to add it (/permissions net add ${host}).`;

// Starts the proxy. → { port, close }. list(): the list at each request.
export function startNetProxy({ list = () => netAllowList() } = {}) {
  const server = createServer((req, res) => {
    // A plain http:// request through the proxy: its whole address is in the request line.
    let url;
    try { url = new URL(req.url); } catch { res.writeHead(400).end('Not a proxy request.'); return; }
    if (!netAllowed(url.hostname, list())) { res.writeHead(403, { 'content-type': 'text/plain' }).end(refuse(url.hostname)); return; }
    const out = httpRequest({ host: url.hostname, port: url.port || 80, path: `${url.pathname}${url.search}`, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
    out.on('error', (e) => { if (!res.headersSent) res.writeHead(502).end(e.message); else res.destroy(); });
    req.pipe(out);
  });
  // https:// (and anything else) through CONNECT host:port: a tunnel, only to a site on the list.
  server.on('connect', (req, socket, head) => {
    const [host, port = '443'] = String(req.url ?? '').split(':');
    if (!netAllowed(host, list())) { socket.end(`HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\n\r\n${refuse(host)}`); return; }
    const up = connect(Number(port) || 443, host, () => { socket.write('HTTP/1.1 200 Connection established\r\n\r\n'); if (head?.length) up.write(head); up.pipe(socket); socket.pipe(up); });
    const end = () => { up.destroy(); socket.destroy(); };
    up.on('error', end);
    socket.on('error', end);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ port: server.address().port, close: () => new Promise((r) => server.close(() => r())) }); });
  });
}

// The one proxy of this process, started on first use. → its port, or null where it could not start.
let shared = null;
export async function netProxyPort() {
  if (process.env.AGENTIC_NET_PROXY === 'off') return null;
  shared ??= startNetProxy().catch(() => null);
  return (await shared)?.port ?? null;
}

// What a fenced command is given so its requests go through the proxy (and nothing local does).
export function proxyEnv(port) {
  if (!port) return {};
  const at = `http://127.0.0.1:${port}`;
  return { HTTP_PROXY: at, HTTPS_PROXY: at, http_proxy: at, https_proxy: at, ALL_PROXY: at, all_proxy: at, NO_PROXY: 'localhost,127.0.0.1,::1', no_proxy: 'localhost,127.0.0.1,::1' };
}
