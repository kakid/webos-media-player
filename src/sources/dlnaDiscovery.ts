/**
 * Locating a DLNA server's device description.
 *
 * SSDP discovery needs UDP multicast, which a web app cannot do. Rather than
 * demanding an XML URL the user has no way of knowing, we accept a bare address
 * and probe the well-known locations — or hunt for servers ourselves, through
 * the dev server's SSDP helper in development and an HTTP sweep of the local
 * subnet on the TV.
 */

import { getLocalNetworks, type Ipv4Network } from '../platform/webos';
import { fetchWithTimeout, TimeoutError, type TimedRequestInit } from '../utils/net';

const PROBE_TIMEOUT = 4000;
const BATCH_SIZE = 5;

// Vite statically replaces `import.meta.env.DEV`; guard so the module also runs
// under plain Node for tests.
const IS_DEV = typeof import.meta.env !== 'undefined' && import.meta.env.DEV;

/**
 * True when a Vite dev or preview server hosts the page, and with it the
 * `/__relay`, `/__ssdp` and `/__sweep` helpers. Packaged webOS apps load from
 * file://, where cross-origin requests to the LAN are allowed.
 */
const HAS_RELAY =
  IS_DEV || (typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:'));

/**
 * Where the common media servers publish their device description, in the order
 * we try them. Synology names the file after its own network interface, which is
 * why several spellings are listed.
 */
export const DESCRIPTION_CANDIDATES: ReadonlyArray<readonly [number, string]> = [
  // Synology Media Server: the file is named after the NAS's own interface.
  [50001, '/ssdp/desc-DSM-eth0.xml'],
  [50001, '/ssdp/desc-DSM-eth1.xml'],
  [50001, '/ssdp/desc-DSM-bond0.xml'],
  [50001, '/ssdp/desc-DSM-ovs_eth0.xml'],
  [50001, '/ssdp/desc-DSM-ovs_bond0.xml'],
  [50001, '/ssdp/desc-DSM-eth2.xml'],
  [50001, '/ssdp/desc-DSM-eth3.xml'],
  [50001, '/desc/device.xml'],
  [50001, '/rootDesc.xml'],
  // MiniDLNA / ReadyMedia
  [8200, '/rootDesc.xml'],
  // Plex DLNA
  [32469, '/DeviceDescription.xml'],
  // Universal Media Server / Serviio / Twonky
  [5001, '/description/fetch'],
  [8895, '/upnp/dev/description.xml'],
  [9000, '/DeviceDescription.xml'],
  // Generic fallbacks
  [8200, '/description.xml'],
  [50001, '/description.xml'],
  [80, '/rootDesc.xml'],
  [80, '/description.xml'],
];

/**
 * DLNA servers send no CORS headers, so a page served over HTTP goes through
 * the dev/preview server's relay. Packaged builds fetch the server directly.
 */
export const viaRelay = (url: string): string =>
  HAS_RELAY ? `/__relay?url=${encodeURIComponent(url)}` : url;

/**
 * `fetch` reports every pre-response failure as a bare "Failed to fetch", which
 * hides the three causes users actually hit. Re-throw with the distinction.
 */
export async function fetchOrExplain(url: string, init?: TimedRequestInit): Promise<Response> {
  try {
    const response = await fetchWithTimeout(viaRelay(url), init);
    if (response.status === 502) {
      const detail = await response.text().catch(() => '');
      throw new Error(detail || 'The dev relay could not reach the server.');
    }
    return response;
  } catch (error) {
    // A cancelled scan is not a connectivity problem worth explaining.
    if (init?.signal?.aborted) throw error as Error;
    if (error instanceof TimeoutError) {
      throw new Error(`${new URL(url).hostname} stopped answering (${error.message.toLowerCase()}).`);
    }
    const message = (error as Error).message;
    if (/relay|denied|EACCES|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED/i.test(message)) throw error as Error;

    throw new Error(
      `Could not reach ${new URL(url).hostname}. Either the server is offline, the address is ` +
        'wrong, or something on this machine (VPN, endpoint security, firewall) is blocking ' +
        'access to your local network.',
    );
  }
}

/** Accepts "192.168.1.68", "http://nas:50001" or a full description URL. */
export function toUrl(input: string): URL {
  const trimmed = input.trim();
  return new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
}

const isDescription = (body: string) => body.includes('urn:schemas-upnp-org:device');

interface ProbeResult {
  /** Set when this candidate really served a device description. */
  url?: string;
  /** True when the host answered at all, even with a 404. */
  reachable: boolean;
  blockedReason?: string;
}

/** Fetches one candidate, distinguishing "wrong path" from "cannot connect". */
async function tryDescription(url: string): Promise<ProbeResult> {
  try {
    const response = await fetchWithTimeout(viaRelay(url), { timeoutMs: PROBE_TIMEOUT });

    // In dev the relay converts transport errors into a 502 it generates itself.
    if (response.status === 502) {
      const detail = await response.text().catch(() => '');
      if (/^relay (blocked|failed)/.test(detail)) return { reachable: false, blockedReason: detail };
    }
    if (!response.ok) return { reachable: true };
    return isDescription(await response.text()) ? { url, reachable: true } : { reachable: true };
  } catch {
    return { reachable: false };
  }
}

export function candidateUrls(input: string): string[] {
  const url = toUrl(input);
  const hasPath = url.pathname.length > 1;

  const urls = DESCRIPTION_CANDIDATES.map(([port, path]) => {
    const candidate = new URL(url.toString());
    // Honour an explicitly given port, but only when no path narrowed it down.
    candidate.port = url.port && !hasPath ? url.port : String(port);
    candidate.pathname = path;
    candidate.search = '';
    return candidate.toString();
  });
  return [...new Set(urls)];
}

/**
 * Turns whatever the user typed into a usable description URL, probing the
 * well-known locations when they only gave an address.
 */
export async function resolveDescriptionUrl(input: string): Promise<string> {
  const url = toUrl(input);

  if (url.pathname.length > 1) {
    const direct = await tryDescription(url.toString());
    if (direct.url) return direct.url;
  }

  let anyReachable = false;
  let blockedReason: string | undefined;

  // Probe in small batches so one slow host does not serialise the whole list.
  const candidates = candidateUrls(input);
  for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
    const results = await Promise.all(candidates.slice(i, i + BATCH_SIZE).map(tryDescription));
    const hit = results.find((r) => r.url);
    if (hit?.url) return hit.url;

    anyReachable ||= results.some((r) => r.reachable);
    blockedReason ??= results.find((r) => r.blockedReason)?.blockedReason;
  }

  // Nothing answered at all: that is a connectivity problem, not a config one.
  if (!anyReachable) {
    throw new Error(
      blockedReason ??
        `Nothing at ${url.hostname} accepted a connection. The server may be off, the address ` +
          'wrong, or a VPN/firewall on this machine may be blocking your local network.',
    );
  }

  throw new Error(
    `${url.hostname} is reachable, but no UPnP media server answered on the usual ports. ` +
      'Enable the DLNA/Media Server package, or paste the exact description URL (an .xml address).',
  );
}

