/**
 * Thin webOS platform bridge.
 *
 * LG ships `webOSTV.js`, but all it really does is wrap `PalmServiceBridge`.
 * Calling the bridge directly keeps the bundle self-contained and lets the same
 * code no-op in a desktop browser during development.
 */

interface PalmBridge {
  onservicecallback: ((payload: string) => void) | null;
  call(uri: string, params: string): void;
  cancel?(): void;
}

declare global {
  interface Window {
    PalmServiceBridge?: new () => PalmBridge;
    PalmSystem?: {
      deviceInfo?: string;
      identifier?: string;
      launchParams?: string;
      activate?: () => void;
      deactivate?: () => void;
      platformBack?: () => void;
    };
  }
}

export const isWebOS = (): boolean =>
  typeof window !== 'undefined' && typeof window.PalmServiceBridge === 'function';

export class LunaError extends Error {
  constructor(
    message: string,
    readonly errorCode?: number,
  ) {
    super(message);
    this.name = 'LunaError';
  }
}

/**
 * One-shot Luna service call. Rejects on `returnValue: false` or timeout.
 */
export function luna<T = Record<string, unknown>>(
  uri: string,
  params: Record<string, unknown> = {},
  timeoutMs = 10_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!isWebOS()) {
      reject(new LunaError(`Luna unavailable outside webOS (${uri})`));
      return;
    }
    const bridge = new window.PalmServiceBridge!();
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      bridge.cancel?.();
      reject(new LunaError(`Luna call timed out: ${uri}`));
    }, timeoutMs);

    bridge.onservicecallback = (raw: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        const payload = JSON.parse(raw) as { returnValue?: boolean; errorText?: string; errorCode?: number };
        if (payload.returnValue === false) {
          reject(new LunaError(payload.errorText ?? `Luna call failed: ${uri}`, payload.errorCode));
        } else {
          resolve(payload as T);
        }
      } catch {
        reject(new LunaError(`Malformed Luna response from ${uri}`));
      }
    };
    bridge.call(uri, JSON.stringify(params));
  });
}

/**
 * Subscribing Luna call. Returns a cancel function.
 */
export function lunaSubscribe<T = Record<string, unknown>>(
  uri: string,
  params: Record<string, unknown>,
  onMessage: (payload: T) => void,
): () => void {
  if (!isWebOS()) return () => {};
  const bridge = new window.PalmServiceBridge!();
  bridge.onservicecallback = (raw: string) => {
    try {
      onMessage(JSON.parse(raw) as T);
    } catch {
      /* ignore malformed frames */
    }
  };
  bridge.call(uri, JSON.stringify({ ...params, subscribe: true }));
  return () => bridge.cancel?.();
}

export interface DeviceInfo {
  modelName?: string;
  sdkVersion?: string;
  firmwareVersion?: string;
  screenWidth?: number;
  screenHeight?: number;
  uhd?: boolean;
}

export function getDeviceInfo(): DeviceInfo {
  try {
    return JSON.parse(window.PalmSystem?.deviceInfo ?? '{}') as DeviceInfo;
  } catch {
    return {};
  }
}

export interface Ipv4Network {
  address: string;
  /** Dotted-quad mask; absent when the platform does not report one. */
  netmask?: string;
}

/**
 * This TV's LAN interfaces. The netmask matters: it is what bounds the range of
 * addresses a discovery sweep may legitimately visit.
 */
export async function getLocalNetworks(): Promise<Ipv4Network[]> {
  if (!isWebOS()) return [];
  try {
    const status = await luna<{
      wired?: { ipAddress?: string; netmask?: string };
      wifi?: { ipAddress?: string; netmask?: string };
    }>('luna://com.webos.service.connectionmanager/getStatus');
    return [status.wired, status.wifi]
      .filter((iface): iface is { ipAddress?: string; netmask?: string } => !!iface)
      .filter((iface): iface is { ipAddress: string; netmask?: string } => !!iface.ipAddress)
      .map(({ ipAddress, netmask }) => ({ address: ipAddress, netmask }));
  } catch {
    return [];
  }
}

/** Prevents the TV screensaver from kicking in during playback. */
export async function keepScreenOn(enabled: boolean): Promise<void> {
  if (!isWebOS()) return;
  try {
    await luna('luna://com.webos.settingsservice/setSystemSettings', {
      category: 'option',
      settings: { screenSaverMode: enabled ? 'off' : 'on' },
    });
  } catch {
    /* Not permitted on retail firmware; playback still works. */
  }
}

/** Closes the app the way the platform expects. */
export function closeApp(): void {
  if (isWebOS()) window.close();
}

/**
 * appinfo.json declares `handlesRelaunch`, so launching the app again while it
 * runs in the background arrives here instead of restarting it; without
 * `activate()` it would stay hidden behind the launcher.
 */
export function initRelaunch(): void {
  document.addEventListener('webOSRelaunch', () => window.PalmSystem?.activate?.());
}
