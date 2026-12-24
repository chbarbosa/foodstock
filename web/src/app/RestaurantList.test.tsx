import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';

const a = '10000000-0000-0000-0000-000000000001';
const b = '10000000-0000-0000-0000-000000000002';
const read = ['restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
  'inventory:movements:read', 'notifications:read'];
const manager = [...read, 'restaurant:update', 'inventory:ingredients:create',
  'inventory:ingredients:update', 'inventory:thresholds:update'];
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const result = (name = 'Kitchen', restaurantId = a) => json({ restaurantId, name });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const draft = (value: string) => change('Restaurant name', value);
const api = vi.fn<typeof fetch>();

afterEach(() => { api.mockReset(); vi.unstubAllGlobals(); vi.useRealTimers(); });

async function login(permissions: unknown = manager, expiresIn = 60) {
  api.mockResolvedValueOnce(json({ tokenType: 'Bearer', accessToken: 'synthetic', expiresIn }))
    .mockResolvedValueOnce(json([{ restaurantId: a, permissions }, { restaurantId: b, permissions: read }]));
  change('Email', 'user@example.invalid');
  change('Password', 'synthetic');
  click('Sign in');
  await screen.findByText(a);
}

async function start(method: string) {
  vi.stubGlobal('fetch', api);
  render(<App />);
  await login();
  if (method === 'PATCH') {
    api.mockResolvedValueOnce(result());
    click(a);
    await screen.findByText('Kitchen');
    click('Edit');
    draft('New name');
  }
}
const send = (method: string) => click(method === 'GET' ? a : 'Save');

it.each([['restaurant:read', 'restaurant:update'], [...read.slice(0, 4), 'restaurant:update'], null, [...manager, 'unknown'], [...manager, 'restaurant:update'], [], ['restaurant:update'], [...manager, false], 'restaurant:read'])('fails closed on invalid or insufficient grants %#', async permissions => {
  vi.stubGlobal('fetch', api);
  render(<App />);
  await login(permissions);
  expect(screen.queryByRole('button', { name: a })).toBeNull();
  expect(api).toHaveBeenCalledTimes(2);
});

it('loads, cancels, validates, saves once and uses permissions for the selected restaurant', async () => {
  await start('GET');
  api.mockResolvedValueOnce(result());
  click(a);
  expect(screen.getByRole('status')).toHaveTextContent('Loading');
  await screen.findByText('Kitchen');
  expect(api.mock.calls[2][0]).toBe(location.origin + '/restaurants/' + a);
  expect(api.mock.calls[2][1]?.method).toBe('GET');
  click('Edit');
  expect(screen.getByLabelText('Restaurant name')).toHaveValue('Kitchen');
  draft('Discard');
  click('Cancel');
  click('Edit');
  expect(screen.getByLabelText('Restaurant name')).toHaveValue('Kitchen');
  for (const invalid of ['', '  ', 'x'.repeat(121), 'x\0', '\uD800', '\uDC00']) {
    draft(invalid);
    click('Save');
    expect(screen.getByRole('alert')).toHaveTextContent('120');
  }
  expect(api).toHaveBeenCalledTimes(3);
  const name = ' ' + '🍋'.repeat(118) + ' ';
  draft(name);
  api.mockResolvedValueOnce(result('Confirmed'));
  click('Save');
  expect(screen.getByRole('status')).toHaveTextContent('Saving');
  click('Save');
  await screen.findByText('Confirmed');
  expect(api).toHaveBeenCalledTimes(4);
  expect(api.mock.calls[3][0]).toBe(api.mock.calls[2][0]);
  expect(api.mock.calls[3][1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ name }) });
  for (const [, options] of api.mock.calls.slice(2)) {
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer synthetic');
  }
  api.mockResolvedValueOnce(result('Cafe', b));
  click(b);
  await screen.findByText('Cafe');
  expect(screen.queryByText('Edit')).toBeNull();
});

it('allows correction after validation failure', async () => {
  await start('PATCH');
  api.mockResolvedValueOnce(json({}, 400));
  click('Save');
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Restaurant name')).toHaveValue('New name');
  expect(screen.getByText('Kitchen')).toBeVisible();
  draft('X');
  api.mockResolvedValueOnce(result('X'));
  click('Save');
  await screen.findByText('X');
});

it('does not display details on GET 400', async () => {
  await start('GET');
  api.mockResolvedValueOnce(json({}, 400));
  click(a);
  await screen.findByText('Could not load restaurant.');
});

