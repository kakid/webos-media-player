import {
  doesFocusableExist,
  getCurrentFocusKey,
  GetBoundingClientRectAdapter,
  init,
  setFocus,
} from '@noriginmedia/norigin-spatial-navigation';
import { useEffect } from 'react';
import { HashRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { TabRail } from './components/TabRail';
import { Home } from './screens/Home';
import { Library } from './screens/Library';
import { MovieDetails, SeriesDetails } from './screens/Details';
import { Player } from './screens/Player';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';
import { useLibrary } from './library/store';
import { useSettings } from './library/settings';
import { RemoteKey } from './platform/keys';
import { initVirtualKeyboard } from './platform/keyboard';
import { initPointerInput } from './platform/pointer';
import { closeApp } from './platform/webos';

init({
  // Shelves scroll constantly, so layouts must be measured on demand.
  layoutAdapter: GetBoundingClientRectAdapter,
  shouldFocusDOMNode: true,
  throttle: 60,
});

initPointerInput();
initVirtualKeyboard();

function Shell() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const reload = useLibrary((state) => state.reload);
  const posterSize = useSettings((state) => state.posterSize);

  const inPlayer = pathname.startsWith('/play/');

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    document.body.dataset.poster = posterSize;
  }, [posterSize]);

  // The player owns its own Back handling; everywhere else Back goes up a level.
  useEffect(() => {
    if (inPlayer) return;
    const onKey = (event: KeyboardEvent) => {
      const isBack =
        event.keyCode === RemoteKey.Back || event.key === 'Backspace' || event.key === 'Escape';
      if (!isBack) return;
      event.preventDefault();
      if (pathname === '/') closeApp();
      else navigate(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inPlayer, navigate, pathname]);

  // Land focus on the freshly mounted screen, falling back to the nav rail.
  // Tabs select on focus, so a route change driven from the rail must leave
  // focus where it is instead of yanking it into the panel.
  useEffect(() => {
    if (inPlayer) return;
    const timer = window.setTimeout(() => {
      if (getCurrentFocusKey()?.startsWith('TAB:')) return;
      setFocus(doesFocusableExist('SCREEN') ? 'SCREEN' : 'NAV');
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pathname, inPlayer]);

  return (
    <div className="app">
      {!inPlayer && <TabRail />}
      <main className="app__content">
        <Routes>
          <Route path="/" element={<Home />} />
          {/* Keyed per scope: the three library routes render the same element
              type in the same slot, so without distinct keys React reuses one
              instance and the "new" screen inherits the old one's transient
              state — an open filter popover, the previous scroll offset. */}
          <Route path="/movies" element={<Library key="movies" scope="movies" />} />
          <Route path="/series" element={<Library key="series" scope="series" />} />
          <Route path="/videos" element={<Library key="videos" scope="videos" />} />
          <Route path="/search" element={<Search />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/movie/:id" element={<MovieDetails />} />
          <Route path="/series/:id" element={<SeriesDetails />} />
          <Route path="/play/:id" element={<Player />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
