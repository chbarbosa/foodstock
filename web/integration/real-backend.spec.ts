import { test, expect } from '@playwright/test';
import { execFileSync, fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
  if (!expectedContainer || !/^[0-9a-f]{64}$/.test(expectedContainer)) throw new Error('Set FOODSTOCK_P12_CONTAINER_ID to the disposable database container ID.');
  const actualContainer = execFileSync('docker', ['inspect', '--format', '{{.Id}}', 'foodstock-issue50-p12'], { encoding: 'utf8' }).trim();
  if (actualContainer !== expectedContainer) throw new Error('Refusing to modify a different database container.');
  const roleQuery = "SELECT current_user = 'foodstock_runtime' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT pg_has_role(oid, (SELECT relowner FROM pg_class WHERE oid='public.memberships'::regclass), 'MEMBER') AND row_security_active('public.memberships'::regclass) FROM pg_roles WHERE rolname=current_user";
  const restricted = execFileSync('docker', ['exec', '-e', 'PGPASSWORD=localp12runtime', 'foodstock-issue50-p12', 'psql', '-X', '-w', '-h', '127.0.0.1', '-U', 'foodstock_runtime', '-d', 'foodstock', '-tAc', roleQuery], { encoding: 'utf8' }).trim();
  expect(restricted).toBe('t');
  const reset = "INSERT INTO public.memberships (user_id, restaurant_id, role) VALUES ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','EMPLOYEE') ON CONFLICT DO NOTHING;";
  execFileSync('docker', ['exec', '-i', '-e', 'PGPASSWORD=localp12admin', 'foodstock-issue50-p12', 'psql', '-X', '-w', '-h', '127.0.0.1', '-U', 'foodstock_admin', '-d', 'foodstock', '-v', 'ON_ERROR_STOP=1'], { input: reset, stdio: ['pipe', 'pipe', 'pipe'] });
  // A unique database-level setting binds the injected NestJS client's connection
  // to the exact disposable database just checked above, not a second psql session.
  const marker = randomUUID();
  const markDatabase = `ALTER DATABASE foodstock SET foodstock_p12.marker = '${marker}';`;
  execFileSync('docker', ['exec', '-i', '-e', 'PGPASSWORD=localp12admin', 'foodstock-issue50-p12', 'psql', '-X', '-w', '-h', '127.0.0.1', '-U', 'foodstock_admin', '-d', 'foodstock', '-v', 'ON_ERROR_STOP=1'], { input: markDatabase, stdio: ['pipe', 'pipe', 'pipe'] });
  backend = fork('integration/p12-backend.js', [], {
    env: { ...process.env, DATABASE_URL: 'postgresql://foodstock_runtime:localp12runtime@127.0.0.1:55439/foodstock?schema=public', JWT_SECRET: 'p12-synthetic-secret-abcdefghijklmnopqrstuvwxyz-123456' },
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
  const signIn = async (email: string, password = 'p12-synthetic-password') => {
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
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn('employee@example.invalid');
  await expect(page.getByText(b)).toBeVisible(); await expect(page.getByText(a)).toHaveCount(0);
  const employee = bearers.at(-1); expect(employee).toBeTruthy();
  if (!manager || !employee) throw new Error('Missing synthetic bearer');
  expect((await request(manager, `/restaurants/${b}`)).status).toBe(200);
  expect((await request(employee, `/restaurants/${b}`)).status).toBe(200);
  const denied = await request(employee, `/restaurants/${a}`);
  const absent = await request(employee, `/restaurants/${missing}`);
  expect(denied.status).toBe(404); expect(denied).toEqual(absent);
  const sql = "DELETE FROM public.memberships WHERE user_id = '00000000-0000-0000-0000-000000000002' AND restaurant_id = '10000000-0000-0000-0000-000000000002';";
  execFileSync('docker', ['exec', '-i', '-e', 'PGPASSWORD=localp12admin', 'foodstock-issue50-p12', 'psql', '-X', '-w', '-h', '127.0.0.1', '-U', 'foodstock_admin', '-d', 'foodstock', '-v', 'ON_ERROR_STOP=1'], { input: sql, stdio: ['pipe', 'pipe', 'pipe'] });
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
  expect(membershipCalls).toBeGreaterThanOrEqual(4);
});
