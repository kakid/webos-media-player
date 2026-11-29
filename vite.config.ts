import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import dgram from 'node:dgram';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';

const PRIVATE_HOST =
  /^(localhost|10\.\d+\.\d+\.\d+|127\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i;

const SSDP_ADDRESS = '239.255.255.250';
const SSDP_PORT = 1900;
const SSDP_WINDOW = 3000;

function localIPv4(): Array<{ address: string; netmask?: string }> {
  const result: Array<{ address: string; netmask?: string }> = [];
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.family === 'IPv4' && !info.internal) result.push({ address: info.address, netmask: info.netmask });
    }
  }
  return result;
}

function parseHeaders(message: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of message.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(':');
    if (colon > 0) headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return headers;
}

interface SsdpHit {
  location: string;
  server?: string;
  usn?: string;
}

/** UDP multicast M-SEARCH — impossible from a browser, trivial from the dev server. */
function mSearch(): Promise<SsdpHit[]> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const hits = new Map<string, SsdpHit>();
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        socket.close();
      } catch {
        /* already closed */
      }
      resolve([...hits.values()]);
    };

    socket.on('error', finish);
    socket.on('message', (raw) => {
      const headers = parseHeaders(raw.toString('utf8'));
      if (headers.location) {
        hits.set(headers.location, { location: headers.location, server: headers.server, usn: headers.usn });
      }
    });

    socket.bind(() => {
      socket.setMulticastTTL(4);
      for (const st of ['urn:schemas-upnp-org:device:MediaServer:1', 'upnp:rootdevice']) {
        const packet = Buffer.from(
          `M-SEARCH * HTTP/1.1\r\nHOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\nMAN: "ssdp:discover"\r\n` +
            `MX: 2\r\nST: ${st}\r\n\r\n`,
        );
        socket.send(packet, SSDP_PORT, SSDP_ADDRESS, () => {});
      }
      setTimeout(finish, SSDP_WINDOW);
    });
  });
}

/* ---------- Subnet sweep (dev fallback when nothing answers SSDP) ---------- */

const PRIVATE_SUBNET = /^(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}$/;
/** "192.168.1.1-254": a /24 prefix plus the inclusive range of final octets. */
const SWEEP_RANGE = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.(\d{1,3})-(\d{1,3})$/;
const MAX_SWEEP_SUBNETS = 4;
/** .0 is the network address and .255 the broadcast; neither is a host. */
const FIRST_HOST = 1;
const LAST_HOST = 254;
/** Ports are fixed server-side so this cannot be used as a generic port scanner. */
const SWEEP_PORTS = [50001, 8200, 32469, 9000, 5001];
const CONNECT_TIMEOUT = 900;
const SWEEP_SOCKETS = 128;

interface SweepRange {
  prefix: string;
  first: number;
  last: number;
}

/** Only private /24s, and only octets that can really name a host on one. */
function parseRange(raw: string): SweepRange | undefined {
  const match = SWEEP_RANGE.exec(raw.trim());
  if (!match) return undefined;

  const [, prefix, from, to] = match;
  if (!PRIVATE_SUBNET.test(prefix)) return undefined;

  const first = Math.max(Number(from), FIRST_HOST);
  const last = Math.min(Number(to), LAST_HOST);
  return last >= first ? { prefix, first, last } : undefined;
}

function tcpOpen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const settle = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(CONNECT_TIMEOUT);
    socket.on('connect', () => settle(true));
    socket.on('timeout', () => settle(false));
    socket.on('error', () => settle(false));
  });
}

/** Returns "host:port" for every DLNA-ish port that accepted a connection. */
async function sweepRanges(ranges: SweepRange[]): Promise<string[]> {
  const targets: Array<[string, number]> = [];
  for (const { prefix, first, last } of ranges) {
    for (let host = first; host <= last; host++) {
      for (const port of SWEEP_PORTS) targets.push([`${prefix}.${host}`, port]);
    }
  }

  const open: string[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(SWEEP_SOCKETS, targets.length) }, async () => {
      while (next < targets.length) {
        const [host, port] = targets[next++];
        if (await tcpOpen(host, port)) open.push(`${host}:${port}`);
      }
    }),
  );
  return open;
}

/** Dev/preview companion to the relay: SSDP discovery plus this machine's LAN interfaces. */
function devSsdp(): Plugin {
  const install = (middlewares: Connect.Server) => {
    middlewares.use('/__ssdp', (_req, res) => {
      void (async () => {
        let servers: SsdpHit[] = [];
        try {
          servers = await mSearch();
        } catch {
          /* Report an empty result; the client falls back to a subnet sweep. */
        }
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ networks: localIPv4(), servers }));
      })();
    });

    // A browser caps connections per origin at six, which turns a subnet sweep
    // into a ten-minute affair. Node has no such limit.
    middlewares.use('/__sweep', (req, res) => {
      void (async () => {
        const ranges = (new URL(req.url ?? '/', 'http://relay.invalid').searchParams.get('ranges') ?? '')
          .split(',')
          .map(parseRange)
          .filter((range): range is SweepRange => !!range)
          .slice(0, MAX_SWEEP_SUBNETS);

        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ hosts: await sweepRanges(ranges) }));
      })();
    });
  };

  return {
    name: 'dev-ssdp',
    apply: 'serve',
    configureServer: (server) => install(server.middlewares),
    configurePreviewServer: (server) => install(server.middlewares),
  };
}

/**
 * Relay for servers that send no CORS headers (most DLNA/UPnP servers, Synology
 * Media Server included). Requests target the dev/preview server's own origin,
 * so the browser never runs a cross-origin check. Never part of a build.
 */
