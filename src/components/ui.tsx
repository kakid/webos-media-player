import type { UseFocusableConfig } from '@noriginmedia/norigin-spatial-navigation';
import { useFocusable } from '../platform/focus';
import { closeKeyboard, isEditing, openKeyboard, releaseKeyboard } from '../platform/keyboard';
import { isPointerActive } from '../platform/pointer';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

type FocusOpts = Pick<UseFocusableConfig, 'focusKey' | 'focusable' | 'onArrowPress'> & {
  autoFocus?: boolean;
};

const SCROLLABLE = /(auto|scroll)/;

function scrollParents(element: HTMLElement): HTMLElement[] {
  const parents: HTMLElement[] = [];
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (SCROLLABLE.test(style.overflowY) || SCROLLABLE.test(style.overflowX)) parents.push(node);
  }
  return parents;
}

/**
 * `block: 'nearest'` parks an item flush against the edge of its scrollport,
 * so arrowing back up to the first row leaves the page heading and the filter
 * bar scrolled out of sight. Whenever the item fits inside a scrollport that is
 * parked at its start, that is the position we want instead.
 *
 * Vertical only: items are centred inline, which already settles at the start
 * near the head of a row. Snapping to the start there as well would undo the
 * centring of the previous card and make a shelf lurch back, then forward
 * again, as focus walks right off its first screenful.
 *
 * For the same reason, arrowing up into a shelf would leave its title above the
 * card out of sight, so when a `head` is given its top is brought into view
 * too. Done here rather than with `scroll-margin`, which the TV's Chromium does
 * not apply to `scrollIntoView`.
 *
 * Returns the corrections to apply once the browser has taken its own scroll
 * decision; measuring first means the in-flight smooth scroll cannot skew the
 * numbers we compare.
 */
function startCorrections(element: HTMLElement, head?: HTMLElement | null): Array<() => void> {
  const rect = element.getBoundingClientRect();
  const headRect = head?.getBoundingClientRect();

  return scrollParents(element).flatMap((parent) => {
    const box = parent.getBoundingClientRect();
    const { scrollTop, scrollLeft } = parent;
    let top: number | undefined;
    if (scrollTop > 0 && rect.bottom - box.top + scrollTop <= parent.clientHeight) {
      top = 0;
    } else if (headRect && head && parent.contains(head) && SCROLLABLE.test(getComputedStyle(parent).overflowY)) {
      const headTop = headRect.top - box.top - parent.clientTop + scrollTop - HEAD_ROOM;
      if (headTop < scrollTop - 1) top = Math.max(0, headTop);
    }
    if (top === undefined) return [];
    // Each scrollport here overflows on one axis only, so pinning the other
    // axis to its current value cannot fight a scroll that is under way.
    const target = top;
    return [() => parent.scrollTo({ top: target, left: scrollLeft, behavior: 'smooth' })];
  });
}

/** Space kept above a `head` brought into view by `startCorrections`. */
const HEAD_ROOM = 24;

/**
 * Scrolls the focused element into view inside its scroll container. `head`
 * is an enclosing element whose top should come into view with it, such as
 * the shelf that carries a title above its cards.
 */
export function scrollIntoView(
  element: HTMLElement | null,
  block: ScrollLogicalPosition = 'nearest',
  head?: HTMLElement | null,
): void {
  if (!element) return;
  // Centring under the pointer would slide a different item beneath it and
  // bounce focus around, so hovering only scrolls when it has to.
  if (isPointerActive()) {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }
  const corrections = startCorrections(element, head);
  element.scrollIntoView({ behavior: 'smooth', block, inline: 'center' });
  corrections.forEach((apply) => apply());
}

/** Centres an element in its scroll containers at once, as when a screen comes back. */
export function revealInstantly(element: HTMLElement): void {
  element.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
  // As in `startCorrections`: a card that fits with its scrollport at the start
  // keeps the heading and the filter bar in sight instead of being centred.
  // Inline stays centred, so the shelf sits where arrowing to the card left it.
  for (const parent of scrollParents(element)) {
    const rect = element.getBoundingClientRect();
    const box = parent.getBoundingClientRect();
    const toTop = rect.bottom - box.top + parent.scrollTop <= parent.clientHeight;
    if (toTop) parent.scrollTo({ top: 0, left: parent.scrollLeft, behavior: 'instant' });
  }
}

interface ButtonProps extends FocusOpts {
  children: ReactNode;
  onPress: () => void;
  variant?: 'default' | 'primary' | 'danger';
  block?: boolean;
  disabled?: boolean;
  style?: CSSProperties;
}

