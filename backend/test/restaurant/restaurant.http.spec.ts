import { ServiceUnavailableException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Prisma } from '../../src/generated/prisma/client';
import { mockRestaurantAuthorization } from '../support/authorization.mock';
import { managerBearer, managerId, restaurantA, restaurantB, startRestaurantApp } from './restaurant-http.fixture';

const path = `/restaurants/${restaurantA}`;
const notFound = { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' };
const invalid = { code: 'VALIDATION_ERROR', message: 'The request is invalid.' };

describe('Restaurant HTTP endpoints', () => {
  let app: INestApplication;
  const findUnique = jest.fn();
  const updateManyAndReturn = jest.fn();
  const tx = { restaurant: { findUnique, updateManyAndReturn } } as unknown as Prisma.TransactionClient;
  const authorization = mockRestaurantAuthorization({
    userId: managerId, restaurantId: restaurantA, permission: 'restaurant:read',
  }, tx).useValue;
  const executeAuthorized = jest.spyOn(authorization, 'executeAuthorized');

  beforeAll(async () => {
    app = await startRestaurantApp(authorization);
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => jest.clearAllMocks());

  it('challenges unauthenticated requests before authorization', async () => {
    const body = { code: 'UNAUTHENTICATED', message: 'Authentication required.' };
    await request(app.getHttpServer()).get(path).set('X-User-Id', managerId)
      .expect('WWW-Authenticate', 'Bearer').expect(401, body);
    await request(app.getHttpServer()).patch(path).set('Authorization', 'Bearer invalid')
      .send({ name: 'Kitchen', userId: managerId }).expect('WWW-Authenticate', 'Bearer').expect(401, body);
    expect(executeAuthorized).not.toHaveBeenCalled();
  });

  it('returns restaurant details and maps missing, denied and write-with-read-grant to the same 404', async () => {
    findUnique.mockResolvedValueOnce({ id: restaurantA, name: 'Kitchen' }).mockResolvedValueOnce(null);
    await request(app.getHttpServer()).get(path).set('Authorization', managerBearer)
      .expect(200, { restaurantId: restaurantA, name: 'Kitchen' });
    await request(app.getHttpServer()).get(path).set('Authorization', managerBearer).expect(404, notFound);
    await request(app.getHttpServer()).get(`/restaurants/${restaurantB}`).set('Authorization', managerBearer)
      .expect(404, notFound);
    await request(app.getHttpServer()).patch(path).set('Authorization', managerBearer).send({}).expect(404, notFound);
    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('allows name-only PATCH with its own grant and validates authorized requests', async () => {
    executeAuthorized.mockImplementationOnce(mockRestaurantAuthorization({
      userId: managerId, restaurantId: restaurantA, permission: 'restaurant:update',
    }, tx).useValue.executeAuthorized);
    updateManyAndReturn.mockResolvedValueOnce([{ id: restaurantA, name: 'New Kitchen' }]);
    await request(app.getHttpServer()).patch(path).set('Authorization', managerBearer)
      .send({ name: 'New Kitchen' }).expect(200, { restaurantId: restaurantA, name: 'New Kitchen' });
    executeAuthorized.mockImplementationOnce(mockRestaurantAuthorization({
      userId: managerId, restaurantId: restaurantA, permission: 'restaurant:update',
    }, tx).useValue.executeAuthorized);
    await request(app.getHttpServer()).patch(path).set('Authorization', managerBearer)
      .type('form').send({ name: 'New Kitchen' }).expect(400, invalid);
    await request(app.getHttpServer()).get('/restaurants/not-a-uuid').set('Authorization', managerBearer)
      .expect(400, invalid);
    expect(updateManyAndReturn).toHaveBeenCalledTimes(1);
    expect(executeAuthorized).toHaveBeenCalledTimes(2);
  });

  it('maps dependency outages and hides internal failure details', async () => {
    executeAuthorized.mockRejectedValueOnce(new ServiceUnavailableException('private dependency details'));
    await request(app.getHttpServer()).get(path).set('Authorization', managerBearer)
      .expect(503, { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' });
    findUnique.mockRejectedValueOnce(new Error('private database details'));
    await request(app.getHttpServer()).get(path).set('Authorization', managerBearer)
      .expect(500, { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' });
  });

  it.each(['\uD800', '\uDC00', '\uDC00\uD800', 'x\uD800\uDC00\uDC00'])('H01 rejects escaped malformed name %j before persistence', async (name) => {
    executeAuthorized.mockImplementationOnce(mockRestaurantAuthorization({
      userId: managerId, restaurantId: restaurantA, permission: 'restaurant:update',
    }, tx).useValue.executeAuthorized);
    await request(app.getHttpServer()).patch(path).set('Authorization', managerBearer).type('json')
      .send(JSON.stringify({ name })).expect(400, invalid);
    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('H01 preserves valid supplementary name', async () => {
    const name = ' e\u0301\uD83C\uDF4B ';
    executeAuthorized.mockImplementationOnce(mockRestaurantAuthorization({
      userId: managerId, restaurantId: restaurantA, permission: 'restaurant:update',
    }, tx).useValue.executeAuthorized);
    updateManyAndReturn.mockResolvedValueOnce([{ id: restaurantA, name }]);
    await request(app.getHttpServer()).patch(path).set('Authorization', managerBearer)
      .send({ name }).expect(200, { restaurantId: restaurantA, name });
    expect(updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: restaurantA }, data: { name }, select: { id: true, name: true },
    });
  });

});
