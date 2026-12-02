import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Global, Module, NotFoundException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import request from 'supertest';
import { PrismaClient } from '../../src/generated/prisma/client';
import type { InventoryUnit, Prisma } from '../../src/generated/prisma/client';
import { InventoryModule } from '../../src/inventory/inventory.module';
import { RESTAURANT_AUTHORIZATION } from '../../src/shared/authorization';
import type { Permission, RestaurantAuthorization } from '../../src/shared/authorization';

// From backend, run npm test -- --config test/inventory/jest.postgres.config.cjs.
// Supply the assigned DATABASE_URL and the matching @prisma/adapter-pg on Node's module path.
function assignedDatabase(): PrismaClient {
  if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env');
  const connectionString = process.env.DATABASE_URL;
  const url = URL.parse(connectionString ?? '');
  if (
    !connectionString || url?.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' ||
    url.port !== '5432' || url.pathname !== '/foodstock_inventory_test' ||
    url.username !== 'foodstock_inventory_runtime' || url.searchParams.get('schema') !== 'public'
  ) {
    throw new Error('Supply the assigned Inventory runtime DATABASE_URL via the environment or backend/.env.');
  }
  const requireAdapter = createRequire(__filename);
  const { PrismaPg } = requireAdapter('@prisma/adapter-pg') as {
    PrismaPg: new (
      config: { connectionString: string; max: number },
      options: { schema: string },
    ) => NonNullable<Prisma.PrismaClientOptions['adapter']>;
  };
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString, max: 1 }, { schema: 'public' }),
  });
}

