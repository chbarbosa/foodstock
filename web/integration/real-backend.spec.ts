import { browseIngredients, ingredientFixtures } from '../e2e/ingredients';
import { test, expect } from '@playwright/test';
import { execFileSync, fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { preview } from 'vite';
import type { PreviewServer } from 'vite';
import { apiProxy } from '../vite.config';

const a = '10000000-0000-0000-0000-000000000001';
const b = '10000000-0000-0000-0000-000000000002';
const missing = '10000000-0000-0000-0000-000000000099';
let server: PreviewServer;
let backend: ChildProcess | undefined;
test.beforeAll(async () => { server = await preview({ preview: { port: 4176, strictPort: true, proxy: apiProxy('http://127.0.0.1:33050') } }); });
test.afterAll(async () => { if (backend && backend.exitCode === null) { const exited = once(backend, 'exit'); backend.send?.({ type: 'stop' }); await exited; } await server?.close(); });
test('P12: built React against real NestJS and restricted PostgreSQL', async ({ page }) => {
  const expectedContainer = process.env.FOODSTOCK_P12_CONTAINER_ID;
  const marker = process.env.FOODSTOCK_P12_MARKER;
  const runtimePassword = process.env.FOODSTOCK_P12_RUNTIME_PASSWORD;
  const fixturePassword = process.env.FOODSTOCK_P12_FIXTURE_PASSWORD;
  const jwtSecret = process.env.FOODSTOCK_P12_JWT_SECRET;
  if (!expectedContainer || !/^[0-9a-f]{64}$/.test(expectedContainer)) throw new Error('Set FOODSTOCK_P12_CONTAINER_ID to the disposable database container ID.');
  if (!marker || !/^[0-9a-f]{32}$/.test(marker)) throw new Error('Missing disposable database marker.');
  if (![runtimePassword, fixturePassword, jwtSecret].every((value) => value && /^[0-9a-f]{48}$/.test(value))) throw new Error('Missing P12 synthetic credentials.');
  const guard = (command: string, input?: string) => execFileSync(process.execPath, ['ci/p12-guard.mjs', command], { input, stdio: ['pipe', 'pipe', 'pipe'] });
  guard('verify');
  const actualContainer = execFileSync('docker', ['inspect', '--format', '{{.Id}}', 'foodstock-issue50-p12'], { encoding: 'utf8' }).trim();
  if (actualContainer !== expectedContainer) throw new Error('Refusing to modify a different database container.');
  const roleQuery = "SELECT current_user = 'foodstock_runtime' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT pg_has_role(oid, (SELECT relowner FROM pg_class WHERE oid='public.memberships'::regclass), 'MEMBER') AND NOT pg_has_role(oid, 'foodstock_admin', 'MEMBER') AND NOT pg_has_role(oid, 'foodstock_migration', 'MEMBER') AND NOT pg_has_role(oid, 'foodstock_dispatcher', 'MEMBER') AND NOT pg_has_role(oid, 'foodstock_auth_owner', 'MEMBER') AND row_security_active('public.memberships'::regclass) FROM pg_roles WHERE rolname=current_user";
  const restricted = execFileSync('docker', ['exec', '-e', `PGPASSWORD=${runtimePassword}`, expectedContainer, 'psql', '-X', '-w', '-h', '127.0.0.1', '-U', 'foodstock_runtime', '-d', 'foodstock', '-tAc', roleQuery], { encoding: 'utf8' }).trim();
  expect(restricted).toBe('t');
  const reset = "INSERT INTO public.memberships (user_id, restaurant_id, role) VALUES ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','EMPLOYEE') ON CONFLICT DO NOTHING;";
  guard('sql', reset);
  guard('sql', ingredientFixtures);
  backend = fork('integration/p12-backend.js', [], {
    env: { ...process.env, DATABASE_URL: `postgresql://foodstock_runtime:${runtimePassword}@127.0.0.1:55439/foodstock?schema=public`, JWT_SECRET: jwtSecret },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  const [startup] = await once(backend, 'message') as [{ type: string; database: { role: string; database: string; marker: string; restricted: boolean } }];
  expect(startup).toEqual({ type: 'ready', database: { role: 'foodstock_runtime', database: 'foodstock', marker, restricted: true } });
  const backendCount = async (path: string) => {
    if (!backend) throw new Error('P12 backend not started');
    const next = once(backend, 'message');
    backend.send({ type: 'count', key: `GET ${path}` });
    const [reply] = await next as [{ type: string; count: number }];
    expect(reply.type).toBe('count');
    return reply.count;
  };
  const bearers: string[] = []; let membershipCalls = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/me/restaurant-memberships') {
      membershipCalls++; const bearer = request.headers().authorization; if (bearer && bearer !== 'Bearer invalid') bearers.push(bearer);
    }
  });
  const browserMessages: string[] = [];
  const inventoryCalls: { method: string; url: string; authorized: boolean }[] = [];
  page.on('console', message => browserMessages.push(message.text()));
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/ingredients')) {
      inventoryCalls.push({
        method: request.method(), url: request.url(),
        authorized: request.headers().authorization === bearers.at(-1) && !!bearers.at(-1),
      });
    }
  });
  const signIn = async (email: string, password = fixturePassword!) => {
    await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
  };
  const request = async (bearer: string, path: string) => page.evaluate(async ({ bearer, path }) => {
    const response = await fetch(new URL(path, location.origin), { headers: { Authorization: bearer }, cache: 'no-store', credentials: 'omit', redirect: 'error' });
    return { status: response.status, body: await response.json() };
  }, { bearer, path });
  await page.goto('/');
  await signIn('manager@example.invalid', 'invalid');
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
  await signIn('manager@example.invalid');
  await expect(page.getByText(a)).toBeVisible(); await expect(page.getByText(b)).toBeVisible();
  const manager = bearers.at(-1); expect(manager).toBeTruthy();
  if (!manager) throw new Error('Missing synthetic manager bearer');
  await test.step('FS06-06 authorized list boundaries and validation', async () => {
    const list = (query: string) => request(manager, '/restaurants/' + a + '/ingredients?' + query);
    for (const size of [1, 50]) {
      const response = await list('size=' + size);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ size, page: 0, totalElements: 43, totalPages: Math.ceil(43 / size) });
      expect(response.body.content).toHaveLength(Math.min(size, 43));
    }
    expect(await list('page=3')).toEqual({
      status: 200, body: { content: [], page: 3, size: 20, totalElements: 43, totalPages: 3 },
    });
    for (const query of ['page=-1', 'size=0', 'size=51', 'lowStock=yes', 'name=%20', 'sort=unit', 'direction=up']) {
      expect(await list(query)).toEqual({
        status: 400, body: { code: 'VALIDATION_ERROR', message: 'The request is invalid.' },
      });
    }
  });
  for (const width of [1280, 360]) {
    await test.step('FS06-12/13 keyboard browsing at ' + width, async () => {
      await browseIngredients(page, a, width);
      await page.getByRole('button', { name: b }).press('Enter');
      await expect(page.getByRole('table')).toHaveCount(0);
    });
  }
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn('employee@example.invalid');
  await expect(page.getByText(b)).toBeVisible(); await expect(page.getByText(a)).toHaveCount(0);
  const employee = bearers.at(-1); expect(employee).toBeTruthy();
  if (!manager || !employee) throw new Error('Missing synthetic bearer');
  await page.getByRole('button', { name: b }).press('Enter');
  await page.getByRole('button', { name: 'Ingredients' }).press('Enter');
  await expect(page.getByRole('rowheader', { name: 'Rice' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Test Kitchen B' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('1 result. Page 1 of 1.');
  expect(inventoryCalls.length).toBeGreaterThan(0);
  expect(inventoryCalls.every(call => call.method === 'GET' && call.authorized)).toBe(true);
  const storageEmpty = await page.evaluate(async () =>
    !localStorage.length && !sessionStorage.length && !document.cookie &&
    !(await indexedDB.databases()).length && !(await caches.keys()).length);
  expect(storageEmpty).toBe(true);
  for (const bearer of bearers) {
    const token = bearer.slice('Bearer '.length);
    expect([...browserMessages, ...inventoryCalls.map(call => call.url), page.url()]
      .some(value => value.includes(token))).toBe(false);
  }
  const beforeCrossUsers = await backendCount(`/restaurants/${b}`);
  expect((await request(manager, `/restaurants/${b}`)).status).toBe(200);
  expect((await request(employee, `/restaurants/${b}`)).status).toBe(200);
  expect(await backendCount(`/restaurants/${b}`)).toBe(beforeCrossUsers + 2);
  const denied = await request(employee, `/restaurants/${a}`);
  const absent = await request(employee, `/restaurants/${missing}`);
  expect(denied.status).toBe(404); expect(denied).toEqual(absent);
  const sql = "DELETE FROM public.memberships WHERE user_id = '00000000-0000-0000-0000-000000000002' AND restaurant_id = '10000000-0000-0000-0000-000000000002';";
  guard('sql', sql);
  expect(await request(employee, '/me/restaurant-memberships')).toEqual({ status: 200, body: [] });
  expect(await request(employee, `/restaurants/${b}`)).toEqual(absent);
  const beforeRepeats = await backendCount(`/restaurants/${b}`);
  expect((await request(manager, `/restaurants/${b}`)).status).toBe(200);
  expect((await request(manager, `/restaurants/${b}`)).status).toBe(200);
  expect(await backendCount(`/restaurants/${b}`)).toBe(beforeRepeats + 2);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn('empty@example.invalid'); await expect(page.getByText('You have no accessible restaurants.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.route('**/me/restaurant-memberships', (route) => route.continue({ headers: { ...route.request().headers(), authorization: 'Bearer invalid' } }));
  await signIn('manager@example.invalid'); await expect(page.getByRole('alert')).toHaveText('Your session expired. Sign in again.');
  await expect(page.getByText(a)).toHaveCount(0);
  await expect(page.getByText(b)).toHaveCount(0);
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(membershipCalls).toBeGreaterThanOrEqual(4);
});
