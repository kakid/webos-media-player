/**
 * DLNA / UPnP ContentDirectory adapter.
 *
 * Finding the server is handled by ./dlnaDiscovery; this file only browses it.
 */

import type { DiscoveredVideo, DlnaConfig, DlnaFolderRef, MediaSourceAdapter, ScanProgress } from './types';
import { isVideoFile } from '../metadata/filename';
import { describeServer, fetchOrExplain, resolveDescriptionUrl } from './dlnaDiscovery';

const CONTENT_DIRECTORY = 'urn:schemas-upnp-org:service:ContentDirectory:1';
const PAGE_SIZE = 200;
const MAX_DEPTH = 12;

/** A container as shown in the folder picker. */
export interface DlnaFolder {
  id: string;
  title: string;
  childCount?: number;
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

/** DIDL mixes namespaces (dc:, upnp:), so match on local name only. */
function tags(scope: Element | Document, localName: string): Element[] {
  return Array.from(scope.getElementsByTagNameNS('*', localName));
}

function tag(scope: Element | Document, localName: string): Element | null {
  return scope.getElementsByTagNameNS('*', localName)[0] ?? null;
}

/** ObjectIDs come from the server and may contain XML metacharacters. */
function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);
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

    const descriptionUrl = await resolveDescriptionUrl(this.config.descriptionUrl);
    const server = await describeServer(descriptionUrl);

    this.controlUrl = server.controlUrl;
    // Remember what we discovered so later scans skip the probe.
    this.config = { ...this.config, descriptionUrl, controlUrl: this.controlUrl };
    this.onConfigChange?.(this.config);
    return this.controlUrl;
  }

  private async browse(
    objectId: string,
    startingIndex: number,
    signal?: AbortSignal,
  ): Promise<{ didl: Document; returned: number; total: number }> {
    const controlUrl = await this.discoverControlUrl();
    const envelope =
      `<?xml version="1.0" encoding="utf-8"?>` +
      `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ` +
      `s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
      `<s:Body><u:Browse xmlns:u="${CONTENT_DIRECTORY}">` +
      `<ObjectID>${escapeXml(objectId)}</ObjectID>` +
      `<BrowseFlag>BrowseDirectChildren</BrowseFlag>` +
      `<Filter>*</Filter>` +
      `<StartingIndex>${startingIndex}</StartingIndex>` +
      `<RequestedCount>${PAGE_SIZE}</RequestedCount>` +
      `<SortCriteria></SortCriteria>` +
      `</u:Browse></s:Body></s:Envelope>`;

    const response = await fetchOrExplain(controlUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset="utf-8"',
        SOAPAction: `"${CONTENT_DIRECTORY}#Browse"`,
      },
      body: envelope,
      signal,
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
    const roots = this.roots();
    const { total } = await this.browse(roots[0].id, 0);
    const where = this.config.folders?.length
      ? `${this.config.folders.length} selected folder(s), ${total} entries in "${roots[0].path}"`
      : `${total} entries at the root`;
    return `ContentDirectory reachable, ${where}`;
  }

  /** The containers a scan starts from: the picked folders, or the whole server. */
  private roots(): DlnaFolderRef[] {
    const picked = this.config.folders ?? [];
    return picked.length > 0 ? picked : [{ id: this.config.rootObjectId ?? '0', path: '' }];
  }

  /** Direct children of a container, for the folder picker. */
  async listFolder(objectId: string): Promise<{ folders: DlnaFolder[]; videoCount: number }> {
    const folders: DlnaFolder[] = [];
    let videoCount = 0;
    let startingIndex = 0;
    let total = Infinity;

    while (startingIndex < total) {
      const page = await this.browse(objectId, startingIndex);
      total = page.total || page.returned;

      for (const container of tags(page.didl, 'container')) {
        const id = container.getAttribute('id');
        if (!id) continue;
        const childCount = container.getAttribute('childCount');
        folders.push({
          id,
          title: text(tag(container, 'title')) ?? id,
          childCount: childCount ? Number(childCount) : undefined,
        });
      }

      videoCount += tags(page.didl, 'item').filter((item) => this.itemToVideo(item, '') !== undefined).length;

      if (page.returned === 0) break;
      startingIndex += page.returned;
    }

    return { folders, videoCount };
  }

  private itemToVideo(item: Element, parentPath: string): DiscoveredVideo | undefined {
    const upnpClass = text(tag(item, 'class')) ?? '';
    const title = text(tag(item, 'title')) ?? 'Untitled';

    const resources = tags(item, 'res');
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
        overview: text(tag(item, 'description')),
        posterUrl: text(tag(item, 'albumArtURI')),
      },
    };
  }

  async *scan(
    onProgress?: (progress: ScanProgress) => void,
    signal?: AbortSignal,
  ): AsyncGenerator<DiscoveredVideo[]> {
    const queue: Array<{ id: string; path: string; depth: number }> = this.roots().map((root) => ({
      id: root.id,
      path: root.path,
      depth: 0,
    }));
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
          page = await this.browse(folder.id, startingIndex, signal);
        } catch {
          break; // Skip folders the server refuses to list.
        }
        total = page.total || page.returned;

        for (const container of tags(page.didl, 'container')) {
          const id = container.getAttribute('id');
          const name = text(tag(container, 'title')) ?? '';
          if (id) queue.push({ id, path: `${folder.path}/${name}`, depth: folder.depth + 1 });
        }

        const batch = tags(page.didl, 'item')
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
