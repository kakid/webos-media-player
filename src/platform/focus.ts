/**
 * `useFocusable` with Magic Remote pointer support.
 *
 * Identical to norigin's hook, except the DOM node is tagged with its focus
 * key so the global hover handler in `platform/pointer` can move spatial focus
 * to whatever the pointer is over. Import this everywhere instead of the
 * library hook.
 */

import {
  useFocusable as useSpatialFocusable,
  type UseFocusableConfig,
  type UseFocusableResult,
} from '@noriginmedia/norigin-spatial-navigation';
import { useEffect } from 'react';

export function useFocusable<P = object, E = HTMLElement>(
  config: UseFocusableConfig<P> = {},
): UseFocusableResult<E> {
  const result = useSpatialFocusable<P, E>(config);
  const { ref, focusKey } = result;
  // Containers are not hover targets — their children are — and a disabled
  // focusable must stay unreachable by pointer too.
  const hoverable = !config.trackChildren && config.focusable !== false;

  useEffect(() => {
    const node = ref.current;
    if (!(node instanceof HTMLElement) || !hoverable) return;
    node.dataset.focusKey = focusKey;
    return () => {
      delete node.dataset.focusKey;
    };
  }, [ref, focusKey, hoverable]);

  return result;
}
