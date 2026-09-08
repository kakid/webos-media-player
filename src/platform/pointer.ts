/**
 * Magic Remote pointer support.
 *
 * A webOS TV can raise a mouse pointer at any moment (shake the remote), so the
 * UI has to accept both input styles at once: the arrow keys drive spatial
 * navigation, and the pointer moves the very same focus by hovering. Nodes
 * registered through `platform/focus` carry their focus key in a data
 * attribute, which is all the hover handler below needs.
 *
 * `document.body.dataset.input` mirrors the active style so CSS can hide the
 * cursor while the remote is being used.
 */

import { getCurrentFocusKey, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { closeKeyboard, isKeyboardOpen, isKeyboardTarget } from './keyboard';

export const FOCUS_KEY_ATTR = 'data-focus-key';

type InputMode = 'key' | 'pointer';

let mode: InputMode = 'key';
let lastPointerAt = 0;
let lastX = -1;
let lastY = -1;

/** True while the pointer, rather than the remote's arrows, is driving focus. */
export const isPointerActive = (): boolean => mode === 'pointer';

/** True right after a hover or click moved focus, used to soften auto-scroll. */
export const isPointerFocusFresh = (): boolean => Date.now() - lastPointerAt < 500;

function setMode(next: InputMode): void {
  if (mode === next) return;
  mode = next;
  document.body.dataset.input = next;
}

function focusUnderPointer(target: EventTarget | null): void {
  if (!(target instanceof Element)) return;
  const node = target.closest(`[${FOCUS_KEY_ATTR}]`);
  const focusKey = node instanceof HTMLElement ? node.dataset.focusKey : undefined;
  if (!focusKey || focusKey === getCurrentFocusKey()) return;
  lastPointerAt = Date.now();
  setFocus(focusKey);
}

export function initPointerInput(): void {
  document.body.dataset.input = mode;

  // Key events win: pressing an arrow parks the cursor until it moves again.
  window.addEventListener('keydown', () => setMode('key'), true);

  window.addEventListener(
    'mousemove',
    (event) => {
      // webOS repeats mousemove for a resting pointer; only real motion counts.
      if (event.clientX === lastX && event.clientY === lastY) return;
      lastX = event.clientX;
      lastY = event.clientY;
      setMode('pointer');
      // The on-screen keyboard owns the remote while it is up: a stray hover
      // must not pull DOM focus out of the field being typed into.
      if (isKeyboardOpen()) return;
      focusUnderPointer(event.target);
    },
    true,
  );

  // Clicking something that never got a hover (fresh mount under the cursor).
  window.addEventListener(
    'click',
    (event) => {
      setMode('pointer');
      // Clicking past the keyboard dismisses it; the click itself decides where
      // focus goes next.
      if (isKeyboardOpen() && !isKeyboardTarget(event.target)) closeKeyboard({ restoreFocus: false });
      focusUnderPointer(event.target);
    },
    true,
  );

  // webOS tells us when the pointer is shown or dismissed.
  document.addEventListener('cursorStateChange', (event) => {
    const visible = (event as CustomEvent<{ visibility?: boolean }>).detail?.visibility;
    setMode(visible ? 'pointer' : 'key');
  });
}
