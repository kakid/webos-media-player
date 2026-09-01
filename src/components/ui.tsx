import { useFocusable, type UseFocusableConfig } from '@noriginmedia/norigin-spatial-navigation';
import type { CSSProperties, ReactNode } from 'react';

type FocusOpts = Pick<UseFocusableConfig, 'focusKey' | 'focusable' | 'onArrowPress'> & {
  autoFocus?: boolean;
};

/** Scrolls the focused element into view inside its scroll container. */
export function scrollIntoView(element: HTMLElement | null, block: ScrollLogicalPosition = 'nearest'): void {
  element?.scrollIntoView({ behavior: 'smooth', block, inline: 'center' });
}

interface ButtonProps extends FocusOpts {
  children: ReactNode;
  onPress: () => void;
  variant?: 'default' | 'primary' | 'danger';
  block?: boolean;
  style?: CSSProperties;
}

export function Button({ children, onPress, variant = 'default', block, style, ...focus }: ButtonProps) {
  const { ref, focused } = useFocusable({
    onEnterPress: onPress,
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
    ...focus,
  });

  return (
    <button
      ref={ref as never}
      style={style}
      className={[
        'btn',
        variant !== 'default' ? `btn--${variant}` : '',
        block ? 'btn--block' : '',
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
 * On webOS, focusing an <input> summons the on-screen keyboard, so pressing
 * Enter on the field hands real DOM focus to the input.
 */
export function Field({ label, value, onChange, type = 'text', placeholder, hint, ...focus }: FieldProps) {
  const { ref, focused } = useFocusable({
    onEnterPress: () => (ref.current as HTMLInputElement | null)?.focus(),
    onFocus: ({ node }) => scrollIntoView(node as HTMLElement),
    ...focus,
  });

  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <input
        ref={ref as never}
        className={['field__input', focused ? 'field__input--focused' : ''].filter(Boolean).join(' ')}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // Let the remote's Back/Enter escape the keyboard instead of typing.
          if (event.key === 'Enter' || event.keyCode === 461) event.currentTarget.blur();
        }}
      />
      {hint !== undefined && <span className="field__hint">{hint}</span>}
    </label>
  );
}

export function Spinner() {
  return <div className="spinner" aria-label="Loading" />;
}

export function Toast({ children }: { children: ReactNode }) {
  return <div className="toast">{children}</div>;
}
