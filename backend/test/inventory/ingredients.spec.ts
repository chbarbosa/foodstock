import { Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Decimal, PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import request from 'supertest';
import type { Prisma } from '../../src/generated/prisma/client';
import { IdentityJwtGuard } from '../../src/identity/identity-authentication';
import { InventoryModule } from '../../src/inventory/inventory.module';
import { RESTAURANT_AUTHORIZATION } from '../../src/shared/authorization';
import type { RestaurantAuthorization } from '../../src/shared/authorization';
import { fixtureIdentityGuard } from '../support/identity-guard.fixture';

describe('Inventory HTTP with fixture authorization', () => {
  const userId = '00000000-0000-0000-0000-000000000001';
  const restaurantId = '10000000-0000-0000-0000-000000000001';
  const otherRestaurant = '10000000-0000-0000-0000-000000000002';
  const ingredientId = '20000000-0000-0000-0000-000000000001';
  const path = `/restaurants/${restaurantId}/ingredients`;
  const row = { id: ingredientId, restaurantId, name: 'Flour', unit: 'KG',
    quantity: new Decimal('0'), minimumStock: new Decimal('999999999999.999') };
  const tx = {
    $queryRaw: jest.fn<Promise<unknown>, [TemplateStringsArray, ...unknown[]]>()
      .mockResolvedValue([{ total: BigInt(0), content: [] }]),
    ingredient: {
      findUnique: jest.fn().mockResolvedValue(row),
      updateManyAndReturn: jest.fn().mockResolvedValue([{ ...row, name: 'Bread flour' }]),
    },
  };
  const execute = jest.fn(async (
    _user: string,
    tenant: string,
    _permission: string,
    operation: (client: Prisma.TransactionClient) => Promise<unknown>,
  ) => {
    if (tenant !== restaurantId) throw new NotFoundException('Denied fixture grant');
    return operation(tx as unknown as Prisma.TransactionClient);
  });
  const authorization: RestaurantAuthorization = {
    executeAuthorized: execute as RestaurantAuthorization['executeAuthorized'],
  };
  const bearer = ['Authorization', 'Bearer synthetic-inventory-test'] as const;
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [InventoryModule] })
      .overrideProvider(RESTAURANT_AUTHORIZATION).useValue(authorization)
      .overrideGuard(IdentityJwtGuard).useValue(fixtureIdentityGuard(new Map([[bearer[1], userId]])))
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => app?.close());


  it('requires a verified principal without reaching the authorization provider', async () => {
    await request(app.getHttpServer()).get(path).set('X-User-Id', userId)
      .expect('WWW-Authenticate', 'Bearer')
      .expect(401, { code: 'UNAUTHENTICATED', message: 'Authentication required.' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('lists and retrieves with the read grant and tenant-scoped lookup', async () => {
    await request(app.getHttpServer()).get(path).set(...bearer)
      .expect(200, { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });
    await request(app.getHttpServer()).get(`${path}/${ingredientId}`).set(...bearer)
      .expect(200, { ingredientId, restaurantId, name: 'Flour', unit: 'KG',
        quantity: '0.000', minimumStock: '999999999999.999' });
    expect(execute).toHaveBeenCalledTimes(2);
    for (const call of execute.mock.calls) {
      expect(call).toEqual([userId, restaurantId, 'inventory:ingredients:read', expect.any(Function)]);
    }
    expect(tx.ingredient.findUnique).toHaveBeenCalledWith({
      where: { restaurantId_id: { restaurantId, id: ingredientId } },
    });
  });

  it('uses explicit write grants and persists only approved fields', async () => {
    const body = { name: 'Flour', unit: 'KG', minimumStock: '999999999999.999' };
    tx.$queryRaw.mockResolvedValueOnce([row]);
    await request(app.getHttpServer()).post(path).set(...bearer).send(body)
      .expect(201, { ingredientId, restaurantId, ...body, quantity: '0.000' });
    await request(app.getHttpServer()).patch(`${path}/${ingredientId}`).set(...bearer)
      .send({ name: 'Bread flour' }).expect(200);
    expect(execute).toHaveBeenNthCalledWith(1, userId, restaurantId, 'inventory:ingredients:create', expect.any(Function));
    expect(execute).toHaveBeenNthCalledWith(2, userId, restaurantId, 'inventory:ingredients:update', expect.any(Function));
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledWith(expect.any(Array), restaurantId, body.name, body.unit, body.minimumStock);
    const [insert] = tx.$queryRaw.mock.calls[0][0];
    expect(insert).toContain('INSERT INTO public.ingredients (restaurant_id, name, unit, minimum_stock)');
    expect(tx.ingredient.updateManyAndReturn).toHaveBeenCalledWith({
      where: { restaurantId, id: ingredientId },
      data: { name: 'Bread flour' },
    });
  });

  it('checks a valid tenant before validating operation inputs', async () => {
    await request(app.getHttpServer()).patch(`/restaurants/${otherRestaurant}/ingredients/invalid`)
      .set(...bearer).send({ quantity: '1' })
      .expect(404, { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' });
    await request(app.getHttpServer()).patch(`${path}/${ingredientId}`).set(...bearer)
      .send({ name: 'Oil', minimumStock: '2' })
      .expect(400, { code: 'VALIDATION_ERROR', message: 'The request is invalid.' });
    expect(tx.ingredient.updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('rejects form-encoded ingredient writes without applying changes', async () => {
    const invalid = { code: 'VALIDATION_ERROR', message: 'The request is invalid.' };
    await request(app.getHttpServer()).post(path).set(...bearer).type('form')
      .send({ name: 'Oil', unit: 'L', minimumStock: '0' }).expect(400, invalid);
    await request(app.getHttpServer()).patch(`${path}/${ingredientId}`).set(...bearer).type('form')
      .send({ name: 'Oil' }).expect(400, invalid);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.ingredient.updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('returns one error body for missing reads and writes', async () => {
    tx.ingredient.findUnique.mockResolvedValueOnce(null);
    tx.ingredient.updateManyAndReturn.mockResolvedValueOnce([]);
    const missing = { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' };
    await request(app.getHttpServer()).get(`${path}/${ingredientId}`).set(...bearer).expect(404, missing);
    await request(app.getHttpServer()).patch(`${path}/${ingredientId}`).set(...bearer)
      .send({ name: 'Oil' }).expect(404, missing);
  });

  it('maps dependency and unexpected errors to safe responses', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    execute.mockRejectedValueOnce(new ServiceUnavailableException('Internal detail'));
    await request(app.getHttpServer()).get(path).set(...bearer)
      .expect(503, { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' });
    expect(log).not.toHaveBeenCalled();
    tx.ingredient.findUnique.mockRejectedValueOnce(new Error('Internal database detail'));
    await request(app.getHttpServer()).get(`${path}/${ingredientId}`).set(...bearer)
      .expect(500, { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' });
    expect(log).toHaveBeenNthCalledWith(1, { message: 'Unexpected inventory HTTP 500' });

    tx.$queryRaw.mockRejectedValueOnce(new PrismaClientKnownRequestError('Sensitive query and connection details', {
      code: 'P2010', clientVersion: 'test',
      meta: { driverAdapterError: { cause: { originalCode: '42501', originalMessage: 'Sensitive driver detail' } } },
    }));
    await request(app.getHttpServer()).post(path).set(...bearer)
      .send({ name: 'Flour', unit: 'KG', minimumStock: '0' })
      .expect(500, { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' });
    expect(log).toHaveBeenNthCalledWith(2, { message: 'Unexpected inventory HTTP 500', prismaCode: 'P2010', sqlState: '42501' });
  });

  it.each(['\uD800', '\uDC00', '\uDC00\uD800', 'x\uD800\uDC00\uDC00'])('H01 rejects escaped malformed name %j before database operations', async (name) => {
    const invalid = { code: 'VALIDATION_ERROR', message: 'The request is invalid.' };
    await request(app.getHttpServer()).post(path).set(...bearer).type('json')
      .send(JSON.stringify({ name, unit: 'KG', minimumStock: '0' })).expect(400, invalid);
    await request(app.getHttpServer()).patch(path + '/' + ingredientId).set(...bearer).type('json')
      .send(JSON.stringify({ name })).expect(400, invalid);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.ingredient.updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('H01 preserves valid supplementary names on create and rename', async () => {
    const name = ' e\u0301\uD83C\uDF4B ';
    tx.$queryRaw.mockResolvedValueOnce([{ ...row, name }]);
    tx.ingredient.updateManyAndReturn.mockResolvedValueOnce([{ ...row, name }]);
    const expected = { ingredientId, restaurantId, name, unit: 'KG', minimumStock: '999999999999.999', quantity: '0.000' };
    await request(app.getHttpServer()).post(path).set(...bearer).send({
      name, unit: 'KG', minimumStock: '999999999999.999',
    }).expect(201, expected);
    await request(app.getHttpServer()).patch(path + '/' + ingredientId).set(...bearer)
      .send({ name }).expect(200, expected);
    expect(tx.$queryRaw).toHaveBeenCalledWith(expect.any(Array), restaurantId, name, 'KG', '999999999999.999');
    expect(tx.ingredient.updateManyAndReturn).toHaveBeenCalledWith({
      where: { restaurantId, id: ingredientId }, data: { name },
    });
  });

  it('H02 preserves supplementary filter and rejects invalid decoded names', async () => {
    const name = '\uD83C\uDF4B';
    const invalid = { code: 'VALIDATION_ERROR', message: 'The request is invalid.' };
    await request(app.getHttpServer()).get(path + '?name=' + encodeURIComponent(name)).set(...bearer).expect(200);
    expect(tx.$queryRaw).toHaveBeenCalledWith(expect.any(Array), name, null, restaurantId, false, false, 20, 0n);
    tx.$queryRaw.mockClear();
    for (const bad of ['x\0', ' ', 'x'.repeat(121)]) {
      await request(app.getHttpServer()).get(path + '?name=' + encodeURIComponent(bad)).set(...bearer).expect(400, invalid);
    }
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

});
