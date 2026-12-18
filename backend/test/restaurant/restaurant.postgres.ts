import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import request from 'supertest';
import { PrismaClient } from '../../src/generated/prisma/client';
import type { Prisma } from '../../src/generated/prisma/client';
import type { RestaurantAuthorization } from '../../src/shared/authorization';
import { managerBearer, managerId, restaurantA, restaurantB, startRestaurantApp } from './restaurant-http.fixture';

const missingId = '10000000-0000-0000-0000-000000000099';
const notFound = { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' };

function assignedDatabaseUrl(): string {
  if (!process.env.DATABASE_URL && existsSync('.env')) {
    process.loadEnvFile('.env');
  }
  const value = process.env.DATABASE_URL;
  if (!value || !URL.canParse(value)) {
    throw new Error('Set the assigned Restaurant runtime DATABASE_URL in the environment or backend/.env.');
  }
  const url = new URL(value);
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || url.port !== '5432' ||
      url.pathname !== '/foodstock_restaurant_test' || url.username !== 'foodstock_restaurant_runtime' ||
      url.searchParams.get('schema') !== 'public') {
    throw new Error('The PostgreSQL suite requires the assigned Restaurant loopback database and runtime login.');
  }
  url.search = '';
  return url.toString();
}

function createDatabase(): PrismaClient {
  const connectionString = assignedDatabaseUrl();
  type AdapterModule = {
    PrismaPg: new (config: { connectionString: string; max: number }) => NonNullable<Prisma.PrismaClientOptions['adapter']>;
  };
  const load = createRequire(__filename);
  try {
    const { PrismaPg } = load('@prisma/adapter-pg') as AdapterModule;
    return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 1 }) });
  } catch {
    throw new Error('Install the matching @prisma/adapter-pg in the local test environment to run this suite.');
  }
}

describe('Restaurant module with assigned PostgreSQL', () => {
  let database: PrismaClient;
  let app: INestApplication;
  let rollbackNextOperation = false;
  let operationBackend: number;

  function readContext(tx: Prisma.TransactionClient) {
    return tx.$queryRaw<[{ pid: number; userId: string | null; restaurantId: string | null }]>`
      SELECT pg_backend_pid() AS pid,
             nullif(current_setting('app.user_id', true), '') AS "userId",
             nullif(current_setting('app.restaurant_id', true), '') AS "restaurantId"`;
  }

  const authorization: RestaurantAuthorization = {
    async executeAuthorized(userId, restaurantId, permission, operation) {
      const allowed = userId === managerId && (
        (restaurantId === restaurantA && (permission === 'restaurant:read' || permission === 'restaurant:update')) ||
        (restaurantId === restaurantB && permission === 'restaurant:read')
      );
      if (!allowed) {
        throw new NotFoundException();
      }

      return database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
        await tx.$queryRaw`SELECT set_config('app.restaurant_id', ${restaurantId}, true)`;
        const [context] = await readContext(tx);
        operationBackend = context.pid;
        expect(context).toEqual({ pid: operationBackend, userId, restaurantId });
        const result = await operation(tx);
        if (rollbackNextOperation) {
          rollbackNextOperation = false;
          throw new ServiceUnavailableException();
        }
        return result;
      });
    },
  };

  beforeAll(async () => {
    database = createDatabase();
    const [role] = await database.$queryRaw<[{ name: string; superuser: boolean; bypass: boolean; ownsTable: boolean }]>`
      SELECT current_user::text AS name, rolsuper AS superuser, rolbypassrls AS bypass,
             pg_has_role(current_user, (SELECT relowner FROM pg_class
               WHERE oid = 'public.restaurants'::regclass), 'MEMBER') AS "ownsTable"
      FROM pg_roles WHERE rolname = current_user`;
    expect(role).toEqual({ name: 'foodstock_restaurant_runtime', superuser: false, bypass: false, ownsTable: false });
    app = await startRestaurantApp(authorization);
  });

  afterAll(async () => {
    await app?.close();
    await database?.$disconnect();
  });

  async function expectClearedContext() {
    await database.$transaction(async (tx) => {
      const [context] = await readContext(tx);
      expect(context).toEqual({ pid: operationBackend, userId: null, restaurantId: null });
      expect(await tx.restaurant.findMany()).toEqual([]);
      expect(await tx.restaurant.updateMany({ where: { id: restaurantA }, data: { name: 'Forbidden' } }))
        .toEqual({ count: 0 });
    });
  }

  it('commits authorized PATCH, rolls back on failure, and clears both contexts on connection reuse', async () => {
    const http = request(app.getHttpServer());
    const path = `/restaurants/${restaurantA}`;
    const original = await http.get(path).set('Authorization', managerBearer).expect(200);
    const name = 'Updated Restaurant Integration Fixture';
    try {
      await http.patch(path).set('Authorization', managerBearer).send({ name })
        .expect(200, { restaurantId: restaurantA, name });
      await expectClearedContext();
      await http.get(path).set('Authorization', managerBearer).expect(200, { restaurantId: restaurantA, name });

      rollbackNextOperation = true;
      await http.patch(path).set('Authorization', managerBearer).send({ name: 'Must Roll Back' }).expect(503);
      await expectClearedContext();
      await http.get(path).set('Authorization', managerBearer).expect(200, { restaurantId: restaurantA, name });
    } finally {
      rollbackNextOperation = false;
      await http.patch(path).set('Authorization', managerBearer).send({ name: original.body.name }).expect(200);
    }
  });

  it('denies cross-tenant writes and applies RLS even to an unfiltered query', async () => {
    const http = request(app.getHttpServer());
    const path = `/restaurants/${restaurantB}`;
    const original = await http.get(path).set('Authorization', managerBearer).expect(200);
    await http.patch(path).set('Authorization', managerBearer).send({ name: 'Forbidden' }).expect(404, notFound);
    await http.patch(path).set('Authorization', managerBearer).send({}).expect(404, notFound);
    await http.get(`/restaurants/${missingId}`).set('Authorization', managerBearer).expect(404, notFound);
    await authorization.executeAuthorized(managerId, restaurantA, 'restaurant:update', async (tx) => {
      expect(await tx.restaurant.findMany({ select: { id: true } })).toEqual([{ id: restaurantA }]);
      expect(await tx.restaurant.findUnique({ where: { id: restaurantB } })).toBeNull();
      expect(await tx.restaurant.updateMany({ where: { id: restaurantB }, data: { name: 'Forbidden' } }))
        .toEqual({ count: 0 });
    });
    await http.get(path).set('Authorization', managerBearer).expect(200, original.body);
  });

  it('P03 rejects a lone surrogate and clears both transaction contexts after rollback', async () => {
    const path = '/restaurants/' + restaurantA;
    const http = request(app.getHttpServer());
    const original = (await http.get(path).set('Authorization', managerBearer).expect(200)).body;
    await http.patch(path).set('Authorization', managerBearer).type('json')
      .send(JSON.stringify({ name: '\uD800' }))
      .expect(400, { code: 'VALIDATION_ERROR', message: 'The request is invalid.' });
    await expectClearedContext();
    await http.get(path).set('Authorization', managerBearer).expect(200, original);
  });

});