/* ------------------------------------------------------------------ *
 * Reading a device description
 * ------------------------------------------------------------------ */

const CONTENT_DIRECTORY = 'urn:schemas-upnp-org:service:ContentDirectory:1';

export interface DiscoveredServer {
  descriptionUrl: string;
  controlUrl: string;
  /** friendlyName as advertised by the server. */
  name: string;
  host: string;
  udn?: string;
}

const textOf = (node?: Element | null): string | undefined => node?.textContent?.trim() || undefined;

function absolute(relative: string, base: string): string {
  try {
    return new URL(relative, base).toString();
  } catch {
    return relative;
  }
}

/** Parses a device description, rejecting anything that cannot be browsed. */
export function parseDescription(body: string, descriptionUrl: string): DiscoveredServer {
  const xml = new DOMParser().parseFromString(body, 'text/xml');

  const service = Array.from(xml.getElementsByTagName('service')).find(
    (candidate) => textOf(candidate.getElementsByTagName('serviceType')[0]) === CONTENT_DIRECTORY,
  );
  if (!service) throw new Error('Server does not expose a ContentDirectory service');

  const control = textOf(service.getElementsByTagName('controlURL')[0]);
  if (!control) throw new Error('ContentDirectory service has no controlURL');

  const urlBase = textOf(xml.getElementsByTagName('URLBase')[0]) ?? descriptionUrl;
  const parsed = new URL(descriptionUrl);

  return {
    descriptionUrl,
    controlUrl: absolute(control, urlBase),
    name: textOf(xml.getElementsByTagName('friendlyName')[0]) ?? parsed.hostname,
    host: parsed.host,
    udn: textOf(xml.getElementsByTagName('UDN')[0]),
  };
}

export async function describeServer(descriptionUrl: string): Promise<DiscoveredServer> {
  const response = await fetchOrExplain(descriptionUrl);
  if (!response.ok) throw new Error(`Device description returned ${response.status}`);
  return parseDescription(await response.text(), descriptionUrl);
}

/* ------------------------------------------------------------------ *
 * Finding servers without being told an address
 * ------------------------------------------------------------------ */

/** Ports worth knocking on — every host gets all of them at once. */
const SWEEP_PORTS = [50001, 8200, 32469, 9000, 5001];
const SWEEP_TIMEOUT = 1200;
/** Hosts probed in parallel; each one opens up to SWEEP_PORTS.length sockets. */
const SWEEP_CONCURRENCY = 12;
/** A /24 can only hold hosts .1 to .254: .0 is the network, .255 the broadcast. */
const FIRST_HOST = 1;
const LAST_HOST = 254;
const MAX_SUBNETS = 3;

