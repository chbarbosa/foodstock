import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RestaurantModule } from '../../src/restaurant/restaurant.module';
import { RESTAURANT_AUTHORIZATION } from '../../src/shared/authorization';
import type { RestaurantAuthorization } from '../../src/shared/authorization';

export const managerId = '00000000-0000-0000-0000-000000000001';
export const restaurantA = '10000000-0000-0000-0000-000000000001';
export const restaurantB = '10000000-0000-0000-0000-000000000002';
export const managerBearer = 'Bearer synthetic-restaurant-manager';

export async function startRestaurantApp(authorization: RestaurantAuthorization) {
  @Global()
  @Module({
    providers: [{ provide: RESTAURANT_AUTHORIZATION, useValue: authorization }],
    exports: [RESTAURANT_AUTHORIZATION],
  })
  class TestAuthorizationModule {}

  const module = await Test.createTestingModule({
    imports: [TestAuthorizationModule, RestaurantModule],
  }).compile();
  const app = module.createNestApplication({ logger: false });
  app.use((request: { headers: { authorization?: string }; user?: { userId: string } },
    _response: unknown, next: () => void) => {
    if (request.headers.authorization === managerBearer) {
      request.user = { userId: managerId };
    }
    next();
  });
  await app.listen(0, '127.0.0.1');
  return app;
}
