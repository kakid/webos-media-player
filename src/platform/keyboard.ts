/**
 * webOS virtual keyboard.
 *
 * The TV raises the on-screen keyboard as soon as an `<input>` takes DOM focus,
 * and LG documents that this cannot be disabled programmatically. With
 * `shouldFocusDOMNode` on, spatial navigation focuses the DOM node it lands on,
 * so simply arrowing past a text field used to pop the keyboard up over the
 * bottom third of the screen — and the only way out was to walk down to the
 * last keyboard row and press Down again.
 *
 * Fields therefore navigate as buttons (see `Field` in `components/ui`) and
 * only hand DOM focus to their input when the user presses OK, the same
 * activation model LG's own Enact `Input` uses. This module owns that editing
 * session: it keeps the keyboard's keys away from the rest of the app, closes
 * the keyboard on Back/Enter, and hands focus back to the field afterwards.
 */

import { getCurrentFocusKey, pause, resume, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { RemoteKey } from './keys';

/** Keys that end the editing session instead of reaching the app behind it. */
const CLOSE_KEYS: number[] = [RemoteKey.Enter, RemoteKey.Back, RemoteKey.Escape];

const ARROW_KEYS: number[] = [RemoteKey.Left, RemoteKey.Up, RemoteKey.Right, RemoteKey.Down];

/**
 * The keyboard's voice button hides the keyboard for a moment before the voice
 * UI comes up, and LG warns that unfocusing the input in that window breaks
 * voice input. A reported hide is therefore only acted on once it sticks.
 */
const HIDE_GRACE_MS = 1500;

let editing: HTMLInputElement | null = null;
let returnFocusKey = '';
let hideTimer = 0;
let openTimer = 0;
let openPending = false;

/** True while an input holds the keyboard. */
export const isKeyboardOpen = (): boolean => editing !== null;

/** True while `field` is the input the keyboard is attached to. */
export const isEditing = (field: HTMLInputElement | null): boolean => field !== null && field === editing;

/** True when `target` sits inside the field that currently owns the keyboard. */
export function isKeyboardTarget(target: EventTarget | null): boolean {
  if (!editing || !(target instanceof Node)) return false;
  return (editing.parentElement ?? editing).contains(target);
}

/**
 * Starts an editing session: DOM focus on the input is what makes webOS show
 * the keyboard.
 */
export function openKeyboard(field: HTMLInputElement | null): void {
  if (!field || field === editing) return;
  window.clearTimeout(hideTimer);
  hideTimer = 0;
  editing = field;
  returnFocusKey = getCurrentFocusKey() ?? '';
  // Arrows now belong to the keyboard, and its Enter key must not reach the
  // field underneath and re-open what it just closed.
  pause();

  // A pointer click drives spatial focus too, and norigin puts DOM focus on the
  // field wrapper once that settles; take the input's focus after it.
  openPending = true;
  window.clearTimeout(openTimer);
  openTimer = window.setTimeout(() => {
    openPending = false;
    if (editing !== field) return;
    field.focus();
    const end = field.value.length;
    try {
      field.setSelectionRange(end, end);
    } catch {
      /* Not supported for number/url inputs. */
    }
  });
}

/**
 * Ends the session. Blurring the input is the only way to dismiss the webOS
 * keyboard; focus returns to the field unless the caller is about to place it
 * somewhere else itself.
 */
export function closeKeyboard({ restoreFocus = true }: { restoreFocus?: boolean } = {}): void {
  if (!editing) return;
  const field = editing;
  const focusKey = returnFocusKey;
  editing = null;
  returnFocusKey = '';
  openPending = false;
  window.clearTimeout(hideTimer);
  window.clearTimeout(openTimer);
  hideTimer = 0;
  field.blur();
  resume();
  if (restoreFocus && focusKey) void setFocus(focusKey);
}

/**
 * The input lost DOM focus, so the keyboard went with it. Ignored while an open
 * is still pending, since that blur is the field wrapper taking focus first.
 */
export function releaseKeyboard(field: HTMLInputElement | null): void {
  if (openPending || !isEditing(field)) return;
  closeKeyboard({ restoreFocus: false });
}

function onKeyDown(event: KeyboardEvent): void {
  if (!editing) return;
  const closes = CLOSE_KEYS.includes(event.keyCode);

  // The keyboard is already gone (the voice UI would have kept the keys to
  // itself), so this press belongs to the app again.
  if (hideTimer) {
    if (closes || ARROW_KEYS.includes(event.keyCode)) {
      // Let the key run its normal course: Back leaves the screen, an arrow
      // moves on, Enter re-opens the keyboard on the field.
      closeKeyboard({ restoreFocus: false });
    } else {
      // A USB keyboard hides the virtual one; typing on it keeps the field.
      window.clearTimeout(hideTimer);
      hideTimer = 0;
    }
    return;
  }

  if (!closes) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  closeKeyboard();
}

function onKeyboardStateChange(event: Event): void {
  if (!editing) return;
  window.clearTimeout(hideTimer);
  hideTimer = 0;
  const visible = (event as CustomEvent<{ visibility?: boolean }>).detail?.visibility;
  if (visible) return;
  // Dismissed from the keyboard itself (its close key, or Down past the last
  // row). webOS leaves DOM focus on the input, which would raise the keyboard
  // again on the next click, so drop it once the hide has stuck.
  hideTimer = window.setTimeout(() => {
    hideTimer = 0;
    closeKeyboard();
  }, HIDE_GRACE_MS);
}

export function initVirtualKeyboard(): void {
  // Capture phase: neither spatial navigation nor the screens' Back handlers
  // should see the keys that belong to the keyboard.
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('keyboardStateChange', onKeyboardStateChange, false);
}
