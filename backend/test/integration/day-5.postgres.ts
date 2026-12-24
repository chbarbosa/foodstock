import { Socket } from 'node:net';
import { createInterface } from 'node:readline';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { issueAccessToken } from '../../src/identity/identity-tokens';
import { PERMISSIONS } from '../../src/shared/authorization';

const restaurantA = '10000000-0000-0000-0000-000000000001';
const restaurantB = '10000000-0000-0000-0000-000000000002';
const manager = '00000000-0000-0000-0000-000000000001';
const employee = '00000000-0000-0000-0000-000000000002';
const ingredientB = '20000000-0000-0000-0000-000000000002';
const a = `/restaurants/${restaurantA}`;
const b = `/restaurants/${restaurantB}`;
const notFound = { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' };
const employeePermissions = [
  'restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
  'inventory:movements:read', 'notifications:read',
];

function dedicatedDatabaseUrl(): string {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || !URL.canParse(connectionString)) {
    throw new Error('Set the dedicated Day 5 runtime DATABASE_URL before running this suite.');
  }
  const url = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['localhost', '127.0.0.1'].includes(url.hostname) ||
    url.pathname !== '/foodstock_integration_test' || url.username !== 'foodstock_integration_runtime' ||
    [...url.searchParams].some(([key, value]) => key !== 'schema' || value !== 'public')) {
    throw new Error('Use the local foodstock_integration_test database and foodstock_integration_runtime login.');
  }
  return connectionString;
}

async function verifyRuntimeDatabase(connectionString: string) {
  const db = new Client({ connectionString, connectionTimeoutMillis: 2_000 });
  try {
    await db.connect();
    const { rows } = await db.query<{ restricted: boolean }>(`
      SELECT current_database() = 'foodstock_integration_test'
        AND current_user = 'foodstock_integration_runtime'
        AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_roles p
          WHERE (p.rolsuper OR p.rolbypassrls OR p.rolcreaterole OR p.rolcreatedb)
            AND pg_has_role(r.oid, p.oid, 'MEMBER'))
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_class c
          WHERE c.oid IN ('public.memberships'::regclass, 'public.restaurants'::regclass, 'public.ingredients'::regclass)
            AND (NOT row_security_active(c.oid) OR pg_has_role(r.oid, c.relowner, 'MEMBER')))
        AND NOT has_column_privilege(current_user, 'public.users', 'password_hash', 'SELECT') AS restricted
      FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`);
    expect(rows).toEqual([{ restricted: true }]);
  } finally {
    await db.end();
  }
}

