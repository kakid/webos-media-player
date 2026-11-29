import { afterEach, describe, expect, it, vi } from 'vitest';

let keyboardOpen = false;
vi.mock('./keyboard', () => ({ isKeyboardOpen: () => keyboardOpen }));

const { backDestination, isBackKey } = await import('./back');

const TABS = ['/movies', '/series', '/videos', '/search', '/settings'];

describe('backDestination', () => {
  it('exits from Home', () => {
    expect(backDestination('/', false, TABS)).toBe('exit');
  });

  it('returns Home from a tab, which has no history behind it', () => {
    expect(backDestination('/movies', false, TABS)).toBe('/');
  });

  it('returns Home from a screen the app was launched straight into', () => {
    expect(backDestination('/movie/42', true, TABS)).toBe('/');
  });

  it('steps back through history from a pushed screen', () => {
    expect(backDestination('/movie/42', false, TABS)).toBe('history');
  });
});

describe('isBackKey', () => {
  afterEach(() => {
    keyboardOpen = false;
    vi.unstubAllGlobals();
  });

  const press = (key: string, keyCode: number, target: EventTarget | null = null) => ({ key, keyCode, target });

  it('accepts the remote Back key and Escape', () => {
    expect(isBackKey(press('GoBack', 461))).toBe(true);
    expect(isBackKey(press('Escape', 27))).toBe(true);
  });

  it('treats Backspace as Back only when no text is being edited', () => {
    expect(isBackKey(press('Backspace', 8))).toBe(true);

    keyboardOpen = true;
    expect(isBackKey(press('Backspace', 8))).toBe(false);

    keyboardOpen = false;
    class FakeElement {
      tagName = 'INPUT';
      isContentEditable = false;
    }
    vi.stubGlobal('HTMLElement', FakeElement);
    expect(isBackKey(press('Backspace', 8, new FakeElement() as unknown as EventTarget))).toBe(false);
  });
});
