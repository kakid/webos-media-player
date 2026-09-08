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
 * Returns the corrections to apply once the browser has taken its own scroll
 * decision; measuring first means the in-flight smooth scroll cannot skew the
 * numbers we compare.
 */
function startCorrections(element: HTMLElement): Array<() => void> {
  const rect = element.getBoundingClientRect();

  return scrollParents(element).flatMap((parent) => {
    const box = parent.getBoundingClientRect();
    const { scrollTop, scrollLeft } = parent;
    const toTop = scrollTop > 0 && rect.bottom - box.top + scrollTop <= parent.clientHeight;
    const toLeft = scrollLeft > 0 && rect.right - box.left + scrollLeft <= parent.clientWidth;
    if (!toTop && !toLeft) return [];
    // Each scrollport here overflows on one axis only, so pinning the other
    // axis to its (unscrolled) value cannot fight a scroll that is under way.
    return [
      () => parent.scrollTo({ top: toTop ? 0 : scrollTop, left: toLeft ? 0 : scrollLeft, behavior: 'smooth' }),
    ];
  });
}

/** Scrolls the focused element into view inside its scroll container. */
export function scrollIntoView(element: HTMLElement | null, block: ScrollLogicalPosition = 'nearest'): void {
  if (!element) return;
  // Centring under the pointer would slide a different item beneath it and
  // bounce focus around, so hovering only scrolls when it has to.
  if (isPointerActive()) {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return;
  }
  const corrections = startCorrections(element);
  element.scrollIntoView({ behavior: 'smooth', block, inline: 'center' });
  corrections.forEach((apply) => apply());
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
