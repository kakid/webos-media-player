/**
 * DLNA / UPnP ContentDirectory adapter.
 *
 * SSDP discovery needs UDP multicast, which a web app cannot do, so the server's
 * description URL is entered manually in Settings (e.g. http://192.168.1.20:8200/rootDesc.xml).
 */

import type { DiscoveredVideo, DlnaConfig, MediaSourceAdapter, ScanProgress } from './types';
import { isVideoFile } from '../metadata/filename';

const CONTENT_DIRECTORY = 'urn:schemas-upnp-org:service:ContentDirectory:1';
const PAGE_SIZE = 200;
const MAX_DEPTH = 12;

function resolveUrl(relative: string, base: string): string {
  try {
    return new URL(relative, base).toString();
  } catch {
    return relative;
  }
}

/** "0:01:23.456" / "01:23:45" → milliseconds. */
function parseDuration(value?: string | null): number | undefined {
  if (!value) return undefined;
  const parts = value.split(':').map(Number);
  if (parts.some(Number.isNaN)) return undefined;
  const [h, m, s] = parts.length === 3 ? parts : [0, parts[0] ?? 0, parts[1] ?? 0];
  return Math.round((h * 3600 + m * 60 + s) * 1000);
}

function text(node: Element | null): string | undefined {
  return node?.textContent?.trim() || undefined;
}

export class DlnaAdapter implements MediaSourceAdapter {
  private controlUrl?: string;

  constructor(
    public config: DlnaConfig,
    private readonly onConfigChange?: (next: DlnaConfig) => void,
  ) {
    this.controlUrl = config.controlUrl;
  }

  private async discoverControlUrl(): Promise<string> {
    if (this.controlUrl) return this.controlUrl;

    const response = await fetch(this.config.descriptionUrl);
    if (!response.ok) throw new Error(`Device description returned ${response.status}`);
    const xml = new DOMParser().parseFromString(await response.text(), 'text/xml');

    const services = Array.from(xml.getElementsByTagName('service'));
    const service = services.find((s) => text(s.getElementsByTagName('serviceType')[0]) === CONTENT_DIRECTORY);
    if (!service) throw new Error('Server does not expose a ContentDirectory service');

    const control = text(service.getElementsByTagName('controlURL')[0]);
    if (!control) throw new Error('ContentDirectory service has no controlURL');

    const urlBase = text(xml.getElementsByTagName('URLBase')[0]) ?? this.config.descriptionUrl;
    this.controlUrl = resolveUrl(control, urlBase);
    this.config = { ...this.config, controlUrl: this.controlUrl };
    this.onConfigChange?.(this.config);
    return this.controlUrl;
  }

  private async browse(
    objectId: string,
    startingIndex: number,
  ): Promise<{ didl: Document; returned: number; total: number }> {
    const controlUrl = await this.discoverControlUrl();
    const envelope =
      `<?xml version="1.0" encoding="utf-8"?>` +
      `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ` +
      `s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
      `<s:Body><u:Browse xmlns:u="${CONTENT_DIRECTORY}">` +
      `<ObjectID>${objectId}</ObjectID>` +
      `<BrowseFlag>BrowseDirectChildren</BrowseFlag>` +
      `<Filter>*</Filter>` +
      `<StartingIndex>${startingIndex}</StartingIndex>` +
      `<RequestedCount>${PAGE_SIZE}</RequestedCount>` +
      `<SortCriteria></SortCriteria>` +
      `</u:Browse></s:Body></s:Envelope>`;

    const response = await fetch(controlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPAction: `"${CONTENT_DIRECTORY}#Browse"`,
      },
      body: envelope,
    });
    if (!response.ok) throw new Error(`Browse failed with ${response.status}`);

    const soap = new DOMParser().parseFromString(await response.text(), 'text/xml');
    const result = text(soap.getElementsByTagName('Result')[0]);
    if (!result) throw new Error('Browse response contained no Result');

    return {
      didl: new DOMParser().parseFromString(result, 'text/xml'),
      returned: Number(text(soap.getElementsByTagName('NumberReturned')[0]) ?? 0),
      total: Number(text(soap.getElementsByTagName('TotalMatches')[0]) ?? 0),
    };
  }

  async test(): Promise<string> {
    await this.discoverControlUrl();
    const { total } = await this.browse(this.config.rootObjectId ?? '0', 0);
    return `ContentDirectory reachable, ${total} entries at the root`;
  }

  private itemToVideo(item: Element, parentPath: string): DiscoveredVideo | undefined {
    const upnpClass = text(item.getElementsByTagName('class')[0]) ?? '';
    const title = text(item.getElementsByTagName('title')[0]) ?? 'Untitled';

    const resources = Array.from(item.getElementsByTagName('res'));
    // Prefer the plain HTTP resource over thumbnails / transcoded variants.
    const res =
      resources.find((r) => (r.getAttribute('protocolInfo') ?? '').includes('http-get')) ?? resources[0];
    if (!res?.textContent) return undefined;

    const isVideoClass = upnpClass.includes('videoItem');
    if (!isVideoClass && !isVideoFile(title)) return undefined;

    const protocolInfo = res.getAttribute('protocolInfo') ?? '';
    const mimeType = protocolInfo.split(':')[2] || undefined;

    return {
      sourceItemId: item.getAttribute('id') ?? res.textContent,
      name: title,
      path: `${parentPath}/${title}`,
      url: res.textContent.trim(),
      sizeBytes: res.getAttribute('size') ? Number(res.getAttribute('size')) : undefined,
      durationMs: parseDuration(res.getAttribute('duration')),
      mimeType,
      hint: {
        overview: text(item.getElementsByTagName('description')[0]),
        posterUrl: text(item.getElementsByTagName('albumArtURI')[0]),
      },
    };
  }

  async *scan(
    onProgress?: (progress: ScanProgress) => void,
    signal?: AbortSignal,
  ): AsyncGenerator<DiscoveredVideo[]> {
    const queue: Array<{ id: string; path: string; depth: number }> = [
      { id: this.config.rootObjectId ?? '0', path: '', depth: 0 },
    ];
    const seen = new Set<string>();
    let discovered = 0;

    while (queue.length > 0) {
      if (signal?.aborted) return;
      const folder = queue.shift()!;
      if (folder.depth > MAX_DEPTH || seen.has(folder.id)) continue;
      seen.add(folder.id);

      let startingIndex = 0;
      let total = Infinity;

      while (startingIndex < total) {
        if (signal?.aborted) return;
        let page;
        try {
          page = await this.browse(folder.id, startingIndex);
        } catch {
          break; // Skip folders the server refuses to list.
        }
        total = page.total || page.returned;

        const containers = Array.from(page.didl.getElementsByTagName('container'));
        for (const container of containers) {
          const id = container.getAttribute('id');
          const name = text(container.getElementsByTagName('title')[0]) ?? '';
          if (id) queue.push({ id, path: `${folder.path}/${name}`, depth: folder.depth + 1 });
        }

        const batch = Array.from(page.didl.getElementsByTagName('item'))
          .map((item) => this.itemToVideo(item, folder.path))
          .filter((v): v is DiscoveredVideo => v !== undefined);

        if (batch.length > 0) {
          discovered += batch.length;
          onProgress?.({ sourceId: this.config.id, discovered, currentPath: folder.path });
          yield batch;
        }

        if (page.returned === 0) break;
        startingIndex += page.returned;
      }
    }
  }

  async resolvePlaybackUrl(video: { url: string }): Promise<string> {
    return video.url;
  }
}
