import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JellyfinAdapter } from './jellyfin';
import type { JellyfinConfig } from './types';

const CONFIG: JellyfinConfig = {
  id: 'jf',
  kind: 'jellyfin',
  label: 'Jellyfin',
  enabled: true,
  baseUrl: 'http://jf:8096',
  username: 'me',
  password: 'wrong',
};

const json = (status: number, body: unknown = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => 'device', setItem: () => {} });
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

const paths = () => fetchMock.mock.calls.map(([url]) => new URL(url as string).pathname);

describe('JellyfinAdapter sign-in', () => {
  it('reports a rejected password once instead of retrying the sign-in', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/System/Info/Public') ? json(200, { ServerName: 'Home' }) : json(401),
    );

    await expect(new JellyfinAdapter(CONFIG).test()).rejects.toThrow(/user name or password/);
    expect(paths()).toEqual(['/System/Info/Public', '/Users/AuthenticateByName']);
  });

  it('signs in again once when a stored token expired, then retries', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401))
      .mockResolvedValueOnce(json(200, { AccessToken: 'fresh', User: { Id: 'u1' } }))
      .mockResolvedValueOnce(json(200, { ServerName: 'Home' }));
    const onConfigChange = vi.fn();
    const adapter = new JellyfinAdapter({ ...CONFIG, accessToken: 'stale', userId: 'u1' }, onConfigChange);

    await expect(adapter.test()).resolves.toContain('Home');
    expect(paths()).toEqual(['/System/Info/Public', '/Users/AuthenticateByName', '/System/Info/Public']);
    expect(onConfigChange).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'fresh' }));
  });

  it('gives up when the request is still refused after signing in again', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('AuthenticateByName') ? json(200, { AccessToken: 't', User: { Id: 'u1' } }) : json(401),
    );

    await expect(new JellyfinAdapter({ ...CONFIG, accessToken: 'stale', userId: 'u1' }).test()).rejects.toThrow(
      'Jellyfin 401',
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
