import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { useLocation, useNavigate } from 'react-router-dom';
import { scrollIntoView } from './ui';
import { useIndexer } from '../library/indexer';

interface NavEntry {
  path: string;
  icon: string;
  label: string;
}

const ENTRIES: NavEntry[] = [
  { path: '/', icon: '⌂', label: 'Home' },
  { path: '/movies', icon: '🎬', label: 'Movies' },
  { path: '/series', icon: '📺', label: 'TV Shows' },
  { path: '/videos', icon: '🗂', label: 'All videos' },
  { path: '/search', icon: '🔍', label: 'Search' },
  { path: '/settings', icon: '⚙', label: 'Settings' },
];

function NavItem({ entry, active, onPress }: { entry: NavEntry; active: boolean; onPress: () => void }) {
  const { ref, focused } = useFocusable({
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  return (
    <div
      ref={ref as never}
      className={['navitem', active ? 'navitem--active' : '', focused ? 'navitem--focused' : '']
        .filter(Boolean)
        .join(' ')}
      onClick={onPress}
    >
      <span className="navitem__icon">{entry.icon}</span>
      <span className="navitem__label">{entry.label}</span>
    </div>
  );
}

export function Sidebar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const phase = useIndexer((state) => state.phase);

  const { ref, focusKey, hasFocusedChild } = useFocusable({
    focusKey: 'SIDEBAR',
    trackChildren: true,
    saveLastFocusedChild: true,
  });

  return (
    <FocusContext.Provider value={focusKey}>
      <nav
        ref={ref as never}
        className={['sidebar', hasFocusedChild ? 'sidebar--open' : ''].filter(Boolean).join(' ')}
      >
        <div className="sidebar__brand">
          <span className="sidebar__logo">▶</span>
          <span className="navitem__label">NovaOS</span>
        </div>

        {ENTRIES.map((entry) => (
          <NavItem
            key={entry.path}
            entry={entry}
            active={pathname === entry.path || (entry.path !== '/' && pathname.startsWith(entry.path))}
            onPress={() => navigate(entry.path)}
          />
        ))}

        {(phase === 'scanning' || phase === 'scraping') && (
          <div className="navitem" style={{ marginTop: 'auto' }}>
            <span className="navitem__icon">
              <span className="spinner" style={{ width: 22, height: 22, borderWidth: 3 }} />
            </span>
            <span className="navitem__label">
              {phase === 'scanning' ? 'Scanning…' : 'Fetching metadata…'}
            </span>
          </div>
        )}
      </nav>
    </FocusContext.Provider>
  );
}
