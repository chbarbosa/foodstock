import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac, randomBytes, scryptSync } from 'node:crypto';
import request from 'supertest';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import { IdentityDatabase } from '../../src/identity/identity-database';
import { IdentityModule } from '../../src/identity/identity.module';
import { PERMISSIONS, RESTAURANT_AUTHORIZATION } from '../../src/shared/authorization';
import type { Permission, RestaurantAuthorization } from '../../src/shared/authorization';

const USER = '00000000-0000-0000-0000-000000000001';
const A = '10000000-0000-0000-0000-000000000001';
const B = '10000000-0000-0000-0000-000000000002';
const EMPLOYEE: Permission[] = [
  'restaurant:read', 'inventory:ingredients:read', 'inventory:movements:create',
  'inventory:movements:read', 'notifications:read',
];
const LOGIN = { email: 'manager@example.invalid', password: 'test-only password' };
const NOT_FOUND = { code: 'RESOURCE_NOT_FOUND', message: 'Resource not found.' };

describe('Identity HTTP and authorization', () => {
  let app: INestApplication;
  let authorization: RestaurantAuthorization;
  let signingSecret: string;
  const lookup = jest.fn();
  const tx = { $queryRaw: jest.fn(), membership: { findUnique: jest.fn(), findMany: jest.fn() } };
  const transaction = jest.fn();

  function signed(payload: object, alg = 'HS256'): string {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${encode({ alg })}.${encode(payload)}`;
    return `${input}.${createHmac('sha256', signingSecret).update(input).digest('base64url')}`;
  }

  beforeAll(async () => {
    signingSecret = randomBytes(32).toString('base64url');
    jest.replaceProperty(process, 'env', { ...process.env, JWT_SECRET: signingSecret });
    const testingModule = await Test.createTestingModule({ imports: [IdentityModule] })
      .overrideProvider(IdentityDatabase)
      .useValue({ getClient: () => ({ $queryRaw: lookup, $transaction: transaction }) })
      .compile();
    authorization = testingModule.get(RESTAURANT_AUTHORIZATION);
    app = testingModule.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.mockImplementation(async (callback) => callback(tx));
  });

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  it('looks up a bound email and issues a JWT that discovers only its subject’s grants', async () => {
    const salt = randomBytes(16);
    const hash = scryptSync(LOGIN.password, salt, 64);
    lookup.mockResolvedValue([{ user_id: USER, password_hash: `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}` }]);
    tx.membership.findMany.mockResolvedValue([{ restaurantId: A, role: 'MANAGER' }, { restaurantId: B, role: 'EMPLOYEE' }]);

    const { body } = await request(app.getHttpServer()).post('/auth/token')
      .send({ ...LOGIN, email: '  Manager@example.invalid ' }).expect(200);
    expect(body).toEqual({ accessToken: expect.any(String), tokenType: 'Bearer', expiresIn: 900 });
    expect(lookup.mock.calls[0][0].join('?')).toContain('FROM public.lookup_auth_credentials(?::text)');
    expect(lookup.mock.calls[0][1]).toBe('Manager@example.invalid');

    await request(app.getHttpServer()).get('/me/restaurant-memberships?userId=other&restaurantId=other')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .expect(200, [{ restaurantId: A, permissions: PERMISSIONS }, { restaurantId: B, permissions: EMPLOYEE }]);
    expect(tx.membership.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: USER } }));
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.calls[0][0].join('?')).toContain("set_config('app.user_id', ?, true)");
    expect(tx.$queryRaw.mock.calls[0][1]).toBe(USER);
  });

  it('returns the same body and headers for known, disabled, and unknown accounts', async () => {
    const salt = randomBytes(16);
    const hash = scryptSync('a different synthetic password', salt, 64);
    lookup.mockResolvedValueOnce([{ user_id: USER, password_hash: `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}` }])
      .mockResolvedValueOnce([{ user_id: USER, password_hash: '!' }]).mockResolvedValueOnce([]);
    for (const email of [LOGIN.email, 'disabled@example.invalid', 'unknown@example.invalid']) {
      const response = await request(app.getHttpServer()).post('/auth/token').send({ ...LOGIN, email })
        .expect(400, { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials.' });
      expect(response.headers['www-authenticate']).toBeUndefined();
    }
  });

  it.each(['{"email":', '{}', '[]', '{"email":"bad","password":"x"}',
    '{"email":"okay@example.invalid","password":2}',
    '{"email":"okay@example.invalid","password":"x","extra":true}'])('rejects invalid JSON payload %s before lookup', async (body) => {
    await request(app.getHttpServer()).post('/auth/token').type('json').send(body)
      .expect(400, { code: 'VALIDATION_ERROR', message: 'The request is invalid.' });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('challenges missing, expired, tampered, and invalid JWTs before database access', async () => {
    const now = Math.floor(Date.now() / 1000);
    const valid = { sub: USER, exp: now + 60 };
    const token = signed(valid);
    const tampered = `${token.slice(0, token.lastIndexOf('.') + 1)}${'A'.repeat(43)}`;
    for (const header of [undefined, 'Basic test', `Bearer ${signed({ ...valid, exp: now })}`,
      `Bearer ${signed({ ...valid, sub: 'invalid' })}`, `Bearer ${signed(valid, 'none')}`, `Bearer ${tampered}`,
      `Bearer ${signed({ ...valid, nbf: now + 30 })}`]) {
      const call = request(app.getHttpServer()).get('/me/restaurant-memberships');
      if (header) call.set('Authorization', header);
      await call.expect('WWW-Authenticate', 'Bearer')
        .expect(401, { code: 'UNAUTHENTICATED', message: 'Authentication required.' });
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns generic database outage and unexpected error responses', async () => {
    const token = signed({ sub: USER, exp: Math.floor(Date.now() / 1000) + 60 });
    transaction.mockRejectedValueOnce(new PrismaClientKnownRequestError('private database details', {
      code: 'P1001', clientVersion: 'test',
    })).mockRejectedValueOnce(new Error('private database details'));
    await request(app.getHttpServer()).get('/me/restaurant-memberships').set('Authorization', `Bearer ${token}`)
      .expect(503, { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' });
    await request(app.getHttpServer()).get('/me/restaurant-memberships').set('Authorization', `Bearer ${token}`)
      .expect(500, { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' });
  });

  it('checks all grants, sets context in order, and observes role changes and revocation on the next call', async () => {
    const seen: string[] = [];
    let role: 'MANAGER' | 'EMPLOYEE' | undefined = 'MANAGER';
    tx.$queryRaw.mockImplementation(async (sql) => { seen.push(sql.join('?')); });
    tx.membership.findUnique.mockImplementation(async () => {
      seen.push('membership');
      return role ? { role } : null;
    });
    const callback = jest.fn(async () => { seen.push('callback'); return 'result'; });
    for (const permission of PERMISSIONS) {
      await expect(authorization.executeAuthorized(USER, A, permission, callback)).resolves.toBe('result');
    }
    expect(callback).toHaveBeenCalledWith(tx);
    expect(seen.slice(0, 4)).toEqual([
      "SELECT pg_catalog.set_config('app.user_id', ?, true)", 'membership',
      "SELECT pg_catalog.set_config('app.restaurant_id', ?, true)", 'callback',
    ]);

    role = 'EMPLOYEE';
    for (const permission of PERMISSIONS) {
      seen.length = 0;
      const result = authorization.executeAuthorized(USER, A, permission, callback);
      if (EMPLOYEE.includes(permission)) {
        await expect(result).resolves.toBe('result');
      } else {
        await expect(result).rejects.toMatchObject({ response: NOT_FOUND, status: 404 });
        expect(seen).toEqual(["SELECT pg_catalog.set_config('app.user_id', ?, true)", 'membership']);
      }
    }
    await expect(authorization.executeAuthorized(USER, A, 'unknown' as Permission, callback))
      .rejects.toMatchObject({ response: NOT_FOUND, status: 404 });
    role = undefined;
    await expect(authorization.executeAuthorized(USER, A, 'restaurant:read', callback))
      .rejects.toMatchObject({ response: NOT_FOUND, status: 404 });
    expect(callback).toHaveBeenCalledTimes(14);
  });

  it('propagates the callback failure without remapping it', async () => {
    tx.membership.findUnique.mockResolvedValue({ role: 'MANAGER' });
    const failure = new Error('operation failure');
    await expect(authorization.executeAuthorized(USER, A, 'restaurant:read', async () => { throw failure; }))
      .rejects.toBe(failure);
  });
});
