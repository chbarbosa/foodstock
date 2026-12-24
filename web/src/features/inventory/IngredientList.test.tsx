import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { requestJson } from '../../shared/api/client';
import { IngredientList } from './IngredientList';
import { listSuffix, pageGuard, readPermission } from './ingredients';
import type { GetIngredients } from './ingredients';

const a = '10000000-0000-0000-0000-000000000001';
const b = '10000000-0000-0000-0000-000000000002';
const employee = [
  'restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
  'inventory:movements:read', 'notifications:read',
];
const manager = [
  ...employee, 'restaurant:update', 'inventory:ingredients:create',
  'inventory:ingredients:update', 'inventory:thresholds:update',
];
const row = { restaurantId: a, ingredientId: b, name: 'Salt', quantity: '0.001', unit: 'KG', minimumStock: '0.001' };
const rows = (count: number) => Array.from({ length: count }, (_, i) => ({
  ...row, ingredientId: '20000000-0000-0000-0000-' + String(i).padStart(12, '0'),
}));
const page = (content = [row], index = 0, total = content.length) => ({
  content, page: index, totalElements: total, totalPages: Math.ceil(total / 20), size: 20,
});
const api = vi.fn<typeof fetch>();
const get: GetIngredients = (id, filters, index, signal) =>
  requestJson('/restaurants/' + id + listSuffix(filters, index),
    { signal, expectedStatus: 200 }, pageGuard(id, index));
const view = (id = a, key = 1, permissions: unknown = employee) =>
  <IngredientList restaurantId={id} permissions={permissions} sessionKey={key} getIngredients={get} />;
const reply = (body: unknown, status = 200) =>
  api.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const url = () => new URL(String(api.mock.calls.at(-1)?.[0]));
function open() {
  vi.stubGlobal('fetch', api);
  const app = render(view());
  expect(api).not.toHaveBeenCalled();
  click('Ingredients');
  return app;
}
afterEach(() => { api.mockReset(); vi.unstubAllGlobals(); });

it('requires a selected restaurant and a well-formed read grant', () => {
  vi.stubGlobal('fetch', api);
  const app = render(view(''));
  for (const grants of [null, [], readPermission, ['restaurant:read'], [readPermission, false]]) {
    app.rerender(view(a, 1, grants));
    expect(screen.queryByRole('button')).toBeNull();
  }
  app.rerender(view('../restaurants', 1));
  expect(screen.queryByRole('button')).toBeNull();
  expect(api).not.toHaveBeenCalled();
});

it.each([
  ['duplicate read', [readPermission, ...employee.slice(1)]],
  ['duplicate unrelated grant', ['notifications:read', ...manager.slice(1)]],
  ['unknown employee grant', ['unknown:read', ...employee.slice(1)]],
  ['unknown manager grant', ['unknown:read', ...manager.slice(1)]],
  ['wrong subset', ['restaurant:update', ...employee.slice(1)]],
  ['partial', [readPermission]],
  ['missing read', employee.filter(p => p !== readPermission)],
  ['extra', [...manager, readPermission]],
  ['mixed types', [false, ...employee.slice(1)]],
])('rejects %s without requesting ingredients', (_, grants) => {
  vi.stubGlobal('fetch', api);
  render(view(a, 1, grants));
  expect(screen.queryByRole('button')).toBeNull();
  expect(api).not.toHaveBeenCalled();
});

it.each([{ grants: employee }, { grants: manager }])('allows complete grants in any order %#', async ({ grants }) => {
  vi.stubGlobal('fetch', api);
  reply(page());
  render(view(a, 1, [...grants].reverse()));
  click('Ingredients');
  await screen.findByText('Salt');
  expect(api).toHaveBeenCalledTimes(1);
});

