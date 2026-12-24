import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import type { Server } from 'node:http';
import path from 'node:path';
import { createServer, preview } from 'vite';
import type { PreviewServer, ViteDevServer } from 'vite';
import ts from 'typescript';
import { apiProxy } from '../vite.config';
import { startUpstream, stopUpstream, tokenSentinel, upstreamPort } from './fixtures/upstream';
import type { ObservedRequest } from './fixtures/upstream';

const observed: ObservedRequest[] = [];
const devOrigin = 'http://127.0.0.1:5174';
const previewOrigin = 'http://127.0.0.1:4174';
let upstream: Server | undefined;
let dev: ViteDevServer | undefined;
let built: PreviewServer | undefined;

test.beforeAll(async () => {
  upstream = await startUpstream(observed);
  const proxy = apiProxy(`http://127.0.0.1:${upstreamPort}`);
  dev = await createServer({ server: { port: 5174, proxy } });
  await dev.listen();
  built = await preview({ preview: { port: 4174, proxy } });
});

test.afterAll(async () => {
  await dev?.close();
  await built?.close();
  if (upstream?.listening) await stopUpstream(upstream);
});

test('F47-07: production output excludes fixture and secret sentinels', async () => {
  const files = await readdir('dist', { recursive: true });
  const assets = files.filter((file) => /\.(?:js|html)$/.test(file));
  expect(assets).toContain('index.html');
  expect(assets.some((file) => file.endsWith('.js'))).toBe(true);
  for (const asset of assets) {
    const content = await readFile(path.join('dist', asset), 'utf8');
    for (const forbidden of [tokenSentinel, 'foodstock-build-secret-canary', '127.0.0.1:3000', '127.0.0.1:32147']) {
      expect(content).not.toContain(forbidden);
    }
  }
});

for (const origin of [devOrigin, previewOrigin]) {
  test(`F47-08: ${origin} preserves API methods, paths, queries and headers`, async ({ request }) => {
    const start = observed.length;
    const requests = [
      { method: 'POST', route: '/auth/token?source=web', body: { email: 'synthetic@example.invalid' } },
      { method: 'GET', route: '/me/restaurant-memberships' },
      { method: 'POST', route: '/restaurants/fixture/ingredients/fixture/movements?limit=2', body: { quantity: '1.250' } },
      { method: 'GET', route: '/health' },
    ];
    for (const entry of requests) {
      const response = await request.fetch(origin + entry.route, {
        method: entry.method, data: entry.body,
        headers: { Authorization: `Bearer ${tokenSentinel}`, 'Idempotency-Key': 'synthetic-key' },
      });
      expect(response.url()).toBe(origin + entry.route);
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ status: 'ok' });
    }
    expect(observed.slice(start)).toEqual(requests.map((entry) => ({
      method: entry.method, path: entry.route, body: entry.body ? JSON.stringify(entry.body) : '',
      authorization: `Bearer ${tokenSentinel}`, idempotencyKey: 'synthetic-key',
    })));
  });

  test(`F47-09: ${origin} preserves API failures and separates SPA navigation`, async ({ request }) => {
    for (const [status, code] of [[401, 'UNAUTHENTICATED'], [404, 'RESOURCE_NOT_FOUND'], [503, 'SERVICE_UNAVAILABLE']] as const) {
      const response = await request.get(`${origin}/restaurants/fixture?status=${status}`);
      expect(response.status()).toBe(status);
      expect(await response.json()).toEqual({ code });
    }
    const priorRequests = observed.length;
    for (const route of ['/frontend-navigation', '/auth/token-lookalike', '/me/restaurant-memberships-lookalike', '/restaurants-lookalike']) {
      const navigation = await request.get(origin + route, { headers: { Accept: 'text/html' } });
      expect(navigation.status()).toBe(200);
      expect(await navigation.text()).toContain('<title>FoodStock</title>');
    }
    expect(observed).toHaveLength(priorRequests);
    if (!upstream) throw new Error('Synthetic upstream did not start.');
    await stopUpstream(upstream);
    try {
      const response = await request.get(origin + '/auth/token', { headers: { Accept: 'text/html' } });
      expect(response.status()).toBeGreaterThanOrEqual(500);
      expect(await response.text()).not.toContain('<title>FoodStock</title>');
    } finally {
      upstream = await startUpstream(observed);
    }
  });
}

