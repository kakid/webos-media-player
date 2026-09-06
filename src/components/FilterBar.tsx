/**
 * Library filter bar.
 *
 * The old design stacked four rows of identical-looking chips, so nothing told
 * you whether a row was a sort, a view mode or a filter, and a long genre list
 * pushed the posters off the screen. Everything now lives in one row of
 * labelled dropdowns ("Sort · A–Z"), with filters visually separated from view
 * controls and a Clear button that only shows when something is filtered.
 */

import { FocusContext, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { useEffect, useState } from 'react';
import { scrollIntoView } from './ui';
import { RemoteKey } from '../platform/keys';
import type { Facets } from '../library/grouping';
import type { GroupBy, LibraryFilter, SortKey } from '../types';

export interface FilterOption {
  value: string;
  label: string;
  /** Shown on the trigger when the full label is too long for the bar. */
  short?: string;
}

const Caret = () => (
  <svg className="fctl__caret" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const Check = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M5 13l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function MenuItem({
  focusKey,
  label,
  checked,
  onPress,
}: {
  focusKey: string;
  label: string;
  checked: boolean;
  onPress: () => void;
}) {
  const { ref, focused } = useFocusable({
    focusKey,
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  return (
    <div
      ref={ref as never}
      role="menuitemradio"
      aria-checked={checked}
      className={['menu__item', checked ? 'menu__item--checked' : '', focused ? 'menu__item--focused' : '']
        .filter(Boolean)
        .join(' ')}
      onClick={onPress}
    >
      <span className="menu__check">{checked && <Check />}</span>
      {label}
    </div>
  );
}

function Menu({
  menuKey,
  options,
  value,
  onPick,
  onClose,
}: {
  menuKey: string;
  options: FilterOption[];
  value: string;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const selected = Math.max(0, options.findIndex((option) => option.value === value));

  // isFocusBoundary traps the remote inside the popover; without it, Down from
  // the last option would land on a poster behind the menu.
  const { ref, focusKey } = useFocusable({
    focusKey: menuKey,
    trackChildren: true,
    isFocusBoundary: true,
    preferredChildFocusKey: `${menuKey}:${selected}`,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setFocus(menuKey), 0);
    return () => window.clearTimeout(timer);
  }, [menuKey]);

  // Back must close the popover, not leave the screen, so intercept in the
  // capture phase before App's global Back handler sees it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const isBack = event.keyCode === RemoteKey.Back || event.key === 'Backspace' || event.key === 'Escape';
      if (!isBack) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <FocusContext.Provider value={focusKey}>
      <div className="menu" role="menu" ref={ref as never}>
        {options.map((option, index) => (
          <MenuItem
            key={option.value}
            focusKey={`${menuKey}:${index}`}
            label={option.label}
            checked={option.value === value}
            onPress={() => onPick(option.value)}
          />
        ))}
      </div>
    </FocusContext.Provider>
  );
}

interface SelectProps {
  id: string;
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  /** Marks the control as narrowing the results (drawn with an accent dot). */
  filtering?: boolean;
}

export function Select({ id, label, value, options, onChange, filtering }: SelectProps) {
  const [open, setOpen] = useState(false);
  const buttonKey = `FILTER:${id}`;
  const menuKey = `FILTERMENU:${id}`;
  const current = options.find((option) => option.value === value) ?? options[0];

  const { ref, focused } = useFocusable({
    focusKey: buttonKey,
    onEnterPress: () => setOpen(true),
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  const close = () => {
    setOpen(false);
    window.setTimeout(() => setFocus(buttonKey), 0);
  };

  return (
    <div className="fctl-wrap">
      <button
        ref={ref as never}
        aria-haspopup="menu"
        aria-expanded={open}
        className={['fctl', 'select', filtering ? 'fctl--on' : '', focused ? 'fctl--focused' : '', open ? 'select--open' : '']
          .filter(Boolean)
          .join(' ')}
        onClick={() => setOpen(true)}
      >
        <span className="fctl__label">{label}</span>
        {filtering && <i className="fctl__dot" />}
        <span className="fctl__value">{current?.short ?? current?.label}</span>
        <Caret />
      </button>

      {open && (
        <Menu
          menuKey={menuKey}
          options={options}
          value={value}
          onPick={(next) => {
            onChange(next);
            close();
          }}
          onClose={close}
        />
      )}
    </div>
  );
}

function CheckChip({
  id,
  label,
  checked,
  onToggle,
}: {
  id: string;
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const { ref, focused } = useFocusable({
    focusKey: `FILTER:${id}`,
    onEnterPress: onToggle,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  return (
    <button
      ref={ref as never}
      role="switch"
      aria-checked={checked}
      className={['fctl', 'checkchip', checked ? 'fctl--on' : '', focused ? 'fctl--focused' : '']
        .filter(Boolean)
        .join(' ')}
      onClick={onToggle}
    >
      <span className="checkchip__box">{checked && <Check />}</span>
      {label}
    </button>
  );
}

function ClearButton({ onPress }: { onPress: () => void }) {
  const { ref, focused } = useFocusable({
    focusKey: 'FILTER:clear',
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
  });

  return (
    <button
      ref={ref as never}
      className={['fctl', 'clearbtn', focused ? 'fctl--focused' : ''].filter(Boolean).join(' ')}
      onClick={onPress}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      Clear filters
    </button>
  );
}

const SORT_OPTIONS: FilterOption[] = [
  { value: 'title', label: 'A–Z' },
  { value: 'released', label: 'Release date' },
  { value: 'rating', label: 'Top rated' },
  { value: 'added', label: 'Recently added' },
];

const GROUP_OPTIONS: FilterOption[] = [
  { value: 'none', label: 'None' },
  { value: 'genre', label: 'Genre' },
  { value: 'year', label: 'Year' },
  { value: 'decade', label: 'Decade' },
];

/** 2160p means nothing to most people; 4K does. */
export function resolutionLabel(resolution: string): string {
  if (resolution === '2160p') return '4K';
  if (resolution === '1080p') return 'Full HD';
  if (resolution === '720p') return 'HD';
  return 'SD';
}

interface FilterBarProps {
  scope: 'movies' | 'series' | 'videos';
  facets: Facets;
  sort: SortKey;
  onSortChange: (sort: SortKey) => void;
  group: GroupBy;
  onGroupChange: (group: GroupBy) => void;
  filter: LibraryFilter;
  onFilterChange: (filter: LibraryFilter) => void;
}

export function LibraryFilterBar({
  scope,
  facets,
  sort,
  onSortChange,
  group,
  onGroupChange,
  filter,
  onFilterChange,
}: FilterBarProps) {
  const catalogued = scope !== 'videos';
  const patch = (change: Partial<LibraryFilter>) => onFilterChange({ ...filter, ...change });

  const showGenre = catalogued && facets.genres.length > 1;
  const showDecade = catalogued && facets.decades.length > 1;
  const showQuality = facets.resolutions.length > 1;

  return (
    <div className="filterbar">
      <Select
        id="sort"
        label="Sort"
        value={sort}
        options={SORT_OPTIONS}
        onChange={(value) => onSortChange(value as SortKey)}
      />

      {catalogued && (
        <Select
          id="group"
          label="Group by"
          value={group}
          options={GROUP_OPTIONS}
          onChange={(value) => onGroupChange(value as GroupBy)}
        />
      )}

      {(showGenre || showDecade || showQuality) && <span className="filterbar__sep" aria-hidden="true" />}

      {showGenre && (
        <Select
          id="genre"
          label="Genre"
          value={filter.genre ?? ''}
          filtering={!!filter.genre}
          options={[
            { value: '', label: 'All genres' },
            ...facets.genres.map((genre) => ({ value: genre, label: genre })),
          ]}
          onChange={(value) => patch({ genre: value || undefined })}
        />
      )}

      {showDecade && (
        <Select
          id="decade"
          label="Decade"
          value={filter.decade === undefined ? '' : String(filter.decade)}
          filtering={filter.decade !== undefined}
          options={[
            { value: '', label: 'Any decade' },
            ...facets.decades.map((decade) => ({ value: String(decade), label: `${decade}s` })),
          ]}
          onChange={(value) => patch({ decade: value ? Number(value) : undefined })}
        />
      )}

      {showQuality && (
        <Select
          id="quality"
          label="Quality"
          value={filter.resolution ?? ''}
          filtering={!!filter.resolution}
          options={[
            { value: '', label: 'Any quality' },
            ...facets.resolutions.map((resolution) => ({
              value: resolution,
              label: `${resolutionLabel(resolution)} · ${resolution}`,
              short: resolutionLabel(resolution),
            })),
          ]}
          onChange={(value) => patch({ resolution: value || undefined })}
        />
      )}

      <CheckChip
        id="unwatched"
        label="Unwatched only"
        checked={!!filter.unwatchedOnly}
        onToggle={() => patch({ unwatchedOnly: filter.unwatchedOnly ? undefined : true })}
      />

      {activeFilterCount(filter) > 0 && <ClearButton onPress={() => onFilterChange({})} />}
    </div>
  );
}

export function activeFilterCount(filter: LibraryFilter): number {
  return [filter.genre, filter.decade, filter.resolution, filter.unwatchedOnly].filter(
    (value) => value !== undefined,
  ).length;
}

/** Human-readable list of what is currently narrowing the results. */
export function activeFilterLabels(filter: LibraryFilter): string[] {
  const labels: string[] = [];
  if (filter.genre) labels.push(filter.genre);
  if (filter.decade !== undefined) labels.push(`${filter.decade}s`);
  if (filter.resolution) labels.push(resolutionLabel(filter.resolution));
  if (filter.unwatchedOnly) labels.push('Unwatched');
  return labels;
}
