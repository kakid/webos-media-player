/**
 * What the About screen knows about the app. Version, author and the
 * third-party notices are gathered from package.json and node_modules at build
 * time (`aboutInfo` in vite.config.ts); the license is the repository's own
 * LICENSE file, so neither can drift from what actually ships.
 */

import licenseFile from '../LICENSE?raw';

export interface Notice {
  name: string;
  version: string;
  /** SPDX identifier from the package's manifest, e.g. "MIT". */
  license: string;
  /** Short repository address, e.g. "github.com/pmndrs/zustand". */
  source?: string;
  /** The license file the package ships, when it ships one. */
  text?: string;
}

interface AppInfo {
  version: string;
  license: string;
  author: string;
  source?: string;
  notices: Notice[];
}

declare const __APP_INFO__: AppInfo;

export const APP_INFO: AppInfo = __APP_INFO__;

export const LICENSE_TEXT = licenseFile.trim();

/** "Copyright (c) 2026 Rachid ALLIA" → "© 2026 Rachid ALLIA". */
const holder = /^Copyright\s+(?:\(c\)|©)\s*(.+)$/im.exec(LICENSE_TEXT)?.[1];
export const COPYRIGHT = `© ${holder ?? APP_INFO.author}`;