for (const method of ['GET', 'PATCH']) {
  it.each([403, 404])('%s unavailable on ' + method, async status => {
    await start(method);
    api.mockResolvedValueOnce(new Response('private upstream error', { status }));
    send(method);
    await screen.findByText('Restaurant unavailable.');
    expect(screen.queryByText(/private|Kitchen|Edit|New name/)).toBeNull();
    expect(screen.queryByLabelText('Restaurant name')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(api).toHaveBeenCalledTimes(method === 'GET' ? 3 : 4);
    api.mockResolvedValueOnce(result('Other', b));
    click(b);
    await screen.findByText('Other');
  });

  it.each(['network', '500', '503', 'malformed', 'wrong ID', '201'])('%s requires explicit reload on ' + method, async reason => {
    await start(method);
    if (reason === 'network') api.mockRejectedValueOnce(new Error('private'));
    else api.mockResolvedValueOnce(reason === 'wrong ID' ? result('private', b) :
      json({ restaurantId: a, name: reason === 'malformed' ? null : 'private' }, Number(reason) || 200));
    send(method);
    await screen.findByRole('alert');
    expect(screen.queryByText(/private|Kitchen/)).toBeNull();
    expect(api).toHaveBeenCalledTimes(method === 'GET' ? 3 : 4);
    api.mockResolvedValueOnce(result('Reloaded'));
    click('Reload');
    await screen.findByText('Reloaded');
    expect(api.mock.calls.at(-1)?.[1]?.method).toBe('GET');
  });

  it('times out ' + method, async () => {
    await start(method);
    vi.useFakeTimers();
    api.mockReturnValueOnce(new Promise(() => {}));
    send(method);
    await act(() => vi.advanceTimersByTimeAsync(15000));
    expect(screen.getByText('Reload')).toBeVisible();
    expect(api.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true);
  });

  it('expires on current 401 for ' + method, async () => {
    await start(method);
    api.mockResolvedValueOnce(json({}, 401));
    send(method);
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByText(/Kitchen|New name/)).toBeNull();
  });

  for (const switchUser of [false, true]) {
    it.each([200, 401, 503])('ignores stale %s after ' + (switchUser ? 'new login ' : 'A-B-A ') + method, async status => {
      await start(method);
      let finish!: (value: Response) => void;
      api.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
      send(method);
      const signal = api.mock.calls.at(-1)?.[1]?.signal;
      if (switchUser) {
        click('Sign out');
        await login(read);
      } else {
        api.mockResolvedValueOnce(result('Other', b));
        click(b);
        await screen.findByText('Other');
      }
      expect(signal?.aborted).toBe(true);
      api.mockResolvedValueOnce(result('Current'));
      click(a);
      await screen.findByText('Current');
      await act(async () => finish(status === 200 ? result('Stale') : json({}, status)));
      expect(screen.getByText('Current')).toBeVisible();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByLabelText('Restaurant name')).toBeNull();
      if (switchUser) expect(screen.queryByText('Edit')).toBeNull();
    });
  }
}

it('expires with an open draft and clears the selected restaurant', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', api);
  render(<App />);
  api.mockResolvedValueOnce(json({ tokenType: 'Bearer', accessToken: 'synthetic', expiresIn: 1 }))
    .mockResolvedValueOnce(json([{ restaurantId: a, permissions: manager }]))
    .mockResolvedValueOnce(result());
  change('Email', 'user@example.invalid');
  change('Password', 'synthetic');
  await act(async () => click('Sign in'));
  await act(async () => click(a));
  click('Edit');
  draft('Private draft');
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByRole('alert')).toHaveTextContent('expired');
  expect(screen.queryByText(a)).toBeNull();
  expect(screen.queryByLabelText('Restaurant name')).toBeNull();
});

it('handles a downgrade followed by revocation while discovery and the bearer are unchanged', async () => {
  await start('PATCH');
  const denied = () => json({ code: 'RESOURCE_NOT_FOUND' }, 404);
  api.mockResolvedValueOnce(denied()).mockResolvedValueOnce(result()).mockResolvedValueOnce(denied());
  click('Save');
  await screen.findByText('Restaurant unavailable.');
  expect(screen.queryByLabelText('Restaurant name')).toBeNull();
  click(a);
  await screen.findByText('Kitchen');
  expect(screen.queryByText('Edit')).toBeNull();
  click(a);
  await screen.findByText('Restaurant unavailable.');
  expect(screen.queryByText('Kitchen')).toBeNull();
  expect(screen.queryByText('Edit')).toBeNull();
  expect(api.mock.calls.slice(2).map(([, options]) => options?.method)).toEqual(['GET', 'PATCH', 'GET', 'GET']);
  for (const [, options] of api.mock.calls.slice(2)) {
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer synthetic');
  }
  click('Sign out');
  await login();
  api.mockResolvedValueOnce(result());
  click(a);
  await screen.findByText('Edit');
});
