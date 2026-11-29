import { useFocusable } from '../platform/focus';
import { memo, useState } from 'react';
import { cardPosterUrl } from '../metadata/tmdb';
import type { LibraryCard } from '../types';
import { scrollIntoView } from './ui';

interface PosterProps {
  card: LibraryCard;
  onPress: (card: LibraryCard) => void;
  onFocus?: (card: LibraryCard) => void;
  /** Renders a 16:9 thumbnail instead of a 2:3 poster. */
  wide?: boolean;
  focusKey?: string;
}

/**
 * Memoised: the grid and the shelves re-render whenever their window of mounted
 * cards moves, and re-rendering hundreds of untouched posters along the way is
 * what makes scrolling stutter on a large library.
 */
export const Poster = memo(function Poster({ card, onPress, onFocus, wide, focusKey }: PosterProps) {
  const [broken, setBroken] = useState(false);

  const { ref, focused } = useFocusable({
    focusKey,
    onEnterPress: () => onPress(card),
    onFocus: ({ node }) => {
      scrollIntoView(node as HTMLElement);
      onFocus?.(card);
    },
  });

  const showImage = card.posterUrl && !broken;

  return (
    <div
      ref={ref as never}
      className={['poster', wide ? 'poster--wide' : '', focused ? 'poster--focused' : ''].filter(Boolean).join(' ')}
      onClick={() => onPress(card)}
    >
      <div className="poster__frame">
        {showImage ? (
          <img
            className="poster__img"
            // Wide cards stretch past w342, so they keep the stored size.
            src={wide ? card.posterUrl : cardPosterUrl(card.posterUrl)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
          />
        ) : (
          <div className="poster__fallback">
            <span style={{ fontSize: 34, opacity: 0.4 }}>{card.type === 'series' ? '📺' : '🎬'}</span>
            <span className="poster__fallback-title">{card.title}</span>
          </div>
        )}

        {card.badge && <span className="poster__badge">{card.badge}</span>}
        {!!card.unwatched && <span className="poster__pill">{card.unwatched}</span>}
        {card.progressPct !== undefined && (
          <div className="poster__progress">
            <i style={{ width: `${card.progressPct}%` }} />
          </div>
        )}
      </div>

      <div className="poster__meta">
        <div className="poster__title">{card.title}</div>
        {card.subtitle && <div className="poster__sub">{card.subtitle}</div>}
      </div>
    </div>
  );
});
