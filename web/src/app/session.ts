import { identifier, listSuffix, pageGuard, readPermission } from '../features/inventory/ingredients';
import type { GetIngredients } from '../features/inventory/ingredients';
import { isValidName } from './restaurantName';
import { ApiError, requestJson } from '../shared/api/client';
type Token = { accessToken: string; tokenType: 'Bearer'; expiresIn: number };
type Membership = { restaurantId: string; permissions?: unknown };
const employee = [
  'restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
  'inventory:movements:read', 'notifications:read',
] as const;
const manager = [
  ...employee, 'restaurant:update', 'inventory:ingredients:create',
  'inventory:ingredients:update', 'inventory:thresholds:update',
] as const;
export type Permission = typeof manager[number];

export function validGrants(value: unknown): value is Permission[] {
  return Array.isArray(value) && [employee, manager].some(
    expected => expected.length === value.length && expected.every(code => value.includes(code)),
  );
}

type Restaurant = { restaurantId: string; name: string };
type CallOptions = { method?: 'POST' | 'PATCH'; body?: { email: string; password: string } | { name: string }; token?: string };
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isToken = (v: unknown): v is Token => object(v) && typeof v.accessToken === 'string' && v.accessToken.length > 0 && v.tokenType === 'Bearer' && Number.isSafeInteger(v.expiresIn) && (v.expiresIn as number) > 0;
const isMembers = (v: unknown): v is Membership[] => Array.isArray(v) && v.every((x: unknown) => object(x) && typeof x.restaurantId === 'string' && x.restaurantId.length > 0);
export interface SessionState { selectedRestaurantId?: string; signedIn: boolean; busy: boolean; restaurants: string[] | null; message: string | null }
const initial = (): SessionState => ({ signedIn: false, busy: false, restaurants: null, message: null });
export class SessionController {
  private deniedUpdates = new Set<string>();
  private grants = new Map<string, Permission[]>();
  private state = initial();
  private listeners = new Set<() => void>();
  private generation = 0;
  private token: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private requests = new Set<AbortController>();
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); if (!this.listeners.size) this.clear(); }; };
  private update(patch: Partial<SessionState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((listener) => listener()); }
  private cancelRequests() {
    for (const controller of this.requests) controller.abort();
    this.requests.clear();
  }
  private clear() {
    this.generation++;
    this.grants.clear();
    this.deniedUpdates.clear();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.cancelRequests();
    this.token = null;
    this.state = initial();
  }
  private end(message: string | null) { this.clear(); this.update({ message }); }
  signOut = () => { if (this.token !== null) this.end(null); };
  private expire(id: number) { if (id === this.generation) this.end('Your session expired. Sign in again.'); }
  private async call<T>(path: string, options: CallOptions, guard: (v: unknown) => v is T, signal?: AbortSignal): Promise<T> {
    const controller = new AbortController();
    this.requests.add(controller);
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        requestJson(path, { ...options, signal: controller.signal, expectedStatus: 200 }, guard),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, 15000);
        }),
      ]);
    } finally {
      signal?.removeEventListener('abort', abort);
      clearTimeout(timeout);
      this.requests.delete(controller);
    }
  }
  signIn = async (email: string, password: string) => {
    if (this.state.busy || this.token !== null) return;
    const id = ++this.generation; this.update({ busy: true, message: null });
    try {
      const result = await this.call('/auth/token', { method: 'POST', body: { email, password } }, isToken);
      if (id !== this.generation) return;
      this.token = result.accessToken; this.update({ signedIn: true });
      this.timer = setTimeout(() => this.expire(id), result.expiresIn * 1000);
      await this.discover(id, result.accessToken);
    } catch (error) {
      if (id !== this.generation) return;
      const message = error instanceof ApiError && error.status === 400 && error.code === 'INVALID_CREDENTIALS' ? 'Email or password is incorrect.' : error instanceof ApiError && error.status === 400 && error.code === 'VALIDATION_ERROR' ? 'Check your email and password.' : 'Could not sign in. Try again.';
      this.update({ busy: false, message });
    }
  };
  private async discover(id: number, token: string) {
    this.update({ busy: true, message: null });
    try {
      const result = await this.call('/me/restaurant-memberships', { token }, isMembers);
      if (id !== this.generation) return;
      const ids = new Set<string>();
      for (const { restaurantId, permissions } of result) {
        if (ids.has(restaurantId)) {
          this.grants.delete(restaurantId);
          continue;
        }
        ids.add(restaurantId);
        if (identifier.test(restaurantId) &&
            validGrants(permissions)) {
          this.grants.set(restaurantId, permissions);
        }
      }
      this.update({ restaurants: [...ids], busy: false });
    }
    catch (error) { if (id !== this.generation) return; if (error instanceof ApiError && error.status === 401) { this.expire(id); return; } this.update({ busy: false, message: 'Could not load your restaurants.' }); }
  }
  hasPermission(id: string, permission: Permission) {
    if (permission === 'restaurant:update' && this.deniedUpdates.has(id)) return false;
    return this.grants.get(id)?.includes(permission) ?? false;
  }

  selectRestaurant(id: string) {
    if (!this.hasPermission(id, 'restaurant:read') && !this.hasPermission(id, 'inventory:ingredients:read')) return;
    if (this.state.selectedRestaurantId !== id) {
      this.cancelRequests();
      this.selection++;
      this.update({ selectedRestaurantId: id });
    }
  }

  private selection = 0;

  private async authenticated<T>(
    id: string, permission: Permission, signal: AbortSignal, suffix: string,
    options: Omit<CallOptions, 'token'>, guard: (value: unknown) => value is T,
  ) {
    const generation = this.generation;
    const selection = this.selection;
    const current = () => !signal.aborted && generation === this.generation && selection === this.selection;
    if (!this.token || !current() || this.state.selectedRestaurantId !== id || !this.hasPermission(id, permission)) {
      throw new Error('Restaurant unavailable');
    }
    try {
      const result = await this.call('/restaurants/' + encodeURIComponent(id) + suffix,
        { ...options, token: this.token }, guard, signal);
      if (!current()) throw new Error('Selection changed');
      return result;
    } catch (error) {
      if (current() && error instanceof ApiError) {
        if (error.status === 401) this.expire(generation);
        // A fresh GET confirms read access only. Do not restore a denied edit from stale discovery.
        if (permission === 'restaurant:update' && (error.status === 403 || error.status === 404)) {
          this.deniedUpdates.add(id);
        }
      }
      throw error;
    }
  }

  get sessionKey() { return this.generation; }

  permissionsFor(id: string): readonly Permission[] {
    return [...(this.grants.get(id) ?? [])];
  }

  listIngredients: GetIngredients = (id, filters, page, signal) =>
    this.authenticated(id, readPermission, signal, listSuffix(filters, page), {}, pageGuard(id, page));

  restaurant(id: string, signal: AbortSignal, name?: string) {
    return this.authenticated(id, name === undefined ? 'restaurant:read' : 'restaurant:update', signal, '',
      name === undefined ? {} : { method: 'PATCH', body: { name } },
      (v): v is Restaurant => object(v) && v.restaurantId === id && isValidName(v.name) && Object.keys(v).length === 2);
  }

  retry = () => { if (!this.state.busy && this.state.restaurants === null && this.token !== null) void this.discover(this.generation, this.token); };
}
