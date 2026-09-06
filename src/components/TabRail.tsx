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

/** App mark: a display case (vitrine) framing a play glyph. Mirrors the launcher icon. */
function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" width="27" height="27" aria-hidden="true">
      <rect x="1.6" y="1.6" width="28.8" height="28.8" rx="6.1" fill="none" stroke="currentColor" strokeWidth={2.4} />
      <path d="M11.1 9.4 22.8 16 11.1 22.6z" fill="currentColor" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" />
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

function Tab({
  entry,
  active,
  onFocused,
  onSelect,
}: {
  entry: TabEntry;
  active: boolean;
  onFocused: () => void;
  onSelect: () => void;
}) {
  const { ref, focused } = useFocusable({
    focusKey: tabFocusKey(entry.path),
    onEnterPress: () => setFocus('SCREEN'),
    onFocus: ({ node }) => {
      scrollIntoView(node as HTMLElement);
      // Selection follows focus for the arrows only: sweeping the pointer
      // across the rail on the way to a tab must not load every screen.
      if (!isPointerActive()) onFocused();
    },
    onArrowPress: (direction) => {
      if (direction !== 'right') return true;
      setFocus('SCREEN');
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

  const isActive = (path: string) => pathname === path || (path !== '/' && pathname.startsWith(path));
  const current = ENTRIES.find((entry) => isActive(entry.path)) ?? ENTRIES[0];

  const { ref, focusKey, hasFocusedChild } = useFocusable({ focusKey: 'NAV', trackChildren: true });

  // Whether focus has settled inside the rail, as opposed to just arriving from
  // the content — where the nearest tab by geometry is essentially arbitrary.
  const entered = useRef(false);
  useEffect(() => {
    if (!hasFocusedChild) entered.current = false;
  }, [hasFocusedChild]);

  const onTabFocused = (path: string, viaPointer = false) => {
    if (!entered.current) {
      entered.current = true;
      // Enact opens the rail on the tab you are already viewing — but a click
      // is an explicit choice, so it is never redirected.
      if (path !== current.path && !viaPointer) {
        setFocus(tabFocusKey(current.path));
        return;
      }
    }
    // Selection follows focus, but tab hops must not stack history entries
    // that the Back key would then replay.
    if (path !== current.path) navigate(path, { replace: true });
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
            <span className="tabrail__name">Vitrine</span>
            <span className="tabrail__tagline">Your media, on display</span>
          </span>
        </div>

        {ENTRIES.map((entry) => (
          <Tab
            key={entry.path}
            entry={entry}
            active={entry.path === current.path}
            onFocused={() => onTabFocused(entry.path)}
            onSelect={() => onTabFocused(entry.path, true)}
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