const manager = '00000000-0000-0000-0000-000000000001';
const employee = '00000000-0000-0000-0000-000000000002';
const tenantA = '10000000-0000-0000-0000-000000000001';
const tenantB = '10000000-0000-0000-0000-000000000002';
const ingredientB = '20000000-0000-0000-0000-000000000002';
const nonexistent = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const collection = (tenant: string) => `/restaurants/${tenant}/ingredients`;
const bearer = ['Authorization', 'Bearer inventory-manager-fixture'] as const;
const employeeBearer = ['Authorization', 'Bearer inventory-employee-fixture'] as const;
const missing = { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' };

const fixtureName = 'Inventory-Fixture%_\\';
const fixtureId = (index: number) =>
  `f1000000-0000-0000-0000-${String(index).padStart(12, '0')}`;
const fixtureIds = Array.from({ length: 23 }, (_, index) => fixtureId(index));

async function seedIngredient(tx: Prisma.TransactionClient, id: string, name: string,
  unit: InventoryUnit, minimumStock: string) {
  await tx.$executeRaw`
    INSERT INTO public.ingredients (restaurant_id, id, name, unit, minimum_stock)
    VALUES (${tenantA}::uuid, ${id}::uuid, ${name}, ${unit}::public.inventory_unit, ${minimumStock}::numeric)
  `;
}

async function seedList(tx: Prisma.TransactionClient) {
  for (const [index, id] of fixtureIds.entries()) {
    await seedIngredient(tx, id, fixtureName, 'KG', '0.001');
    if (index < 2) {
      await tx.ingredient.update({
        where: { restaurantId_id: { restaurantId: tenantA, id } },
        data: { quantity: index === 0 ? '0.001' : '0.002' },
      });
    }
  }
  await seedIngredient(tx, fixtureId(23), 'Inventory-FixtureABC', 'KG', '0.001');
}

describe('Inventory module with assigned PostgreSQL', () => {
  let db: PrismaClient;
  let app: INestApplication;
  let prepare: ((tx: Prisma.TransactionClient) => Promise<void>) | undefined;
  let verify: ((tx: Prisma.TransactionClient) => Promise<void>) | undefined;
  const rollbackFixture = new Error('Roll back synthetic test fixtures');

  const authorization: RestaurantAuthorization = {
    async executeAuthorized<T>(userId: string, restaurantId: string,
      permission: Permission,
      operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
      let result!: T;
      try {
        return await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
          const allowed = (userId === manager && restaurantId === tenantA) ||
            (userId === employee && restaurantId === tenantB && permission === 'inventory:ingredients:read');
          if (!allowed) throw new NotFoundException(missing);
          await tx.$queryRaw`SELECT set_config('app.restaurant_id', ${restaurantId}, true)`;
          await prepare?.(tx);
          result = await operation(tx);
          await verify?.(tx);
          if (prepare || verify) throw rollbackFixture;
          return result;
        });
      } catch (error) {
        if (error === rollbackFixture) return result;
        throw error;
      }
    },
  };

  @Global()
  @Module({
    providers: [{ provide: RESTAURANT_AUTHORIZATION, useValue: authorization }],
    exports: [RESTAURANT_AUTHORIZATION],
  })
  class FixtureAuthorizationModule {}

  beforeAll(async () => {
    db = assignedDatabase();
    const [role] = await db.$queryRaw<{ restricted: boolean }[]>`
      SELECT NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT pg_has_role(r.oid, c.relowner, 'MEMBER')
        AND row_security_active(c.oid) AS restricted
      FROM pg_roles r CROSS JOIN pg_class c
      WHERE r.rolname = current_user AND c.oid = 'public.ingredients'::regclass
    `;
    expect(role?.restricted).toBe(true);
    const module = await Test.createTestingModule({
      imports: [FixtureAuthorizationModule, InventoryModule],
    }).compile();
    app = module.createNestApplication();
    app.use((req: { headers: { authorization?: string }; user?: { sub: string } }, _res: unknown, next: () => void) => {
      if (req.headers.authorization === bearer[1]) req.user = { sub: manager };
      if (req.headers.authorization === employeeBearer[1]) req.user = { sub: employee };
      next();
    });
    await app.init();
  });

  afterEach(() => { prepare = undefined; verify = undefined; });
  afterAll(async () => {
    await app?.close();
    await db?.$disconnect();
  });

  it('filters literally, counts before paging, and breaks name ties in the requested direction', async () => {
    prepare = seedList;
    const list = (params: Record<string, string | number> = {}) =>
      request(app.getHttpServer()).get(collection(tenantA)).set(...bearer)
        .query({ name: fixtureName.toLowerCase(), ...params }).expect(200);
    const contents = (ids: string[]) => ids.map((ingredientId) => expect.objectContaining({ ingredientId }));
    const first = await list();
    expect(first.body).toEqual({
      content: contents(fixtureIds.slice(0, 20)), page: 0, size: 20, totalElements: 23, totalPages: 2,
    });
    const last = await list({ page: 1 });
    expect(last.body.content).toEqual(contents(fixtureIds.slice(20)));
    const beyond = await list({ page: 2 });
    expect(beyond.body).toEqual({ content: [], page: 2, size: 20, totalElements: 23, totalPages: 2 });
    const descending = await list({ sort: 'name', direction: 'desc', size: 50 });
    expect(descending.body.content).toEqual(contents(fixtureIds.toReversed()));
    const low = await list({ lowStock: 'true' });
    expect(low.body.totalElements).toBe(22);
    expect(low.body.content[0]).toMatchObject({ ingredientId: fixtureId(0), quantity: '0.001', minimumStock: '0.001' });
    expect(low.body.content[1]).toMatchObject({ ingredientId: fixtureId(2), quantity: '0.000', minimumStock: '0.001' });
    const normal = await list({ lowStock: 'false' });
    expect(normal.body.totalElements).toBe(1);
    expect(normal.body.content).toEqual(contents([fixtureId(1)]));
    const empty = await list({ name: 'no such inventory fixture' });
    expect(empty.body).toEqual({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });
  }, 20_000);

  it('creates at zero, preserves precision, and leaves movement and event tables unchanged', async () => {
    const name = "Chef's maximum threshold fixture";
    verify = async (tx) => {
      const created = await tx.ingredient.findFirstOrThrow({ where: { restaurantId: tenantA, name } });
      const where = { restaurantId: tenantA, ingredientId: created.id };
      expect(created.minimumStock.toFixed(3)).toBe('999999999999.999');
      expect(await tx.stockMovement.count({ where })).toBe(0);
      expect(await tx.outboxEvent.count({ where })).toBe(0);
      expect(await tx.notification.count({ where })).toBe(0);
    };
    const response = await request(app.getHttpServer()).post(collection(tenantA)).set(...bearer)
      .send({ name, unit: 'L', minimumStock: '999999999999.999' }).expect(201);
    expect(response.body).toEqual({
      ingredientId: expect.any(String), restaurantId: tenantA, name, unit: 'L',
      quantity: '0.000', minimumStock: '999999999999.999',
    });
  });

  it('rejects an explicit quantity on insert with insufficient privilege', async () => {
    const outcome = await authorization.executeAuthorized(manager, tenantA, 'inventory:ingredients:create', async (tx) => {
      await tx.$executeRaw`
        INSERT INTO public.ingredients (restaurant_id, name, unit, minimum_stock, quantity)
        VALUES (${tenantA}::uuid, 'Explicit quantity fixture', 'KG', 0, 0)
      `;
      throw rollbackFixture;
    }).then(() => 'insert accepted', (error: unknown) => {
      if (!(error instanceof PrismaClientKnownRequestError)) return 'unexpected exception type';
      const adapterError = error.meta?.driverAdapterError as { cause?: { originalCode?: unknown } } | undefined;
      return adapterError?.cause?.originalCode === '42501' ? '42501' : 'unexpected SQLSTATE';
    });
    expect(outcome).toBe('42501');
  });

  it('renames only the ingredient name', async () => {
    const ingredientId = fixtureId(0);
    prepare = (tx) => seedIngredient(tx, ingredientId, fixtureName, 'G', '0.012');
    verify = async (tx) => {
      const where = { restaurantId: tenantA, ingredientId };
      expect(await tx.stockMovement.count({ where })).toBe(0);
      expect(await tx.outboxEvent.count({ where })).toBe(0);
      expect(await tx.notification.count({ where })).toBe(0);
    };
    await request(app.getHttpServer()).patch(`${collection(tenantA)}/${ingredientId}`).set(...bearer)
      .send({ name: 'Renamed fixture' })
      .expect(200, { ingredientId, restaurantId: tenantA, name: 'Renamed fixture',
        unit: 'G', quantity: '0.000', minimumStock: '0.012' });
  });

  it('allows employee reads and conceals denied, foreign, and missing resources alike', async () => {
    await request(app.getHttpServer()).get(`${collection(tenantB)}/${ingredientB}`).set(...employeeBearer)
      .expect(200, { ingredientId: ingredientB, restaurantId: tenantB, name: 'Rice',
        unit: 'KG', quantity: '1.000', minimumStock: '1.000' });
    await request(app.getHttpServer()).get(collection(tenantB)).set(...bearer).expect(404, missing);
    await request(app.getHttpServer()).post(collection(tenantB)).set(...employeeBearer)
      .send({ name: 'Denied fixture', unit: 'L', minimumStock: '0' }).expect(404, missing);
    await request(app.getHttpServer()).patch(`${collection(tenantB)}/${ingredientB}`).set(...employeeBearer)
      .send({ name: 'Denied fixture' }).expect(404, missing);
    for (const id of [ingredientB, nonexistent]) {
      await request(app.getHttpServer()).get(`${collection(tenantA)}/${id}`).set(...bearer).expect(404, missing);
      await request(app.getHttpServer()).patch(`${collection(tenantA)}/${id}`).set(...bearer)
        .send({ name: 'Denied fixture' }).expect(404, missing);
    }
  });

  it('clears both transaction contexts after commit and rollback on the same connection', async () => {
    const probe = async () => {
      const [row] = await db.$queryRaw<{ pid: number; user: string | null; restaurant: string | null }[]>`
        SELECT pg_backend_pid() AS pid, nullif(current_setting('app.user_id', true), '') AS "user",
          nullif(current_setting('app.restaurant_id', true), '') AS restaurant
      `;
      expect(await db.ingredient.count()).toBe(0);
      expect(await db.membership.count()).toBe(0);
      return row;
    };
    const before = await probe();
    expect(before).toMatchObject({ user: null, restaurant: null });
    await request(app.getHttpServer()).get(collection(tenantA)).set(...bearer).expect(200);
    expect(await probe()).toEqual(before);
    await request(app.getHttpServer()).get(collection(tenantA)).set(...bearer).query({ size: 51 }).expect(400);
    expect(await probe()).toEqual(before);
    await request(app.getHttpServer()).get(collection(tenantB)).set(...employeeBearer).expect(200);
    expect(await probe()).toEqual(before);
  });
});
