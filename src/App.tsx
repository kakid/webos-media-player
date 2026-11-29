import {
  getCurrentFocusKey,
  GetBoundingClientRectAdapter,
  init,
} from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useLayoutEffect } from 'react';
import { HashRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { TabRail } from './components/TabRail';
import { focusScreen, revealRemembered, takeScreenFocusRequest } from './components/focusMemory';
import { Home } from './screens/Home';
import { Library } from './screens/Library';
import { MovieDetails, SeriesDetails } from './screens/Details';
import { Player } from './screens/Player';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';
import { useLibrary } from './library/store';
import { useSettings } from './library/settings';
import { initVirtualKeyboard } from './platform/keyboard';
import { backDestination, initBackKey, setBackFallback } from './platform/back';
import { initPointerInput } from './platform/pointer';
import { closeApp, initRelaunch } from './platform/webos';

init({
  // Shelves scroll constantly, so layouts must be measured on demand.
  layoutAdapter: GetBoundingClientRectAdapter,
  shouldFocusDOMNode: true,
  throttle: 60,
});

initPointerInput();
initVirtualKeyboard();
initBackKey();
initRelaunch();

/** Screens the tab rail switches between; they replace each other in history. */
const TAB_PATHS = ['/movies', '/series', '/videos', '/search', '/settings'] as const;

/**
 * Every size in the stylesheet is in px, tuned in a ~1680px-wide browser. A TV
 * page is 1920px wide (appinfo `resolution`), so the same px came out ~13%
 * smaller there relative to the screen. Wider viewports therefore zoom the UI
 * up to keep those proportions; narrower ones are left alone.
 */
const DESIGN_WIDTH = 1680;
const UI_SCALE = { compact: 0.875, standard: 1, large: 1.15 } as const;

function useUiZoom(scale: keyof typeof UI_SCALE): void {
  useLayoutEffect(() => {
    const apply = () => {
      const fit = Math.max(1, window.innerWidth / DESIGN_WIDTH);
      const zoom = Math.round(fit * UI_SCALE[scale] * 1000) / 1000;
      document.documentElement.style.setProperty('--ui-zoom', String(zoom));
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [scale]);
}

function Shell() {
  const navigate = useNavigate();
  const { pathname, key: locationKey } = useLocation();
  const reload = useLibrary((state) => state.reload);
  const posterSize = useSettings((state) => state.posterSize);
  const alwaysShowTitles = useSettings((state) => state.alwaysShowTitles);
  const uiScale = useSettings((state) => state.uiScale);

  const inPlayer = pathname.startsWith('/play/');

  useUiZoom(uiScale);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    document.body.dataset.poster = posterSize;
  }, [posterSize]);

  useEffect(() => {
    document.body.dataset.titles = alwaysShowTitles ? 'always' : 'focus';
  }, [alwaysShowTitles]);

  // Overlays and the player claim Back themselves (platform/back); otherwise
  // Back goes up a level.
  useEffect(
    () =>
      setBackFallback(() => {
        // React Router marks the entry the app started on with key 'default'.
        const destination = backDestination(pathname, locationKey === 'default', TAB_PATHS);
        if (destination === 'exit') closeApp();
        else if (destination === 'history') navigate(-1);
        else navigate(destination, { replace: true });
      }),
    [navigate, pathname, locationKey],
  );

  // Land focus on the freshly mounted screen — on the card the user left there
  // if there is one — falling back to the nav rail. Tabs select on focus, so a
  // route change driven from the rail leaves focus where it is and only brings
  // the remembered card back into view, unless the tab was explicitly entered.
  useEffect(() => {
    if (inPlayer) return;
    const timer = window.setTimeout(() => {
      const entering = takeScreenFocusRequest();
      if (!entering && getCurrentFocusKey()?.startsWith('TAB:')) {
        revealRemembered();
        return;
      }
      focusScreen();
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
          <Route path="/play/:id" element={<PlayerRoute />} />
        </Routes>
      </main>
    </div>
  );
}

/**
 * "Up next" replaces /play/a with /play/b, which React would otherwise treat
 * as the same Player and carry over the previous episode's source, error and
 * position. A key per video starts each one afresh.
 */
function PlayerRoute() {
  const { id = '' } = useParams();
  return <Player key={id} />;
}

export function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
