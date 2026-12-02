import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { createIdentityClient, IdentityDatabase } from '../../src/identity/identity-database';
import { issueAccessToken } from '../../src/identity/identity-tokens';
import { IdentityModule } from '../../src/identity/identity.module';
import { PERMISSIONS, RESTAURANT_AUTHORIZATION } from '../../src/shared/authorization';
import type { RestaurantAuthorization } from '../../src/shared/authorization';

const MANAGER = '00000000-0000-0000-0000-000000000001';
const EMPLOYEE = '00000000-0000-0000-0000-000000000002';
const A = '10000000-0000-0000-0000-000000000001';
const B = '10000000-0000-0000-0000-000000000002';
const employeePermissions = [
  'restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
  'inventory:movements:read', 'notifications:read',
];

function assignedDatabaseUrl(): string {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required for assigned PostgreSQL testing.');
  let target: URL;
  try {
    target = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL is invalid.');
  }
  if (!['postgresql:', 'postgres:'].includes(target.protocol) ||
    !['localhost', '127.0.0.1'].includes(target.hostname) || target.port !== '5432' ||
    target.username !== 'foodstock_identity_runtime' || target.pathname !== '/foodstock_identity_test' ||
    [...target.searchParams].some(([key, value]) => key !== 'schema' || value !== 'public')) {
    throw new Error('Use the assigned Identity runtime login and database on localhost:5432.');
  }
  return connectionString;
}

// Run with `npm test -- --config test/identity/jest.postgres.config.cjs` from backend/.
// Pass DATABASE_URL and the seeded manager's FOODSTOCK_IDENTITY_TEST_PASSWORD in the process environment.
describe('Identity against assigned PostgreSQL', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let authorization: RestaurantAuthorization;
  let backendPid: number;

  async function checkConnection(tx: Prisma.TransactionClient) {
    const [{ pid }] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    expect(pid).toBe(backendPid);
  }

  async function expectNoContext() {
    await db.$transaction(async (tx) => {
      await checkConnection(tx);
      const [context] = await tx.$queryRaw<{ userId: string | null; restaurantId: string | null }[]>`
        SELECT nullif(current_setting('app.user_id', true), '') AS "userId",
               nullif(current_setting('app.restaurant_id', true), '') AS "restaurantId"
      `;
      expect(context).toEqual({ userId: null, restaurantId: null });
      expect(await tx.membership.findMany()).toEqual([]);
      expect(await tx.restaurant.findMany()).toEqual([]);
    });
  }

  beforeAll(async () => {
    db = createIdentityClient(assignedDatabaseUrl(), 1);
    const [session] = await db.$queryRaw<{ role: string; db: string; pid: number; privileged: boolean }[]>`
      SELECT current_user::text AS role, current_database() AS db, pg_backend_pid() AS pid,
        (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR
         has_table_privilege(current_user, 'public.users', 'SELECT') OR
         EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relowner = pg_roles.oid)
        ) AS privileged
      FROM pg_roles WHERE rolname = current_user
    `;
    expect(session).toMatchObject({ role: 'foodstock_identity_runtime', db: 'foodstock_identity_test', privileged: false });
    backendPid = session.pid;

    jest.replaceProperty(process, 'env', { ...process.env, JWT_SECRET: randomBytes(32).toString('base64url') });
    const testingModule = await Test.createTestingModule({ imports: [IdentityModule] })
      .overrideProvider(IdentityDatabase).useValue({ getClient: () => db }).compile();
    authorization = testingModule.get(RESTAURANT_AUTHORIZATION);
    app = testingModule.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
    jest.restoreAllMocks();
  });

  it('signs in via the restricted function and discovers each subject’s current grants', async () => {
    const password = process.env.FOODSTOCK_IDENTITY_TEST_PASSWORD;
    if (!password) throw new Error('FOODSTOCK_IDENTITY_TEST_PASSWORD must contain the seeded manager test password.');
    const { body } = await request(app.getHttpServer()).post('/auth/token')
      .send({ email: '  MANAGER@example.invalid ', password }).expect(200);
    await request(app.getHttpServer()).get('/me/restaurant-memberships')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .expect(200, [{ restaurantId: A, permissions: PERMISSIONS }, { restaurantId: B, permissions: employeePermissions }]);

    for (const [user, expected] of [[EMPLOYEE, [{ restaurantId: B, permissions: employeePermissions }]],
      [randomUUID(), []]] as const) {
      await request(app.getHttpServer()).get('/me/restaurant-memberships')
        .set('Authorization', `Bearer ${issueAccessToken(user).accessToken}`).expect(200, expected);
    }

    for (const email of ['manager@example.invalid', `${randomUUID()}@example.invalid`]) {
      const response = await request(app.getHttpServer()).post('/auth/token')
        .send({ email, password: randomUUID() })
        .expect(400, { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials.' });
      expect(response.headers['www-authenticate']).toBeUndefined();
    }
  });

  it('denies unknown, non-member, and insufficient-permission requests before the callback', async () => {
    const callback = jest.fn();
    for (const [user, restaurantId] of [[EMPLOYEE, A], [MANAGER, B], [MANAGER, randomUUID()]]) {
      await expect(authorization.executeAuthorized(user, restaurantId, 'restaurant:update', callback))
        .rejects.toMatchObject({ status: 404, response: { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' } });
    }
    expect(callback).not.toHaveBeenCalled();
    await expectNoContext();
  });

  it('isolates both contexts on the same connection after commit and rollback', async () => {
    await expectNoContext();
    const originalName = await authorization.executeAuthorized(MANAGER, A, 'restaurant:read', async (tx) => {
      await checkConnection(tx);
      expect((await tx.membership.findMany()).map(({ userId }) => userId)).toEqual([MANAGER, MANAGER]);
      const restaurants = await tx.restaurant.findMany();
      expect(restaurants.map(({ id }) => id)).toEqual([A]);
      return restaurants[0].name;
    });
    await expectNoContext();

    const rollback = new Error('synthetic operation failure');
    await expect(authorization.executeAuthorized(MANAGER, A, 'restaurant:update', async (tx) => {
      await checkConnection(tx);
      await tx.restaurant.update({ where: { id: A }, data: { name: `rollback-${randomUUID()}` } });
      throw rollback;
    })).rejects.toBe(rollback);
    await expectNoContext();

    await authorization.executeAuthorized(EMPLOYEE, B, 'restaurant:read', async (tx) => {
      await checkConnection(tx);
      const memberships = await tx.membership.findMany();
      expect(memberships).toMatchObject([{ userId: EMPLOYEE, restaurantId: B, role: 'EMPLOYEE' }]);
      expect((await tx.restaurant.findMany()).map(({ id }) => id)).toEqual([B]);
    });
    await expect(authorization.executeAuthorized(MANAGER, A, 'restaurant:read', async (tx) => {
      const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: A } });
      return restaurant.name;
    })).resolves.toBe(originalName);
  });

  it('denies RLS access without valid user or tenant settings', async () => {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_catalog.set_config('app.user_id', 'invalid', true),
        pg_catalog.set_config('app.restaurant_id', 'invalid', true)`;
      expect(await tx.membership.findMany()).toEqual([]);
      expect(await tx.restaurant.findMany()).toEqual([]);
    });
  });
});
