/**
 * Jellyfin / Emby adapter. The server has already scraped metadata, so this
 * source populates hints and we skip TMDB entirely for its items.
 */

import type {
  DiscoveredVideo,
  JellyfinConfig,
  MediaSourceAdapter,
  ScanProgress,
  SubtitleTrack,
} from './types';
import { fetchWithTimeout, type TimedRequestInit } from '../utils/net';

const CLIENT = 'Vitrine';
const VERSION = '0.1.0';
const PAGE_SIZE = 200;
const AUTH_PATH = '/Users/AuthenticateByName';
/** A 200-item page with media streams can take a while on a busy NAS. */
const REQUEST_TIMEOUT_MS = 30_000;

function deviceId(): string {
  const key = 'novaos.deviceId';
  let id = localStorage.getItem(key);
  if (!id) {
    id = `webos-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    localStorage.setItem(key, id);
  }
  return id;
}

interface JellyfinItem {
  Id: string;
  Name: string;
  Type: 'Movie' | 'Episode' | 'Video' | string;
  Path?: string;
  Overview?: string;
  Genres?: string[];
  ProductionYear?: number;
  CommunityRating?: number;
  RunTimeTicks?: number;
  IndexNumber?: number;
  ParentIndexNumber?: number;
  SeriesName?: string;
  SeriesId?: string;
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  ParentBackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  SeriesPrimaryImageTag?: string;
  ProviderIds?: Record<string, string>;
  UserData?: { PlaybackPositionTicks?: number; Played?: boolean };
  MediaSources?: Array<{
    Id: string;
    Size?: number;
    Container?: string;
    MediaStreams?: Array<{
      Type: string;
      Codec?: string;
      Language?: string;
      DisplayTitle?: string;
      IsExternal?: boolean;
      Index: number;
      IsDefault?: boolean;
    }>;
  }>;
}

const TICKS_PER_MS = 10_000;

export class JellyfinAdapter implements MediaSourceAdapter {
  constructor(
    public config: JellyfinConfig,
    private readonly onConfigChange?: (next: JellyfinConfig) => void,
  ) {}

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '');
  }

  private authHeader(): string {
    const parts = [
      `Client="${CLIENT}"`,
      `Device="LG webOS TV"`,
      `DeviceId="${deviceId()}"`,
      `Version="${VERSION}"`,
    ];
    if (this.config.accessToken) parts.push(`Token="${this.config.accessToken}"`);
    return `MediaBrowser ${parts.join(', ')}`;
  }

  private async request<T>(path: string, init: TimedRequestInit = {}, retried = false): Promise<T> {
    const response = await fetchWithTimeout(this.base + path, {
      timeoutMs: REQUEST_TIMEOUT_MS,
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: this.authHeader(),
        ...(init.headers ?? {}),
      },
    });
    if (response.status === 401) {
      // Retrying a rejected sign-in would loop forever and can trip the
      // server's failed-login lockout.
      if (path.startsWith(AUTH_PATH)) throw new Error('Jellyfin rejected the user name or password.');
      if (!retried) {
        // The token expired or was revoked: sign in again once, then retry.
        this.config = { ...this.config, accessToken: undefined, userId: undefined };
        await this.login(init.signal ?? undefined);
        return this.request<T>(path, init, true);
      }
    }
    if (!response.ok) throw new Error(`Jellyfin ${response.status} on ${path}`);
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  }

  private async login(signal?: AbortSignal): Promise<void> {
    if (this.config.accessToken && this.config.userId) return;
    const data = await this.request<{ AccessToken: string; User: { Id: string } }>(AUTH_PATH, {
      method: 'POST',
      body: JSON.stringify({ Username: this.config.username, Pw: this.config.password }),
      signal,
    });
    this.config = { ...this.config, accessToken: data.AccessToken, userId: data.User.Id };
    this.onConfigChange?.(this.config);
  }

  async test(): Promise<string> {
    const info = await this.request<{ ServerName?: string; Version?: string }>('/System/Info/Public');
    await this.login();
    return `Connected to ${info.ServerName ?? 'Jellyfin'} ${info.Version ?? ''}`.trim();
  }

  private image(itemId: string, type: string, tag?: string, maxHeight = 600): string | undefined {
    if (!tag) return undefined;
    return `${this.base}/Items/${itemId}/Images/${type}?tag=${tag}&maxHeight=${maxHeight}&quality=90`;
  }

  private toDiscovered(item: JellyfinItem): DiscoveredVideo {
    const media = item.MediaSources?.[0];
    const isEpisode = item.Type === 'Episode';

    const subtitles: SubtitleTrack[] = (media?.MediaStreams ?? [])
      .filter((s) => s.Type === 'Subtitle' && s.IsExternal)
      .map((s) => ({
        url: `${this.base}/Videos/${item.Id}/${media!.Id}/Subtitles/${s.Index}/Stream.vtt?api_key=${this.config.accessToken}`,
        label: s.DisplayTitle ?? s.Language ?? `Track ${s.Index}`,
        language: s.Language,
        format: 'vtt',
        default: s.IsDefault,
      }));

    return {
      sourceItemId: item.Id,
      name: item.Name,
      path: item.Path ?? item.Name,
      url: this.streamUrl(item.Id, media?.Id),
      sizeBytes: media?.Size,
      durationMs: item.RunTimeTicks ? item.RunTimeTicks / TICKS_PER_MS : undefined,
      mimeType: media?.Container ? `video/${media.Container}` : undefined,
      subtitles,
      hint: {
        kind: isEpisode ? 'episode' : 'movie',
        title: isEpisode ? item.SeriesName : item.Name,
        episodeTitle: isEpisode ? item.Name : undefined,
        seriesTitle: item.SeriesName,
        seriesId: item.SeriesId,
        seasonNumber: item.ParentIndexNumber,
        episodeNumber: item.IndexNumber,
        year: item.ProductionYear,
        overview: item.Overview,
        genres: item.Genres,
        rating: item.CommunityRating,
        runtimeMin: item.RunTimeTicks ? Math.round(item.RunTimeTicks / TICKS_PER_MS / 60000) : undefined,
        tmdbId: item.ProviderIds?.Tmdb ? Number(item.ProviderIds.Tmdb) : undefined,
        posterUrl: isEpisode
          ? this.image(item.SeriesId ?? item.Id, 'Primary', item.SeriesPrimaryImageTag)
          : this.image(item.Id, 'Primary', item.ImageTags?.Primary),
        stillUrl: isEpisode ? this.image(item.Id, 'Primary', item.ImageTags?.Primary, 400) : undefined,
        backdropUrl: this.image(
          item.ParentBackdropItemId ?? item.Id,
          'Backdrop',
          item.BackdropImageTags?.[0] ?? item.ParentBackdropImageTags?.[0],
          1080,
        ),
        resumePositionMs: item.UserData?.PlaybackPositionTicks
          ? item.UserData.PlaybackPositionTicks / TICKS_PER_MS
          : undefined,
        played: item.UserData?.Played,
      },
    };
  }

  private streamUrl(itemId: string, mediaSourceId?: string): string {
    const params = new URLSearchParams({
      static: 'true',
      api_key: this.config.accessToken ?? '',
    });
    if (mediaSourceId) params.set('mediaSourceId', mediaSourceId);
    if (this.config.forceTranscode) {
      const hls = new URLSearchParams({
        api_key: this.config.accessToken ?? '',
        VideoCodec: 'h264',
        AudioCodec: 'aac,ac3',
        MaxStreamingBitrate: '25000000',
        TranscodingContainer: 'ts',
        TranscodingProtocol: 'hls',
      });
      if (mediaSourceId) hls.set('MediaSourceId', mediaSourceId);
      return `${this.base}/Videos/${itemId}/master.m3u8?${hls.toString()}`;
    }
    return `${this.base}/Videos/${itemId}/stream?${params.toString()}`;
  }

  async *scan(
    onProgress?: (progress: ScanProgress) => void,
    signal?: AbortSignal,
  ): AsyncGenerator<DiscoveredVideo[]> {
    await this.login(signal);
    let startIndex = 0;
    let total = Infinity;
    let discovered = 0;

    while (startIndex < total) {
      if (signal?.aborted) return;
      const params = new URLSearchParams({
        userId: this.config.userId!,
        Recursive: 'true',
        IncludeItemTypes: 'Movie,Episode',
        SortBy: 'SortName',
        SortOrder: 'Ascending',
        StartIndex: String(startIndex),
        Limit: String(PAGE_SIZE),
        Fields: [
          'Path',
          'Overview',
          'Genres',
          'ProviderIds',
          'MediaSources',
          'ProductionYear',
          'CommunityRating',
          'RunTimeTicks',
        ].join(','),
        EnableImageTypes: 'Primary,Backdrop',
        ImageTypeLimit: '1',
      });

      const page = await this.request<{ Items: JellyfinItem[]; TotalRecordCount: number }>(
        `/Items?${params.toString()}`,
        { signal },
      );
      total = page.TotalRecordCount;
      const batch = page.Items.map((item) => this.toDiscovered(item));
      discovered += batch.length;
      onProgress?.({ sourceId: this.config.id, discovered, currentPath: batch[batch.length - 1]?.name });
      yield batch;

      if (page.Items.length === 0) break;
      startIndex += page.Items.length;
    }
  }

  async resolvePlaybackUrl(video: { sourceItemId: string; url: string }): Promise<string> {
    await this.login();
    // The token may have been refreshed since the scan, so rebuild the URL.
    return this.streamUrl(video.sourceItemId);
  }

  async reportProgress(sourceItemId: string, positionMs: number, finished: boolean): Promise<void> {
    if (!this.config.accessToken) return;
    try {
      if (finished) {
        await this.request(`/UserPlayedItems/${sourceItemId}?userId=${this.config.userId}`, {
          method: 'POST',
        });
      }
      await this.request('/Sessions/Playing/Progress', {
        method: 'POST',
        body: JSON.stringify({
          ItemId: sourceItemId,
          PositionTicks: Math.round(positionMs * TICKS_PER_MS),
          IsPaused: false,
          PlayMethod: this.config.forceTranscode ? 'Transcode' : 'DirectStream',
        }),
      });
    } catch {
      /* Progress sync is best-effort. */
    }
  }
}
