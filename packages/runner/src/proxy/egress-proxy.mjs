// Egress proxy for benchmark containers (spec §10.5): HTTPS CONNECT only, to an allowlist of hosts and ports.
// Plain JavaScript with no dependencies so it runs in a stock node image:
//   node egress-proxy.mjs --port 3128 --allow api.anthropic.com,registry.npmjs.org,.pythonhosted.org
import { createServer } from 'node:http';
import { connect } from 'node:net';

/** Default hosts: the model API and common package registries. A leading dot allows subdomains. */
export const DEFAULT_ALLOW = [
  'api.anthropic.com',
  'registry.npmjs.org',
  'registry.yarnpkg.com',
  'pypi.org',
  'files.pythonhosted.org',
  'repo.maven.apache.org',
  'repo1.maven.org',
  'plugins.gradle.org',
  'services.gradle.org',
  'downloads.gradle.org',
  'crates.io',
  'static.crates.io',
  'index.crates.io',
  'proxy.golang.org',
  'sum.golang.org',
  'rubygems.org',
];

const HOST = /^[a-z0-9.-]+$/;

/** Whether `host:port` may be reached. */
export function allowed(host, port, allow, ports) {
  const h = String(host).toLowerCase();
  if (!HOST.test(h) || !ports.includes(Number(port))) return false;
  return allow.some((a) => (a.startsWith('.') ? h.endsWith(a) || h === a.slice(1) : h === a));
}

/** Starts the proxy; resolves with the server once listening. `log` gets one line per decision. */
export function startProxy({
  port = 3128,
  host = '0.0.0.0',
  allow = DEFAULT_ALLOW,
  ports = [443],
  log = () => {},
} = {}) {
  const server = createServer((req, res) => {
    log(`deny ${req.method} ${req.url}`);
    res.writeHead(403, { 'content-type': 'text/plain' }).end('skill-lab egress proxy: only HTTPS CONNECT is allowed\n');
  });
  // A client that hangs up early must never take the proxy down.
  server.on('clientError', (_err, socket) => socket.destroy());
  server.on('connect', (req, client, head) => {
    client.on('error', () => client.destroy());
    const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(req.url ?? '');
    const [h, p] = m ? [m[1], Number(m[2])] : ['', 0];
    if (!m || !allowed(h, p, allow, ports)) {
      log(`deny CONNECT ${req.url}`);
      client.end(
        'HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\n\r\nskill-lab egress proxy: host not allowed\n',
      );
      return;
    }
    log(`allow CONNECT ${h}:${p}`);
    const upstream = connect(p, h, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    const close = () => {
      upstream.destroy();
      client.destroy();
    };
    upstream.on('error', () => {
      if (!client.destroyed) client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      close();
    });
    client.on('error', close);
    client.on('close', () => upstream.destroy());
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const allow = arg('allow')?.split(',').filter(Boolean) ?? DEFAULT_ALLOW;
  const ports = arg('ports')?.split(',').map(Number) ?? [443];
  const say = (line) => process.stdout.write(`${line}\n`);
  await startProxy({ port: Number(arg('port') ?? 3128), allow, ports, log: say });
  say(`egress proxy on :${arg('port') ?? 3128}, allowing ${allow.join(', ')}`);
}
