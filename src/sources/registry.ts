/** Builds adapters from persisted configuration. */

import { DlnaAdapter } from './dlna';
import { JellyfinAdapter } from './jellyfin';
import { UsbAdapter } from './usb';
import type { MediaSourceAdapter, SourceConfig } from './types';
import { useSettings } from '../library/settings';

export function createAdapter(config: SourceConfig): MediaSourceAdapter {
  // Adapters may refresh tokens or cache control URLs; write those back.
  const persist = (next: SourceConfig) => useSettings.getState().upsertSource(next);

  switch (config.kind) {
    case 'jellyfin':
      return new JellyfinAdapter(config, persist);
    case 'dlna':
      return new DlnaAdapter(config, persist);
    case 'usb':
      return new UsbAdapter(config);
  }
}

export function adapterFor(sourceId: string): MediaSourceAdapter | undefined {
  const config = useSettings.getState().sources.find((s) => s.id === sourceId);
  return config ? createAdapter(config) : undefined;
}

export const SOURCE_LABELS: Record<SourceConfig['kind'], string> = {
  jellyfin: 'Jellyfin / Emby',
  dlna: 'DLNA / UPnP',
  usb: 'USB drive',
};
