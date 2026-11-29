/**
 * Network helpers that work on webOS 22 (Chromium 87), which has neither
 * `AbortSignal.timeout` (103), `AbortSignal.any` (116) nor abort reasons (98).
 */

export const DEFAULT_TIMEOUT_MS = 15_000;

export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`No answer within ${Math.round(ms / 1000)} s`);
    this.name = 'TimeoutError';
  }
}

/** A signal that aborts after `ms`, or as soon as `outer` aborts. */
export function timeoutSignal(
  ms: number,
  outer?: AbortSignal,
): { signal: AbortSignal; timedOut: () => boolean; dispose: () => void } {
  const controller = new AbortController();
  let expired = false;
  const onOuterAbort = () => controller.abort();
  const dispose = () => {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  };
  const timer = setTimeout(() => {
    expired = true;
    dispose();
    controller.abort();
  }, ms);
  if (outer?.aborted) controller.abort();
  else outer?.addEventListener('abort', onOuterAbort, { once: true });
  return { signal: controller.signal, timedOut: () => expired, dispose };
}

export interface TimedRequestInit extends RequestInit {
  timeoutMs?: number;
}

/**
 * `fetch` that gives up after `timeoutMs` (a sleeping NAS otherwise hangs a
 * scan forever) and honours `init.signal` for user cancellation. The deadline
 * covers reading the body too; aborting a finished request is a no-op.
 */
export async function fetchWithTimeout(url: string, init: TimedRequestInit = {}): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: outer, ...rest } = init;
  const { signal, timedOut, dispose } = timeoutSignal(timeoutMs, outer ?? undefined);
  try {
    return await fetch(url, { ...rest, signal });
  } catch (error) {
    dispose();
    if (timedOut()) throw new TimeoutError(timeoutMs);
    throw error;
  }
}
