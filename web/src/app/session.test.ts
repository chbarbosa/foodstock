import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionController } from './session';
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const token = (seconds = 60) => response({ accessToken: 'same-token', tokenType: 'Bearer', expiresIn: seconds });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
describe('session isolation', () => {
  it.each([200, 401, 503])('ignores a stale %i from the previous session even with the same bearer', async (status) => {
    const old = deferred<Response>();
    const fetch = vi.fn().mockResolvedValueOnce(token()).mockReturnValueOnce(old.promise).mockResolvedValueOnce(token()).mockResolvedValueOnce(response([{ restaurantId: 'b' }]));
    vi.stubGlobal('fetch', fetch);
    const session = new SessionController(); const unsubscribe = session.subscribe(() => {});
    const a = session.signIn('a', 'password'); await flush(); session.signOut();
    const b = session.signIn('b', 'password'); await b;
    old.resolve(status === 200 ? response([{ restaurantId: 'a' }]) : response({ code: status === 401 ? 'UNAUTHENTICATED' : 'SERVICE_UNAVAILABLE' }, status));
    await a; expect(session.getSnapshot()).toEqual({ signedIn: true, busy: false, restaurants: ['b'], message: null });
    unsubscribe();
  });
  it('expires a session on a current 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(response({ code: 'UNAUTHENTICATED' }, 401)));
    const session = new SessionController(); const unsubscribe = session.subscribe(() => {});
    await session.signIn('a', 'password');
    expect(session.getSnapshot()).toEqual({ signedIn: false, busy: false, restaurants: null, message: 'Your session expired. Sign in again.' }); unsubscribe();
  });
  it('expires on the timer and ignores a late discovery', async () => {
    vi.useFakeTimers(); const pending = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token(1)).mockReturnValueOnce(pending.promise));
    const session = new SessionController(); const unsubscribe = session.subscribe(() => {});
    const task = session.signIn('a', 'password'); await flush(); await vi.advanceTimersByTimeAsync(1000);
    pending.resolve(response([{ restaurantId: 'stale' }])); await task;
    expect(session.getSnapshot().message).toBe('Your session expired. Sign in again.');
    expect(session.getSnapshot().restaurants).toBeNull(); unsubscribe();
  });
});

describe('stale discovery matrix', () => {
  for (const ending of ['sign-out', 'expiry'] as const) {
    for (const phase of ['loading', 'loaded'] as const) {
      for (const status of [200, 401, 503]) {
        it(`${ending}, B ${phase}, late A ${status}`, async () => {
          vi.useFakeTimers();
          const aResult = deferred<Response>(); const bResult = deferred<Response>();
          vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token(1)).mockReturnValueOnce(aResult.promise).mockResolvedValueOnce(token()).mockReturnValueOnce(bResult.promise));
          const session = new SessionController(); let notifications = 0; const unsubscribe = session.subscribe(() => { notifications++; });
          const a = session.signIn('a', 'password'); await flush();
          if (ending === 'sign-out') session.signOut(); else await vi.advanceTimersByTimeAsync(1000);
          const b = session.signIn('b', 'password'); await flush();
          if (phase === 'loaded') { bResult.resolve(response([{ restaurantId: 'b' }])); await b; }
          const before = session.getSnapshot(); const beforeNotifications = notifications;
          aResult.resolve(status === 200 ? response([{ restaurantId: 'a' }]) : response({ code: status === 401 ? 'UNAUTHENTICATED' : 'SERVICE_UNAVAILABLE' }, status));
          await a; expect(session.getSnapshot()).toEqual(before); expect(notifications).toBe(beforeNotifications);
          if (phase === 'loading') { bResult.resolve(response([{ restaurantId: 'b' }])); await b; }
          expect(session.getSnapshot().restaurants).toEqual(['b']); unsubscribe();
        });
      }
    }
  }
  it('times out discovery and permits explicit retry without applying a late result', async () => {
    vi.useFakeTimers(); const pending = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token()).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(response([])));
    const session = new SessionController(); const unsubscribe = session.subscribe(() => {});
    const task = session.signIn('a', 'password'); await flush(); await vi.advanceTimersByTimeAsync(15000); await task;
    expect(session.getSnapshot().message).toBe('Could not load your restaurants.');
    session.retry(); await flush(); expect(session.getSnapshot().restaurants).toEqual([]);
    pending.resolve(response([{ restaurantId: 'stale' }])); await flush();
    expect(session.getSnapshot().restaurants).toEqual([]); unsubscribe();
  });
});

