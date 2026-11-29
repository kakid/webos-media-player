/**
 * One owner for the Back key. Overlays (menus, editors, the player) push a
 * handler while they are open; the most recent one wins, and the app's
 * navigation fallback runs when none is open. This replaces per-screen
 * listeners that raced each other on capture order.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { RemoteKey } from './keys';
import { isKeyboardOpen } from './keyboard';

interface Entry {
  handle: () => void;
}

const stack: Entry[] = [];
let fallback: (() => void) | undefined;

function isTextEntry(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function isBackKey(event: Pick<KeyboardEvent, 'keyCode' | 'key' | 'target'>): boolean {
  if (event.keyCode === RemoteKey.Back || event.keyCode === RemoteKey.Escape || event.key === 'Escape') return true;
  // Backspace is a desktop stand-in for Back, except where it deletes a character.
  return event.key === 'Backspace' && !isKeyboardOpen() && !isTextEntry(event.target);
}

export type BackDestination = 'exit' | 'history' | '/';

/**
 * Where Back leads from a screen. Tabs replace each other in history, so a tab
 * has nothing behind it and steps back to Home; so does a screen the app was
 * launched straight into.
 */
export function backDestination(pathname: string, isFirstEntry: boolean, tabPaths: readonly string[]): BackDestination {
  if (pathname === '/') return 'exit';
  if (tabPaths.includes(pathname) || isFirstEntry) return '/';
  return 'history';
}

function onKeyDown(event: KeyboardEvent): void {
  if (!isBackKey(event)) return;
  const handle = stack[stack.length - 1]?.handle ?? fallback;
  if (!handle) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  handle();
}

let installed = false;

/** Call after `initVirtualKeyboard`, so the keyboard keeps Back while it is open. */
export function initBackKey(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('keydown', onKeyDown, true);
}

/** Registers what Back does when nothing else claims it. Returns an unregister function. */
export function setBackFallback(handler: () => void): () => void {
  fallback = handler;
  return () => {
    if (fallback === handler) fallback = undefined;
  };
}

/** Claims Back while `active`; the latest handler is always called, without re-stacking. */
export function useBackHandler(handler: () => void, active = true): void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });

  useEffect(() => {
    if (!active) return;
    const entry: Entry = { handle: () => latest.current() };
    stack.push(entry);
    return () => {
      const index = stack.indexOf(entry);
      if (index >= 0) stack.splice(index, 1);
    };
  }, [active]);
}