function expiredToken(secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: manager, exp: Math.floor(Date.now() / 1000) - 60 }))
    .toString('base64url');
  const input = `${header}.${payload}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}

describe('Day 5 full application against dedicated PostgreSQL', () => {
  let app: INestApplication;
  let managerBearer: string;
  let employeeBearer: string;
  const secret = randomBytes(32).toString('base64url');
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    await verifyRuntimeDatabase(dedicatedDatabaseUrl());
    jest.replaceProperty(process, 'env', { ...process.env, JWT_SECRET: secret });
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    managerBearer = `Bearer ${issueAccessToken(manager).accessToken}`;
    employeeBearer = `Bearer ${issueAccessToken(employee).accessToken}`;
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('signs in against PostgreSQL and uses the issued JWT on both modules', async () => {
    const password = process.env.FOODSTOCK_IDENTITY_TEST_PASSWORD;
    if (!password) throw new Error('Set FOODSTOCK_IDENTITY_TEST_PASSWORD for the synthetic manager fixture.');
    const { body } = await http().post('/auth/token')
      .send({ email: 'manager@example.invalid', password }).expect(200);
    expect(typeof body.accessToken === 'string' && body.accessToken.length > 0).toBe(true);
    expect(body.tokenType).toBe('Bearer');
    expect(body.expiresIn).toBeGreaterThan(0);
    const bearer = `Bearer ${body.accessToken}`;
    await http().get(a).set('Authorization', bearer).expect(200);
    await http().get(`${a}/ingredients`).set('Authorization', bearer).expect(200);
  });

  it.each([a, `${a}/ingredients`])('challenges missing, invalid and expired JWTs on %s', async (path) => {
    const unauthenticated = { code: 'UNAUTHENTICATED', message: 'Authentication required.' };
    await http().get(path).set('X-User-Id', manager).expect('WWW-Authenticate', 'Bearer').expect(401, unauthenticated);
    const [header, payload, signature] = managerBearer.slice('Bearer '.length).split('.');
    const badSignature = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    for (const token of ['invalid', `${header}.${payload}.${badSignature}`, expiredToken(secret)]) {
      await http().get(path).set('Authorization', `Bearer ${token}`)
        .expect('WWW-Authenticate', 'Bearer').expect(401, unauthenticated);
    }
  });

  describe('Committed permission changes with one valid JWT', () => {
    type State = {
      restaurants: { id: string; name: string }[];
      roles: { user_id: string; restaurant_id: string; role: string }[];
    };
    let channel: Socket;
    let replies: AsyncIterator<string>;

    beforeAll(() => {
      if (process.env.FOODSTOCK_FIXTURE_CHANNEL !== '3') {
        throw new Error('Run via infrastructure/postgres/ci.sh with the disposable fixture operator.');
      }
      channel = new Socket({ fd: 3, readable: true, writable: true });
      replies = createInterface({ input: channel })[Symbol.asyncIterator]();
    });

    afterAll(() => { channel?.end(); });

    async function fixture(command: 'save' | 'snapshot' | 'downgrade' | 'revoke' | 'restore'): Promise<State> {
      channel.write(command + '\n');
      const reply = await replies.next();
      if (reply.done || reply.value === 'null') throw new Error(`Fixture operation failed: ${command}`);
      return JSON.parse(reply.value);
    }

    it.each([
      ['FS04-01', 'downgrade'],
      ['FS04-02', 'revoke'],
    ] as const)('%s denies the next PATCH after %s', async (_, change) => {
      const original = await fixture('save');
      try {
        const password = process.env.FOODSTOCK_IDENTITY_TEST_PASSWORD;
        const { body } = await http().post('/auth/token')
          .send({ email: 'manager@example.invalid', password }).expect(200);
        const bearer = `Bearer ${body.accessToken}`;
        const name = `Allowed ${randomUUID()}`;
        const patch = (name: string) => http().patch(a).set('Authorization', bearer).send({ name });
        const get = (path: string) => http().get(path).set('Authorization', bearer);
        await patch(name).expect(200, { restaurantId: restaurantA, name });

        // FS06-09: establish tenant-scoped rows and counts before changing the grant.
        const listA = `${a}/ingredients`;
        const flourPage = {
          content: [{
            restaurantId: restaurantA, ingredientId: '20000000-0000-0000-0000-000000000001',
            name: 'Flour', unit: 'KG', quantity: '1.000', minimumStock: '1.000',
          }],
          page: 0, size: 20, totalElements: 1, totalPages: 1,
        };
        await get(listA).expect(200, flourPage);
        const invalidFilter = '?lowStock=invalid';
        await get(listA + invalidFilter).expect(400, {
          code: 'VALIDATION_ERROR', message: 'The request is invalid.',
        });

        const baseline = await fixture('snapshot');
        expect(baseline).toEqual({
          ...original,
          restaurants: [{ ...original.restaurants[0], name }, original.restaurants[1]],
        });

        const [roleA, roleB] = original.roles;
        const downgraded = change === 'downgrade';
        expect(await fixture(change)).toEqual({
          restaurants: baseline.restaurants,
          roles: downgraded ? [{ ...roleA, role: 'EMPLOYEE' }, roleB] : [roleB],
        });

        await patch(`Denied ${randomUUID()}`).expect(404, notFound);
        expect((await fixture('snapshot')).restaurants).toEqual(baseline.restaurants);
        if (downgraded) {
          await get(a).expect(200, { restaurantId: restaurantA, name });
          await get(listA).expect(200, flourPage);
        } else {
          await get(a).expect(404, notFound);
          // The original bearer also belongs to B. Use the B-only employee as
          // the unrelated caller for A, and keep the original bearer for revocation.
          const missingList = `/restaurants/${randomUUID()}/ingredients`;
          for (const suffix of ['', invalidFilter]) {
            await get(listA + suffix).expect(404, notFound);
            await get(missingList + suffix).expect(404, notFound);
            await http().get(listA + suffix).set('Authorization', employeeBearer).expect(404, notFound);
          }
        }
        await get('/me/restaurant-memberships').expect(200, [
          ...(downgraded ? [{ restaurantId: restaurantA, permissions: employeePermissions }] : []),
          { restaurantId: restaurantB, permissions: employeePermissions },
        ]);
        await get(b).expect(200, { restaurantId: restaurantB, name: baseline.restaurants[1].name });
      } finally {
        expect(await fixture('restore')).toEqual(original);
      }
    });
  });

  it('discovers the role per tenant and permits employee reads', async () => {
    await http().get('/me/restaurant-memberships').set('Authorization', managerBearer)
      .expect(200, [
        { restaurantId: restaurantA, permissions: PERMISSIONS },
        { restaurantId: restaurantB, permissions: employeePermissions },
      ]);
    await http().get('/me/restaurant-memberships').set('Authorization', employeeBearer)
      .expect(200, [{ restaurantId: restaurantB, permissions: employeePermissions }]);
    await http().get(b).set('Authorization', employeeBearer).expect(200);
    await http().get(`${b}/ingredients/${ingredientB}`).set('Authorization', employeeBearer).expect(200);
  });

  it('enforces RLS on unfiltered reads and clears context after commit and rollback', async () => {
    const db = new Client({ connectionString: dedicatedDatabaseUrl(), connectionTimeoutMillis: 2_000 });
    const readVisibleIds = async () => {
      const memberships = await db.query<{ user_id: string }>('SELECT DISTINCT user_id FROM public.memberships');
      const restaurants = await db.query<{ id: string }>('SELECT id FROM public.restaurants');
      const ingredients = await db.query<{ restaurant_id: string }>('SELECT DISTINCT restaurant_id FROM public.ingredients');
      return {
        users: memberships.rows.map(({ user_id }) => user_id),
        restaurants: restaurants.rows.map(({ id }) => id),
        ingredientTenants: ingredients.rows.map(({ restaurant_id }) => restaurant_id),
      };
    };
    const empty = { users: [], restaurants: [], ingredientTenants: [] };
    try {
      await db.connect();
      expect(await readVisibleIds()).toEqual(empty);
      for (const [user, restaurant, finish] of [[manager, restaurantA, 'COMMIT'], [employee, restaurantB, 'ROLLBACK']]) {
        await db.query('BEGIN READ ONLY');
        await db.query("SELECT pg_catalog.set_config('app.user_id', $1, true)", [user]);
        expect(await readVisibleIds()).toEqual({ ...empty, users: [user] });
        await db.query("SELECT pg_catalog.set_config('app.restaurant_id', $1, true)", [restaurant]);
        expect(await readVisibleIds()).toEqual({
          users: [user], restaurants: [restaurant], ingredientTenants: [restaurant],
        });
        await db.query(finish);
        expect(await readVisibleIds()).toEqual(empty);
      }
    } finally {
      await db.end();
    }
  });

  it('denies absent memberships, manager-only changes and foreign ingredient IDs with the same 404', async () => {
    const restaurant = await http().get(b).set('Authorization', employeeBearer).expect(200);
    const ingredient = await http().get(`${b}/ingredients/${ingredientB}`).set('Authorization', employeeBearer).expect(200);
    await http().get(a).set('Authorization', employeeBearer).expect(404, notFound);
    await http().get(`${a}/ingredients`).set('Authorization', employeeBearer).expect(404, notFound);
    await http().patch(b).set('Authorization', managerBearer).send({ name: 'Denied fixture' }).expect(404, notFound);
    await http().post(`${b}/ingredients`).set('Authorization', managerBearer)
      .send({ name: 'Denied fixture', unit: 'KG', minimumStock: '0' }).expect(404, notFound);
    await http().patch(`${b}/ingredients/${ingredientB}`).set('Authorization', managerBearer)
      .send({ name: 'Denied fixture' }).expect(404, notFound);
    for (const id of [ingredientB, randomUUID()]) {
      await http().get(`${a}/ingredients/${id}`).set('Authorization', managerBearer).expect(404, notFound);
      await http().patch(`${a}/ingredients/${id}`).set('Authorization', managerBearer)
        .send({ name: 'Denied fixture' }).expect(404, notFound);
    }
    await http().get(b).set('Authorization', employeeBearer).expect(200, restaurant.body);
    await http().get(`${b}/ingredients/${ingredientB}`).set('Authorization', employeeBearer).expect(200, ingredient.body);
    const { body: page } = await http().get(`${b}/ingredients`).set('Authorization', employeeBearer)
      .query({ name: 'Denied fixture' }).expect(200);
    expect(page.totalElements).toBe(0);
  });

  it('persists authorized restaurant and ingredient changes and lists only the authorized tenant', async () => {
    const { body: original } = await http().get(a).set('Authorization', managerBearer).expect(200);
    const name = `Day 5 ${randomUUID()}`;
    try {
      await http().patch(a).set('Authorization', managerBearer).send({ name })
        .expect(200, { restaurantId: restaurantA, name });
      await http().get(a).set('Authorization', managerBearer).expect(200, { restaurantId: restaurantA, name });
    } finally {
      await http().patch(a).set('Authorization', managerBearer).send({ name: original.name }).expect(200, original);
    }

    const { body: created } = await http().post(`${a}/ingredients`).set('Authorization', managerBearer)
      .send({ name, unit: 'KG', minimumStock: '0.012' }).expect(201);
    expect(created).toEqual({
      ingredientId: expect.any(String), restaurantId: restaurantA, name, unit: 'KG',
      quantity: '0.000', minimumStock: '0.012',
    });
    const path = `${a}/ingredients/${created.ingredientId}`;
    const renamed = { ...created, name: `${name} renamed` };
    await http().patch(path).set('Authorization', managerBearer).send({ name: renamed.name }).expect(200, renamed);
    await http().get(path).set('Authorization', managerBearer).expect(200, renamed);
    const { body: page } = await http().get(`${a}/ingredients`).set('Authorization', managerBearer)
      .query({ name }).expect(200);
    expect(page).toMatchObject({ content: [renamed], totalElements: 1 });
    await http().get(`${b}/ingredients/${created.ingredientId}`).set('Authorization', managerBearer).expect(404, notFound);
  });

  it('P01/P02/P03/S01 validates Unicode through the real application and committed database', async () => {
    const password = process.env.FOODSTOCK_IDENTITY_TEST_PASSWORD;
    if (!password) throw new Error('Set the synthetic manager fixture password.');
    const signedIn = await http().post('/auth/token')
      .send({ email: 'manager@example.invalid', password }).expect(200);
    const bearer = 'Bearer ' + signedIn.body.accessToken;
    const collection = a + '/ingredients';
    const prefix = 'F06 ' + randomUUID();
    const fragment = prefix + ' \uD83C\uDF4B%_\\';
    const oldName = prefix + ' OLD \uD83C\uDF4B e\u0301';
    const name = fragment + ' e\u0301 ';
    const restaurantName = ' '.concat('\uD83C\uDF4B'.repeat(118), 'x');
    const invalid = { code: 'VALIDATION_ERROR', message: 'The request is invalid.' };
    const original = (await http().get(a).set('Authorization', bearer).expect(200)).body;

    const database = new Client({ connectionString: dedicatedDatabaseUrl(), connectionTimeoutMillis: 2_000 });
    const snapshot = async (ingredientId: string, tenant = restaurantA) => {
      await database.query('BEGIN READ ONLY');
      try {
        await database.query("SELECT pg_catalog.set_config('app.user_id', $1, true)", [manager]);
        await database.query("SELECT pg_catalog.set_config('app.restaurant_id', $1, true)", [tenant]);
        const restaurant = await database.query('SELECT name FROM public.restaurants WHERE id = $1', [tenant]);
        const ingredient = await database.query(
          'SELECT name, unit, quantity::text, minimum_stock::text FROM public.ingredients WHERE id = $1', [ingredientId],
        );
        const counts = await database.query(
          'SELECT (SELECT count(*) FROM public.ingredients) AS ingredients, ' +
          '(SELECT count(*) FROM public.stock_movements) AS movements, ' +
          '(SELECT count(*) FROM public.outbox_events) AS events, ' +
          '(SELECT count(*) FROM public.notifications) AS notifications',
        );
        return { restaurant: restaurant.rows, ingredient: ingredient.rows, counts: counts.rows };
      } finally {
        await database.query('ROLLBACK');
      }
    };
    const create = async (path: string, value: string) => {
      const response = await http().post(path).set('Authorization', bearer)
        .send({ name: value, unit: 'KG', minimumStock: '0.012' }).expect(201);
      expect(response.body).toMatchObject({ name: value, unit: 'KG', minimumStock: '0.012', quantity: '0.000' });
      return response.body;
    };

    await database.connect();
    try {
      const initial = await snapshot(randomUUID());
      const created = await create(collection, oldName);
      const path = collection + '/' + created.ingredientId;
      await http().get(path).set('Authorization', bearer).expect(200, created);
      const before = await snapshot(created.ingredientId);
      expect(before.counts).toEqual([{
        ...initial.counts[0], ingredients: String(Number(initial.counts[0].ingredients) + 1),
      }]);
      expect(before.ingredient).toEqual([{ name: oldName, unit: 'KG', quantity: '0.000', minimum_stock: '0.012' }]);

      await http().patch(a).set('Authorization', bearer).send({ name: restaurantName })
        .expect(200, { restaurantId: restaurantA, name: restaurantName });
      await http().get(a).set('Authorization', bearer).expect(200, { restaurantId: restaurantA, name: restaurantName });
      const renamed = { ...created, name };
      await http().patch(path).set('Authorization', bearer).send({ name }).expect(200, renamed);
      await http().get(path).set('Authorization', bearer).expect(200, renamed);
      const afterRename = await snapshot(created.ingredientId);
      expect(afterRename.restaurant).toEqual([{ name: restaurantName }]);
      expect(afterRename.ingredient).toEqual([{ ...before.ingredient[0], name }]);
      expect(afterRename.counts).toEqual(before.counts);

      const matching = await create(collection, fragment + ' second');
      await create(collection, prefix + ' \uD83C\uDF4Babc');
      // Seed a synthetic foreign control row using the dedicated test runtime role.
      // The application's manager has read-only access to B and cannot create it by HTTP.
      await database.query('BEGIN');
      try {
        await database.query("SELECT pg_catalog.set_config('app.user_id', $1, true)", [employee]);
        await database.query("SELECT pg_catalog.set_config('app.restaurant_id', $1, true)", [restaurantB]);
        await database.query(
          "INSERT INTO public.ingredients (restaurant_id, name, unit, minimum_stock) VALUES ($1, $2, 'KG', 0)",
          [restaurantB, fragment + ' foreign'],
        );
        await database.query('COMMIT');
      } catch (error) {
        await database.query('ROLLBACK');
        throw error;
      }
      const list = (page: number) => http().get(collection).set('Authorization', bearer)
        .query({ name: fragment.toUpperCase(), size: 1, page }).expect(200);
      const first = (await list(0)).body;
      const second = (await list(1)).body;
      expect(first).toMatchObject({ page: 0, size: 1, totalElements: 2, totalPages: 2 });
      expect(second).toMatchObject({ page: 1, size: 1, totalElements: 2, totalPages: 2 });
      expect([...first.content, ...second.content]).toEqual(expect.arrayContaining([renamed, matching]));
      expect([...first.content, ...second.content]).toHaveLength(2);
      expect((await list(2)).body).toEqual({ content: [], page: 2, size: 1, totalElements: 2, totalPages: 2 });
      expect((await http().get(collection).set('Authorization', bearer)
        .query({ name: oldName }).expect(200)).body.totalElements).toBe(0);

      const beforeInvalid = await snapshot(created.ingredientId);
      const beforeDeniedB = await snapshot(ingredientB, restaurantB);
      for (const malformed of ['\uD800', '\uDC00', '\uDC00\uD800', 'x\uD800\uDC00\uDC00']) {
        const body = JSON.stringify({ name: malformed });
        await http().patch(a).set('Authorization', bearer).type('json').send(body).expect(400, invalid);
        await http().patch(path).set('Authorization', bearer).type('json').send(body).expect(400, invalid);
        await http().post(collection).set('Authorization', bearer).type('json')
          .send(JSON.stringify({ name: malformed, unit: 'KG', minimumStock: '0' })).expect(400, invalid);
      }
      const malformedBody = JSON.stringify({ name: '\uD800' });
      const malformedCreate = JSON.stringify({ name: '\uD800', unit: 'KG', minimumStock: '0' });
      const unauthenticated = { code: 'UNAUTHENTICATED', message: 'Authentication required.' };
      for (const token of ['', 'Bearer invalid']) {
        await http().patch(a).set('Authorization', token).type('json').send(malformedBody)
          .expect('WWW-Authenticate', 'Bearer').expect(401, unauthenticated);
        await http().patch(path).set('Authorization', token).type('json').send(malformedBody)
          .expect('WWW-Authenticate', 'Bearer').expect(401, unauthenticated);
        await http().post(collection).set('Authorization', token).type('json').send(malformedCreate)
          .expect('WWW-Authenticate', 'Bearer').expect(401, unauthenticated);
      }
      const missing = '/restaurants/' + randomUUID();
      const deniedCases = [
        { restaurant: a, ingredient: created.ingredientId, token: employeeBearer },
        { restaurant: b, ingredient: ingredientB, token: employeeBearer },
        { restaurant: missing, ingredient: randomUUID(), token: bearer },
      ];
      for (const denied of deniedCases) {
        for (const value of ['\uD800', 'valid denied name']) {
          await http().patch(denied.restaurant).set('Authorization', denied.token)
            .type('json').send(JSON.stringify({ name: value })).expect(404, notFound);
          await http().post(denied.restaurant + '/ingredients').set('Authorization', denied.token)
            .type('json').send(JSON.stringify({ name: value, unit: 'KG', minimumStock: '0' })).expect(404, notFound);
          await http().patch(denied.restaurant + '/ingredients/' + denied.ingredient).set('Authorization', denied.token)
            .type('json').send(JSON.stringify({ name: value })).expect(404, notFound);
        }
      }
      for (const restaurant of [a, missing]) {
        await http().get(restaurant + '/ingredients').set('Authorization', employeeBearer)
          .query({ name: '\0' }).expect(404, notFound);
      }
      expect(await snapshot(created.ingredientId)).toEqual(beforeInvalid);
      expect(await snapshot(ingredientB, restaurantB)).toEqual(beforeDeniedB);
      await http().get(path).set('Authorization', bearer).expect(200, renamed);
      await http().get(a).set('Authorization', bearer).expect(200, { restaurantId: restaurantA, name: restaurantName });
    } finally {
      try {
        await http().patch(a).set('Authorization', bearer).send({ name: original.name }).expect(200, original);
      } finally {
        await database.end();
      }
    }
  }, 30_000);

});
