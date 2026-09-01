/**
 * Locating a DLNA server's device description.
 *
 * SSDP discovery needs UDP multicast, which a web app cannot do. Rather than
 * demanding an XML URL the user has no way of knowing, we accept a bare address
 * and probe the well-known locations — or hunt for servers ourselves, through
 * the dev server's SSDP helper in development and an HTTP sweep of the local
 * subnet on the TV.
 */

import { getLocalIpAddresses } from '../platform/webos';

const PROBE_TIMEOUT = 4000;
const BATCH_SIZE = 5;

// Vite statically replaces `import.meta.env.DEV`; guard so the module also runs
// under plain Node for tests.
const IS_DEV = typeof import.meta.env !== 'undefined' && import.meta.env.DEV;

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
 * DLNA servers send no CORS headers, so browser-based development goes through
 * the dev server's relay. Packaged builds fetch the server directly.
 */
export const viaRelay = (url: string): string =>
  IS_DEV ? `/__relay?url=${encodeURIComponent(url)}` : url;

/**
 * `fetch` reports every pre-response failure as a bare "Failed to fetch", which
 * hides the three causes users actually hit. Re-throw with the distinction.
 */
export async function fetchOrExplain(url: string, init?: RequestInit): Promise<Response> {
  try {
    const response = await fetch(viaRelay(url), init);
    if (response.status === 502) {
      const detail = await response.text().catch(() => '');
      throw new Error(detail || 'The dev relay could not reach the server.');
    }
    return response;
  } catch (error) {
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

/** `AbortSignal.timeout` only landed in Chromium 103; webOS 22 ships 87. */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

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
    const response = await fetch(viaRelay(url), { signal: timeoutSignal(PROBE_TIMEOUT) });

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

/** Ports worth knocking on, most likely first — each pass covers the whole subnet. */
const SWEEP_PORTS = [50001, 8200, 32469, 9000, 5001];
const SWEEP_TIMEOUT = 1200;
/** Browsers cap connections per host, so a higher number only helps on the TV. */
const SWEEP_CONCURRENCY = 16;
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
async function ssdpSearch(): Promise<{ locations: string[]; addresses: string[] }> {
  if (!IS_DEV) return { locations: [], addresses: [] };
  try {
    const response = await fetch('/__ssdp');
    if (!response.ok) return { locations: [], addresses: [] };
    const payload = (await response.json()) as {
      addresses?: string[];
      servers?: Array<{ location?: string }>;
    };
    return {
      locations: (payload.servers ?? []).map((s) => s.location).filter((l): l is string => !!l),
      addresses: payload.addresses ?? [],
    };
  } catch {
    return { locations: [], addresses: [] };
  }
}

const PRIVATE_IPV4 = /^(?:10|127|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./;

function subnetOf(address: string): string | undefined {
  if (!PRIVATE_IPV4.test(address)) return undefined;
  const match = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(address);
  return match ? match[1] : undefined;
}

/** Which /24 networks to search, likeliest home LAN first. */
async function localSubnets(devAddresses: string[]): Promise<string[]> {
  const addresses = [...devAddresses, ...(await getLocalIpAddresses())];
  if (typeof location !== 'undefined') addresses.push(location.hostname);
  const subnets = addresses.map(subnetOf).filter((s): s is string => !!s);
  const rank = (subnet: string) => (subnet.startsWith('192.168.') ? 0 : subnet.startsWith('10.') ? 1 : 2);
  return [...new Set(subnets)].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_SUBNETS);
}

/** Asks the dev server to TCP-scan the subnets; a browser is far too slow at it. */
async function devSweep(subnets: string[]): Promise<string[] | undefined> {
  if (!IS_DEV) return undefined;
  try {
    const response = await fetch(`/__sweep?subnets=${encodeURIComponent(subnets.join(','))}`);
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
    const response = await fetch(viaRelay(url), {
      mode: 'no-cors',
      signal: timeoutSignal(SWEEP_TIMEOUT),
    });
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

/**
 * Finds media servers on the local network: SSDP where we can (development),
 * otherwise by knocking on the well-known DLNA ports of every host on the
 * subnet. Results are reported as they arrive so the UI can stream them.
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

  const { locations, addresses } = await ssdpSearch();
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

  const subnets = await localSubnets(addresses);
  if (subnets.length === 0) {
    throw new Error(
      'Could not work out which network to search. Enter the server address by hand, or open ' +
        'the app through your machine\u2019s LAN address instead of localhost.',
    );
  }

  onProgress?.({ phase: 'sweep', done: 0, total: 0, current: subnets.join(', ') });

  // Port-major: a Synology on 50001 shows up in the first pass instead of last.
  const relayed = await devSweep(subnets);
  const targets =
    relayed ??
    SWEEP_PORTS.flatMap((port) =>
      subnets.flatMap((subnet) =>
        Array.from({ length: LAST_HOST }, (_unused, index) => `${subnet}.${index + 1}:${port}`),
      ),
    );

  const serverHosts = new Set<string>();
  let done = 0;
  onProgress?.({ phase: 'sweep', done, total: targets.length });

  await pool(
    targets,
    SWEEP_CONCURRENCY,
    async (target) => {
      const hostname = target.split(':')[0];
      // The dev server already proved the port is open.
      if (!serverHosts.has(hostname) && (relayed !== undefined || (await portOpen(`http://${target}/`)))) {
        try {
          const server = await describeServer(await resolveDescriptionUrl(target));
          serverHosts.add(hostname);
          add(server);
        } catch {
          /* Some other service listens on that port. */
        }
      }
      onProgress?.({ phase: 'sweep', done: ++done, total: targets.length, current: hostname });
    },
    stop,
  );

  return [...found.values()];
}