it('clears visible rows and drafts when grants become malformed', async () => {
  reply(page());
  const app = open();
  await screen.findByText('Salt');
  change('Ingredient name', 'private draft');
  app.rerender(view(a, 1, [readPermission, ...employee.slice(1)]));
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  app.rerender(view());
  expect(button('Ingredients')).toBeVisible();
  expect(screen.queryByDisplayValue('private draft')).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
});

it('loads on demand, validates literal names, combines stock filters and resets defaults', async () => {
  reply(page([]));
  open();
  expect(screen.getByRole('status')).toHaveTextContent('Loading');
  await screen.findByText(/0 results. No ingredients yet/);
  expect(button('Next')).toBeDisabled();
  expect(button('Previous')).toBeDisabled();
  const path = '/restaurants/' + a + '/ingredients?page=0&size=20&sort=name&direction=asc';
  expect(url().href).toBe(location.origin + path);
  for (const name of ['  ', 'x\0', '\uD800', '\uDC00', 'a'.repeat(121)]) {
    change('Ingredient name', name);
    click('Apply');
    expect(screen.getByRole('alert')).toBeVisible();
  }
  expect(api).toHaveBeenCalledTimes(1);
  const name = ' Sa%_&+ ' + '\u{1f34b}'.repeat(112);
  change('Ingredient name', name);
  for (const stock of ['true', 'false', '']) {
    change('Stock', stock);
    reply(page([]));
    click('Apply');
    await screen.findByText(/No matches/);
    expect(url().searchParams.get('name')).toBe(name);
    expect(url().searchParams.get('lowStock')).toBe(stock || null);
  }
  reply(page());
  click('Clear');
  await screen.findByText('Salt');
  expect(url().href).toBe(location.origin + path);
  expect(screen.getByLabelText('Ingredient name')).toHaveValue('');
  expect(api.mock.calls.every(([, opts]) => opts?.method === 'GET' && !opts.body)).toBe(true);
});

it('keeps exact quantities, units, literal markup and inclusive low status', async () => {
  const units = ['UNIT', 'KG', 'G', 'L', 'ML'];
  const quantities = ['0.000', '0.001', '999999999999.999', '1.000', '10.000'];
  reply(page(rows(5).map((r, i) => ({
    ...r, unit: units[i], quantity: quantities[i], name: '<img src=x>' + i,
  }))));
  open();
  await screen.findByText('<img src=x>0');
  expect(screen.queryByRole('img')).toBeNull();
  for (const text of [...units, ...quantities]) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
  expect(screen.getAllByRole('cell', { name: 'Low' })).toHaveLength(2);
  expect(screen.getAllByRole('cell', { name: 'Above minimum' })).toHaveLength(3);
});

it('retains server order and applied filters across 41 rows and recovers from a shrinking result', async () => {
  const all = rows(41).map((r, i) => ({ ...r, minimumStock: i + '.001' }));
  reply(page([]));
  open();
  await screen.findByText(/No ingredients/);
  change('Ingredient name', 'Sa');
  change('Stock', 'true');
  for (const direction of ['asc', 'desc']) {
    change('Name order', direction);
    const ordered = direction === 'asc' ? all : [...all].reverse();
    for (const index of [0, 1, 2]) {
      reply(page(ordered.slice(index * 20, index * 20 + 20), index, 41));
      click(index ? 'Next' : 'Apply');
      await screen.findByText('41 results. Page ' + (index + 1) + ' of 3.');
      expect(Object.fromEntries(url().searchParams)).toEqual({
        name: 'Sa', lowStock: 'true', direction, page: String(index), size: '20', sort: 'name',
      });
      expect(screen.getAllByRole('rowheader')).toHaveLength(index === 2 ? 1 : 20);
      expect(screen.getAllByRole('row').slice(1).map(tr => tr.children[3].textContent))
        .toEqual(ordered.slice(index * 20, index * 20 + 20).map(r => r.minimumStock));
    }
    expect(button('Next')).toBeDisabled();
  }
  change('Ingredient name', 'Unapplied');
  reply(page([], 1, 1));
  click('Previous');
  await screen.findByText(/This page is empty/);
  expect(url().searchParams.get('name')).toBe('Sa');
  reply(page());
  click('Previous');
  await screen.findByText('Salt');
  expect(button('Previous')).toBeDisabled();
});

