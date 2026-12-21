import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SessionController } from './session';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
describe('sign-in and discovery', () => {
  it('validates, clears the password, discovers memberships and signs out', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ accessToken: 'token', tokenType: 'Bearer', expiresIn: 60 })).mockResolvedValueOnce(response([{ restaurantId: 'restaurant-a', permissions: [] }]));
    vi.stubGlobal('fetch', fetch);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email and password.');
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: '  user@example.test  ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: ' pass ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    expect(await screen.findByText('restaurant-a')).toBeVisible();
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'user@example.test', password: ' pass ' });
    expect(new Headers(fetch.mock.calls[1][1].headers).get('Authorization')).toBe('Bearer token');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.queryByText('restaurant-a')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });
  it('reports invalid credentials without preserving the password', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ code: 'INVALID_CREDENTIALS' }, 400)));
    render(<App />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });
  it('retries an unavailable discovery and displays an empty result', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ accessToken: 'token', tokenType: 'Bearer', expiresIn: 60 })).mockResolvedValueOnce(response({ code: 'SERVICE_UNAVAILABLE' }, 503)).mockResolvedValueOnce(response([]));
    vi.stubGlobal('fetch', fetch); render(<App />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Could not load your restaurants.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('You have no accessible restaurants.')).toBeVisible());
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('component lifecycle and duplicate submissions', () => {
  function deferredResponse() { let resolve!: (value: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; }
  it('suppresses duplicate submits, keeps the pending session on rerender, and displays both loading states', async () => {
    const signIn = deferredResponse(); const discovery = deferredResponse();
    const fetch = vi.fn().mockReturnValueOnce(signIn.promise).mockReturnValueOnce(discovery.promise); vi.stubGlobal('fetch', fetch);
    const view = render(<App />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } });
    const form = screen.getByRole('button', { name: 'Sign in' }).closest('form')!;
    fireEvent.submit(form); fireEvent.submit(form);
    expect(screen.getByRole('status')).toHaveTextContent('Signing in'); expect(fetch).toHaveBeenCalledTimes(1);
    signIn.resolve(response({ accessToken: 'token', tokenType: 'Bearer', expiresIn: 60 }));
    await screen.findByText('Loading restaurants'); view.rerender(<App />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading restaurants'); expect(fetch).toHaveBeenCalledTimes(2);
    discovery.resolve(response([{ restaurantId: 'restaurant-a' }])); expect(await screen.findByText('restaurant-a')).toBeVisible();
  });
  for (const phase of ['sign-in', 'discovery'] as const) {
    for (const success of [false, true]) {
      it(`ignores ${success ? 'success' : 'failure'} after unmount during ${phase}`, async () => {
        const pending = deferredResponse(); const fetch = vi.fn();
        if (phase === 'discovery') fetch.mockResolvedValueOnce(response({ accessToken: 'token', tokenType: 'Bearer', expiresIn: 60 }));
        fetch.mockReturnValueOnce(pending.promise); vi.stubGlobal('fetch', fetch);
        const view = render(<App />);
        fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } });
        fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } });
        fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
        if (phase === 'discovery') await screen.findByText('Loading restaurants');
        view.unmount(); pending.resolve(success ? response(phase === 'sign-in' ? { accessToken: 'token', tokenType: 'Bearer', expiresIn: 60 } : [{ restaurantId: 'stale' }]) : response({ code: 'UNAUTHENTICATED' }, 401));
        await Promise.resolve(); await Promise.resolve(); render(<App />);
        expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible(); expect(screen.queryByText('stale')).not.toBeInTheDocument();
        expect(fetch).toHaveBeenCalledTimes(phase === 'discovery' ? 2 : 1);
      });
    }
  }
});

describe('session switches on screen', () => {
  it.each([200, 401, 503])('keeps B visible when stale A returns %i', async (status) => {
    const discovery = vi.spyOn(SessionController.prototype as unknown as { discover: (id: number, token: string) => Promise<void> }, 'discover');
    let finishA!: (value: Response) => void;
    const pendingA = new Promise<Response>((resolve) => { finishA = resolve; });
    const fetch = vi.fn().mockResolvedValueOnce(response({ accessToken: 'same', tokenType: 'Bearer', expiresIn: 60 })).mockReturnValueOnce(pendingA).mockResolvedValueOnce(response({ accessToken: 'same', tokenType: 'Bearer', expiresIn: 60 })).mockResolvedValueOnce(response([{ restaurantId: 'restaurant-b' }]));
    vi.stubGlobal('fetch', fetch); render(<App />);
    const submit = () => { fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } }); fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } }); fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); };
    submit(); await screen.findByText('Loading restaurants'); fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const staleDiscovery = discovery.mock.results[0].value;
    submit(); await screen.findByText('restaurant-b');
    await act(async () => { finishA(status === 200 ? response([{ restaurantId: 'restaurant-a' }]) : response({}, status)); await staleDiscovery; });
    expect(screen.getByText('restaurant-b')).toBeVisible();
    expect(screen.queryByText('restaurant-a')).not.toBeInTheDocument(); expect(screen.queryByText('Your session expired. Sign in again.')).not.toBeInTheDocument();
  });
});

it('retains a working session under React StrictMode', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response({ accessToken: 'token', tokenType: 'Bearer', expiresIn: 60 })).mockResolvedValueOnce(response([{ restaurantId: 'strict-restaurant' }])));
  render(<StrictMode><App /></StrictMode>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByText('strict-restaurant')).toBeVisible();
});
it('keeps B visible when an old Retry completes', async () => {
  const discovery = vi.spyOn(SessionController.prototype as unknown as { discover: (id: number, token: string) => Promise<void> }, 'discover');
  let finishRetry!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => { finishRetry = resolve; });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response({ accessToken: 'a', tokenType: 'Bearer', expiresIn: 60 })).mockResolvedValueOnce(response({}, 503)).mockReturnValueOnce(pending).mockResolvedValueOnce(response({ accessToken: 'b', tokenType: 'Bearer', expiresIn: 60 })).mockResolvedValueOnce(response([{ restaurantId: 'restaurant-b' }])));
  render(<App />);
  const submit = () => { fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.test' } }); fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password' } }); fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); };
  submit(); await screen.findByText('Could not load your restaurants.'); fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  const staleRetry = discovery.mock.results[1].value;
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); submit(); await screen.findByText('restaurant-b');
  await act(async () => { finishRetry(response([{ restaurantId: 'restaurant-a' }])); await staleRetry; });
  expect(screen.getByText('restaurant-b')).toBeVisible(); expect(screen.queryByText('restaurant-a')).not.toBeInTheDocument();
});
