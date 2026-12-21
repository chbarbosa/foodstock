import { ApiError, requestJson } from '../shared/api/client';
type Token = { accessToken: string; tokenType: 'Bearer'; expiresIn: number };
type Membership = { restaurantId: string };
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isToken = (v: unknown): v is Token => object(v) && typeof v.accessToken === 'string' && v.accessToken.length > 0 && v.tokenType === 'Bearer' && Number.isSafeInteger(v.expiresIn) && (v.expiresIn as number) > 0;
const isMembers = (v: unknown): v is Membership[] => Array.isArray(v) && v.every((x: unknown) => object(x) && typeof x.restaurantId === 'string' && x.restaurantId.length > 0);
export interface SessionState { signedIn: boolean; busy: boolean; restaurants: string[] | null; message: string | null }
const initial = (): SessionState => ({ signedIn: false, busy: false, restaurants: null, message: null });
export class SessionController {
  private state = initial();
  private listeners = new Set<() => void>();
  private generation = 0;
  private token: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private request: AbortController | undefined;
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); if (!this.listeners.size) this.clear(); }; };
  private update(patch: Partial<SessionState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((listener) => listener()); }
  private clear() { this.generation++; clearTimeout(this.timer); this.timer = undefined; this.request?.abort(); this.request = undefined; this.token = null; this.state = initial(); }
  private end(message: string | null) { this.clear(); this.update({ message }); }
  signOut = () => { if (this.token !== null) this.end(null); };
  private expire(id: number) { if (id === this.generation) this.end('Your session expired. Sign in again.'); }
  private async call<T>(path: string, options: { method?: 'POST'; body?: { email: string; password: string }; token?: string }, guard: (v: unknown) => v is T): Promise<T> {
    const controller = new AbortController(); this.request = controller;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([requestJson(path, { ...options, signal: controller.signal, expectedStatus: 200 }, guard), new Promise<never>((_, reject) => { timeout = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, 15000); })]); }
    finally { clearTimeout(timeout); if (this.request === controller) this.request = undefined; }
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
    try { const result = await this.call('/me/restaurant-memberships', { token }, isMembers); if (id === this.generation) this.update({ restaurants: result.map((item) => item.restaurantId), busy: false }); }
    catch (error) { if (id !== this.generation) return; if (error instanceof ApiError && error.status === 401) { this.expire(id); return; } this.update({ busy: false, message: 'Could not load your restaurants.' }); }
  }
  retry = () => { if (!this.state.busy && this.state.restaurants === null && this.token !== null) void this.discover(this.generation, this.token); };
}
