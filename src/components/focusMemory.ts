/**
 * Where focus was on each screen, so Back — or a return through the tab rail —
 * lands on the card the user left instead of the top of the page.
 *
 * Screens are keyed by route. A card in a virtualised list is usually not
 * mounted when its screen comes back, so the list and the card's index are
 * kept as well: the list mounts that row first, then focus is put back on it.
 */

import { doesFocusableExist, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { FOCUS_KEY_ATTR } from '../platform/pointer';
import { revealInstantly } from './ui';

interface Spot {
  focusKey: string;
  list?: string;
  index?: number;
}

const spots = new Map<string, Spot>();
let screenFocusRequested = false;

/** The router is hash based, so the hash is the route at any moment. */
function screenKey(): string {
  return window.location.hash.replace(/^#/, '').split('?')[0] || '/';
}

export function rememberFocus(focusKey: string, list?: { key: string; index: number }): void {
  spots.set(screenKey(), { focusKey, list: list?.key, index: list?.index });
}

/** The index a virtualised list must keep mounted, if it holds this screen's remembered card. */
export function recallIndex(list: string): number | undefined {
  const spot = spots.get(screenKey());
  return spot?.list === list ? spot.index : undefined;
}

function rememberedNode(): { focusKey: string; node: HTMLElement } | undefined {
  const spot = spots.get(screenKey());
  if (!spot || !doesFocusableExist(spot.focusKey)) return undefined;
  const node = document.querySelector<HTMLElement>(`[${FOCUS_KEY_ATTR}="${CSS.escape(spot.focusKey)}"]`);
  return node ? { focusKey: spot.focusKey, node } : undefined;
}

/**
 * Focuses the card remembered for the current screen, or the screen's default.
 * The card is scrolled into place first, instantly: `setFocus` would otherwise
 * smooth-scroll the whole way down from the top of a freshly mounted list.
 */
export function focusScreen(): void {
  const remembered = rememberedNode();
  if (remembered) {
    revealInstantly(remembered.node);
    setFocus(remembered.focusKey);
    return;
  }
  setFocus(doesFocusableExist('SCREEN') ? 'SCREEN' : 'NAV');
}

/** Scrolls the remembered card into view while focus stays in the tab rail. */
export function revealRemembered(): void {
  const remembered = rememberedNode();
  if (remembered) revealInstantly(remembered.node);
}

/** Asks the next screen to take focus on arrival, even though a tab holds it now. */
export function requestScreenFocus(): void {
  screenFocusRequested = true;
}

export function takeScreenFocusRequest(): boolean {
  const requested = screenFocusRequested;
  screenFocusRequested = false;
  return requested;
}
