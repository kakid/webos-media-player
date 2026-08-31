/**
 * USB storage adapter.
 *
 * webOS gives web apps no filesystem API, so this leans on Luna services:
 *   - com.webos.service.pdm            → which drives are attached
 *   - com.webos.service.mediaindexer   → the video index the TV already built
 *
 * Retail firmware often refuses these calls to third-party apps. When that
 * happens `test()` explains the situation rather than failing silently.
 */

import type { DiscoveredVideo, MediaSourceAdapter, ScanProgress, UsbConfig } from './types';
import { isVideoFile, isJunk } from '../metadata/filename';
import { luna, isWebOS } from '../platform/webos';

interface PdmDrive {
  mountName?: string;
  volumeLabel?: string;
  fsType?: string;
  uuid?: string;
}

interface PdmDevice {
  deviceType?: string;
  deviceName?: string;
  storageDriveList?: PdmDrive[];
}

interface IndexerVideo {
  uri?: string;
  file_path?: string;
  filePath?: string;
  title?: string;
  duration?: number;
  file_size?: number;
  thumbnail?: string;
  width?: number;
  height?: number;
}

interface IndexerDevice {
  uri?: string;
  name?: string;
  available?: boolean;
}

export class UsbAdapter implements MediaSourceAdapter {
  constructor(public config: UsbConfig) {}

  private async listDrives(): Promise<PdmDevice[]> {
    const result = await luna<{ deviceListInfo?: Array<{ storageDeviceList?: PdmDevice[] }>; storageDeviceList?: PdmDevice[] }>(
      'luna://com.webos.service.pdm/getAttachedStorageDeviceList',
    );
    // The payload shape differs between webOS versions.
    if (result.storageDeviceList) return result.storageDeviceList;
    const devices: PdmDevice[] = [];
    for (const info of result.deviceListInfo ?? []) devices.push(...(info.storageDeviceList ?? []));
    return devices;
  }

  private async listIndexerDevices(): Promise<IndexerDevice[]> {
    const result = await luna<{ pluginList?: Array<{ deviceList?: IndexerDevice[] }> }>(
      'luna://com.webos.service.mediaindexer/getDeviceList',
      { subscribe: false },
    );
    const devices: IndexerDevice[] = [];
    for (const plugin of result.pluginList ?? []) devices.push(...(plugin.deviceList ?? []));
    return devices.filter((d) => d.available !== false);
  }

  async test(): Promise<string> {
    if (!isWebOS()) throw new Error('USB scanning only works when running on the TV');

    const drives = await this.listDrives().catch(() => [] as PdmDevice[]);
    let mounted = 0;
    for (const drive of drives) mounted += drive.storageDriveList?.length ?? 0;

    try {
      const devices = await this.listIndexerDevices();
      return `${mounted} drive(s) attached, media indexer exposes ${devices.length} device(s)`;
    } catch {
      if (mounted === 0) throw new Error('No USB drive detected');
      throw new Error(
        `Found ${mounted} drive(s) but the TV denied media-indexer access. ` +
          'Retail firmware restricts this to LG apps — share the drive over DLNA or Jellyfin instead.',
      );
    }
  }

  private toDiscovered(video: IndexerVideo): DiscoveredVideo | undefined {
    const uri = video.uri ?? video.file_path ?? video.filePath;
    if (!uri) return undefined;

    const path = decodeURI(uri.replace(/^file:\/\//, ''));
    const name = video.title ?? path.split(/[\\/]/).pop() ?? uri;
    if (!isVideoFile(name) || isJunk(path)) return undefined;

    return {
      sourceItemId: uri,
      name,
      path,
      url: uri.startsWith('file://') ? uri : `file://${uri}`,
      sizeBytes: video.file_size,
      durationMs: video.duration ? video.duration * 1000 : undefined,
      hint: { posterUrl: video.thumbnail },
    };
  }

  async *scan(
    onProgress?: (progress: ScanProgress) => void,
    signal?: AbortSignal,
  ): AsyncGenerator<DiscoveredVideo[]> {
    if (!isWebOS()) return;

    const devices = this.config.deviceUri
      ? [{ uri: this.config.deviceUri }]
      : await this.listIndexerDevices();

    let discovered = 0;
    for (const device of devices) {
      if (signal?.aborted) return;
      if (!device.uri) continue;

      const result = await luna<{ videoList?: IndexerVideo[]; results?: IndexerVideo[] }>(
        'luna://com.webos.service.mediaindexer/getVideoList',
        { uri: device.uri },
        30_000,
      ).catch((): { videoList?: IndexerVideo[]; results?: IndexerVideo[] } => ({}));

      const batch = (result.videoList ?? result.results ?? [])
        .map((v: IndexerVideo) => this.toDiscovered(v))
        .filter((v): v is DiscoveredVideo => v !== undefined);

      if (batch.length > 0) {
        discovered += batch.length;
        onProgress?.({ sourceId: this.config.id, discovered, currentPath: device.name });
        yield batch;
      }
    }
  }

  async resolvePlaybackUrl(video: { url: string }): Promise<string> {
    return video.url;
  }
}
