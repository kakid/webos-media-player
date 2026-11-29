/**
 * Navigation rail modelled on Enact Limestone's vertical `TabLayout`:
 * icon-only while you are in the content, expanding to labelled tabs when
 * focus enters it, and switching panel as focus moves between tabs.
 *
 * The focusable box stays at the collapsed width — only decoration grows —
 * because spatial navigation compares bounding boxes and a rail that widens
 * over the content makes "right" look like "left".
 */

import { FocusContext, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { scrollIntoView } from './ui';
import { focusScreen, requestScreenFocus } from './focusMemory';
import { isPointerActive } from '../platform/pointer';
import { useIndexer } from '../library/indexer';

interface TabEntry {
  path: string;
  icon: ReactNode;
  label: string;
}

function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** App mark: a fanned stack of poster cards, the front one carrying a play glyph. Mirrors the launcher icon. */
function BrandMark() {
  return (
    <svg viewBox="3 3 26 26" width="44" height="44" aria-hidden="true">
      <defs>
        <linearGradient id="brand-back-l" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7b5cff" />
          <stop offset="1" stopColor="#3b2a8f" />
        </linearGradient>
        <linearGradient id="brand-back-r" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff5c8a" />
          <stop offset="1" stopColor="#8f2a55" />
        </linearGradient>
        <linearGradient id="brand-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6db5ff" />
          <stop offset="1" stopColor="#2f4bd6" />
        </linearGradient>
      </defs>
      <rect x="9.28" y="7.36" width="12.16" height="17.28" rx="1.6" fill="url(#brand-back-l)" transform="rotate(-14 15.36 27.52)" />
      <rect x="10.56" y="7.36" width="12.16" height="17.28" rx="1.6" fill="url(#brand-back-r)" transform="rotate(14 16.64 27.52)" />
      <rect x="9.92" y="7.36" width="12.16" height="17.28" rx="1.6" fill="url(#brand-front)" />
      <path d="M14.3 13.2 18.9 16 14.3 18.8z" fill="#fff" stroke="#fff" strokeWidth={1.2} strokeLinejoin="round" />
    </svg>
  );
}

const ENTRIES: TabEntry[] = [
  { path: '/', icon: <Glyph d="M3 10.5 12 3l9 7.5M5.5 9.5V20h13V9.5" />, label: 'Home' },
  { path: '/movies', icon: <Glyph d="M3 7.5h18V20H3zM3.5 7.5 6 3M9 7.5 11.5 3M14.5 7.5 17 3" />, label: 'Movies' },
  { path: '/series', icon: <Glyph d="M3 8h18v12H3zM8 4l4 4 4-4" />, label: 'TV Shows' },
  { path: '/videos', icon: <Glyph d="M3 6h6l2 2.5h10V19H3z" />, label: 'Library' },
  { path: '/search', icon: <Glyph d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4.5 4.5" />, label: 'Search' },
  {
    path: '/settings',
    icon: (
      <Glyph d="M4 8h6M16 8h4M4 16h10M20 16h0M18 16h2M12 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M16 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4" />
    ),
    label: 'Settings',
  },
];

/** Lets App tell "focus is parked on a tab" from "focus is in a screen". */
export const tabFocusKey = (path: string) => `TAB:${path}`;

/**
 * The tab the user last browsed from. A details page belongs to the section it
 * was opened from, so the rail keeps that tab lit there. Module scope, because
 * the rail unmounts while the player is up.
 */
let originTab = '/';

function Tab({
  entry,
  active,
  onFocused,
  onSelect,
  onEnter,
}: {
  entry: TabEntry;
  active: boolean;
  onFocused: () => void;
  onSelect: () => void;
  onEnter: () => void;
}) {
  const { ref, focused } = useFocusable({
    focusKey: tabFocusKey(entry.path),
    onEnterPress: onEnter,
    onFocus: ({ node }) => {
      scrollIntoView(node as HTMLElement);
      // Selection follows focus for the arrows only: sweeping the pointer
      // across the rail on the way to a tab must not load every screen.
      if (!isPointerActive()) onFocused();
    },
    onArrowPress: (direction) => {
      if (direction !== 'right') return true;
      focusScreen();
      return false;
    },
  });

  return (
    <div
      ref={ref as never}
      className={['tab', active ? 'tab--active' : '', focused ? 'tab--focused' : ''].filter(Boolean).join(' ')}
      onClick={onSelect}
    >
      <span className="tab__icon">{entry.icon}</span>
      <span className="tab__label">{entry.label}</span>
    </div>
  );
}

export function TabRail() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const phase = useIndexer((state) => state.phase);

  const tabHere = ENTRIES.find((entry) => entry.path === pathname);
  if (tabHere) originTab = tabHere.path;
  const current = tabHere ?? ENTRIES.find((entry) => entry.path === originTab) ?? ENTRIES[0];

  const { ref, focusKey, hasFocusedChild } = useFocusable({ focusKey: 'NAV', trackChildren: true });

  // Whether focus has settled inside the rail, as opposed to just arriving from
  // the content — where the nearest tab by geometry is essentially arbitrary.
  const entered = useRef(false);
  useEffect(() => {
    if (!hasFocusedChild) entered.current = false;
  }, [hasFocusedChild]);

  const onTabFocused = (path: string) => {
    if (!entered.current) {
      entered.current = true;
      // Enact opens the rail on the tab you are already viewing.
      if (path !== current.path) {
        setFocus(tabFocusKey(current.path));
        return;
      }
    }
    // Selection follows focus, but tab hops must not stack history entries
    // that the Back key would then replay. Arriving on the lit tab from a
    // details page stays put: opening the rail is not a request to leave.
    if (path !== current.path) navigate(path, { replace: true });
  };

  // A click or OK is an explicit choice: it also leaves a details page for the
  // tab it belongs to.
  const onTabSelected = (path: string, enterScreen: boolean) => {
    entered.current = true;
    if (path === pathname) {
      if (enterScreen) focusScreen();
      return;
    }
    if (enterScreen) requestScreenFocus();
    navigate(path, { replace: true });
  };

  return (
    <FocusContext.Provider value={focusKey}>
      <nav
        ref={ref as never}
        className={['tabrail', hasFocusedChild ? 'tabrail--open' : ''].filter(Boolean).join(' ')}
      >
        <div className="tabrail__brand">
          <span className="tabrail__logo">
            <BrandMark />
          </span>
          <span className="tabrail__wordmark">
            <span className="tabrail__name">Deck</span>
            <span className="tabrail__tagline">Your media, on display</span>
          </span>
        </div>

        {ENTRIES.map((entry) => (
          <Tab
            key={entry.path}
            entry={entry}
            active={entry.path === current.path}
            onFocused={() => onTabFocused(entry.path)}
            onSelect={() => onTabSelected(entry.path, false)}
            onEnter={() => onTabSelected(entry.path, true)}
          />
        ))}

        {(phase === 'scanning' || phase === 'scraping') && (
          <div className="tabrail__status">
            <span className="tab__icon">
              <span className="spinner" style={{ width: 22, height: 22, borderWidth: 3 }} />
            </span>
            <span className="tab__label">{phase === 'scanning' ? 'Scanning…' : 'Fetching metadata…'}</span>
          </div>
        )}
      </nav>
    </FocusContext.Provider>
  );
}