export function Button({ children, onPress, variant = 'default', block, disabled, style, ...focus }: ButtonProps) {
  const { ref, focused } = useFocusable({
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
    ...focus,
    focusable: disabled ? false : focus.focusable,
  });

  return (
    <button
      ref={ref as never}
      style={style}
      disabled={disabled}
      className={[
        'btn',
        variant !== 'default' ? `btn--${variant}` : '',
        block ? 'btn--block' : '',
        disabled ? 'btn--disabled' : '',
        focused ? 'btn--focused' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={onPress}
    >
      {children}
    </button>
  );
}

interface ChipProps extends FocusOpts {
  label: ReactNode;
  active?: boolean;
  onPress: () => void;
}

export function Chip({ label, active, onPress, ...focus }: ChipProps) {
  const { ref, focused } = useFocusable({
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
    ...focus,
  });

  return (
    <button
      ref={ref as never}
      className={['chip', active ? 'chip--active' : '', focused ? 'chip--focused' : ''].filter(Boolean).join(' ')}
      onClick={onPress}
    >
      {label}
    </button>
  );
}

interface OptionProps extends FocusOpts {
  label: ReactNode;
  detail?: ReactNode;
  active?: boolean;
  onPress: () => void;
}

export function Option({ label, detail, active, onPress, ...focus }: OptionProps) {
  const { ref, focused } = useFocusable({
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
    ...focus,
  });

  return (
    <div
      ref={ref as never}
      role="button"
      className={['option', active ? 'option--active' : '', focused ? 'option--focused' : ''].filter(Boolean).join(' ')}
      onClick={onPress}
    >
      <span>{label}</span>
      {detail !== undefined && <span style={{ color: 'var(--text-faint)' }}>{detail}</span>}
    </div>
  );
}

interface ToggleProps extends FocusOpts {
  label: ReactNode;
  hint?: ReactNode;
  value: boolean;
  onChange: (value: boolean) => void;
}

export function Toggle({ label, hint, value, onChange, ...focus }: ToggleProps) {
  const { ref, focused } = useFocusable({
    onEnterPress: () => onChange(!value),
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
    ...focus,
  });

  return (
    <div
      ref={ref as never}
      role="switch"
      aria-checked={value}
      className={['toggle', focused ? 'toggle--focused' : ''].filter(Boolean).join(' ')}
      onClick={() => onChange(!value)}
    >
      <span className="toggle__text">
        <span className="toggle__label">{label}</span>
        {hint !== undefined && <span className="toggle__hint">{hint}</span>}
      </span>
      <span className={['switch', value ? 'switch--on' : ''].filter(Boolean).join(' ')}>
        <i />
      </span>
    </div>
  );
}

interface FieldProps extends FocusOpts {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'password' | 'url' | 'number';
  placeholder?: string;
  hint?: ReactNode;
}

/**
 * On webOS, DOM focus on an `<input>` summons the on-screen keyboard, so the
 * field navigates as a button: spatial focus lands on the wrapper, and only
 * pressing OK (or clicking it) hands DOM focus to the input. `platform/keyboard`
 * then owns the session until the keyboard is dismissed.
 */
export function Field({ label, value, onChange, type = 'text', placeholder, hint, ...focus }: FieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [typing, setTyping] = useState(false);

  const { ref, focused } = useFocusable({
    onEnterPress: () => openKeyboard(inputRef.current),
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
    ...focus,
  });

  // A field can be unmounted while it is being edited (a dialog closing, a
  // route change); leaving the session open would keep navigation paused.
  useEffect(() => {
    const input = inputRef.current;
    return () => {
      if (isEditing(input)) closeKeyboard({ restoreFocus: false });
    };
  }, []);

  return (
    <div
      ref={ref as never}
      // Focusable so spatial navigation parks DOM focus here rather than on the
      // input, which would raise the keyboard by itself.
      tabIndex={-1}
      className="field"
      onClick={() => openKeyboard(inputRef.current)}
    >
      <span className="field__label">{label}</span>
      <input
        ref={inputRef}
        tabIndex={-1}
        aria-label={label}
        className={['field__input', focused ? 'field__input--focused' : '', typing ? 'field__input--typing' : '']
          .filter(Boolean)
          .join(' ')}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          setTyping(true);
          // Clicking straight into the input opens the keyboard without going
          // through onEnterPress, so adopt the session here too.
          openKeyboard(inputRef.current);
        }}
        onBlur={() => {
          setTyping(false);
          releaseKeyboard(inputRef.current);
        }}
      />
      {hint !== undefined && <span className="field__hint">{hint}</span>}
    </div>
  );
}

export function Spinner() {
  return <div className="spinner" aria-label="Loading" />;
}

export function Toast({ children }: { children: ReactNode }) {
  return <div className="toast">{children}</div>;
}