describe('contract and session lifecycle parity', () => {
  it.each([
    [{ accessToken: '', tokenType: 'Bearer', expiresIn: 60 }],
    [{ accessToken: 't', tokenType: 'Basic', expiresIn: 60 }],
    [{ accessToken: 't', tokenType: 'Bearer', expiresIn: 0 }],
    [{ accessToken: 't', tokenType: 'Bearer', expiresIn: 1.5 }],
  ])('rejects invalid token responses', async (value) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(value)));
    const session = new SessionController(); const stop = session.subscribe(() => {});
    await session.signIn('user', 'password');
    expect(session.getSnapshot()).toMatchObject({ signedIn: false, busy: false, message: 'Could not sign in. Try again.' }); stop();
  });
  it.each([null, {}, [{ restaurantId: '' }], [{ restaurantId: 1 }]])('rejects malformed membership responses', async (value) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(response(value)));
    const session = new SessionController(); const stop = session.subscribe(() => {});
    await session.signIn('user', 'password');
    expect(session.getSnapshot()).toMatchObject({ signedIn: true, busy: false, restaurants: null, message: 'Could not load your restaurants.' }); stop();
  });
  it.each([['INVALID_CREDENTIALS', 'Email or password is incorrect.'], ['VALIDATION_ERROR', 'Check your email and password.'], ['UNKNOWN', 'Could not sign in. Try again.']])('maps 400 %s to a safe message', async (code, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ code, message: 'private body' }, 400)));
    const session = new SessionController(); const stop = session.subscribe(() => {}); await session.signIn('user', 'password');
    expect(session.getSnapshot().message).toBe(message); stop();
  });
  it.each([401, 503])('ignores late %i after sign-out before another sign-in', async (status) => {
    const pending = deferred<Response>(); vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token()).mockReturnValueOnce(pending.promise));
    const session = new SessionController(); const stop = session.subscribe(() => {}); const task = session.signIn('a', 'password'); await flush(); session.signOut();
    const before = session.getSnapshot(); pending.resolve(response({ code: 'UNAUTHENTICATED' }, status)); await task;
    expect(session.getSnapshot()).toEqual(before); stop();
  });
  it.each([false, true])('old timer cannot expire a new session (first ends in 401=%s)', async (first401) => {
    vi.useFakeTimers(); const bResult = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token(2)).mockResolvedValueOnce(first401 ? response({ code: 'UNAUTHENTICATED' }, 401) : response([])).mockResolvedValueOnce(token(4)).mockReturnValueOnce(bResult.promise));
    const session = new SessionController(); const stop = session.subscribe(() => {}); await session.signIn('a', 'password');
    if (!first401) session.signOut();
    const b = session.signIn('b', 'password'); await flush(); await vi.advanceTimersByTimeAsync(2000);
    expect(session.getSnapshot()).toMatchObject({ signedIn: true, busy: true, message: null });
    bResult.resolve(response([{ restaurantId: 'b' }])); await b; await vi.advanceTimersByTimeAsync(2000);
    expect(session.getSnapshot().message).toBe('Your session expired. Sign in again.'); stop();
  });
  it('ignores an old retry after signing in again', async () => {
    const old = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(response({}, 503)).mockReturnValueOnce(old.promise).mockResolvedValueOnce(token()).mockResolvedValueOnce(response([{ restaurantId: 'b' }])));
    const session = new SessionController(); const stop = session.subscribe(() => {});
    await session.signIn('a', 'password'); session.retry(); session.signOut(); await session.signIn('b', 'password');
    old.resolve(response([{ restaurantId: 'a' }])); await flush(); expect(session.getSnapshot().restaurants).toEqual(['b']); stop();
  });
});

describe('session expiry ordering', () => {
  for (const a401 of [false, true]) for (const b401 of [false, true]) {
    it(`only B expires B (A 401=${a401}, B 401=${b401})`, async () => {
      vi.useFakeTimers(); const bResult = deferred<Response>();
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token(2)).mockResolvedValueOnce(a401 ? response({}, 401) : response([])).mockResolvedValueOnce(token(4)).mockReturnValueOnce(bResult.promise));
      const session = new SessionController(); const stop = session.subscribe(() => {});
      await session.signIn('a', 'password'); if (!a401) session.signOut();
      const b = session.signIn('b', 'password'); await flush(); await vi.advanceTimersByTimeAsync(2000);
      expect(session.getSnapshot()).toMatchObject({ signedIn: true, message: null });
      bResult.resolve(b401 ? response({}, 401) : response([{ restaurantId: 'b' }])); await b;
      if (!b401) await vi.advanceTimersByTimeAsync(2000);
      expect(session.getSnapshot()).toEqual({ signedIn: false, busy: false, restaurants: null, message: 'Your session expired. Sign in again.' });
      stop();
    });
  }
  it('handles network failure and explicit retry without parallel retry requests', async () => {
    const retry = deferred<Response>(); const fetch = vi.fn().mockResolvedValueOnce(token()).mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(retry.promise);
    vi.stubGlobal('fetch', fetch); const session = new SessionController(); const stop = session.subscribe(() => {});
    await session.signIn('a', 'password'); expect(session.getSnapshot().message).toBe('Could not load your restaurants.');
    session.retry(); session.retry(); expect(fetch).toHaveBeenCalledTimes(3); retry.resolve(response([])); await flush();
    expect(session.getSnapshot().restaurants).toEqual([]); session.retry(); expect(fetch).toHaveBeenCalledTimes(3); stop();
  });
});

