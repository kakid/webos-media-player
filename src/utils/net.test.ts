import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout, TimeoutError } from './net';

/** A server that never answers, but drops the request when aborted like a real fetch. */
const hangingFetch = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  });

afterEach(() => vi.unstubAllGlobals());

describe('fetchWithTimeout', () => {
  it('gives up on a server that stops answering', async () => {
    vi.stubGlobal('fetch', vi.fn(hangingFetch));
    await expect(fetchWithTimeout('http://nas/', { timeoutMs: 20 })).rejects.toBeInstanceOf(TimeoutError);
  });

  it('stops at once when the caller cancels', async () => {
    vi.stubGlobal('fetch', vi.fn(hangingFetch));
    const controller = new AbortController();
    const request = fetchWithTimeout('http://nas/', { timeoutMs: 10_000, signal: controller.signal });
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  });
});