function devCorsRelay(): Plugin {
  const install = (middlewares: Connect.Server) => {
    middlewares.use('/__relay', (req, res) => {
      void (async () => {
        const fail = (status: number, message: string) => {
          res.statusCode = status;
          res.setHeader('content-type', 'text/plain; charset=utf-8');
          res.end(message);
        };

        const target = new URL(req.url ?? '/', 'http://relay.invalid').searchParams.get('url');
        if (!target) return fail(400, 'missing ?url=');

        let parsed: URL;
        try {
          parsed = new URL(target);
        } catch {
          return fail(400, 'malformed url');
        }
        // Keep this from becoming an open proxy.
        if (!PRIVATE_HOST.test(parsed.hostname)) {
          return fail(403, 'relay is restricted to private network addresses');
        }

        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);

        const headers: Record<string, string> = {};
        for (const name of ['content-type', 'soapaction', 'range', 'accept']) {
          const value = req.headers[name];
          if (typeof value === 'string') headers[name] = value;
        }

        try {
          const method = req.method ?? 'GET';
          const upstream = await fetch(parsed, {
            method,
            headers,
            body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
          });
          res.statusCode = upstream.status;
          const contentType = upstream.headers.get('content-type');
          if (contentType) res.setHeader('content-type', contentType);
          res.end(Buffer.from(await upstream.arrayBuffer()));
        } catch (error) {
          // undici reports "fetch failed" and hides the real reason in `cause`.
          const cause = (error as { cause?: { code?: string; message?: string } }).cause;
          const code = cause?.code ?? '';
          fail(
            502,
            code === 'EACCES'
              ? `relay blocked reaching ${parsed.host} (EACCES): VPN, endpoint security ` +
                'or a firewall on this machine is denying access to the local network'
              : `relay failed reaching ${parsed.host}: ${code || cause?.message || (error as Error).message}`,
          );
        }
      })();
    });
  };

  return {
    name: 'dev-cors-relay',
    apply: 'serve',
    configureServer: (server) => install(server.middlewares),
    configurePreviewServer: (server) => install(server.middlewares),
  };
}

/* ---------- About screen: app identity and third-party notices ---------- */

interface PackageJson {
  version?: string;
  license?: string;
  author?: string | { name?: string };
  homepage?: string;
  repository?: string | { url?: string };
  dependencies?: Record<string, string>;
}

const ROOT = new URL('./', import.meta.url);
const LICENSE_FILE = /^licen[cs]e(\.(md|txt))?$/i;

function readPackage(dir: URL): PackageJson {
  return JSON.parse(readFileSync(new URL('package.json', dir), 'utf8')) as PackageJson;
}

/** "git+https://github.com/a/b.git" → "github.com/a/b": short enough to read off a TV. */
function sourceOf(pkg: PackageJson): string | undefined {
  const raw = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) ?? pkg.homepage;
  if (!raw) return undefined;
  const shorthand = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(raw);
  if (shorthand) return `github.com/${shorthand[1]}`;
  return raw
    .replace(/^git\+/, '')
    .replace(/^[a-z]+:\/\/(?:[^@/]+@)?/i, '')
    .replace(/\.git$/, '')
    .replace(/\/$/, '');
}

/** Nested copies (version conflicts) win over the hoisted one, as in Node's resolution. */
function packageDir(name: string, from: URL): URL {
  for (const base of [from, ROOT]) {
    const dir = new URL(`node_modules/${name}/`, base);
    if (existsSync(new URL('package.json', dir))) return dir;
  }
  throw new Error(`about: cannot find the installed package "${name}"`);
}

/**
 * Everything the About screen shows, read at build time so it can never drift
 * from package.json. MIT and ISC both require the copyright and permission
 * notice to travel with every copy, and the bundle is a copy of each runtime
 * dependency, so their license texts ship with the app too.
 */
function aboutInfo() {
  const app = readPackage(ROOT);
  const notices = new Map<string, Record<string, unknown>>();

  const visit = (name: string, from: URL) => {
    const dir = packageDir(name, from);
    const pkg = readPackage(dir);
    const key = `${name}@${pkg.version}`;
    if (notices.has(key)) return;
    const file = readdirSync(dir).find((entry) => LICENSE_FILE.test(entry));
    notices.set(key, {
      name,
      version: pkg.version ?? '',
      license: pkg.license ?? 'Unknown',
      source: sourceOf(pkg),
      text: file ? readFileSync(new URL(file, dir), 'utf8').trim() : undefined,
    });
    for (const dependency of Object.keys(pkg.dependencies ?? {})) visit(dependency, dir);
  };
  for (const name of Object.keys(app.dependencies ?? {})) visit(name, ROOT);

  return {
    version: app.version ?? '0.0.0',
    license: app.license ?? 'Unknown',
    author: typeof app.author === 'string' ? app.author : (app.author?.name ?? ''),
    source: sourceOf(app),
    notices: [...notices.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))),
  };
}

// webOS launches the app from a file:// URL, so every asset reference must be
// relative and routing has to be hash-based.
export default defineConfig({
  base: './',
  plugins: [react(), devCorsRelay(), devSsdp()],
  define: {
    __APP_INFO__: JSON.stringify(aboutInfo()),
  },
  build: {
    // webOS 22 ships Chromium 87, which is the oldest platform we target.
    // Note: Array.prototype.at needs Chromium 92, so it stays off-limits.
    target: 'chrome87',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    host: true,
    port: 5173,
  },
});
