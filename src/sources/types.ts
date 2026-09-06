/** Contract every media backend implements. */

export type SourceKind = 'jellyfin' | 'dlna' | 'usb';

export interface SourceConfigBase {
  id: string;
  kind: SourceKind;
  label: string;
  enabled: boolean;
  /** Outcome of the last connection check, so the UI can show health at rest. */
  lastTestAt?: number;
  lastTestOk?: boolean;
  lastTestMessage?: string;
}

export interface JellyfinConfig extends SourceConfigBase {
  kind: 'jellyfin';
  baseUrl: string;
  username: string;
  password: string;
  /** Populated after the first successful login. */
  accessToken?: string;
  userId?: string;
  /** Ask the server to transcode instead of direct-playing. */
  forceTranscode?: boolean;
}

/** A ContentDirectory container the user picked as a library root. */
export interface DlnaFolderRef {
  /** ContentDirectory ObjectID. */
  id: string;
  /** Human-readable breadcrumb, e.g. "Video/Movies". */
  path: string;
}

export interface DlnaConfig extends SourceConfigBase {
  kind: 'dlna';
  /** Either the device description XML URL or the ContentDirectory control URL. */
  descriptionUrl: string;
  controlUrl?: string;
  rootObjectId?: string;
  /** Folders to index. Empty or missing means the whole server. */
  folders?: DlnaFolderRef[];
}

export interface UsbConfig extends SourceConfigBase {
  kind: 'usb';
  /** Empty means "every attached drive". */
  deviceUri?: string;
}

export type SourceConfig = JellyfinConfig | DlnaConfig | UsbConfig;

/** Metadata a source already knows, letting us skip or seed the TMDB lookup. */
export interface MetadataHint {
  kind?: 'movie' | 'episode';
  title?: string;
  year?: number;
  seriesTitle?: string;
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  overview?: string;
  posterUrl?: string;
  backdropUrl?: string;
  stillUrl?: string;
  genres?: string[];
  rating?: number;
  tmdbId?: number;
  runtimeMin?: number;
  resumePositionMs?: number;
  played?: boolean;
}

export interface DiscoveredVideo {
  sourceItemId: string;
  name: string;
  /** Full logical path, used by the filename parser for folder fallbacks. */
  path: string;
  url: string;
  sizeBytes?: number;
  durationMs?: number;
  mimeType?: string;
  hint?: MetadataHint;
  /** External subtitle tracks the source knows about. */
  subtitles?: SubtitleTrack[];
}

export interface SubtitleTrack {
  url: string;
  label: string;
  language?: string;
  format?: 'vtt' | 'srt';
  default?: boolean;
}

export interface ScanProgress {
  sourceId: string;
  discovered: number;
  currentPath?: string;
}

export interface MediaSourceAdapter {
  readonly config: SourceConfig;
  /** Throws with a human-readable message when unreachable/misconfigured. */
  test(): Promise<string>;
  /** Yields videos in batches so the UI can stream results. */
  scan(onProgress?: (progress: ScanProgress) => void, signal?: AbortSignal): AsyncGenerator<DiscoveredVideo[]>;
  /** Resolves the URL to hand to the <video> element at play time. */
  resolvePlaybackUrl(video: { sourceItemId: string; url: string }): Promise<string>;
  /** Optional write-back of watch progress to the server. */
  reportProgress?(sourceItemId: string, positionMs: number, finished: boolean): Promise<void>;
}
