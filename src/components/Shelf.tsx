import { FocusContext } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useEffect, useState } from 'react';
import type { LibraryCard } from '../types';
import { Poster } from './Poster';

interface ShelfProps {
  title: string;
  cards: LibraryCard[];
  onSelect: (card: LibraryCard) => void;
  onCardFocus?: (card: LibraryCard) => void;
  wide?: boolean;
}

export function Shelf(props: ShelfProps) {
  // Returning null after useFocusable would register a focusable with no node,
  // which breaks navigation, so bail out before the hook runs.
  if (props.cards.length === 0) return null;
  return <ShelfTrack {...props} />;
}

function ShelfTrack({ title, cards, onSelect, onCardFocus, wide }: ShelfProps) {
  const { ref, focusKey } = useFocusable({ trackChildren: true, saveLastFocusedChild: true });

  return (
    <FocusContext.Provider value={focusKey}>
      <section className="shelf">
        <header className="shelf__head">
          <h2 className="shelf__title">{title}</h2>
          <span className="shelf__count">{cards.length}</span>
        </header>
        <div className="shelf__track" ref={ref as never}>
          {cards.map((card) => (
            <Poster
              key={card.id}
              card={card}
              wide={wide}
              onPress={onSelect}
              onFocus={onCardFocus}
            />
          ))}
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

const PAGE = 80;

/**
 * Renders the grid in pages: a 4000-file library would otherwise mount 4000
 * focusable nodes and make the TV crawl.
 */
export function Grid({ cards, onSelect, onCardFocus }: GridProps) {
  const { ref, focusKey } = useFocusable({ trackChildren: true, saveLastFocusedChild: true });
  const [count, setCount] = useState(PAGE);

  useEffect(() => setCount(PAGE), [cards]);

  const visible = cards.slice(0, count);

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="grid" ref={ref as never}>
        {visible.map((card, index) => (
          <Poster
            key={card.id}
            card={card}
            onPress={onSelect}
            onFocus={(focusedCard) => {
              if (index >= count - 24) setCount((current) => Math.min(current + PAGE, cards.length));
              onCardFocus?.(focusedCard);
            }}
          />
        ))}
      </div>
    </FocusContext.Provider>
  );
}
