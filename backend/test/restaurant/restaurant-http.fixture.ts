import { Test } from '@nestjs/testing';
import { IdentityJwtGuard } from '../../src/identity/identity-authentication';
import { RestaurantModule } from '../../src/restaurant/restaurant.module';
import { RESTAURANT_AUTHORIZATION } from '../../src/shared/authorization';
import type { RestaurantAuthorization } from '../../src/shared/authorization';
import { fixtureIdentityGuard } from '../support/identity-guard.fixture';

export const managerId = '00000000-0000-0000-0000-000000000001';
export const restaurantA = '10000000-0000-0000-0000-000000000001';
export const restaurantB = '10000000-0000-0000-0000-000000000002';
export const managerBearer = 'Bearer synthetic-restaurant-manager';

export async function startRestaurantApp(authorization: RestaurantAuthorization) {
  const module = await Test.createTestingModule({ imports: [RestaurantModule] })
    .overrideProvider(RESTAURANT_AUTHORIZATION).useValue(authorization)
    .overrideGuard(IdentityJwtGuard).useValue(fixtureIdentityGuard(new Map([[managerBearer, managerId]])))
    .compile();
  const app = module.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  return app;
}
