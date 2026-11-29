/**
 * Windowed rendering for the poster grid and the shelf tracks.
 *
 * Spatial navigation re-measures every focusable that shares a parent on each
 * remote key press, so mounting one card per title turns a 500-movie library
 * into 500 `getBoundingClientRect` calls per arrow — which is exactly the point
 * where scrolling starts to crawl on a TV. These hooks mount only the cards
 * around the scroll position and stand in for the rest with one spacer at each
 * end, so both the DOM and the focusable tree stay the same size whatever the
 * library holds.
 *
 * The spacers are sized so the track keeps the exact extent it would have had
 * with every card mounted: the scrollbar never jumps and the scroll position
 * survives a change of window.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';

export interface VirtualRange {
  /** Index of the first mounted card. */
  start: number;
  /** Index one past the last mounted card. */
  end: number;
  /** Extent in px of the spacer replacing the cards before `start`. */
  lead: number;
  /** Extent in px of the spacer replacing the cards after `end`. */
  tail: number;
}

export interface VirtualMetrics {
  /** Px of content that has scrolled past the start of the scrollport. */
  offset: number;
  /** Visible extent of the scrollport along the scroll axis. */
  viewport: number;
  /** Extent of one card along the axis, gap excluded. */
  cardSize: number;
  /** Gap between two adjacent cards along the axis. */
  gap: number;
  /** Cards laid out per unit: the column count for a grid, 1 for a track. */
  perUnit: number;
}

interface VirtualOptions<T> {
  axis: 'x' | 'y';
  /** The full list. Its identity doubles as the reset token for saved focus. */
  items: readonly T[];
  /** Cards to mount before the first measurement lands. */
  seed: number;
  /** Units to keep mounted beyond each edge of the scrollport. */
  overscan: number;
  /** Card to keep mounted from the start, as when focus is about to be restored onto it. */
  initialIndex?: number;
  measure: (track: HTMLElement, port: HTMLElement) => VirtualMetrics | null;
}

const SCROLLABLE = /(auto|scroll)/;

/**
 * Units the window may hold beyond the ones the scrollport itself needs, so a
 * focus that has run ahead of a smooth scroll still has somewhere to land.
 */
const LEAD = 24;

/** Nearest scrolling element on `axis`, starting with the element itself. */
function scrollportOf(element: HTMLElement, axis: 'x' | 'y'): HTMLElement | null {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (SCROLLABLE.test(axis === 'y' ? style.overflowY : style.overflowX)) return node;
  }
  return null;
}

export const px = (value: string): number => Number.parseFloat(value) || 0;

const sameRange = (a: VirtualRange, b: VirtualRange): boolean =>
  a.start === b.start && a.end === b.end && a.lead === b.lead && a.tail === b.tail;

function planRange(
  metrics: VirtualMetrics,
  count: number,
  overscan: number,
  focused: number,
): VirtualRange {
  const { offset, viewport, cardSize, gap, perUnit } = metrics;
  const stride = cardSize + gap;
  const units = Math.ceil(count / perUnit);

  const first = Math.min(Math.max(Math.floor(offset / stride) - overscan, 0), units - 1);
  const last = Math.min(Math.max(Math.ceil((offset + viewport) / stride) + overscan, first + 1), units);

  // Spatial navigation can only move onto a card that is already mounted, so
  // the focused unit needs its own overscan: a held arrow key walks faster than
  // the smooth scroll chasing it, and a window that reached no further than the
  // scroll had got would leave the next row missing and drop the press.
  const focusedUnit = Math.floor(Math.min(Math.max(focused, 0), count - 1) / perUnit);
  const focusLo = focusedUnit - overscan;
  const focusHi = focusedUnit + overscan + 1;

  let start = Math.min(first, focusLo);
  let end = Math.max(last, focusHi);

  // While the scroll catches up, the union of the two spans the ground between
  // them; the pointer can also drag the view clean away from the focused card.
  // Either way the window must not grow without bound, and the focus is the end
  // worth keeping — that is where the next key press has to land.
  const cap = last - first + LEAD;
  if (end - start > cap) {
    if (focusedUnit >= first) start = end - cap;
    else end = start + cap;
  }

  start = Math.min(Math.max(start, 0), Math.max(units - 1, 0));
  end = Math.min(Math.max(end, start + 1), units);

  return {
    start: start * perUnit,
    end: Math.min(count, end * perUnit),
    // A spacer sits in the flow like a card, so it carries one gap of its own.
    lead: start > 0 ? start * stride - gap : 0,
    tail: end < units ? (units - end) * stride - gap : 0,
  };
}

/**
 * Returns the slice of `items` to mount, plus a callback the caller fires when
 * one of its cards takes focus.
 */
export function useVirtualWindow<T>(
  trackRef: RefObject<HTMLElement | null>,
  { axis, items, seed, overscan, initialIndex = 0, measure }: VirtualOptions<T>,
): [VirtualRange, (index: number) => void] {
  const count = items.length;

  // Read through refs so a fresh `measure` closure on every render does not
  // resubscribe the scroll listener.
  const measureRef = useRef(measure);
  measureRef.current = measure;

  // Tagged with the list it belongs to: a new filter or sort order rewinds the
  // window to the top instead of holding it at the old card's row.
  const focusedRef = useRef<{ items: readonly T[]; index: number }>({ items, index: initialIndex });

  const seeded = useMemo<VirtualRange>(
    () => ({ start: 0, end: Math.min(seed, count), lead: 0, tail: 0 }),
    [seed, count],
  );
  const [range, setRange] = useState<VirtualRange>(seeded);

  const refresh = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;

    const port = count > 0 ? scrollportOf(track, axis) : null;
    const metrics = port ? measureRef.current(track, port) : null;
    const focused = focusedRef.current.items === items ? focusedRef.current.index : 0;

    const next =
      metrics && metrics.cardSize > 0 && metrics.perUnit > 0 && metrics.cardSize + metrics.gap > 0
        ? planRange(metrics, count, overscan, focused)
        : seeded;

    setRange((current) => (sameRange(current, next) ? current : next));
  }, [trackRef, axis, count, items, overscan, seeded]);

  // Card size, column count and the track's own position all move with the
  // poster-size setting, the filter bar and the screen size, so every commit
  // re-measures. `sameRange` keeps that from looping.
  useLayoutEffect(refresh);

  useEffect(() => {
    const track = trackRef.current;
    const port = track ? scrollportOf(track, axis) : null;
    if (!track || !port) return;

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        refresh();
      });
    };

    port.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(port);
    if (port !== track) observer.observe(track);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      port.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
    };
  }, [trackRef, axis, refresh]);

  const noteFocus = useCallback(
    (index: number) => {
      focusedRef.current = { items, index };
      refresh();
    },
    [items, refresh],
  );

  return [range, noteFocus];
}