test('F47-10: production shell starts and reloads without page or asset errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfailed', (request) => errors.push(request.url()));
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  await page.goto('/');
  await expect(page).toHaveTitle('FoodStock');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'FoodStock' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'FoodStock' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('F47-11: browser uses same-origin API, rejects redirects and stores no token', async ({ page, context }) => {
  // Transpile the real boundary for a browser-only test fixture. It is neither
  // an application route nor part of the production artifact.
  const source = await readFile('src/shared/api/client.ts', 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('/');
  const start = observed.length;
  const outcomes = await page.evaluate(async ({ moduleUrl, token }) => {
    const { requestJson, ApiError }: typeof import('../src/shared/api/client') = await import(moduleUrl);
    const isHealth = (value: unknown): value is { status: 'ok' } =>
      typeof value === 'object' && value !== null && 'status' in value && value.status === 'ok';
    const outcomes = [];
    for (const route of ['/health', '/health', '/restaurants/fixture?status=401', '/restaurants/fixture?status=404', '/health?redirect=1']) {
      try {
        outcomes.push(await requestJson(route, { token }, isHealth));
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        outcomes.push({ kind: error.kind, status: error.status, code: error.code });
      }
    }
    return outcomes;
  }, { moduleUrl, token: tokenSentinel });
  expect(outcomes).toEqual([
    { status: 'ok' }, { status: 'ok' },
    { kind: 'http', status: 401, code: 'UNAUTHENTICATED' },
    { kind: 'http', status: 404, code: 'RESOURCE_NOT_FOUND' },
    { kind: 'network', status: undefined, code: undefined },
  ]);
  const routed = observed.slice(start);
  expect(routed.map((entry) => entry.path)).toEqual([
    '/health', '/health', '/restaurants/fixture?status=401', '/restaurants/fixture?status=404', '/health?redirect=1',
  ]);
  expect(routed.every((entry) => entry.authorization === `Bearer ${tokenSentinel}`)).toBe(true);
  expect(requests.every((url) => url.startsWith(previewOrigin + '/') && !url.includes(tokenSentinel))).toBe(true);
  const inspectStorage = async () => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    databases: await indexedDB.databases(),
    workers: await navigator.serviceWorker.getRegistrations(),
    cacheNames: await caches.keys(),
    cookies: document.cookie,
  });
  const emptyStorage = { local: [], session: [], databases: [], workers: [], cacheNames: [], cookies: '' };
  expect(await page.evaluate(inspectStorage)).toEqual(emptyStorage);
  expect(await context.cookies()).toEqual([]);
  await page.reload();
  expect(await page.evaluate(inspectStorage)).toEqual(emptyStorage);
  expect(await context.cookies()).toEqual([]);
});


test('P10/P11: cross-origin base and redirect cannot leak the bearer', async ({ page }) => {
  const leaks: string[] = [];
  const target = createHttpServer((req, res) => { leaks.push(req.headers.authorization ?? 'request'); res.end(); });
  await new Promise<void>((resolve, reject) => { target.once('error', reject); target.listen(32148, '127.0.0.1', resolve); });
  try {
    const source = await readFile('src/shared/api/client.ts', 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
    const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
    await page.goto('/');
    const start = observed.length;
    const result = await page.evaluate(async ({ moduleUrl, token }) => {
      const base = document.createElement('base'); base.href = 'http://127.0.0.1:32148/'; document.head.append(base);
      const { requestJson }: typeof import('../src/shared/api/client') = await import(moduleUrl);
      const guard = (v: unknown): v is { status: string } => typeof v === 'object' && v !== null && 'status' in v;
      const results: string[] = [];
      for (const route of ['/health', '/health?cross-redirect=1', '/health']) {
        try { await requestJson(route, { token }, guard); results.push('ok'); } catch { results.push('failed'); }
      }
      return results;
    }, { moduleUrl, token: tokenSentinel });
    expect(result).toEqual(['ok', 'failed', 'ok']);
    expect(observed.slice(start).map((r) => r.path)).toEqual(['/health', '/health?cross-redirect=1', '/health']);
    expect(leaks).toEqual([]);
  } finally { await new Promise<void>((resolve, reject) => target.close((error) => error ? reject(error) : resolve())); }
});


test('P09: built app signs in, discovers, signs out and loses session on reload', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('browser@example.invalid');
  await page.getByLabel('Password').fill('synthetic');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('browser-restaurant')).toBeVisible();
  const storage = await page.evaluate(async () => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), databases: await indexedDB.databases(), caches: await caches.keys(), cookies: document.cookie }));
  expect(storage).toEqual({ local: [], session: [], databases: [], caches: [], cookies: '' });
  await page.reload();
  const storageAfterReload = await page.evaluate(async () => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), databases: await indexedDB.databases(), caches: await caches.keys(), cookies: document.cookie }));
  expect(storageAfterReload).toEqual({ local: [], session: [], databases: [], caches: [], cookies: '' });
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByLabel('Email').fill('browser@example.invalid');
  await page.getByLabel('Password').fill('synthetic');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('browser-restaurant')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText('browser-restaurant')).toHaveCount(0);
});

test('P09: built app retries failed membership discovery', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('retry@example.invalid');
  await page.getByLabel('Password').fill('synthetic');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Could not load your restaurants.')).toBeVisible();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('You have no accessible restaurants.')).toBeVisible();
});

test('FS-05: manager renames and reopens, then employee sees the name read-only', async ({ page }) => {
  const id = '10000000-0000-0000-0000-000000000001';
  const read = ['restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
    'inventory:movements:read', 'notifications:read'];
  const manager = [...read, 'restaurant:update', 'inventory:ingredients:create',
    'inventory:ingredients:update', 'inventory:thresholds:update'];
  let name = 'Garden';
  await page.route('**/auth/token', route => route.fulfill({ json: {
    accessToken: route.request().postDataJSON().email, tokenType: 'Bearer', expiresIn: 60,
  } }));
  await page.route('**/me/restaurant-memberships', route => {
    const isManager = route.request().headers().authorization === 'Bearer manager@example.invalid';
    return route.fulfill({ json: [{ restaurantId: id, permissions: isManager ? manager : read }] });
  });
  await page.route('**/restaurants/' + id, route => {
    if (route.request().method() === 'PATCH') name = route.request().postDataJSON().name;
    return route.fulfill({ json: { restaurantId: id, name } });
  });
  async function open(role: string) {
    await page.getByLabel('Email').fill(role + '@example.invalid');
    await page.getByLabel('Password').fill('synthetic');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: id }).click();
  }
  await page.goto('/');
  await open('manager');
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Restaurant name').fill('Market');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Market' })).toBeVisible();
  const reload = page.waitForResponse(response => response.url().endsWith(id) && response.request().method() === 'GET');
  await page.getByRole('button', { name: id }).click();
  await reload;
  await expect(page.getByRole('heading', { name: 'Market' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await open('employee');
  await expect(page.getByRole('heading', { name: 'Market' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(0);
});