export interface DiscoveryProgress {
  phase: 'ssdp' | 'sweep';
  done: number;
  total: number;
  current?: string;
}

export interface DiscoveryOptions {
  onFound?: (server: DiscoveredServer) => void;
  onProgress?: (progress: DiscoveryProgress) => void;
  signal?: AbortSignal;
}

/** Asks the dev server to run a real SSDP M-SEARCH on our behalf. */
async function ssdpSearch(): Promise<{ locations: string[]; networks: Ipv4Network[] }> {
  if (!HAS_RELAY) return { locations: [], networks: [] };
  try {
    const response = await fetch('/__ssdp');
    if (!response.ok) return { locations: [], networks: [] };
    const payload = (await response.json()) as {
      networks?: Ipv4Network[];
      servers?: Array<{ location?: string }>;
    };
    return {
      locations: (payload.servers ?? []).map((s) => s.location).filter((l): l is string => !!l),
      networks: payload.networks ?? [],
    };
  } catch {
    return { locations: [], networks: [] };
  }
}

/** Rejects anything that is not four octets in 0..255, so "192.168.1.999" cannot slip through. */
function parseIpv4(address: string): number[] | undefined {
  const parts = address.trim().split('.');
  if (parts.length !== 4) return undefined;

  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  return octets.every((octet) => octet >= 0 && octet <= 255) ? octets : undefined;
}

/** RFC 1918 only: loopback, link-local and public addresses are not ours to sweep. */
function isPrivate([a, b]: number[]): boolean {
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** Mask length in bits, or undefined when the mask is missing or not contiguous. */
function prefixLength(netmask?: string): number | undefined {
  const octets = netmask ? parseIpv4(netmask) : undefined;
  if (!octets) return undefined;

  const mask = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const bits = 32 - Math.log2((~mask >>> 0) + 1);
  return Number.isInteger(bits) ? bits : undefined;
}

/** The hosts of one /24, as an inclusive range of final octets. */
interface SweepRange {
  /** First three octets, e.g. "192.168.1". */
  prefix: string;
  first: number;
  last: number;
}

const rangeId = ({ prefix, first, last }: SweepRange) => `${prefix}.${first}-${last}`;

/**
 * The addresses actually worth knocking on for one local interface.
 *
 * The netmask decides how far the LAN reaches: a /26 holds 62 hosts, not 254,
 * and no mask ever makes .0, .255 or anything above it a valid host. Masks
 * wider than a /24 are clamped to the interface's own /24 — sweeping a /16
 * would mean 65k hosts, and home servers sit on the local /24 anyway.
 */
function sweepRangeOf({ address, netmask }: Ipv4Network): SweepRange | undefined {
  const octets = parseIpv4(address);
  if (!octets || !isPrivate(octets)) return undefined;

  const prefix = octets.slice(0, 3).join('.');
  const bits = prefixLength(netmask);
  if (bits === undefined || bits <= 24 || bits >= 31) return { prefix, first: FIRST_HOST, last: LAST_HOST };

  const size = 2 ** (32 - bits);
  const network = octets[3] - (octets[3] % size);
  return {
    prefix,
    first: Math.max(network + 1, FIRST_HOST),
    last: Math.min(network + size - 2, LAST_HOST),
  };
}

/** Which host addresses to search, likeliest home LAN first. */
async function localSweepRanges(devNetworks: Ipv4Network[]): Promise<SweepRange[]> {
  const networks: Ipv4Network[] = [...devNetworks, ...(await getLocalNetworks())];
  // The page's own host has no mask attached, so it falls back to a /24.
  if (typeof location !== 'undefined') networks.push({ address: location.hostname });

  // One range per /24, keeping the narrowest: a real netmask beats the fallback.
  const narrowest = new Map<string, SweepRange>();
  for (const range of networks.map(sweepRangeOf).filter((r): r is SweepRange => !!r)) {
    const known = narrowest.get(range.prefix);
    if (!known || range.last - range.first < known.last - known.first) narrowest.set(range.prefix, range);
  }

  const rank = ({ prefix }: SweepRange) => (prefix.startsWith('192.168.') ? 0 : prefix.startsWith('10.') ? 1 : 2);
  return [...narrowest.values()].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_SUBNETS);
}

const hostsOf = ({ prefix, first, last }: SweepRange): string[] =>
  Array.from({ length: Math.max(last - first + 1, 0) }, (_unused, index) => `${prefix}.${first + index}`);

