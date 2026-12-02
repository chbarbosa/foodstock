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
});