describe('identity request contract', () => {
  it('uses exact methods, JSON and bearer only on discovery', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(response([{ restaurantId: 'a', permissions: [] }]));
    vi.stubGlobal('fetch', fetch); const session = new SessionController(); const stop = session.subscribe(() => {});
    await session.signIn('user@example.test', ' pass ');
    expect(new URL(fetch.mock.calls[0][0]).pathname).toBe('/auth/token');
    expect(fetch.mock.calls[0][1].method).toBe('POST');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'user@example.test', password: ' pass ' });
    expect(new Headers(fetch.mock.calls[0][1].headers).get('Content-Type')).toBe('application/json');
    expect(new Headers(fetch.mock.calls[0][1].headers).has('Authorization')).toBe(false);
    expect(new URL(fetch.mock.calls[1][0]).pathname).toBe('/me/restaurant-memberships');
    expect(fetch.mock.calls[1][1].method).toBe('GET');
    expect(new Headers(fetch.mock.calls[1][1].headers).get('Authorization')).toBe('Bearer same-token');
    expect(session.getSnapshot().restaurants).toEqual(['a']); stop();
  });
  it('times out a sign-in and ignores its late successful response', async () => {
    vi.useFakeTimers(); const pending = deferred<Response>(); const fetch = vi.fn().mockReturnValue(pending.promise); vi.stubGlobal('fetch', fetch);
    const session = new SessionController(); const stop = session.subscribe(() => {}); const task = session.signIn('user', 'password');
    await vi.advanceTimersByTimeAsync(15000); await task; expect(session.getSnapshot().message).toBe('Could not sign in. Try again.');
    pending.resolve(token()); await flush(); expect(fetch).toHaveBeenCalledTimes(1); expect(session.getSnapshot().signedIn).toBe(false); stop();
  });
});

describe('late errors after session expiry', () => {
  it.each([401, 503])('ignores late %i before a new sign-in', async (status) => {
    vi.useFakeTimers(); const pending = deferred<Response>(); vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(token(1)).mockReturnValueOnce(pending.promise));
    const session = new SessionController(); const stop = session.subscribe(() => {});
    const task = session.signIn('a', 'password'); await flush(); await vi.advanceTimersByTimeAsync(1000);
    const before = session.getSnapshot(); pending.resolve(response({}, status)); await task;
    expect(session.getSnapshot()).toEqual(before); expect(session.getSnapshot().message).toBe('Your session expired. Sign in again.'); stop();
  });
});

describe('shared restaurant selection', () => {
  const a = '10000000-0000-0000-0000-000000000001';
  const b = '10000000-0000-0000-0000-000000000002';
  const permissions = ['restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
    'inventory:movements:read', 'notifications:read'];
  const manager = [...permissions, 'restaurant:update', 'inventory:ingredients:create',
    'inventory:ingredients:update', 'inventory:thresholds:update'];

  it('rejects conflicting memberships and malformed identifiers without issuing requests', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(response([
      { restaurantId: a, permissions }, { restaurantId: a, permissions: manager },
      { restaurantId: 'invalid', permissions: manager },
    ]));
    vi.stubGlobal('fetch', fetch);
    const session = new SessionController();
    await session.signIn('user@example.invalid', 'synthetic');
    for (const id of [a, 'invalid']) {
      session.selectRestaurant(id);
      expect(session.getSnapshot().selectedRestaurantId).toBeUndefined();
      expect(session.hasPermission(id, 'restaurant:update')).toBe(false);
      await expect(session.restaurant(id, new AbortController().signal)).rejects.toThrow();
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    session.signOut();
  });

  it('publishes selection before details, cancels concurrent calls and clears grants on logout', async () => {
    const first = deferred<Response>();
    const second = deferred<Response>();
    const fetch = vi.fn().mockResolvedValueOnce(token()).mockResolvedValueOnce(response([
      { restaurantId: a, permissions: manager }, { restaurantId: b, permissions },
    ])).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal('fetch', fetch);
    const session = new SessionController();
    await session.signIn('user@example.invalid', 'synthetic');
    session.selectRestaurant(a);
    expect(session.getSnapshot().selectedRestaurantId).toBe(a);
    expect(session.hasPermission(a, 'inventory:ingredients:read')).toBe(true);
    expect(session.hasPermission(a, 'restaurant:update')).toBe(true);
    const pending = Promise.allSettled([session.restaurant(a, new AbortController().signal),
      session.restaurant(a, new AbortController().signal)]);
    session.selectRestaurant(b);
    expect(session.hasPermission(b, 'inventory:ingredients:read')).toBe(true);
    await expect(session.restaurant(b, new AbortController().signal, 'Denied')).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(fetch.mock.calls[2][1].signal.aborted).toBe(true);
    expect(fetch.mock.calls[3][1].signal.aborted).toBe(true);
    session.selectRestaurant(a);
    first.resolve(response({}, 401));
    second.resolve(response({ restaurantId: a, name: 'Stale' }));
    expect((await pending).map(item => item.status)).toEqual(['rejected', 'rejected']);
    expect(session.getSnapshot().signedIn).toBe(true);
    session.signOut();
    expect(session.getSnapshot().selectedRestaurantId).toBeUndefined();
    expect(session.hasPermission(a, 'inventory:ingredients:read')).toBe(false);
  });
});