it('recovers from a session adapter timeout without automatically replaying the request', async () => {
  const timedOut = vi.fn<GetIngredients>().mockRejectedValueOnce(new Error('timeout'));
  render(<IngredientList restaurantId={a} permissions={employee} sessionKey={1} getIngredients={timedOut} />);
  click('Ingredients');
  await screen.findByText('Could not load ingredients.');
  expect(timedOut).toHaveBeenCalledTimes(1);
  timedOut.mockResolvedValueOnce(page());
  click('Retry');
  await screen.findByText('Salt');
  expect(timedOut).toHaveBeenCalledTimes(2);
});

it.each([400, 500, 503, 'offline'])('handles %s without disclosing server text or losing the query', async failure => {
  reply(page());
  open();
  await screen.findByText('Salt');
  change('Ingredient name', 'Pepper');
  if (typeof failure === 'number') reply({ message: 'secret' }, failure);
  else api.mockRejectedValueOnce(new Error('secret'));
  click('Apply');
  await screen.findByRole('alert');
  expect(screen.queryByText(/Salt|secret/)).toBeNull();
  const failed = url().href;
  if (failure === 400) {
    expect(screen.queryByText('Retry')).toBeNull();
    return;
  }
  change('Ingredient name', 'draft');
  reply(page([{ ...row, name: 'Pepper' }]));
  click('Retry');
  await screen.findByText('Pepper');
  expect(url().href).toBe(failed);
});

it.each([401, 403, 404])('removes data and drafts on %i', async status => {
  reply(page());
  open();
  await screen.findByText('Salt');
  change('Ingredient name', 'secret');
  reply({ message: 'secret' }, status);
  click('Apply');
  await screen.findByText('Ingredients unavailable.');
  expect(screen.queryByText(/Salt|secret/)).toBeNull();
  expect(screen.queryByLabelText('Ingredient name')).toBeNull();
  expect(api).toHaveBeenCalledTimes(2);
});

it.each([
  page([row, { ...rows(1)[0], restaurantId: b }]), { ...page(), content: [{ ...row, quantity: 1 }] },
  page([{ ...row, minimumStock: '0.01' }]), page([{ ...row, unit: 'OZ' }]),
  page([row, row]), { ...page(), size: 50 }, page([row], 1), page([row], 0, 2),
  { ...page(), totalPages: 2 }, { ...page(), totalElements: -1 },
])('rejects the entire invalid page %#', async body => {
  reply(body);
  open();
  await screen.findByRole('alert');
  expect(screen.queryByRole('table')).toBeNull();
});

for (const action of ['switch', 'session', 'filter', 'revoke']) {
  it.each([200, 401, 503])('ignores late %i after ' + action, async status => {
    let finish!: (response: Response) => void;
    api.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const app = open();
    const signal = api.mock.calls[0][1]?.signal;
    change('Ingredient name', 'old');
    if (action === 'revoke') app.rerender(view(a, 1, []));
    else {
      const id = action === 'switch' ? b : a;
      reply(page([{ ...row, name: 'Current', restaurantId: id }]));
      if (action === 'filter') click('Apply');
      else {
        app.rerender(view(id, action === 'session' ? 2 : 1));
        expect(screen.queryByDisplayValue('old')).toBeNull();
        click('Ingredients');
      }
      await screen.findByText('Current');
    }
    expect(signal?.aborted).toBe(true);
    await act(async () => finish(new Response(JSON.stringify(page()), { status })));
    expect(screen.queryByText('Salt')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    if (action === 'revoke') expect(screen.queryByRole('button')).toBeNull();
    else expect(screen.getByText('Current')).toBeVisible();
  });
}
