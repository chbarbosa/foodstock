import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, requestJson } from './client';

const isHealth = (value: unknown): value is { status: 'ok' } =>
  typeof value === 'object' && value !== null && 'status' in value && value.status === 'ok';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('same-origin API boundary', () => {
  it('forwards request data and headers without caching or implicit retries', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => json({ status: 'ok' }));
    vi.stubGlobal('fetch', fetch);
    const path = '/restaurants/restaurant-id/ingredients/ingredient-id/movements?limit=2';
    await expect(requestJson(path, {
      method: 'POST', body: { quantity: '1.250' },
      token: 'synthetic-token-sentinel', idempotencyKey: 'synthetic-key',
    }, isHealth)).resolves.toEqual({ status: 'ok' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [actualPath, init] = fetch.mock.calls[0];
    expect(actualPath).toBe(new URL(path, window.location.origin).href);
    expect(init).toMatchObject({
      method: 'POST', body: '{"quantity":"1.250"}',
      cache: 'no-store', credentials: 'omit', redirect: 'error',
    });
    const headers = new Headers(init?.headers);
    expect(headers.get('Accept')).toBe('application/json');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Authorization')).toBe('Bearer synthetic-token-sentinel');
    expect(headers.get('Idempotency-Key')).toBe('synthetic-key');

    await requestJson('/me/restaurant-memberships', {}, isHealth);
    await requestJson('/me/restaurant-memberships', {}, isHealth);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[2][1]?.cache).toBe('no-store');
    expect(new Headers(fetch.mock.calls[2][1]?.headers).has('Authorization')).toBe(false);
  });

  it.each([
    [400, 'INVALID_CREDENTIALS'], [401, 'UNAUTHENTICATED'],
    [404, 'RESOURCE_NOT_FOUND'], [503, 'SERVICE_UNAVAILABLE'],
  ])('retains HTTP %i and safe code %s without exposing backend text', async (status, code) => {
    const fetch = vi.fn().mockResolvedValue(json({ code, message: 'private-sentinel' }, status));
    vi.stubGlobal('fetch', fetch);
    await expect(requestJson('/auth/token', {}, isHealth)).rejects.toMatchObject({
      kind: 'http', status, code, message: 'FoodStock API request failed.',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('drops unknown error codes and malformed error bodies', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ code: 'private-sentinel' }, 500))
      .mockResolvedValueOnce(new Response('private-sentinel', { status: 503 })));
    await expect(requestJson('/health', {}, isHealth)).rejects.toMatchObject({ kind: 'http', status: 500, code: undefined });
    await expect(requestJson('/health', {}, isHealth)).rejects.toMatchObject({ kind: 'http', status: 503, code: undefined });
  });

  it('rejects malformed or unexpected successful responses', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('<html>'))
      .mockResolvedValueOnce(json({ status: 'unexpected' })));
    await expect(requestJson('/health', {}, isHealth)).rejects.toMatchObject({ kind: 'protocol', status: 200 });
    await expect(requestJson('/health', {}, isHealth)).rejects.toMatchObject({ kind: 'protocol', status: 200 });
  });

  it('reports network failures and cancellation without exposing error details', async () => {
    const controller = new AbortController();
    const fetch = vi.fn()
      .mockRejectedValueOnce(new Error('private-sentinel'))
      .mockRejectedValueOnce(new DOMException('private-sentinel', 'AbortError'))
      .mockResolvedValueOnce({
        ok: true, status: 200,
        json: () => Promise.reject(new DOMException('private-sentinel', 'AbortError')),
      });
    vi.stubGlobal('fetch', fetch);
    await expect(requestJson('/health', {}, isHealth)).rejects.toMatchObject({ kind: 'network', message: 'FoodStock API request failed.' });
    controller.abort();
    await expect(requestJson('/health', { signal: controller.signal }, isHealth)).rejects.toMatchObject({ kind: 'cancelled' });
    expect(fetch.mock.calls[1][1].signal).toBe(controller.signal);
    await expect(requestJson('/health', {}, isHealth)).rejects.toMatchObject({ kind: 'cancelled' });
  });

  it.each([
    'https://example.invalid/auth/token', '//example.invalid/health', ' /auth/token', '/other',
    '/restaurants/../admin', '/restaurants/id/../../auth/token', '/restaurants/./id',
    '/restaurants/%2e%2e/admin', '/restaurants/%2E./admin', '/restaurants/%252e%252e/admin',
    '/restaurants/id%2f..%2f..%2fadmin', '/restaurants/id%5c..%5cadmin',
    '/restaurants/id\\..\\..\\admin', '/restaurants//../admin', '/restaurants/id/#fragment',
    '/restaurants/..;/admin', '/restaurants/id;parameter/../../admin',
    '/restaurants/\t../admin', '/restaurants/../health?limit=1', '/restaurants/id?query=hello#fragment',
  ])('rejects path %s before fetch, including URL normalization escapes', async (path) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(requestJson(path, { token: 'synthetic-token-sentinel' }, isHealth)).rejects.toMatchObject({ kind: 'path' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects redirect failures without following the redirect', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('redirect'));
    vi.stubGlobal('fetch', fetch);
    await expect(requestJson('/health', { token: 'synthetic-token-sentinel' }, isHealth)).rejects.toBeInstanceOf(ApiError);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].redirect).toBe('error');
  });

  it('rejects invalid bearer header values without exposing their contents', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(requestJson('/health', { token: 'private-sentinel\ninvalid' }, isHealth))
      .rejects.toMatchObject({ kind: 'protocol', message: 'FoodStock API request failed.' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