/** Asks the dev server to TCP-scan the ranges; a browser is far too slow at it. */
async function devSweep(ranges: SweepRange[]): Promise<string[] | undefined> {
  if (!HAS_RELAY) return undefined;
  try {
    const response = await fetch(`/__sweep?ranges=${encodeURIComponent(ranges.map(rangeId).join(','))}`);
    if (!response.ok) return undefined;
    return ((await response.json()) as { hosts?: string[] }).hosts ?? [];
  } catch {
    return undefined;
  }
}

/**
 * True when something is listening. `no-cors` is the point: the browser still
 * performs the request, and an opaque response means the connection succeeded
 * even though a DLNA server sends no CORS headers.
 */
async function portOpen(url: string): Promise<boolean> {
  try {
    const response = await fetchWithTimeout(viaRelay(url), { mode: 'no-cors', timeoutMs: SWEEP_TIMEOUT });
    // Relayed requests are same-origin, so the relay's own 502 is readable.
    return !(response.type !== 'opaque' && response.status === 502);
  } catch {
    return false;
  }
}

async function pool<T>(items: T[], size: number, worker: (item: T) => Promise<void>, stop: () => boolean) {
  let next = 0;
  const run = async () => {
    while (next < items.length && !stop()) await worker(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
}

/** One host and the ports left to try on it. */
interface SweepTarget {
  host: string;
  ports: number[];
  /** True when a TCP connect already succeeded, so there is no need to knock again. */
  known: boolean;
}

/** Collapses the dev server's "host:port" hits into one target per host. */
function targetsFromRelay(hits: string[]): SweepTarget[] {
  const ports = new Map<string, number[]>();
  for (const hit of hits) {
    const separator = hit.lastIndexOf(':');
    const host = hit.slice(0, separator);
    const port = Number(hit.slice(separator + 1));
    if (!host || !Number.isInteger(port)) continue;
    ports.set(host, [...(ports.get(host) ?? []), port]);
  }
  return [...ports].map(([host, open]) => ({
    host,
    // Most likely server first: a Synology on 50001 before a stray HTTP service.
    ports: open.sort((a, b) => SWEEP_PORTS.indexOf(a) - SWEEP_PORTS.indexOf(b)),
    known: true,
  }));
}

/** Every port of one host at once, so a host costs one round trip instead of five passes. */
async function openPortsOf({ host, ports, known }: SweepTarget): Promise<number[]> {
  if (known) return ports;
  const results = await Promise.all(ports.map((port) => portOpen(`http://${host}:${port}/`)));
  return ports.filter((_unused, index) => results[index]);
}

/**
 * Finds media servers on the local network: SSDP where we can (development),
 * otherwise by knocking on the well-known DLNA ports of every host in the
 * subnet's address range. Results are reported as they arrive so the UI can
 * stream them.
 */
export async function discoverServers(options: DiscoveryOptions = {}): Promise<DiscoveredServer[]> {
  const { onFound, onProgress, signal } = options;
  const found = new Map<string, DiscoveredServer>();
  const stop = () => signal?.aborted === true;

  const add = (server: DiscoveredServer) => {
    const key = server.udn ?? server.descriptionUrl;
    if (found.has(key)) return;
    found.set(key, server);
    onFound?.(server);
  };

  const { locations, networks } = await ssdpSearch();
  if (locations.length > 0 && !stop()) {
    let done = 0;
    onProgress?.({ phase: 'ssdp', done, total: locations.length });
    await Promise.all(
      locations.map(async (url) => {
        try {
          add(await describeServer(url));
        } catch {
          /* Announced device is not a browsable media server. */
        }
        onProgress?.({ phase: 'ssdp', done: ++done, total: locations.length });
      }),
    );
  }
  if (found.size > 0 || stop()) return [...found.values()];

  const ranges = await localSweepRanges(networks);
  if (ranges.length === 0) {
    throw new Error(
      'Could not work out which network to search. Enter the server address by hand, or open ' +
        'the app through your machine\u2019s LAN address instead of localhost.',
    );
  }

  onProgress?.({
    phase: 'sweep',
    done: 0,
    total: 0,
    current: ranges.map((range) => `${range.prefix}.x`).join(', '),
  });

  const relayed = await devSweep(ranges);
  const targets =
    relayed !== undefined
      ? targetsFromRelay(relayed)
      : ranges.flatMap(hostsOf).map((host) => ({ host, ports: SWEEP_PORTS, known: false }));

  let done = 0;
  onProgress?.({ phase: 'sweep', done, total: targets.length });

  await pool(
    targets,
    SWEEP_CONCURRENCY,
    async (target) => {
      for (const port of await openPortsOf(target)) {
        if (stop()) break;
        try {
          add(await describeServer(await resolveDescriptionUrl(`${target.host}:${port}`)));
          break;
        } catch {
          /* Some other service listens on that port. */
        }
      }
      onProgress?.({ phase: 'sweep', done: ++done, total: targets.length, current: target.host });
    },
    stop,
  );

  return [...found.values()];
}
