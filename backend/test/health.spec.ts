import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Application HTTP boundary', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('returns the process liveness status', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200, { status: 'ok' });
  });

  it.each([
    ['post', '/auth/token'],
    ['patch', '/restaurants/10000000-0000-0000-0000-000000000001'],
    ['post', '/restaurants/10000000-0000-0000-0000-000000000001/ingredients'],
    ['patch', '/restaurants/10000000-0000-0000-0000-000000000001/ingredients/20000000-0000-0000-0000-000000000001'],
  ] as const)('redacts parser details for %s %s', async (method, path) => {
    const response = await request(app.getHttpServer())[method](path).type('json')
      .send('{"name": private-input').expect(400, {
        code: 'VALIDATION_ERROR', message: 'The request is invalid.',
      });
    expect(response.headers['www-authenticate']).toBeUndefined();
  });
});
