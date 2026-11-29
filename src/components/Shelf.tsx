import { FocusContext } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { memo, useCallback, useMemo } from 'react';
import type { LibraryCard } from '../types';
import { Poster } from './Poster';
import { px, useVirtualWindow } from './virtual';
import { recallIndex, rememberFocus } from './focusMemory';

/** Rows kept mounted above and below the visible part of the grid. */
const GRID_OVERSCAN = 2;
/** Cards kept mounted on either side of the visible part of a shelf. */
const SHELF_OVERSCAN = 4;
/** Cards rendered before the first measurement — enough to cover any TV. */
const SEED = 24;

/**
 * Cards are identified by type as well as id: a movie and a series can share a
 * TMDB id, and the search screen puts both in the same list.
 */
const cardKey = (card: LibraryCard): string => `${card.type}:${card.id}`;

/**
 * Lists keep the same focus key across mounts, so a card's key does too and
 * the screen can put focus back on it after Back.
 */
export const shelfFocusKey = (title: string): string => `SHELF:${title}`;
export const GRID_FOCUS_KEY = 'GRID';

interface ShelfProps {
  title: string;
  cards: LibraryCard[];
  onSelect: (card: LibraryCard) => void;
  onCardFocus?: (card: LibraryCard) => void;
  wide?: boolean;
}

/**
 * Memoised: Home re-renders on every focus move to update its hero, and each
 * shelf that re-rendered would re-measure its layout on that arrow press.
 */
export const Shelf = memo(function Shelf(props: ShelfProps) {
  // Returning null after useFocusable would register a focusable with no node,
  // which breaks navigation, so bail out before the hook runs.
  if (props.cards.length === 0) return null;
  return <ShelfTrack {...props} />;
});

function ShelfTrack({ title, cards, onSelect, onCardFocus, wide }: ShelfProps) {
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: shelfFocusKey(title),
    trackChildren: true,
    saveLastFocusedChild: true,
  });

  const [range, noteFocus] = useVirtualWindow(ref, {
    axis: 'x',
    items: cards,
    seed: SEED,
    overscan: SHELF_OVERSCAN,
    initialIndex: recallIndex(focusKey),
    // The track is its own scrollport, so its scroll offset is the read we need.
    measure: (track, port) => {
      const card = track.querySelector<HTMLElement>('.poster');
      if (!card) return null;
      const style = getComputedStyle(track);
      return {
        offset: port.scrollLeft - px(style.paddingLeft),
        viewport: port.clientWidth,
        cardSize: card.offsetWidth,
        gap: px(style.columnGap),
        perUnit: 1,
      };
    },
  });

  const handleFocus = useCardFocus(focusKey, cards, noteFocus, onCardFocus);

  return (
    <FocusContext.Provider value={focusKey}>
      <section className={wide ? 'shelf shelf--wide' : 'shelf'}>
        <header className="shelf__head">
          <h2 className="shelf__title">{title}</h2>
          <span className="shelf__count">{cards.length}</span>
        </header>
        <div className="shelf__track" ref={ref}>
          {range.lead > 0 && <span className="track__spacer" style={{ width: range.lead }} />}
          {cards.slice(range.start, range.end).map((card) => (
            <Poster
              key={cardKey(card)}
              // Cards come and go with the window, so the focus key has to
              // survive a remount for `saveLastFocusedChild` to find them again.
              focusKey={`${focusKey}:${cardKey(card)}`}
              card={card}
              wide={wide}
              onPress={onSelect}
              onFocus={handleFocus}
            />
          ))}
          {range.tail > 0 && <span className="track__spacer" style={{ width: range.tail }} />}
        </div>
      </section>
    </FocusContext.Provider>
  );
}

interface GridProps {
  cards: LibraryCard[];
  onSelect: (card: LibraryCard) => void;
  onCardFocus?: (card: LibraryCard) => void;
}

/**
 * Renders the rows around the scroll position only: a 4000-file library would
 * otherwise mount 4000 focusable nodes and make the TV crawl.
 */
export function Grid({ cards, onSelect, onCardFocus }: GridProps) {
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: GRID_FOCUS_KEY,
    trackChildren: true,
    saveLastFocusedChild: true,
  });

  const [range, noteFocus] = useVirtualWindow(ref, {
    axis: 'y',
    items: cards,
    seed: SEED,
    overscan: GRID_OVERSCAN,
    initialIndex: recallIndex(focusKey),
    measure: (grid, port) => {
      const card = grid.querySelector<HTMLElement>('.poster');
      if (!card) return null;
      const style = getComputedStyle(grid);
      const columnGap = px(style.columnGap);
      const inner = grid.clientWidth - px(style.paddingLeft) - px(style.paddingRight);
      // Derived from the measured card rather than `grid-template-columns`,
      // whose computed value is not a resolved track list on every engine.
      const columns = Math.max(1, Math.floor((inner + columnGap) / (card.offsetWidth + columnGap)));
      // The grid's own box never moves: the spacers live inside it.
      const contentTop = grid.getBoundingClientRect().top + grid.clientTop + px(style.paddingTop);
      return {
        offset: port.getBoundingClientRect().top + port.clientTop - contentTop,
        viewport: port.clientHeight,
        cardSize: card.offsetHeight,
        gap: px(style.rowGap),
        perUnit: columns,
      };
    },
  });

  const handleFocus = useCardFocus(focusKey, cards, noteFocus, onCardFocus);

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="grid" ref={ref}>
        {range.lead > 0 && <div className="grid__spacer" style={{ height: range.lead }} />}
        {cards.slice(range.start, range.end).map((card) => (
          <Poster
            key={cardKey(card)}
            focusKey={`${focusKey}:${cardKey(card)}`}
            card={card}
            onPress={onSelect}
            onFocus={handleFocus}
          />
        ))}
        {range.tail > 0 && <div className="grid__spacer" style={{ height: range.tail }} />}
      </div>
    </FocusContext.Provider>
  );
}

/**
 * One focus handler shared by every card, so `Poster` stays memoised and a
 * change of window does not re-render the cards that stayed put.
 */
function useCardFocus(
  listKey: string,
  cards: LibraryCard[],
  noteFocus: (index: number) => void,
  onCardFocus?: (card: LibraryCard) => void,
) {
  const indexOf = useMemo(() => {
    const map = new Map<string, number>();
    cards.forEach((card, index) => map.set(cardKey(card), index));
    return map;
  }, [cards]);

  return useCallback(
    (card: LibraryCard) => {
      const index = indexOf.get(cardKey(card)) ?? 0;
      noteFocus(index);
      rememberFocus(`${listKey}:${cardKey(card)}`, { key: listKey, index });
      onCardFocus?.(card);
    },
    [listKey, indexOf, noteFocus, onCardFocus],
  );
}
